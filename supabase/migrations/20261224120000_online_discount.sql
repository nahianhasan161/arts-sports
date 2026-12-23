-- ==========================================================
-- Website discount: one % off the shop price, on the website only
--
-- `regular_price` + the product's own discount / promotion stay the SHOP
-- price: get_effective_prices() is unchanged and the register keeps using it.
-- app_settings.online_discount_percent (0 = off) takes a further % off on the
-- website, rounded to a whole taka:
--
--   * get_online_prices() / get_online_variant_prices(): what the website
--     charges. Used by the storefront badges, checkout, website coupons,
--     feeds and "order again".
--   * products.price / discount_percent (derived columns the storefront
--     lists, filters and sorts by) hold the website price, kept right by a
--     trigger. original_price stays the shop's regular price.
--
-- Custom jerseys have their own prices and are not touched.
-- Re-runnable. With the setting absent or 0 every price is as before.
-- ==========================================================

CREATE OR REPLACE FUNCTION public.online_discount_percent()
RETURNS numeric
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $$
    -- Its own function because setting_numeric() is not open to shoppers.
    SELECT LEAST(GREATEST(public.setting_numeric('online_discount_percent', 0), 0), 90);
$$;
REVOKE ALL ON FUNCTION public.online_discount_percent() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.online_discount_percent() TO anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION public.online_price(p_shop_price numeric, p_percent numeric)
RETURNS numeric
LANGUAGE sql
IMMUTABLE
AS $$
    SELECT CASE WHEN COALESCE(p_percent, 0) > 0
                THEN LEAST(ROUND(p_shop_price * (1 - p_percent / 100.0)), p_shop_price)
                ELSE p_shop_price END;
$$;

CREATE OR REPLACE FUNCTION public.get_online_prices(p_product_ids text[])
RETURNS TABLE(product_id text, regular_price numeric, base_price numeric, final_price numeric, discount_type text, discount_value numeric, promotion_id text, promotion_name text, source text)
LANGUAGE sql
STABLE
AS $$
    SELECT e.product_id, e.regular_price, e.base_price,
           public.online_price(e.final_price, o.pct),
           CASE WHEN o.pct > 0 THEN 'percentage' ELSE e.discount_type END,
           CASE WHEN o.pct > 0 AND e.regular_price > 0
                THEN ROUND((e.regular_price - public.online_price(e.final_price, o.pct)) / e.regular_price * 100, 2)
                ELSE e.discount_value END,
           e.promotion_id, e.promotion_name, e.source
    FROM public.get_effective_prices(p_product_ids) e
    CROSS JOIN (SELECT public.online_discount_percent() AS pct) o;
$$;

CREATE OR REPLACE FUNCTION public.get_online_variant_prices(p_variant_ids text[])
RETURNS TABLE(variant_id text, product_id text, regular_price numeric, base_price numeric, final_price numeric, discount_type text, discount_value numeric, promotion_id text, promotion_name text, source text)
LANGUAGE sql
STABLE
AS $$
    SELECT e.variant_id, e.product_id, e.regular_price, e.base_price,
           public.online_price(e.final_price, o.pct),
           CASE WHEN o.pct > 0 THEN 'percentage' ELSE e.discount_type END,
           CASE WHEN o.pct > 0 AND e.regular_price > 0
                THEN ROUND((e.regular_price - public.online_price(e.final_price, o.pct)) / e.regular_price * 100, 2)
                ELSE e.discount_value END,
           e.promotion_id, e.promotion_name, e.source
    FROM public.get_effective_variant_prices(p_variant_ids) e
    CROSS JOIN (SELECT public.online_discount_percent() AS pct) o;
$$;

-- Coupons serve both the website and the register: the caller says which price.
CREATE OR REPLACE FUNCTION public.get_channel_prices(p_product_ids text[], p_online boolean)
RETURNS TABLE(product_id text, regular_price numeric, base_price numeric, final_price numeric, discount_type text, discount_value numeric, promotion_id text, promotion_name text, source text)
LANGUAGE plpgsql
STABLE
AS $$
BEGIN
    IF p_online THEN
        RETURN QUERY SELECT * FROM public.get_online_prices(p_product_ids);
    ELSE
        RETURN QUERY SELECT * FROM public.get_effective_prices(p_product_ids);
    END IF;
