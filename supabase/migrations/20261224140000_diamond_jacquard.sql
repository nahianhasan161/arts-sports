-- New fabric (owner, 2026-12-24): Diamond Jacquard, priced like the Nike fabric.
-- Copies Nike's price, quantity prices and group as they are when this runs.
-- Re-runnable: does nothing when the fabric is already there.
INSERT INTO public.custom_fabrics (slug, name_en, name_bn, category, price_per_piece, price_tiers, display_order, is_active)
SELECT 'diamond-jacquard', 'Diamond Jacquard', 'ডায়মন্ড জ্যাকোয়ার্ড', n.category, n.price_per_piece, n.price_tiers, 270, true
FROM public.custom_fabrics n
WHERE n.slug ~ '^nike' AND n.is_active
  AND NOT EXISTS (SELECT 1 FROM public.custom_fabrics f WHERE f.slug ~ '^diamond')
LIMIT 1;
