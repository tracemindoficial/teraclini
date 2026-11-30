-- Adiciona categorias próprias, despesas recorrentes e comprovantes privados ao financeiro
-- Aplicada no Lovable Cloud pela extensão, com autorização do usuário.
-- Registrada por GeckoAI em 2026-11-30T21:50:45.538Z

CREATE TABLE IF NOT EXISTS public.professional_finance_categories (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), account_id uuid NOT NULL REFERENCES public.accounts(id),
  direction text NOT NULL CHECK (direction IN ('income','expense')),
  name text NOT NULL CHECK (char_length(btrim(name)) BETWEEN 1 AND 80),
  parent_id uuid, standard_parent text,
  UNIQUE (account_id,id),
  FOREIGN KEY (account_id,parent_id) REFERENCES public.professional_finance_categories(account_id,id),
  CHECK (parent_id IS NULL OR standard_parent IS NULL), CHECK (parent_id IS DISTINCT FROM id)
);
CREATE TABLE IF NOT EXISTS public.professional_finance_recurrences (
  id uuid PRIMARY KEY, account_id uuid NOT NULL REFERENCES public.accounts(id),
  description text NOT NULL CHECK (char_length(btrim(description)) BETWEEN 1 AND 160),
  category text NOT NULL, category_id uuid, amount_cents integer NOT NULL CHECK (amount_cents > 0),
  method text CHECK (method IN ('pix','card','cash','transfer','other')),
  interval_months integer NOT NULL CHECK (interval_months IN (1,3,6,12)),
  starts_on date NOT NULL CHECK (starts_on BETWEEN DATE '1900-01-01' AND DATE '2199-12-31'),
  ends_on date CHECK (ends_on >= starts_on AND ends_on <= DATE '2199-12-31'),
  stopped_at timestamptz, updated_at timestamptz NOT NULL DEFAULT clock_timestamp(), created_by uuid NOT NULL,
  UNIQUE (account_id,id),
  FOREIGN KEY (account_id,category_id) REFERENCES public.professional_finance_categories(account_id,id)
);
ALTER TABLE public.professional_manual_movements ADD COLUMN IF NOT EXISTS category_id uuid;
ALTER TABLE public.professional_manual_movements ADD COLUMN IF NOT EXISTS recurrence_id uuid;
ALTER TABLE public.professional_manual_movements ADD COLUMN IF NOT EXISTS occurrence_on date;
ALTER TABLE public.professional_manual_movements ADD COLUMN IF NOT EXISTS recurrence_override boolean NOT NULL DEFAULT false;
ALTER TABLE public.professional_manual_movements ADD COLUMN IF NOT EXISTS recurrence_suppressed boolean NOT NULL DEFAULT false;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='public.professional_manual_movements'::regclass AND conname='pro_manual_custom_category_fkey') THEN
    ALTER TABLE public.professional_manual_movements ADD CONSTRAINT pro_manual_custom_category_fkey FOREIGN KEY (account_id,category_id) REFERENCES public.professional_finance_categories(account_id,id),
      ADD CONSTRAINT pro_manual_recurrence_fkey FOREIGN KEY (account_id,recurrence_id) REFERENCES public.professional_finance_recurrences(account_id,id),
      ADD CONSTRAINT pro_manual_occurrence_link CHECK ((recurrence_id IS NULL) = (occurrence_on IS NULL));
  END IF;
END $$;
CREATE UNIQUE INDEX IF NOT EXISTS pro_finance_category_name_idx ON public.professional_finance_categories(account_id,direction,coalesce(parent_id::text,''),coalesce(standard_parent,''),lower(btrim(name)));
CREATE UNIQUE INDEX IF NOT EXISTS pro_finance_occurrence_idx ON public.professional_manual_movements(account_id,recurrence_id,occurrence_on);
ALTER TABLE public.professional_finance_categories ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.professional_finance_recurrences ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.professional_finance_categories,public.professional_finance_recurrences FROM PUBLIC,anon,authenticated;
GRANT SELECT ON public.professional_finance_categories,public.professional_finance_recurrences TO authenticated;
DROP POLICY IF EXISTS finance_own_categories ON public.professional_finance_categories;
CREATE POLICY finance_own_categories ON public.professional_finance_categories FOR SELECT TO authenticated USING (public.can_manage_professional_finance(account_id));
DROP POLICY IF EXISTS finance_own_recurrences ON public.professional_finance_recurrences;
CREATE POLICY finance_own_recurrences ON public.professional_finance_recurrences FOR SELECT TO authenticated USING (public.can_manage_professional_finance(account_id));
CREATE OR REPLACE TRIGGER pro_finance_category_guard BEFORE INSERT OR UPDATE ON public.professional_finance_categories FOR EACH ROW EXECUTE FUNCTION public.guard_client_deletion_writes();
CREATE OR REPLACE TRIGGER pro_finance_recurrence_guard BEFORE INSERT OR UPDATE ON public.professional_finance_recurrences FOR EACH ROW EXECUTE FUNCTION public.guard_client_deletion_writes();

