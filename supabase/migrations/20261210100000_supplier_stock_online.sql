-- Sell supplier stock on the website (roadmap 4.4, "secondary stock").
--
-- The shopper only sees "in stock". Inside, the two stay apart:
--   * ready stock    = product_stock (ours), reserved as before
--   * supplier stock = supplier_stock, minus what open orders already wait for
-- An order line takes ours first; the rest becomes an `order_supply` row
-- ("bring this from that supplier"). When the goods arrive they are booked as
-- a normal supplier purchase and held for that order.
--
-- New columns, kept by triggers:
--   product_variants.online_stock = (stock - reserved) + open supplier stock
--   products.online_stock         = the same for the product
--   products.online_sizes         = {"M": 12, "L": 0}, the same per size
-- `stock` keeps meaning "ours", so the admin, the register and the low-stock
-- alert do not change. Products without colour/size have no supplier stock.
--
-- Safe to run again. Replaces create_order_with_reservations() of
-- 20261127110000; only the "reserve stock" part differs.

-- ----------------------------------------------------------------------
-- Tables and columns
-- ----------------------------------------------------------------------
ALTER TABLE public.product_variants ADD COLUMN IF NOT EXISTS online_stock INTEGER;
ALTER TABLE public.products
    ADD COLUMN IF NOT EXISTS online_stock INTEGER,
    ADD COLUMN IF NOT EXISTS online_sizes JSONB;

-- The supplier's own stock sheet: { url, links: { row: { product_id, cost } }, synced_at }.
-- Not in app_settings, which everyone can read.
ALTER TABLE public.suppliers ADD COLUMN IF NOT EXISTS stock_sheet JSONB;

-- What the automatic check of that sheet found last (every 6 hours). Its own
-- table: suppliers is audited, and staff may be saving stock_sheet meanwhile.
CREATE TABLE IF NOT EXISTS public.supplier_sheet_checks (
    supplier_id TEXT PRIMARY KEY REFERENCES public.suppliers(id) ON DELETE CASCADE,
    checked_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    error TEXT,
    -- Linked rows that are no longer in the sheet.
    missing INTEGER NOT NULL DEFAULT 0
);
ALTER TABLE public.supplier_sheet_checks ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.supplier_sheet_checks FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.supplier_sheet_checks TO service_role;

