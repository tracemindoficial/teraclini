import { reportDate, reportExpense, reportMonth, reportPayment, reportReference, reportSource, REPORT_KINDS, REPORT_METRICS, REPORT_ORIGINS, REPORT_STATUSES, type ReportMetric, type ReportRow } from "./finance-report";
import { currency } from "./finance-rules";

// Standard PDF fonts: encode Portuguese accents with WinAnsi; escape PDF string delimiters.
const winAnsi = new Map(Array.from("€‚ƒ„…†‡ˆ‰Š‹ŒŽ‘’“”•–—˜™š›œžŸ").map((char, i) => [char, [128,130,131,132,133,134,135,136,137,138,139,140,142,145,146,147,148,149,150,151,152,153,154,155,156,158,159][i]]));
function pdfString(text: string) {
  return Array.from(text.replace(/\s/g, " ").normalize("NFC"), (char) => {
    const code = char.charCodeAt(0);
    if (code >= 32 && code <= 126) return /[()\\]/.test(char) ? `\\${char}` : char;
    const encoded = winAnsi.get(char) ?? (code >= 160 && code <= 255 ? code : 63);
    return `\\${encoded.toString(8).padStart(3, "0")}`;
  }).join("");
}

function wrap(text: string, max: number): string[] {
  const lines: string[] = [];
  let rest = Array.from(text.replace(/\s+/g, " ").trim());
  while (rest.length > max) {
    const space = rest.slice(0, max + 1).lastIndexOf(" ");
    const stop = space > 0 ? space : max;
    lines.push(rest.slice(0, stop).join(""));
    rest = rest.slice(stop);
    if (rest[0] === " ") rest.shift();
  }
  return [...lines, rest.join("")];
}

export function financeReportPdf(professional: string, month: string, summary: [string, number][], rows: ReportRow[], filtered: boolean, metric = "") {
  const pages: string[] = [];
  let y = 0;
  const line = (text: string, size = 10, bold = false) => {
    if (y < 55) {
      pages.push("");
      y = 800;
      if (pages.length > 1) line(`TeraClini · Relatório financeiro · ${reportMonth(month)}`, 10, true);
    }
    pages[pages.length - 1] += `BT /${bold ? "F2" : "F1"} ${size} Tf 42 ${y} Td (${pdfString(text)}) Tj ET\n`;
    y -= size + 5;
  };
  // Courier is 6 pt per character at 10 pt; 83 characters fit between the page margins.
  const paragraph = (text: string, bold = false) => wrap(text, 83).forEach((part) => line(part, 10, bold));
  line("TeraClini · Relatório financeiro", 19, true);
  paragraph(`Profissional: ${professional}`);
  paragraph(`Período: ${reportMonth(month)} · Valores em reais (BRL)`);
  y -= 10;
  line("Resumo do mês", 13, true);
  for (const [label, cents] of summary) paragraph(`${label}: ${currency(cents)}`);
  paragraph("Caixa pela data do pagamento. Saldos em aberto refletem a situação atual.");
  paragraph("Resultado operacional = recebido - despesas operacionais. Investimentos e retiradas são deduzidos separadamente; impostos e outras saídas são exibidos à parte.");
  y -= 12;
  line(filtered ? "Detalhamento filtrado" : "Detalhamento completo", 13, true);
  if (metric) paragraph(`Indicador: ${REPORT_METRICS[metric as ReportMetric]}`);
  if (!rows.length) paragraph("Nenhuma movimentação para exibir.");
  for (const row of rows) {
    y -= 6;
    paragraph(`${reportDate(reportReference(row, metric))} · ${row.description} · ${currency(row.amount_cents)}`, true);
    paragraph(`${REPORT_KINDS[row.kind]} · ${row.category} · ${REPORT_ORIGINS[row.origin]} / ${reportSource(row)}`);
    paragraph(`${REPORT_STATUSES[row.status]} · Forma: ${reportPayment(row)} · Tipo de despesa: ${reportExpense(row)}`);
    paragraph(`Referência original: ${reportDate(row.booked_on)} · Pagamento: ${reportDate(row.paid_on)}`);
    const amounts = (Object.entries(row.contributions) as [ReportMetric, number][]).filter(([, cents]) => cents > 0);
    paragraph(amounts.length ? amounts.map(([key, cents]) => `${REPORT_METRICS[key]}: ${currency(cents)}`).join(" · ") : "Sem impacto nos indicadores deste mês.");
  }

  const objects = ["<< /Type /Catalog /Pages 2 0 R >>", `<< /Type /Pages /Count ${pages.length} /Kids [${pages.map((_, i) => `${5 + i * 2} 0 R`).join(" ")}] >>`,
    "<< /Type /Font /Subtype /Type1 /BaseFont /Courier /Encoding /WinAnsiEncoding >>",
    "<< /Type /Font /Subtype /Type1 /BaseFont /Courier-Bold /Encoding /WinAnsiEncoding >>"];
  pages.forEach((content, i) => {
    const footer = `BT /F1 9 Tf 42 30 Td (TeraClini | ${i + 1}/${pages.length}) Tj ET\n`;
    objects.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ${6 + i * 2} 0 R >>`,
      `<< /Length ${content.length + footer.length} >>\nstream\n${content}${footer}endstream`);
  });
  let pdf = "%PDF-1.4\n";
  const offsets = objects.map((obj, i) => {
    const offset = pdf.length;
    pdf += `${i + 1} 0 obj\n${obj}\nendobj\n`;
    return offset;
  });
  const startXref = pdf.length;
  return `${pdf}xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.map((offset) => `${String(offset).padStart(10, "0")} 00000 n \n`).join("")}trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${startXref}\n%%EOF\n`;
}