CREATE OR REPLACE FUNCTION public.finance_standard_category(_direction text,_key text) RETURNS boolean
LANGUAGE sql IMMUTABLE SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT coalesce(CASE _direction WHEN 'income' THEN _key IN ('supervision','consulting','teaching','assessment','lectures','other')
    WHEN 'expense' THEN _key IN ('clinical','food','office','facilities','technology','education','marketing','transport','services','fees','equipment','other') END,false)
$$;
CREATE OR REPLACE FUNCTION public.finance_resolve_category(_aid uuid,_direction text,_key text,_custom uuid) RETURNS text
LANGUAGE plpgsql STABLE SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE base text;
BEGIN
  IF _custom IS NULL THEN
    IF NOT public.finance_standard_category(_direction,_key) THEN RAISE EXCEPTION 'Selecione uma categoria válida.'; END IF;
    RETURN _key;
  END IF;
  SELECT coalesce(c.standard_parent,'other') INTO base FROM public.professional_finance_categories c
  WHERE c.account_id=_aid AND c.direction=_direction AND c.id=_custom;
  IF NOT FOUND THEN RAISE EXCEPTION 'Categoria não encontrada.'; END IF;
  RETURN base;
END $$;
CREATE OR REPLACE FUNCTION public.finance_create_category(_payload jsonb) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE aid uuid := public.current_account_id(); direction_value text := _payload->>'direction';
  parent uuid := nullif(_payload->>'parent_id','')::uuid; standard text := nullif(_payload->>'standard_parent',''); result uuid;
BEGIN
  IF NOT coalesce(public.can_manage_professional_finance(aid),false) THEN RAISE EXCEPTION 'Sem permissão financeira.'; END IF;
  IF direction_value IS NULL OR direction_value NOT IN ('income','expense') THEN RAISE EXCEPTION 'Tipo de categoria inválido.'; END IF;
  IF standard IS NOT NULL AND NOT public.finance_standard_category(direction_value,standard) THEN RAISE EXCEPTION 'Categoria principal inválida.'; END IF;
  IF parent IS NOT NULL AND (standard IS NOT NULL OR NOT EXISTS (SELECT 1 FROM public.professional_finance_categories c
    WHERE c.account_id=aid AND c.direction=direction_value AND c.id=parent AND c.parent_id IS NULL AND c.standard_parent IS NULL)) THEN
    RAISE EXCEPTION 'Escolha uma categoria principal da sua conta.';
  END IF;
  INSERT INTO public.professional_finance_categories(account_id,direction,name,parent_id,standard_parent)
    VALUES(aid,direction_value,btrim(_payload->>'name'),parent,standard) RETURNING id INTO result;
  RETURN result;
EXCEPTION WHEN unique_violation THEN RAISE EXCEPTION 'Já existe uma categoria com esse nome nesse grupo.';
END $$;

CREATE OR REPLACE FUNCTION public.finance_manual_action(_payload jsonb) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  aid uuid := public.current_account_id(); action text := _payload->>'action'; mid uuid;
  stored public.professional_manual_movements%ROWTYPE; fields jsonb; paid date; payment_method text;
  custom uuid; base text; direction_value text;
