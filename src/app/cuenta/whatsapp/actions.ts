"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { isDemo } from "@/lib/env";
import { createClient } from "@/lib/supabase/server";
import { requireUser } from "@/modules/access/guards";
import { rpcErrorMessage } from "@/modules/security/rpc-error";
import {
  clearSimulator,
  drainWhatsappOutbox,
  linkCodeHash,
  newLinkCode,
  processInbound,
  simulatorMessages,
  whatsappMode,
} from "@/modules/whatsapp/server";

/** Genera un código de vinculación (10 min). Solo su HMAC llega a la base de datos. */
export async function createLinkCodeAction(): Promise<{ code?: string; expiresAt?: string; error?: string }> {
  await requireUser("/cuenta/whatsapp");
  const code = newLinkCode();
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("set_my_whatsapp_link_code", { p_code_hash: linkCodeHash(code) });
  if (error) return { error: rpcErrorMessage(error) };
  return { code, expiresAt: data as string };
}

export async function unlinkAction(): Promise<void> {
  await requireUser("/cuenta/whatsapp");
  const supabase = await createClient();
  await supabase.rpc("unlink_my_whatsapp");
  revalidatePath("/cuenta/whatsapp");
}

export async function setNotificationsAction(formData: FormData): Promise<void> {
  await requireUser("/cuenta/whatsapp");
  const supabase = await createClient();
  await supabase.rpc("set_my_whatsapp_notifications", { p_enabled: formData.get("enabled") === "on" });
  revalidatePath("/cuenta/whatsapp");
}

// ---------------------------------------------------------------------------
// Simulador (demo): el "móvil" del simulador está ligado a la sesión web del cliente,
// así nadie puede escribir como el número de otra persona.
// ---------------------------------------------------------------------------

function simulatorEnabled() {
  return isDemo || whatsappMode() === "simulator";
}

const sendSchema = z.object({
  text: z.string().max(500),
  optionId: z.string().regex(/^[A-Za-z0-9_-]{1,80}$/).optional(),
});

export type SimMessage = Awaited<ReturnType<typeof simulatorMessages>>[number];

export async function simulatorSendAction(input: { text: string; optionId?: string }): Promise<{ messages: SimMessage[]; error?: string }> {
  const user = await requireUser("/cuenta/whatsapp");
  if (!simulatorEnabled()) return { messages: [], error: "El simulador no está disponible." };
  const parsed = sendSchema.safeParse(input);
  if (!parsed.success || (!parsed.data.text.trim() && !parsed.data.optionId)) {
    return { messages: await simulatorMessages(user.id), error: "Mensaje no válido." };
  }
  const r = await processInbound({ transport: "simulator", userId: user.id }, { text: parsed.data.text, optionId: parsed.data.optionId });
  const error = "rateLimited" in r ? "Demasiados mensajes seguidos. Espera un minuto." : undefined;
  revalidatePath("/cuenta", "layout");
  return { messages: await simulatorMessages(user.id), error };
}

/** Recarga el chat y entrega los avisos de estado pendientes de este cliente. */
export async function simulatorRefreshAction(): Promise<{ messages: SimMessage[] }> {
  const user = await requireUser("/cuenta/whatsapp");
  if (!simulatorEnabled()) return { messages: [] };
  await drainWhatsappOutbox(undefined, user.id).catch(() => null);
  return { messages: await simulatorMessages(user.id) };
}

export async function simulatorResetAction(): Promise<{ messages: SimMessage[] }> {
  const user = await requireUser("/cuenta/whatsapp");
  if (!simulatorEnabled()) return { messages: [] };
  await clearSimulator(user.id);
  return { messages: [] };
}
