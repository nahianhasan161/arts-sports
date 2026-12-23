-- ==========================================================
-- Shop bill: advance, due and goods collected later (owner, 2026-12-23)
--
-- The register takes the payment on the bill itself. A customer may pay a
-- part now and the rest later (due), or leave the goods to collect later:
-- reserved, or a racket being strung.
--   pos_sales.due_amount     still to be paid on this bill
--   pos_sales.pickup_status  'taken' | 'waiting' (paid for or booked, still in the shop)
--   pos_sales.picked_up_at   when waiting goods were handed over
--   pos_returns.due_cancelled  part of a return that wiped due instead of giving money
--
-- Stock leaves the shelf when the bill is saved, so a reserved piece cannot be
-- sold to someone else. The sale counts in full on its own day; each payment
-- counts in the cash drawer that took it.
--
-- pos_create_sale():  the one from 20261222100000 plus `allow_due`, `pickup_later`.
-- pos_return_sale():  the one from 20261128110000; returned goods cancel the due first.
-- pos_sale_collect(): new, takes money on an old bill and/or hands over the goods.
-- The *_lots wrappers pass everything through unchanged.
-- Needs 20261128110000, 20261129120000 and 20261222100000. Safe to re-run.
-- ==========================================================

ALTER TABLE public.pos_sales
    ADD COLUMN IF NOT EXISTS due_amount NUMERIC(12, 2) NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS pickup_status TEXT NOT NULL DEFAULT 'taken',
    ADD COLUMN IF NOT EXISTS picked_up_at TIMESTAMPTZ;
ALTER TABLE public.pos_sales DROP CONSTRAINT IF EXISTS pos_sales_due_amount_check;
ALTER TABLE public.pos_sales ADD CONSTRAINT pos_sales_due_amount_check CHECK (due_amount >= 0);
ALTER TABLE public.pos_sales DROP CONSTRAINT IF EXISTS pos_sales_pickup_status_check;
ALTER TABLE public.pos_sales ADD CONSTRAINT pos_sales_pickup_status_check CHECK (pickup_status IN ('taken', 'waiting'));
CREATE INDEX IF NOT EXISTS pos_sales_open_idx ON public.pos_sales (created_at DESC)
    WHERE due_amount > 0 OR pickup_status = 'waiting';

ALTER TABLE public.pos_returns
    ADD COLUMN IF NOT EXISTS due_cancelled NUMERIC(12, 2) NOT NULL DEFAULT 0;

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
    v_due NUMERIC := 0;
    v_later BOOLEAN := COALESCE((p->>'pickup_later')::BOOLEAN, false);
    v_change_out NUMERIC := 0;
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

    -- Payments cover the bill, or the rest stays due (allow_due). Only cash can be over, and the rest is change.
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
    v_due := GREATEST(v_total - v_paid, 0);
    IF v_due > 0 AND COALESCE((p->>'allow_due')::BOOLEAN, false) IS NOT TRUE THEN
        RAISE EXCEPTION 'payment_short:%', v_due USING ERRCODE = '22023';
    END IF;
    -- Money owed, or goods kept for someone: the shop must know whose they are.
    IF (v_due > 0 OR v_later) AND v_phone IS NULL
       AND NULLIF(btrim(COALESCE(p->>'customer_name', '')), '') IS NULL THEN
        RAISE EXCEPTION 'due_needs_customer' USING ERRCODE = '22023';
    END IF;
    v_change := GREATEST(v_paid - v_total, 0);
    v_change_out := v_change;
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
        points_used, points_discount, points_earned, extra_charge,
        due_amount, pickup_status
    ) VALUES (
        v_sale_id, v_session.id, v_showroom, v_customer_id,
        NULLIF(btrim(COALESCE(p->>'customer_name', '')), ''), v_phone,
        v_subtotal, v_manual, v_coupon_id, v_coupon_name, v_coupon_total,
        v_total, v_cash, v_change, NULLIF(btrim(COALESCE(p->>'note', '')), ''), v_actor,
        CASE WHEN v_points_disc > 0 THEN v_points ELSE 0 END, v_points_disc, v_earned, v_extra,
        v_due, CASE WHEN v_later THEN 'waiting' ELSE 'taken' END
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
        'change_due', v_change_out,
        'due_amount', v_due,
        'pickup_status', CASE WHEN v_later THEN 'waiting' ELSE 'taken' END,
        'customer_id', v_customer_id,
        'points_used', CASE WHEN v_points_disc > 0 THEN v_points ELSE 0 END,
        'points_discount', v_points_disc,
        'points_earned', v_earned,
        'points_balance', (SELECT points_balance FROM public.customers WHERE id = v_customer_id)
    );
