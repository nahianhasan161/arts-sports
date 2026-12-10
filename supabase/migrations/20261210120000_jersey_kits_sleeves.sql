-- Club jerseys: Home / Away / 3rd Kit as sub-categories of Jersey, and a
-- sleeve filter (half / full) as a new kind of catalogue term.
--
-- Also files the jerseys already in the shop: the kit from the title, the
-- sleeve from the title ("Full Sleeve") or from the supplier's sheet row.
-- A sub-category or sleeve that staff already picked is left alone.
--
-- Safe to run again.

ALTER TABLE public.catalog_terms DROP CONSTRAINT IF EXISTS catalog_terms_type_check;
ALTER TABLE public.catalog_terms ADD CONSTRAINT catalog_terms_type_check
    CHECK (type IN ('team', 'league', 'player', 'season', 'brand', 'edition', 'sleeve'));

INSERT INTO public.catalog_terms (type, slug, name_en, name_bn, display_order) VALUES
    ('sleeve', 'half', 'Half Sleeve', 'হাফ হাতা', 10),
    ('sleeve', 'full', 'Full Sleeve', 'ফুল হাতা', 20)
ON CONFLICT (type, slug) DO NOTHING;

INSERT INTO public.categories (id, name, name_bn, slug, parent_id, display_order)
SELECT gen_random_uuid()::text, v.name, v.name_bn, v.slug, j.id, v.n
FROM (VALUES ('Home', 'হোম কিট', 'home', 10), ('Away', 'অ্যাওয়ে কিট', 'away', 20), ('3rd Kit', 'থার্ড কিট', '3rd-kit', 30)) AS v(name, name_bn, slug, n)
JOIN public.categories j ON j.slug = 'jersey' AND j.parent_id IS NULL
ON CONFLICT (slug) DO NOTHING;

-- "Home" may have been made by hand without a Bangla name or an order.
UPDATE public.categories c
SET name_bn = COALESCE(NULLIF(c.name_bn, ''), v.name_bn),
    display_order = CASE WHEN COALESCE(c.display_order, 0) = 0 THEN v.n ELSE c.display_order END
FROM (VALUES ('home', 'হোম কিট', 10), ('away', 'অ্যাওয়ে কিট', 20), ('3rd-kit', 'থার্ড কিট', 30)) AS v(slug, name_bn, n), public.categories j
WHERE c.slug = v.slug AND j.slug = 'jersey' AND c.parent_id = j.id;

UPDATE public.products p
SET sub_category_id = c.id
FROM public.categories j
JOIN public.categories c ON c.parent_id = j.id
JOIN (VALUES ('home', '\mhome jersey\M'), ('away', '\maway jersey\M'), ('3rd-kit', '\m(third|3rd)( kit)? jersey\M')) AS v(slug, words) ON v.slug = c.slug
WHERE j.slug = 'jersey' AND p.category_id = j.id AND p.sub_category_id IS NULL
  AND p.deleted_at IS NULL AND p.title ~* v.words;

WITH sheet AS (
    SELECT l.value ->> 'product_id' AS product_id, split_part(l.key, '|', 5) AS sleeve
    FROM public.suppliers s, jsonb_each(COALESCE(s.stock_sheet -> 'links', '{}'::jsonb)) l
), picked AS (
    SELECT p.id, CASE WHEN p.title ~* '\mfull sleeve\M' THEN 'full' ELSE max(sheet.sleeve) END AS sleeve
    FROM public.products p LEFT JOIN sheet ON sheet.product_id = p.id
    WHERE p.deleted_at IS NULL
    GROUP BY p.id, p.title
)
INSERT INTO public.product_terms (product_id, term_id)
SELECT picked.id, t.id
FROM picked JOIN public.catalog_terms t ON t.type = 'sleeve' AND t.slug = picked.sleeve
WHERE NOT EXISTS (
    SELECT 1 FROM public.product_terms x JOIN public.catalog_terms xt ON xt.id = x.term_id AND xt.type = 'sleeve'
    WHERE x.product_id = picked.id)
ON CONFLICT DO NOTHING;
