import { useState } from "react";
import { ArrowDownLeft, ArrowUpRight, ChevronLeft, ChevronRight, Plus } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { useFinanceMonth, useManualMovementAction } from "@/lib/data/finance-management";
import {
  EXPENSE_TYPES, MOVEMENT_KINDS, PAYMENT_METHODS,
  monthlyResult, monthlyVariation, type Movement, type MovementKind,
} from "@/lib/finance-management";
import { movementCategoryLabel } from "@/lib/finance-organization";
import { currency } from "@/lib/finance-rules";
import { MovementDialog } from "./MovementDialog";
import { FinanceOrganizationDialog, type OrganizationMode } from "./FinanceOrganizationDialog";

const dateLabel = (date: string) => date.split("-").reverse().join("/");
const percent = new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 1, signDisplay: "exceptZero" });

export function FinanceMonthPanel({ month, onMonthChange }: { month: string; onMonthChange: (month: string) => void }) {
  const [page, setPage] = useState(1);
  const [selection, setSelection] = useState<{ kind: MovementKind; movement?: Movement }>();
  const [organization, setOrganization] = useState<OrganizationMode>();
  const report = useFinanceMonth(month, page);
  const action = useManualMovementAction();
  const current = report.data?.current;
  const previous = report.data?.previous;
  const result = current && monthlyResult(current);
  const prevResult = previous && monthlyResult(previous);

  async function remove(row: Movement) {
    if (!window.confirm(`Excluir “${row.description}” dos totais? O histórico será preservado.`)) return;
    try {
      await action.mutateAsync({ action: "void", id: row.id, updated_at: row.updated_at });
      if (page > 1 && report.data?.rows.length === 1) setPage(page - 1);
      toast.success("Movimentação excluída dos totais.");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Não foi possível excluir.");
    }
  }

  return (
    <div className="space-y-6">
      <section className="rounded-2xl border bg-card p-4 shadow-soft sm:p-6" aria-labelledby="finance-month-title">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h2 id="finance-month-title" className="font-display text-lg font-semibold">Mapa financeiro mensal</h2>
            <p className="mt-1 text-sm text-muted-foreground">Veja o que está previsto e o que já entrou ou saiu.</p>
          </div>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button><Plus className="size-4" /> Adicionar movimentação</Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem onSelect={() => setSelection({ kind: "income" })}>Receita</DropdownMenuItem>
              <DropdownMenuItem onSelect={() => setSelection({ kind: "operating" })}>Despesa</DropdownMenuItem>
              <DropdownMenuItem onSelect={() => setSelection({ kind: "investment" })}>Investimento</DropdownMenuItem>
              <DropdownMenuItem onSelect={() => setSelection({ kind: "withdrawal" })}>Retirada pessoal</DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
          <label className="grid w-fit max-w-full gap-1 text-sm font-medium">
            Mês e ano de referência
            <Input type="month" value={month} min="1900-01" max="2199-12" onChange={(event) => {
              if (/^(19|20|21)\d{2}-(0[1-9]|1[0-2])$/.test(event.target.value)) {
                onMonthChange(event.target.value);
                setPage(1);
              }
            }} />
          </label>
        </div>
        {report.isPending ? <p role="status" className="mt-5 text-sm text-muted-foreground">Carregando valores…</p> : report.error ? (
          <div className="mt-5 space-y-2">
            <p role="alert" className="text-sm text-destructive">{report.error.message}</p>
            <Button variant="outline" onClick={() => report.refetch()}>Tentar novamente</Button>
          </div>
        ) : current && previous && result && prevResult ? (
          <>
            <div className="mt-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <Metric label="Receita prevista" cents={current.expected} detail="Pela data prevista ou vencimento" />
              <Metric label="Receita recebida" cents={current.received} detail="Somente recebimentos confirmados" change={monthlyVariation(current.received, previous.received)} />
              <Metric label="Valores a receber" cents={current.receivable} detail="Saldo em aberto referente ao mês" />
              <Metric label="Despesas do mês" cents={current.operating} detail="Despesas operacionais pagas" change={monthlyVariation(current.operating, previous.operating)} />
              <Metric label="Investimentos do mês" cents={current.investment} detail="Investimentos pagos" />
              <Metric label="Resultado operacional" cents={result.operational} detail="Recebido menos despesas operacionais" change={monthlyVariation(result.operational, prevResult.operational)} />
              <Metric label="Resultado após investimentos" cents={result.afterInvestments} detail="Resultado operacional menos investimentos" change={monthlyVariation(result.afterInvestments, prevResult.afterInvestments)} emphasis />
              <Metric label="Resultado após retiradas" cents={result.afterWithdrawals} detail="Resultado após investimentos menos retiradas pagas" />
            </div>
            <div className="mt-4 flex flex-wrap gap-x-5 gap-y-2 border-t pt-4 text-sm">
              <span>Saídas pendentes: <strong>{currency(current.pending_outflow)}</strong></span>
              <span>Retiradas pagas: <strong>{currency(current.withdrawal)}</strong></span>
              <span>Impostos pagos: <strong>{currency(current.tax)}</strong></span>
              <span>Outras saídas pagas: <strong>{currency(current.other)}</strong></span>
            </div>
            <p className="mt-3 text-xs text-muted-foreground">Recebimentos e pagamentos entram no mês da data informada para a entrada ou saída, mesmo se confirmados depois. Os saldos em aberto refletem a situação atual, não um fechamento do mês passado. Retiradas, impostos e outras saídas são mostrados à parte e não compõem o resultado operacional.</p>
          </>
        ) : null}
      </section>
      <section className="rounded-2xl border bg-card p-4 sm:p-6" aria-labelledby="manual-finance-title">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 id="manual-finance-title" className="font-display text-lg font-semibold">Movimentações manuais</h2>
            <p className="mt-1 text-sm text-muted-foreground">Lançamentos avulsos e recorrentes. Valores da agenda e de pacotes continuam nas outras abas.</p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" onClick={() => setOrganization("categories")}>Categorias financeiras</Button>
            <Button variant="outline" onClick={() => setOrganization("recurrences")}>Despesas recorrentes</Button>
            <Button variant="outline" onClick={() => setSelection({ kind: "operating" })}><Plus className="size-4" /> Adicionar despesa</Button>
          </div>
        </div>
        {report.data && (report.data.rows.length ? (
          <ul className="mt-4 divide-y border-y">
            {report.data.rows.map((row) => (
              <li key={row.id} className="flex flex-wrap items-center gap-3 py-3 sm:gap-4">
                <div className="flex size-9 shrink-0 items-center justify-center rounded-full bg-secondary/40 text-primary" aria-hidden="true">
                  {row.kind === "income" ? <ArrowDownLeft className="size-4" /> : <ArrowUpRight className="size-4" />}
                </div>
                <div className="min-w-0 flex-1 basis-40">
                  <p className="break-words text-sm font-semibold">{row.description}</p>
                  <p className="text-xs text-muted-foreground">{dateLabel(row.reference_on)} · {MOVEMENT_KINDS[row.kind]} · {movementCategoryLabel(row)}{row.expense_type ? ` · ${EXPENSE_TYPES[row.expense_type]}` : ""}{row.recurrence_id ? " · Recorrência" : ""}</p>
                </div>
                <div className="min-w-24 text-right text-sm">
                  <p className="font-semibold tabular-nums">{currency(row.amount_cents)}</p>
                  <p className="text-xs text-muted-foreground">{row.paid_on ? (row.kind === "income" ? "Recebido" : "Pago") : "Pendente"}{row.method ? ` · ${PAYMENT_METHODS[row.method]}` : ""}</p>
                </div>
                <div className="flex flex-wrap gap-1">
                  <Button size="sm" variant="outline" onClick={() => setSelection({ kind: row.kind, movement: row })}>Detalhes</Button>
                  <Button size="sm" variant="ghost" disabled={action.isPending} onClick={() => remove(row)}>Excluir</Button>
                </div>
              </li>
            ))}
          </ul>
        ) : <p className="py-8 text-center text-sm text-muted-foreground">Nenhuma movimentação manual nesta página. Adicione uma receita, despesa ou investimento para começar.</p>)}
        {(page > 1 || (report.data?.total ?? 0) > 20) && (
          <nav aria-label="Páginas das movimentações" className="mt-4 flex items-center justify-end gap-2 text-sm">
            <Button variant="outline" size="icon" aria-label="Página anterior" disabled={page === 1} onClick={() => setPage(page - 1)}><ChevronLeft className="size-4" /></Button>
            <span>{page}</span>
            <Button variant="outline" size="icon" aria-label="Próxima página" disabled={page * 20 >= (report.data?.total ?? 0)} onClick={() => setPage(page + 1)}><ChevronRight className="size-4" /></Button>
          </nav>
        )}
      </section>
      {selection && <MovementDialog {...selection} month={month} onClose={() => setSelection(undefined)} />}
      {organization && <FinanceOrganizationDialog mode={organization} onClose={() => setOrganization(undefined)} />}
    </div>
  );
}

function Metric({ label, cents, detail, change, emphasis }: { label: string; cents: number; detail: string; change?: number | null; emphasis?: boolean }) {
  return (
    <div className={emphasis ? "min-w-0 rounded-xl border bg-secondary/35 p-4" : "min-w-0 rounded-xl border p-4"}>
      <p className="text-sm font-medium">{label}</p>
      <p className="mt-1 break-words text-lg font-semibold tabular-nums">{currency(cents)}</p>
      <p className="mt-1 text-xs text-muted-foreground">{detail}</p>
      {typeof change === "number" && <p className="mt-2 text-xs font-medium">{percent.format(change)}% em relação ao mês anterior</p>}
    </div>
  );
}
