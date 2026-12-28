-- Owner, 2026-12-28: customers know this fabric as "PP" / "China PP", nobody knows "Interlock".
-- Only the shown name changes. The slug stays 'interlock': orders, stock and the picture file use it.
-- Orders already placed keep the name they were saved with.
-- Re-runnable: does nothing once the name is changed.
UPDATE public.custom_fabrics
SET name_en = 'PP', name_bn = 'পিপি', updated_at = now()
WHERE slug = 'interlock'
  AND (name_en ILIKE '%interlock%' OR name_bn LIKE '%ইন্টারলক%');
