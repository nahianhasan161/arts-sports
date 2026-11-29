-- ==========================================================
-- Loyalty points (Phase 5)
--
-- Every customer (one row per phone in `customers`) keeps a points balance.
-- Points are earned on what was paid and spent as a discount, in the shop,
-- on the website and on custom-jersey orders. Owner's rules (2026-11-29),
-- all editable in app_settings:
--   loyalty_points_per_100     1    points per ৳100 paid (delivery not counted)
--   loyalty_point_value        1    ৳ off per point
--   loyalty_min_redeem         100  fewest points that can be spent at once
--   loyalty_max_redeem_percent 20   most of a bill (goods, not delivery) paid with points
--   loyalty_enabled            1    0 = nothing earned or spent
-- Points never expire.
--
-- When points move:
--   shop bill    earned and spent at the sale; a return takes back the same
--                share of earned points and gives back the same share of spent ones
--   website      spent at checkout (signed-in customer only), earned when the
--                order is delivered; cancelled/returned gives spent points back
--                and takes earned ones back
--   custom order spent by staff (custom_order_use_points), earned when
--                delivered; rejected/cancelled gives them back
--
-- Every move is a row in loyalty_moves; customers.points_balance is the sum.
-- Safe to re-run.
-- ==========================================================

INSERT INTO public.app_settings (key, value) VALUES
    ('loyalty_enabled',            '1'),
    ('loyalty_points_per_100',     '1'),
    ('loyalty_point_value',        '1'),
    ('loyalty_min_redeem',         '100'),
    ('loyalty_max_redeem_percent', '20')
ON CONFLICT (key) DO NOTHING;

ALTER TABLE public.customers
    ADD COLUMN IF NOT EXISTS points_balance INTEGER NOT NULL DEFAULT 0;

ALTER TABLE public.pos_sales
    ADD COLUMN IF NOT EXISTS points_used INTEGER NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS points_discount NUMERIC(12, 2) NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS points_earned INTEGER NOT NULL DEFAULT 0;

ALTER TABLE public.orders
    ADD COLUMN IF NOT EXISTS points_used INTEGER NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS points_discount NUMERIC(12, 2) NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS points_earned INTEGER NOT NULL DEFAULT 0;

ALTER TABLE public.custom_orders
    ADD COLUMN IF NOT EXISTS points_used INTEGER NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS points_discount NUMERIC(12, 2) NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS points_earned INTEGER NOT NULL DEFAULT 0;

