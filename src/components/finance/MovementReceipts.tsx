import { useState } from "react";
import { Download, Paperclip } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { downloadMovementReceipt, useMovementReceipts, useUploadMovementReceipt } from "@/lib/data/finance-management";
import { FINANCE_RECEIPT_TYPES, receiptFileName } from "@/lib/finance-organization";

export function MovementReceipts({ prefix }: { prefix: string }) {
  const files = useMovementReceipts(prefix);
  const upload = useUploadMovementReceipt(prefix);
  const [downloading, setDownloading] = useState<string>();

  async function download(name: string) {
    setDownloading(name);
    try {
      const blob = await downloadMovementReceipt(prefix, name);
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = receiptFileName(name);
      document.body.appendChild(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Não foi possível baixar o comprovante.");
    } finally {
      setDownloading(undefined);
    }
  }

  return (
    <section className="mt-5 space-y-3 border-t pt-4" aria-label="Comprovantes privados">
      <h3 className="flex items-center gap-2 text-sm font-semibold"><Paperclip className="size-4" aria-hidden="true" /> Comprovantes privados</h3>
      <p className="text-xs text-muted-foreground">Anexe notas fiscais e recibos em PDF, JPG ou PNG, até 10 MB por arquivo. Apenas quem tem acesso ao financeiro da conta pode consultar.</p>
      <Input type="file" aria-label="Anexar comprovante" accept={FINANCE_RECEIPT_TYPES.join(",")} disabled={upload.isPending}
        onChange={async (event) => {
          const file = event.currentTarget.files?.[0];
          event.currentTarget.value = "";
          if (!file) return;
          try {
            await upload.mutateAsync(file);
            toast.success("Comprovante anexado.");
          } catch (error) {
            toast.error(error instanceof Error ? error.message : "Não foi possível anexar.");
          }
        }} />
      {upload.isPending && <p role="status" className="text-xs text-muted-foreground">Anexando comprovante…</p>}
      {files.isPending ? <p role="status" className="text-sm text-muted-foreground">Carregando comprovantes…</p> : files.error ? (
        <div className="space-y-1 text-sm">
          <p role="alert" className="text-destructive">{files.error.message}</p>
          <Button type="button" variant="outline" size="sm" onClick={() => files.refetch()}>Tentar novamente</Button>
        </div>
      ) : files.data?.length ? (
        <ul className="divide-y rounded-lg border">
          {files.data.map((name) => <li className="flex items-center justify-between gap-3 p-2 text-sm" key={name}>
            <span className="min-w-0 break-all">{receiptFileName(name)}</span>
            <Button type="button" size="sm" variant="ghost" disabled={!!downloading} onClick={() => void download(name)}>
              <Download className="size-4" aria-hidden="true" /> {downloading === name ? "Baixando…" : "Baixar"}
            </Button>
          </li>)}
        </ul>
      ) : <p className="text-sm text-muted-foreground">Nenhum comprovante anexado.</p>}
    </section>
  );
}
