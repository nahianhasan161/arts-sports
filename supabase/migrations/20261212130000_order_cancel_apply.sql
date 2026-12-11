-- Cancelling a website order from Admin → Cancellations (or the order page)
-- now does what a reject does to the goods: the held stock goes back on sale.
--
-- Before this, executing an 'order' cancellation only set orders.status =
-- 'cancelled' from the route handler: the stock reservations stayed
-- 'reserved', so the pieces were never sold again.
--
-- order_cancel_apply(order, cancellation, reason, actor):
--   * refuses an order that is already sent (shipped / delivered / returned):
--     that is a return, not a cancellation;
--   * sets the order cancelled (confirmation_status is left as it is, so a
--     cancelled order is not counted as "rejected" / fake);
--   * cancels payment links that were never paid (settled money is refunded by
--     the route through execute_refund(), not here);
--   * releases every reservation still held (release_stock), and the
--     order_supply trigger stops lines waiting for a supplier.
-- A parcel already booked with the courier is NOT refused (staff cancel it with
-- the courier); the screen warns about it.
--
-- Called by the service role only (api/admin/cancellations). Re-runnable.
-- Needs: 20261009100000 (cancellations), 20261109100000 (release_stock use),
-- 20261117130000 (audit reason).

DROP FUNCTION IF EXISTS public.order_cancel_apply(TEXT, TEXT, TEXT, UUID);

CREATE OR REPLACE FUNCTION public.order_cancel_apply(p_order_id TEXT, p_cancellation_id TEXT, p_reason TEXT, p_actor UUID)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_order public.orders%ROWTYPE;
    v_res RECORD;
BEGIN
    SELECT * INTO v_order FROM public.orders WHERE id = p_order_id FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'order_not_found'; END IF;
    IF v_order.status IN ('shipped', 'delivered', 'returned') THEN RAISE EXCEPTION 'order_sent'; END IF;

    IF NULLIF(btrim(COALESCE(p_reason, '')), '') IS NOT NULL THEN
        PERFORM set_config('app.audit_reason', left(btrim(p_reason), 300), true);
    END IF;

    IF v_order.status <> 'cancelled' THEN
        UPDATE public.orders SET
            status = 'cancelled',
            cancelled_at = now(),
            cancelled_by = p_actor,
            cancellation_id = COALESCE(p_cancellation_id, cancellation_id)
        WHERE id = p_order_id;
    END IF;

    UPDATE public.payments SET
        status = 'cancelled',
        cancelled_at = now(),
        cancelled_by = p_actor,
        cancellation_id = COALESCE(p_cancellation_id, cancellation_id)
    WHERE order_id = p_order_id AND type = 'charge' AND status = 'initiated';

    FOR v_res IN
        SELECT r.id FROM public.stock_reservations r
        JOIN public.order_items oi ON oi.id = r.order_item_id
        WHERE oi.order_id = p_order_id AND r.status = 'reserved'
    LOOP
        PERFORM public.release_stock(v_res.id);
    END LOOP;

    PERFORM set_config('app.audit_reason', '', true);
END;
$$;
REVOKE ALL ON FUNCTION public.order_cancel_apply(TEXT, TEXT, TEXT, UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.order_cancel_apply(TEXT, TEXT, TEXT, UUID) TO service_role;
