-- Stock lots (every purchase = one lot) and numbered pieces for chosen products.
--
-- Why: a restock at a new buying price used to overwrite cost_price, so old
-- pieces sold after a restock were costed at the new price. Now every
-- purchase line becomes a lot with its own buying price; a sale takes from a
-- lot (the scanned one, else the oldest: FIFO) and the bill line keeps that
-- lot's cost. A product with `track_units` on also gets one numbered piece per
-- item, so a scan finds that exact piece and its whole story.
--
-- How it hooks in: every change of a shop's quantity already goes through
-- stock_apply(), which writes one inventory_movements row. A trigger on that
-- row moves the lots (and pieces) to match, so pos_create_sale,
-- pos_return_sale, inventory_receive, inventory_adjust, inventory_transfer
-- and supplier_purchase_edit are not rewritten. Which lot / piece to use is
-- passed as a transaction-local hint (`app.stock_hints`) by the *_lots
-- wrapper functions at the end of this file.
--
-- Quantities stay in product_stock (the truth). Lots follow it: before each
-- move, stock_lot_sync() lines the lots up with product_stock (stock that
-- appeared without a movement, e.g. the product editor, goes into the
-- item's "opening" lot at today's cost; stock that vanished is taken FIFO).
--
-- Not covered (yet): products without colour/size (count on products.stock),
-- online orders (they only hold stock; nothing takes it off at delivery),
-- custom jersey (own fabric/accessory stock, not products).
--
-- Safe to re-run.

-- ----------------------------------------------------------------------
-- Tables
-- ----------------------------------------------------------------------
ALTER TABLE public.products
    ADD COLUMN IF NOT EXISTS track_units BOOLEAN NOT NULL DEFAULT false;

CREATE SEQUENCE IF NOT EXISTS public.stock_lot_no_seq START 1;
CREATE SEQUENCE IF NOT EXISTS public.stock_unit_no_seq START 1;

