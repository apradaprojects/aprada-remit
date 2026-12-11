"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { requireUser } from "@/modules/access/guards";
import { sealIdentifier, sealWallet } from "@/modules/security/sealed";
import { walletHint } from "@/modules/beneficiaries/wallet";
import { rpcErrorMessage } from "@/modules/security/rpc-error";
import { beneficiarySchema, checkPayout, isValidVeDocument, payoutSchema } from "@/modules/beneficiaries/validation";
import { formValues, zodFieldErrors, type ActionState } from "@/components/form/action-state";

// Los números tecleados se devuelven solo para repintar el formulario de quien los escribió
// tras un error de validación (no se guardan en claro en ningún sitio).
const SENSITIVE: string[] = [];

const NO_WALLET = { p_crypto_network: null, p_wallet_address_enc: null, p_wallet_address_hash: null, p_wallet_address_hint: null };

function payoutArgs(
  input: z.infer<typeof payoutSchema>,
  normalized: { accountNumber?: string; phone?: string; walletAddress?: string },
) {
  if (input.payoutMethod === "crypto_wallet") {
    const w = sealWallet(normalized.walletAddress!);
    return {
      p_payout_method: "crypto_wallet",
      p_bank_code: null,
      p_account_type: null,
      p_account_number_enc: null,
      p_account_number_hash: null,
      p_account_last4: null,
      p_pago_movil_phone: null,
      p_crypto_network: input.cryptoNetwork,
      p_wallet_address_enc: w.enc,
      p_wallet_address_hash: w.hash,
      p_wallet_address_hint: walletHint(input.cryptoNetwork, normalized.walletAddress!),
    };
  }
  if (input.payoutMethod === "bank_transfer") {
    const acct = sealIdentifier(normalized.accountNumber!);
    return {
      p_payout_method: "bank_transfer",
      p_bank_code: input.bankCode,
      p_account_type: input.accountType,
      p_account_number_enc: acct.enc,
      p_account_number_hash: acct.hash,
      p_account_last4: acct.last4,
      p_pago_movil_phone: null,
      ...NO_WALLET,
    };
  }
  return {
    p_payout_method: "pago_movil",
    p_bank_code: input.bankCode,
    p_account_type: "pago_movil",
    p_account_number_enc: null,
    p_account_number_hash: null,
    p_account_last4: null,
    p_pago_movil_phone: normalized.phone!,
    ...NO_WALLET,
  };
}

export async function createBeneficiaryAction(_: ActionState, formData: FormData): Promise<ActionState> {
  await requireUser("/cuenta/beneficiarios");
  const raw = Object.fromEntries(formData) as Record<string, string>;
  const values = formValues(formData, SENSITIVE);
  const ben = beneficiarySchema.safeParse(raw);
  const pay = payoutSchema.safeParse(raw);
  const fieldErrors = {
    ...(ben.success ? {} : zodFieldErrors(ben.error.issues)),
    ...(pay.success ? {} : zodFieldErrors(pay.error.issues)),
  };
  if (!ben.success || !pay.success) return { fieldErrors, values };
  if (!isValidVeDocument(ben.data.documentType, ben.data.documentNumber)) {
    return { fieldErrors: { documentNumber: "Número de documento no válido para el tipo indicado." }, values };
  }
  const payout = checkPayout(pay.data);
  if (!payout.ok) return { fieldErrors: { [payout.field]: payout.message }, values };
  if (raw.confirmed !== "on") return { fieldErrors: { confirmed: "Confirma que los datos son correctos." }, values };
  if (pay.data.payoutMethod === "crypto_wallet" && raw.networkConfirmed !== "on") {
    return { fieldErrors: { networkConfirmed: "Confirma la red: un envío a otra red se pierde." }, values };
  }

  const doc = sealIdentifier(ben.data.documentNumber);
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("create_beneficiary", {
    p_first_name: ben.data.firstName,
    p_last_name: ben.data.lastName,
    p_alias: ben.data.alias,
    p_document_type: ben.data.documentType,
    p_document_number_enc: doc.enc,
    p_document_number_hash: doc.hash,
    p_document_last4: doc.last4,
    ...payoutArgs(pay.data, payout),
  });
  if (error) return { error: rpcErrorMessage(error), values };
  revalidatePath("/cuenta/beneficiarios");
  redirect(`/cuenta/beneficiarios/${data}`);
}

export async function changeAccountAction(_: ActionState, formData: FormData): Promise<ActionState> {
  await requireUser("/cuenta/beneficiarios");
  const raw = Object.fromEntries(formData) as Record<string, string>;
  const values = formValues(formData, SENSITIVE);
  const id = z.uuid().safeParse(raw.beneficiaryId);
  const pay = payoutSchema.safeParse(raw);
  if (!id.success) return { error: "Beneficiario no válido." };
  if (!pay.success) return { fieldErrors: zodFieldErrors(pay.error.issues), values };
  const payout = checkPayout(pay.data);
  if (!payout.ok) return { fieldErrors: { [payout.field]: payout.message }, values };
  if (raw.confirmed !== "on") return { fieldErrors: { confirmed: "Debes confirmar expresamente el cambio." }, values };
  if (pay.data.payoutMethod === "crypto_wallet" && raw.networkConfirmed !== "on") {
    return { fieldErrors: { networkConfirmed: "Confirma la red: un envío a otra red se pierde." }, values };
  }

  const supabase = await createClient();
  const { error } = await supabase.rpc("change_beneficiary_account", {
    p_beneficiary_id: id.data,
    ...payoutArgs(pay.data, payout),
    p_confirmed: true,
  });
  if (error) return { error: rpcErrorMessage(error), values };
  revalidatePath(`/cuenta/beneficiarios/${id.data}`);
  return { ok: "Cuenta actualizada. Los próximos envíos irán a la nueva cuenta." };
}

export async function updateAliasAction(formData: FormData) {
  await requireUser("/cuenta/beneficiarios");
  const id = z.uuid().parse(formData.get("beneficiaryId"));
  const alias = z.string().trim().max(60).parse(formData.get("alias") ?? "");
  const supabase = await createClient();
  const { error } = await supabase.rpc("update_beneficiary_alias", { p_beneficiary_id: id, p_alias: alias });
  if (error) throw new Error(rpcErrorMessage(error));
  revalidatePath(`/cuenta/beneficiarios/${id}`);
}

export async function setArchivedAction(formData: FormData) {
  await requireUser("/cuenta/beneficiarios");
  const id = z.uuid().parse(formData.get("beneficiaryId"));
  const archived = formData.get("archived") === "true";
  const supabase = await createClient();
  const { error } = await supabase.rpc("set_beneficiary_archived", { p_beneficiary_id: id, p_archived: archived });
  if (error) throw new Error(rpcErrorMessage(error));
  revalidatePath("/cuenta/beneficiarios");
  revalidatePath(`/cuenta/beneficiarios/${id}`);
}
