-- Integra movimentações manuais à visão mensal do financeiro
-- Aplicada no Lovable Cloud pela extensão, com autorização do usuário.
-- Registrada por GeckoAI em 2026-11-30T21:40:30.285Z

CREATE TABLE IF NOT EXISTS public.professional_manual_movements (
  id uuid PRIMARY KEY,
  account_id uuid NOT NULL REFERENCES public.accounts(id),
  kind text NOT NULL CHECK (kind IN ('income','operating','investment','withdrawal','tax','other')),
  description text NOT NULL CHECK (char_length(btrim(description)) BETWEEN 1 AND 160),
  category text NOT NULL,
  amount_cents integer NOT NULL CHECK (amount_cents > 0),
  booked_on date NOT NULL CHECK (booked_on BETWEEN DATE '1900-01-01' AND DATE '2199-12-31'),
  paid_on date CHECK (paid_on BETWEEN DATE '1900-01-01' AND DATE '2199-12-31'),
  method text CHECK (method IN ('pix','card','cash','transfer','other')),
  expense_type text CHECK (expense_type IN ('fixed','variable','occasional')),
  establishment text CHECK (char_length(establishment) <= 120),
  notes text CHECK (char_length(notes) <= 1000),
  created_by uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  voided_at timestamptz,
  UNIQUE (account_id, id),
  CHECK (paid_on IS NULL OR method IS NOT NULL),
  CHECK ((kind = 'income' AND expense_type IS NULL AND category IN ('supervision','consulting','teaching','assessment','lectures','other'))
     OR (kind <> 'income' AND expense_type IS NOT NULL AND category IN ('clinical','food','office','facilities','technology','education','marketing','transport','services','fees','equipment','other')))
);
CREATE TABLE IF NOT EXISTS public.professional_manual_movement_events (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  account_id uuid NOT NULL,
  movement_id uuid NOT NULL,
  actor_user_id uuid,
  event_type text NOT NULL CHECK (event_type IN ('created','updated','voided')),
  previous_values jsonb,
  new_values jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  FOREIGN KEY (account_id, movement_id) REFERENCES public.professional_manual_movements (account_id, id)
);
CREATE INDEX IF NOT EXISTS pro_manual_booked_idx ON public.professional_manual_movements (account_id,booked_on DESC,id) WHERE voided_at IS NULL;
CREATE INDEX IF NOT EXISTS pro_manual_paid_idx ON public.professional_manual_movements (account_id,paid_on DESC,id) WHERE voided_at IS NULL AND paid_on IS NOT NULL;
CREATE INDEX IF NOT EXISTS pro_manual_events_idx ON public.professional_manual_movement_events (account_id,movement_id,id DESC);
ALTER TABLE public.professional_manual_movements ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.professional_manual_movement_events ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.professional_manual_movements, public.professional_manual_movement_events FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.professional_manual_movements, public.professional_manual_movement_events TO authenticated;
DROP POLICY IF EXISTS finance_read_manual_movements ON public.professional_manual_movements;
CREATE POLICY finance_read_manual_movements ON public.professional_manual_movements FOR SELECT TO authenticated USING (public.can_manage_professional_finance(account_id));
DROP POLICY IF EXISTS finance_read_manual_events ON public.professional_manual_movement_events;
CREATE POLICY finance_read_manual_events ON public.professional_manual_movement_events FOR SELECT TO authenticated USING (public.can_manage_professional_finance(account_id));

CREATE OR REPLACE FUNCTION public.record_professional_manual_movement_event() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  INSERT INTO public.professional_manual_movement_events (account_id,movement_id,actor_user_id,event_type,previous_values,new_values)
  VALUES (NEW.account_id,NEW.id,auth.uid(),
    CASE WHEN TG_OP = 'INSERT' THEN 'created' WHEN NEW.voided_at IS NOT NULL THEN 'voided' ELSE 'updated' END,
    CASE WHEN TG_OP = 'UPDATE' THEN to_jsonb(OLD) END,to_jsonb(NEW));
  RETURN NEW;
