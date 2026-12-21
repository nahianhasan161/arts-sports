-- ==========================================================
-- Shop bill: the price agreed with the customer (owner, 2026-12-22)
--
-- At the register staff type what they take from the customer for the whole
-- bill. Less than the goods = bill discount (as before, cashier's limit
-- applies). More than the goods = extra charge, new here:
--   pos_sales.extra_charge   money taken on top of the goods' price
--   total = subtotal - discounts + extra_charge - points
-- Reports, refunds and points read `total`, so the extra counts as sales and
-- a return gives back its share of it.
--
-- pos_create_sale() is the one from 20261129120000 plus the `extra_charge`
-- input; pos_create_sale_lots() passes it through unchanged.
-- Safe to re-run.
-- ==========================================================

ALTER TABLE public.pos_sales
    ADD COLUMN IF NOT EXISTS extra_charge NUMERIC(12, 2) NOT NULL DEFAULT 0;

CREATE OR REPLACE FUNCTION public.pos_create_sale(p JSONB)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_actor UUID := NULLIF(p->>'actor', '')::UUID;
    v_session public.pos_sessions%ROWTYPE;
    v_showroom TEXT;
    v_items JSONB := COALESCE(p->'items', '[]'::jsonb);
    v_payments JSONB := COALESCE(p->'payments', '[]'::jsonb);
    v_coupon_code TEXT := upper(btrim(COALESCE(p->>'coupon_code', '')));
    v_coupon_id TEXT;
    v_coupon_name TEXT;
    v_coupon_alloc JSONB := '[]'::jsonb;
    v_coupon_total NUMERIC := 0;
    v_reason TEXT;
    v_bill_discount NUMERIC := GREATEST(COALESCE((p->>'bill_discount')::NUMERIC, 0), 0);
    v_extra NUMERIC := ROUND(GREATEST(COALESCE((p->>'extra_charge')::NUMERIC, 0), 0), 2);
    v_limit NUMERIC := public.setting_numeric('pos_max_discount_percent', 10);
    v_prices JSONB;
    v_row RECORD;
    v_price JSONB;
    v_product public.products%ROWTYPE;
    v_variant public.product_variants%ROWTYPE;
    v_label TEXT;
    v_qty INTEGER;
    v_unit NUMERIC;
    v_gross NUMERIC;
    v_share NUMERIC;
    v_disc NUMERIC;
    v_line NUMERIC;
    v_subtotal NUMERIC := 0;
    v_manual NUMERIC := 0;
    v_lines_total NUMERIC := 0;
    v_total NUMERIC;
    v_paid NUMERIC := 0;
    v_cash NUMERIC := 0;
    v_change NUMERIC := 0;
    v_pay JSONB;
    v_amount NUMERIC;
    v_method TEXT;
    v_sale_id TEXT := gen_random_uuid()::text;
    v_receipt TEXT;
    v_customer_id TEXT;
    v_phone TEXT := public.normalize_bd_phone(p->>'customer_phone');
    v_lines JSONB := '[]'::jsonb;
    v_points INTEGER := GREATEST(COALESCE(NULLIF(p->>'points', '')::INTEGER, 0), 0);
    v_points_disc NUMERIC := 0;
    v_earned INTEGER := 0;