END;
$$;
GRANT EXECUTE ON FUNCTION public.online_price(numeric, numeric), public.get_online_prices(text[]),
    public.get_online_variant_prices(text[]), public.get_channel_prices(text[], boolean) TO anon, authenticated, service_role;

-- ---------- storefront badge + price ----------
CREATE OR REPLACE FUNCTION public.get_effective_badges(p_product_ids text[])
 RETURNS TABLE(product_id text, badge_label text, badge_type text, discount_percent integer, base_price numeric, final_price numeric, promotion_id text, promotion_name text)
 LANGUAGE sql
 STABLE
AS $function$
    SELECT e.product_id,
           CASE
               -- A live promotion speaks for the product, label and all.
               WHEN e.promotion_id IS NOT NULL THEN COALESCE(
                   NULLIF(btrim(promo.badge_label), ''),
                   CASE WHEN e.discount_type = 'percentage'
                        THEN ROUND(e.discount_value)::INTEGER || '% OFF'
                        ELSE public.fmt_num(e.discount_value) || ' OFF'
                   END
               )
               -- Otherwise the product's own markdown, which needs no promotion
               -- to be a discount. A value of zero produces no badge rather
               -- than "0% OFF", which says nothing while covering the corner of
               -- the product image.
               WHEN e.discount_value > 0 THEN CASE WHEN e.discount_type = 'percentage'
                        THEN ROUND(e.discount_value)::INTEGER || '% OFF'
                        ELSE public.fmt_num(e.discount_value) || ' OFF'
                   END
               ELSE NULL
           END AS badge_label,
           CASE
               WHEN e.promotion_id IS NOT NULL THEN COALESCE(promo.badge_type, 'discount')
               WHEN e.discount_value > 0 THEN 'discount'
               ELSE NULL
           END::TEXT AS badge_type,
           CASE WHEN e.discount_type = 'percentage'
                THEN ROUND(e.discount_value)::INTEGER
                WHEN e.regular_price > 0 AND e.final_price < e.regular_price
                THEN ROUND((e.regular_price - e.final_price) / e.regular_price * 100)::INTEGER
                ELSE 0
           END AS discount_percent,
           -- With a website discount the saving is counted from the regular price.
           CASE WHEN public.online_discount_percent() > 0 THEN e.regular_price ELSE e.base_price END AS base_price,
           e.final_price,
           e.promotion_id,
           e.promotion_name
    FROM public.get_online_prices(p_product_ids) e
    LEFT JOIN public.promotions promo ON promo.id = e.promotion_id;
$function$;

-- ---------- feeds and "order again" ----------
CREATE OR REPLACE VIEW public.products_with_effective_pricing AS
SELECT pwp.id,
    pwp.slug,
    pwp.title,
    pwp.description,
    pwp.category_id,
    pwp.sub_category_id,
    pwp.category_name,
    pwp.category_slug,
    pwp.sub_category_name,
    pwp.price,
    pwp.original_price,
    pwp.discount_type,
    pwp.discount_value,
    pwp.discount_percent,
    pwp.images,
    pwp.color_ids,
    pwp.size_ids,
    pwp.specs,
    pwp.badge,
    pwp.badge_type,
    pwp.is_featured,
    pwp.is_active,
    pwp.status,
    pwp.stock,
    pwp.rating,
    pwp.reviews_count,
    pwp.legacy_colors,
    pwp.legacy_sizes,
    pwp.created_at,
    pwp.updated_at,
    ep.base_price AS effective_base_price,
    ep.final_price AS effective_price,
    ep.discount_type AS effective_discount_type,
    ep.discount_value AS effective_discount_value,
    ep.promotion_id AS active_promotion_id,
    ep.promotion_name AS active_promotion_name,
    ep.source AS price_source,
    bd.badge_label AS active_badge_label,
    bd.discount_percent AS active_discount_percent
   FROM ((products_with_pricing pwp
     LEFT JOIN get_online_prices(ARRAY( SELECT pr.id
           FROM products pr)) ep(product_id, regular_price, base_price, final_price, discount_type, discount_value, promotion_id, promotion_name, source) ON ((ep.product_id = pwp.id)))
     LEFT JOIN get_effective_badges(ARRAY( SELECT pr.id
           FROM products pr)) bd(product_id, badge_label, badge_type, discount_percent, base_price, final_price, promotion_id, promotion_name) ON ((bd.product_id = pwp.id)));;

