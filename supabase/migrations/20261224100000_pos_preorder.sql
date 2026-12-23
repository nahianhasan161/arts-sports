-- ==========================================================
-- Shop bill: pre-order of supplier stock (owner, 2026-12-24)
--
-- A size that is not on the shelf but is at a supplier can be sold on the
-- shop bill: the customer pays an advance (or all), the shop brings it and
-- hands it over later. It uses what is already there: due + "collect later"
-- (20261223100000) and "to bring" (order_supply, 20261210100000).
--
--   order_supply.pos_sale_id / pos_sale_item_id   the shop bill line it is for
--                                                 (or order_id / order_item_id, as before)
--
-- pos_create_sale():      `allow_supplier`: our shelf first, the rest from a supplier.
--                         The bill is then always "collect later".
-- order_supply_receive(): a shop bill's piece leaves the shelf again at once (it is sold).
-- pos_sale_collect():     handing over also books pieces nobody marked as arrived.
-- pos_return_sale():      pieces not brought yet are cancelled, not put on the shelf.
--
-- The supplier's open count already takes off order_supply rows, so a
-- pre-ordered piece is not sold again on the website or at the register.
-- Needs 20261223100000 and 20261210100000. Safe to re-run.
-- ==========================================================

ALTER TABLE public.order_supply
    ADD COLUMN IF NOT EXISTS pos_sale_id TEXT REFERENCES public.pos_sales(id) ON DELETE CASCADE,
    ADD COLUMN IF NOT EXISTS pos_sale_item_id TEXT REFERENCES public.pos_sale_items(id) ON DELETE CASCADE;
ALTER TABLE public.order_supply ALTER COLUMN order_id DROP NOT NULL;
ALTER TABLE public.order_supply ALTER COLUMN order_item_id DROP NOT NULL;
ALTER TABLE public.order_supply DROP CONSTRAINT IF EXISTS order_supply_owner_check;
ALTER TABLE public.order_supply ADD CONSTRAINT order_supply_owner_check CHECK (
    (order_id IS NOT NULL AND order_item_id IS NOT NULL AND pos_sale_id IS NULL AND pos_sale_item_id IS NULL)
    OR (order_id IS NULL AND order_item_id IS NULL AND pos_sale_id IS NOT NULL AND pos_sale_item_id IS NOT NULL));