END;
$$;

CREATE OR REPLACE FUNCTION public.pos_return_sale(p JSONB)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_actor UUID := NULLIF(p->>'actor', '')::UUID;
    v_sale public.pos_sales%ROWTYPE;
    v_item JSONB;
    v_line public.pos_sale_items%ROWTYPE;
    v_qty INTEGER;
    v_lines_total NUMERIC;
    v_factor NUMERIC;
    v_refund NUMERIC := 0;
    v_full NUMERIC;
    v_asked NUMERIC := NULLIF(btrim(COALESCE(p->>'refund_amount', '')), '')::NUMERIC;
    v_restock BOOLEAN := COALESCE((p->>'restock')::BOOLEAN, true);
    v_method TEXT := COALESCE(NULLIF(p->>'refund_method', ''), 'cash');
    v_session TEXT := NULLIF(p->>'session_id', '');
    v_return_id TEXT := gen_random_uuid()::text;
    v_done JSONB := '[]'::jsonb;
    v_left INTEGER;
    v_off_due NUMERIC := 0;
BEGIN
    IF v_method NOT IN ('cash', 'card', 'bkash', 'nagad', 'other') THEN
        RAISE EXCEPTION 'invalid_payment_method' USING ERRCODE = '22023';
    END IF;

    SELECT * INTO v_sale FROM public.pos_sales WHERE id = p->>'sale_id' FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'sale_not_found' USING ERRCODE = '22023'; END IF;

    IF v_session IS NOT NULL AND NOT EXISTS (
        SELECT 1 FROM public.pos_sessions WHERE id = v_session AND status = 'open'
    ) THEN
        RAISE EXCEPTION 'session_not_open' USING ERRCODE = '22023';
    END IF;

    SELECT COALESCE(sum(line_total), 0) INTO v_lines_total FROM public.pos_sale_items WHERE sale_id = v_sale.id;
    v_factor := CASE WHEN v_lines_total > 0 THEN v_sale.total / v_lines_total ELSE 0 END;

    FOR v_item IN SELECT * FROM jsonb_array_elements(COALESCE(p->'items', '[]'::jsonb)) LOOP
        v_qty := COALESCE((v_item->>'quantity')::INTEGER, 0);
        IF v_qty <= 0 THEN CONTINUE; END IF;

        SELECT * INTO v_line FROM public.pos_sale_items
        WHERE id = v_item->>'sale_item_id' AND sale_id = v_sale.id FOR UPDATE;
        IF NOT FOUND OR v_qty > v_line.quantity - v_line.returned_quantity THEN
            RAISE EXCEPTION 'invalid_return_quantity' USING ERRCODE = '22023';
        END IF;

        v_refund := v_refund + ROUND(v_line.line_total / v_line.quantity * v_qty * v_factor, 2);
        UPDATE public.pos_sale_items SET returned_quantity = returned_quantity + v_qty WHERE id = v_line.id;

        IF v_restock THEN
            IF v_line.variant_id IS NOT NULL
               AND EXISTS (SELECT 1 FROM public.product_variants WHERE id = v_line.variant_id) THEN
                PERFORM public.stock_apply(v_line.variant_id, v_sale.showroom_id, v_qty, 'pos_return', v_return_id, v_sale.receipt_no, v_actor);
            ELSIF v_line.variant_id IS NULL THEN
                UPDATE public.products SET stock = COALESCE(stock, 0) + v_qty WHERE id = v_line.product_id;
            END IF;
        END IF;

        v_done := v_done || jsonb_build_array(jsonb_build_object(
            'sale_item_id', v_line.id, 'title', v_line.title, 'quantity', v_qty));
    END LOOP;

    IF jsonb_array_length(v_done) = 0 THEN
        RAISE EXCEPTION 'no_items' USING ERRCODE = '22023';
    END IF;

    v_full := GREATEST(LEAST(v_refund, v_sale.total - v_sale.refunded_total), 0);
    -- What was never paid is not given back: the goods first cancel the bill's due.
    v_off_due := LEAST(v_sale.due_amount, v_full);
    IF v_asked IS NOT NULL THEN
        IF v_asked < 0 OR v_asked > v_full - v_off_due THEN
            RAISE EXCEPTION 'invalid_refund_amount' USING ERRCODE = '22023';
        END IF;
        v_refund := ROUND(v_asked, 2);
    ELSE
        v_refund := v_full - v_off_due;
    END IF;

    -- Cash leaves a drawer, so a cash refund needs an open one.
    IF v_method = 'cash' AND v_refund > 0 AND v_session IS NULL THEN
        RAISE EXCEPTION 'session_not_open' USING ERRCODE = '22023';
    END IF;

    INSERT INTO public.pos_returns (id, sale_id, reason, refund_amount, full_amount, due_cancelled, refund_method, restocked, items, created_by)
    VALUES (v_return_id, v_sale.id, NULLIF(btrim(COALESCE(p->>'reason', '')), ''), v_refund, v_full, v_off_due, v_method, v_restock, v_done, v_actor);

    IF v_refund > 0 THEN
        INSERT INTO public.pos_payments (sale_id, session_id, type, method, amount, reference, recorded_by)
        VALUES (v_sale.id, v_session, 'refund', v_method, v_refund, v_return_id, v_actor);
    END IF;

    SELECT COALESCE(sum(quantity - returned_quantity), 0) INTO v_left
    FROM public.pos_sale_items WHERE sale_id = v_sale.id;

    UPDATE public.pos_sales
    -- refunded_total = value taken off the sale, so total - refunded_total stays the net sale.
    SET refunded_total = refunded_total + v_refund + v_off_due,
        due_amount = due_amount - v_off_due,
        status = CASE WHEN v_left = 0 THEN 'refunded' ELSE 'partially_refunded' END
    WHERE id = v_sale.id;

    RETURN jsonb_build_object('return_id', v_return_id, 'refund_amount', v_refund, 'full_amount', v_full, 'due_cancelled', v_off_due);
