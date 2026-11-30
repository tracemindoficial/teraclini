import { describe, expect, it } from "vitest";
import { monthlyResult } from "./finance-management";
import { emptyReportFilters, filterReportRows, financeReportCsv, reportAmount, reportBreakdown, type ReportRow } from "./finance-report";
import { financeReportPdf } from "./finance-report-pdf";

const base: ReportRow = {
  id: "base", description: "Sessão clínica", category: "Sessão avulsa", service: "Atendimento clínico",
  kind: "clinical", origin: "appointment", source: "title", status: "partial", expense_type: null,
  method: null, reference_on: "2026-11-09", booked_on: "2026-11-09", paid_on: null,
  amount_cents: 40000, contributions: { expected: 40000, receivable: 10000 },
};
const rows: ReportRow[] = [
  base,
  { ...base, id: "receipt", source: "receipt", status: "paid", amount_cents: 30000, paid_on: "2026-11-10", reference_on: "2026-11-10", method: "pix", contributions: { received: 30000 } },
  { ...base, id: "materials", source: "movement", origin: "manual", kind: "operating", status: "paid", category: "Materiais", description: "Material clínico", expense_type: "variable", amount_cents: 6000, contributions: { operating: 6000 } },
  { ...base, id: "rent", source: "movement", origin: "recurrence", kind: "operating", status: "pending", category: "Estrutura", expense_type: "fixed", amount_cents: 12000, contributions: { pending_operating: 12000, pending_outflow: 12000 } },
  { ...base, id: "course", source: "movement", origin: "manual", kind: "investment", status: "paid", category: "Cursos", amount_cents: 8000, contributions: { investment: 8000 } },
];

describe("relatório financeiro", () => {
  it("separa cobrança, caixa e saldo, sem duplicar a receita parcial", () => {
    expect(reportBreakdown(rows, ["expected", "received", "receivable"], (row) => row.service)).toEqual([{ label: "Atendimento clínico", values: [40000, 30000, 10000] }]);
    expect(reportBreakdown(rows, ["operating", "pending_operating"], (row) => row.expense_type)).toEqual([{ label: "fixed", values: [0, 12000] }, { label: "variable", values: [6000, 0] }]);
    expect(monthlyResult({ expected: 40000, received: 30000, receivable: 10000, operating: 6000, investment: 8000, withdrawal: 1000, tax: 500, other: 100, pending_outflow: 12000 })).toEqual({ operational: 24000, afterInvestments: 16000, afterWithdrawals: 15000 });
  });
  it("combina filtros, incluindo situação parcial, data inclusiva e pesquisa sem acentos", () => {
    expect(filterReportRows(rows, { ...emptyReportFilters, status: "open", kind: "all_income", metric: "receivable" })).toEqual([base]);
    expect(filterReportRows(rows, { ...emptyReportFilters, search: " CLINICO ", expense: "variable" }).map(({ id }) => id)).toEqual(["materials"]);
    expect(filterReportRows(rows, { ...emptyReportFilters, origin: "appointment", from: "2026-11-10", to: "2026-11-10" }).map(({ id }) => id)).toEqual(["receipt"]);
    expect(reportAmount(base, "receivable")).toBe(10000);
  });
  it("filtra e exporta pela data do indicador quando previsão e caixa têm datas distintas", () => {
    const manual = { ...base, kind: "income", source: "movement", reference_on: "2026-11-10", paid_on: "2026-11-10", contributions: { expected: 40000, received: 40000 } } satisfies ReportRow;
    const dates = { ...emptyReportFilters, from: "2026-11-09", to: "2026-11-09" };
    expect(filterReportRows([manual], { ...dates, metric: "expected" })).toEqual([manual]);
    expect(filterReportRows([manual], { ...dates, metric: "received" })).toEqual([]);
    expect(financeReportCsv("Nome", "2026-11", [], [manual], true, "expected")).toContain('"09/11/2026";"Sessão clínica"');
  });
  it("exporta valores em reais e protege texto de fórmulas, aspas e separadores no CSV", () => {
    const output = financeReportCsv('=Nome "Teste"', "2026-11", [["Resultado", -1001]], [{ ...base, description: "+1;2" }], true);
    expect(output).toContain('"\'=Nome ""Teste"""');
    expect(output).toContain('"\'+1;2"');
    expect(output).toContain('"Resultado";"-10,01"');
    expect(output).toContain("Detalhamento filtrado");
  });
  it("gera PDF multipágina com texto escapado e referências que apontam aos objetos corretos", () => {
    const pdf = financeReportPdf("João (Teste)", "2026-11", [["Recebido", 30000]], Array.from({ length: 30 }, () => base), false);
    expect(pdf).toMatch(/^%PDF-1\.4/);
    expect(pdf).toContain("Jo\\343o \\(Teste\\)");
    expect(Number(pdf.match(/\/Count (\d+)/)?.[1])).toBeGreaterThan(1);
    const start = Number(pdf.match(/startxref\n(\d+)/)?.[1]);
    expect(pdf.slice(start)).toMatch(/^xref\n/);
    [...pdf.slice(start).matchAll(/^(\d{10}) 00000 n $/gm)].forEach((match, index) => {
      expect(pdf.slice(Number(match[1]))).toMatch(new RegExp(`^${index + 1} 0 obj`));
    });
  });
});