BEGIN
  IF NOT coalesce(public.can_manage_professional_finance(aid),false) THEN RAISE EXCEPTION 'Sem permissão financeira.'; END IF;
  mid := (_payload->>'id')::uuid;
  IF mid IS NULL OR action IS NULL OR action NOT IN ('create','edit','void') THEN RAISE EXCEPTION 'Ação inválida.'; END IF;
  IF action <> 'create' THEN
    SELECT * INTO stored FROM public.professional_manual_movements WHERE account_id=aid AND id=mid FOR UPDATE;
    IF NOT FOUND OR stored.voided_at IS NOT NULL THEN RAISE EXCEPTION 'Movimentação não encontrada.'; END IF;
    IF stored.updated_at IS DISTINCT FROM (_payload->>'updated_at')::timestamptz THEN
      RAISE EXCEPTION 'Esta movimentação mudou. Atualize a lista e tente novamente.';
    END IF;
  END IF;
  IF action = 'void' THEN
    UPDATE public.professional_manual_movements SET voided_at=clock_timestamp(), updated_at=clock_timestamp(), recurrence_override=(recurrence_id IS NOT NULL) WHERE account_id=aid AND id=mid;
    RETURN mid;
  END IF;
  fields := _payload->'movement';
  IF jsonb_typeof(fields) IS DISTINCT FROM 'object' OR coalesce(fields->>'amount_cents','') !~ '^[1-9][0-9]{0,9}$' THEN
    RAISE EXCEPTION 'Preencha os dados e informe um valor válido em centavos.';
  END IF;
  paid := nullif(fields->>'paid_on','')::date;
  payment_method := nullif(fields->>'method','');
  direction_value := CASE WHEN fields->>'kind' = 'income' THEN 'income' ELSE 'expense' END;
  custom := CASE WHEN fields ? 'category_id' THEN nullif(fields->>'category_id','')::uuid
    WHEN action='edit' AND fields->>'category'=stored.category THEN stored.category_id END;
  base := public.finance_resolve_category(aid,direction_value,fields->>'category',custom);
  IF paid > (now() AT TIME ZONE 'America/Sao_Paulo')::date THEN RAISE EXCEPTION 'A data de pagamento ou recebimento não pode estar no futuro.'; END IF;
  IF paid IS NOT NULL AND payment_method IS NULL THEN RAISE EXCEPTION 'Informe a forma de pagamento ou recebimento.'; END IF;
  IF action = 'create' THEN
    INSERT INTO public.professional_manual_movements (id,account_id,kind,description,category,category_id,amount_cents,booked_on,paid_on,method,expense_type,establishment,notes,created_by)
    VALUES (mid,aid,fields->>'kind',btrim(fields->>'description'),base,custom,(fields->>'amount_cents')::integer,
      (fields->>'booked_on')::date,paid,payment_method,nullif(fields->>'expense_type',''),nullif(btrim(fields->>'establishment'),''),nullif(btrim(fields->>'notes'),''),auth.uid())
    ON CONFLICT (account_id,id) DO NOTHING;
    IF NOT FOUND AND NOT EXISTS (SELECT 1 FROM public.professional_manual_movement_events e
      WHERE e.account_id=aid AND e.movement_id=mid AND e.event_type='created' AND e.actor_user_id=auth.uid() AND e.new_values->>'recurrence_id' IS NULL
        AND (e.new_values->>'kind',e.new_values->>'description',e.new_values->>'category',coalesce(e.new_values->>'category_id',''),e.new_values->>'amount_cents',e.new_values->>'booked_on',
          coalesce(e.new_values->>'paid_on',''),coalesce(e.new_values->>'method',''),coalesce(e.new_values->>'expense_type',''),coalesce(e.new_values->>'establishment',''),coalesce(e.new_values->>'notes',''))
        = (fields->>'kind',btrim(fields->>'description'),base,coalesce(custom::text,''),fields->>'amount_cents',((fields->>'booked_on')::date)::text,
          coalesce(paid::text,''),coalesce(payment_method,''),coalesce(fields->>'expense_type',''),coalesce(btrim(fields->>'establishment'),''),coalesce(btrim(fields->>'notes'),''))) THEN
      RAISE EXCEPTION 'Já existe um lançamento com este identificador. Reabra o formulário e revise a lista.';
    END IF;
  ELSE
    IF (stored.kind='income') IS DISTINCT FROM (fields->>'kind'='income') THEN RAISE EXCEPTION 'Não é possível trocar o sentido do lançamento.'; END IF;
    UPDATE public.professional_manual_movements SET kind=fields->>'kind',description=btrim(fields->>'description'),category=base,category_id=custom,
      amount_cents=(fields->>'amount_cents')::integer,booked_on=(fields->>'booked_on')::date,paid_on=paid,method=payment_method,
      expense_type=nullif(fields->>'expense_type',''),establishment=nullif(btrim(fields->>'establishment'),''),notes=nullif(btrim(fields->>'notes'),''),
      updated_at=clock_timestamp(),recurrence_override=(recurrence_id IS NOT NULL)
    WHERE account_id=aid AND id=mid;
  END IF;
  RETURN mid;