CREATE TABLE IF NOT EXISTS public.stock_lots (
    id TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
    -- Printed on the label (last digits of the label number).
    lot_no BIGINT NOT NULL UNIQUE DEFAULT nextval('public.stock_lot_no_seq'),
    variant_id TEXT NOT NULL REFERENCES public.product_variants(id) ON DELETE CASCADE,
    product_id TEXT,
    -- purchase = a supplier purchase line; opening = stock that was there before lots / came without a purchase
    kind TEXT NOT NULL DEFAULT 'purchase' CHECK (kind IN ('purchase', 'opening')),
    receipt_id TEXT REFERENCES public.stock_receipts(id) ON DELETE SET NULL,
    supplier_id TEXT REFERENCES public.suppliers(id) ON DELETE SET NULL,
    -- Price on the supplier's bill, per piece.
    unit_cost NUMERIC(12, 2),
    -- What one piece really cost: unit_cost with the purchase's discount and
    -- extra cost (transport, labour) shared by value. Sales use this.
    cost NUMERIC(12, 2),
    qty_in INTEGER NOT NULL DEFAULT 0,
    received_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS stock_lots_variant_idx ON public.stock_lots (variant_id, received_at, lot_no);
CREATE UNIQUE INDEX IF NOT EXISTS stock_lots_receipt_variant ON public.stock_lots (receipt_id, variant_id) WHERE receipt_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS stock_lots_one_opening ON public.stock_lots (variant_id) WHERE kind = 'opening';

-- How many of a lot each shop / store holds.
CREATE TABLE IF NOT EXISTS public.stock_lot_stock (
    lot_id TEXT NOT NULL REFERENCES public.stock_lots(id) ON DELETE CASCADE,
    showroom_id TEXT NOT NULL,
    quantity INTEGER NOT NULL DEFAULT 0 CHECK (quantity >= 0),
    PRIMARY KEY (lot_id, showroom_id)
);
CREATE INDEX IF NOT EXISTS stock_lot_stock_showroom_idx ON public.stock_lot_stock (showroom_id);

-- One numbered piece (only for products with track_units).
CREATE TABLE IF NOT EXISTS public.stock_units (
    id TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
    unit_no BIGINT NOT NULL UNIQUE DEFAULT nextval('public.stock_unit_no_seq'),
    variant_id TEXT NOT NULL REFERENCES public.product_variants(id) ON DELETE CASCADE,
    product_id TEXT,
    lot_id TEXT NOT NULL REFERENCES public.stock_lots(id) ON DELETE CASCADE,
    showroom_id TEXT,
    status TEXT NOT NULL DEFAULT 'in_stock'
        CHECK (status IN ('in_stock', 'sold', 'damaged', 'lost', 'moving', 'removed')),
    -- The shop bill it was last sold on.
    sale_id TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS stock_units_lot_idx ON public.stock_units (lot_id, showroom_id, status, unit_no);
CREATE INDEX IF NOT EXISTS stock_units_variant_idx ON public.stock_units (variant_id, status);
CREATE INDEX IF NOT EXISTS stock_units_sale_idx ON public.stock_units (sale_id) WHERE sale_id IS NOT NULL;

-- Every lot change: the lot's history (and a piece's, through unit_ids).
CREATE TABLE IF NOT EXISTS public.stock_lot_moves (
    id TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
    lot_id TEXT NOT NULL REFERENCES public.stock_lots(id) ON DELETE CASCADE,
    showroom_id TEXT NOT NULL,
    variant_id TEXT NOT NULL,
    delta INTEGER NOT NULL,
    -- Same words as inventory_movements.reason, plus opening / sync.
    reason TEXT NOT NULL,
    reference_id TEXT,
    note TEXT,
    cost NUMERIC(12, 2),
    unit_ids TEXT[],
    created_by UUID,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS stock_lot_moves_lot_idx ON public.stock_lot_moves (lot_id, created_at);
CREATE INDEX IF NOT EXISTS stock_lot_moves_ref_idx ON public.stock_lot_moves (reference_id, variant_id);
CREATE INDEX IF NOT EXISTS stock_lot_moves_units_idx ON public.stock_lot_moves USING gin (unit_ids);

-- Which lots (and pieces) a shop bill line came from.
ALTER TABLE public.pos_sale_items
    ADD COLUMN IF NOT EXISTS lots JSONB,
    ADD COLUMN IF NOT EXISTS unit_ids TEXT[];

DO $$
DECLARE t TEXT;
BEGIN
    FOREACH t IN ARRAY ARRAY['stock_lots', 'stock_lot_stock', 'stock_units', 'stock_lot_moves'] LOOP
        EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
        EXECUTE format('REVOKE ALL ON public.%I FROM anon, authenticated', t);
    END LOOP;
END $$;
REVOKE ALL ON SEQUENCE public.stock_lot_no_seq, public.stock_unit_no_seq FROM anon, authenticated;

-- ----------------------------------------------------------------------
-- Put pieces into a lot at a shop. p_units = pieces coming back (a return,
-- the other end of a transfer); the rest are new numbered pieces.
-- ----------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.stock_lot_put(
    p_lot TEXT, p_showroom TEXT, p_qty INTEGER, p_reason TEXT,
    p_ref TEXT DEFAULT NULL, p_note TEXT DEFAULT NULL, p_actor UUID DEFAULT NULL, p_units TEXT[] DEFAULT NULL
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_lot public.stock_lots%ROWTYPE;
    v_track BOOLEAN;
    v_units TEXT[] := '{}';
    v_new INTEGER;
BEGIN
    IF p_qty <= 0 THEN RETURN; END IF;
    SELECT * INTO v_lot FROM public.stock_lots WHERE id = p_lot;
    IF NOT FOUND THEN RETURN; END IF;
    SELECT COALESCE(track_units, false) INTO v_track FROM public.products WHERE id = v_lot.product_id;

    INSERT INTO public.stock_lot_stock (lot_id, showroom_id, quantity)
    VALUES (p_lot, p_showroom, p_qty)
    ON CONFLICT (lot_id, showroom_id) DO UPDATE SET quantity = public.stock_lot_stock.quantity + EXCLUDED.quantity;

    IF v_track THEN
        IF p_units IS NOT NULL AND cardinality(p_units) > 0 THEN
            SELECT COALESCE(array_agg(id), '{}') INTO v_units FROM (
                SELECT id FROM public.stock_units
                WHERE id = ANY(p_units) AND lot_id = p_lot AND status <> 'in_stock'
                ORDER BY array_position(p_units, id) LIMIT p_qty
            ) z;
            UPDATE public.stock_units
            SET status = 'in_stock', showroom_id = p_showroom, sale_id = NULL, updated_at = now()
            WHERE id = ANY(v_units);
        END IF;
        v_new := p_qty - COALESCE(cardinality(v_units), 0);
        IF v_new > 0 THEN
            WITH ins AS (
                INSERT INTO public.stock_units (variant_id, product_id, lot_id, showroom_id, status)
                SELECT v_lot.variant_id, v_lot.product_id, p_lot, p_showroom, 'in_stock' FROM generate_series(1, v_new)
                RETURNING id
            )
            SELECT v_units || COALESCE(array_agg(id), '{}') INTO v_units FROM ins;
        END IF;
    END IF;

    INSERT INTO public.stock_lot_moves (lot_id, showroom_id, variant_id, delta, reason, reference_id, note, cost, unit_ids, created_by)
    VALUES (p_lot, p_showroom, v_lot.variant_id, p_qty, p_reason, p_ref, NULLIF(btrim(COALESCE(p_note, '')), ''),
            v_lot.cost, NULLIF(v_units, '{}'), p_actor);
END;
$$;

-- ----------------------------------------------------------------------
-- Take pieces of a variant from a shop's lots: lots holding the asked-for
-- pieces first, then the asked-for lots, then the oldest (FIFO).
-- Returns [{ lot_id, lot_no, qty, cost, units: [...] }].
-- ----------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.stock_lot_take(
    p_variant TEXT, p_showroom TEXT, p_qty INTEGER, p_reason TEXT,
    p_ref TEXT DEFAULT NULL, p_note TEXT DEFAULT NULL, p_actor UUID DEFAULT NULL,
    p_status TEXT DEFAULT 'removed', p_sale TEXT DEFAULT NULL,
    p_lots TEXT[] DEFAULT NULL, p_units TEXT[] DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_left INTEGER := p_qty;
    v_track BOOLEAN;
    v_out JSONB := '[]'::jsonb;
    v_units TEXT[];
    v_n INTEGER;
    r RECORD;
BEGIN
    IF p_qty <= 0 THEN RETURN v_out; END IF;
    SELECT COALESCE(pr.track_units, false) INTO v_track
    FROM public.product_variants v JOIN public.products pr ON pr.id = v.product_id
    WHERE v.id = p_variant;

    FOR r IN
        SELECT x.* FROM (
            SELECT l.id, l.lot_no, l.cost, l.received_at, s.quantity,
                   (SELECT count(*) FROM public.stock_units u
                    WHERE u.lot_id = l.id AND u.showroom_id = p_showroom AND u.status = 'in_stock'
                      AND u.id = ANY(COALESCE(p_units, '{}'))) AS wanted
            FROM public.stock_lots l
            JOIN public.stock_lot_stock s ON s.lot_id = l.id AND s.showroom_id = p_showroom
            WHERE l.variant_id = p_variant AND s.quantity > 0
        ) x
        ORDER BY (x.wanted > 0) DESC, array_position(COALESCE(p_lots, '{}'), x.id) NULLS LAST, x.received_at, x.lot_no
    LOOP
        EXIT WHEN v_left <= 0;
        v_n := LEAST(v_left, r.quantity);
        UPDATE public.stock_lot_stock SET quantity = quantity - v_n WHERE lot_id = r.id AND showroom_id = p_showroom;

        v_units := NULL;
        IF v_track THEN
            SELECT array_agg(id) INTO v_units FROM (
                SELECT u.id FROM public.stock_units u
                WHERE u.lot_id = r.id AND u.showroom_id = p_showroom AND u.status = 'in_stock'
                ORDER BY (u.id = ANY(COALESCE(p_units, '{}'))) DESC, u.unit_no
                LIMIT v_n
            ) z;
            UPDATE public.stock_units
            SET status = p_status,
                sale_id = CASE WHEN p_status = 'sold' THEN p_sale ELSE sale_id END,
                updated_at = now()
            WHERE id = ANY(COALESCE(v_units, '{}'));
        END IF;

        INSERT INTO public.stock_lot_moves (lot_id, showroom_id, variant_id, delta, reason, reference_id, note, cost, unit_ids, created_by)
        VALUES (r.id, p_showroom, p_variant, -v_n, p_reason, p_ref, NULLIF(btrim(COALESCE(p_note, '')), ''), r.cost, v_units, p_actor);

        v_out := v_out || jsonb_build_array(jsonb_build_object(
            'lot_id', r.id, 'lot_no', r.lot_no, 'qty', v_n, 'cost', r.cost, 'units', to_jsonb(COALESCE(v_units, '{}'))));
        v_left := v_left - v_n;
    END LOOP;
    RETURN v_out;
END;
$$;

-- ----------------------------------------------------------------------
-- The variant's opening lot (created on first need, at today's cost).
-- ----------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.stock_opening_lot(p_variant TEXT)
RETURNS TEXT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE v_id TEXT;
BEGIN
    SELECT id INTO v_id FROM public.stock_lots WHERE variant_id = p_variant AND kind = 'opening';
    IF v_id IS NOT NULL THEN RETURN v_id; END IF;
    INSERT INTO public.stock_lots (variant_id, product_id, kind, unit_cost, cost, received_at)
    SELECT v.id, v.product_id, 'opening', COALESCE(v.cost_price, p.cost_price), COALESCE(v.cost_price, p.cost_price),
           -- before every purchase lot, so FIFO sells the old stock first
           COALESCE((SELECT min(received_at) FROM public.stock_lots WHERE variant_id = v.id), now()) - interval '1 second'
    FROM public.product_variants v JOIN public.products p ON p.id = v.product_id
    WHERE v.id = p_variant
    ON CONFLICT (variant_id) WHERE kind = 'opening' DO NOTHING
    RETURNING id INTO v_id;
    IF v_id IS NULL THEN
        SELECT id INTO v_id FROM public.stock_lots WHERE variant_id = p_variant AND kind = 'opening';
    END IF;
    RETURN v_id;
END;
$$;

-- ----------------------------------------------------------------------
-- Line a shop's lots up with what it really holds (p_qty; product_stock
-- when null). Extra stock → opening lot; missing stock → taken FIFO.
-- ----------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.stock_lot_sync(p_variant TEXT, p_showroom TEXT, p_qty INTEGER DEFAULT NULL)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_qty INTEGER := p_qty;
    v_lots INTEGER;
BEGIN
    IF v_qty IS NULL THEN
        SELECT COALESCE(max(quantity), 0) INTO v_qty FROM public.product_stock
        WHERE variant_id = p_variant AND showroom_id = p_showroom;
    END IF;
    v_qty := GREATEST(v_qty, 0);
    SELECT COALESCE(sum(s.quantity), 0) INTO v_lots
    FROM public.stock_lot_stock s JOIN public.stock_lots l ON l.id = s.lot_id
    WHERE l.variant_id = p_variant AND s.showroom_id = p_showroom;

    IF v_qty > v_lots THEN
        PERFORM public.stock_lot_put(public.stock_opening_lot(p_variant), p_showroom, v_qty - v_lots, 'opening');
        UPDATE public.stock_lots SET qty_in = qty_in + (v_qty - v_lots)
        WHERE id = public.stock_opening_lot(p_variant);
    ELSIF v_qty < v_lots THEN
        PERFORM public.stock_lot_take(p_variant, p_showroom, v_lots - v_qty, 'sync');
    END IF;
END;
$$;

-- Every shop at once (the trace screen calls this before reading).
CREATE OR REPLACE FUNCTION public.stock_lot_sync_variant(p_variant TEXT)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE r RECORD;
BEGIN
    FOR r IN
        SELECT showroom_id FROM public.product_stock WHERE variant_id = p_variant
        UNION
        SELECT s.showroom_id FROM public.stock_lot_stock s JOIN public.stock_lots l ON l.id = s.lot_id
        WHERE l.variant_id = p_variant AND s.quantity > 0
    LOOP
        -- Same lock stock_apply takes, so a sale cannot run in between.
        PERFORM 1 FROM public.product_stock WHERE variant_id = p_variant AND showroom_id = r.showroom_id FOR UPDATE;
        PERFORM public.stock_lot_sync(p_variant, r.showroom_id);
    END LOOP;
END;
$$;

-- ----------------------------------------------------------------------
-- Real cost per piece of a purchase's lots: bill price with the purchase's
-- discount and extra cost shared by value.
-- ----------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.stock_receipt_lot_costs(p_receipt TEXT)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_goods NUMERIC;
    v_factor NUMERIC := 1;
    r public.stock_receipts%ROWTYPE;
BEGIN
    SELECT * INTO r FROM public.stock_receipts WHERE id = p_receipt;
    IF NOT FOUND THEN RETURN; END IF;
    SELECT COALESCE(sum(quantity * unit_cost), 0) INTO v_goods
    FROM public.stock_receipt_items WHERE receipt_id = p_receipt AND unit_cost IS NOT NULL;
    IF v_goods > 0 THEN
        v_factor := GREATEST(v_goods - COALESCE(r.discount, 0) + COALESCE(r.extra_cost, 0), 0) / v_goods;
    END IF;
    UPDATE public.stock_lots l
    SET unit_cost = i.unit_cost,
        cost = ROUND(i.unit_cost * v_factor, 2),
        supplier_id = r.supplier_id
    FROM (
        SELECT variant_id, max(unit_cost) AS unit_cost FROM public.stock_receipt_items
        WHERE receipt_id = p_receipt AND variant_id IS NOT NULL GROUP BY variant_id
    ) i
    WHERE l.receipt_id = p_receipt AND l.variant_id = i.variant_id
      AND (l.unit_cost IS DISTINCT FROM i.unit_cost OR l.cost IS DISTINCT FROM ROUND(i.unit_cost * v_factor, 2)
           OR l.supplier_id IS DISTINCT FROM r.supplier_id);
END;
$$;

CREATE OR REPLACE FUNCTION public.stock_receipt_lot_costs_trg()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
    IF TG_TABLE_NAME = 'stock_receipts' THEN
        PERFORM public.stock_receipt_lot_costs(NEW.id);
    ELSE
        PERFORM public.stock_receipt_lot_costs(COALESCE(NEW.receipt_id, OLD.receipt_id));
    END IF;
    RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS stock_receipts_lot_costs ON public.stock_receipts;
CREATE TRIGGER stock_receipts_lot_costs
    AFTER UPDATE OF discount, extra_cost, total_cost, supplier_id ON public.stock_receipts
    FOR EACH ROW EXECUTE FUNCTION public.stock_receipt_lot_costs_trg();

DROP TRIGGER IF EXISTS stock_receipt_items_lot_costs ON public.stock_receipt_items;
CREATE TRIGGER stock_receipt_items_lot_costs
    AFTER INSERT OR UPDATE OF unit_cost, quantity ON public.stock_receipt_items
    FOR EACH ROW EXECUTE FUNCTION public.stock_receipt_lot_costs_trg();

-- ----------------------------------------------------------------------
-- The hint for one variant in this transaction: { lots: [ids], units: [ids] }.
-- ----------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.stock_hint(p_variant TEXT, p_key TEXT)
RETURNS TEXT[]
LANGUAGE sql
STABLE
SET search_path = public, pg_temp
AS $$
    SELECT CASE WHEN h IS NULL THEN NULL ELSE ARRAY(SELECT jsonb_array_elements_text(COALESCE(h -> p_variant -> p_key, '[]'::jsonb))) END
    FROM (SELECT NULLIF(current_setting('app.stock_hints', true), '')::jsonb AS h) s;
$$;

-- ----------------------------------------------------------------------
-- The trigger: one inventory_movements row → the matching lot moves.
-- ----------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.inventory_movement_lots()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_variant TEXT := NEW.variant_id;
    v_shop TEXT := NEW.showroom_id;
    v_qty INTEGER := abs(NEW.delta);
    v_now INTEGER;
    v_lot TEXT;
    v_taken JSONB;
    v_units TEXT[] := public.stock_hint(NEW.variant_id, 'units');
    v_lots TEXT[] := public.stock_hint(NEW.variant_id, 'lots');
    v_sale public.pos_sales%ROWTYPE;
    v_status TEXT;
    v_left INTEGER;
    v_back INTEGER;
    v_cost NUMERIC;
    v_known INTEGER;
    v_line TEXT;
    r RECORD;
BEGIN
    IF v_variant IS NULL OR v_shop IS NULL OR COALESCE(NEW.delta, 0) = 0 THEN RETURN NULL; END IF;
    IF NOT EXISTS (SELECT 1 FROM public.product_variants WHERE id = v_variant) THEN RETURN NULL; END IF;

    -- product_stock already holds the new number; line the lots up with the old one.
    SELECT COALESCE(max(quantity), 0) INTO v_now FROM public.product_stock WHERE variant_id = v_variant AND showroom_id = v_shop;
    PERFORM public.stock_lot_sync(v_variant, v_shop, v_now - NEW.delta);

    IF NEW.reason IN ('stock_in', 'stock_in_fix') AND EXISTS (SELECT 1 FROM public.stock_receipts WHERE id = NEW.reference_id) THEN
        -- A supplier purchase (or a fix to one): its own lot.
        INSERT INTO public.stock_lots (variant_id, product_id, kind, receipt_id, supplier_id, unit_cost, cost, received_at)
        SELECT v_variant, v.product_id, 'purchase', r2.id, r2.supplier_id, NEW.unit_cost, NEW.unit_cost,
               COALESCE(r2.created_at, now())
        FROM public.product_variants v, public.stock_receipts r2
        WHERE v.id = v_variant AND r2.id = NEW.reference_id
        ON CONFLICT (receipt_id, variant_id) WHERE receipt_id IS NOT NULL DO NOTHING;
        SELECT id INTO v_lot FROM public.stock_lots WHERE receipt_id = NEW.reference_id AND variant_id = v_variant;

        IF NEW.delta > 0 THEN
            PERFORM public.stock_lot_put(v_lot, v_shop, v_qty, NEW.reason, NEW.reference_id, NEW.note, NEW.created_by);
        ELSE
            PERFORM public.stock_lot_take(v_variant, v_shop, v_qty, NEW.reason, NEW.reference_id, NEW.note, NEW.created_by,
                                          'removed', NULL, ARRAY[v_lot], v_units);
        END IF;
        UPDATE public.stock_lots SET qty_in = GREATEST(qty_in + NEW.delta, 0) WHERE id = v_lot;
        PERFORM public.stock_receipt_lot_costs(NEW.reference_id);

    ELSIF NEW.reason = 'transfer_in' THEN
        -- Same lots (and pieces) that left the other shop.
        v_left := v_qty;
        FOR r IN
            SELECT lot_id, -delta AS qty, unit_ids FROM public.stock_lot_moves
            WHERE reference_id = NEW.reference_id AND variant_id = v_variant AND reason = 'transfer_out'
            ORDER BY created_at
        LOOP
            EXIT WHEN v_left <= 0;
            PERFORM public.stock_lot_put(r.lot_id, v_shop, LEAST(r.qty, v_left), 'transfer_in', NEW.reference_id, NEW.note, NEW.created_by, r.unit_ids);
            v_left := v_left - LEAST(r.qty, v_left);
        END LOOP;
        IF v_left > 0 THEN
            PERFORM public.stock_lot_put(public.stock_opening_lot(v_variant), v_shop, v_left, 'transfer_in', NEW.reference_id, NEW.note, NEW.created_by);
        END IF;

    ELSIF NEW.reason = 'pos_return' THEN
        -- Back into the lots the bill took from (newest first), with its pieces.
        SELECT * INTO v_sale FROM public.pos_sales WHERE receipt_no = NEW.note;
        v_left := v_qty;
        IF FOUND THEN
            FOR r IN
                SELECT t.lot_id, t.taken - COALESCE(b.back, 0) AS open_qty
                FROM (
                    SELECT lot_id, sum(-delta)::INTEGER AS taken, max(created_at) AS last_at FROM public.stock_lot_moves
                    WHERE reference_id = v_sale.id AND variant_id = v_variant AND reason = 'pos_sale' GROUP BY lot_id
                ) t
                LEFT JOIN (
                    SELECT lot_id, sum(delta)::INTEGER AS back FROM public.stock_lot_moves
                    WHERE note = v_sale.receipt_no AND variant_id = v_variant AND reason = 'pos_return' GROUP BY lot_id
                ) b ON b.lot_id = t.lot_id
                ORDER BY (SELECT count(*) FROM public.stock_units u WHERE u.lot_id = t.lot_id AND u.id = ANY(COALESCE(v_units, '{}'))) DESC,
                         t.last_at DESC,
                         (SELECT l2.received_at FROM public.stock_lots l2 WHERE l2.id = t.lot_id) DESC
            LOOP
                EXIT WHEN v_left <= 0;
                CONTINUE WHEN r.open_qty <= 0;
                v_back := LEAST(r.open_qty, v_left);
                PERFORM public.stock_lot_put(r.lot_id, v_shop, v_back, 'pos_return', NEW.reference_id, NEW.note, NEW.created_by,
                    ARRAY(
                        SELECT u.id FROM public.stock_units u
                        WHERE u.lot_id = r.lot_id AND u.sale_id = v_sale.id AND u.status = 'sold'
                        ORDER BY (u.id = ANY(COALESCE(v_units, '{}'))) DESC, u.unit_no DESC
                        LIMIT v_back
                    ));
                v_left := v_left - v_back;
            END LOOP;
        END IF;
        IF v_left > 0 THEN
            -- A bill from before lots: newest lot of the item.
            SELECT id INTO v_lot FROM public.stock_lots WHERE variant_id = v_variant ORDER BY received_at DESC, lot_no DESC LIMIT 1;
            PERFORM public.stock_lot_put(COALESCE(v_lot, public.stock_opening_lot(v_variant)), v_shop, v_left, 'pos_return', NEW.reference_id, NEW.note, NEW.created_by);
        END IF;

    ELSIF NEW.delta > 0 THEN
        -- Found / counted up / anything else coming in: the hinted lot, else the newest.
        v_lot := NULL;
        IF v_lots IS NOT NULL AND cardinality(v_lots) > 0 THEN
            SELECT id INTO v_lot FROM public.stock_lots WHERE id = ANY(v_lots) AND variant_id = v_variant LIMIT 1;
        END IF;
        IF v_lot IS NULL THEN
            SELECT id INTO v_lot FROM public.stock_lots WHERE variant_id = v_variant ORDER BY received_at DESC, lot_no DESC LIMIT 1;
        END IF;
        PERFORM public.stock_lot_put(COALESCE(v_lot, public.stock_opening_lot(v_variant)), v_shop, v_qty, NEW.reason, NEW.reference_id, NEW.note, NEW.created_by, v_units);

    ELSE
        -- Going out: a sale, a write-off, a count down, a transfer out.
        v_status := CASE
            WHEN NEW.reason = 'pos_sale' THEN 'sold'
            WHEN NEW.reason = 'adjust_damaged' THEN 'damaged'
            WHEN NEW.reason = 'adjust_lost' THEN 'lost'
            WHEN NEW.reason = 'transfer_out' THEN 'moving'
            ELSE 'removed' END;
        v_taken := public.stock_lot_take(v_variant, v_shop, v_qty, NEW.reason, NEW.reference_id, NEW.note, NEW.created_by,
                                         v_status, CASE WHEN NEW.reason = 'pos_sale' THEN NEW.reference_id END, v_lots, v_units);

        IF NEW.reason = 'pos_sale' THEN
            -- The bill line keeps the lots and their real cost.
            SELECT COALESCE(sum((e->>'qty')::INTEGER * (e->>'cost')::NUMERIC) FILTER (WHERE e->>'cost' IS NOT NULL), 0),
                   COALESCE(sum((e->>'qty')::INTEGER) FILTER (WHERE e->>'cost' IS NOT NULL), 0)
            INTO v_cost, v_known
            FROM jsonb_array_elements(v_taken) e;

            SELECT id INTO v_line FROM public.pos_sale_items
            WHERE sale_id = NEW.reference_id AND variant_id = v_variant AND quantity = v_qty AND lots IS NULL
            ORDER BY id LIMIT 1;
            UPDATE public.pos_sale_items
            SET lots = v_taken,
                unit_ids = NULLIF(ARRAY(SELECT jsonb_array_elements_text(e->'units') FROM jsonb_array_elements(v_taken) e), '{}'),
                -- Pieces from a lot without a buying price keep the price the bill already had.
                cost_price = CASE
                    WHEN v_known = 0 THEN cost_price
                    ELSE ROUND((v_cost + COALESCE(cost_price, 0) * (v_qty - v_known)) / v_qty, 2) END
            WHERE id = v_line;
        END IF;
    END IF;
    RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS inventory_movements_lots ON public.inventory_movements;
CREATE TRIGGER inventory_movements_lots
    AFTER INSERT ON public.inventory_movements
    FOR EACH ROW EXECUTE FUNCTION public.inventory_movement_lots();

-- ----------------------------------------------------------------------
-- Hints from bill / count lines: items[].lot_nos and items[].unit_nos
-- (numbers read off labels) → { variant_id: { lots: [ids], units: [ids] } }.
-- ----------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.stock_hints_from_items(p_items JSONB)
RETURNS JSONB
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
    WITH x AS (
        SELECT i->>'variant_id' AS v, n.no AS no, 'lot' AS k
        FROM jsonb_array_elements(COALESCE(p_items, '[]'::jsonb)) i,
             jsonb_array_elements_text(CASE WHEN jsonb_typeof(i->'lot_nos') = 'array' THEN i->'lot_nos' ELSE '[]'::jsonb END) n(no)
        UNION ALL
        SELECT i->>'variant_id', n.no, 'unit'
        FROM jsonb_array_elements(COALESCE(p_items, '[]'::jsonb)) i,
             jsonb_array_elements_text(CASE WHEN jsonb_typeof(i->'unit_nos') = 'array' THEN i->'unit_nos' ELSE '[]'::jsonb END) n(no)
    ), y AS (
        SELECT x.v,
               jsonb_build_object(
                   'lots', COALESCE(jsonb_agg(DISTINCT l.id) FILTER (WHERE l.id IS NOT NULL), '[]'::jsonb),
                   'units', COALESCE(jsonb_agg(DISTINCT u.id) FILTER (WHERE u.id IS NOT NULL), '[]'::jsonb)) AS h
        FROM x
        LEFT JOIN public.stock_lots l ON x.k = 'lot' AND x.no ~ '^\d{1,15}$' AND l.lot_no = x.no::BIGINT AND l.variant_id = x.v
        LEFT JOIN public.stock_units u ON x.k = 'unit' AND x.no ~ '^\d{1,15}$' AND u.unit_no = x.no::BIGINT AND u.variant_id = x.v
        WHERE x.v IS NOT NULL
        GROUP BY x.v
    )
    SELECT COALESCE(jsonb_object_agg(v, h), '{}'::jsonb) FROM y;
$$;

-- ----------------------------------------------------------------------
-- Wrappers the API calls. Same input as the wrapped function, plus
-- lot_nos / unit_nos on the lines.
-- ----------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.pos_create_sale_lots(p JSONB)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_showroom TEXT;
    v_out JSONB;
    v_bad TEXT;
BEGIN
    SELECT showroom_id INTO v_showroom FROM public.pos_sessions WHERE id = p->>'session_id' AND status = 'open';

    -- A numbered product is sold piece by piece: every piece scanned, and on this shop's shelf.
    SELECT concat_ws(' ', pr.title, NULLIF(i->>'label', '')) INTO v_bad
    FROM jsonb_array_elements(COALESCE(p->'items', '[]'::jsonb)) i
    JOIN public.products pr ON pr.id = i->>'product_id' AND pr.track_units
    WHERE NULLIF(i->>'variant_id', '') IS NOT NULL
      AND (SELECT count(DISTINCT u.id) FROM public.stock_units u
           WHERE u.variant_id = i->>'variant_id' AND u.status = 'in_stock' AND u.showroom_id = v_showroom
             AND u.unit_no::TEXT IN (SELECT jsonb_array_elements_text(
                 CASE WHEN jsonb_typeof(i->'unit_nos') = 'array' THEN i->'unit_nos' ELSE '[]'::jsonb END)))
          <> COALESCE((i->>'quantity')::INTEGER, 0)
    LIMIT 1;
    IF v_bad IS NOT NULL THEN
        RAISE EXCEPTION 'unit_scan_required:%', v_bad USING ERRCODE = '22023';
    END IF;

    PERFORM set_config('app.stock_hints', public.stock_hints_from_items(p->'items')::TEXT, true);
    v_out := public.pos_create_sale(p);
    PERFORM set_config('app.stock_hints', '', true);
    RETURN v_out;
END;
$$;

-- Returns: items [{ sale_item_id, quantity, unit_nos? }]
CREATE OR REPLACE FUNCTION public.pos_return_sale_lots(p JSONB)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE v_out JSONB;
BEGIN
    PERFORM set_config('app.stock_hints', public.stock_hints_from_items((
        SELECT COALESCE(jsonb_agg(i || jsonb_build_object('variant_id', s.variant_id)), '[]'::jsonb)
        FROM jsonb_array_elements(COALESCE(p->'items', '[]'::jsonb)) i
        JOIN public.pos_sale_items s ON s.id = i->>'sale_item_id'
    ))::TEXT, true);
    v_out := public.pos_return_sale(p);
    PERFORM set_config('app.stock_hints', '', true);
    RETURN v_out;
END;
$$;

CREATE OR REPLACE FUNCTION public.inventory_adjust_lots(p JSONB)
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE v_out INTEGER;
BEGIN
    PERFORM set_config('app.stock_hints', public.stock_hints_from_items(p->'items')::TEXT, true);
    v_out := public.inventory_adjust(p);
    PERFORM set_config('app.stock_hints', '', true);
    RETURN v_out;
END;
$$;

-- ----------------------------------------------------------------------
-- Turn numbered pieces on/off for a product. On: every piece in stock gets
-- a number now (print their labels). Off: pieces in stock are retired.
-- ----------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.product_set_track_units(p_product TEXT, p_on BOOLEAN, p_actor UUID DEFAULT NULL)
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_made INTEGER := 0;
    v_need INTEGER;
    r RECORD;
BEGIN
    IF p_actor IS NOT NULL THEN PERFORM set_config('app.actor_id', p_actor::TEXT, true); END IF;
    UPDATE public.products SET track_units = p_on WHERE id = p_product;
    IF NOT FOUND THEN RAISE EXCEPTION 'product_not_found' USING ERRCODE = '22023'; END IF;

    IF NOT p_on THEN
        UPDATE public.stock_units SET status = 'removed', updated_at = now()
        WHERE product_id = p_product AND status = 'in_stock';
        RETURN 0;
    END IF;

    FOR r IN SELECT id FROM public.product_variants WHERE product_id = p_product LOOP
        PERFORM public.stock_lot_sync_variant(r.id);
    END LOOP;

    FOR r IN
        SELECT l.id AS lot_id, l.variant_id, s.showroom_id, s.quantity,
               (SELECT count(*) FROM public.stock_units u WHERE u.lot_id = l.id AND u.showroom_id = s.showroom_id AND u.status = 'in_stock') AS have
        FROM public.stock_lots l JOIN public.stock_lot_stock s ON s.lot_id = l.id
        WHERE l.product_id = p_product AND s.quantity > 0
    LOOP
        v_need := r.quantity - r.have;
        IF v_need > 0 THEN
            INSERT INTO public.stock_units (variant_id, product_id, lot_id, showroom_id, status)
            SELECT r.variant_id, p_product, r.lot_id, r.showroom_id, 'in_stock' FROM generate_series(1, v_need);
            v_made := v_made + v_need;
        END IF;
    END LOOP;
    RETURN v_made;
END;
$$;

-- ----------------------------------------------------------------------
-- Opening lots for the stock already on the shelves (once).
-- ----------------------------------------------------------------------
WITH src AS (
    SELECT v.id AS variant_id, v.product_id, COALESCE(v.cost_price, p.cost_price) AS cost, sum(ps.quantity)::INTEGER AS qty
    FROM public.product_variants v
    JOIN public.products p ON p.id = v.product_id
    JOIN public.product_stock ps ON ps.variant_id = v.id AND ps.quantity > 0
    WHERE NOT EXISTS (SELECT 1 FROM public.stock_lots l WHERE l.variant_id = v.id)
    GROUP BY v.id, v.product_id, v.cost_price, p.cost_price
), lots AS (
    INSERT INTO public.stock_lots (variant_id, product_id, kind, unit_cost, cost, qty_in, received_at)
    SELECT variant_id, product_id, 'opening', cost, cost, qty, now() - interval '1 day' FROM src
    RETURNING id, variant_id, cost
), shelf AS (
    INSERT INTO public.stock_lot_stock (lot_id, showroom_id, quantity)
    SELECT lots.id, ps.showroom_id, ps.quantity
    FROM lots JOIN public.product_stock ps ON ps.variant_id = lots.variant_id AND ps.quantity > 0
    RETURNING lot_id, showroom_id, quantity
)
INSERT INTO public.stock_lot_moves (lot_id, showroom_id, variant_id, delta, reason, cost)
SELECT shelf.lot_id, shelf.showroom_id, lots.variant_id, shelf.quantity, 'opening', lots.cost
FROM shelf JOIN lots ON lots.id = shelf.lot_id;

-- ----------------------------------------------------------------------
-- Access: service role only.
-- ----------------------------------------------------------------------
DO $$
DECLARE f TEXT;
BEGIN
    FOREACH f IN ARRAY ARRAY[
        'stock_lot_put(text, text, integer, text, text, text, uuid, text[])',
        'stock_lot_take(text, text, integer, text, text, text, uuid, text, text, text[], text[])',
        'stock_opening_lot(text)',
        'stock_lot_sync(text, text, integer)',
        'stock_lot_sync_variant(text)',
        'stock_receipt_lot_costs(text)',
        'stock_receipt_lot_costs_trg()',
        'stock_hint(text, text)',
        'inventory_movement_lots()',
        'stock_hints_from_items(jsonb)',
        'pos_create_sale_lots(jsonb)',
        'pos_return_sale_lots(jsonb)',
        'inventory_adjust_lots(jsonb)',
        'product_set_track_units(text, boolean, uuid)'
    ] LOOP
        EXECUTE format('REVOKE ALL ON FUNCTION public.%s FROM PUBLIC, anon, authenticated', f);
        EXECUTE format('GRANT EXECUTE ON FUNCTION public.%s TO service_role', f);
    END LOOP;
END $$;
