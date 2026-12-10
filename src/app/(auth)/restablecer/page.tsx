import type { Metadata } from "next";
import Link from "next/link";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { getCurrentUser } from "@/modules/access/guards";
import { ResetForm } from "./reset-form";

export const metadata: Metadata = { title: "Nueva contraseña" };

export default async function ResetPage() {
  const user = await getCurrentUser();
  return (
    <div className="w-full max-w-sm space-y-6">
      <div className="space-y-1.5 text-center">
        <h1 className="text-2xl font-semibold tracking-tight text-navy-950">Nueva contraseña</h1>
        <p className="text-sm text-muted-foreground">{user?.email ?? ""}</p>
      </div>
      {user ? (
        <ResetForm />
      ) : (
        <Alert variant="destructive">
          <AlertDescription>
            El enlace no es válido o ha caducado. <Link href="/recuperar" className="underline">Solicita uno nuevo</Link>.
          </AlertDescription>
        </Alert>
      )}
    </div>
  );
}
