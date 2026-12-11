-- Ad-platform ids per custom jersey order, as orders.tracking has (20261126110000).
--
-- custom_orders.tracking  Browser ids the ad platforms match an order with
--                         (_fbp, _fbc, _ttp, ttclid, GA client id, IP, user
--                         agent), kept when the request is sent so the Purchase
--                         event of a later online payment can carry them.
--                         Never sent to the customer's order page.
--
-- Safe to run again. Until it is applied the event goes out without these ids.

ALTER TABLE public.custom_orders ADD COLUMN IF NOT EXISTS tracking JSONB NOT NULL DEFAULT '{}'::JSONB;
COMMENT ON COLUMN public.custom_orders.tracking IS
  'Ad-platform ids from the order form (fbp, fbc, ttp, ttclid, ga_client_id, ip, user_agent, device_id) for server-side conversion events.';