CREATE INDEX IF NOT EXISTS order_supply_pos_sale_idx ON public.order_supply (pos_sale_id) WHERE pos_sale_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS order_supply_pos_item_idx ON public.order_supply (pos_sale_item_id) WHERE pos_sale_item_id IS NOT NULL;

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
    -- Pieces not on the shelf may come from a supplier (a pre-order). Those are always collected later.
    v_supply BOOLEAN := COALESCE((p->>'allow_supplier')::BOOLEAN, false);
    v_later BOOLEAN := COALESCE((p->>'pickup_later')::BOOLEAN, false) OR v_supply;
    v_change_out NUMERIC := 0;
    v_item_id TEXT;
    v_own INTEGER;
    v_left INTEGER;
    v_take INTEGER;
    v_sup RECORD;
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
        ) RETURNING id INTO v_item_id;

        IF v_row.item->>'variant_id' IS NOT NULL THEN
            v_own := v_qty;
            IF v_supply THEN
                -- Ours first; what is missing is brought from a supplier.
                SELECT GREATEST(quantity - COALESCE(reserved_quantity, 0), 0) INTO v_own
                FROM public.product_stock
                WHERE variant_id = v_row.item->>'variant_id' AND showroom_id = v_showroom
                FOR UPDATE;
                v_own := LEAST(COALESCE(v_own, 0), v_qty);
            END IF;
            BEGIN
                PERFORM public.stock_apply(v_row.item->>'variant_id', v_showroom, -v_own, 'pos_sale', v_sale_id, v_receipt, v_actor);
            EXCEPTION WHEN SQLSTATE 'P0001' THEN
                RAISE EXCEPTION 'insufficient_stock:%', concat_ws(' ', v_row.item->>'title', v_row.item->>'label')
                    USING ERRCODE = 'P0001';
            END;

            -- Same choice as a website order: a supplier that has all of it, then the
            -- quickest, then the cheapest. The row lock makes two sales of the last piece wait.
            v_left := v_qty - v_own;
            IF v_left > 0 THEN
                FOR v_sup IN
                    SELECT ss.supplier_id, ss.quantity, ss.unit_cost
                    FROM public.supplier_stock ss
                    JOIN public.suppliers su ON su.id = ss.supplier_id AND su.is_active
                    WHERE ss.variant_id = v_row.item->>'variant_id' AND ss.quantity > 0
                    ORDER BY (ss.quantity - public.supplier_held(ss.variant_id, ss.supplier_id) >= v_left) DESC,
                             su.lead_days, ss.unit_cost NULLS LAST, ss.supplier_id
                    FOR UPDATE OF ss
                LOOP
                    EXIT WHEN v_left <= 0;
                    v_take := LEAST(v_left, v_sup.quantity - public.supplier_held(v_row.item->>'variant_id', v_sup.supplier_id));
                    CONTINUE WHEN v_take <= 0;
                    INSERT INTO public.order_supply (pos_sale_id, pos_sale_item_id, variant_id, supplier_id, quantity, unit_cost)
                    VALUES (v_sale_id, v_item_id, v_row.item->>'variant_id', v_sup.supplier_id, v_take, v_sup.unit_cost);
                    v_left := v_left - v_take;
                END LOOP;
            END IF;
            IF v_left > 0 THEN
                RAISE EXCEPTION 'insufficient_stock:%', concat_ws(' ', v_row.item->>'title', v_row.item->>'label')
                    USING ERRCODE = 'P0001';
            END IF;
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
    v_rest INTEGER;
    v_sup RECORD;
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

        -- Pre-ordered pieces that were never brought: stop bringing them. Only the others go back on the shelf.
        v_rest := v_qty;
        FOR v_sup IN
            SELECT id, quantity FROM public.order_supply
            WHERE pos_sale_item_id = v_line.id AND status = 'to_bring' ORDER BY created_at DESC, id FOR UPDATE
        LOOP
            EXIT WHEN v_rest <= 0;
            IF v_sup.quantity <= v_rest THEN
                UPDATE public.order_supply SET status = 'cancelled' WHERE id = v_sup.id;
            ELSE
                UPDATE public.order_supply SET quantity = quantity - v_rest WHERE id = v_sup.id;
            END IF;
            v_rest := v_rest - LEAST(v_sup.quantity, v_rest);
        END LOOP;

        IF v_restock AND v_rest > 0 THEN
            IF v_line.variant_id IS NOT NULL
               AND EXISTS (SELECT 1 FROM public.product_variants WHERE id = v_line.variant_id) THEN
                PERFORM public.stock_apply(v_line.variant_id, v_sale.showroom_id, v_rest, 'pos_return', v_return_id, v_sale.receipt_no, v_actor);
            ELSIF v_line.variant_id IS NULL THEN
                UPDATE public.products SET stock = COALESCE(stock, 0) + v_rest WHERE id = v_line.product_id;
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
    v_sup RECORD;
    v_buy TEXT[] := '{}';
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

    -- Handing over a pre-order nobody marked as arrived. If the piece is free on this shop's
    -- shelf it was already booked in; else it came straight from the supplier: book that purchase.
    IF v_hand AND v_sale.pickup_status = 'waiting' THEN
        FOR v_sup IN
            SELECT id, variant_id, quantity FROM public.order_supply
            WHERE pos_sale_id = v_sale.id AND status = 'to_bring' ORDER BY created_at, id
        LOOP
            IF EXISTS (SELECT 1 FROM public.product_stock
                       WHERE variant_id = v_sup.variant_id AND showroom_id = v_sale.showroom_id
                         AND quantity - COALESCE(reserved_quantity, 0) >= v_sup.quantity) THEN
                PERFORM public.order_supply_receive(jsonb_build_object(
                    'actor', p->>'actor', 'ids', jsonb_build_array(v_sup.id), 'showroom_id', v_sale.showroom_id, 'mode', 'stock'));
            ELSE
                v_buy := v_buy || v_sup.id;
            END IF;
        END LOOP;
        IF cardinality(v_buy) > 0 THEN
            PERFORM public.order_supply_receive(jsonb_build_object(
                'actor', p->>'actor', 'ids', to_jsonb(v_buy), 'showroom_id', v_sale.showroom_id, 'mode', 'purchase'));
        END IF;
    END IF;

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

CREATE OR REPLACE FUNCTION public.order_supply_receive(p JSONB)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_ids TEXT[] := ARRAY(SELECT DISTINCT jsonb_array_elements_text(COALESCE(p->'ids', '[]'::jsonb)));
    v_showroom TEXT := p->>'showroom_id';
    v_actor UUID := NULLIF(p->>'actor', '')::UUID;
    v_mode TEXT := COALESCE(NULLIF(p->>'mode', ''), 'purchase');
    v_open INTEGER;
    v_receipt TEXT;
    v_receipts JSONB := '[]'::jsonb;
    v_res TEXT;
    g RECORD;
    l RECORD;
