import { useRef, useState, type FormEvent } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { useFinanceOrganization, useFinanceOrganizationAction } from "@/lib/data/finance-management";
import { EXPENSE_CATEGORIES, INCOME_CATEGORIES, PAYMENT_METHODS, financeToday, parseMovementCents } from "@/lib/finance-management";
import { RECURRENCE_INTERVALS, categoryOptions, categorySelection, type CategoryDirection, type FinanceCategory, type FinanceRecurrence } from "@/lib/finance-organization";
import { currency } from "@/lib/finance-rules";
import { CategoryField, financeSelectClass } from "./CategoryField";

const dateLabel = (date: string) => date.split("-").reverse().join("/");
const errorMessage = (error: unknown) => error instanceof Error ? error.message : "Não foi possível salvar.";
const field = "grid min-w-0 gap-1.5 text-sm font-medium";
export type OrganizationMode = "categories" | "recurrences";

export function FinanceOrganizationDialog({ mode, onClose }: { mode: OrganizationMode; onClose: () => void }) {
  const query = useFinanceOrganization();
  const action = useFinanceOrganizationAction();
  const [editor, setEditor] = useState<FinanceRecurrence | "new" | null>(null);
  const categories = query.data?.categories ?? [];
  const options = categoryOptions("expense", categories);
  const isCategories = mode === "categories";

  async function stop(row: FinanceRecurrence) {
    if (!window.confirm("Encerrar esta recorrência? As ocorrências pendentes a partir de hoje sairão da lista, exceto as editadas individualmente.")) return;
    try {
      await action.mutateAsync({ rpc: "finance_recurrence_action", payload: { action: "stop", id: row.id, updated_at: row.updated_at } });
      toast.success("Recorrência encerrada.");
    } catch (error) { toast.error(errorMessage(error)); }
  }

  return <Dialog open onOpenChange={(open) => { if (!open && !action.isPending) onClose(); }}>
    <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-2xl">
      <DialogHeader>
        <DialogTitle>{isCategories ? "Categorias financeiras" : "Despesas recorrentes"}</DialogTitle>
        <DialogDescription>{isCategories ? "Crie categorias e subcategorias para organizar suas movimentações." : "As ocorrências são geradas como despesas fixas pendentes. Para confirmar o pagamento, abra Detalhes na lista de movimentações."}</DialogDescription>
      </DialogHeader>
      {query.isPending ? <p role="status" className="text-sm text-muted-foreground">Carregando…</p> : query.error ? (
        <div className="space-y-2"><p role="alert" className="text-sm text-destructive">{query.error.message}</p><Button variant="outline" onClick={() => query.refetch()}>Tentar novamente</Button></div>
      ) : isCategories ? <Categories categories={categories} /> : editor ? (
        <RecurrenceForm key={editor === "new" ? "new" : editor.id} row={editor === "new" ? undefined : editor}
          categories={categories} usage={query.data?.usage ?? {}} onClose={() => setEditor(null)} />
      ) : <div className="space-y-4">
        <div className="flex justify-end"><Button onClick={() => setEditor("new")}>Nova despesa recorrente</Button></div>
        {query.data?.recurrences.length ? <ul className="divide-y rounded-lg border">
          {query.data.recurrences.map((row) => <li key={row.id} className="flex flex-wrap items-start justify-between gap-2 p-3 text-sm">
            <div className="min-w-0 flex-1 basis-48">
              <p className="break-words font-semibold">{row.description} · {currency(row.amount_cents)}</p>
              <p className="text-muted-foreground">{RECURRENCE_INTERVALS[row.interval_months]} · {options.find((option) => option.value === (row.category_id ?? row.category))?.label}</p>
              <p className="text-xs text-muted-foreground">De {dateLabel(row.starts_on)}{row.ends_on && ` até ${dateLabel(row.ends_on)}`}{row.stopped_at ? " · Encerrada" : ""}</p>
            </div>
            {!row.stopped_at && <div className="flex flex-wrap gap-1">
              <Button size="sm" variant="outline" disabled={action.isPending} onClick={() => setEditor(row)}>Editar próximos</Button>
              <Button size="sm" variant="ghost" disabled={action.isPending} onClick={() => void stop(row)}>Encerrar</Button>
            </div>}
          </li>)}
        </ul> : <p className="rounded-lg border p-4 text-sm text-muted-foreground">Nenhuma despesa recorrente. Cadastre um gasto regular, como aluguel ou internet.</p>}
      </div>}
    </DialogContent>
  </Dialog>;
}

