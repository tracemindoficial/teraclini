import { useMemo, useState, type ReactNode } from "react";
import { Download, FileText } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useFinanceReport, useFinanceReportMovement } from "@/lib/data/finance-management";
import { MovementDialog } from "./MovementDialog";
import { EXPENSE_TYPES, monthlyResult } from "@/lib/finance-management";
import {
  emptyReportFilters, filterReportRows, financeReportCsv, reportAmount, reportBreakdown, reportDate,
  reportExpense, reportMonth, reportPayment, reportReference, reportSource, REPORT_KINDS, REPORT_METRICS, REPORT_ORIGINS,
  REPORT_STATUSES, type ReportFilters, type ReportMetric, type ReportRow,
} from "@/lib/finance-report";
import { currency } from "@/lib/finance-rules";
import { FinanceReportCharts } from "./FinanceReportCharts";

const pageSize = 20;
const monthPattern = /^(19|20|21)\d{2}-(0[1-9]|1[0-2])$/;

export function FinanceReportPanel({ month, onMonthChange, clinicalExport }: { month: string; onMonthChange: (month: string) => void; clinicalExport: ReactNode }) {
  return (
    <section className="space-y-5 rounded-2xl border bg-card p-4 sm:p-6" aria-labelledby="report-title">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div><h2 id="report-title" className="font-display text-lg font-semibold">Relatório financeiro</h2>
          <p className="mt-1 text-sm text-muted-foreground">Confira os valores reais do mês e acompanhe sua evolução nos últimos seis meses.</p></div>
        <label className="grid gap-1 text-sm font-medium">Mês e ano de referência
          <Input type="month" min="1900-01" max="2199-12" value={month} onChange={(event) => {
            if (monthPattern.test(event.target.value)) onMonthChange(event.target.value);
          }} />
        </label>
      </header>
      <ReportContent key={month} month={month} />
      <details className="rounded-xl border p-3">
        <summary className="cursor-pointer text-sm font-medium">Consulta e exportação de recebimentos clínicos</summary>
        <div className="pt-4">{clinicalExport}</div>
      </details>
    </section>
  );
}

