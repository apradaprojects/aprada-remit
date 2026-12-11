"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { requireStaff } from "@/modules/access/guards";
import { rpcErrorMessage } from "@/modules/security/rpc-error";
import { formValues, type ActionState } from "@/components/form/action-state";

/**
 * Public Rate Sharing. El contenido lo construye la BD con los datos vigentes (no se
 * teclean valores): solo indicadores con dato fresco y tasas APRADA activas. Nada de
 * márgenes, costes ni datos de clientes. Requiere aprobación y activación.
 */
const createSchema = z.object({
  title: z.string().trim().min(5, "Mínimo 5 caracteres").max(120),
  note: z.string().trim().max(280).optional().default(""),
  hours: z.coerce.number().int().min(1).max(72),
});

export async function createPublicationAction(_: ActionState, formData: FormData): Promise<ActionState> {
  await requireStaff("publications.manage");
  const values = formValues(formData);
  const p = createSchema.safeParse(values);
  if (!p.success) return { error: p.error.issues[0]?.message ?? "Datos no válidos.", values };
  const indicators = formData.getAll("indicators").map(String).filter((c) => /^[a-z0-9_]{2,40}$/.test(c));
  const supabase = await createClient();
  const { error } = await supabase.rpc("admin_create_publication", {
    p_title: p.data.title, p_indicator_codes: indicators, p_include_commercial: formData.get("commercial") === "on",
    p_note: p.data.note, p_valid_hours: p.data.hours,
  });
  if (error) return { error: rpcErrorMessage(error), values };
  revalidatePath("/admin/publicaciones");
  return { ok: "Borrador creado. Revísalo y apruébalo para poder activarlo." };
}

export async function publicationStatusAction(_: ActionState, formData: FormData): Promise<ActionState> {
  await requireStaff("publications.approve");
  const id = z.uuid().safeParse(formData.get("id"));
  const action = z.enum(["approve", "activate", "disable"]).safeParse(formData.get("intent"));
  if (!id.success || !action.success) return { error: "Petición no válida." };
  const supabase = await createClient();
  const { error } = await supabase.rpc("admin_set_publication_status", {
    p_id: id.data, p_action: action.data, p_reason: String(formData.get("reason") ?? "") || null,
  });
  if (error) return { error: rpcErrorMessage(error) };
  revalidatePath("/admin/publicaciones");
  return { ok: { approve: "Aprobada.", activate: "Publicada.", disable: "Desactivada." }[action.data] };
}
