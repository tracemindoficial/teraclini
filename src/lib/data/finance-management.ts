import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import type { Json } from "@/integrations/supabase/types";
import type { MonthTotals, Movement } from "@/lib/finance-management";
import {
  FINANCE_RECEIPT_BUCKET, FINANCE_RECEIPT_MAX, FINANCE_RECEIPT_TYPES, receiptObjectName,
  type FinanceCategory, type FinanceRecurrence,
} from "@/lib/finance-organization";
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
      const { data, error } = await supabase.rpc("finance_organized_month", {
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

type OrganizationData = {
  categories: FinanceCategory[];
  usage: Record<string, number>;
  recurrences: FinanceRecurrence[];
};

export function useFinanceOrganization() {
  return useQuery({
    queryKey: [...queryKeys.finance, "organization"],
    queryFn: async () => {
      const { data, error } = await supabase.rpc("finance_organization");
      if (error) throw new Error(error.message);
      return data as unknown as OrganizationData;
    },
  });
}

export function useFinanceOrganizationAction() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: async ({ rpc, payload }: { rpc: "finance_create_category" | "finance_recurrence_action"; payload: Json }) => {
      const { error } = await supabase.rpc(rpc, { _payload: payload });
      if (error) {
        if (["23502", "23514", "22003", "22007", "22008"].includes(error.code)) {
          throw new Error("Revise os campos, o valor e as datas informados.");
        }
        throw new Error(error.message);
      }
    },
    onSuccess: () => client.invalidateQueries({ queryKey: queryKeys.finance }),
  });
}

const receiptKey = (prefix?: string) => [...queryKeys.finance, "movement-receipts", prefix];
const receiptBucket = () => supabase.storage.from(FINANCE_RECEIPT_BUCKET);

export function useMovementReceipts(prefix?: string) {
  return useQuery({
    queryKey: receiptKey(prefix),
    enabled: !!prefix,
    queryFn: async () => {
      if (!prefix) return [];
      const objects: string[] = [];
      const limit = 100;
      for (let offset = 0; ; offset += limit) {
        const { data, error } = await receiptBucket().list(prefix, { limit, offset, sortBy: { column: "name", order: "asc" } });
        if (error) throw new Error("Não foi possível consultar os comprovantes.");
        objects.push(...data.filter((item) => item.id).map((item) => item.name));
        if (data.length < limit) return objects;
      }
    },
  });
}

export function useUploadMovementReceipt(prefix: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: async (file: File) => {
      if (!FINANCE_RECEIPT_TYPES.includes(file.type) || file.size > FINANCE_RECEIPT_MAX || file.size === 0) {
        throw new Error("Selecione um PDF, JPG ou PNG de até 10 MB.");
      }
      const path = `${prefix}/${receiptObjectName(crypto.randomUUID(), file.name)}`;
      const { error } = await receiptBucket().upload(path, file, { contentType: file.type, upsert: false });
      if (error) throw new Error("Não foi possível anexar o comprovante. Tente novamente.");
    },
    onSuccess: () => client.invalidateQueries({ queryKey: receiptKey(prefix) }),
  });
}

export async function downloadMovementReceipt(prefix: string, name: string) {
  const { data, error } = await receiptBucket().download(`${prefix}/${name}`);
  if (error) throw new Error("Não foi possível baixar o comprovante.");
  return data;
}