CREATE TABLE IF NOT EXISTS public.order_supply (
    id TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
    order_id TEXT NOT NULL REFERENCES public.orders(id) ON DELETE CASCADE,
    order_item_id TEXT NOT NULL REFERENCES public.order_items(id) ON DELETE CASCADE,
    variant_id TEXT REFERENCES public.product_variants(id) ON DELETE SET NULL,
    supplier_id TEXT REFERENCES public.suppliers(id) ON DELETE SET NULL,
    quantity INTEGER NOT NULL CHECK (quantity > 0),
    -- The supplier list's buying price when the order came in.
    unit_cost NUMERIC(12, 2),
    status TEXT NOT NULL DEFAULT 'to_bring' CHECK (status IN ('to_bring', 'received', 'cancelled')),
    receipt_id TEXT REFERENCES public.stock_receipts(id) ON DELETE SET NULL,
    received_by UUID,
    received_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS order_supply_order_idx ON public.order_supply (order_id);
CREATE INDEX IF NOT EXISTS order_supply_open_idx ON public.order_supply (variant_id, supplier_id) WHERE status = 'to_bring';

-- Staff only, through the server.
ALTER TABLE public.order_supply ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.order_supply FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.order_supply TO service_role;

-- ----------------------------------------------------------------------
-- The numbers
-- ----------------------------------------------------------------------

-- Pieces at a supplier that open orders are already waiting for.
CREATE OR REPLACE FUNCTION public.supplier_held(p_variant TEXT, p_supplier TEXT)
RETURNS INTEGER
LANGUAGE sql
VOLATILE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
    SELECT COALESCE(SUM(quantity), 0)::INTEGER FROM public.order_supply
    WHERE variant_id = p_variant AND supplier_id = p_supplier AND status = 'to_bring';
$$;

CREATE OR REPLACE FUNCTION public.variant_supplier_stock(p_variant TEXT)
RETURNS INTEGER
LANGUAGE sql
VOLATILE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
    SELECT COALESCE(SUM(GREATEST(ss.quantity - public.supplier_held(ss.variant_id, ss.supplier_id), 0)), 0)::INTEGER
    FROM public.supplier_stock ss
    JOIN public.suppliers su ON su.id = ss.supplier_id AND su.is_active
    WHERE ss.variant_id = p_variant;
$$;

CREATE OR REPLACE FUNCTION public.variant_online_stock(p_variant TEXT, p_stock INTEGER)
RETURNS INTEGER
LANGUAGE sql
VOLATILE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
    SELECT GREATEST(COALESCE(p_stock, 0) - COALESCE((
               SELECT SUM(reserved_quantity) FROM public.product_stock WHERE variant_id = p_variant), 0), 0)::INTEGER
         + public.variant_supplier_stock(p_variant);
$$;

-- What each supplier can still give (admin screens).
CREATE OR REPLACE VIEW public.supplier_stock_open WITH (security_invoker = true) AS
SELECT ss.variant_id, ss.supplier_id, ss.quantity, ss.unit_cost, ss.updated_at,
       COALESCE(h.held, 0)::INTEGER AS held,
       CASE WHEN su.is_active THEN GREATEST(ss.quantity - COALESCE(h.held, 0), 0) ELSE 0 END::INTEGER AS available,
       su.lead_days
FROM public.supplier_stock ss
JOIN public.suppliers su ON su.id = ss.supplier_id
LEFT JOIN (
    SELECT variant_id, supplier_id, SUM(quantity) AS held
    FROM public.order_supply WHERE status = 'to_bring' GROUP BY 1, 2
) h ON h.variant_id = ss.variant_id AND h.supplier_id = ss.supplier_id;
REVOKE ALL ON public.supplier_stock_open FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.supplier_stock_open TO service_role;

-- The same for the shop register, which reads from the browser with the staff
-- member's own session: pieces and days only, never which supplier or the cost.
CREATE OR REPLACE FUNCTION public.pos_supplier_stock()
RETURNS TABLE (variant_id TEXT, available INTEGER, lead_days INTEGER)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
    IF COALESCE(NULLIF(current_setting('request.jwt.claims', true), '')::jsonb ->> 'role', '') <> 'service_role' AND public.is_staff() IS NOT TRUE THEN
        RAISE EXCEPTION 'not_allowed' USING ERRCODE = '42501';
    END IF;
    RETURN QUERY
        SELECT o.variant_id, SUM(o.available)::INTEGER, MIN(o.lead_days)::INTEGER
        FROM public.supplier_stock_open o WHERE o.available > 0 GROUP BY o.variant_id;
END;
$$;
REVOKE ALL ON FUNCTION public.pos_supplier_stock() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.pos_supplier_stock() TO authenticated, service_role;

-- ----------------------------------------------------------------------
-- Triggers that keep online_stock right
-- ----------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.variant_online_stock_set()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
    NEW.online_stock := public.variant_online_stock(NEW.id, NEW.stock);
    RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS product_variants_online_stock ON public.product_variants;
CREATE TRIGGER product_variants_online_stock
    BEFORE INSERT OR UPDATE OF stock, online_stock ON public.product_variants
    FOR EACH ROW EXECUTE FUNCTION public.variant_online_stock_set();

CREATE OR REPLACE FUNCTION public.product_online_stock_refresh()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_product TEXT := CASE WHEN TG_OP = 'DELETE' THEN OLD.product_id ELSE NEW.product_id END;
    v_total INTEGER;
    v_sizes JSONB;
BEGIN
    IF EXISTS (SELECT 1 FROM public.product_variants WHERE product_id = v_product) THEN
        SELECT COALESCE(SUM(online_stock), 0) INTO v_total
        FROM public.product_variants WHERE product_id = v_product AND is_active;
        -- Keyed like products.sizes[].size (the display name).
        SELECT jsonb_object_agg(x.size, x.n) INTO v_sizes FROM (
            SELECT s.display_name AS size, COALESCE(SUM(v.online_stock) FILTER (WHERE v.is_active), 0)::INTEGER AS n
            FROM public.product_variants v JOIN public.sizes s ON s.id = v.size_id
            WHERE v.product_id = v_product AND s.display_name IS NOT NULL
            GROUP BY 1
        ) x;
        UPDATE public.products SET online_stock = v_total, online_sizes = v_sizes
        WHERE id = v_product AND (online_stock IS DISTINCT FROM v_total OR online_sizes IS DISTINCT FROM v_sizes);
    ELSE
        UPDATE public.products SET online_stock = COALESCE(stock, 0), online_sizes = NULL WHERE id = v_product;
    END IF;
    RETURN NULL;
END;
$$;
DROP TRIGGER IF EXISTS product_variants_online_total ON public.product_variants;
CREATE TRIGGER product_variants_online_total
    AFTER INSERT OR UPDATE OF stock, online_stock, is_active, size_id OR DELETE ON public.product_variants
    FOR EACH ROW EXECUTE FUNCTION public.product_online_stock_refresh();

-- A product without colour/size: what is typed on the product itself.
CREATE OR REPLACE FUNCTION public.plain_online_stock_set()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM public.product_variants WHERE product_id = NEW.id) THEN
        NEW.online_stock := GREATEST(COALESCE(NEW.stock, 0), 0);
        NEW.online_sizes := NULL;
    END IF;
    RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS products_plain_online_stock ON public.products;
