import { randomUUID } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { createSystemClient } from "@/lib/supabase/admin";
import { getAccess } from "@/modules/access/guards";
import { readUpload, UUID } from "@/modules/orders/files";
import { rpcErrorMessage } from "@/modules/security/rpc-error";
import { madridLocalToIso } from "@/lib/time";

/**
 * Registro del pago en Venezuela (manual en v1). Requiere personal con MFA y
 * orders.approve_payout. El justificante se guarda en el bucket privado bajo la
 * carpeta del cliente (para que pueda verlo) y la transición la hace la BD con la
 * sesión del operador (auditoría con autor). Si la BD lo rechaza, se borra el fichero.
 */
const fields = z.object({
  version: z.coerce.number().int().positive(),
  bankReference: z.string().trim().min(4, "Indica la referencia bancaria o el hash de la transacción.").max(66),
  paidAt: z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/, "Fecha no válida."),
});

export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!UUID.test(id)) return NextResponse.json({ error: "Operación inexistente." }, { status: 404 });
  const access = await getAccess();
  if (!access?.isStaff || access.aal !== "aal2" || !access.permissions.includes("orders.approve_payout")) {
    return NextResponse.json({ error: "No autorizado." }, { status: 403 });
  }
  const supabase = await createClient();
  const { data: order } = await supabase.from("remittance_orders").select("id, user_id, status").eq("id", id).maybeSingle();
  if (!order) return NextResponse.json({ error: "Operación inexistente." }, { status: 404 });

  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return NextResponse.json({ error: "Solicitud no válida." }, { status: 400 });
  }
  const parsed = fields.safeParse({
    version: form.get("version"), bankReference: form.get("bankReference"), paidAt: form.get("paidAt"),
  });
  if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Datos no válidos." }, { status: 400 });
  const up = await readUpload(form.get("file"));
  if (!up.ok) return NextResponse.json({ error: up.error }, { status: up.status });

  const path = `${order.user_id}/orders/${id}/payout-${randomUUID()}.${up.ext}`;
  const storage = createSystemClient().storage.from("payout-proofs");
  const { error: upErr } = await storage.upload(path, up.bytes, { contentType: up.mime, upsert: false });
  if (upErr) return NextResponse.json({ error: "No se pudo guardar el justificante." }, { status: 500 });

  const { error } = await supabase.rpc("admin_register_payout", {
    p_order_id: id,
    p_expected_version: parsed.data.version,
    p_path: path,
    p_filename: up.name,
    p_mime: up.mime,
    p_size: up.size,
    p_sha256: up.sha256,
    p_bank_reference: parsed.data.bankReference,
    p_paid_at: madridLocalToIso(parsed.data.paidAt),
  });
  if (error) {
    await storage.remove([path]);
    return NextResponse.json({ error: rpcErrorMessage(error) }, { status: 422 });
  }
  return NextResponse.json({ ok: true });
}