function ReportContent({ month }: { month: string }) {
  const query = useFinanceReport(month);
  const [filters, setFilters] = useState<ReportFilters>(emptyReportFilters);
  const [page, setPage] = useState(1);
  const [detail, setDetail] = useState<string>();
  const [editId, setEditId] = useState<string>();
  const movement = useFinanceReportMovement(editId);
  const [exporting, setExporting] = useState(false);
  const report = query.data;
  const filtered = Object.values(filters).some(Boolean);
  const rows = useMemo(() => filterReportRows(report?.rows ?? [], filters), [report, filters]);
  const totals = report?.history.find((item) => item.month === month)?.totals;
  function update(key: keyof ReportFilters, value: string) {
    setFilters((current) => ({ ...current, [key]: value }));
    setPage(1);
  }
  if (query.isPending) return <p role="status" className="text-sm text-muted-foreground">Carregando relatório financeiro…</p>;
  if (query.error || !report || !totals) return <div className="space-y-2"><p role="alert" className="text-sm text-destructive">Não foi possível carregar o relatório.</p><Button variant="outline" onClick={() => query.refetch()}>Tentar novamente</Button></div>;
  const result = monthlyResult(totals);
  const groups: { label: string; values: [string, number, ReportMetric?][] }[] = [
    { label: "Receitas", values: [[REPORT_METRICS.expected, totals.expected, "expected"], [REPORT_METRICS.received, totals.received, "received"], [REPORT_METRICS.receivable, totals.receivable, "receivable"]] },
    { label: "Despesas e investimentos", values: [[REPORT_METRICS.operating, totals.operating, "operating"], [REPORT_METRICS.pending_operating, totals.pending_operating, "pending_operating"], [REPORT_METRICS.investment, totals.investment, "investment"], [REPORT_METRICS.pending_outflow, totals.pending_outflow, "pending_outflow"]] },
    { label: "Resultado", values: [["Resultado operacional", result.operational], ["Resultado após investimentos", result.afterInvestments], [REPORT_METRICS.withdrawal, totals.withdrawal, "withdrawal"], ["Resultado após retiradas", result.afterWithdrawals]] },
    { label: "Outras saídas", values: [[REPORT_METRICS.tax, totals.tax, "tax"], [REPORT_METRICS.other, totals.other, "other"]] },
  ];
  const summary = groups.flatMap((group) => group.values.map(([label, amount]): [string, number] => [label, amount]));
  const categories = [...new Set(report.rows.map((row) => row.category))].sort((a, b) => a.localeCompare(b, "pt-BR"));
  const pages = Math.max(1, Math.ceil(rows.length / pageSize));
  const currentPage = Math.min(page, pages);
  const selected = report.rows.find((row) => `${row.source}:${row.id}` === detail);
  async function download(format: "pdf" | "csv", professional: string) {
    setExporting(true);
    try {
      const text = format === "pdf"
        ? (await import("@/lib/finance-report-pdf")).financeReportPdf(professional, month, summary, rows, filtered, filters.metric)
        : financeReportCsv(professional, month, summary, rows, filtered, filters.metric);
      const url = URL.createObjectURL(new Blob([text], { type: format === "pdf" ? "application/pdf" : "text/csv;charset=utf-8" }));
      const link = document.createElement("a");
      link.href = url;
      link.download = `relatorio-financeiro-${month}.${format}`;
      link.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 30_000);
    } catch {
      toast.error("Não foi possível exportar o relatório. Tente novamente.");
    } finally {
      setExporting(false);
    }
  }
  return (
    <>
      <section aria-labelledby="report-summary-title" className="space-y-3">
        <h3 id="report-summary-title" className="font-display font-semibold">Demonstrativo · {reportMonth(month)}</h3>
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          {groups.map(({ label, values }) => <section key={label} className="min-w-0 rounded-xl border bg-background/40 p-3">
            <h4 className="mb-2 text-sm font-semibold">{label}</h4>
            <dl className="divide-y text-sm">{values.map(([label, cents, metric]) => <div key={label} className="flex flex-wrap items-start justify-between gap-x-2 py-2">
              <dt className="text-muted-foreground">{metric && cents > 0 ? <a href="#report-movements" className="underline underline-offset-2" onClick={() => { setFilters({ ...emptyReportFilters, metric }); setPage(1); }}>{label}</a> : label}</dt>
              <dd className="font-semibold tabular-nums">{currency(cents)}</dd>
            </div>)}</dl>
          </section>)}
        </div>
        <p className="text-xs text-muted-foreground">O caixa segue a data do pagamento; previsto e a receber seguem o vencimento ou a data planejada. Saldos em aberto refletem a situação atual. O resultado operacional é o recebido menos despesas operacionais pagas. Investimentos e retiradas são deduzidos separadamente; impostos e outras saídas ficam à parte. As despesas operacionais pendentes já estão incluídas no total de saídas pendentes.</p>
      </section>
      <section className="space-y-3" aria-labelledby="breakdowns-title">
        <h3 id="breakdowns-title" className="font-display font-semibold">Receitas, despesas e investimentos em detalhe</h3>
        <div className="grid gap-3 lg:grid-cols-2">
          <Breakdown title="Receitas por categoria" rows={report.rows} metrics={["expected", "received", "receivable"]} group={(row) => row.category} />
          <Breakdown title="Receitas por tipo de atendimento" rows={report.rows} metrics={["expected", "received", "receivable"]} group={(row) => row.service} />
          <Breakdown title="Despesas por categoria" rows={report.rows} metrics={["operating", "pending_operating"]} group={(row) => row.category} />
          <Breakdown title="Despesas por tipo" rows={report.rows} metrics={["operating", "pending_operating"]} group={reportExpense} />
          <Breakdown title="Investimentos por categoria" rows={report.rows} metrics={["investment"]} group={(row) => row.category} />
        </div>
      </section>
      <section className="space-y-3" aria-labelledby="report-charts-title">
        <h3 id="report-charts-title" className="font-display font-semibold">Gráficos financeiros</h3>
        <p className="text-sm text-muted-foreground">Os gráficos de evolução mostram os seis meses até o mês selecionado. As distribuições mostram apenas o mês selecionado.</p>
        <FinanceReportCharts report={report} />
      </section>
      <section id="report-movements" className="scroll-mt-20 space-y-4 border-t pt-4" aria-labelledby="report-movements-title">
        <div className="flex flex-wrap justify-between gap-3">
          <div><h3 id="report-movements-title" className="font-display font-semibold">Movimentações do relatório</h3>
            <p className="text-sm text-muted-foreground">Os filtros afetam a listagem e o detalhamento exportado, não o resumo ou os gráficos.</p></div>
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" disabled={exporting} onClick={() => download("pdf", report.professional)}><FileText className="size-4" /> Baixar PDF</Button>
            <Button variant="outline" disabled={exporting} onClick={() => download("csv", report.professional)}><Download className="size-4" /> Baixar CSV</Button>
          </div>
        </div>
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <label className="grid gap-1 text-sm font-medium">Descrição<Input type="search" value={filters.search} onChange={(event) => update("search", event.target.value)} placeholder="Buscar movimentação" /></label>
          <Filter label="Categoria" value={filters.category} options={categories.map((category) => [category, category])} onChange={(value) => update("category", value)} />
          <Filter label="Classificação" value={filters.kind} options={[["all_income", "Todas as receitas"], ...Object.entries(REPORT_KINDS)]} onChange={(value) => update("kind", value)} />
          <Filter label="Situação" value={filters.status} options={[["open", "Em aberto (pendente ou parcial)"], ...Object.entries(REPORT_STATUSES)]} onChange={(value) => update("status", value)} />
          <Filter label="Origem" value={filters.origin} options={Object.entries(REPORT_ORIGINS)} onChange={(value) => update("origin", value)} />
          <Filter label="Tipo de despesa" value={filters.expense} options={Object.entries(EXPENSE_TYPES)} onChange={(value) => update("expense", value)} />
          <label className="grid gap-1 text-sm font-medium">Data inicial<Input type="date" value={filters.from} onChange={(event) => update("from", event.target.value)} /></label>
          <label className="grid gap-1 text-sm font-medium">Data final<Input type="date" value={filters.to} onChange={(event) => update("to", event.target.value)} /></label>
          <Filter label="Indicador" value={filters.metric} options={Object.entries(REPORT_METRICS)} onChange={(value) => update("metric", value)} />
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p aria-live="polite" className="text-sm text-muted-foreground">{rows.length} {rows.length === 1 ? "registro" : "registros"}. Cobranças e recebimentos são registros distintos e não devem ser somados entre si.</p>
          {filtered && <Button variant="ghost" size="sm" onClick={() => { setFilters(emptyReportFilters); setPage(1); }}>Limpar filtros</Button>}
        </div>
        {!rows.length ? <p className="rounded-xl border p-4 text-sm text-muted-foreground">{filtered ? "Nenhum registro corresponde aos filtros no mês selecionado." : "Nenhuma movimentação neste mês. Você pode adicionar receitas, despesas ou investimentos na Visão mensal."}</p> : (
          <div className="overflow-x-auto rounded-xl border">
            <table className="w-full text-left text-sm">
              <thead className="bg-muted/50 text-xs"><tr>{["Data", "Descrição e categoria", "Origem e classificação", "Situação e forma", filters.metric ? "Valor no indicador" : "Valor do registro", "Detalhes"].map((label) => <th scope="col" key={label} className="px-3 py-2">{label}</th>)}</tr></thead>
              <tbody>{rows.slice((currentPage - 1) * pageSize, currentPage * pageSize).map((row) => <tr key={`${row.source}:${row.id}`} className="border-t align-top">
                <td className="whitespace-nowrap px-3 py-3">{reportDate(reportReference(row, filters.metric))}</td>
                <td className="min-w-36 px-3 py-3"><p className="font-medium">{row.description}</p><p className="text-xs text-muted-foreground">{row.category}</p></td>
                <td className="min-w-32 px-3 py-3">{REPORT_ORIGINS[row.origin]} · {reportSource(row)}<p className="text-xs text-muted-foreground">{REPORT_KINDS[row.kind]}</p></td>
                <td className="min-w-28 px-3 py-3">{REPORT_STATUSES[row.status]}<p className="text-xs text-muted-foreground">{reportPayment(row)}</p></td>
                <td className="whitespace-nowrap px-3 py-3 text-right font-semibold tabular-nums">{currency(reportAmount(row, filters.metric))}</td>
                <td className="px-3 py-2"><Button size="sm" variant="ghost" onClick={() => setDetail(`${row.source}:${row.id}`)}>Ver detalhes</Button></td>
              </tr>)}</tbody>
            </table>
          </div>
        )}
        {pages > 1 && <nav aria-label="Páginas do relatório" className="flex flex-wrap items-center justify-end gap-2 text-sm">
          <Button size="sm" variant="outline" disabled={currentPage <= 1} onClick={() => setPage(currentPage - 1)}>Anterior</Button><span>{currentPage} de {pages}</span>
          <Button size="sm" variant="outline" disabled={currentPage >= pages} onClick={() => setPage(currentPage + 1)}>Próxima</Button>
        </nav>}
      </section>
      <Dialog open={!!selected} onOpenChange={(open) => { if (!open) setDetail(undefined); }}>
        {selected && <DialogContent className="max-h-[90dvh] overflow-y-auto">
          <DialogHeader><DialogTitle>Detalhes da movimentação</DialogTitle><DialogDescription className="break-words">{selected.description}</DialogDescription></DialogHeader>
          {selected.source === "movement" && <Button variant="outline" onClick={() => { setEditId(selected.id); setDetail(undefined); }}>Editar ou consultar comprovantes</Button>}
          <dl className="grid grid-cols-2 gap-2 text-sm">
            {[["Categoria", selected.category], ["Classificação", REPORT_KINDS[selected.kind]], ["Origem", `${REPORT_ORIGINS[selected.origin]} · ${reportSource(selected)}`], ["Situação", REPORT_STATUSES[selected.status]], ["Forma de pagamento", reportPayment(selected)], ["Tipo de despesa", reportExpense(selected)], ["Vencimento/compra", reportDate(selected.booked_on)], ["Pagamento", reportDate(selected.paid_on)], ["Tipo de atendimento", selected.service ?? "—"], ["Valor do registro", currency(selected.amount_cents)]].map(([label, value]) => <div key={label}><dt className="text-muted-foreground">{label}</dt><dd className="break-words font-medium">{value}</dd></div>)}
          </dl>
          <div className="border-t pt-3 text-sm"><p className="font-semibold">Impacto nos indicadores do mês</p>
            {Object.entries(selected.contributions).some(([, cents]) => cents > 0) ? <ul>{Object.entries(selected.contributions).filter(([, cents]) => cents > 0).map(([metric, cents]) => <li key={metric}>{REPORT_METRICS[metric as ReportMetric]}: {currency(cents)}</li>)}</ul> : <p className="text-muted-foreground">Sem impacto neste mês.</p>}
          </div>
        </DialogContent>}
      </Dialog>
      {editId && !movement.data && <Dialog open onOpenChange={(open) => { if (!open) setEditId(undefined); }}>
        <DialogContent>
          <DialogHeader><DialogTitle>Abrir movimentação manual</DialogTitle>
            <DialogDescription>{movement.isFetching ? "Carregando movimentação…" : "Não foi possível abrir este lançamento. Ele pode ter sido excluído."}</DialogDescription>
          </DialogHeader>
          {!movement.isFetching && <Button variant="outline" onClick={() => movement.refetch()}>Tentar novamente</Button>}
        </DialogContent>
      </Dialog>}
      {editId && movement.data && <MovementDialog key={editId} kind={movement.data.kind} month={month} movement={movement.data} onClose={() => setEditId(undefined)} />}
    </>
  );
}

