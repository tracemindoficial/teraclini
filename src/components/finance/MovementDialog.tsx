import { useRef, useState, type FormEvent, type ReactNode } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { useFinanceOrganization, useManualMovementAction } from "@/lib/data/finance-management";
import {
  EXPENSE_TYPES, MOVEMENT_KINDS, PAYMENT_METHODS,
  financeToday, parseMovementCents, type Movement, type MovementKind,
} from "@/lib/finance-management";
import { categorySelection, movementCategoryLabel } from "@/lib/finance-organization";
import { CategoryField, financeSelectClass } from "./CategoryField";
import { MovementReceipts } from "./MovementReceipts";

export function MovementDialog({ kind, month, movement, onClose }: {
  kind: MovementKind; month: string; movement?: Movement; onClose: () => void;
}) {
  const today = financeToday();
  const [classification, setClassification] = useState(kind);
  const [category, setCategory] = useState(movement?.category_id ?? movement?.category ?? "");
  const organization = useFinanceOrganization();
  const [status, setStatus] = useState(movement?.paid_on ? "paid" : "pending");
  const [booked, setBooked] = useState(movement?.booked_on ?? (today.startsWith(month) ? today : `${month}-01`));
  const [paid, setPaid] = useState(movement?.paid_on ?? "");
  const [formError, setFormError] = useState("");
  const requestId = useRef<string | null>(null);
  const action = useManualMovementAction();
  const income = kind === "income";

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (action.isPending) return;
    setFormError("");
    const form = new FormData(event.currentTarget);
    const value = (key: string) => String(form.get(key) ?? "").trim();
    const cents = parseMovementCents(value("amount"));
    if (cents === null) return setFormError("Informe um valor maior que zero, com até duas casas decimais.");
    if (!value("description") || !category) return setFormError("Informe a descrição e selecione uma categoria.");
    if (status === "paid" && (!paid || paid > today || !value("method"))) {
      return setFormError("Informe a data e a forma do pagamento ou recebimento. A data não pode estar no futuro.");
    }
    try {
      const id = movement?.id ?? (requestId.current ??= crypto.randomUUID());
      await action.mutateAsync({
        action: movement ? "edit" : "create", id, updated_at: movement?.updated_at ?? null,
        movement: {
          kind: classification, description: value("description"), ...categorySelection(category),
          amount_cents: cents, booked_on: booked, paid_on: status === "paid" ? paid : null,
          method: value("method") || null, expense_type: income ? null : value("expense_type"),
          establishment: income ? null : value("establishment"), notes: value("notes"),
        },
      });
      toast.success(movement ? "Movimentação atualizada." : "Movimentação registrada.");
      onClose();
    } catch (error) {
      setFormError(error instanceof Error ? error.message : "Não foi possível salvar.");
    }
  }

  return (
    <Dialog open onOpenChange={(open) => { if (!open && !action.isPending) onClose(); }}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>{movement ? "Consultar ou editar movimentação" : `Adicionar ${income ? "receita" : kind === "operating" ? "despesa" : kind === "investment" ? "investimento" : "retirada pessoal"}`}</DialogTitle>
          <DialogDescription>
            Lançamento manual. Não repita aqui valores de atendimentos ou pacotes já registrados pela agenda.
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={save}>
          <fieldset disabled={action.isPending} className="grid min-w-0 gap-4 sm:grid-cols-2">
            <Field label="Descrição" wide><Input name="description" defaultValue={movement?.description} maxLength={160} required /></Field>
            {!income && (
              <Field label="Classificação financeira">
                <Choice value={classification} onChange={(v) => setClassification(v as MovementKind)} options={Object.entries(MOVEMENT_KINDS).filter(([id]) => id !== "income")} />
              </Field>
            )}
            <CategoryField direction={income ? "income" : "expense"} categories={organization.data?.categories ?? []}
              usage={organization.data?.usage ?? {}} value={category} onChange={setCategory}
              fallback={movement && movementCategoryLabel(movement)} />
            {movement?.recurrence_id && <p className="text-xs text-muted-foreground sm:col-span-2">Esta movimentação veio de uma recorrência. As alterações aqui valem só para esta ocorrência.</p>}
            {organization.error && <p role="status" className="text-xs text-muted-foreground sm:col-span-2">Não foi possível carregar as categorias próprias e sugestões. As categorias padrão continuam disponíveis.</p>}
            <Field label="Valor (R$)"><Input name="amount" inputMode="decimal" placeholder="0,00" defaultValue={movement ? (movement.amount_cents / 100).toFixed(2).replace(".", ",") : ""} maxLength={11} required /></Field>
            <Field label={income ? "Data prevista da receita" : "Data da compra ou movimentação"}>
              <Input type="date" min="1900-01-01" max="2199-12-31" value={booked} onChange={(e) => setBooked(e.target.value)} required />
            </Field>
            <Field label="Situação">
              <Choice value={status} onChange={(v) => { setStatus(v); if (v === "paid" && !paid) setPaid(booked && booked <= today ? booked : today); }} options={[["pending", "Pendente"], ["paid", income ? "Recebido" : "Pago"]]} />
            </Field>
            {status === "paid" && <Field label={income ? "Data do recebimento" : "Data do pagamento"}><Input type="date" value={paid} min="1900-01-01" max={today} onChange={(e) => setPaid(e.target.value)} required /></Field>}
            <Field label={income ? "Forma de recebimento" : "Forma de pagamento"}>
              <Choice name="method" initial={movement?.method ?? ""} placeholder={status === "paid" ? "Selecione uma forma" : "Não informada"} required={status === "paid"} options={Object.entries(PAYMENT_METHODS)} />
            </Field>
            {!income && <>
              <Field label="Tipo de despesa"><Choice name="expense_type" initial={movement?.expense_type ?? "occasional"} options={Object.entries(EXPENSE_TYPES)} /></Field>
              <Field label="Local ou estabelecimento (opcional)"><Input name="establishment" maxLength={120} defaultValue={movement?.establishment ?? ""} /></Field>
            </>}
            <Field label="Observações (opcional)" wide><Textarea name="notes" maxLength={1000} defaultValue={movement?.notes ?? ""} /></Field>
            {formError && <p role="alert" className="text-sm text-destructive sm:col-span-2">{formError}</p>}
            <div className="flex flex-wrap justify-end gap-2 sm:col-span-2">
              <Button type="button" variant="outline" onClick={onClose}>Fechar</Button>
              <Button type="submit">{action.isPending ? "Salvando…" : "Salvar movimentação"}</Button>
            </div>
          </fieldset>
        </form>
        {movement?.receipt_prefix ? <MovementReceipts prefix={movement.receipt_prefix} /> : !movement && (
          <p className="mt-4 text-xs text-muted-foreground">Para anexar um comprovante, salve a movimentação e abra seus detalhes na lista.</p>
        )}
      </DialogContent>
    </Dialog>
  );
}

function Field({ label, children, wide }: { label: string; children: ReactNode; wide?: boolean }) {
  return <label className={wide ? "grid min-w-0 gap-1.5 text-sm font-medium sm:col-span-2" : "grid min-w-0 gap-1.5 text-sm font-medium"}>{label}{children}</label>;
}

function Choice({ name, initial, value, onChange, placeholder, required, options }: {
  name?: string; initial?: string; value?: string; onChange?: (v: string) => void;
  placeholder?: string; required?: boolean; options: [string, string][];
}) {
  return (
    <select name={name} defaultValue={initial} value={value} onChange={onChange ? (e) => onChange(e.target.value) : undefined} required={required}
      className={financeSelectClass}>
      {placeholder && <option value="">{placeholder}</option>}
      {options.map(([key, label]) => <option value={key} key={key}>{label}</option>)}
    </select>
  );
}
