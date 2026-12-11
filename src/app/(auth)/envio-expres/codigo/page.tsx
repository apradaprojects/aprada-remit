import type { Metadata } from "next";
import { cookies } from "next/headers";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { CodeForm } from "../forms";

export const metadata: Metadata = { title: "Introduce tu código" };

function maskEmail(e: string) {
  const [u, d] = e.split("@");
  return `${u.slice(0, 2)}${"•".repeat(Math.max(u.length - 2, 1))}@${d}`;
}

export default async function CodePage() {
  const email = (await cookies()).get("ar_express_email")?.value;
  if (!email) redirect("/envio-expres");
  return (
    <div className="w-full max-w-md space-y-4">
      <Card>
        <CardHeader>
          <CardTitle>Revisa tu email</CardTitle>
          <CardDescription>
            Si {maskEmail(email)} es correcto, te hemos enviado un código de un solo uso (también puedes pulsar el enlace del email).
            Caduca en una hora.
          </CardDescription>
        </CardHeader>
        <CardContent><CodeForm /></CardContent>
      </Card>
      <p className="text-center text-sm text-muted-foreground"><Link href="/envio-expres" className="underline">Usar otro email</Link></p>
    </div>
  );
}
