"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { KeyRound, Loader2, ShieldCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { createClient } from "@/lib/supabase/client";

type Mode =
  | { kind: "loading" }
  | { kind: "verify"; factorId: string }
  | { kind: "enroll"; factorId: string; qr: string; secret: string };

/**
 * Segundo factor obligatorio (TOTP) para el personal. Tras verificar, la sesión pasa a AAL2,
 * requisito que comprueban tanto el servidor como las políticas RLS de la base de datos.
 */
export function MfaClient() {
  const router = useRouter();
  const [supabase] = useState(() => createClient());
  const [mode, setMode] = useState<Mode>({ kind: "loading" });
  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    (async () => {
      const { data, error } = await supabase.auth.mfa.listFactors();
      if (error) return setError("No se pudo consultar el segundo factor.");
      const verified = data.totp.find((f) => f.status === "verified");
      if (verified) return setMode({ kind: "verify", factorId: verified.id });
      // Limpia factores a medio registrar y empieza uno nuevo
      for (const f of data.all.filter((f) => f.status === "unverified")) {
        await supabase.auth.mfa.unenroll({ factorId: f.id });
      }
      const enrolled = await supabase.auth.mfa.enroll({ factorType: "totp", friendlyName: `APRADA ${Date.now()}` });
      if (enrolled.error) return setError("No se pudo iniciar el registro del autenticador.");
      setMode({ kind: "enroll", factorId: enrolled.data.id, qr: enrolled.data.totp.qr_code, secret: enrolled.data.totp.secret });
    })();
  }, [supabase]);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (mode.kind === "loading") return;
    setBusy(true);
    setError(null);
    const { error } = await supabase.auth.mfa.challengeAndVerify({ factorId: mode.factorId, code: code.trim() });
    setBusy(false);
    if (error) return setError("Código incorrecto o caducado. Inténtalo de nuevo.");
    router.replace("/admin");
    router.refresh();
  }

  return (
    <Card className="text-foreground">
      <CardHeader>
        <CardTitle className="flex items-center gap-2"><ShieldCheck className="size-5 text-success" />Verificación en dos pasos</CardTitle>
        <CardDescription>
          {mode.kind === "enroll"
            ? "Escanea el código con tu aplicación de autenticación (Google Authenticator, 1Password, Authy…) e introduce el código de 6 dígitos."
            : "Introduce el código de 6 dígitos de tu aplicación de autenticación."}
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {error && <Alert variant="destructive"><AlertDescription>{error}</AlertDescription></Alert>}
        {mode.kind === "loading" && !error && <Loader2 className="mx-auto size-6 animate-spin text-muted-foreground" />}
        {mode.kind === "enroll" && (
          <div className="space-y-3">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={mode.qr} alt="Código QR del autenticador" className="mx-auto size-44 rounded-md border bg-white p-2" />
            <p className="text-center text-xs text-muted-foreground">
              Clave manual: <code className="font-mono text-foreground break-all">{mode.secret}</code>
            </p>
          </div>
        )}
        {mode.kind !== "loading" && (
          <form onSubmit={submit} className="space-y-3">
            <div className="space-y-2">
              <Label htmlFor="code">Código</Label>
              <Input
                id="code"
                inputMode="numeric"
                autoComplete="one-time-code"
                pattern="\d{6}"
                maxLength={6}
                value={code}
                onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))}
                className="tabular text-center text-lg tracking-[0.4em]"
                autoFocus
              />
            </div>
            <Button type="submit" className="w-full" disabled={busy || code.length !== 6}>
              {busy ? <Loader2 className="animate-spin" /> : <KeyRound />}
              Verificar
            </Button>
          </form>
        )}
        <form action="/auth/logout" method="post">
          <Button type="submit" variant="link" className="w-full text-muted-foreground">Cerrar sesión</Button>
        </form>
      </CardContent>
    </Card>
  );
}
