import { NextResponse, type NextRequest } from "next/server";
import { createSystemClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { UUID } from "@/modules/orders/files";
import { ensureReportPdf } from "@/modules/reports/pipeline";

/**
 * Descarga del PDF del informe diario. La autorización se comprueba con la sesión del
 * usuario (RLS: reports.read + MFA); el fichero se lee del bucket privado en servidor.
 */
export async function GET(_: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!UUID.test(id)) return NextResponse.json({ error: "not_found" }, { status: 404 });
  const supabase = await createClient();
  const { data: row } = await supabase.from("daily_fx_reports").select("id, report_date").eq("id", id).maybeSingle();
  if (!row) return NextResponse.json({ error: "not_found" }, { status: 404 });
  try {
    const { bytes } = await ensureReportPdf(createSystemClient(), id);
    return new NextResponse(Buffer.from(bytes), {
      headers: {
        "content-type": "application/pdf",
        "content-disposition": `attachment; filename="informe-divisas-${row.report_date}.pdf"`,
        "cache-control": "private, no-store",
        "x-content-type-options": "nosniff",
      },
    });
  } catch {
    return NextResponse.json({ error: "pdf_failed" }, { status: 500 });
  }
}
