-- ======================================================================
-- Website order points: reopening a cancelled/returned order.
--
-- Before: cancel/return gave the spent points back, but reopening the order
-- kept its points discount, so the customer got the discount AND the points.
-- Also a reopened order that had been delivered could never earn again.
--
-- Now the trigger works from the ledger (net points per order), not from
-- running totals, so cancel → reopen → cancel again stays correct:
--   * cancelled/returned: take back the net earned points, give back the net
--     spent points (same as before).
--   * reopened (leaving cancelled/returned): take the spent points again.
--     If the customer no longer has them, the discount is removed instead
--     (total_amount goes up by points_discount, points_used/discount = 0).
--     Earned points were already taken back; points_earned resets to 0 so
--     the order earns again when it is delivered.
--   * delivered: earn once (only if the order holds no earned points now).
-- Ledger rows for a reopen are negative 'refund_redeem' (taking a refund
-- back) so the per-order sums net to zero.
-- Safe to re-run.
-- ======================================================================

-- Net points of some kinds for one order (signed sum).
CREATE OR REPLACE FUNCTION public.loyalty_net(p_source TEXT, p_source_id TEXT, p_kinds TEXT[])
RETURNS INTEGER
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
    SELECT COALESCE(sum(points), 0)::INTEGER FROM public.loyalty_moves
    WHERE source = p_source AND source_id = p_source_id AND kind = ANY (p_kinds);
$$;

CREATE OR REPLACE FUNCTION public.orders_points_on_status()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_actor UUID := NULLIF(current_setting('app.actor_id', true), '')::UUID;
    v_paid NUMERIC;
    v_earned INTEGER;   -- earned points the customer holds from this order
    v_spent INTEGER;    -- points this order holds from the customer
    v_owed INTEGER;
    v_balance INTEGER;
BEGIN
    IF NEW.customer_id IS NULL OR NEW.status IS NOT DISTINCT FROM OLD.status THEN RETURN NEW; END IF;

    IF NEW.status IN ('cancelled', 'returned') AND OLD.status NOT IN ('cancelled', 'returned') THEN
        v_earned := public.loyalty_net('order', NEW.id, ARRAY['earn', 'reverse_earn']);
        IF v_earned > 0 THEN
            PERFORM public.loyalty_move(NEW.customer_id, -v_earned, 'reverse_earn', 'order', NEW.id, NULL,
                                        NEW.id || ' ' || NEW.status, v_actor);
        END IF;
        v_spent := -public.loyalty_net('order', NEW.id, ARRAY['redeem', 'refund_redeem']);
        IF v_spent > 0 THEN
            PERFORM public.loyalty_move(NEW.customer_id, v_spent, 'refund_redeem', 'order', NEW.id, NULL,
                                        NEW.id || ' ' || NEW.status, v_actor);
        END IF;
        RETURN NEW;
    END IF;

    -- Reopened: the order should hold its spent points again.
    IF OLD.status IN ('cancelled', 'returned') AND NEW.status NOT IN ('cancelled', 'returned') THEN
        NEW.points_earned := 0;
        IF NEW.points_used > 0 THEN
            v_owed := NEW.points_used + public.loyalty_net('order', NEW.id, ARRAY['redeem', 'refund_redeem']);
            IF v_owed > 0 THEN
                SELECT points_balance INTO v_balance FROM public.customers WHERE id = NEW.customer_id FOR UPDATE;
                IF COALESCE(v_balance, 0) >= v_owed THEN
                    PERFORM public.loyalty_move(NEW.customer_id, -v_owed, 'refund_redeem', 'order', NEW.id,
                                                NEW.points_discount, NEW.id || ' reopened', v_actor);
                ELSE
                    -- Points already spent elsewhere: the order loses the discount.
                    NEW.total_amount := NEW.total_amount + NEW.points_discount;
                    NEW.points_used := 0;
                    NEW.points_discount := 0;
                END IF;
            END IF;
        END IF;
    END IF;

    IF NEW.status = 'delivered'
       AND public.loyalty_net('order', NEW.id, ARRAY['earn', 'reverse_earn']) = 0 THEN
        v_paid := GREATEST(NEW.total_amount - COALESCE(NEW.shipping_fee, 0), 0);
        NEW.points_earned := public.loyalty_points_for(v_paid);
        IF NEW.points_earned > 0 THEN
            PERFORM public.loyalty_move(NEW.customer_id, NEW.points_earned, 'earn', 'order', NEW.id, v_paid, NEW.id, v_actor);
        END IF;
    END IF;
    RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS orders_points_on_status ON public.orders;
CREATE TRIGGER orders_points_on_status
    BEFORE UPDATE OF status ON public.orders
    FOR EACH ROW EXECUTE FUNCTION public.orders_points_on_status();