CREATE TRIGGER products_plain_online_stock
    BEFORE INSERT OR UPDATE OF stock ON public.products
    FOR EACH ROW EXECUTE FUNCTION public.plain_online_stock_set();

-- Anything else that moves the number asks the variant to count again.
CREATE OR REPLACE FUNCTION public.variant_online_stock_touch()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
    IF TG_OP <> 'INSERT' THEN
        UPDATE public.product_variants SET online_stock = 0 WHERE id = OLD.variant_id;
    END IF;
    IF TG_OP = 'INSERT' OR (TG_OP = 'UPDATE' AND NEW.variant_id IS DISTINCT FROM OLD.variant_id) THEN
        UPDATE public.product_variants SET online_stock = 0 WHERE id = NEW.variant_id;
    END IF;
    RETURN NULL;
END;
$$;
COMMENT ON FUNCTION public.variant_online_stock_touch() IS
    'The 0 is never stored: the BEFORE trigger product_variants_online_stock puts the counted number in its place.';

DROP TRIGGER IF EXISTS supplier_stock_online ON public.supplier_stock;
CREATE TRIGGER supplier_stock_online AFTER INSERT OR UPDATE OR DELETE ON public.supplier_stock
    FOR EACH ROW EXECUTE FUNCTION public.variant_online_stock_touch();
DROP TRIGGER IF EXISTS order_supply_online ON public.order_supply;
CREATE TRIGGER order_supply_online AFTER INSERT OR UPDATE OR DELETE ON public.order_supply
    FOR EACH ROW EXECUTE FUNCTION public.variant_online_stock_touch();
DROP TRIGGER IF EXISTS product_stock_online ON public.product_stock;
CREATE TRIGGER product_stock_online AFTER UPDATE OF reserved_quantity ON public.product_stock
    FOR EACH ROW WHEN (OLD.reserved_quantity IS DISTINCT FROM NEW.reserved_quantity)
    EXECUTE FUNCTION public.variant_online_stock_touch();

-- A supplier switched off stops selling at once.
CREATE OR REPLACE FUNCTION public.supplier_active_online()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
    UPDATE public.product_variants SET online_stock = 0
    WHERE id IN (SELECT variant_id FROM public.supplier_stock WHERE supplier_id = NEW.id);
    RETURN NULL;
END;
$$;
DROP TRIGGER IF EXISTS suppliers_active_online ON public.suppliers;
CREATE TRIGGER suppliers_active_online AFTER UPDATE OF is_active ON public.suppliers
    FOR EACH ROW WHEN (OLD.is_active IS DISTINCT FROM NEW.is_active)
    EXECUTE FUNCTION public.supplier_active_online();

-- A cancelled order no longer waits for a supplier.
CREATE OR REPLACE FUNCTION public.orders_cancel_supply()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
    UPDATE public.order_supply SET status = 'cancelled' WHERE order_id = NEW.id AND status = 'to_bring';
    RETURN NULL;
