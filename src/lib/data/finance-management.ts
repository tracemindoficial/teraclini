import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import type { Json } from "@/integrations/supabase/types";
import type { MonthTotals, Movement } from "@/lib/finance-management";
import { queryKeys } from "@/lib/query-keys";

interface MonthData {
  current: MonthTotals;
  previous: MonthTotals;
  total: number;
  rows: (Movement & { reference_on: string })[];
}

export function useFinanceMonth(month: string, page: number) {
  return useQuery({
    queryKey: [...queryKeys.finance, "management-month", month, page],
    queryFn: async () => {
      const { data, error } = await supabase.rpc("finance_management_month", {
        _month: `${month}-01`,
        _page: page,
      });
      if (error) throw new Error(error.message);
      return data as unknown as MonthData;
    },
  });
}

export function useManualMovementAction() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: async (payload: Json) => {
      const { data, error } = await supabase.rpc("finance_manual_action", { _payload: payload });
      if (error) {
        if (["23502", "23505", "23514", "22003", "22007", "22008"].includes(error.code)) {
          throw new Error("Revise os dados da movimentação, especialmente valor, datas e categoria.");
        }
        throw new Error(error.message);
      }
      return data;
    },
    onSuccess: () => client.invalidateQueries({ queryKey: queryKeys.finance }),
  });
}
