"use client";

import { useState, useTransition } from "react";
import { Copy, KeyRound, Loader2 } from "lucide-react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { createLinkCodeAction } from "./actions";

export function LinkCodePanel({ businessNumber, simulator }: { businessNumber: string | null; simulator: boolean }) {
  const [pending, start] = useTransition();
  const [code, setCode] = useState<{ code: string; expiresAt: string } | null>(null);
  const [error, setError] = useState<string | null>(null);

  const generate = () =>
    start(async () => {
      const r = await createLinkCodeAction();
      if (r.code && r.expiresAt) {
        setCode({ code: r.code, expiresAt: r.expiresAt });
        setError(null);
      } else setError(r.error ?? "No se pudo generar el código.");
    });

  const message = code ? `VINCULAR ${code.code}` : "";
  const until = code ? new Date(code.expiresAt).toLocaleTimeString("es-ES", { hour: "2-digit", minute: "2-digit", timeZone: "Europe/Madrid" }) : "";

  return (
    <div className="space-y-3">
      {error && <Alert variant="destructive"><AlertDescription>{error}</AlertDescription></Alert>}
      {code ? (
        <div className="space-y-3 rounded-xl border bg-navy-50 p-4">
          <p className="text-sm">Envía este mensaje por WhatsApp {simulator && !businessNumber ? "(en el simulador de la derecha)" : "a YUYO"}:</p>
          <div className="flex flex-wrap items-center gap-2">
            <code className="rounded-lg bg-white px-3 py-2 text-lg font-semibold tracking-wider" data-testid="wa-link-code">{message}</code>
            <Button type="button" variant="outline" size="sm" onClick={() => navigator.clipboard?.writeText(message)}><Copy />Copiar</Button>
            {businessNumber && (
              <Button asChild size="sm">
                <a href={`https://wa.me/${businessNumber}?text=${encodeURIComponent(message)}`} target="_blank" rel="noopener noreferrer">Abrir WhatsApp</a>
              </Button>
            )}
          </div>
          <p className="text-xs text-muted-foreground">Caduca a las {until} (hora de España). Solo sirve una vez. No lo compartas con nadie.</p>
        </div>
      ) : (
        <Button type="button" onClick={generate} disabled={pending} data-testid="wa-generate-code">
          {pending ? <Loader2 className="animate-spin" /> : <KeyRound />}Generar código
        </Button>
      )}
    </div>
  );
}