END;
$$;
DROP TRIGGER IF EXISTS orders_cancel_supply ON public.orders;
CREATE TRIGGER orders_cancel_supply AFTER UPDATE OF status ON public.orders
    FOR EACH ROW WHEN (NEW.status = 'cancelled' AND OLD.status IS DISTINCT FROM NEW.status)
    EXECUTE FUNCTION public.orders_cancel_supply();

-- ----------------------------------------------------------------------
-- order_supply_receive: the goods for these lines are in the shop.
--   { actor, ids: [order_supply.id], showroom_id, mode, costs: { id: price } }
--   mode 'purchase' (default): book a supplier purchase (stock in + what we
--                              owe), one bill per supplier, then hold it.
--   mode 'stock':              it is already in our stock; only hold it.
-- All or nothing. Returns the purchase bills made.
-- ----------------------------------------------------------------------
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
            SELECT os.supplier_id, string_agg(DISTINCT os.order_id, ', ') AS orders,
                   jsonb_agg(jsonb_build_object(
                       'variant_id', os.variant_id, 'quantity', os.quantity,
                       'unit_cost', COALESCE(NULLIF(p->'costs'->>os.id, ''), os.unit_cost::TEXT, '')) ORDER BY os.id) AS items,
                   array_agg(os.id) AS ids
            FROM public.order_supply os WHERE os.id = ANY (v_ids) GROUP BY os.supplier_id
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