END;
$$;
CREATE OR REPLACE TRIGGER pro_manual_audit AFTER INSERT OR UPDATE ON public.professional_manual_movements
FOR EACH ROW EXECUTE FUNCTION public.record_professional_manual_movement_event();
CREATE OR REPLACE TRIGGER pro_manual_guard BEFORE INSERT OR UPDATE ON public.professional_manual_movements
FOR EACH ROW EXECUTE FUNCTION public.guard_client_deletion_writes();
CREATE OR REPLACE TRIGGER pro_manual_no_delete BEFORE DELETE ON public.professional_manual_movements
FOR EACH ROW EXECUTE FUNCTION public.prevent_operational_history_mutation();
CREATE OR REPLACE TRIGGER pro_manual_audit_immutable BEFORE UPDATE OR DELETE ON public.professional_manual_movement_events
FOR EACH ROW EXECUTE FUNCTION public.prevent_operational_history_mutation();
REVOKE ALL ON FUNCTION public.record_professional_manual_movement_event() FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.finance_manual_action(_payload jsonb) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  aid uuid := public.current_account_id();
  action text := _payload->>'action';
  mid uuid;
  stored public.professional_manual_movements%ROWTYPE;
  fields jsonb;
  paid date;
  payment_method text;
BEGIN
  IF NOT coalesce(public.can_manage_professional_finance(aid),false) THEN RAISE EXCEPTION 'Sem permissão financeira.'; END IF;
  mid := (_payload->>'id')::uuid;
  IF mid IS NULL OR action IS NULL OR action NOT IN ('create','edit','void') THEN RAISE EXCEPTION 'Ação inválida.'; END IF;
  IF action <> 'create' THEN
    SELECT * INTO stored FROM public.professional_manual_movements WHERE account_id = aid AND id = mid FOR UPDATE;
    IF NOT FOUND OR stored.voided_at IS NOT NULL THEN RAISE EXCEPTION 'Movimentação não encontrada.'; END IF;
    IF stored.updated_at IS DISTINCT FROM (_payload->>'updated_at')::timestamptz THEN
      RAISE EXCEPTION 'Esta movimentação mudou. Atualize a lista e tente novamente.';
    END IF;
  END IF;
  IF action = 'void' THEN
    UPDATE public.professional_manual_movements SET voided_at = clock_timestamp(), updated_at = clock_timestamp() WHERE account_id = aid AND id = mid;
    RETURN mid;
  END IF;
  fields := _payload->'movement';
  IF jsonb_typeof(fields) IS DISTINCT FROM 'object' OR coalesce(fields->>'amount_cents','') !~ '^[1-9][0-9]{0,9}$' THEN
    RAISE EXCEPTION 'Preencha os dados e informe um valor válido em centavos.';
  END IF;
  paid := nullif(fields->>'paid_on','')::date;
  payment_method := nullif(fields->>'method','');
  IF paid > (now() AT TIME ZONE 'America/Sao_Paulo')::date THEN RAISE EXCEPTION 'A data de pagamento ou recebimento não pode estar no futuro.'; END IF;
  IF paid IS NOT NULL AND payment_method IS NULL THEN RAISE EXCEPTION 'Informe a forma de pagamento ou recebimento.'; END IF;
  IF action = 'create' THEN
    INSERT INTO public.professional_manual_movements (id,account_id,kind,description,category,amount_cents,booked_on,paid_on,method,expense_type,establishment,notes,created_by)
    VALUES (mid,aid,fields->>'kind',btrim(fields->>'description'),fields->>'category',(fields->>'amount_cents')::integer,
      (fields->>'booked_on')::date,paid,payment_method,nullif(fields->>'expense_type',''),nullif(btrim(fields->>'establishment'),''),nullif(btrim(fields->>'notes'),''),auth.uid())
    ON CONFLICT (account_id,id) DO NOTHING;
    IF NOT FOUND AND NOT EXISTS (SELECT 1 FROM public.professional_manual_movement_events e
      WHERE e.account_id = aid AND e.movement_id = mid AND e.event_type = 'created' AND e.actor_user_id = auth.uid()
        AND (e.new_values->>'kind',e.new_values->>'description',e.new_values->>'category',e.new_values->>'amount_cents',e.new_values->>'booked_on',
          coalesce(e.new_values->>'paid_on',''),coalesce(e.new_values->>'method',''),coalesce(e.new_values->>'expense_type',''),coalesce(e.new_values->>'establishment',''),coalesce(e.new_values->>'notes',''))
        = (fields->>'kind',btrim(fields->>'description'),fields->>'category',fields->>'amount_cents',((fields->>'booked_on')::date)::text,
          coalesce(paid::text,''),coalesce(payment_method,''),coalesce(fields->>'expense_type',''),coalesce(btrim(fields->>'establishment'),''),coalesce(btrim(fields->>'notes'),''))) THEN
      RAISE EXCEPTION 'Já existe um lançamento com este identificador. Reabra o formulário e revise a lista.';
    END IF;
  ELSE
    IF (stored.kind = 'income') IS DISTINCT FROM (fields->>'kind' = 'income') THEN RAISE EXCEPTION 'Não é possível trocar o sentido do lançamento.'; END IF;
    UPDATE public.professional_manual_movements SET kind = fields->>'kind',description = btrim(fields->>'description'),category = fields->>'category',
      amount_cents = (fields->>'amount_cents')::integer,booked_on = (fields->>'booked_on')::date,paid_on = paid,method = payment_method,
      expense_type = nullif(fields->>'expense_type',''),establishment = nullif(btrim(fields->>'establishment'),''),notes = nullif(btrim(fields->>'notes'),''),updated_at = clock_timestamp()
    WHERE account_id = aid AND id = mid;
  END IF;
  RETURN mid;