END $$;

CREATE OR REPLACE FUNCTION public.finance_materialize_recurrence(_r public.professional_finance_recurrences,_from date,_through date) RETURNS void
LANGUAGE sql VOLATILE SET search_path = pg_catalog, public, pg_temp AS $$
  INSERT INTO public.professional_manual_movements(id,account_id,kind,description,category,category_id,amount_cents,booked_on,method,expense_type,created_by,recurrence_id,occurrence_on)
  SELECT gen_random_uuid(),_r.account_id,'operating',_r.description,_r.category,_r.category_id,_r.amount_cents,due.day,_r.method,'fixed',auth.uid(),_r.id,due.day
  FROM generate_series(0, greatest(0,(extract(year FROM _through)::int-extract(year FROM _r.starts_on)::int)*12
    + extract(month FROM _through)::int-extract(month FROM _r.starts_on)::int), _r.interval_months) AS g(months)
  CROSS JOIN LATERAL (SELECT (_r.starts_on + make_interval(months => g.months))::date AS day) due
  WHERE _r.stopped_at IS NULL AND due.day BETWEEN _from AND least(_through,coalesce(_r.ends_on,DATE '2199-12-31'),DATE '2199-12-31')
  ON CONFLICT (account_id,recurrence_id,occurrence_on) DO NOTHING
$$;

CREATE OR REPLACE FUNCTION public.finance_recurrence_action(_payload jsonb) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  aid uuid := public.current_account_id(); rid uuid := (_payload->>'id')::uuid; cmd text := _payload->>'action';
  today date := (now() AT TIME ZONE 'America/Sao_Paulo')::date;
  r public.professional_finance_recurrences%ROWTYPE; custom uuid; base text; last_day date; first_day date;
  amount integer; title text; pay text; cadence integer;
