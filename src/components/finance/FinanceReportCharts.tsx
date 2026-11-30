import { Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { EXPENSE_TYPES, monthlyResult } from "@/lib/finance-management";
import { reportBreakdown, reportMonth, type FinanceReport, type ReportRow } from "@/lib/finance-report";
import { currency } from "@/lib/finance-rules";

export function FinanceReportCharts({ report }: { report: FinanceReport }) {
  const series = report.history.map(({ month, totals }) => ({ month: reportMonth(month), received: totals.received, operating: totals.operating, ...monthlyResult(totals) }));
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <Trend title="Receitas recebidas × despesas pagas" data={series} keys={["received", "operating"]} labels={["Receitas recebidas", "Despesas operacionais pagas"]} />
      <Trend title="Evolução do resultado" data={series} keys={["operational", "afterInvestments"]} labels={["Resultado operacional", "Após investimentos"]} />
      <Distribution title="Distribuição das despesas pagas" rows={report.rows} metric="operating" group={(row) => row.category} />
      <Distribution title="Investimentos profissionais pagos" rows={report.rows} metric="investment" group={(row) => row.category} />
      <Distribution title="Despesas fixas × variáveis × eventuais" rows={report.rows} metric="operating" group={(row) => row.expense_type ? EXPENSE_TYPES[row.expense_type] : "Não informado"} />
    </div>
  );
}

const empty = "Sem valores neste recorte. Registre e confirme movimentações para acompanhar a evolução.";

type Point = { month: string; received: number; operating: number; operational: number; afterInvestments: number };
type SeriesKey = Exclude<keyof Point, "month">;
const compact = new Intl.NumberFormat("pt-BR", { notation: "compact", maximumFractionDigits: 1 });

function Trend({ title, data, keys, labels }: { title: string; data: Point[]; keys: [SeriesKey, SeriesKey]; labels: [string, string] }) {
  return (
    <section className="min-w-0 rounded-xl border bg-card p-4">
      <h4 className="text-sm font-semibold">{title}</h4>
      {data.some((point) => keys.some((key) => point[key] !== 0)) ? (
        <>
          <div className="mt-3 h-56" aria-hidden="true">
            <ResponsiveContainer width="100%" height="100%" minWidth={0}>
              <BarChart data={data} margin={{ top: 6, right: 4, bottom: 2, left: 2 }} barGap={2}>
                <CartesianGrid vertical={false} stroke="var(--border)" />
                <XAxis dataKey="month" tick={{ fontSize: 10, fill: "var(--muted-foreground)" }} tickLine={false} axisLine={false} />
                <YAxis tickFormatter={(value: number) => compact.format(value / 100)} tick={{ fontSize: 10, fill: "var(--muted-foreground)" }} width={38} tickLine={false} axisLine={false} />
                <Tooltip formatter={(value) => currency(Number(value))} contentStyle={{ backgroundColor: "var(--popover)", borderColor: "var(--border)", color: "var(--popover-foreground)" }} itemStyle={{ color: "var(--popover-foreground)" }} />
                <Legend wrapperStyle={{ fontSize: 12 }} />
                <Bar dataKey={keys[0]} name={labels[0]} fill="var(--primary)" isAnimationActive={false} />
                <Bar dataKey={keys[1]} name={labels[1]} fill="var(--accent)" isAnimationActive={false} />
              </BarChart>
            </ResponsiveContainer>
          </div>
          <details className="mt-2 text-xs">
            <summary className="cursor-pointer font-medium">Ver valores por mês</summary>
            <table className="mt-2 w-full text-left">
              <thead><tr><th>Mês</th><th>{labels[0]}</th><th>{labels[1]}</th></tr></thead>
              <tbody>{data.map((point) => <tr key={point.month} className="border-t"><th scope="row" className="py-1 font-medium">{point.month}</th><td>{currency(point[keys[0]])}</td><td>{currency(point[keys[1]])}</td></tr>)}</tbody>
            </table>
          </details>
        </>
      ) : <p className="mt-3 text-sm text-muted-foreground">{empty}</p>}
    </section>
  );
}

const share = new Intl.NumberFormat("pt-BR", { style: "percent", maximumFractionDigits: 1 });
function Distribution({ title, rows, metric, group }: { title: string; rows: ReportRow[]; metric: "operating" | "investment"; group: (row: ReportRow) => string }) {
  const groups = reportBreakdown(rows, [metric], group);
  const total = groups.reduce((sum, item) => sum + item.values[0], 0);
  return (
    <section className="min-w-0 rounded-xl border bg-card p-4">
      <h4 className="text-sm font-semibold">{title}</h4>
      {total > 0 ? <ul className="mt-3 max-h-64 space-y-3 overflow-y-auto">
        {groups.map(({ label, values: [amount] }) => (
          <li key={label}>
            <div className="flex flex-wrap justify-between gap-x-2 text-xs"><span className="break-words">{label}</span><span className="font-medium tabular-nums">{currency(amount)} · {share.format(amount / total)}</span></div>
            <div className="mt-1 h-2 overflow-hidden rounded-full bg-muted" aria-hidden="true"><div className="h-full rounded-full bg-primary" style={{ width: `${(amount / total) * 100}%` }} /></div>
          </li>
        ))}
      </ul> : <p className="mt-3 text-sm text-muted-foreground">{empty}</p>}
    </section>
  );
}