-- points > 0 adds, < 0 takes away. balance_after = customers.points_balance
-- right after this row.
CREATE TABLE IF NOT EXISTS public.loyalty_moves (
    id TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
    customer_id TEXT NOT NULL REFERENCES public.customers(id) ON DELETE CASCADE,
    points INTEGER NOT NULL CHECK (points <> 0),
    balance_after INTEGER NOT NULL,
    kind TEXT NOT NULL CHECK (kind IN ('earn', 'redeem', 'reverse_earn', 'refund_redeem', 'adjust')),
    source TEXT NOT NULL CHECK (source IN ('pos_sale', 'order', 'custom_order', 'manual')),
    source_id TEXT,
    -- ৳ involved: the amount points were earned on, or the discount they gave.
    amount NUMERIC(12, 2),
    note TEXT,
    created_by UUID,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS loyalty_moves_customer_idx ON public.loyalty_moves (customer_id, created_at DESC);
CREATE INDEX IF NOT EXISTS loyalty_moves_source_idx ON public.loyalty_moves (source, source_id);

ALTER TABLE public.loyalty_moves ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Customers read own points" ON public.loyalty_moves;
CREATE POLICY "Customers read own points" ON public.loyalty_moves
    FOR SELECT USING (EXISTS (
        SELECT 1 FROM public.customers c
        WHERE c.id = loyalty_moves.customer_id AND c.user_id IS NOT NULL AND c.user_id = auth.uid()
    ));
DROP POLICY IF EXISTS "Admins read points" ON public.loyalty_moves;
CREATE POLICY "Admins read points" ON public.loyalty_moves
    FOR SELECT USING (public.is_admin());
-- Rows are written only by the functions below (service role / SECURITY DEFINER).

-- ----------------------------------------------------------------------
-- Rules, read in one place.
-- ----------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.loyalty_rules()
RETURNS JSONB
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
    SELECT jsonb_build_object(
        'enabled',             public.setting_numeric('loyalty_enabled', 1) <> 0,
        'points_per_100',      GREATEST(public.setting_numeric('loyalty_points_per_100', 1), 0),
        'point_value',         GREATEST(public.setting_numeric('loyalty_point_value', 1), 0),
        'min_redeem',          GREATEST(public.setting_numeric('loyalty_min_redeem', 100), 1),
        'max_redeem_percent',  LEAST(GREATEST(public.setting_numeric('loyalty_max_redeem_percent', 20), 0), 100)
    );
$$;
GRANT EXECUTE ON FUNCTION public.loyalty_rules() TO anon, authenticated, service_role;

-- Points earned on an amount paid (whole points, rounded down).
CREATE OR REPLACE FUNCTION public.loyalty_points_for(p_amount NUMERIC)
RETURNS INTEGER
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE r JSONB := public.loyalty_rules();
BEGIN
    IF NOT (r->>'enabled')::BOOLEAN OR COALESCE(p_amount, 0) <= 0 THEN RETURN 0; END IF;
    RETURN FLOOR(p_amount * (r->>'points_per_100')::NUMERIC / 100)::INTEGER;
END;
$$;

-- ----------------------------------------------------------------------
-- loyalty_move: the only way a balance changes.
-- Taking points away below zero is refused, except when earned points are
-- taken back after a return (the customer may already have spent them; the
-- next purchases fill the gap).
-- Errors: customer_not_found, points_over_balance:<balance>
-- ----------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.loyalty_move(
    p_customer TEXT, p_points INTEGER, p_kind TEXT, p_source TEXT,
    p_source_id TEXT DEFAULT NULL, p_amount NUMERIC DEFAULT NULL,
    p_note TEXT DEFAULT NULL, p_actor UUID DEFAULT NULL
)
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_balance INTEGER;
BEGIN
    SELECT points_balance INTO v_balance FROM public.customers WHERE id = p_customer FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'customer_not_found' USING ERRCODE = '22023'; END IF;
    IF COALESCE(p_points, 0) = 0 THEN RETURN v_balance; END IF;
    IF p_points < 0 AND p_kind <> 'reverse_earn' AND v_balance + p_points < 0 THEN
        RAISE EXCEPTION 'points_over_balance:%', v_balance USING ERRCODE = '22023';
    END IF;

    PERFORM set_config('app.loyalty_move', '1', true);
    UPDATE public.customers SET points_balance = points_balance + p_points
    WHERE id = p_customer RETURNING points_balance INTO v_balance;
    PERFORM set_config('app.loyalty_move', '', true);

    INSERT INTO public.loyalty_moves (customer_id, points, balance_after, kind, source, source_id, amount, note, created_by)
    VALUES (p_customer, p_points, v_balance, p_kind, p_source, p_source_id, p_amount,
            NULLIF(btrim(COALESCE(p_note, '')), ''), p_actor);
    RETURN v_balance;
END;
$$;

-- The balance changes only through loyalty_move (so every point has a row).
CREATE OR REPLACE FUNCTION public.customers_points_guard()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
    IF NEW.points_balance IS DISTINCT FROM OLD.points_balance
       AND COALESCE(current_setting('app.loyalty_move', true), '') <> '1' THEN
        RAISE EXCEPTION 'points_change_through_ledger' USING ERRCODE = '22023';
    END IF;
    RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS customers_points_guard ON public.customers;
CREATE TRIGGER customers_points_guard
    BEFORE UPDATE OF points_balance ON public.customers
    FOR EACH ROW EXECUTE FUNCTION public.customers_points_guard();

-- ----------------------------------------------------------------------
-- loyalty_redeem_value: what spending p_points on a bill of p_bill (goods
-- only) is worth in ৳, or why it can't be done.
-- Errors: points_off, points_min:<min>, points_over_balance:<balance>,
--         points_over_limit:<most points allowed on this bill>
-- ----------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.loyalty_redeem_value(p_customer TEXT, p_points INTEGER, p_bill NUMERIC)
RETURNS NUMERIC
LANGUAGE plpgsql STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    r JSONB := public.loyalty_rules();
    v_value NUMERIC := (r->>'point_value')::NUMERIC;
    v_min INTEGER := (r->>'min_redeem')::INTEGER;
    v_max INTEGER;
    v_balance INTEGER;
BEGIN
    IF COALESCE(p_points, 0) <= 0 THEN RETURN 0; END IF;
    IF NOT (r->>'enabled')::BOOLEAN OR v_value <= 0 THEN
        RAISE EXCEPTION 'points_off' USING ERRCODE = '22023';
    END IF;
    SELECT points_balance INTO v_balance FROM public.customers WHERE id = p_customer;
    IF NOT FOUND THEN RAISE EXCEPTION 'customer_not_found' USING ERRCODE = '22023'; END IF;
    IF p_points < v_min THEN RAISE EXCEPTION 'points_min:%', v_min USING ERRCODE = '22023'; END IF;
    IF p_points > v_balance THEN RAISE EXCEPTION 'points_over_balance:%', v_balance USING ERRCODE = '22023'; END IF;
    v_max := FLOOR(GREATEST(COALESCE(p_bill, 0), 0) * (r->>'max_redeem_percent')::NUMERIC / 100 / v_value)::INTEGER;
    IF p_points > v_max THEN RAISE EXCEPTION 'points_over_limit:%', v_max USING ERRCODE = '22023'; END IF;
    RETURN ROUND(p_points * v_value, 2);
END;
$$;

-- How many points of a kind already moved for one bill/order (absolute value).
CREATE OR REPLACE FUNCTION public.loyalty_moved(p_source TEXT, p_source_id TEXT, p_kind TEXT)
RETURNS INTEGER
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
    SELECT COALESCE(abs(sum(points)), 0)::INTEGER FROM public.loyalty_moves
    WHERE source = p_source AND source_id = p_source_id AND kind = p_kind;
$$;

-- Undo what a bill/order did to the balance, up to a share (0..1) of it:
-- earned points taken back, spent points given back. Called again with a
-- bigger share it only moves the difference.
CREATE OR REPLACE FUNCTION public.loyalty_unwind(
    p_customer TEXT, p_source TEXT, p_source_id TEXT,
    p_earned INTEGER, p_used INTEGER, p_share NUMERIC, p_note TEXT DEFAULT NULL
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_share NUMERIC := LEAST(GREATEST(COALESCE(p_share, 0), 0), 1);
    v_delta INTEGER;
BEGIN
    IF p_customer IS NULL THEN RETURN; END IF;
    v_delta := ROUND(COALESCE(p_earned, 0) * v_share)::INTEGER - public.loyalty_moved(p_source, p_source_id, 'reverse_earn');
    IF v_delta > 0 THEN
        PERFORM public.loyalty_move(p_customer, -v_delta, 'reverse_earn', p_source, p_source_id, NULL, p_note,
                                    NULLIF(current_setting('app.actor_id', true), '')::UUID);
    END IF;
    v_delta := ROUND(COALESCE(p_used, 0) * v_share)::INTEGER - public.loyalty_moved(p_source, p_source_id, 'refund_redeem');
    IF v_delta > 0 THEN
        PERFORM public.loyalty_move(p_customer, v_delta, 'refund_redeem', p_source, p_source_id, NULL, p_note,
                                    NULLIF(current_setting('app.actor_id', true), '')::UUID);
    END IF;
END;
$$;

-- ----------------------------------------------------------------------
-- Manual change by staff (reason required).
--   { actor, customer_id, points (+/-), note }
-- ----------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.loyalty_adjust(p JSONB)
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_actor UUID := NULLIF(p->>'actor', '')::UUID;
    v_points INTEGER := COALESCE(NULLIF(p->>'points', '')::INTEGER, 0);
    v_note TEXT := NULLIF(btrim(COALESCE(p->>'note', '')), '');
BEGIN
    PERFORM set_config('app.actor_id', COALESCE(v_actor::TEXT, ''), true);
    IF v_points = 0 THEN RAISE EXCEPTION 'invalid_points' USING ERRCODE = '22023'; END IF;
    IF v_note IS NULL THEN RAISE EXCEPTION 'reason_required' USING ERRCODE = '22023'; END IF;
    PERFORM set_config('app.audit_reason', v_note, true);
    RETURN public.loyalty_move(p->>'customer_id', v_points, 'adjust', 'manual', NULL, NULL, v_note, v_actor);
END;
$$;

-- ----------------------------------------------------------------------
-- Shop bill: pos_create_sale() from 20261114100000, re-created with points.
-- New input: points (whole points to spend; needs customer_phone).
-- Points come off after the line and bill discounts and do not count
-- against the cashier's discount limit. Points are earned on the total paid.
-- ----------------------------------------------------------------------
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
    v_total := v_lines_total - v_bill_discount;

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
        points_used, points_discount, points_earned
    ) VALUES (
        v_sale_id, v_session.id, v_showroom, v_customer_id,
        NULLIF(btrim(COALESCE(p->>'customer_name', '')), ''), v_phone,
        v_subtotal, v_manual, v_coupon_id, v_coupon_name, v_coupon_total,
        v_total, v_cash, v_change, NULLIF(btrim(COALESCE(p->>'note', '')), ''), v_actor,
        CASE WHEN v_points_disc > 0 THEN v_points ELSE 0 END, v_points_disc, v_earned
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

-- A shop return takes back the same share of earned points and gives back
-- the same share of spent ones (share = refunded / bill total).
CREATE OR REPLACE FUNCTION public.pos_sales_points_on_refund()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
    IF NEW.customer_id IS NOT NULL AND (NEW.points_earned > 0 OR NEW.points_used > 0)
       AND NEW.refunded_total > OLD.refunded_total THEN
        PERFORM public.loyalty_unwind(
            NEW.customer_id, 'pos_sale', NEW.id, NEW.points_earned, NEW.points_used,
            CASE WHEN NEW.total > 0 THEN NEW.refunded_total / NEW.total ELSE 1 END,
            NEW.receipt_no || ' return');
    END IF;
    RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS pos_sales_points_on_refund ON public.pos_sales;
CREATE TRIGGER pos_sales_points_on_refund
    AFTER UPDATE OF refunded_total ON public.pos_sales
    FOR EACH ROW EXECUTE FUNCTION public.pos_sales_points_on_refund();

-- ----------------------------------------------------------------------
-- Website checkout: create_order_with_points(payload) = the order RPC, then
-- points off in the same transaction. payload.points = points to spend.
-- Only the signed-in owner of the customer row (customers.user_id) may spend
-- its points, so knowing a phone number is not enough.
-- The free-delivery rule still looks at the goods total before points.
-- Errors: points_login_required, points_not_yours, and loyalty_redeem_value's.
-- ----------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.create_order_with_points(payload JSONB)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_points INTEGER := GREATEST(COALESCE(NULLIF(payload->>'points', '')::INTEGER, 0), 0);
    v_out JSONB;
    v_order public.orders%ROWTYPE;
    v_owner UUID;
    v_value NUMERIC;
BEGIN
    IF v_points > 0 AND auth.uid() IS NULL THEN
        RAISE EXCEPTION 'points_login_required' USING ERRCODE = '22023';
    END IF;

    v_out := public.create_order_with_reservations(payload - 'points');
    IF v_points = 0 THEN RETURN v_out; END IF;

    SELECT * INTO v_order FROM public.orders WHERE id = v_out->>'order_id' FOR UPDATE;
    SELECT user_id INTO v_owner FROM public.customers WHERE id = v_order.customer_id;
    IF v_order.customer_id IS NULL OR v_owner IS DISTINCT FROM auth.uid() THEN
        RAISE EXCEPTION 'points_not_yours' USING ERRCODE = '22023';
    END IF;

    v_value := LEAST(public.loyalty_redeem_value(v_order.customer_id, v_points, v_order.subtotal), v_order.subtotal);
    UPDATE public.orders
    SET points_used = v_points, points_discount = v_value, total_amount = total_amount - v_value
    WHERE id = v_order.id;
    PERFORM public.loyalty_move(v_order.customer_id, -v_points, 'redeem', 'order', v_order.id, v_value, v_order.id, auth.uid());

    RETURN v_out || jsonb_build_object(
        'points_used', v_points,
        'points_discount', v_value,
        'total_amount', (v_out->>'total_amount')::NUMERIC - v_value
    );
END;
$$;
REVOKE ALL ON FUNCTION public.create_order_with_points(JSONB) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.create_order_with_points(JSONB) TO anon, authenticated, service_role;

-- Website order: points earned when delivered (on the goods paid, delivery
-- not counted); cancelled or returned undoes the order's points.
CREATE OR REPLACE FUNCTION public.orders_points_on_status()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_paid NUMERIC;
BEGIN
    IF NEW.customer_id IS NULL OR NEW.status IS NOT DISTINCT FROM OLD.status THEN RETURN NEW; END IF;

    IF NEW.status = 'delivered' AND NEW.points_earned = 0 THEN
        v_paid := GREATEST(NEW.total_amount - COALESCE(NEW.shipping_fee, 0), 0);
        NEW.points_earned := public.loyalty_points_for(v_paid);
        IF NEW.points_earned > 0 THEN
            PERFORM public.loyalty_move(NEW.customer_id, NEW.points_earned, 'earn', 'order', NEW.id, v_paid, NEW.id,
                                        NULLIF(current_setting('app.actor_id', true), '')::UUID);
        END IF;
    ELSIF NEW.status IN ('cancelled', 'returned') AND OLD.status NOT IN ('cancelled', 'returned') THEN
        PERFORM public.loyalty_unwind(NEW.customer_id, 'order', NEW.id, NEW.points_earned, NEW.points_used, 1,
                                      NEW.id || ' ' || NEW.status);
    END IF;
    RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS orders_points_on_status ON public.orders;
CREATE TRIGGER orders_points_on_status
    BEFORE UPDATE OF status ON public.orders
    FOR EACH ROW EXECUTE FUNCTION public.orders_points_on_status();

-- ----------------------------------------------------------------------
-- Custom jersey order: staff spend points once the price is set.
--   { actor, order_id, points }   points = 0 gives back what was spent.
-- Points count against the agreed price (delivery not counted), and the
-- order total can't drop below what has been paid already.
-- Errors: order_not_found, not_payable, points_more_than_due:<৳>, and loyalty_redeem_value's.
-- ----------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.custom_order_use_points(p JSONB)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_actor UUID := NULLIF(p->>'actor', '')::UUID;
    v_points INTEGER := GREATEST(COALESCE(NULLIF(p->>'points', '')::INTEGER, 0), 0);
    v_order public.custom_orders%ROWTYPE;
    v_value NUMERIC := 0;
    v_paid NUMERIC;
    v_balance INTEGER;
BEGIN
    PERFORM set_config('app.actor_id', COALESCE(v_actor::TEXT, ''), true);
    SELECT * INTO v_order FROM public.custom_orders WHERE id = NULLIF(p->>'order_id', '') FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'order_not_found' USING ERRCODE = '22023'; END IF;
    IF v_order.customer_id IS NULL THEN RAISE EXCEPTION 'points_need_customer' USING ERRCODE = '22023'; END IF;
    IF v_order.final_price IS NULL OR v_order.status IN ('delivered', 'rejected', 'cancelled') THEN
        RAISE EXCEPTION 'not_payable' USING ERRCODE = '22023';
    END IF;

    -- Give back what was spent before, then spend the new amount.
    IF v_order.points_used > 0 THEN
        PERFORM public.loyalty_move(v_order.customer_id, v_order.points_used, 'refund_redeem', 'custom_order',
                                    v_order.id, v_order.points_discount, v_order.order_number || ' points changed', v_actor);
    END IF;
    IF v_points > 0 THEN
        v_value := LEAST(public.loyalty_redeem_value(v_order.customer_id, v_points, v_order.final_price), v_order.final_price);
        v_paid := public.custom_order_paid(v_order.id);
        IF v_order.final_price + v_order.delivery_charge - v_value < v_paid - 0.001 THEN
            RAISE EXCEPTION 'points_more_than_due:%', GREATEST(v_order.final_price + v_order.delivery_charge - v_paid, 0)
                USING ERRCODE = '22023';
        END IF;
        PERFORM public.loyalty_move(v_order.customer_id, -v_points, 'redeem', 'custom_order', v_order.id, v_value,
                                    v_order.order_number, v_actor);
    END IF;

    UPDATE public.custom_orders
    SET points_used = v_points, points_discount = v_value, updated_at = now()
    WHERE id = v_order.id;

    SELECT points_balance INTO v_balance FROM public.customers WHERE id = v_order.customer_id;
    RETURN jsonb_build_object('points_used', v_points, 'points_discount', v_value, 'points_balance', v_balance);
END;
$$;
REVOKE ALL ON FUNCTION public.custom_order_use_points(JSONB) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.custom_order_use_points(JSONB) TO service_role;

-- Custom order: earned when delivered (agreed price less points), undone when
-- rejected or cancelled.
CREATE OR REPLACE FUNCTION public.custom_orders_points_on_status()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_paid NUMERIC;
BEGIN
    IF NEW.customer_id IS NULL OR NEW.status IS NOT DISTINCT FROM OLD.status THEN RETURN NEW; END IF;

    IF NEW.status = 'delivered' AND NEW.points_earned = 0 THEN
        v_paid := GREATEST(COALESCE(NEW.final_price, 0) - NEW.points_discount, 0);
        NEW.points_earned := public.loyalty_points_for(v_paid);
        IF NEW.points_earned > 0 THEN
            PERFORM public.loyalty_move(NEW.customer_id, NEW.points_earned, 'earn', 'custom_order', NEW.id, v_paid,
                                        NEW.order_number, NULLIF(current_setting('app.actor_id', true), '')::UUID);
        END IF;
    ELSIF NEW.status IN ('rejected', 'cancelled') AND OLD.status NOT IN ('rejected', 'cancelled') THEN
        -- Points on a custom order can be changed several times (custom_order_use_points
        -- gives back before spending again), so undo what the row says now, not a running total.
        IF NEW.points_earned > 0 THEN
            PERFORM public.loyalty_move(NEW.customer_id, -NEW.points_earned, 'reverse_earn', 'custom_order', NEW.id, NULL,
                                        NEW.order_number || ' ' || NEW.status, NULLIF(current_setting('app.actor_id', true), '')::UUID);
        END IF;
        IF NEW.points_used > 0 THEN
            PERFORM public.loyalty_move(NEW.customer_id, NEW.points_used, 'refund_redeem', 'custom_order', NEW.id, NEW.points_discount,
                                        NEW.order_number || ' ' || NEW.status, NULLIF(current_setting('app.actor_id', true), '')::UUID);
        END IF;
    END IF;
    RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS custom_orders_points_on_status ON public.custom_orders;
CREATE TRIGGER custom_orders_points_on_status
    BEFORE UPDATE OF status ON public.custom_orders
    FOR EACH ROW EXECUTE FUNCTION public.custom_orders_points_on_status();

-- Custom order price changed after points were spent: keep within the cap
-- (max % of the new price); the points over it go back to the customer, and
-- all of them when what is left is under the minimum.
CREATE OR REPLACE FUNCTION public.custom_orders_points_on_price()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    r JSONB := public.loyalty_rules();
    v_value NUMERIC := (r->>'point_value')::NUMERIC;
    v_max INTEGER := 0;
BEGIN
    IF NEW.points_used <= 0 OR NEW.customer_id IS NULL OR NEW.final_price IS NOT DISTINCT FROM OLD.final_price THEN
        RETURN NEW;
    END IF;
    IF v_value > 0 THEN
        v_max := FLOOR(GREATEST(COALESCE(NEW.final_price, 0), 0) * (r->>'max_redeem_percent')::NUMERIC / 100 / v_value)::INTEGER;
    END IF;
    IF NEW.points_used <= v_max THEN RETURN NEW; END IF;
    IF v_max < (r->>'min_redeem')::INTEGER THEN v_max := 0; END IF;

    PERFORM public.loyalty_move(NEW.customer_id, NEW.points_used - v_max, 'refund_redeem', 'custom_order', NEW.id, NULL,
                                NEW.order_number || ' price changed', NULLIF(current_setting('app.actor_id', true), '')::UUID);
    NEW.points_used := v_max;
    NEW.points_discount := ROUND(v_max * v_value, 2);
    RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS custom_orders_points_on_price ON public.custom_orders;
CREATE TRIGGER custom_orders_points_on_price
    BEFORE UPDATE OF final_price ON public.custom_orders
    FOR EACH ROW EXECUTE FUNCTION public.custom_orders_points_on_price();

-- custom_order_take_payment() from 20261119110000, re-created so the amount due
-- is the agreed price + delivery - points.
CREATE OR REPLACE FUNCTION public.custom_order_take_payment(p JSONB)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_actor UUID := NULLIF(p->>'actor', '')::UUID;
    v_amount NUMERIC := COALESCE(NULLIF(p->>'amount', '')::NUMERIC, 0);
    v_method TEXT := NULLIF(p->>'method', '');
    v_kind TEXT := COALESCE(NULLIF(p->>'kind', ''), 'balance');
    v_counter BOOLEAN := COALESCE((p->>'at_counter')::BOOLEAN, false);
    v_order public.custom_orders%ROWTYPE;
    v_left NUMERIC;
    v_session TEXT;
    v_id TEXT;
BEGIN
    PERFORM set_config('app.actor_id', COALESCE(v_actor::TEXT, ''), true);
    SELECT * INTO v_order FROM public.custom_orders WHERE id = NULLIF(p->>'order_id', '') FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'order_not_found' USING ERRCODE = '22023'; END IF;
    IF v_order.final_price IS NULL OR v_order.status IN
        ('submitted', 'in_review', 'changes_needed', 'mockup_sent', 'revision_requested', 'rejected', 'cancelled') THEN
        RAISE EXCEPTION 'not_payable' USING ERRCODE = '22023';
    END IF;
    IF v_amount <= 0 THEN RAISE EXCEPTION 'invalid_amount' USING ERRCODE = '22023'; END IF;
    IF v_method IS NULL OR v_method NOT IN ('cash', 'card', 'bkash', 'nagad', 'bank', 'cod') THEN
        RAISE EXCEPTION 'invalid_payment_method' USING ERRCODE = '22023';
    END IF;
    IF v_kind NOT IN ('advance', 'balance', 'other') THEN v_kind := 'balance'; END IF;

    v_left := v_order.final_price + v_order.delivery_charge - v_order.points_discount - public.custom_order_paid(v_order.id);
    IF v_amount > v_left + 0.001 THEN
        RAISE EXCEPTION 'more_than_due:%', GREATEST(v_left, 0) USING ERRCODE = '22023';
    END IF;

    IF v_counter AND v_actor IS NOT NULL THEN
        SELECT id INTO v_session FROM public.pos_sessions
        WHERE opened_by = v_actor AND status = 'open' ORDER BY opened_at DESC LIMIT 1;
    END IF;
    IF v_counter AND v_method = 'cash' AND v_session IS NULL THEN
        RAISE EXCEPTION 'session_not_open' USING ERRCODE = '22023';
    END IF;

    INSERT INTO public.custom_order_payments
        (custom_order_id, kind, method, amount, status, trx_id, note, recorded_by, session_id)
    VALUES (v_order.id, v_kind, v_method, v_amount, 'initiated',
            NULLIF(btrim(COALESCE(p->>'trx_id', '')), ''), NULLIF(btrim(COALESCE(p->>'note', '')), ''),
            v_actor, v_session)
    RETURNING id INTO v_id;

    RETURN public.custom_order_settle_payment(v_id, 'successful', NULL, NULLIF(btrim(COALESCE(p->>'trx_id', '')), ''));
END;
$$;
REVOKE ALL ON FUNCTION public.custom_order_take_payment(JSONB) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.custom_order_take_payment(JSONB) TO service_role;


-- ----------------------------------------------------------------------
-- Only the server may call these.
-- ----------------------------------------------------------------------
REVOKE ALL ON FUNCTION public.loyalty_points_for(NUMERIC) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.loyalty_move(TEXT, INTEGER, TEXT, TEXT, TEXT, NUMERIC, TEXT, UUID) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.loyalty_redeem_value(TEXT, INTEGER, NUMERIC) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.loyalty_moved(TEXT, TEXT, TEXT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.loyalty_unwind(TEXT, TEXT, TEXT, INTEGER, INTEGER, NUMERIC, TEXT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.loyalty_adjust(JSONB) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.loyalty_points_for(NUMERIC) TO service_role;
GRANT EXECUTE ON FUNCTION public.loyalty_move(TEXT, INTEGER, TEXT, TEXT, TEXT, NUMERIC, TEXT, UUID) TO service_role;
GRANT EXECUTE ON FUNCTION public.loyalty_redeem_value(TEXT, INTEGER, NUMERIC) TO service_role;
GRANT EXECUTE ON FUNCTION public.loyalty_moved(TEXT, TEXT, TEXT) TO service_role;
GRANT EXECUTE ON FUNCTION public.loyalty_unwind(TEXT, TEXT, TEXT, INTEGER, INTEGER, NUMERIC, TEXT) TO service_role;
GRANT EXECUTE ON FUNCTION public.loyalty_adjust(JSONB) TO service_role;
