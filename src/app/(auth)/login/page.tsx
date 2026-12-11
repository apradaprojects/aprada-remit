import type { Metadata } from "next";
import Link from "next/link";
import { getDictionary } from "@/lib/i18n";
import { safeInternalPath } from "@/lib/safe-path";
import { LoginForm } from "./login-form";

export const metadata: Metadata = { title: "Acceder" };

export default async function LoginPage({ searchParams }: PageProps<"/login">) {
  const { t } = await getDictionary();
  const { next, reset, expirada } = await searchParams;
  return (
    <div className="w-full max-w-sm space-y-6">
      <div className="space-y-1.5 text-center">
        <h1 className="text-2xl font-semibold tracking-tight text-navy-950">{t.auth.loginTitle}</h1>
        <p className="text-sm text-muted-foreground">{t.auth.loginSubtitle}</p>
      </div>
      {reset === "1" && (
        <p className="rounded-lg border border-success/20 bg-success-soft px-4 py-3 text-sm text-success">Contraseña actualizada. Accede con la nueva.</p>
      )}
      {expirada === "1" && (
        <p className="rounded-lg border bg-muted px-4 py-3 text-sm text-muted-foreground">Tu sesión se ha cerrado por seguridad (inactividad o más de 24 horas). Vuelve a acceder.</p>
      )}
      <LoginForm t={t.auth} next={safeInternalPath(next, "") ?? ""} />
      <p className="text-center text-sm">
        <Link href="/recuperar" className="text-muted-foreground underline-offset-4 hover:underline">¿Has olvidado tu contraseña?</Link>
      </p>
      <p className="text-center text-sm text-muted-foreground">
        {t.auth.noAccount}{" "}
        <Link href="/registro" className="font-medium text-navy-900 underline-offset-4 hover:underline">{t.nav.register}</Link>
      </p>
      <p className="text-center text-sm text-muted-foreground" data-testid="login-express">
        ¿Hiciste un envío exprés?{" "}
        <Link href="/envio-expres?entrar=1" className="font-medium text-navy-900 underline-offset-4 hover:underline">Entra con un código</Link>
      </p>
    </div>
  );
}