-- ----------------------------------------------------------------------
-- Checkout: ours first, then suppliers.
-- ----------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.create_order_with_reservations(payload jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
    v_order_id      TEXT := COALESCE(
        NULLIF(payload->>'order_id', ''),
        'ORD-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 10))
    );
    -- (a) Not seeded from the payload. The delivery charge is derived in
    -- this function from the subtotal it has just computed, so a client
    -- cannot set the fee on its own order.
    v_shipping      NUMERIC;
    v_city          TEXT := COALESCE(payload->>'city', '');
    v_notes         TEXT := NULLIF(LEFT(TRIM(COALESCE(payload->>'notes', '')), 500), '');
    v_items         JSONB := COALESCE(payload->'items', '[]'::JSONB);
    v_coupon_code   TEXT := upper(btrim(COALESCE(payload->>'coupon_code', '')));
    v_coupon_id     TEXT;
    v_coupon_name   TEXT;
    v_coupon_result JSONB;
    v_coupon_alloc  JSONB;
    v_coupon_amount NUMERIC := 0;
    v_reason        TEXT;

    v_prices        JSONB;
    v_vprices       JSONB;
    v_price         JSONB;
    v_lines         JSONB := '[]'::JSONB;
    v_line          JSONB;
    v_item          JSONB;
    v_row           RECORD;
    v_quantity      INTEGER;
    v_promo_final   NUMERIC;
    v_base_price    NUMERIC;
    v_coupon_share  NUMERIC;
    v_line_final    NUMERIC;
    v_unit_price    NUMERIC;

    v_subtotal          NUMERIC := 0;
    v_discount_total    NUMERIC := 0;
    v_coupon_discount   NUMERIC := 0;

    v_stock         public.product_stock%ROWTYPE;
    v_item_id       TEXT;
    v_reservation_id TEXT;
    -- Supplier stock (20261210100000).
    v_own           INTEGER;
    v_left          INTEGER;
    v_take          INTEGER;
    v_sup           RECORD;
    v_coupon_per_line NUMERIC;

    -- Delivery rules. Kept in one place on purpose: the checkout page and
    -- this function have to quote the same numbers, or the customer is
    -- shown one total and charged another.
    c_free_over     NUMERIC := public.setting_numeric('free_delivery_over', 1500);
    c_dhaka_fee     NUMERIC := public.setting_numeric('delivery_fee_dhaka', 60);
    c_outside_fee   NUMERIC := public.setting_numeric('delivery_fee_outside', 120);
BEGIN
    IF jsonb_array_length(v_items) = 0 THEN
        RAISE EXCEPTION 'empty_order' USING ERRCODE = '22023';
    END IF;

    -- ------------------------------------------------------------
    -- Coupon: lock, re-validate, price. Never trusted from the client.
    -- ------------------------------------------------------------
    IF v_coupon_code <> '' THEN
        SELECT c.id, c.code INTO v_coupon_id, v_coupon_name
        FROM public.coupons c
        WHERE upper(c.code) = v_coupon_code
        FOR UPDATE;

        IF NOT FOUND THEN
            RAISE EXCEPTION 'coupon_not_found' USING ERRCODE = '22023';
        END IF;

        v_reason := public.coupon_ineligibility_reason(v_coupon_id);
        IF v_reason IS NOT NULL THEN
            RAISE EXCEPTION '%', v_reason USING ERRCODE = '22023';
        END IF;

        v_coupon_result := public.coupon_allocations(v_coupon_id, v_items);
        -- Unwrap the array explicitly. `result -> 0` would look up a
        -- KEY named "0" on the object and silently return NULL, which
        -- COALESCE would then quietly turn into a zero discount.
        v_coupon_alloc  := COALESCE(v_coupon_result->'allocations', '[]'::JSONB);
        v_coupon_amount := COALESCE((v_coupon_result->>'discount_amount')::NUMERIC, 0);
    END IF;

    -- ------------------------------------------------------------
    -- Server-authoritative prices for every product in the cart
    -- ------------------------------------------------------------
    SELECT COALESCE(jsonb_object_agg(e.product_id, to_jsonb(e)), '{}'::JSONB)
    INTO v_prices
    FROM public.get_effective_prices(ARRAY(
        SELECT DISTINCT t.item->>'product_id'
        FROM jsonb_array_elements(v_items) AS t(item)
        WHERE NULLIF(t.item->>'product_id', '') IS NOT NULL
    )) e;

    -- Variations with their own price, keyed by variant id. Only a variant
    -- of the line's own product counts (checked again in the loop).
    SELECT COALESCE(jsonb_object_agg(ve.variant_id, to_jsonb(ve)), '{}'::JSONB)
    INTO v_vprices
    FROM public.get_effective_variant_prices(ARRAY(
        SELECT DISTINCT v.id
        FROM jsonb_array_elements(v_items) AS t(item)
        JOIN public.product_variants v
          ON v.id = t.item->>'variant_id'
         AND v.product_id = t.item->>'product_id'
        WHERE v.regular_price_override IS NOT NULL
    )) ve;

    -- ------------------------------------------------------------
    -- Resolve each line once: post-promotion price, then the coupon
    -- share, then the final unit price actually charged.
    -- ------------------------------------------------------------
    FOR v_row IN
        SELECT t.item AS item, t.ord AS ord
        FROM jsonb_array_elements(v_items) WITH ORDINALITY AS t(item, ord)
        ORDER BY t.ord
    LOOP
        v_item     := v_row.item;
        v_quantity := COALESCE((v_row.item->>'quantity')::INTEGER, 0);
        IF v_quantity <= 0 THEN
            RAISE EXCEPTION 'invalid_quantity' USING ERRCODE = '22023';
        END IF;

        v_price := COALESCE(
            CASE WHEN (v_vprices -> (v_row.item->>'variant_id'))->>'product_id' = v_row.item->>'product_id'
                 THEN v_vprices -> (v_row.item->>'variant_id') END,
            v_prices -> (v_row.item->>'product_id')
        );
        IF v_price IS NULL THEN
            RAISE EXCEPTION 'product_not_found:%', v_row.item->>'product_id'
                USING ERRCODE = '22023';
        END IF;

        v_promo_final := (v_price->>'final_price')::NUMERIC;
        v_base_price  := (v_price->>'base_price')::NUMERIC;

        -- Positional lookup: coupon_allocations() is index-aligned
        -- with v_items, and v_item.ord is that same 1-based position.
        v_coupon_share := COALESCE(
            (v_coupon_alloc -> (v_row.ord - 1)::INTEGER)::NUMERIC, 0
        );

        v_line_final := ROUND((v_promo_final * v_quantity) - v_coupon_share, 2);
        IF v_line_final < 0 THEN
            -- Cannot go negative even if a discount were misconfigured.
            v_line_final    := 0;
            v_coupon_share  := ROUND(v_promo_final * v_quantity, 2);
        END IF;

        v_unit_price := ROUND(v_line_final / v_quantity, 2);

        v_lines := v_lines || jsonb_build_array(jsonb_build_object(
            'item',          v_row.item,
            'quantity',      v_quantity,
            'promo_final',   v_promo_final,
            'base_price',    v_base_price,
            'unit_price',    v_unit_price,
            -- Recomputed from the stored unit_price, not from the
            -- allocation, so the per-line coupon figure is the truth.
            'coupon_amount', GREATEST(
                ROUND(v_promo_final * v_quantity, 2)
                - ROUND(v_unit_price * v_quantity, 2), 0),
            'discount_type',    v_price->>'discount_type',
            'discount_value',   v_price->>'discount_value',
            'promotion_id',     NULLIF(v_price->>'promotion_id', ''),
            'promotion_name',   v_price->>'promotion_name'
        ));
    END LOOP;

    -- ------------------------------------------------------------
    -- Totals, derived from the unit_price we just committed to
    -- ------------------------------------------------------------
    FOR v_line IN SELECT * FROM jsonb_array_elements(v_lines) LOOP
        v_quantity       := (v_line->>'quantity')::INTEGER;
        v_base_price     := (v_line->>'base_price')::NUMERIC;
        v_unit_price     := (v_line->>'unit_price')::NUMERIC;
        v_coupon_per_line:= (v_line->>'coupon_amount')::NUMERIC;

        v_subtotal        := v_subtotal + ROUND(v_unit_price * v_quantity, 2);
        v_discount_total  := v_discount_total
                             + (ROUND(v_base_price * v_quantity, 2)
                                - ROUND(v_unit_price * v_quantity, 2));
        v_coupon_discount := v_coupon_discount + v_coupon_per_line;
    END LOOP;

    v_subtotal        := ROUND(v_subtotal, 2);
    v_discount_total  := ROUND(v_discount_total, 2);
    v_coupon_discount := ROUND(v_coupon_discount, 2);

    -- ------------------------------------------------------------
    -- (c) Delivery charge, derived from the authoritative subtotal.
    --
    -- The client's figure is ignored. Anything outside Dhaka pays the
    -- outside rate, an empty or unrecognised city is treated as inside
    -- Dhaka (the cheaper of the two, so a missing value can never
    -- overcharge), and the order is free at or over the threshold.
    --
    -- The city arrives as the human label ("Outside Dhaka") because the
    -- route maps the form's code before calling this function, so the
    -- match is on either spelling -- comparing against the bare code
    -- would silently charge every order the Dhaka rate.
    -- ------------------------------------------------------------
    IF v_subtotal >= c_free_over OR v_subtotal <= 0 THEN
        v_shipping := 0;
    ELSIF v_city ILIKE 'outside%' THEN
        v_shipping := c_outside_fee;
    ELSE
        v_shipping := c_dhaka_fee;
    END IF;

    -- ------------------------------------------------------------
    -- Order row
    -- ------------------------------------------------------------
    INSERT INTO public.orders (
        id, user_id, customer_name, customer_phone, customer_email,
        delivery_address, city, subtotal, discount_total, shipping_fee,
        total_amount, payment_method, status, notes,
        coupon_id, coupon_code, coupon_discount_total
    ) VALUES (
        v_order_id,
        auth.uid(),
        payload->>'customer_name',
        payload->>'customer_phone',
        NULLIF(payload->>'customer_email', ''),
        payload->>'delivery_address',
        payload->>'city',
        v_subtotal,
        v_discount_total,
        v_shipping,
        v_subtotal + v_shipping,
        COALESCE(NULLIF(payload->>'payment_method', ''), 'cod'),
        'pending',
        v_notes,
        v_coupon_id,
        v_coupon_name,
        v_coupon_discount
    );

    -- ------------------------------------------------------------
    -- Reserve stock and write lines, reading the already-resolved
    -- values so the rows cannot disagree with the totals above.
    -- ------------------------------------------------------------
    FOR v_line IN SELECT * FROM jsonb_array_elements(v_lines) LOOP
        v_item     := v_line->'item';
        v_quantity := (v_line->>'quantity')::INTEGER;

        -- The shop that can send the whole line; else the one that has most of it.
        SELECT st.* INTO v_stock
        FROM public.product_stock st
        JOIN public.showrooms s ON s.id = st.showroom_id
        WHERE st.variant_id = v_item->>'variant_id'
          AND s.is_active
          AND st.quantity - st.reserved_quantity > 0
        ORDER BY (st.quantity - st.reserved_quantity >= v_quantity) DESC,
                 CASE WHEN st.quantity - st.reserved_quantity >= v_quantity THEN s.fulfillment_priority END ASC,
                 st.quantity - st.reserved_quantity DESC,
                 st.showroom_id
        LIMIT 1
        FOR UPDATE OF st;

        IF FOUND THEN
            v_own := LEAST(v_stock.quantity - v_stock.reserved_quantity, v_quantity);
            UPDATE public.product_stock
            SET reserved_quantity = reserved_quantity + v_own, updated_at = now()
            WHERE variant_id = v_stock.variant_id AND showroom_id = v_stock.showroom_id;
        ELSE
            v_own := 0;
            -- No stock row anywhere and no supplier has it: a set-up fault,
            -- not "sold out" (see 20261011130000).
            IF NOT EXISTS (
                SELECT 1
                FROM public.product_stock st2
                JOIN public.showrooms s2 ON s2.id = st2.showroom_id
                WHERE st2.variant_id = v_item->>'variant_id'
                  AND s2.is_active
            ) AND NOT EXISTS (
                SELECT 1 FROM public.supplier_stock ss2 WHERE ss2.variant_id = v_item->>'variant_id'
            ) THEN
                RAISE EXCEPTION 'variant_unallocated:%', v_item->>'variant_id'
                    USING ERRCODE = 'P0001';
            END IF;
        END IF;

        INSERT INTO public.order_items (
            order_id, product_id, title, size, color, quantity,
            unit_price, base_price, image, variant_id, showroom_id,
            applied_discount_type, applied_discount_value,
            promotion_id, promotion_name,
            coupon_id, coupon_code, coupon_discount_total
        ) VALUES (
            v_order_id,
            v_item->>'product_id',
            v_item->>'title',
            COALESCE(v_item->>'size', ''),
            COALESCE(v_item->>'color', ''),
            v_quantity,
            (v_line->>'unit_price')::NUMERIC,
            (v_line->>'base_price')::NUMERIC,
            NULLIF(v_item->>'image', ''),
            v_item->>'variant_id',
            CASE WHEN v_own > 0 THEN v_stock.showroom_id END,
            (v_line->>'discount_type')::TEXT,
            (v_line->>'discount_value')::NUMERIC,
            v_line->>'promotion_id',
            v_line->>'promotion_name',
            v_coupon_id,
            v_coupon_name,
            (v_line->>'coupon_amount')::NUMERIC
        ) RETURNING id INTO v_item_id;

        IF v_own > 0 THEN
            INSERT INTO public.stock_reservations (variant_id, showroom_id, order_item_id, quantity, status, expires_at)
            VALUES (v_stock.variant_id, v_stock.showroom_id, v_item_id, v_own, 'reserved', now() + interval '30 minutes')
            RETURNING id INTO v_reservation_id;

            INSERT INTO public.inventory_movements (variant_id, showroom_id, delta, reason, reference_id)
            VALUES (v_stock.variant_id, v_stock.showroom_id, 0, 'reservation', v_reservation_id);
        END IF;

        -- The rest comes from suppliers: one that has all of it first, then
        -- the quickest, then the cheapest. The row lock makes two orders for
        -- the last piece wait for each other.
        v_left := v_quantity - v_own;
        IF v_left > 0 THEN
            FOR v_sup IN
                SELECT ss.supplier_id, ss.quantity, ss.unit_cost
                FROM public.supplier_stock ss
                JOIN public.suppliers su ON su.id = ss.supplier_id AND su.is_active
                WHERE ss.variant_id = v_item->>'variant_id' AND ss.quantity > 0
                ORDER BY (ss.quantity - public.supplier_held(ss.variant_id, ss.supplier_id) >= v_left) DESC,
                         su.lead_days, ss.unit_cost NULLS LAST, ss.supplier_id
                FOR UPDATE OF ss
            LOOP
                EXIT WHEN v_left <= 0;
                v_take := LEAST(v_left, v_sup.quantity - public.supplier_held(v_item->>'variant_id', v_sup.supplier_id));
                CONTINUE WHEN v_take <= 0;
                INSERT INTO public.order_supply (order_id, order_item_id, variant_id, supplier_id, quantity, unit_cost)
                VALUES (v_order_id, v_item_id, v_item->>'variant_id', v_sup.supplier_id, v_take, v_sup.unit_cost);
                v_left := v_left - v_take;
            END LOOP;
        END IF;
        IF v_left > 0 THEN
            RAISE EXCEPTION 'insufficient_stock:%', v_item->>'variant_id'
                USING ERRCODE = 'P0001';
        END IF;
    END LOOP;

    -- ------------------------------------------------------------
    -- Redemption, inside the same transaction. If any statement above
    -- raised, this row is rolled back with the order, so a failed
    -- checkout can never burn a use.
    -- ------------------------------------------------------------
    IF v_coupon_id IS NOT NULL THEN
        INSERT INTO public.coupon_redemptions (coupon_id, user_id, order_id, amount)
        VALUES (v_coupon_id, auth.uid(), v_order_id, v_coupon_discount)
        ON CONFLICT (coupon_id, order_id) DO NOTHING;
    END IF;

    RETURN jsonb_build_object(
        'order_id', v_order_id,
        'status', 'reserved',
        'subtotal', v_subtotal,
        'discount_total', v_discount_total,
        'coupon_discount_total', v_coupon_discount,
        'coupon_code', v_coupon_name,
        'shipping_fee', v_shipping,
        'total_amount', v_subtotal + v_shipping
    );
END;
$function$;

-- ----------------------------------------------------------------------
-- Access
-- ----------------------------------------------------------------------
REVOKE ALL ON FUNCTION public.supplier_held(TEXT, TEXT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.variant_supplier_stock(TEXT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.variant_online_stock(TEXT, INTEGER) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.order_supply_receive(JSONB) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.supplier_held(TEXT, TEXT) TO service_role;
GRANT EXECUTE ON FUNCTION public.variant_supplier_stock(TEXT) TO service_role;
GRANT EXECUTE ON FUNCTION public.variant_online_stock(TEXT, INTEGER) TO service_role;
GRANT EXECUTE ON FUNCTION public.order_supply_receive(JSONB) TO service_role;

-- ----------------------------------------------------------------------
-- History: the counted columns are noise; who received goods is not.
-- ----------------------------------------------------------------------
DO $$
BEGIN
    IF to_regprocedure('public.audit_row_change()') IS NULL THEN RETURN; END IF;
    DROP TRIGGER IF EXISTS audit_products ON public.products;
    CREATE TRIGGER audit_products AFTER INSERT OR UPDATE OR DELETE ON public.products
        FOR EACH ROW EXECUTE FUNCTION public.audit_row_change('rating', 'reviews_count', 'stock', 'online_stock', 'online_sizes');
    DROP TRIGGER IF EXISTS audit_product_variants ON public.product_variants;
    CREATE TRIGGER audit_product_variants AFTER INSERT OR UPDATE OR DELETE ON public.product_variants
        FOR EACH ROW EXECUTE FUNCTION public.audit_row_change('stock', 'online_stock');
    DROP TRIGGER IF EXISTS audit_order_supply ON public.order_supply;
    CREATE TRIGGER audit_order_supply AFTER UPDATE OR DELETE ON public.order_supply
        FOR EACH ROW EXECUTE FUNCTION public.audit_row_change();
END $$;

-- ----------------------------------------------------------------------
-- First count (also right after a re-run).
-- ----------------------------------------------------------------------
UPDATE public.products SET online_stock = GREATEST(COALESCE(stock, 0), 0)
WHERE online_stock IS NULL
  AND NOT EXISTS (SELECT 1 FROM public.product_variants v WHERE v.product_id = products.id);
UPDATE public.product_variants SET online_stock = 0;

-- The API must see the new columns.
NOTIFY pgrst, 'reload schema';