-- ---------- coupons: a third argument, false = shop price as before ----------
DROP FUNCTION IF EXISTS public.coupon_quote(text, jsonb);
DROP FUNCTION IF EXISTS public.coupon_allocations(text, jsonb);
DROP FUNCTION IF EXISTS public.validate_coupon(text, jsonb);

CREATE OR REPLACE FUNCTION public.coupon_quote(p_coupon_id text, p_items jsonb, p_online boolean DEFAULT false)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
    v_c         public.coupons%ROWTYPE;
    v_prices    JSONB;
    v_base      NUMERIC := 0;
    v_eligible  INTEGER := 0;
    v_amount    NUMERIC;
BEGIN
    SELECT * INTO v_c FROM public.coupons WHERE id = p_coupon_id;
    IF NOT FOUND THEN
        RETURN jsonb_build_object('valid', FALSE, 'reason', 'coupon_not_found');
    END IF;

    SELECT COALESCE(jsonb_object_agg(e.product_id, to_jsonb(e)), '{}'::JSONB)
    INTO v_prices
    FROM public.get_channel_prices(ARRAY(
        SELECT DISTINCT t.item->>'product_id'
        FROM jsonb_array_elements(COALESCE(p_items, '[]'::JSONB)) AS t(item)
        WHERE NULLIF(t.item->>'product_id', '') IS NOT NULL
    ), p_online) e;

    SELECT COALESCE(SUM(elig.base), 0), count(*)
    INTO v_base, v_eligible
    FROM (
        SELECT (x.pr->>'final_price')::NUMERIC * e.qty AS base
        FROM jsonb_array_elements(COALESCE(p_items, '[]'::JSONB)) AS t(item)
        CROSS JOIN LATERAL (
            SELECT GREATEST(COALESCE((t.item->>'quantity')::INTEGER, 0), 0) AS qty
        ) e
        LEFT JOIN LATERAL (SELECT v_prices -> (t.item->>'product_id') AS pr) x ON TRUE
        WHERE x.pr IS NOT NULL
          AND e.qty > 0
          AND (
              v_c.applies_to = 'order'
              OR EXISTS (
                  SELECT 1 FROM public.coupon_products cp
                  WHERE cp.coupon_id = v_c.id
                    AND cp.product_id = t.item->>'product_id'
              )
          )
    ) elig;

    IF v_eligible = 0 OR v_base <= 0 THEN
        RETURN jsonb_build_object('valid', FALSE, 'reason', 'coupon_no_eligible_products');
    END IF;

    IF v_base < v_c.minimum_order_value THEN
        RETURN jsonb_build_object(
            'valid', FALSE,
            'reason', 'coupon_min_order',
            'minimum_order_value', v_c.minimum_order_value,
            'discount_base', ROUND(v_base, 2)
        );
    END IF;

    -- A flat coupon can never exceed the eligible base, so the stack
    -- cannot drive a line negative. LEAST() here is the equivalent of
    -- the ceiling admin_save_promotion() enforces, applied at read
    -- time because the cart size is only known now.
    v_amount := CASE
        WHEN v_c.discount_type = 'percentage'
            THEN ROUND(v_base * v_c.discount_value / 100.0, 2)
        ELSE LEAST(ROUND(v_c.discount_value, 2), v_base)
    END;
    v_amount := LEAST(GREATEST(COALESCE(v_amount, 0), 0), v_base);

    RETURN jsonb_build_object(
        'valid', TRUE,
        'coupon_id', v_c.id,
        'code', v_c.code,
        'description', v_c.description,
        'discount_type', v_c.discount_type,
        'discount_value', v_c.discount_value,
        'discount_base', ROUND(v_base, 2),
        'discount_amount', v_amount,
        'applies_to', v_c.applies_to
    );
END;
$function$;

CREATE OR REPLACE FUNCTION public.coupon_allocations(p_coupon_id text, p_items jsonb, p_online boolean DEFAULT false)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
    v_c      public.coupons%ROWTYPE;
    v_prices JSONB;
    v_quote  JSONB;
    v_amount NUMERIC;
    v_base   NUMERIC;
    v_alloc  JSONB;
    v_total  NUMERIC;
    v_resid  NUMERIC;
    v_anchor INTEGER;
    v_anchor_base NUMERIC;