END;
$$;

CREATE OR REPLACE FUNCTION public.finance_management_month(_month date, _page integer DEFAULT 1) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  aid uuid := public.current_account_id();
  base_month date;
  previous_month date;
  next_month date;
  result jsonb;
BEGIN
  IF NOT coalesce(public.can_manage_professional_finance(aid),false) THEN RAISE EXCEPTION 'Sem permissão financeira.'; END IF;
  IF _month IS NULL OR _month NOT BETWEEN DATE '1900-01-01' AND DATE '2199-12-31' OR _page IS NULL OR _page < 1 THEN RAISE EXCEPTION 'Período ou página inválidos.'; END IF;
  base_month := date_trunc('month',_month)::date;
  previous_month := (base_month - interval '1 month')::date;
  next_month := (base_month + interval '1 month')::date;
  WITH periods AS (
    SELECT previous_month AS starts,base_month AS ends UNION ALL SELECT base_month,next_month
  ), titles AS (
    SELECT t.due_on,t.amount_cents,coalesce(r.paid,0) AS paid,coalesce(a.status = 'cancelado',false) AS appointment_cancelled
    FROM public.professional_receivables t
    LEFT JOIN public.appointments a ON a.id = t.appointment_id AND a.account_id = aid
    LEFT JOIN LATERAL (SELECT sum(amount_cents) AS paid FROM public.professional_receipts
      WHERE receivable_id = t.id AND account_id = aid AND status = 'confirmed') r ON true
    WHERE t.account_id = aid AND t.cancelled_at IS NULL AND t.due_on >= previous_month AND t.due_on < next_month
  ), manual AS (
    SELECT m.* FROM public.professional_manual_movements m WHERE m.account_id = aid AND m.voided_at IS NULL
      AND ((m.booked_on >= previous_month AND m.booked_on < next_month) OR (m.paid_on >= previous_month AND m.paid_on < next_month))
  ), totals AS (
    SELECT p.starts, jsonb_build_object(
      'expected',coalesce(t.expected,0)+coalesce(m.income_expected,0),
      'received',coalesce(r.received,0)+coalesce(m.income_received,0),
      'receivable',coalesce(t.receivable,0)+coalesce(m.income_pending,0),
      'operating',coalesce(m.operating,0),'investment',coalesce(m.investment,0),'withdrawal',coalesce(m.withdrawal,0),
      'tax',coalesce(m.tax,0),'other',coalesce(m.other,0),'pending_outflow',coalesce(m.pending_outflow,0)) AS amounts
    FROM periods p
    CROSS JOIN LATERAL (SELECT sum(CASE WHEN appointment_cancelled THEN paid ELSE amount_cents END) AS expected,
      sum(greatest(amount_cents-paid,0)) FILTER (WHERE NOT appointment_cancelled) AS receivable FROM titles WHERE due_on >= p.starts AND due_on < p.ends) t
    CROSS JOIN LATERAL (SELECT sum(amount_cents) AS received FROM public.professional_receipts
      WHERE account_id = aid AND status = 'confirmed' AND received_on >= p.starts AND received_on < p.ends) r
    CROSS JOIN LATERAL (SELECT
      sum(amount_cents) FILTER (WHERE kind = 'income' AND booked_on >= p.starts AND booked_on < p.ends) AS income_expected,
      sum(amount_cents) FILTER (WHERE kind = 'income' AND paid_on IS NULL AND booked_on >= p.starts AND booked_on < p.ends) AS income_pending,
      sum(amount_cents) FILTER (WHERE kind <> 'income' AND paid_on IS NULL AND booked_on >= p.starts AND booked_on < p.ends) AS pending_outflow,
      sum(amount_cents) FILTER (WHERE kind = 'income' AND paid_on >= p.starts AND paid_on < p.ends) AS income_received,
      sum(amount_cents) FILTER (WHERE kind = 'operating' AND paid_on >= p.starts AND paid_on < p.ends) AS operating,
      sum(amount_cents) FILTER (WHERE kind = 'investment' AND paid_on >= p.starts AND paid_on < p.ends) AS investment,
      sum(amount_cents) FILTER (WHERE kind = 'withdrawal' AND paid_on >= p.starts AND paid_on < p.ends) AS withdrawal,
      sum(amount_cents) FILTER (WHERE kind = 'tax' AND paid_on >= p.starts AND paid_on < p.ends) AS tax,
      sum(amount_cents) FILTER (WHERE kind = 'other' AND paid_on >= p.starts AND paid_on < p.ends) AS other FROM manual) m
  ), listed AS (
    SELECT id,kind,description,category,amount_cents,booked_on,paid_on,method,expense_type,establishment,notes,updated_at,
      CASE WHEN paid_on >= base_month AND paid_on < next_month THEN paid_on ELSE booked_on END AS reference_on
    FROM manual WHERE (booked_on >= base_month AND booked_on < next_month) OR (paid_on >= base_month AND paid_on < next_month)
  )
  SELECT jsonb_build_object('current',(SELECT amounts FROM totals WHERE starts = base_month),
    'previous',(SELECT amounts FROM totals WHERE starts = previous_month),
    'total',(SELECT count(*) FROM listed),
    'rows',coalesce((SELECT jsonb_agg(to_jsonb(r) ORDER BY r.reference_on DESC,r.id) FROM
      (SELECT * FROM listed ORDER BY reference_on DESC,id LIMIT 20 OFFSET ((_page::bigint-1)*20)) r),'[]'::jsonb)) INTO result;
  RETURN result;
END;
$$;
REVOKE ALL ON FUNCTION public.finance_manual_action(jsonb), public.finance_management_month(date,integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.finance_manual_action(jsonb), public.finance_management_month(date,integer) TO authenticated;
