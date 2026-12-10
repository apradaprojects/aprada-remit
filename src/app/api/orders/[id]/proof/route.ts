import { randomUUID } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createSystemClient } from "@/lib/supabase/admin";
import { createMemoryRateLimiter } from "@/lib/rate-limit";
import { readUpload, UUID } from "@/modules/orders/files";
import { rpcErrorMessage } from "@/modules/security/rpc-error";

/**
 * Comprobante de pago del cliente. El servidor valida sesión, propiedad de la orden,
 * tamaño y tipo real; calcula el SHA-256 (detección de comprobantes reutilizados),
 * guarda el fichero en el bucket privado y registra el comprobante con la sesión del
 * cliente (la BD vuelve a comprobar estado, plazo, límite y duplicados). Si la BD
 * lo rechaza, el fichero se elimina: no quedan ficheros huérfanos.
 */
const limiter = createMemoryRateLimiter(20, 60 * 60_000);

export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!UUID.test(id)) return NextResponse.json({ error: "Operación inexistente." }, { status: 404 });
  const supabase = await createClient();
  const { data: claims } = await supabase.auth.getClaims();
  const userId = claims?.claims?.sub as string | undefined;
  if (!userId) return NextResponse.json({ error: "Sesión no válida." }, { status: 401 });
  if (!limiter.check(`proof:${userId}`).allowed) {
    return NextResponse.json({ error: "Demasiadas subidas. Inténtalo más tarde." }, { status: 429 });
  }
  const { data: order } = await supabase.from("remittance_orders").select("id, user_id, status").eq("id", id).maybeSingle();
  if (!order || order.user_id !== userId) return NextResponse.json({ error: "Operación inexistente." }, { status: 404 });
  if (!["pending_payment", "proof_uploaded", "payment_not_found"].includes(order.status)) {
    return NextResponse.json({ error: "La operación no admite comprobantes en su estado actual." }, { status: 409 });
  }

  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return NextResponse.json({ error: "Solicitud no válida." }, { status: 400 });
  }
  const up = await readUpload(form.get("file"));
  if (!up.ok) return NextResponse.json({ error: up.error }, { status: up.status });

  const path = `${userId}/orders/${id}/${randomUUID()}.${up.ext}`;
  const storage = createSystemClient().storage.from("payment-proofs");
  const { error: upErr } = await storage.upload(path, up.bytes, { contentType: up.mime, upsert: false });
  if (upErr) return NextResponse.json({ error: "No se pudo guardar el fichero." }, { status: 500 });

  const { data: proofId, error } = await supabase.rpc("submit_payment_proof", {
    p_order_id: id, p_path: path, p_filename: up.name, p_mime: up.mime, p_size: up.size, p_sha256: up.sha256,
  });
  if (error || !proofId) {
    await storage.remove([path]);
    // proofId nulo = comprobante ya usado en otra operación (la BD lo deja auditado)
    const message = error ? rpcErrorMessage(error) : "Este comprobante ya se ha usado en otra operación.";
    return NextResponse.json({ error: message }, { status: 422 });
  }
  return NextResponse.json({ id: proofId });
}