BEGIN
  IF NOT coalesce(public.can_manage_professional_finance(aid),false) THEN RAISE EXCEPTION 'Sem permissão financeira.'; END IF;
  IF rid IS NULL OR cmd IS NULL OR cmd NOT IN ('create','edit','stop') THEN RAISE EXCEPTION 'Ação inválida.'; END IF;
  IF cmd <> 'create' THEN
    SELECT * INTO r FROM public.professional_finance_recurrences WHERE account_id=aid AND id=rid FOR UPDATE;
    IF NOT FOUND OR r.stopped_at IS NOT NULL THEN RAISE EXCEPTION 'Recorrência ativa não encontrada.'; END IF;
    IF r.updated_at IS DISTINCT FROM (_payload->>'updated_at')::timestamptz THEN RAISE EXCEPTION 'Esta recorrência mudou. Atualize a lista e tente novamente.'; END IF;
    PERFORM public.finance_materialize_recurrence(r,r.starts_on,today-1);
  END IF;
  IF cmd = 'stop' THEN
    UPDATE public.professional_finance_recurrences SET stopped_at=clock_timestamp(),updated_at=clock_timestamp() WHERE account_id=aid AND id=rid;
    UPDATE public.professional_manual_movements SET voided_at=clock_timestamp(),recurrence_suppressed=true,updated_at=clock_timestamp()
    WHERE account_id=aid AND recurrence_id=rid AND occurrence_on>=today AND paid_on IS NULL AND voided_at IS NULL AND NOT recurrence_override;
    RETURN rid;
  END IF;
  custom := nullif(_payload->>'category_id','')::uuid;
  base := public.finance_resolve_category(aid,'expense',_payload->>'category',custom);
  last_day := nullif(_payload->>'ends_on','')::date;
  title := btrim(_payload->>'description');
  pay := nullif(_payload->>'method','');
  IF coalesce(_payload->>'amount_cents','') !~ '^[1-9][0-9]{0,9}$' THEN RAISE EXCEPTION 'Informe um valor válido em centavos.'; END IF;
  amount := (_payload->>'amount_cents')::integer;
  IF cmd = 'create' THEN
    first_day := (_payload->>'starts_on')::date;
    cadence := (_payload->>'interval_months')::integer;
    INSERT INTO public.professional_finance_recurrences (id,account_id,description,category,category_id,amount_cents,method,interval_months,starts_on,ends_on,created_by)
    VALUES(rid,aid,title,base,custom,amount,pay,cadence,first_day,last_day,auth.uid()) ON CONFLICT (id) DO NOTHING RETURNING * INTO r;
    IF NOT FOUND THEN
      SELECT * INTO r FROM public.professional_finance_recurrences WHERE account_id=aid AND id=rid FOR UPDATE;
      IF NOT FOUND OR r.created_by IS DISTINCT FROM auth.uid() OR r.stopped_at IS NOT NULL OR
        (r.description,r.category,r.category_id,r.amount_cents,r.method,r.interval_months,r.starts_on,r.ends_on)
        IS DISTINCT FROM (title,base,custom,amount,pay,cadence,first_day,last_day) THEN RAISE EXCEPTION 'Recorrência já registrada. Atualize a lista.'; END IF;
    END IF;
  ELSE
    UPDATE public.professional_finance_recurrences SET description=title,category=base,category_id=custom,amount_cents=amount,method=pay,
      ends_on=last_day,updated_at=clock_timestamp() WHERE account_id=aid AND id=rid RETURNING * INTO r;
    UPDATE public.professional_manual_movements m SET description=r.description,category=r.category,category_id=r.category_id,amount_cents=r.amount_cents,method=r.method,
      voided_at=CASE WHEN m.occurrence_on > r.ends_on THEN coalesce(m.voided_at,clock_timestamp()) ELSE NULL END,
      recurrence_suppressed=coalesce(m.occurrence_on > r.ends_on,false),updated_at=clock_timestamp()
    WHERE m.account_id=aid AND m.recurrence_id=rid AND m.occurrence_on>=today AND m.paid_on IS NULL AND NOT m.recurrence_override
      AND (m.voided_at IS NULL OR m.recurrence_suppressed);
  END IF;
  PERFORM public.finance_materialize_recurrence(r,CASE WHEN cmd='create' THEN r.starts_on ELSE today END,
    (greatest(r.starts_on,today)+interval '1 year'-interval '1 day')::date);
  RETURN rid;
END $$;

CREATE OR REPLACE FUNCTION public.finance_organization() RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE aid uuid := public.current_account_id();
BEGIN
  IF NOT coalesce(public.can_manage_professional_finance(aid),false) THEN RAISE EXCEPTION 'Sem permissão financeira.'; END IF;
  RETURN jsonb_build_object(
    'categories',coalesce((SELECT jsonb_agg(to_jsonb(c)-'account_id' ORDER BY c.name) FROM public.professional_finance_categories c WHERE c.account_id=aid),'[]'::jsonb),
    'usage',coalesce((SELECT jsonb_object_agg(s.key,s.n) FROM (SELECT
      (CASE WHEN m.kind='income' THEN 'income:' ELSE 'expense:' END)||coalesce(m.category_id::text,m.category) AS key,count(*) AS n
      FROM public.professional_manual_movements m WHERE m.account_id=aid AND m.voided_at IS NULL AND m.recurrence_id IS NULL
        AND m.booked_on >= ((now() AT TIME ZONE 'America/Sao_Paulo')::date - interval '1 year') GROUP BY 1) s),'{}'::jsonb),
    'recurrences',coalesce((SELECT jsonb_agg(to_jsonb(r)-'account_id'-'created_by' ORDER BY r.stopped_at NULLS FIRST,r.description)
      FROM public.professional_finance_recurrences r WHERE r.account_id=aid),'[]'::jsonb));
END $$;

