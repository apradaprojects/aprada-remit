import type { Metadata } from "next";
import Link from "next/link";
import { RecoverForm } from "./recover-form";

export const metadata: Metadata = { title: "Recuperar contraseña" };

export default function RecoverPage() {
  return (
    <div className="w-full max-w-sm space-y-6">
      <div className="space-y-1.5 text-center">
        <h1 className="text-2xl font-semibold tracking-tight text-navy-950">Recuperar contraseña</h1>
        <p className="text-sm text-muted-foreground">Te enviaremos un enlace válido durante una hora.</p>
      </div>
      <RecoverForm />
      <p className="text-center text-sm"><Link href="/login" className="text-navy-900 underline-offset-4 hover:underline">Volver a acceder</Link></p>
    </div>
  );
}
