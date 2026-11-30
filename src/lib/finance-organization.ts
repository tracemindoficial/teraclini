import { EXPENSE_CATEGORIES, INCOME_CATEGORIES, movementCategory, type Movement, type PaymentMethod } from "./finance-management";

export const RECURRENCE_INTERVALS = { 1: "Mensal", 3: "Trimestral", 6: "Semestral", 12: "Anual" } as const;
export type CategoryDirection = "income" | "expense";
export type FinanceCategory = {
  id: string;
  direction: CategoryDirection;
  name: string;
  standard_parent: string | null;
  parent_id: string | null;
};
export type FinanceRecurrence = {
  id: string;
  description: string;
  category: string;
  category_id: string | null;
  amount_cents: number;
  method: PaymentMethod | null;
  interval_months: keyof typeof RECURRENCE_INTERVALS;
  starts_on: string;
  ends_on: string | null;
  stopped_at: string | null;
  updated_at: string;
};

export function categoryOptions(direction: CategoryDirection, categories: FinanceCategory[]) {
  const standard: Record<string, string> = direction === "income" ? INCOME_CATEGORIES : EXPENSE_CATEGORIES;
  const own = categories.filter((category) => category.direction === direction);
  return [
    ...Object.entries(standard).map(([value, label]) => ({ value, label })),
    ...own.map((category) => {
      const parent = category.parent_id ? own.find((row) => row.id === category.parent_id)?.name
        : category.standard_parent ? standard[category.standard_parent] : undefined;
      return { value: category.id, label: parent ? `${parent} / ${category.name}` : category.name };
    }),
  ];
}

export function categorySuggestions(direction: CategoryDirection, options: ReturnType<typeof categoryOptions>, usage: Record<string, number>) {
  const selected = options.filter(({ value }) => (usage[`${direction}:${value}`] ?? 0) > 0);
  return selected.sort((a, b) => usage[`${direction}:${b.value}`] - usage[`${direction}:${a.value}`] || a.label.localeCompare(b.label, "pt-BR")).slice(0, 3);
}

export function movementCategoryLabel(movement: Movement) {
  if (!movement.category_label) return movementCategory(movement.kind, movement.category);
  return movement.category_standard_parent
    ? `${movementCategory(movement.kind, movement.category_standard_parent)} / ${movement.category_label}`
    : movement.category_label;
}

export function categorySelection(value: string) {
  return value.includes("-") ? { category: "other", category_id: value } : { category: value, category_id: null };
}

export const FINANCE_RECEIPT_BUCKET = "finance-movement-receipts";
export const FINANCE_RECEIPT_MAX = 10 * 1024 * 1024;
export const FINANCE_RECEIPT_TYPES = ["application/pdf", "image/jpeg", "image/png"];

export function receiptObjectName(id: string, filename: string) {
  const safe = filename.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-zA-Z0-9._-]/g, "_").slice(-100);
  return `${id}--${safe || "comprovante"}`;
}

export function receiptFileName(objectName: string) {
  return objectName.slice(38);
}
