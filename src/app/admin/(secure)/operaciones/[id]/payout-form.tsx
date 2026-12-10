"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Loader2, Upload } from "lucide-react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

/** Registro del pago manual en Venezuela con justificante obligatorio. */
export function PayoutForm({ orderId, version, defaultPaidAt }: { orderId: string; version: number; defaultPaidAt: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const body = new FormData(e.currentTarget);
    body.set("version", String(version));
    try {
      const res = await fetch(`/api/admin/orders/${orderId}/payout`, { method: "POST", body });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error ?? "No se pudo registrar el pago.");
      router.refresh();
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  }

  return (
    <form onSubmit={onSubmit} className="space-y-3" data-testid="payout-form">
      {error && <Alert variant="destructive"><AlertDescription>{error}</AlertDescription></Alert>}
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="space-y-1.5">
          <Label htmlFor="bankReference">Referencia bancaria</Label>
          <Input id="bankReference" name="bankReference" required minLength={4} maxLength={60} autoComplete="off" />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="paidAt">Fecha y hora del pago (Madrid)</Label>
          <Input id="paidAt" name="paidAt" type="datetime-local" required defaultValue={defaultPaidAt} />
        </div>
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="payout-file">Justificante (JPG, PNG, WEBP o PDF · máx. 10 MB)</Label>
        <input
          id="payout-file"
          name="file"
          type="file"
          required
          accept="image/jpeg,image/png,image/webp,application/pdf"
          className="block text-xs file:mr-3 file:rounded-md file:border-0 file:bg-navy-50 file:px-3 file:py-2 file:text-sm file:font-medium"
        />
      </div>
      <Button type="submit" disabled={busy}>
        {busy ? <Loader2 className="animate-spin" /> : <Upload />}Registrar pago realizado
      </Button>
    </form>
  );
}
