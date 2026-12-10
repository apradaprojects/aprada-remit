"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { FileUp, Loader2 } from "lucide-react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";

/** Subida del comprobante de pago: el servidor valida tipo real, tamaño y duplicados. */
export function ProofUploader({ orderId }: { orderId: string }) {
  const router = useRouter();
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);

  async function send() {
    const file = input.current?.files?.[0];
    if (!file) return setError("Elige el fichero del comprobante.");
    if (file.size > 10 * 1024 * 1024) return setError("Máximo 10 MB.");
    setBusy(true);
    setError(null);
    setOk(null);
    const body = new FormData();
    body.set("file", file);
    try {
      const res = await fetch(`/api/orders/${orderId}/proof`, { method: "POST", body });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error ?? "No se pudo subir el comprobante.");
      setOk("Comprobante recibido. Lo revisaremos en breve.");
      if (input.current) input.current.value = "";
      router.refresh();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-3" data-testid="proof-uploader">
      {error && <Alert variant="destructive"><AlertDescription>{error}</AlertDescription></Alert>}
      {ok && <Alert variant="success"><AlertDescription>{ok}</AlertDescription></Alert>}
      <div className="flex flex-wrap items-center gap-3">
        <input
          ref={input}
          id="proof-file"
          type="file"
          accept="image/jpeg,image/png,image/webp,application/pdf"
          className="block text-xs file:mr-3 file:rounded-md file:border-0 file:bg-navy-50 file:px-3 file:py-2 file:text-sm file:font-medium"
        />
        <Button type="button" onClick={send} disabled={busy}>
          {busy ? <Loader2 className="animate-spin" /> : <FileUp />}
          Subir comprobante
        </Button>
      </div>
      <p className="text-xs text-muted-foreground">JPG, PNG, WEBP o PDF · máx. 10 MB. Un mismo comprobante no puede usarse en dos operaciones.</p>
    </div>
  );
}
