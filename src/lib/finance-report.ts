import { EXPENSE_TYPES, MOVEMENT_KINDS, PAYMENT_METHODS, type ExpenseType, type MonthTotals, type MovementKind, type PaymentMethod } from "./finance-management";
import { currency } from "./finance-rules";

export const REPORT_METRICS = {
  expected: "Receita prevista", received: "Receita recebida", receivable: "A receber",
  operating: "Despesas operacionais pagas", pending_operating: "Despesas operacionais pendentes",
  investment: "Investimentos pagos", withdrawal: "Retiradas pagas", tax: "Impostos pagos",
  other: "Outras saídas pagas", pending_outflow: "Saídas pendentes",
} as const;
export const REPORT_ORIGINS = { appointment: "Agenda", package: "Pacote", manual: "Manual", recurrence: "Recorrência", other: "Outra origem" } as const;
export const REPORT_STATUSES = { paid: "Pago/recebido", pending: "Pendente", partial: "Parcial", cancelled: "Cancelado" } as const;
export const REPORT_METHODS: Record<string, string> = { ...PAYMENT_METHODS, boleto: "Boleto", insurance: "Convênio" };
export const REPORT_KINDS = { ...MOVEMENT_KINDS, clinical: "Receita clínica" } as const;
export type ReportMetric = keyof typeof REPORT_METRICS;
export type ReportRow = {
  id: string;
  description: string;
  category: string;
  service: string | null;
  kind: MovementKind | "clinical";
  origin: keyof typeof REPORT_ORIGINS;
  source: "movement" | "title" | "receipt";
  status: keyof typeof REPORT_STATUSES;
  expense_type: ExpenseType | null;
  method: PaymentMethod | string | null;
  reference_on: string;
  booked_on: string | null;
  paid_on: string | null;
  amount_cents: number;
  contributions: Partial<Record<ReportMetric, number>>;
};
export type FinanceReport = {
  professional: string;
  rows: ReportRow[];
  history: { month: string; totals: MonthTotals & { pending_operating: number } }[];
};
export type ReportFilters = {
  search: string;
  category: string;
  kind: string;
  status: string;
  origin: string;
  expense: string;
  from: string;
  to: string;
  metric: string;
};
export const emptyReportFilters: ReportFilters = { search: "", category: "", kind: "", status: "", origin: "", expense: "", from: "", to: "", metric: "" };
export const reportDate = (value: string | null) => value ? value.split("-").reverse().join("/") : "—";
export const reportMonth = (value: string) => value.split("-").reverse().join("/");
export const reportSource = (row: ReportRow) => row.source === "title" ? "Cobrança" : row.source === "receipt" ? "Recebimento" : "Lançamento";
const normalize = (value: string) => value.trim().normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

const bookedMetrics = new Set<string>(["expected", "receivable", "pending_operating", "pending_outflow"]);

export function reportReference(row: ReportRow, metric: string) {
  if (!metric) return row.reference_on;
  return (bookedMetrics.has(metric) ? row.booked_on : row.paid_on) ?? row.reference_on;
}

export function filterReportRows(rows: ReportRow[], filters: ReportFilters) {
  const term = normalize(filters.search);
  return rows.filter((row) => {
    const date = reportReference(row, filters.metric);
    return (!term || normalize(row.description).includes(term))
      && (!filters.from || date >= filters.from) && (!filters.to || date <= filters.to)
      && (!filters.kind || (filters.kind === "all_income" ? row.kind === "income" || row.kind === "clinical" : row.kind === filters.kind))
      && (!filters.category || row.category === filters.category) && (!filters.origin || row.origin === filters.origin)
      && (!filters.status || (filters.status === "open" ? row.status === "pending" || row.status === "partial" : row.status === filters.status))
      && (!filters.expense || row.expense_type === filters.expense)
      && (!filters.metric || (row.contributions[filters.metric as ReportMetric] ?? 0) > 0);
  });
}

export function reportBreakdown(rows: ReportRow[], metrics: ReportMetric[], group: (row: ReportRow) => string | null) {
  const groups = new Map<string, number[]>();
  for (const row of rows) {
    const key = group(row);
    const values = metrics.map((metric) => row.contributions[metric] ?? 0);
    if (key == null || !values.some(Boolean)) continue;
    const previous = groups.get(key) ?? metrics.map(() => 0);
    groups.set(key, previous.map((value, i) => value + values[i]));
  }
  return [...groups].map(([label, values]) => ({ label, values })).sort((a, b) => b.values.reduce((s, v) => s + v, 0) - a.values.reduce((s, v) => s + v, 0) || a.label.localeCompare(b.label, "pt-BR"));
}

export const reportAmount = (row: ReportRow, metric: string) => metric ? row.contributions[metric as ReportMetric] ?? 0 : row.amount_cents;
export const reportPayment = (row: ReportRow) => row.method ? REPORT_METHODS[row.method] ?? "Outra forma" : "—";
export const reportExpense = (row: ReportRow) => row.expense_type ? EXPENSE_TYPES[row.expense_type] : "—";
export const reportColumns = ["Data de referência", "Descrição", "Categoria", "Classificação", "Origem", "Registro", "Situação", "Forma de pagamento", "Tipo de despesa", "Data de compra/vencimento", "Data de pagamento", "Valor", ...Object.values(REPORT_METRICS)];
export function reportCells(row: ReportRow, amount: (cents: number) => string = currency, metric = "") {
  return [reportDate(reportReference(row, metric)), row.description, row.category, REPORT_KINDS[row.kind], REPORT_ORIGINS[row.origin], reportSource(row), REPORT_STATUSES[row.status], reportPayment(row), reportExpense(row), reportDate(row.booked_on), reportDate(row.paid_on), amount(row.amount_cents), ...Object.keys(REPORT_METRICS).map((key) => amount(row.contributions[key as ReportMetric] ?? 0))];
}

export function spreadsheetCell(value: string) {
  const safe = /^\s*[=+\-@\t\r\n]/.test(value) ? `'${value}` : value;
  return `"${safe.replace(/"/g, '""')}"`;
}

export function financeReportCsv(professional: string, month: string, summary: [string, number][], rows: ReportRow[], filtered: boolean, metric = "") {
  const decimal = (cents: number) => (cents / 100).toFixed(2).replace(".", ",");
  const numericCell = (value: string) => `"${value}"`;
  const detailTitle = filtered ? "Detalhamento filtrado (R$)" : "Detalhamento completo (R$)";
  const lines = [
    ["Relatório financeiro", reportMonth(month)].map(spreadsheetCell),
    ["Profissional", professional].map(spreadsheetCell), [], ["Resumo mensal (R$)", "Valor"].map(spreadsheetCell),
    ...summary.map(([label, cents]) => [spreadsheetCell(label), numericCell(decimal(cents))]), [],
    [detailTitle, ...(metric ? [REPORT_METRICS[metric as ReportMetric]] : [])].map(spreadsheetCell),
    reportColumns.map(spreadsheetCell),
    ...rows.map((row) => reportCells(row, decimal, metric).map((cell, index) => index >= 11 ? numericCell(cell) : spreadsheetCell(cell))),
  ];
  return `\uFEFF${lines.map((line) => line.join(";")).join("\r\n")}`;
}
