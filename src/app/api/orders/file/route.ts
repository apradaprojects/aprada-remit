import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { ORDER_FILE_PATH } from "@/modules/orders/files";

/**
 * Visor de comprobantes (pago del cliente y justificante del pago en Venezuela).
 * Se descarga con la sesión del usuario: las políticas de Storage solo permiten al
 * dueño de la carpeta o al personal con orders.read + MFA. Sin URLs públicas ni caché.
 */
const BUCKETS = ["payment-proofs", "payout-proofs"] as const;

export async function GET(request: NextRequest) {
  const bucket = request.nextUrl.searchParams.get("bucket") ?? "";
  const path = request.nextUrl.searchParams.get("path") ?? "";
  if (!(BUCKETS as readonly string[]).includes(bucket) || !ORDER_FILE_PATH.test(path)) {
    return NextResponse.json({ error: "Ruta no válida" }, { status: 400 });
  }
  const supabase = await createClient();
  const { data: claims } = await supabase.auth.getClaims();
  if (!claims?.claims?.sub) return NextResponse.json({ error: "Sesión no válida" }, { status: 401 });
  const { data, error } = await supabase.storage.from(bucket).download(path);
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
