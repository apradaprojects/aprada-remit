"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { requireUser } from "@/modules/access/guards";
import { sealIdentifier } from "@/modules/security/sealed";
import { rpcErrorMessage } from "@/modules/security/rpc-error";
import { formValues, zodFieldErrors, type ActionState } from "@/components/form/action-state";
import { PROFILE_DOCUMENT_TYPES } from "@/lib/countries";

const opt = (max: number) => z.string().trim().max(max).optional().default("");

const profileSchema = z.object({
  firstName: z.string().trim().min(1, "Obligatorio").max(80),
  lastName: z.string().trim().min(1, "Obligatorio").max(80),
  phone: z
    .string()
    .transform((v) => v.replace(/[\s().-]/g, ""))
    .pipe(z.string().regex(/^\+[1-9][0-9]{6,14}$/, "Formato internacional, p. ej. +34600111222")),
  country: z.string().regex(/^[A-Z]{2}$/, "Selecciona un país"),
  addressLine1: z.string().trim().min(3, "Obligatorio").max(160),
  addressLine2: opt(160),
  city: z.string().trim().min(1, "Obligatorio").max(80),
  postalCode: z.string().trim().min(3, "Obligatorio").max(16),
  region: opt(80),
});

export async function updateProfileAction(_: ActionState, formData: FormData): Promise<ActionState> {
  const user = await requireUser("/cuenta/perfil");
  const values = formValues(formData);
  const parsed = profileSchema.safeParse(values);
  if (!parsed.success) return { fieldErrors: zodFieldErrors(parsed.error.issues), values };
  const d = parsed.data;
  const supabase = await createClient();
  const { data: current } = await supabase.from("user_profiles").select("preferred_locale").eq("user_id", user.id).single();
  const { error } = await supabase.rpc("update_my_profile", {
    p_first_name: d.firstName,
    p_last_name: d.lastName,
    p_phone: d.phone,
    p_country_of_residence: d.country,
    p_address_line1: d.addressLine1,
    p_address_line2: d.addressLine2,
    p_city: d.city,
    p_postal_code: d.postalCode,
    p_region: d.region,
    p_preferred_locale: current?.preferred_locale ?? "es",
  });
  if (error) return { error: rpcErrorMessage(error), values };
  revalidatePath("/cuenta", "layout");
  return { ok: "Perfil actualizado." };
}

const identitySchema = z.object({
  documentType: z.enum(Object.keys(PROFILE_DOCUMENT_TYPES) as [keyof typeof PROFILE_DOCUMENT_TYPES]),
  documentCountry: z.string().regex(/^[A-Z]{2}$/, "Selecciona un país"),
  documentNumber: z
    .string()
    .transform((v) => v.replace(/[\s.-]/g, "").toUpperCase())
    .pipe(z.string().regex(/^[A-Z0-9]{5,20}$/, "Número de documento no válido")),
  dateOfBirth: z.iso.date("Fecha no válida"),
});

export async function updateIdentityAction(_: ActionState, formData: FormData): Promise<ActionState> {
  await requireUser("/cuenta/perfil");
  // El número de documento nunca se devuelve al navegador, ni siquiera tras un error.
  const values = formValues(formData, ["documentNumber"]);
  const parsed = identitySchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { fieldErrors: zodFieldErrors(parsed.error.issues), values };
  const d = parsed.data;
  const sealed = sealIdentifier(d.documentNumber);
  const supabase = await createClient();
  const { data: applied, error } = await supabase.rpc("update_my_identity_document", {
    p_document_type: d.documentType,
    p_document_country: d.documentCountry,
    p_document_number_enc: sealed.enc,
    p_document_number_hash: sealed.hash,
    p_document_last4: sealed.last4,
    p_date_of_birth: d.dateOfBirth,
  });
  if (error) return { error: rpcErrorMessage(error), values };
  // false = documento ya vinculado a otra cuenta (la BD lo deja auditado)
  if (applied === false) return { error: "No se pudo registrar el documento. Contacta con soporte.", values };
  revalidatePath("/cuenta", "layout");
  return { ok: "Datos de identidad guardados." };
}