BEGIN
    PERFORM set_config('app.actor_id', COALESCE(v_actor::TEXT, ''), true);
    IF jsonb_array_length(v_items) = 0 THEN
        RAISE EXCEPTION 'empty_sale' USING ERRCODE = '22023';
    END IF;

    SELECT * INTO v_session FROM public.pos_sessions
    WHERE id = p->>'session_id' AND status = 'open';
    IF NOT FOUND THEN
        RAISE EXCEPTION 'session_not_open' USING ERRCODE = '22023';
    END IF;
    v_showroom := v_session.showroom_id;

    IF NULLIF(btrim(COALESCE(p->>'customer_phone', '')), '') IS NOT NULL AND v_phone IS NULL THEN
        RAISE EXCEPTION 'invalid_phone' USING ERRCODE = '22023';
    END IF;

    -- Coupon, judged exactly as at checkout.
    IF v_coupon_code <> '' THEN
        SELECT c.id, c.code INTO v_coupon_id, v_coupon_name
        FROM public.coupons c WHERE upper(c.code) = v_coupon_code FOR UPDATE;
        IF NOT FOUND THEN RAISE EXCEPTION 'coupon_not_found' USING ERRCODE = '22023'; END IF;
        v_reason := public.coupon_ineligibility_reason(v_coupon_id);
        IF v_reason IS NOT NULL THEN RAISE EXCEPTION '%', v_reason USING ERRCODE = '22023'; END IF;
        v_coupon_alloc := COALESCE(public.coupon_allocations(v_coupon_id, v_items)->'allocations', '[]'::jsonb);
    END IF;

    SELECT COALESCE(jsonb_object_agg(e.product_id, to_jsonb(e)), '{}'::jsonb) INTO v_prices
    FROM public.get_effective_prices(ARRAY(
        SELECT DISTINCT t.item->>'product_id' FROM jsonb_array_elements(v_items) AS t(item)
    )) e;

    -- Price every line.
    FOR v_row IN
        SELECT t.item AS item, t.ord AS ord
        FROM jsonb_array_elements(v_items) WITH ORDINALITY AS t(item, ord) ORDER BY t.ord
    LOOP
        v_qty := COALESCE((v_row.item->>'quantity')::INTEGER, 0);
        IF v_qty <= 0 THEN RAISE EXCEPTION 'invalid_quantity' USING ERRCODE = '22023'; END IF;

        v_price := v_prices -> (v_row.item->>'product_id');
        SELECT * INTO v_product FROM public.products WHERE id = v_row.item->>'product_id';
        IF v_price IS NULL OR NOT FOUND THEN
            RAISE EXCEPTION 'product_not_found:%', v_row.item->>'product_id' USING ERRCODE = '22023';
        END IF;

        v_label := NULL;
        v_variant := NULL;
        IF NULLIF(v_row.item->>'variant_id', '') IS NOT NULL THEN
            SELECT * INTO v_variant FROM public.product_variants
            WHERE id = v_row.item->>'variant_id' AND product_id = v_product.id;
            IF NOT FOUND THEN
                RAISE EXCEPTION 'variant_not_found:%', v_product.title USING ERRCODE = '22023';
            END IF;
            SELECT NULLIF(concat_ws(' / ',
                       (SELECT c.name FROM public.colors c WHERE c.id = v_variant.color_id),
                       (SELECT s.name FROM public.sizes s WHERE s.id = v_variant.size_id)), '')
            INTO v_label;
        ELSIF EXISTS (SELECT 1 FROM public.product_variants WHERE product_id = v_product.id) THEN
            RAISE EXCEPTION 'variant_required:%', v_product.title USING ERRCODE = '22023';
        END IF;

        v_unit  := (v_price->>'final_price')::NUMERIC;
        v_gross := ROUND(v_unit * v_qty, 2);
        v_share := LEAST(COALESCE((v_coupon_alloc -> (v_row.ord - 1)::INTEGER)::NUMERIC, 0), v_gross);
        v_disc  := LEAST(GREATEST(COALESCE((v_row.item->>'discount')::NUMERIC, 0), 0), v_gross - v_share);
        v_line  := v_gross - v_share - v_disc;

        v_subtotal     := v_subtotal + v_gross;
        v_coupon_total := v_coupon_total + v_share;
        v_manual       := v_manual + v_disc;
        v_lines_total  := v_lines_total + v_line;

        v_lines := v_lines || jsonb_build_array(jsonb_build_object(
            'product_id', v_product.id,
            'variant_id', v_variant.id,
            'title', v_product.title,
            'label', v_label,
            'sku', COALESCE(v_variant.sku, v_variant.barcode),
            'quantity', v_qty,
            'base_price', (v_price->>'base_price')::NUMERIC,
            'unit_price', v_unit,
            'discount', v_share + v_disc,
            'line_total', v_line,
            'cost_price', COALESCE(v_variant.cost_price, v_product.cost_price)
        ));
    END LOOP;

    v_bill_discount := LEAST(v_bill_discount, v_lines_total);
    v_manual := v_manual + v_bill_discount;
    -- The extra is part of the bill total, but never makes room for more discount.
    v_total := v_lines_total - v_bill_discount + v_extra;

    IF COALESCE((p->>'any_discount')::BOOLEAN, false) IS NOT TRUE
       AND v_manual > ROUND(v_subtotal * v_limit / 100, 2) THEN
        RAISE EXCEPTION 'discount_over_limit:%', v_limit USING ERRCODE = '22023';
    END IF;

    -- The customer is needed before payments when points are spent.
    IF v_phone IS NOT NULL THEN
        v_customer_id := public.upsert_customer(v_phone, p->>'customer_name', NULL, NULL, 'shop');
    END IF;
    IF v_points > 0 THEN
        IF v_customer_id IS NULL THEN RAISE EXCEPTION 'points_need_customer' USING ERRCODE = '22023'; END IF;
        v_points_disc := LEAST(public.loyalty_redeem_value(v_customer_id, v_points, v_total), v_total);
        v_total := v_total - v_points_disc;
    END IF;

    -- Payments must cover the bill; only cash can be over, and the rest is change.
    FOR v_pay IN SELECT * FROM jsonb_array_elements(v_payments) LOOP
        v_amount := COALESCE((v_pay->>'amount')::NUMERIC, 0);
        v_method := v_pay->>'method';
        IF v_amount <= 0 THEN CONTINUE; END IF;
        IF v_method NOT IN ('cash', 'card', 'bkash', 'nagad', 'other') THEN
            RAISE EXCEPTION 'invalid_payment_method' USING ERRCODE = '22023';
        END IF;
        v_paid := v_paid + v_amount;
        IF v_method = 'cash' THEN v_cash := v_cash + v_amount; END IF;
    END LOOP;
    IF v_paid < v_total THEN
        RAISE EXCEPTION 'payment_short:%', v_total - v_paid USING ERRCODE = '22023';
    END IF;
    v_change := v_paid - v_total;
    IF v_change > v_cash THEN
        RAISE EXCEPTION 'overpaid_without_cash' USING ERRCODE = '22023';
    END IF;

    IF v_customer_id IS NOT NULL THEN
        v_earned := public.loyalty_points_for(v_total);
        IF (p->>'marketing_consent')::BOOLEAN IS TRUE THEN
            UPDATE public.customers
            SET marketing_consent = true, marketing_consent_at = COALESCE(marketing_consent_at, now())
            WHERE id = v_customer_id AND NOT marketing_consent;
        END IF;
    END IF;

    INSERT INTO public.pos_sales (
        id, session_id, showroom_id, customer_id, customer_name, customer_phone,
        subtotal, discount_total, coupon_id, coupon_code, coupon_discount,
        total, cash_tendered, change_due, note, sold_by,
        points_used, points_discount, points_earned, extra_charge
    ) VALUES (
        v_sale_id, v_session.id, v_showroom, v_customer_id,
        NULLIF(btrim(COALESCE(p->>'customer_name', '')), ''), v_phone,
        v_subtotal, v_manual, v_coupon_id, v_coupon_name, v_coupon_total,
        v_total, v_cash, v_change, NULLIF(btrim(COALESCE(p->>'note', '')), ''), v_actor,
        CASE WHEN v_points_disc > 0 THEN v_points ELSE 0 END, v_points_disc, v_earned, v_extra
    ) RETURNING receipt_no INTO v_receipt;

    IF v_points_disc > 0 THEN
        PERFORM public.loyalty_move(v_customer_id, -v_points, 'redeem', 'pos_sale', v_sale_id, v_points_disc, v_receipt, v_actor);
    END IF;
    IF v_earned > 0 THEN
        PERFORM public.loyalty_move(v_customer_id, v_earned, 'earn', 'pos_sale', v_sale_id, v_total, v_receipt, v_actor);
    END IF;

    -- Lines and stock.
    FOR v_row IN SELECT t.item AS item FROM jsonb_array_elements(v_lines) AS t(item) LOOP
        v_qty := (v_row.item->>'quantity')::INTEGER;

        INSERT INTO public.pos_sale_items (
            sale_id, product_id, variant_id, title, variant_label, sku, quantity,
            base_price, unit_price, discount, line_total, cost_price
        ) VALUES (
            v_sale_id, v_row.item->>'product_id', v_row.item->>'variant_id', v_row.item->>'title',
            v_row.item->>'label', v_row.item->>'sku', v_qty,
            (v_row.item->>'base_price')::NUMERIC, (v_row.item->>'unit_price')::NUMERIC,
            (v_row.item->>'discount')::NUMERIC, (v_row.item->>'line_total')::NUMERIC,
            (v_row.item->>'cost_price')::NUMERIC
        );

        IF v_row.item->>'variant_id' IS NOT NULL THEN
            BEGIN
                PERFORM public.stock_apply(v_row.item->>'variant_id', v_showroom, -v_qty, 'pos_sale', v_sale_id, v_receipt, v_actor);
            EXCEPTION WHEN SQLSTATE 'P0001' THEN
                RAISE EXCEPTION 'insufficient_stock:%', concat_ws(' ', v_row.item->>'title', v_row.item->>'label')
                    USING ERRCODE = 'P0001';
            END;
        ELSE
            -- A product with no options keeps its count on the product row.
            UPDATE public.products SET stock = stock - v_qty
            WHERE id = v_row.item->>'product_id' AND COALESCE(stock, 0) >= v_qty;
            IF NOT FOUND THEN
                RAISE EXCEPTION 'insufficient_stock:%', v_row.item->>'title' USING ERRCODE = 'P0001';
            END IF;
        END IF;
    END LOOP;

    -- Payments; change comes off the cash.
    FOR v_pay IN SELECT * FROM jsonb_array_elements(v_payments) LOOP
        v_amount := COALESCE((v_pay->>'amount')::NUMERIC, 0);
        v_method := v_pay->>'method';
        IF v_method = 'cash' AND v_change > 0 THEN
            v_share := LEAST(v_change, v_amount);
            v_amount := v_amount - v_share;
            v_change := v_change - v_share;
        END IF;
        IF v_amount <= 0 THEN CONTINUE; END IF;
        INSERT INTO public.pos_payments (sale_id, session_id, type, method, amount, reference, recorded_by)
        VALUES (v_sale_id, v_session.id, 'charge', v_method, v_amount,
                NULLIF(btrim(COALESCE(v_pay->>'reference', '')), ''), v_actor);
    END LOOP;

    IF v_coupon_id IS NOT NULL THEN
        INSERT INTO public.coupon_redemptions (coupon_id, pos_sale_id, amount)
        VALUES (v_coupon_id, v_sale_id, v_coupon_total);
    END IF;

    RETURN jsonb_build_object(
        'sale_id', v_sale_id,
        'receipt_no', v_receipt,
        'total', v_total,
        'change_due', v_paid - v_total,
        'customer_id', v_customer_id,
        'points_used', CASE WHEN v_points_disc > 0 THEN v_points ELSE 0 END,
        'points_discount', v_points_disc,
        'points_earned', v_earned,
        'points_balance', (SELECT points_balance FROM public.customers WHERE id = v_customer_id)
    );
END;
$$;
REVOKE ALL ON FUNCTION public.pos_create_sale(JSONB) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.pos_create_sale(JSONB) TO service_role;

NOTIFY pgrst, 'reload schema';
