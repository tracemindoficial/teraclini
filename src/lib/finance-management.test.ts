import { describe, expect, it } from "vitest";
import { financeToday, monthlyResult, monthlyVariation, parseMovementCents } from "./finance-management";

const knownMonth = {
  expected: 190000, received: 150000, receivable: 40000,
  operating: 35000, investment: 70000, withdrawal: 10000,
  tax: 3000, other: 1000, pending_outflow: 8000,
};

describe("mapa financeiro mensal", () => {
  it("calcula os resultados com valores pagos, sem misturar previstos, pendências e outras saídas", () => {
    expect(monthlyResult(knownMonth)).toEqual({
      operational: 115000,
      afterInvestments: 45000,
      afterWithdrawals: 35000,
    });
    expect(monthlyResult({ ...knownMonth, expected: 900000, receivable: 850000, pending_outflow: 40000 }))
      .toEqual(monthlyResult(knownMonth));
  });

  it("compara com o mês anterior apenas quando há uma base positiva", () => {
    expect(monthlyVariation(150000, 120000)).toBe(25);
    expect(monthlyVariation(35000, 50000)).toBe(-30);
    expect(monthlyVariation(-10000, 20000)).toBe(-150);
    expect(monthlyVariation(150000, 0)).toBeNull();
    expect(monthlyVariation(45000, -10000)).toBeNull();
  });

  it("preserva centavos e rejeita formatos ambíguos, fracionários e fora do limite", () => {
    expect(parseMovementCents("35,09")).toBe(3509);
    expect(parseMovementCents(" 8.1 ")).toBe(810);
    expect(parseMovementCents("21474836,47")).toBe(2147483647);
    for (const value of ["1.234,56", "4,999", "0,00", "-5", "21474836,48"]) {
      expect(parseMovementCents(value)).toBeNull();
    }
  });

  it("usa o calendário de São Paulo na mudança de mês", () => {
    expect(financeToday(new Date("2026-11-01T02:00:00Z"))).toBe("2026-10-31");
    expect(financeToday(new Date("2026-11-01T03:00:00Z"))).toBe("2026-11-01");
  });
});
