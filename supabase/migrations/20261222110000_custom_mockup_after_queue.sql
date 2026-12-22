-- Custom jersey: the price and the advance come first, the mockup after the queue
-- (owner, 2026-12-22).
--
--   submitted -> in_review -> price_sent -> approved -> queued
--     -> mockup_sent <-> revision_requested -> printing -> cutting -> sewing -> qc -> ready
--
-- custom_orders.status      New value 'price_sent': staff sent the final price and
--                           the customer has not confirmed it yet.
-- custom_order_take_payment An order at the mockup stage has confirmed its price
--                           (approved_at is set), so the rest can be paid there too.
--                           Orders from before this change that got their mockup first
--                           have no approved_at and still cannot be paid.
--
-- Safe to run again, and safe with the site version from before it.

ALTER TABLE public.custom_orders DROP CONSTRAINT IF EXISTS custom_orders_status_check;
ALTER TABLE public.custom_orders ADD CONSTRAINT custom_orders_status_check CHECK (status IN (
    'submitted', 'in_review', 'changes_needed', 'price_sent', 'approved', 'queued',
    'mockup_sent', 'revision_requested', 'printing', 'cutting', 'sewing', 'qc', 'ready', 'delivered',
    'rejected', 'cancelled'
));

-- From 20261129120000; only the "not payable yet" test is different.
CREATE OR REPLACE FUNCTION public.custom_order_take_payment(p JSONB)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_actor UUID := NULLIF(p->>'actor', '')::UUID;
    v_amount NUMERIC := COALESCE(NULLIF(p->>'amount', '')::NUMERIC, 0);
    v_method TEXT := NULLIF(p->>'method', '');
    v_kind TEXT := COALESCE(NULLIF(p->>'kind', ''), 'balance');
    v_counter BOOLEAN := COALESCE((p->>'at_counter')::BOOLEAN, false);
    v_order public.custom_orders%ROWTYPE;
    v_left NUMERIC;
    v_session TEXT;
    v_id TEXT;
BEGIN
    PERFORM set_config('app.actor_id', COALESCE(v_actor::TEXT, ''), true);
    SELECT * INTO v_order FROM public.custom_orders WHERE id = NULLIF(p->>'order_id', '') FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'order_not_found' USING ERRCODE = '22023'; END IF;
    IF v_order.final_price IS NULL
       OR v_order.status IN ('submitted', 'in_review', 'changes_needed', 'price_sent', 'rejected', 'cancelled')
       OR (v_order.status IN ('mockup_sent', 'revision_requested') AND v_order.approved_at IS NULL) THEN
        RAISE EXCEPTION 'not_payable' USING ERRCODE = '22023';
    END IF;
    IF v_amount <= 0 THEN RAISE EXCEPTION 'invalid_amount' USING ERRCODE = '22023'; END IF;
    IF v_method IS NULL OR v_method NOT IN ('cash', 'card', 'bkash', 'nagad', 'bank', 'cod') THEN
        RAISE EXCEPTION 'invalid_payment_method' USING ERRCODE = '22023';
    END IF;
    IF v_kind NOT IN ('advance', 'balance', 'other') THEN v_kind := 'balance'; END IF;

    v_left := v_order.final_price + v_order.delivery_charge - v_order.points_discount - public.custom_order_paid(v_order.id);
    IF v_amount > v_left + 0.001 THEN
        RAISE EXCEPTION 'more_than_due:%', GREATEST(v_left, 0) USING ERRCODE = '22023';
    END IF;

    IF v_counter AND v_actor IS NOT NULL THEN
        SELECT id INTO v_session FROM public.pos_sessions
        WHERE opened_by = v_actor AND status = 'open' ORDER BY opened_at DESC LIMIT 1;
    END IF;
    IF v_counter AND v_method = 'cash' AND v_session IS NULL THEN
        RAISE EXCEPTION 'session_not_open' USING ERRCODE = '22023';
    END IF;

    INSERT INTO public.custom_order_payments
        (custom_order_id, kind, method, amount, status, trx_id, note, recorded_by, session_id)
    VALUES (v_order.id, v_kind, v_method, v_amount, 'initiated',
            NULLIF(btrim(COALESCE(p->>'trx_id', '')), ''), NULLIF(btrim(COALESCE(p->>'note', '')), ''),
            v_actor, v_session)
    RETURNING id INTO v_id;

    RETURN public.custom_order_settle_payment(v_id, 'successful', NULL, NULLIF(btrim(COALESCE(p->>'trx_id', '')), ''));
END;
$$;
REVOKE ALL ON FUNCTION public.custom_order_take_payment(JSONB) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.custom_order_take_payment(JSONB) TO service_role;