CREATE OR REPLACE FUNCTION public.finance_organized_month(_month date,_page integer DEFAULT 1) RETURNS jsonb
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE aid uuid := public.current_account_id(); first_day date; last_day date; r public.professional_finance_recurrences%ROWTYPE; result jsonb; enriched jsonb;
BEGIN
  IF NOT coalesce(public.can_manage_professional_finance(aid),false) THEN RAISE EXCEPTION 'Sem permissão financeira.'; END IF;
  IF _month IS NULL OR _month NOT BETWEEN DATE '1900-01-01' AND DATE '2199-12-31' OR _page IS NULL OR _page<1 THEN RAISE EXCEPTION 'Período ou página inválidos.'; END IF;
  first_day := (date_trunc('month',_month)-interval '1 month')::date;
  last_day := (date_trunc('month',_month)+interval '1 month'-interval '1 day')::date;
  FOR r IN SELECT rr.* FROM public.professional_finance_recurrences rr WHERE rr.account_id=aid AND rr.stopped_at IS NULL
    AND rr.starts_on<=last_day AND (rr.ends_on IS NULL OR rr.ends_on>=first_day) ORDER BY rr.id FOR UPDATE LOOP
    PERFORM public.finance_materialize_recurrence(r,first_day,last_day);
  END LOOP;
  result := public.finance_management_month(_month,_page);
  SELECT coalesce(jsonb_agg(item.value || jsonb_build_object('category_id',m.category_id,'category_label',
    CASE WHEN c.id IS NOT NULL THEN concat_ws(' / ',p.name,c.name) END,
    'category_standard_parent',c.standard_parent,'recurrence_id',m.recurrence_id,'occurrence_on',m.occurrence_on,
    'receipt_prefix',aid::text||'/'||m.id::text) ORDER BY item.number),'[]'::jsonb) INTO enriched
  FROM jsonb_array_elements(result->'rows') WITH ORDINALITY AS item(value,number)
  JOIN public.professional_manual_movements m ON m.id=(item.value->>'id')::uuid AND m.account_id=aid
  LEFT JOIN public.professional_finance_categories c ON c.account_id=aid AND c.id=m.category_id
  LEFT JOIN public.professional_finance_categories p ON p.account_id=aid AND p.id=c.parent_id;
  RETURN jsonb_set(result,'{rows}',enriched);
END $$;

INSERT INTO storage.buckets(id,name,public,file_size_limit,allowed_mime_types) VALUES
 ('finance-movement-receipts','finance-movement-receipts',false,10485760,ARRAY['application/pdf','image/jpeg','image/png'])
ON CONFLICT (id) DO UPDATE SET public=false,file_size_limit=EXCLUDED.file_size_limit,allowed_mime_types=EXCLUDED.allowed_mime_types;
CREATE OR REPLACE FUNCTION public.finance_receipt_access(_name text,_write boolean) RETURNS boolean
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE aid uuid := public.current_account_id(); parts text[] := string_to_array(_name,'/'); mid uuid;
BEGIN
  IF NOT coalesce(public.can_manage_professional_finance(aid),false) OR array_length(parts,1) IS DISTINCT FROM 3
     OR parts[1] IS DISTINCT FROM aid::text OR parts[2] !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
     OR parts[3] !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}--[a-zA-Z0-9._-]{1,100}$' THEN RETURN false; END IF;
  mid := parts[2]::uuid;
  RETURN EXISTS (SELECT 1 FROM public.professional_manual_movements m WHERE m.account_id=aid AND m.id=mid AND (NOT _write OR m.voided_at IS NULL));
END $$;
DROP POLICY IF EXISTS finance_receipt_read ON storage.objects;
CREATE POLICY finance_receipt_read ON storage.objects FOR SELECT TO authenticated USING (bucket_id='finance-movement-receipts' AND public.finance_receipt_access(name,false));
DROP POLICY IF EXISTS finance_receipt_upload ON storage.objects;
CREATE POLICY finance_receipt_upload ON storage.objects FOR INSERT TO authenticated WITH CHECK (bucket_id='finance-movement-receipts' AND public.finance_receipt_access(name,true));
REVOKE ALL ON FUNCTION public.finance_standard_category(text,text),public.finance_resolve_category(uuid,text,text,uuid),public.finance_materialize_recurrence(public.professional_finance_recurrences,date,date),public.finance_manual_action(jsonb),public.finance_create_category(jsonb),public.finance_recurrence_action(jsonb),public.finance_organization(),public.finance_organized_month(date,integer),public.finance_receipt_access(text,boolean) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.finance_manual_action(jsonb),public.finance_create_category(jsonb),public.finance_recurrence_action(jsonb),public.finance_organization(),public.finance_organized_month(date,integer),public.finance_receipt_access(text,boolean) TO authenticated;