function Filter({ label, value, options, onChange }: { label: string; value: string; options: [string, string][]; onChange: (value: string) => void }) {
  return <label className="grid min-w-0 gap-1 text-sm font-medium">{label}<select className="h-9 w-full rounded-md border border-input bg-background px-2 text-sm" value={value} onChange={(event) => onChange(event.target.value)}>
    <option value="">Todos</option>{options.map(([id, name]) => <option key={id} value={id}>{name}</option>)}
  </select></label>;
}

function Breakdown({ title, rows, metrics, group }: { title: string; rows: ReportRow[]; metrics: ReportMetric[]; group: (row: ReportRow) => string | null }) {
  const groups = reportBreakdown(rows, metrics, group);
  return <section className="min-w-0 rounded-xl border p-3"><h4 className="text-sm font-semibold">{title}</h4>
    {groups.length ? <div className="mt-2 max-h-64 overflow-auto"><table className="w-full text-xs">
      <thead><tr><th scope="col" className="p-1 text-left">Grupo</th>{metrics.map((metric) => <th scope="col" key={metric} className="p-1 text-right">{REPORT_METRICS[metric]}</th>)}</tr></thead>
      <tbody>{groups.map(({ label, values }) => <tr key={label} className="border-t"><th scope="row" className="p-1 text-left font-medium">{label}</th>{values.map((amount, i) => <td key={metrics[i]} className="whitespace-nowrap p-1 text-right tabular-nums">{currency(amount)}</td>)}</tr>)}</tbody>
    </table></div> : <p className="mt-2 text-xs text-muted-foreground">Sem lançamentos neste grupo.</p>}
  </section>;
}