BEGIN
    IF COALESCE(array_length(v_ids, 1), 0) = 0 THEN RAISE EXCEPTION 'no_items' USING ERRCODE = '22023'; END IF;
    IF v_mode NOT IN ('purchase', 'stock') THEN RAISE EXCEPTION 'invalid_mode' USING ERRCODE = '22023'; END IF;
    IF NOT EXISTS (SELECT 1 FROM public.showrooms WHERE id = v_showroom AND is_active) THEN
        RAISE EXCEPTION 'showroom_not_found' USING ERRCODE = '22023';
    END IF;

    -- Locked first, so a double click cannot book the same goods twice.
    PERFORM 1 FROM public.order_supply WHERE id = ANY (v_ids) ORDER BY id FOR UPDATE;
    SELECT count(*) INTO v_open FROM public.order_supply
    WHERE id = ANY (v_ids) AND status = 'to_bring' AND variant_id IS NOT NULL;
    IF v_open <> array_length(v_ids, 1) THEN RAISE EXCEPTION 'supply_not_open' USING ERRCODE = '22023'; END IF;

    IF v_mode = 'purchase' THEN
        FOR g IN
            SELECT os.supplier_id, string_agg(DISTINCT COALESCE(os.order_id, ps.receipt_no), ', ') AS orders,
                   jsonb_agg(jsonb_build_object(
                       'variant_id', os.variant_id, 'quantity', os.quantity,
                       'unit_cost', COALESCE(NULLIF(p->'costs'->>os.id, ''), os.unit_cost::TEXT, '')) ORDER BY os.id) AS items,
                   array_agg(os.id) AS ids
            FROM public.order_supply os LEFT JOIN public.pos_sales ps ON ps.id = os.pos_sale_id
            WHERE os.id = ANY (v_ids) GROUP BY os.supplier_id
        LOOP
            -- Raises supplier_not_found for a deleted supplier.
            v_receipt := public.supplier_purchase(jsonb_build_object(
                'actor', p->>'actor', 'supplier_id', g.supplier_id, 'showroom_id', v_showroom,
                'note', left('For order ' || g.orders, 500), 'items', g.items));
            UPDATE public.order_supply SET receipt_id = v_receipt WHERE id = ANY (g.ids);
            v_receipts := v_receipts || to_jsonb(v_receipt);
        END LOOP;
    END IF;

    FOR l IN SELECT * FROM public.order_supply WHERE id = ANY (v_ids) ORDER BY id LOOP
        IF l.pos_sale_id IS NOT NULL THEN
            -- A shop bill: the piece is already sold, so it leaves the shelf at once and waits for its owner.
            PERFORM public.stock_apply(l.variant_id, v_showroom, -l.quantity, 'pos_sale', l.pos_sale_id,
                                       (SELECT receipt_no FROM public.pos_sales WHERE id = l.pos_sale_id), v_actor);
            CONTINUE;
        END IF;
        UPDATE public.product_stock
        SET reserved_quantity = reserved_quantity + l.quantity, updated_at = now()
        WHERE variant_id = l.variant_id AND showroom_id = v_showroom
          AND quantity - reserved_quantity >= l.quantity;
        IF NOT FOUND THEN RAISE EXCEPTION 'insufficient_stock:%', l.variant_id USING ERRCODE = 'P0001'; END IF;

        INSERT INTO public.stock_reservations (variant_id, showroom_id, order_item_id, quantity, status, expires_at)
        VALUES (l.variant_id, v_showroom, l.order_item_id, l.quantity, 'reserved', now() + interval '30 minutes')
        RETURNING id INTO v_res;
        INSERT INTO public.inventory_movements (variant_id, showroom_id, delta, reason, reference_id)
        VALUES (l.variant_id, v_showroom, 0, 'reservation', v_res);
    END LOOP;

    UPDATE public.order_supply SET status = 'received', received_by = v_actor, received_at = now() WHERE id = ANY (v_ids);
    RETURN jsonb_build_object('received', v_open, 'receipts', v_receipts);
END;
$$;

REVOKE ALL ON FUNCTION public.pos_create_sale(JSONB) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.pos_create_sale(JSONB) TO service_role;
REVOKE ALL ON FUNCTION public.pos_return_sale(JSONB) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.pos_return_sale(JSONB) TO service_role;
REVOKE ALL ON FUNCTION public.pos_sale_collect(JSONB) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.pos_sale_collect(JSONB) TO service_role;
REVOKE ALL ON FUNCTION public.order_supply_receive(JSONB) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.order_supply_receive(JSONB) TO service_role;

NOTIFY pgrst, 'reload schema';