BEGIN
    SELECT * INTO v_c FROM public.coupons WHERE id = p_coupon_id;
    IF NOT FOUND THEN
        RETURN jsonb_build_object('discount_amount', 0, 'allocations',
            COALESCE((SELECT jsonb_agg(0::NUMERIC ORDER BY t.ord)
                      FROM jsonb_array_elements(COALESCE(p_items,'[]'::JSONB))
                           WITH ORDINALITY AS t(item, ord)), '[]'::JSONB));
    END IF;

    SELECT COALESCE(jsonb_object_agg(e.product_id, to_jsonb(e)), '{}'::JSONB)
    INTO v_prices
    FROM public.get_channel_prices(ARRAY(
        SELECT DISTINCT t.item->>'product_id'
        FROM jsonb_array_elements(COALESCE(p_items, '[]'::JSONB)) AS t(item)
        WHERE NULLIF(t.item->>'product_id', '') IS NOT NULL
    ), p_online) e;

    v_quote := public.coupon_quote(p_coupon_id, p_items, p_online);
    IF NOT COALESCE((v_quote->>'valid')::BOOLEAN, FALSE) THEN
        RETURN jsonb_build_object('discount_amount', 0, 'allocations',
            COALESCE((SELECT jsonb_agg(0::NUMERIC ORDER BY t.ord)
                      FROM jsonb_array_elements(COALESCE(p_items,'[]'::JSONB))
                           WITH ORDINALITY AS t(item, ord)), '[]'::JSONB));
    END IF;

    v_amount := (v_quote->>'discount_amount')::NUMERIC;
    v_base   := (v_quote->>'discount_base')::NUMERIC;

    IF v_amount <= 0 OR v_base <= 0 THEN
        RETURN jsonb_build_object('discount_amount', 0, 'allocations',
            COALESCE((SELECT jsonb_agg(0::NUMERIC ORDER BY t.ord)
                      FROM jsonb_array_elements(COALESCE(p_items,'[]'::JSONB))
                           WITH ORDINALITY AS t(item, ord)), '[]'::JSONB));
    END IF;

    -- Positional array. Every item produces one element, so indexes
    -- always line up with p_items even when a line is ineligible.
    SELECT COALESCE(jsonb_agg(
               ROUND(
                   CASE WHEN ln.eligible AND ln.base > 0
                        THEN LEAST(v_amount * ln.base / v_base, ln.base)
                        ELSE 0
                   END, 2
               ) ORDER BY ln.idx), '[]'::JSONB)
    INTO v_alloc
    FROM (
        SELECT (t.ord - 1)                                        AS idx,
               (x.pr->>'final_price')::NUMERIC
                   * GREATEST(COALESCE((t.item->>'quantity')::INTEGER, 0), 0) AS base,
               (v_c.applies_to = 'order' OR EXISTS (
                    SELECT 1 FROM public.coupon_products cp
                    WHERE cp.coupon_id = v_c.id
                      AND cp.product_id = t.item->>'product_id'
               ))                                                AS eligible
        FROM jsonb_array_elements(COALESCE(p_items, '[]'::JSONB))
             WITH ORDINALITY AS t(item, ord)
        LEFT JOIN LATERAL (SELECT v_prices -> (t.item->>'product_id') AS pr) x ON TRUE
        WHERE x.pr IS NOT NULL
          AND GREATEST(COALESCE((t.item->>'quantity')::INTEGER, 0), 0) > 0
    ) ln;

    -- Anchor = the eligible line with the most value, so the residue
    -- lands where it is least visible and least likely to clamp.
    SELECT ln.idx, ln.base INTO v_anchor, v_anchor_base
    FROM jsonb_array_elements(COALESCE(p_items, '[]'::JSONB))
         WITH ORDINALITY AS t(item, ord)
    LEFT JOIN LATERAL (SELECT v_prices -> (t.item->>'product_id') AS pr) x ON TRUE
    CROSS JOIN LATERAL (
        SELECT (t.ord - 1) AS idx,
               (x.pr->>'final_price')::NUMERIC
                   * GREATEST(COALESCE((t.item->>'quantity')::INTEGER, 0), 0) AS base
    ) ln
    WHERE x.pr IS NOT NULL
      AND ln.base > 0
      AND (v_c.applies_to = 'order' OR EXISTS (
            SELECT 1 FROM public.coupon_products cp
            WHERE cp.coupon_id = v_c.id AND cp.product_id = t.item->>'product_id'))
    ORDER BY ln.base DESC, ln.idx ASC
    LIMIT 1;

    IF v_anchor IS NOT NULL THEN
        SELECT COALESCE(SUM(COALESCE((e.val)::NUMERIC, 0)), 0) INTO v_total
        FROM jsonb_array_elements(v_alloc) AS e(val);

        v_resid := ROUND(v_amount - v_total, 2);
        IF v_resid <> 0 THEN
            v_alloc := jsonb_set(
                v_alloc,
                ARRAY[v_anchor::TEXT],
                to_jsonb(LEAST(GREATEST(
                    COALESCE((v_alloc -> v_anchor)::NUMERIC, 0) + v_resid, 0),
                    v_anchor_base)),
                FALSE
            );
        END IF;
    END IF;

    RETURN jsonb_build_object('discount_amount', v_amount, 'allocations', v_alloc);
