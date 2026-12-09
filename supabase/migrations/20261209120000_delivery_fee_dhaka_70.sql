-- Inside-Dhaka delivery charge = ৳70 (owner, 2026-12-09). The first seed
-- (20261108200000_social_selling.sql) wrote 60; the code defaults, the
-- shipping policy page and the docs already say 70. Every reader (checkout,
-- cart, create_order RPCs, custom jersey, policy/SEO text) uses this one
-- setting, so only the row changes. Staff can still change it later on
-- Admin → Settings. Safe to run again.
INSERT INTO public.app_settings (key, value, updated_at)
VALUES ('delivery_fee_dhaka', '70', now())
ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now();
