-- A rejected website order is closed for good (owner, 2026-12-12).
--
-- Before: "Reject" only set confirmation_status = 'rejected'. The order stayed
-- pending (or processing), kept its stock held, and counted in the sales
-- figures. Fake and test orders piled up in the list.
--
-- Now, rejecting (staff, from the order list or the order page):
--   * sets status 'cancelled' + confirmation 'rejected' (+ cancelled_at/by),
--   * cancels the order's unpaid online payment links,
--   * gives the held stock back (release_stock), supplier lines stop (trigger),
--     spent loyalty points go back (trigger),
--   * keeps the reason in the audit log (app.audit_reason).
-- It refuses an order that is already sent, has a parcel booked, or has money
-- paid: those go through Returns / Cancellations (refund).
-- A mistaken reject can be undone ('reopen'): the stock is held again (fails
-- if it has been sold meanwhile) and the order waits for a call again.
--
-- Also closes the orders rejected before this change (they still hold stock),
-- except paid / booked / sent ones, which are left as they are.
--
-- Needs: 20261108200000 (confirmation), 20261109100000 (release_stock use),
-- 20261117130000 (audit reason), 20261210100000 (order_supply).
-- Safe to re-run.

CREATE OR REPLACE FUNCTION public.order_reject_apply(p_order_id TEXT, p_reason TEXT, p_actor UUID)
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
    IF v_order.status = 'cancelled' AND v_order.confirmation_status = 'rejected' THEN RETURN; END IF;
    IF v_order.status IN ('shipped', 'delivered', 'returned') THEN RAISE EXCEPTION 'order_sent'; END IF;
    IF v_order.courier_consignment_id IS NOT NULL THEN RAISE EXCEPTION 'courier_booked'; END IF;
    IF EXISTS (
        SELECT 1 FROM public.payments p
        WHERE p.order_id = p_order_id AND p.type = 'charge' AND p.status IN ('successful', 'partially_refunded')
    ) THEN
        RAISE EXCEPTION 'order_paid';
    END IF;

    IF NULLIF(btrim(COALESCE(p_reason, '')), '') IS NOT NULL THEN
        PERFORM set_config('app.audit_reason', left(btrim(p_reason), 300), true);
    END IF;

    UPDATE public.orders SET
        status = 'cancelled',
        confirmation_status = 'rejected',
        cancelled_at = now(),
        cancelled_by = p_actor
    WHERE id = p_order_id;

    -- Payment links the customer never paid, and the rider-collects balance row.
    UPDATE public.payments SET status = 'cancelled', cancelled_at = now(), cancelled_by = p_actor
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
REVOKE ALL ON FUNCTION public.order_reject_apply(TEXT, TEXT, UUID) FROM PUBLIC, anon, authenticated;

-- Undo a reject: hold the stock again and put the order back in the call queue.
CREATE OR REPLACE FUNCTION public.order_reject_undo(p_order_id TEXT)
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
    IF v_order.status <> 'cancelled' OR v_order.confirmation_status <> 'rejected' THEN
        RAISE EXCEPTION 'not_rejected';
    END IF;

    FOR v_res IN
        SELECT r.* FROM public.stock_reservations r
        JOIN public.order_items oi ON oi.id = r.order_item_id
        WHERE oi.order_id = p_order_id AND r.status = 'released'
        ORDER BY r.id
    LOOP
        UPDATE public.product_stock
        SET reserved_quantity = reserved_quantity + v_res.quantity, updated_at = now()
        WHERE variant_id = v_res.variant_id AND showroom_id = v_res.showroom_id
          AND quantity - reserved_quantity >= v_res.quantity;
        IF NOT FOUND THEN RAISE EXCEPTION 'insufficient_stock:%', v_res.variant_id USING ERRCODE = 'P0001'; END IF;
        UPDATE public.stock_reservations SET status = 'reserved', updated_at = now() WHERE id = v_res.id;
        INSERT INTO public.inventory_movements (variant_id, showroom_id, delta, reason, reference_id)
        VALUES (v_res.variant_id, v_res.showroom_id, 0, 'reservation', v_res.id);
    END LOOP;

    UPDATE public.order_supply SET status = 'to_bring' WHERE order_id = p_order_id AND status = 'cancelled';

    UPDATE public.orders SET
        status = 'pending',
        confirmation_status = 'needs_call',
        cancelled_at = NULL,
        cancelled_by = NULL
    WHERE id = p_order_id;
END;
$$;
REVOKE ALL ON FUNCTION public.order_reject_undo(TEXT) FROM PUBLIC, anon, authenticated;

-- The staff action. p_decision: confirmed | needs_call | rejected | reopen.
DROP FUNCTION IF EXISTS public.admin_set_order_confirmation(TEXT, TEXT, TEXT);
CREATE OR REPLACE FUNCTION public.admin_set_order_confirmation(
    p_order_id TEXT, p_decision TEXT, p_via TEXT DEFAULT NULL, p_reason TEXT DEFAULT NULL
) RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_order public.orders%ROWTYPE;
BEGIN
    IF NOT public.has_permission('orders.manage') THEN
        RAISE EXCEPTION 'forbidden';
    END IF;
    IF p_decision NOT IN ('confirmed', 'rejected', 'needs_call', 'reopen') THEN
        RAISE EXCEPTION 'invalid_decision';
    END IF;
    SELECT * INTO v_order FROM public.orders WHERE id = p_order_id FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'order_not_found'; END IF;

    IF p_decision = 'rejected' THEN
        PERFORM public.order_reject_apply(p_order_id, p_reason, auth.uid());
    ELSIF p_decision = 'reopen' THEN
        PERFORM public.order_reject_undo(p_order_id);
    ELSE
        IF v_order.status = 'cancelled' THEN RAISE EXCEPTION 'order_cancelled'; END IF;
        UPDATE public.orders SET
            confirmation_status = p_decision,
            confirmed_at = CASE WHEN p_decision = 'confirmed' THEN now() ELSE confirmed_at END,
            confirmed_by = CASE WHEN p_decision = 'confirmed' THEN auth.uid() ELSE confirmed_by END,
            confirmed_via = CASE WHEN p_decision = 'confirmed' THEN COALESCE(p_via, 'call') ELSE confirmed_via END,
            status = CASE WHEN p_decision = 'confirmed' AND status = 'pending' THEN 'processing' ELSE status END
        WHERE id = p_order_id;
    END IF;

    SELECT * INTO v_order FROM public.orders WHERE id = p_order_id;
    RETURN jsonb_build_object('order_id', p_order_id, 'confirmation_status', v_order.confirmation_status, 'status', v_order.status);
END;
$$;
REVOKE EXECUTE ON FUNCTION public.admin_set_order_confirmation(TEXT, TEXT, TEXT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_set_order_confirmation(TEXT, TEXT, TEXT, TEXT) TO authenticated;

-- Orders rejected before this change: close them the same way. Paid, booked or
-- sent ones are skipped (they need a refund or a return).
DO $$
DECLARE
    v_id TEXT;
BEGIN
    FOR v_id IN
        SELECT id FROM public.orders
        WHERE confirmation_status = 'rejected' AND status IN ('pending', 'processing')
        ORDER BY created_at
    LOOP
        BEGIN
            PERFORM public.order_reject_apply(v_id, 'Rejected earlier; closed by migration 20261212100000', NULL);
        EXCEPTION WHEN others THEN
            RAISE NOTICE 'Order % left open: %', v_id, SQLERRM;
        END;
    END LOOP;
END $$;
