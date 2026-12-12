import "server-only";
import { randomBytes } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { sendEmail } from "./email";
import { renderDailyReportPdf } from "./pdf";
import { fmtDate, fmtRate, type DailyReportSummary } from "./summary";

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

/** Genera el PDF del informe (si falta), lo guarda en el bucket privado y lo devuelve. */
export async function ensureReportPdf(db: SupabaseClient, reportId: string): Promise<{ path: string; bytes: Uint8Array; summary: DailyReportSummary }> {
  const { data: r, error } = await db.from("daily_fx_reports").select("id, report_date, summary, pdf_storage_path").eq("id", reportId).single();
  if (error || !r?.summary) throw new Error("Informe no encontrado o sin generar.");
  const summary = r.summary as DailyReportSummary;
  if (r.pdf_storage_path) {
    const dl = await db.storage.from("fx-reports").download(r.pdf_storage_path);
    if (!dl.error) return { path: r.pdf_storage_path, bytes: new Uint8Array(await dl.data.arrayBuffer()), summary };
  }
  const bytes = await renderDailyReportPdf(summary);
  const [y, m] = String(r.report_date).split("-");
  const path = `${y}/${m}/informe-${r.report_date}-${randomBytes(4).toString("hex")}.pdf`;
  const up = await db.storage.from("fx-reports").upload(path, bytes, { contentType: "application/pdf", upsert: false });
  if (up.error) throw new Error(`No se pudo guardar el PDF: ${up.error.message}`);
  const set = await db.rpc("system_set_report_pdf", { p_id: reportId, p_path: path });
  if (set.error) {
    await db.storage.from("fx-reports").remove([path]);
    throw new Error(set.error.message);
  }
  return { path, bytes, summary };
}

export function reportEmail(summary: DailyReportSummary) {
  const date = fmtDate(summary.report_date);
  const lines = (["EUR", "USD", "CAD"] as const).map((c) => {
    const p = summary.proposals[c];
    return p?.status === "proposed" ? `${c}/VES propuesta: ${fmtRate(p.rate)} (referencia ${p.source})` : `${c}/VES: sin propuesta${p ? ` (${p.reason})` : ""}`;
  });
  const alerts = summary.alerts.length ? summary.alerts : ["Sin alertas."];
  const demo = summary.environment !== "production" ? " [DEMO]" : "";
  const text = [`Informe diario de divisas ${date}${demo}`, "", ...lines, "", "Alertas:", ...alerts.map((a) => `- ${a}`), "",
    "Las tasas propuestas no se activan automáticamente. Detalle completo en el PDF adjunto y en el Back Office."].join("\n");
  const html = `<div style="font-family:Arial,sans-serif;color:#17203a"><h2 style="margin:0 0 8px">Informe diario de divisas ${esc(date)}${esc(demo)}</h2>
<ul>${lines.map((l) => `<li>${esc(l)}</li>`).join("")}</ul><p><strong>Alertas</strong></p><ul>${alerts.map((a) => `<li>${esc(a)}</li>`).join("")}</ul>
<p style="color:#6b7280;font-size:12px">Las tasas propuestas no se activan automáticamente. Detalle completo en el PDF adjunto y en el Back Office. Documento interno y confidencial.</p></div>`;
  return { subject: `APRADA REMIT · Informe de divisas ${date}${demo}`, text, html };
}

/** PDF + envío a los destinatarios. Registra el resultado en la BD. */
export async function deliverReport(db: SupabaseClient, reportId: string, recipients: string[]) {
  const { bytes, summary } = await ensureReportPdf(db, reportId);
  if (recipients.length === 0) {
    await db.rpc("system_mark_report_failed", { p_id: reportId, p_error: "Envío pendiente: no hay destinatarios configurados.", p_keep_status: true });
    return { sent: false, reason: "Sin destinatarios" };
  }
  const mail = reportEmail(summary);
  const res = await sendEmail({
    to: recipients, ...mail,
    attachments: [{ name: `informe-divisas-${summary.report_date}.pdf`, contentBase64: Buffer.from(bytes).toString("base64") }],
  });
  if (res.ok) {
    await db.rpc("system_mark_report_sent", { p_id: reportId, p_recipients: recipients });
    return { sent: true, provider: res.provider };
  }
  await db.rpc("system_mark_report_failed", { p_id: reportId, p_error: res.error, p_keep_status: !res.configured });
  return { sent: false, reason: res.error };
}

/** Ejecución programada (08:00 Madrid): genera, guarda el PDF y envía si hay proveedor. */
export async function runScheduledReport(db: SupabaseClient) {
  const { data: due, error } = await db.rpc("system_daily_report_due");
  if (error) throw new Error(error.message);
  if (!due) return null;
  const gen = await db.rpc("system_generate_daily_report", { p_date: due });
  if (gen.error) throw new Error(gen.error.message);
  const id = gen.data as string;
  try {
    const { data: setting } = await db.from("platform_settings").select("value").eq("key", "report_recipients").single();
    const { data: rep } = await db.from("daily_fx_reports").select("status").eq("id", id).single();
    if (rep?.status === "sent") {
      await ensureReportPdf(db, id);
      return { date: due, id, sent: true };
    }
    return { date: due, id, ...(await deliverReport(db, id, (setting?.value as string[]) ?? [])) };
  } catch (e) {
    await db.rpc("system_mark_report_failed", { p_id: id, p_error: (e as Error).message, p_keep_status: false });
    return { date: due, id, sent: false, reason: (e as Error).message };
  }
}