END;
$$;

-- ----------------------------------------------------------------------
-- pos_sale_collect: money on an old bill, and/or the goods handed over.
--   { actor, sale_id, session_id, payments: [{ method, amount, reference }], handed_over }
-- Cash may be more than the due (the rest is change); other methods may not.
-- ----------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.pos_sale_collect(p JSONB)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_actor UUID := NULLIF(p->>'actor', '')::UUID;
    v_session TEXT := NULLIF(p->>'session_id', '');
    v_hand BOOLEAN := COALESCE((p->>'handed_over')::BOOLEAN, false);
    v_sale public.pos_sales%ROWTYPE;
    v_pay JSONB;
    v_amount NUMERIC;
    v_method TEXT;
    v_paid NUMERIC := 0;
    v_cash NUMERIC := 0;
    v_change NUMERIC := 0;
    v_change_out NUMERIC := 0;
    v_share NUMERIC;
BEGIN
    PERFORM set_config('app.actor_id', COALESCE(v_actor::TEXT, ''), true);

    -- Locked: two tills cannot both take the same due.
    SELECT * INTO v_sale FROM public.pos_sales WHERE id = p->>'sale_id' FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'sale_not_found' USING ERRCODE = '22023'; END IF;

    FOR v_pay IN SELECT * FROM jsonb_array_elements(COALESCE(p->'payments', '[]'::jsonb)) LOOP
        v_amount := ROUND(COALESCE((v_pay->>'amount')::NUMERIC, 0), 2);
        v_method := v_pay->>'method';
        IF v_amount <= 0 THEN CONTINUE; END IF;
        IF v_method IS NULL OR v_method NOT IN ('cash', 'card', 'bkash', 'nagad', 'other') THEN
            RAISE EXCEPTION 'invalid_payment_method' USING ERRCODE = '22023';
        END IF;
        v_paid := v_paid + v_amount;
        IF v_method = 'cash' THEN v_cash := v_cash + v_amount; END IF;
    END LOOP;

    IF v_paid > 0 THEN
        IF v_sale.due_amount <= 0 THEN RAISE EXCEPTION 'nothing_due' USING ERRCODE = '22023'; END IF;
        IF v_session IS NULL OR NOT EXISTS (SELECT 1 FROM public.pos_sessions WHERE id = v_session AND status = 'open') THEN
            RAISE EXCEPTION 'session_not_open' USING ERRCODE = '22023';
        END IF;
    ELSIF NOT (v_hand AND v_sale.pickup_status = 'waiting') THEN
        RAISE EXCEPTION 'invalid_amount' USING ERRCODE = '22023';
    END IF;

    v_change := GREATEST(v_paid - v_sale.due_amount, 0);
    v_change_out := v_change;
    IF v_change > v_cash THEN
        RAISE EXCEPTION 'overpaid_without_cash' USING ERRCODE = '22023';
    END IF;

    FOR v_pay IN SELECT * FROM jsonb_array_elements(COALESCE(p->'payments', '[]'::jsonb)) LOOP
        v_amount := ROUND(COALESCE((v_pay->>'amount')::NUMERIC, 0), 2);
        v_method := v_pay->>'method';
        IF v_method = 'cash' AND v_change > 0 THEN
            v_share := LEAST(v_change, v_amount);
            v_amount := v_amount - v_share;
            v_change := v_change - v_share;
        END IF;
        IF v_amount <= 0 THEN CONTINUE; END IF;
        INSERT INTO public.pos_payments (sale_id, session_id, type, method, amount, reference, recorded_by)
        VALUES (v_sale.id, v_session, 'charge', v_method, v_amount,
                NULLIF(btrim(COALESCE(v_pay->>'reference', '')), ''), v_actor);
    END LOOP;

    UPDATE public.pos_sales
    SET due_amount = due_amount - (v_paid - v_change_out),
        pickup_status = CASE WHEN v_hand THEN 'taken' ELSE pickup_status END,
        picked_up_at = CASE WHEN v_hand AND pickup_status = 'waiting' THEN now() ELSE picked_up_at END
    WHERE id = v_sale.id
    RETURNING * INTO v_sale;

    RETURN jsonb_build_object(
        'sale_id', v_sale.id,
        'receipt_no', v_sale.receipt_no,
        'taken', v_paid - v_change_out,
        'change_due', v_change_out,
        'due_amount', v_sale.due_amount,
        'pickup_status', v_sale.pickup_status
    );
END;
$$;

REVOKE ALL ON FUNCTION public.pos_create_sale(JSONB) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.pos_create_sale(JSONB) TO service_role;
REVOKE ALL ON FUNCTION public.pos_return_sale(JSONB) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.pos_return_sale(JSONB) TO service_role;
REVOKE ALL ON FUNCTION public.pos_sale_collect(JSONB) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.pos_sale_collect(JSONB) TO service_role;

NOTIFY pgrst, 'reload schema';
