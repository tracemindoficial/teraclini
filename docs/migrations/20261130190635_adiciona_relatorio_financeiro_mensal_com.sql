-- Adiciona relatório financeiro mensal com gráficos e exportação
-- Aplicada no Lovable Cloud pela extensão, com autorização do usuário.
-- Registrada por GeckoAI em 2026-11-30T22:06:35.008Z

CREATE OR REPLACE FUNCTION public.finance_detailed_report(_month date)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
DECLARE
  aid uuid := public.current_account_id();
  base_month date;
  first_day date;
  next_month date;
  recurrence public.professional_finance_recurrences%ROWTYPE;
  result jsonb;
BEGIN
  IF NOT coalesce(public.can_manage_professional_finance(aid), false) THEN
    RAISE EXCEPTION 'Sem permissão financeira.' USING ERRCODE = '42501';
  END IF;
  IF _month IS NULL OR _month NOT BETWEEN DATE '1900-01-01' AND DATE '2199-12-31' THEN
    RAISE EXCEPTION 'Período inválido.' USING ERRCODE = '22023';
  END IF;
  base_month := date_trunc('month', _month)::date;
  first_day := (base_month - interval '5 months')::date;
  next_month := (base_month + interval '1 month')::date;

  FOR recurrence IN SELECT rr.* FROM public.professional_finance_recurrences rr
    WHERE rr.account_id = aid AND rr.stopped_at IS NULL AND rr.starts_on < next_month
      AND (rr.ends_on IS NULL OR rr.ends_on >= first_day) ORDER BY rr.id FOR UPDATE LOOP
    PERFORM public.finance_materialize_recurrence(recurrence, first_day, next_month - 1);
  END LOOP;

  WITH manual AS (
    SELECT m.*, CASE WHEN c.id IS NOT NULL THEN concat_ws(' / ', parent.name, c.name) END AS custom_category
    FROM public.professional_manual_movements m
    LEFT JOIN public.professional_finance_categories c ON c.account_id = aid AND c.id = m.category_id
    LEFT JOIN public.professional_finance_categories parent ON parent.account_id = aid AND parent.id = c.parent_id
    WHERE m.account_id = aid AND m.voided_at IS NULL AND (
      m.booked_on >= first_day AND m.booked_on < next_month OR m.paid_on >= first_day AND m.paid_on < next_month
    )
  ), receipts AS (
    SELECT r.id, r.receivable_id, r.amount_cents, r.received_on, r.method
    FROM public.professional_receipts r
    WHERE r.account_id = aid AND r.status = 'confirmed' AND r.received_on >= first_day AND r.received_on < next_month
  ), title_labels AS (
    SELECT t.id, t.due_on, t.amount_cents, t.cancelled_at, a.status AS appointment_status,
      CASE WHEN t.origin = 'one_off' THEN 'appointment' ELSE 'package' END AS origin,
      CASE t.origin WHEN 'package' THEN 'Pacote contratado' WHEN 'package_session' THEN 'Sessão de pacote' ELSE 'Sessão avulsa' END AS category,
      coalesce(nullif(btrim(t.service_name_snapshot), ''), CASE WHEN t.origin = 'package' THEN 'Pacote contratado' ELSE 'Atendimento clínico' END) AS description,
      coalesce(at.name, CASE a.type::text WHEN 'atendimento_clinico' THEN 'Atendimento clínico' WHEN 'devolutiva' THEN 'Devolutiva'
        WHEN 'reuniao_responsaveis' THEN 'Reunião com responsáveis' WHEN 'reuniao_escolar' THEN 'Reunião escolar'
        WHEN 'anamnese' THEN 'Anamnese' WHEN 'outro' THEN 'Outro atendimento' END,
        CASE WHEN t.origin = 'package' THEN 'Pacote contratado (sem tipo vinculado)' ELSE 'Tipo não informado' END) AS service
    FROM public.professional_receivables t
    LEFT JOIN public.appointments a ON a.account_id = aid AND a.id = t.appointment_id
    LEFT JOIN public.appointment_types at ON at.account_id = aid AND at.id = coalesce(t.appointment_type_id, a.appointment_type_id)
    WHERE t.account_id = aid AND (t.cancelled_at IS NULL AND t.due_on >= first_day AND t.due_on < next_month
      OR t.id IN (SELECT r.receivable_id FROM receipts r))
  ), titles AS (
    SELECT t.*, coalesce(t.appointment_status = 'cancelado', false) AS cancelled, coalesce(p.paid,0) AS paid
    FROM title_labels t
    LEFT JOIN LATERAL (SELECT sum(r.amount_cents) AS paid FROM public.professional_receipts r
      WHERE r.account_id = aid AND r.receivable_id = t.id AND r.status = 'confirmed') p ON true
    WHERE t.cancelled_at IS NULL AND t.due_on >= first_day AND t.due_on < next_month
  ), entries AS (
    SELECT t.due_on AS event_on, t.id, jsonb_build_object('expected',CASE WHEN t.cancelled THEN t.paid ELSE t.amount_cents END,
      'receivable',CASE WHEN t.cancelled THEN 0 ELSE greatest(t.amount_cents - t.paid,0) END) AS amounts FROM titles t
    UNION ALL SELECT r.received_on, r.id, jsonb_build_object('received',r.amount_cents) FROM receipts r
    UNION ALL SELECT m.booked_on, m.id, CASE WHEN m.kind = 'income' THEN jsonb_strip_nulls(jsonb_build_object('expected',m.amount_cents,
      'receivable',CASE WHEN m.paid_on IS NULL THEN m.amount_cents END))
      ELSE jsonb_strip_nulls(jsonb_build_object('pending_outflow',m.amount_cents,
        'pending_operating',CASE WHEN m.kind = 'operating' THEN m.amount_cents END)) END
      FROM manual m WHERE m.kind = 'income' OR m.paid_on IS NULL
    UNION ALL SELECT m.paid_on, m.id, jsonb_build_object(CASE WHEN m.kind = 'income' THEN 'received' ELSE m.kind END,m.amount_cents)
      FROM manual m WHERE m.paid_on IS NOT NULL
  ), monthly_amounts AS (
    SELECT date_trunc('month', e.event_on)::date AS month, k.key, sum(k.value::text::bigint) AS amount
    FROM entries e CROSS JOIN LATERAL jsonb_each(e.amounts) k
    WHERE e.event_on >= first_day AND e.event_on < next_month GROUP BY 1,2
  ), months AS (
    SELECT gs.month::date AS month FROM generate_series(first_day::timestamp,base_month::timestamp,interval '1 month') AS gs(month)
  ), empty_total AS (
    SELECT '{"expected":0,"received":0,"receivable":0,"operating":0,"investment":0,"withdrawal":0,"tax":0,"other":0,"pending_outflow":0,"pending_operating":0}'::jsonb AS amounts
  ), history AS (
    SELECT m.month, z.amounts || coalesce((SELECT jsonb_object_agg(a.key,a.amount) FROM monthly_amounts a WHERE a.month = m.month),'{}'::jsonb) AS totals
    FROM months m CROSS JOIN empty_total z
  ), detail_amounts AS (
    SELECT e.id, k.key, sum(k.value::text::bigint) AS amount FROM entries e CROSS JOIN LATERAL jsonb_each(e.amounts) k
    WHERE e.event_on >= base_month AND e.event_on < next_month GROUP BY 1,2
  ), detail_contributions AS (
    SELECT id, jsonb_object_agg(key,amount) AS amounts FROM detail_amounts GROUP BY id
  ), detail AS (
    SELECT m.id, m.description, m.category AS category_key, m.custom_category AS category, null::text AS service,
      m.kind, CASE WHEN m.recurrence_id IS NOT NULL THEN 'recurrence' ELSE 'manual' END AS origin,
      'movement'::text AS source, CASE WHEN m.paid_on IS NULL THEN 'pending' ELSE 'paid' END AS status,
      m.expense_type,m.method, CASE WHEN m.paid_on >= base_month AND m.paid_on < next_month THEN m.paid_on ELSE m.booked_on END AS reference_on,
      m.booked_on,m.paid_on,m.amount_cents::bigint
    FROM manual m WHERE m.booked_on >= base_month AND m.booked_on < next_month OR m.paid_on >= base_month AND m.paid_on < next_month
    UNION ALL SELECT t.id,t.description,null,t.category,t.service,'clinical',t.origin,'title',
      CASE WHEN t.cancelled THEN 'cancelled' WHEN t.paid >= t.amount_cents THEN 'paid' WHEN t.paid > 0 THEN 'partial' ELSE 'pending' END,
      null,null,t.due_on,t.due_on,null,t.amount_cents FROM titles t WHERE t.due_on >= base_month
    UNION ALL SELECT r.id,t.description,null,t.category,t.service,'clinical',t.origin,'receipt','paid',null,r.method,r.received_on,t.due_on,r.received_on,r.amount_cents
      FROM receipts r JOIN title_labels t ON t.id = r.receivable_id WHERE r.received_on >= base_month
  )
  SELECT jsonb_build_object(
    'professional',coalesce((SELECT coalesce(nullif(btrim(p.full_name),''),a.name) FROM public.accounts a
      LEFT JOIN public.profiles p ON p.id = a.owner_user_id WHERE a.id = aid),'Profissional'),
    'history',(SELECT jsonb_agg(jsonb_build_object('month',to_char(h.month,'YYYY-MM'),'totals',h.totals) ORDER BY h.month) FROM history h),
    'rows',coalesce((SELECT jsonb_agg(to_jsonb(d) || jsonb_build_object('contributions',coalesce(c.amounts,'{}'::jsonb)) ORDER BY d.reference_on DESC,d.source,d.id)
      FROM detail d LEFT JOIN detail_contributions c ON d.id = c.id),'[]'::jsonb)
  ) INTO result;
  RETURN result;
END;
$function$;
REVOKE ALL ON FUNCTION public.finance_detailed_report(date) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.finance_detailed_report(date) TO authenticated;
