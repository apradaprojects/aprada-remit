import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Logo } from "@/components/brand/logo";
import { getAccess, staffMfaFresh } from "@/modules/access/guards";
import { MfaClient } from "./mfa-client";

export const metadata: Metadata = { title: "Verificación en dos pasos" };

export default async function MfaPage() {
  const access = await getAccess();
  if (!access) redirect("/login?next=/admin");
  if (!access.isStaff) redirect("/cuenta");
  // Con AAL2 reciente no hace falta; si han pasado 12 h se vuelve a pedir el código
  if (access.aal === "aal2" && (await staffMfaFresh())) redirect("/admin");

  return (
    <main className="flex flex-1 flex-col items-center bg-navy-950 px-4 py-12 text-white">
      <Logo inverted />
      <div className="mt-10 w-full max-w-sm">
        <MfaClient />
      </div>
    </main>
  );
}
