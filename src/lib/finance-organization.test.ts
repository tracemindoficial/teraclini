import { describe, expect, it } from "vitest";
import { categoryOptions, categorySelection, categorySuggestions, receiptFileName, receiptObjectName, type FinanceCategory } from "./finance-organization";

const childId = "230faf08-07a9-4eb6-9d57-2054174377c7";
const rootId = "68c9a6e3-9189-4a48-9eb0-3c405cea0872";
const categories: FinanceCategory[] = [
  { id: rootId, direction: "expense", name: "Consultório", parent_id: null, standard_parent: null },
  { id: childId, direction: "expense", name: "Reparos", parent_id: rootId, standard_parent: null },
  { id: "books", direction: "expense", name: "Livros", parent_id: null, standard_parent: "education" },
  { id: "groups", direction: "income", name: "Grupos", parent_id: null, standard_parent: null },
];

describe("categorias do financeiro", () => {
  it("exibe subcategorias sob o nome das categorias principais e separa entradas de saídas", () => {
    const expense = categoryOptions("expense", categories);
    expect(expense).toContainEqual({ value: childId, label: "Consultório / Reparos" });
    expect(expense).toContainEqual({ value: "books", label: "Cursos e capacitação profissional / Livros" });
    expect(expense.some((row) => row.value === "groups")).toBe(false);
  });

  it("sugere até três opções já utilizadas, em ordem de frequência, sem sugerir receitas nas despesas", () => {
    const options = categoryOptions("expense", categories);
    expect(categorySuggestions("expense", options, { "income:other": 100 })).toEqual([]);
    expect(categorySuggestions("expense", options, {
      [`expense:${childId}`]: 20, "expense:clinical": 10, "expense:food": 8, "expense:office": 2,
      "income:other": 100,
    }).map((row) => row.value)).toEqual([childId, "clinical", "food"]);
  });

  it("distingue as referências com identificador próprio dos códigos padrão", () => {
    expect(categorySelection(childId)).toEqual({ category: "other", category_id: childId });
    expect(categorySelection("technology")).toEqual({ category: "technology", category_id: null });
  });
});

describe("nomes dos comprovantes", () => {
  it("evita barras e usa o identificador para separar arquivos com o mesmo nome", () => {
    const objectName = receiptObjectName(childId, "../Nota ção.pdf");
    expect(objectName).not.toContain("/");
    expect(receiptFileName(objectName)).toBe(".._Nota_cao.pdf");
    expect(receiptObjectName(rootId, "../Nota ção.pdf")).not.toBe(objectName);
    expect(receiptFileName(receiptObjectName(rootId, `${"x".repeat(200)}.png`))).toHaveLength(100);
  });
});
