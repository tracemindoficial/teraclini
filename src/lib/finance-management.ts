export const EXPENSE_CATEGORIES = {
  clinical: "Materiais clínicos e de atendimento",
  food: "Alimentação e consumo no trabalho",
  office: "Escritório e papelaria",
  facilities: "Estrutura e funcionamento",
  technology: "Tecnologia e sistemas",
  education: "Cursos e capacitação profissional",
  marketing: "Marketing e divulgação",
  transport: "Transporte e deslocamento",
  services: "Serviços profissionais",
  fees: "Taxas e despesas financeiras",
  equipment: "Equipamentos e investimentos estruturais",
  other: "Outros",
} as const;

export const INCOME_CATEGORIES = {
  supervision: "Supervisões",
  consulting: "Consultorias",
  teaching: "Cursos ministrados",
  assessment: "Avaliações",
  lectures: "Palestras",
  other: "Outros serviços profissionais",
} as const;

export const MOVEMENT_KINDS = {
  income: "Receita manual",
  operating: "Despesa operacional",
  investment: "Investimento profissional",
  withdrawal: "Retirada pessoal",
  tax: "Imposto ou obrigação tributária",
  other: "Outra saída financeira",
} as const;

export const EXPENSE_TYPES = { fixed: "Fixa", variable: "Variável", occasional: "Eventual" } as const;
export const PAYMENT_METHODS = {
  pix: "Pix",
  card: "Cartão",
  cash: "Dinheiro",
  transfer: "Transferência",
  other: "Outra forma",
} as const;

export type MovementKind = keyof typeof MOVEMENT_KINDS;
export type ExpenseType = keyof typeof EXPENSE_TYPES;
export type PaymentMethod = keyof typeof PAYMENT_METHODS;
export type Movement = {
  id: string;
  kind: MovementKind;
  description: string;
  category: string;
  amount_cents: number;
  booked_on: string;
  paid_on: string | null;
  method: PaymentMethod | null;
  expense_type: ExpenseType | null;
  establishment: string | null;
  notes: string | null;
  updated_at: string;
  category_id?: string | null;
  category_label?: string | null;
  category_standard_parent?: string | null;
  recurrence_id?: string | null;
  occurrence_on?: string | null;
  receipt_prefix?: string;
};

export type MonthTotals = {
  expected: number;
  received: number;
  receivable: number;
  operating: number;
  investment: number;
  withdrawal: number;
  tax: number;
  other: number;
  pending_outflow: number;
};

export function monthlyResult(totals: MonthTotals) {
  const operational = totals.received - totals.operating;
  return {
    operational,
    afterInvestments: operational - totals.investment,
    afterWithdrawals: operational - totals.investment - totals.withdrawal,
  };
}

export function monthlyVariation(current: number, previous: number) {
  return previous > 0 ? ((current - previous) / previous) * 100 : null;
}

export function financeToday(now = new Date()) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Sao_Paulo",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(now);
  const part = (key: string) => parts.find(({ type }) => type === key)?.value;
  return `${part("year")}-${part("month")}-${part("day")}`;
}

export function parseMovementCents(value: string) {
  const match = /^(\d{1,8})(?:[,.](\d{1,2}))?$/.exec(value.trim());
  if (!match) return null;
  const cents = Number(match[1]) * 100 + Number((match[2] ?? "").padEnd(2, "0"));
  return cents > 0 && cents <= 2147483647 ? cents : null;
}

export function movementCategory(kind: MovementKind, category: string) {
  const categories: Record<string, string> = kind === "income" ? INCOME_CATEGORIES : EXPENSE_CATEGORIES;
  return categories[category] ?? category;
}
