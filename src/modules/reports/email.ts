import "server-only";

/**
 * Envío de correo transaccional. Proveedores soportados (ninguna clave se inventa):
 *  - brevo: API v3 de Brevo (POST https://api.brevo.com/v3/smtp/email, cabecera api-key).
 *           Requiere BREVO_API_KEY y REPORT_EMAIL_FROM con un remitente verificado en Brevo.
 *  - mailpit: SOLO desarrollo local (API de envío de Mailpit en MAILPIT_API_URL).
 *  - ninguno: el informe queda generado y se anota «envío pendiente de proveedor».
 */
export type Attachment = { name: string; contentBase64: string };
export type Email = { to: string[]; subject: string; html: string; text: string; attachments?: Attachment[] };
export type SendResult = { ok: true; provider: string; messageId?: string } | { ok: false; error: string; configured: boolean };

export function emailProvider(): "brevo" | "mailpit" | null {
  if (process.env.BREVO_API_KEY && process.env.REPORT_EMAIL_FROM) return "brevo";
  if (process.env.MAILPIT_API_URL && process.env.NEXT_PUBLIC_APP_ENV !== "production") return "mailpit";
  return null;
}

export async function sendEmail(mail: Email, fetchImpl: typeof fetch = fetch): Promise<SendResult> {
  const provider = emailProvider();
  const from = process.env.REPORT_EMAIL_FROM ?? "informes@apradaremit.test";
  if (!provider) return { ok: false, configured: false, error: "Envío pendiente: no hay proveedor de correo configurado." };
  try {
    if (provider === "brevo") {
      const res = await fetchImpl("https://api.brevo.com/v3/smtp/email", {
        method: "POST",
        headers: { "api-key": process.env.BREVO_API_KEY!, "content-type": "application/json", accept: "application/json" },
        body: JSON.stringify({
          sender: { email: from, name: "APRADA REMIT" },
          to: mail.to.map((email) => ({ email })),
          subject: mail.subject,
          htmlContent: mail.html,
          textContent: mail.text,
          attachment: mail.attachments?.map((a) => ({ name: a.name, content: a.contentBase64 })),
        }),
        signal: AbortSignal.timeout(20_000),
      });
      if (!res.ok) return { ok: false, configured: true, error: `Brevo respondió HTTP ${res.status}` };
      const body = (await res.json().catch(() => ({}))) as { messageId?: string };
      return { ok: true, provider, messageId: body.messageId };
    }
    const res = await fetchImpl(`${process.env.MAILPIT_API_URL!.replace(/\/$/, "")}/api/v1/send`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        From: { Email: from, Name: "APRADA REMIT" },
        To: mail.to.map((Email) => ({ Email })),
        Subject: mail.subject,
        HTML: mail.html,
        Text: mail.text,
        Attachments: mail.attachments?.map((a) => ({ Filename: a.name, Content: a.contentBase64, ContentType: "application/pdf" })),
      }),
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) return { ok: false, configured: true, error: `Mailpit respondió HTTP ${res.status}` };
    const body = (await res.json().catch(() => ({}))) as { ID?: string };
    return { ok: true, provider, messageId: body.ID };
  } catch (e) {
    return { ok: false, configured: true, error: `Fallo de envío: ${(e as Error).message}`.slice(0, 300) };
  }
}
