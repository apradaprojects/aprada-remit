import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { getAccess } from "@/modules/access/guards";

/**
 * Visualización de un documento KYC por el personal. Se descarga con la sesión del
 * propio administrador: las políticas de Storage exigen kyc.review + MFA. No se generan
 * URLs públicas ni compartibles, y la respuesta no se cachea.
 */
export async function GET(request: NextRequest) {
  const path = request.nextUrl.searchParams.get("path") ?? "";
  if (!/^[0-9a-f-]{36}\/kyc\/[0-9a-f-]{36}\.(jpg|png|webp|pdf)$/.test(path)) {
    return NextResponse.json({ error: "Ruta no válida" }, { status: 400 });
  }
  // Solo personal con kyc.review y MFA (además de la política de Storage)
  const access = await getAccess();
  if (!access?.isStaff || access.aal !== "aal2" || !access.permissions.includes("kyc.review")) {
    return NextResponse.json({ error: "No autorizado" }, { status: 403 });
  }
  const supabase = await createClient();
  const { data, error } = await supabase.storage.from("kyc-documents").download(path);
  if (error || !data) return NextResponse.json({ error: "No autorizado o inexistente" }, { status: 404 });
  return new NextResponse(data, {
    headers: {
      "Content-Type": data.type || "application/octet-stream",
      "Cache-Control": "private, no-store",
      "Content-Disposition": "inline",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