END;
$function$;

CREATE OR REPLACE FUNCTION public.validate_coupon(p_code text, p_items jsonb DEFAULT '[]'::jsonb, p_online boolean DEFAULT false)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
    v_code   TEXT := upper(btrim(COALESCE(p_code, '')));
    v_id     TEXT;
    v_reason TEXT;
BEGIN
    IF v_code = '' THEN
        RETURN jsonb_build_object('valid', FALSE, 'reason', 'coupon_empty');
    END IF;

    SELECT c.id INTO v_id
    FROM public.coupons c
    WHERE upper(c.code) = v_code;

    IF v_id IS NULL THEN
        RETURN jsonb_build_object('valid', FALSE, 'reason', 'coupon_not_found');
    END IF;

    v_reason := public.coupon_ineligibility_reason(v_id);
    IF v_reason IS NOT NULL THEN
        RETURN jsonb_build_object('valid', FALSE, 'reason', v_reason);
    END IF;

    RETURN public.coupon_quote(v_id, p_items, p_online);
END;
$function$;

GRANT EXECUTE ON FUNCTION public.coupon_quote(text, jsonb, boolean), public.coupon_allocations(text, jsonb, boolean),
    public.validate_coupon(text, jsonb, boolean) TO anon, authenticated, service_role;

-- ---------- website checkout (only the three price calls changed) ----------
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

        v_coupon_result := public.coupon_allocations(v_coupon_id, v_items, TRUE);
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
    FROM public.get_online_prices(ARRAY(
        SELECT DISTINCT t.item->>'product_id'
        FROM jsonb_array_elements(v_items) AS t(item)
        WHERE NULLIF(t.item->>'product_id', '') IS NOT NULL
    )) e;

    -- Variations with their own price, keyed by variant id. Only a variant
    -- of the line's own product counts (checked again in the loop).
    SELECT COALESCE(jsonb_object_agg(ve.variant_id, to_jsonb(ve)), '{}'::JSONB)
    INTO v_vprices
    FROM public.get_online_variant_prices(ARRAY(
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

-- ---------- products.price = the website price ----------
CREATE OR REPLACE FUNCTION public.products_online_price()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $$
BEGIN
    IF NEW.regular_price IS NULL THEN
        RETURN NEW;
    END IF;
    NEW.price := public.online_price(
        public.calculate_sale_price(NEW.regular_price, NEW.discount_type, NEW.discount_value),
        public.online_discount_percent());
    NEW.discount_percent := CASE WHEN NEW.regular_price > 0 AND NEW.price < NEW.regular_price
        THEN ROUND((NEW.regular_price - NEW.price) / NEW.regular_price * 100)::INTEGER ELSE 0 END;
    RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS products_online_price ON public.products;
CREATE TRIGGER products_online_price
    BEFORE INSERT OR UPDATE OF regular_price, price, discount_type, discount_value, discount_percent ON public.products
    FOR EACH ROW EXECUTE FUNCTION public.products_online_price();

CREATE OR REPLACE FUNCTION public.online_discount_changed()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $$
BEGIN
    UPDATE public.products p
    SET price = p.price                       -- the trigger above works it out
    WHERE p.regular_price IS NOT NULL
      AND p.price IS DISTINCT FROM public.online_price(
          public.calculate_sale_price(p.regular_price, p.discount_type, p.discount_value),
          public.online_discount_percent());
    RETURN NULL;
END;
$$;
DROP TRIGGER IF EXISTS online_discount_changed ON public.app_settings;
CREATE TRIGGER online_discount_changed
    AFTER INSERT OR UPDATE OF value ON public.app_settings
    FOR EACH ROW WHEN (NEW.key = 'online_discount_percent')
    EXECUTE FUNCTION public.online_discount_changed();

NOTIFY pgrst, 'reload schema';
