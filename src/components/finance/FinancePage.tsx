import { useState } from "react";
import { Download } from "lucide-react";
import { toast } from "sonner";
import { AppShell } from "@/components/layout/AppShell";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectTrigger,
  SelectValue,
  SelectContent,
  SelectItem,
} from "@/components/ui/select";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  useFinance,
  useFinanceLookup,
  fetchFinance,
  type FinanceFilters,
} from "@/lib/data/finance";
import { currency, csvCell } from "@/lib/finance-rules";
import { FinanceLedger } from "./FinanceLedger";
import { FinanceMonthPanel } from "./FinanceMonthPanel";
import { FinanceReportPanel } from "./FinanceReportPanel";
import { financeToday } from "@/lib/finance-management";
import { METHODS, STATUS } from "./ReceiptDialog";
export function FinancePage() {
  const [tab, setTab] = useState("month");
  const [month, setMonth] = useState(() => financeToday().slice(0, 7));
  const [showClinicalReport, setShowClinicalReport] = useState(false);

  return (
    <AppShell title="Financeiro">
      <Tabs value={tab} onValueChange={setTab}>
        <TabsList className="mb-6 flex h-auto w-full flex-wrap justify-start gap-1 bg-transparent p-0">
          {[
            ["month", "Visão mensal"],
            ["summary", "Títulos"],
            ["receipts", "Recebimentos"],
            ["pending", "Pendentes"],
            ["packages", "Pacotes"],
            ["reports", "Relatório financeiro"],
          ].map(([value, label]) => (
            <TabsTrigger key={value} value={value} className="px-4 py-2">
              {label}
            </TabsTrigger>
          ))}
        </TabsList>
      </Tabs>
      {tab === "month" ? (
        <FinanceMonthPanel month={month} onMonthChange={setMonth} />
      ) : tab === "reports" ? (
        <FinanceReportPanel month={month} onMonthChange={setMonth} clinicalExport={
          showClinicalReport ? <ClinicalFinance tab="reports" /> : (
            <Button variant="outline" onClick={() => setShowClinicalReport(true)}>Abrir consulta de recebimentos</Button>
          )
        } />
      ) : <ClinicalFinance tab={tab} />}
    </AppShell>
  );
}

