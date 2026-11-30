// Run only against a homologation project with two separate disposable owner accounts.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createClient } from "@supabase/supabase-js";

function env(name) {
  const value = process.env[name];
  if (!value) throw new Error(`Defina ${name}.`);
  return value;
}
if (env("FINANCE_CONFIRM_TEST_ACCOUNTS") !== "yes") throw new Error("Use somente contas descartáveis de homologação.");
const url = env("FINANCE_SUPABASE_URL");
const key = env("FINANCE_SUPABASE_PUBLISHABLE_KEY");
const client = () => createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
function unwrap(result) {
  if (result.error) throw new Error(result.error.message);
  return result.data;
}
const emails = [env("FINANCE_TEST_EMAIL_A"), env("FINANCE_TEST_EMAIL_B")];
assert.notEqual(emails[0].toLowerCase(), emails[1].toLowerCase(), "As contas devem ser distintas.");
const [a, b] = await Promise.all(emails.map(async (email, i) => {
  const db = client();
  unwrap(await db.auth.signInWithPassword({ email, password: env(`FINANCE_TEST_PASSWORD_${i ? "B" : "A"}`) }));
  return db;
}));
const day = new Intl.DateTimeFormat("sv-SE", { timeZone: "America/Sao_Paulo", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
const month = `${day.slice(0, 7)}-01`;
const report = async (db) => unwrap(await db.rpc("finance_detailed_report", { _month: month }));
const monthly = async () => unwrap(await a.rpc("finance_organized_month", { _month: month, _page: 1 }));
const action = async (db, payload) => unwrap(await db.rpc("finance_manual_action", { _payload: payload }));
const totals = (response) => response.history.at(-1).totals;
const seed = [
  ["income", "consulting", 150000, day, null], ["operating", "clinical", 30000, day, "variable"],
  ["operating", "food", 5000, day, "occasional"], ["investment", "education", 20000, day, "occasional"],
  ["investment", "equipment", 50000, day, "occasional"], ["operating", "facilities", 8000, null, "fixed"],
];
const created = [];
const before = await report(a);
try {
  assert.equal(before.history.length, 6);
  for (const [kind, category, amount_cents, paid_on, expense_type] of seed) {
    const id = randomUUID();
    const payload = { action: "create", id, movement: { kind, category, amount_cents, paid_on, expense_type, booked_on: day, method: "pix", description: `Homologação ${id}` } };
    await action(a, payload);
    created.push(id);
    await action(a, payload); // reenvio idempotente
  }
  const initial = await report(a);
  const recurring = unwrap(await a.from("professional_manual_movements").select("id,recurrence_id,occurrence_on")
    .not("recurrence_id", "is", null).not("occurrence_on", "is", null).is("voided_at", null)
    .in("id", initial.rows.filter((row) => row.origin === "recurrence").map(({ id }) => id).concat("00000000-0000-0000-0000-000000000000")));
  assert.ok(recurring.length, "Cadastre uma despesa recorrente com ocorrência no mês antes de rodar o teste.");
  assert.equal(new Set(recurring.map((row) => `${row.recurrence_id}:${row.occurrence_on}`)).size, recurring.length);
  for (const { id } of recurring) {
    assert.equal(initial.rows.filter((row) => row.id === id && row.origin === "recurrence").length, 1);
    assert.equal(before.rows.filter((row) => row.id === id && row.origin === "recurrence").length, 1);
  }
  for (const id of created) assert.equal(initial.rows.filter((row) => row.source === "movement" && row.id === id).length, 1);
  for (const [metric, delta] of Object.entries({ expected: 150000, received: 150000, operating: 35000, investment: 70000, pending_operating: 8000, pending_outflow: 8000 })) {
    assert.equal(totals(initial)[metric] - totals(before)[metric], delta, metric);
  }
  const compare = async (response) => {
    const map = await monthly();
    for (const [metric, value] of Object.entries(map.current)) assert.equal(totals(response)[metric], value, metric);
    for (const [metric, value] of Object.entries(totals(response))) assert.equal(response.rows.reduce((sum, row) => sum + (row.contributions[metric] ?? 0), 0), value, `${metric}: composição`);
  };
  await compare(initial);
  const pending = async () => unwrap(await a.from("professional_manual_movements").select("id,updated_at").eq("id", created.at(-1)).single());
  const row = await pending();
  const edit = { action: "edit", id: row.id, updated_at: row.updated_at, movement: { kind: "operating", category: "facilities", amount_cents: 8100, booked_on: day, paid_on: day, method: "pix", expense_type: "fixed", description: "Homologação: paga e editada" } };
  assert.ok((await b.rpc("finance_manual_action", { _payload: edit })).error, "Outra conta não deve editar o registro.");
  await action(a, edit);
  const updated = await report(a);
  await compare(updated);
  assert.equal(totals(updated).operating - totals(initial).operating, 8100);
  assert.equal(totals(updated).pending_operating - totals(initial).pending_operating, -8000);
  // Independently read the source ledger with the same signed-in user, not a service key.
  const end = new Date(`${month}T00:00:00Z`);
  end.setUTCMonth(end.getUTCMonth() + 1);
  const next = end.toISOString().slice(0, 10);
  const ledgerReceipts = unwrap(await a.from("professional_receipts").select("id,amount_cents")
    .eq("status", "confirmed").gte("received_on", month).lt("received_on", next));
  const ledgerTitles = unwrap(await a.from("professional_receivables").select("id,origin,package_id")
    .is("cancelled_at", null).gte("due_on", month).lt("due_on", next));
  const byId = (entries) => entries.map(({ id }) => id).sort();
  const reportReceipts = updated.rows.filter((item) => item.source === "receipt");
  const reportTitles = updated.rows.filter((item) => item.source === "title");
  assert.deepEqual(byId(reportReceipts), byId(ledgerReceipts));
  assert.deepEqual(byId(reportTitles), byId(ledgerTitles));
  for (const receipt of ledgerReceipts) assert.equal(reportReceipts.find((item) => item.id === receipt.id).contributions.received, receipt.amount_cents);
  assert.equal(reportTitles.some((item) => item.contributions.received), false);
  const packages = ledgerTitles.filter(({ origin }) => origin === "package");
  assert.equal(new Set(packages.map(({ package_id }) => package_id)).size, packages.length);
  assert.ok(ledgerReceipts.length && packages.length && ledgerTitles.some(({ origin }) => origin === "one_off"),
    "Prepare uma sessão avulsa e um pacote pré-pago com vencimento no mês e pelo menos um recebimento confirmado antes de rodar o teste.");
  const other = await report(b);
  assert.equal(other.rows.some((row) => created.includes(row.id) || ledgerTitles.some((title) => title.id === row.id) || ledgerReceipts.some((receipt) => receipt.id === row.id)), false);
  assert.equal(unwrap(await b.from("professional_manual_movements").select("id").in("id", created)).length, 0);
  assert.ok((await client().rpc("finance_detailed_report", { _month: month })).error, "Acesso anônimo deve falhar.");
  console.log("Financeiro: composição, edição, baixa, reenvio e isolamento verificados.");
} finally {
  const failures = [];
  for (const id of created) {
    try {
      const row = unwrap(await a.from("professional_manual_movements").select("updated_at").eq("id", id).single());
      await action(a, { action: "void", id, updated_at: row.updated_at });
    } catch (error) {
      failures.push(error);
    }
  }
  if (failures.length) throw new AggregateError(failures, "Alguns lançamentos de teste não foram retirados dos totais.");
}
