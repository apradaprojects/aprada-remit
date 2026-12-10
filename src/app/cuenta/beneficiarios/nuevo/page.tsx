import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { createClient } from "@/lib/supabase/server";
import { requireUser } from "@/modules/access/guards";
import { BeneficiaryForm } from "./beneficiary-form";

export default async function NewBeneficiaryPage() {
  await requireUser("/cuenta/beneficiarios/nuevo");
  const supabase = await createClient();
  const { data: banks } = await supabase.from("ve_banks").select("code, name").eq("is_active", true).order("name");
  return (
    <div className="space-y-4">
      <Link href="/cuenta/beneficiarios" className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft className="size-4" />Beneficiarios
      </Link>
      <Card>
        <CardHeader>
          <CardTitle>Nuevo beneficiario</CardTitle>
          <CardDescription>Persona que recibirá el dinero en Venezuela. Los datos bancarios se guardan cifrados.</CardDescription>
        </CardHeader>
        <CardContent>
          <BeneficiaryForm banks={banks ?? []} />
        </CardContent>
      </Card>
    </div>
  );
}