function ClinicalFinance({ tab }: { tab: string }) {
  const [filters, setFilters] = useState<FinanceFilters>({});
  const [patientSearch, setPatientSearch] = useState("");
  const [exporting, setExporting] = useState(false);
  const patients = useFinanceLookup("patients", patientSearch);
  const services = useFinanceLookup("services");
  const packages = useFinanceLookup("packages", patientSearch);
  const summary = useFinance({ ...filters });
  function update(key: string, value: string) {
    setFilters((f) => ({ ...f, [key]: value === "all" ? "" : value }));
  }
  async function download() {
    setExporting(true);
    try {
      const rows = [];
      let page = 1;
      let count = Infinity;
      while (rows.length < count) {
        const result = await fetchFinance({ ...filters, view: "receipts", page, page_size: 100 });
        count = result.total;
        rows.push(...result.rows);
        if (result.rows.length === 0) break;
        page++;
      }
      const text =
        "\uFEFF" +
        [
          ["Paciente", "Serviço", "Data", "Forma", "Situação", "Valor (R$)"],
          ...rows.map((r) => [
            r.patient_name,
            r.service_name_snapshot,
            r.received_on,
            METHODS[r.method ?? ""],
            STATUS[r.status],
            (r.amount_cents / 100).toFixed(2),
          ]),
        ]
          .map((r) => r.map(csvCell).join(";"))
          .join("\r\n");
      const url = URL.createObjectURL(new Blob([text], { type: "text/csv;charset=utf-8" }));
      const a = document.createElement("a");
      a.href = url;
      a.download = "recebimentos-teraclini.csv";
      a.click();
      URL.revokeObjectURL(url);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Falha ao exportar.");
    } finally {
      setExporting(false);
    }
  }
  const s = summary.data?.summary;
  return (
    <>
      {tab === "reports" && (
        <Button variant="outline" onClick={download} disabled={exporting} className="mb-4 gap-2">
          <Download className="size-4" />
          {exporting ? "Exportando…" : "Exportar CSV de recebimentos"}
        </Button>
      )}
      <section className="mb-6 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Input
          type="date"
          aria-label="Período inicial"
          value={String(filters["from"] ?? "")}
          onChange={(e) => update("from", e.target.value)}
        />
        <Input
          type="date"
          aria-label="Período final"
          value={String(filters["to"] ?? "")}
          onChange={(e) => update("to", e.target.value)}
        />
        <Input
          placeholder="Buscar paciente"
          aria-label="Buscar paciente no financeiro"
          value={patientSearch}
          onChange={(e) => setPatientSearch(e.target.value)}
        />
        <Filter
          label="Paciente"
          value={String(filters["patient_id"] || "all")}
          onChange={(v) => update("patient_id", v)}
          options={patients.data ?? []}
        />
        <Filter
          label="Serviço"
          value={String(filters["service_id"] || "all")}
          onChange={(v) => update("service_id", v)}
          options={services.data ?? []}
        />
        <Filter
          label="Pacote"
          value={String(filters["package_id"] || "all")}
          onChange={(v) => update("package_id", v)}
          options={packages.data ?? []}
        />
        <Filter
          label="Modalidade"
          value={String(filters["modality"] || "all")}
          onChange={(v) => update("modality", v)}
          options={[
            { id: "presencial", name: "Presencial" },
            { id: "online", name: "Online" },
          ]}
        />
        <Filter
          label="Forma"
          value={String(filters["method"] || "all")}
          onChange={(v) => update("method", v)}
          options={Object.entries(METHODS).map(([id, name]) => ({ id, name }))}
        />
        <Filter
          label="Situação"
          value={String(
            filters[tab === "receipts" || tab === "reports" ? "receipt_status" : "status"] || "all",
          )}
          onChange={(v) =>
            update(tab === "receipts" || tab === "reports" ? "receipt_status" : "status", v)
          }
          options={(tab === "receipts" || tab === "reports"
            ? ["pending", "confirmed", "reversed", "cancelled"]
            : ["pending", "partial", "paid", "cancelled"]
          ).map((id) => ({ id, name: STATUS[id] ?? id }))}
        />
        <Button
          variant="ghost"
          onClick={() => {
            setFilters({});
            setPatientSearch("");
          }}
        >
          Limpar filtros
        </Button>
      </section>
      {summary.error && (
        <p role="alert" className="mb-5 text-sm text-destructive">
          {summary.error.message}
        </p>
      )}
      {(tab === "summary" || tab === "reports") && (
        <section className="mb-8 grid grid-cols-2 gap-4 border-y py-6 xl:grid-cols-4">
          {[
            ["Recebido confirmado", s?.received_cents],
            ["Saldo pendente", s?.pending_cents],
            ["Saldo parcial", s?.partial_cents],
            ["Títulos cancelados", s?.cancelled_cents],
          ].map(([label, value]) => (
            <div key={String(label)} className="min-w-0">
              <p className="text-xs text-muted-foreground">{label}</p>
              <p className="mt-2 break-words text-xl font-semibold tabular-nums">
                {typeof value === "number" ? currency(value) : "—"}
              </p>
            </div>
          ))}
        </section>
      )}
      <h2 className="mb-4 font-semibold">
        {tab === "summary"
          ? "Títulos"
          : tab === "receipts"
            ? "Recebimentos"
            : tab === "pending"
              ? "Pendentes"
              : tab === "packages"
                ? "Financeiro dos pacotes"
                : "Recebimentos no período"}
      </h2>
      <FinanceLedger
        key={JSON.stringify([tab, filters])}
        receipts={tab === "receipts" || tab === "reports"}
        filters={{ ...filters, pending_only: tab === "pending", packages_only: tab === "packages" }}
      />
    </>
  );
}
function Filter({
  label,
  value,
  onChange,
  options,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  options: { id: string; name: string }[];
}) {
  return (
    <Select value={value} onValueChange={onChange}>
      <SelectTrigger aria-label={label}>
        <SelectValue placeholder={label} />
      </SelectTrigger>
      <SelectContent>
        <SelectItem value="all">{label}: todos</SelectItem>
        {options.map((o) => (
          <SelectItem key={o.id} value={o.id}>
            {o.name}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}