function Categories({ categories }: { categories: FinanceCategory[] }) {
  const action = useFinanceOrganizationAction();
  const [direction, setDirection] = useState<CategoryDirection>("expense");
  const [parent, setParent] = useState("");
  const [name, setName] = useState("");
  const [error, setError] = useState("");
  const standard = direction === "income" ? INCOME_CATEGORIES : EXPENSE_CATEGORIES;
  const own = categories.filter((item) => item.direction === direction);
  const roots = own.filter((item) => !item.parent_id && !item.standard_parent);
  const options = categoryOptions(direction, categories);
  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (action.isPending) return;
    setError("");
    if (!name.trim()) return setError("Informe o nome da categoria.");
    try {
      await action.mutateAsync({ rpc: "finance_create_category", payload: { direction, name: name.trim(),
        parent_id: parent.startsWith("custom:") ? parent.slice(7) : null,
        standard_parent: parent.startsWith("standard:") ? parent.slice(9) : null } });
      setName("");
      toast.success(parent ? "Subcategoria criada." : "Categoria criada.");
    } catch (failure) { setError(errorMessage(failure)); }
  }
  return <div className="space-y-4">
    <form onSubmit={save}><fieldset disabled={action.isPending} className="grid gap-3 sm:grid-cols-2">
      <label className={field}>Tipo de categoria<select className={financeSelectClass} value={direction} onChange={(event) => { setDirection(event.target.value as CategoryDirection); setParent(""); setError(""); }}>
        <option value="expense">Despesas e outras saídas</option><option value="income">Receitas</option>
      </select></label>
      <label className={field}>Categoria principal (opcional)<select className={financeSelectClass} value={parent} onChange={(event) => setParent(event.target.value)}>
        <option value="">Nenhuma — criar categoria principal</option>
        <optgroup label="Categorias padrão">{Object.entries(standard).map(([value, label]) => <option key={value} value={`standard:${value}`}>{label}</option>)}</optgroup>
        {roots.length > 0 && <optgroup label="Categorias da sua conta">{roots.map((item) => <option key={item.id} value={`custom:${item.id}`}>{item.name}</option>)}</optgroup>}
      </select></label>
      <label className={field}>{parent ? "Nome da subcategoria" : "Nome da categoria"}<Input required maxLength={80} value={name} onChange={(event) => setName(event.target.value)} /></label>
      <div className="flex items-end justify-end"><Button type="submit">{action.isPending ? "Criando…" : parent ? "Criar subcategoria" : "Criar categoria"}</Button></div>
      {error && <p role="alert" className="text-sm text-destructive sm:col-span-2">{error}</p>}
    </fieldset></form>
    <div className="space-y-2 border-t pt-3">
      <h3 className="text-sm font-semibold">Categorias próprias</h3>
      {own.length ? <ul className="divide-y rounded-lg border">{own.map((item) => <li className="break-words p-2 text-sm" key={item.id}>{options.find((option) => option.value === item.id)?.label}</li>)}</ul>
        : <p className="text-sm text-muted-foreground">Nenhuma categoria própria para este tipo ainda.</p>}
    </div>
  </div>;
}

function RecurrenceForm({ row, categories, usage, onClose }: { row?: FinanceRecurrence; categories: FinanceCategory[]; usage: Record<string, number>; onClose: () => void }) {
  const action = useFinanceOrganizationAction();
  const [category, setCategory] = useState(row?.category_id ?? row?.category ?? "");
  const [start, setStart] = useState(row?.starts_on ?? financeToday());
  const [error, setError] = useState("");
  const requestId = useRef<string>("");

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (action.isPending) return;
    setError("");
    const data = new FormData(event.currentTarget);
    const value = (name: string) => String(data.get(name) ?? "").trim();
    const cents = parseMovementCents(value("amount"));
    if (cents === null || !value("description") || !category) return setError("Informe uma descrição, categoria e um valor maior que zero.");
    try {
      await action.mutateAsync({ rpc: "finance_recurrence_action", payload: {
        action: row ? "edit" : "create", id: row?.id ?? (requestId.current ||= crypto.randomUUID()), updated_at: row?.updated_at ?? null,
        description: value("description"), ...categorySelection(category), amount_cents: cents, method: value("method") || null,
        starts_on: start, ends_on: value("ends_on") || null, interval_months: row?.interval_months ?? Number(value("interval_months")),
      } });
      toast.success(row ? "Próximas ocorrências atualizadas." : "Despesa recorrente cadastrada.");
      onClose();
    } catch (failure) { setError(errorMessage(failure)); }
  }

  return <form onSubmit={save}><fieldset disabled={action.isPending} className="grid gap-4 sm:grid-cols-2">
    <label className={`${field} sm:col-span-2`}>Nome da despesa<Input name="description" required maxLength={160} defaultValue={row?.description} /></label>
    <CategoryField direction="expense" categories={categories} usage={usage} value={category} onChange={setCategory} />
    <label className={field}>Valor (R$)<Input name="amount" required inputMode="decimal" maxLength={11} placeholder="0,00" defaultValue={row && (row.amount_cents / 100).toFixed(2).replace(".", ",")} /></label>
    <label className={field}>Periodicidade<select name="interval_months" className={financeSelectClass} defaultValue={row?.interval_months ?? 1} disabled={!!row}>
      {Object.entries(RECURRENCE_INTERVALS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
    </select></label>
    <label className={field}>Primeiro vencimento<Input type="date" min="1900-01-01" max="2199-12-31" required disabled={!!row} value={start} onChange={(event) => setStart(event.target.value)} /></label>
    <label className={field}>Data final (opcional)<Input name="ends_on" type="date" min={start} max="2199-12-31" defaultValue={row?.ends_on ?? ""} /></label>
    <label className={field}>Forma de pagamento (opcional)<select name="method" className={financeSelectClass} defaultValue={row?.method ?? ""}>
      <option value="">Não informada</option>{Object.entries(PAYMENT_METHODS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
    </select></label>
    <p className="text-xs text-muted-foreground sm:col-span-2">{row ? "As mudanças valem a partir de hoje, apenas para ocorrências pendentes que não foram editadas individualmente. Para mudar a periodicidade ou o dia de vencimento, encerre esta regra e crie outra." : "O dia do primeiro vencimento será usado nos próximos períodos. Em meses mais curtos, vale o último dia do mês."}</p>
    {error && <p role="alert" className="text-sm text-destructive sm:col-span-2">{error}</p>}
    <div className="flex flex-wrap justify-end gap-2 sm:col-span-2"><Button type="button" variant="outline" onClick={onClose}>Voltar</Button><Button type="submit">{action.isPending ? "Salvando…" : row ? "Salvar próximos" : "Salvar recorrência"}</Button></div>
  </fieldset></form>;
}
