"use client";

import { useState } from "react";
import { Check, Copy } from "lucide-react";
import { Button } from "@/components/ui/button";

/** Enlace de seguimiento sin sesión: para guardarlo o compartirlo con el beneficiario. */
export function TrackingLink({ url }: { url: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="space-y-2" data-testid="tracking-link">
      <p className="text-sm text-muted-foreground">
        Con este enlace puedes ver el estado del envío sin iniciar sesión. Solo muestra el estado, el importe y las iniciales del beneficiario.
      </p>
      <div className="flex flex-wrap items-center gap-2">
        <code className="max-w-full truncate rounded bg-muted px-2 py-1 text-xs" data-testid="tracking-url">{url}</code>
        <Button size="sm" variant="outline" type="button" onClick={async () => { await navigator.clipboard.writeText(url); setCopied(true); }}>
          {copied ? <Check /> : <Copy />}{copied ? "Copiado" : "Copiar enlace"}
        </Button>
      </div>
    </div>
  );
}
