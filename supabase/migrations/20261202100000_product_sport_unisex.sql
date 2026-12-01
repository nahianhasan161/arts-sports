-- Product details: which sport a product is for, and "for everyone" (unisex).
--
--   sports              a list staff can add to from the product form (like categories)
--   products.sport_id   the product's sport (optional)
--   products.gender     may now also be 'unisex' (all genders can use it)
--
-- admin_save_product still accepts only men/women/kids: the products API sends
-- NULL there for unisex and writes gender + sport_id right after the save
-- (src/app/api/admin/products/route.ts). Safe to re-run.

CREATE TABLE IF NOT EXISTS public.sports (
    id TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
    slug TEXT NOT NULL UNIQUE CHECK (slug ~ '^[a-z0-9][a-z0-9-]{0,80}$'),
    name_en TEXT NOT NULL,
    name_bn TEXT,
    display_order INTEGER NOT NULL DEFAULT 0,
    is_active BOOLEAN NOT NULL DEFAULT true,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE public.sports ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Public read sports" ON public.sports;
CREATE POLICY "Public read sports" ON public.sports FOR SELECT
    USING (is_active OR public.has_permission('products.manage'));
DROP POLICY IF EXISTS "Staff write sports" ON public.sports;
CREATE POLICY "Staff write sports" ON public.sports FOR ALL TO authenticated
    USING (public.has_permission('products.manage')) WITH CHECK (public.has_permission('products.manage'));

ALTER TABLE public.products
    ADD COLUMN IF NOT EXISTS sport_id TEXT REFERENCES public.sports(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS products_sport_idx ON public.products (sport_id) WHERE sport_id IS NOT NULL;

ALTER TABLE public.products DROP CONSTRAINT IF EXISTS products_gender_check;
ALTER TABLE public.products ADD CONSTRAINT products_gender_check
    CHECK (gender IS NULL OR gender IN ('men', 'women', 'kids', 'unisex'));
COMMENT ON COLUMN public.products.gender IS
    'Who the product is for: men, women, kids, unisex (everyone), or NULL (not set).';

INSERT INTO public.sports (slug, name_en, name_bn, display_order) VALUES
    ('football', 'Football', 'ফুটবল', 10),
    ('cricket', 'Cricket', 'ক্রিকেট', 20),
    ('badminton', 'Badminton', 'ব্যাডমিন্টন', 30),
    ('basketball', 'Basketball', 'বাস্কেটবল', 40),
    ('volleyball', 'Volleyball', 'ভলিবল', 50),
    ('table-tennis', 'Table Tennis', 'টেবিল টেনিস', 60),
    ('tennis', 'Tennis', 'টেনিস', 70),
    ('running', 'Running', 'রানিং', 80),
    ('gym-fitness', 'Gym & Fitness', 'জিম ও ফিটনেস', 90),
    ('swimming', 'Swimming', 'সাঁতার', 100)
ON CONFLICT (slug) DO NOTHING;
