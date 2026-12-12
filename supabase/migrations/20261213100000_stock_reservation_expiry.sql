-- Held stock that nobody will ever buy goes back on sale, and only that.
--
-- 1. Lock-down. confirm_stock(), release_stock(), expire_stock_reservations()
--    and refresh_refund_totals() were callable by anyone with the public key
--    (anon) or any signed-in shopper: one request could free every held piece
--    (overselling) or move a refund's totals. No app code calls them; only
--    other SQL functions do, and those run as the owner, so they keep working.
--    From now on: service role only.
--
-- 2. expire_stock_reservations() is rewritten. The old one freed every
--    reservation past its expires_at, which every order gets as "30 minutes
--    after checkout", so run once it would have put the stock of every
--    confirmed cash-on-delivery order back on sale. It was never called.
--    The new one frees stock only for orders that can no longer go ahead:
--
--    a. Unpaid "pay online first" orders: status 'pending' +
--       confirmation_status 'awaiting_payment', older than p_grace (24 h),
--       with no settled online payment and no online payment link started
--       within p_grace. They are cancelled (confirmation_status 'rejected',
--       as apply_gateway_payment_update() does when the gateway says the
--       payment expired), the rider-collects balance row is cancelled, and
--       their reservations are released.
--       Online payment rows still 'initiated' are left as they are: if the
--       customer pays very late, the gateway webhook still records the money
--       (a 'cancelled' row would ignore it), and staff refund or revive the
--       order. The shop API Worker asks the gateway about those payments just
--       before calling this (workers/shop-api/index.ts, hourly cron), so a
--       payment that expired or completed at the gateway is settled first.
--
--    b. Reservations still 'reserved' on an order that is already cancelled
--       (left over from older cancel paths). Released.
--
--    Nothing else is touched: confirmed, processing, shipped... orders keep
--    their stock whatever expires_at says.
--
-- Returns { orders_cancelled, released, order_ids }. Re-runnable.
-- Needs: 20261109100000 (unpaid online orders), 20261117130000 (audit reason).

-- 1. Lock-down -----------------------------------------------------------

DO $$
DECLARE
    f TEXT;
BEGIN
    FOREACH f IN ARRAY ARRAY[
        'public.confirm_stock(text)',
        'public.release_stock(text)',
        'public.refresh_refund_totals(text)'
    ] LOOP
        IF to_regprocedure(f) IS NOT NULL THEN
            EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon, authenticated', f);
            EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO service_role', f);
        END IF;
    END LOOP;
END;
$$;

-- 2. expire_stock_reservations ------------------------------------------

DROP FUNCTION IF EXISTS public.expire_stock_reservations();
DROP FUNCTION IF EXISTS public.expire_stock_reservations(INTERVAL);

CREATE OR REPLACE FUNCTION public.expire_stock_reservations(p_grace INTERVAL DEFAULT interval '24 hours')
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_grace INTERVAL := GREATEST(COALESCE(p_grace, interval '24 hours'), interval '2 hours');
    v_order RECORD;
    v_res RECORD;
    v_cancelled INTEGER := 0;
    v_released INTEGER := 0;
    v_ids TEXT[] := ARRAY[]::TEXT[];
BEGIN
    PERFORM set_config('app.audit_reason', 'Online payment never arrived: order closed, held stock back on sale', true);

    -- a. Unpaid "pay online first" orders.
    FOR v_order IN
        SELECT o.id
        FROM public.orders o
        WHERE o.status = 'pending'
          AND o.confirmation_status = 'awaiting_payment'
          AND o.created_at < now() - v_grace
          AND NOT EXISTS (
              SELECT 1 FROM public.payments p
              WHERE p.order_id = o.id
                AND p.type = 'charge'
                AND p.gateway IS NOT NULL
                AND (p.status IN ('successful', 'partially_refunded')
                     OR (p.status = 'initiated' AND p.created_at >= now() - v_grace))
          )
        ORDER BY o.created_at
        FOR UPDATE OF o SKIP LOCKED
    LOOP
        UPDATE public.orders
        SET status = 'cancelled', confirmation_status = 'rejected'
        WHERE id = v_order.id;

        -- The rider-collects balance row of a "pay delivery charge first" order.
        UPDATE public.payments
        SET status = 'cancelled'
        WHERE order_id = v_order.id AND type = 'charge' AND gateway IS NULL AND status = 'initiated';

        FOR v_res IN
            SELECT r.id FROM public.stock_reservations r
            JOIN public.order_items oi ON oi.id = r.order_item_id
            WHERE oi.order_id = v_order.id AND r.status = 'reserved'
        LOOP
            PERFORM public.release_stock(v_res.id);
            v_released := v_released + 1;
        END LOOP;

        v_cancelled := v_cancelled + 1;
        v_ids := v_ids || v_order.id;
    END LOOP;

    -- b. Still held on an order that is already cancelled.
    FOR v_res IN
        SELECT r.id
        FROM public.stock_reservations r
        JOIN public.order_items oi ON oi.id = r.order_item_id
        JOIN public.orders o ON o.id = oi.order_id
        WHERE r.status = 'reserved' AND o.status = 'cancelled'
        FOR UPDATE OF r SKIP LOCKED
    LOOP
        PERFORM public.release_stock(v_res.id);
        v_released := v_released + 1;
    END LOOP;

    RETURN jsonb_build_object('orders_cancelled', v_cancelled, 'released', v_released, 'order_ids', to_jsonb(v_ids));
END;
$$;

COMMENT ON FUNCTION public.expire_stock_reservations(INTERVAL) IS
    'Frees held stock only for orders that cannot go ahead: unpaid pay-online-first orders older than p_grace (cancelled) and already-cancelled orders. Service role only; called hourly by the shop API Worker.';

REVOKE ALL ON FUNCTION public.expire_stock_reservations(INTERVAL) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.expire_stock_reservations(INTERVAL) TO service_role;
