import type { Metadata } from "next";
import Link from "next/link";
import { Clock, IdCard, Lock, Send } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { EXPRESS_LIMITS_TEXT, EXPRESS_PRIVACY_NOTICE, EXPRESS_PRIVACY_TITLE } from "@/modules/express/notice";
import { ExpressLoginForm, StartForm } from "./forms";

export const metadata: Metadata = { title: "Envío exprés sin registro" };

export default async function ExpressPage({ searchParams }: { searchParams: Promise<{ entrar?: string }> }) {
  const { entrar } = await searchParams;
  return (
    <div className="w-full max-w-2xl space-y-6">
      <div className="space-y-2 text-center">
        <h1 className="text-2xl font-semibold tracking-tight text-navy-950 sm:text-3xl">Envío exprés, sin registro</h1>
        <p className="text-sm text-muted-foreground">Para envíos puntuales: sin contraseña, entras con un código que te llega al email.</p>
      </div>

      <ol className="grid gap-3 text-sm sm:grid-cols-3">
        {[
          [Clock, "1. Código por email", "Sin contraseña ni registro largo."],
          [IdCard, "2. Documento y selfie", "Obligatorio por ley. Vale 12 meses."],
          [Send, "3. Envía y sigue tu envío", "Con un enlace de seguimiento."],
        ].map(([Icon, title, desc]) => {
          const I = Icon as typeof Clock;
          return (
            <li key={title as string} className="rounded-xl border bg-white p-3">
              <I className="mb-1.5 size-4 text-navy-700" />
              <p className="font-medium">{title as string}</p>
              <p className="text-xs text-muted-foreground">{desc as string}</p>
            </li>
          );
        })}
      </ol>

      {entrar ? null : (
        <Card>
          <CardHeader>
            <CardTitle>Empezar</CardTitle>
            <CardDescription>{EXPRESS_LIMITS_TEXT} Si necesitas más, crea una cuenta completa cuando quieras.</CardDescription>
          </CardHeader>
          <CardContent><StartForm /></CardContent>
        </Card>
      )}

      <Card>
        <CardHeader>
          <CardTitle className="text-base">¿Ya hiciste un envío exprés?</CardTitle>
          <CardDescription>Entra con el mismo email: te enviamos un código.</CardDescription>
        </CardHeader>
        <CardContent><ExpressLoginForm /></CardContent>
      </Card>

      <div className="flex gap-3 rounded-xl border bg-white p-4 text-sm" data-testid="express-privacy">
        <Lock className="mt-0.5 size-4 shrink-0 text-navy-700" />
        <p className="leading-relaxed text-muted-foreground"><strong className="text-foreground">{EXPRESS_PRIVACY_TITLE}</strong> {EXPRESS_PRIVACY_NOTICE}</p>
      </div>

      <p className="text-center text-sm text-muted-foreground">
        ¿Envías a menudo? <Link href="/registro" className="font-medium text-navy-900 underline-offset-4 hover:underline">Crea una cuenta completa</Link>
      </p>
    </div>
  );
}
