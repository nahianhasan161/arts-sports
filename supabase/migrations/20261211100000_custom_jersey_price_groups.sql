-- Custom jersey prices the way the owner's price poster shows them (owner, 2026-12-11).
--
--   custom_fabrics.category   price group: basic / premium / exclusive (NULL = none)
--   price_per_piece           one jersey ordered alone (T-shirt, half sleeve)
--   price_tiers               a little less for every piece more, down to the poster price at 10 pieces
--
--                 1 piece   10+ pieces
--   basic           550        320       PP, Chiniguda, Mesh, Honeycomb
--   premium         600        370       Thai mesh, Lorex
--   exclusive       700        450       Leaf, Tiger, Brush, Adidas, Nike (Honeycomb jacquard 400)
--
--   Full sleeve +50. Collar +20 from 5 pieces, free below. Printed and DTF logos free.
--   "Polo pique" and "Jacquard / premium" are not on the poster: switched off, not deleted.
--
-- The steps are the same ones slideTiers() in src/lib/custom-jersey/pricing.ts makes.
-- Safe to re-run: the prices are written only while no fabric has a group, so a
-- second run never overwrites what staff changed afterwards.

ALTER TABLE public.custom_fabrics ADD COLUMN IF NOT EXISTS category TEXT;
ALTER TABLE public.custom_fabrics DROP CONSTRAINT IF EXISTS custom_fabrics_category_check;
ALTER TABLE public.custom_fabrics ADD CONSTRAINT custom_fabrics_category_check
    CHECK (category IS NULL OR category IN ('basic', 'premium', 'exclusive'));

DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM public.custom_fabrics WHERE category IS NOT NULL) THEN
        RETURN;
    END IF;

    CREATE TEMP TABLE new_fabrics ON COMMIT DROP AS
    SELECT v.*,
           (SELECT jsonb_agg(jsonb_build_object('min', q, 'price',
                       CASE WHEN q = 10 THEN v.low
                            ELSE GREATEST(v.low, (round((v.one - (v.one - v.low) * (q - 1) / 9.0) / 5) * 5)::int) END)
                   ORDER BY q)
            FROM generate_series(2, 10) AS q) AS tiers
    FROM (VALUES
        ('interlock',          'Interlock / PP',     'ইন্টারলক / পিপি',       'basic',     550, 320, 10),
        ('chiniguda',          'Chiniguda',          'চিনিগুঁড়া',             'basic',     550, 320, 20),
        ('mesh',               'Mesh',               'মেশ',                  'basic',     550, 320, 30),
        ('honey-comb',         'Honey Comb',         'হানিকম',               'basic',     550, 320, 40),
        ('thai-mesh',          'Thai Mesh',          'থাই মেশ',              'premium',   600, 370, 110),
        ('lorex',              'Lorex',              'লোরেক্স',              'premium',   600, 370, 120),
        ('leaf-jacquard',      'Leaf Jacquard',      'লিফ জ্যাকোয়ার্ড',       'exclusive', 700, 450, 210),
        ('tiger-jacquard',     'Tiger Jacquard',     'টাইগার জ্যাকোয়ার্ড',     'exclusive', 700, 450, 220),
        ('brush-jacquard',     'Brush Jacquard',     'ব্রাশ জ্যাকোয়ার্ড',       'exclusive', 700, 450, 230),
        ('adidas',             'Adidas Fabrics',     'এডিডাস',               'exclusive', 700, 450, 240),
        ('nike',               'Nike Fabrics',       'নাইকি',                'exclusive', 700, 450, 250),
        ('honeycomb-jacquard', 'Honeycomb Jacquard', 'হানিকম জ্যাকোয়ার্ড',     'exclusive', 700, 400, 260)
    ) AS v(slug, name_en, name_bn, category, one, low, display_order);

    -- Fabrics the shop already has keep their names, pictures and stock
    -- (ones added by staff have a short ending on the slug: nike-fabrics-beb7).
    UPDATE public.custom_fabrics f
    SET category = n.category, price_per_piece = n.one, price_tiers = n.tiers,
        display_order = n.display_order, is_active = true, updated_at = now()
    FROM new_fabrics n
    WHERE f.slug ~ ('^' || n.slug || '(-fabrics)?(-[0-9a-f]{4})?$');

    INSERT INTO public.custom_fabrics (slug, name_en, name_bn, category, price_per_piece, price_tiers, display_order, is_active)
    SELECT n.slug, n.name_en, n.name_bn, n.category, n.one, n.tiers, n.display_order, true
    FROM new_fabrics n
    WHERE NOT EXISTS (SELECT 1 FROM public.custom_fabrics f WHERE f.slug ~ ('^' || n.slug || '(-fabrics)?(-[0-9a-f]{4})?$'));

    UPDATE public.custom_fabrics
    SET is_active = false, display_order = display_order + 900, updated_at = now()
    WHERE slug IN ('polo-pique', 'jacquard') AND category IS NULL;

    -- The website prices from `extras`, the POS panel from the `options` lists.
    UPDATE public.app_settings s
    SET value = (
            (s.value::jsonb
             || '{"collar_from": 5}'::jsonb
             || jsonb_build_object('extras', COALESCE(s.value::jsonb -> 'extras', '{}'::jsonb)
                                             || '{"full_sleeve": 50, "polo_collar": 20, "logo_print": 0, "logo_dtf": 0}'::jsonb))
            || CASE WHEN jsonb_typeof(s.value::jsonb -> 'options') = 'object' THEN
                   jsonb_build_object('options', (s.value::jsonb -> 'options') || jsonb_strip_nulls(jsonb_build_object(
                       'sleeves', (SELECT jsonb_agg(CASE WHEN o ->> 'id' = 'full' THEN o || '{"price": 50}'::jsonb ELSE o END ORDER BY n)
                                   FROM jsonb_array_elements(s.value::jsonb #> '{options,sleeves}') WITH ORDINALITY AS x(o, n)),
                       'collars', (SELECT jsonb_agg(CASE WHEN o ->> 'id' = 'polo' THEN o || '{"price": 20}'::jsonb ELSE o END ORDER BY n)
                                   FROM jsonb_array_elements(s.value::jsonb #> '{options,collars}') WITH ORDINALITY AS x(o, n)),
                       'logos',   (SELECT jsonb_agg(CASE WHEN o ->> 'id' IN ('print', 'dtf') THEN o || '{"price": 0}'::jsonb ELSE o END ORDER BY n)
                                   FROM jsonb_array_elements(s.value::jsonb #> '{options,logos}') WITH ORDINALITY AS x(o, n)))))
               ELSE '{}'::jsonb END
        )::text,
        updated_at = now()
    WHERE s.key = 'custom_jersey_pricing';
END $$;
