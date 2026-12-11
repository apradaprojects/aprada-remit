"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { madridLocalToIso } from "@/lib/time";
import { requireStaff } from "@/modules/access/guards";
import { rpcErrorCode, rpcErrorMessage } from "@/modules/security/rpc-error";
import { formValues, zodFieldErrors, type ActionState } from "@/components/form/action-state";

/**
 * FX CONTROL. Los valores manuales quedan registrados con su autor y no se editan:
 * un error se corrige con una nueva observación. La BD repite todas las validaciones.
 */
const code = z.string().regex(/^[a-z0-9_]{2,40}$/, "Elige una fuente");
const observationSchema = z.object({
  source: code,
  value: z
    .string()
    .trim()
    .transform((v) => v.replace(/\s/g, "").replace(/\.(?=.*[.,])/g, "").replace(",", "."))
    .pipe(z.string().regex(/^\d{1,9}(\.\d{1,8})?$/, "Valor no válido (hasta 8 decimales)")),
  observedAt: z.string().trim().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/, "Indica la fecha y hora del dato"),
  note: z.string().trim().max(300).optional().default(""),
});

export async function recordObservationAction(_: ActionState, formData: FormData): Promise<ActionState> {
  await requireStaff("fx.manage");
  const values = formValues(formData, ["acknowledge"]);
  const p = observationSchema.safeParse(values);
  if (!p.success) return { fieldErrors: zodFieldErrors(p.error.issues), values };
  const supabase = await createClient();
  const { error } = await supabase.rpc("admin_record_fx_observation", {
    p_source_code: p.data.source,
    p_value: p.data.value,
    p_observed_at: madridLocalToIso(p.data.observedAt),
    p_note: p.data.note,
    p_acknowledge_jump: formData.get("acknowledge") === "on",
  });
  if (error) return { error: rpcErrorMessage(error), values, data: { needsAck: rpcErrorCode(error) === "JUMP" } };
  revalidatePath("/admin/fx", "layout");
  return { ok: `Dato registrado: ${p.data.source} = ${p.data.value.replace(".", ",")}.` };
}

const sourceSchema = z.object({
  code,
  refresh: z.coerce.number().int().min(5, "Mínimo 5 min").max(10080),
  stale: z.coerce.number().int().min(15, "Mínimo 15 min").max(20160),
  reliability: z.coerce.number().min(0).max(100),
  notes: z.string().trim().max(500).optional().default(""),
});

export async function updateSourceAction(_: ActionState, formData: FormData): Promise<ActionState> {
  await requireStaff("fx.manage");
  const values = formValues(formData);
  const p = sourceSchema.safeParse(values);
  if (!p.success) return { fieldErrors: zodFieldErrors(p.error.issues), values };
  const supabase = await createClient();
  const { error } = await supabase.rpc("admin_update_fx_source", {
    p_code: p.data.code,
    p_is_enabled: formData.get("enabled") === "on",
    p_refresh_minutes: p.data.refresh,
    p_stale_minutes: p.data.stale,
    p_reliability: p.data.reliability / 100,
    p_terms_verified: formData.get("termsVerified") === "on",
    p_notes: p.data.notes,
  });
  if (error) return { error: rpcErrorMessage(error), values };
  revalidatePath("/admin/fx", "layout");
  return { ok: "Configuración guardada." };
}
