import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage } from "pdf-lib";
import {
  FRESHNESS_LABEL, fmtAge, fmtAmount, fmtDate, fmtDateTime, fmtPct, fmtRate, type DailyReportSummary,
} from "./summary";

/**
 * PDF del informe diario. Se genera en servidor a partir del resumen guardado en la BD
 * (no consulta nada más): el PDF y la pantalla muestran exactamente los mismos datos.
 * Fuentes estándar (WinAnsi): se normalizan los caracteres que no admiten.
 */
const A4 = { w: 595.28, h: 841.89 };
const M = 42;
const INK = rgb(0.063, 0.176, 0.275);
const MUTED = rgb(0.42, 0.45, 0.52);
const BRAND = rgb(0.086, 0.549, 0.514);
const WARN = rgb(0.72, 0.38, 0.02);
const LINE = rgb(0.86, 0.88, 0.91);

export function pdfSafe(text: string): string {
  return text
    .replace(/[   ]/g, " ")
    .replace(/[–—−]/g, "-")
    .replace(/[‘’]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/…/g, "...")
    .replace(/[^\x20-\x7e -ÿ€•]/g, "?");
}

class Writer {
  page!: PDFPage;
  y = 0;
  constructor(private doc: PDFDocument, private font: PDFFont, private bold: PDFFont, private footer: string) {
    this.newPage();
  }
  newPage() {
    this.page = this.doc.addPage([A4.w, A4.h]);
    this.y = A4.h - M;
    this.page.drawText(pdfSafe(this.footer), { x: M, y: 22, size: 7.5, font: this.font, color: MUTED });
  }
  ensure(h: number) {
    if (this.y - h < 48) this.newPage();
  }
  text(t: string, opts: { size?: number; bold?: boolean; color?: ReturnType<typeof rgb>; x?: number; gap?: number } = {}) {
    const size = opts.size ?? 9.5;
    const font = opts.bold ? this.bold : this.font;
    const maxW = A4.w - M - (opts.x ?? M);
    // Ajuste de línea simple por palabras
    const words = pdfSafe(t).split(" ");
    let line = "";
    const lines: string[] = [];
    for (const w of words) {
      const cand = line ? `${line} ${w}` : w;
      if (font.widthOfTextAtSize(cand, size) > maxW && line) {
        lines.push(line);
        line = w;
      } else line = cand;
    }
    if (line) lines.push(line);
    for (const l of lines) {
      this.ensure(size + 4);
      this.page.drawText(l, { x: opts.x ?? M, y: this.y - size, size, font, color: opts.color ?? INK });
      this.y -= size + 4;
    }
    this.y -= opts.gap ?? 0;
  }
  heading(t: string) {
    this.ensure(30);
    this.y -= 8;
    this.text(t, { size: 12, bold: true, color: BRAND, gap: 2 });
    this.page.drawLine({ start: { x: M, y: this.y }, end: { x: A4.w - M, y: this.y }, thickness: 0.6, color: LINE });
    this.y -= 6;
  }
  table(cols: { label: string; w: number; align?: "right" }[], rows: string[][], opts: { highlight?: (r: number) => boolean } = {}) {
    const size = 8.5;
    const rowH = 15;
    const draw = (cells: string[], font: PDFFont, color: ReturnType<typeof rgb>) => {
      this.ensure(rowH);
      let x = M;
      cells.forEach((c, i) => {
        const col = cols[i];
        let s = pdfSafe(c);
        while (s.length > 1 && font.widthOfTextAtSize(s, size) > col.w - 6) s = `${s.slice(0, -2)}.`;
        const tw = font.widthOfTextAtSize(s, size);
        this.page.drawText(s, { x: col.align === "right" ? x + col.w - tw - 4 : x + 2, y: this.y - 10.5, size, font, color });
        x += col.w;
      });
      this.y -= rowH;
      this.page.drawLine({ start: { x: M, y: this.y + 2 }, end: { x: M + cols.reduce((a, c) => a + c.w, 0), y: this.y + 2 }, thickness: 0.4, color: LINE });
    };
    draw(cols.map((c) => c.label), this.bold, MUTED);
    rows.forEach((r, i) => draw(r, this.font, opts.highlight?.(i) ? WARN : INK));
    this.y -= 6;
  }
}

export async function renderDailyReportPdf(s: DailyReportSummary): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  doc.setTitle(`Informe diario de divisas ${s.report_date}`);
  doc.setAuthor("YUYO");
  doc.setCreator("YUYO");
  doc.setProducer("YUYO");
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const demo = s.environment !== "production";
  const w = new Writer(doc, font, bold,
    `YUYO · Informe interno y confidencial · ${fmtDate(s.report_date)}${demo ? " · ENTORNO DEMO: sin dinero real" : ""}`);

  w.text("YUYO", { size: 10, bold: true, color: BRAND });
  w.text(`Informe diario de divisas · ${fmtDate(s.report_date)}`, { size: 18, bold: true, gap: 2 });
  w.text(`Datos hasta ${fmtDateTime(s.cutoff)} (hora de Madrid). Generado el ${fmtDateTime(s.generated_at)}.`, { color: MUTED, gap: 4 });
  if (demo) w.text("Entorno de demostración: las cifras no corresponden a operaciones reales.", { color: WARN, bold: true, gap: 2 });

  // Alertas
  w.heading("Alertas");
  if (s.alerts.length === 0) w.text("Sin alertas.");
  else s.alerts.forEach((a) => w.text(`• ${a}`, { color: WARN }));

  // Tasas propuestas
  w.heading("Tasas propuestas (requieren creación y activación manual)");
  for (const cur of ["EUR", "USD", "CAD"] as const) {
    const p = s.proposals[cur];
    if (!p) continue;
    if (p.status === "unavailable") {
      w.text(`${cur}/VES: sin propuesta. ${p.reason}${p.source ? ` (${p.source})` : ""}`, { color: WARN });
      continue;
    }
    w.text(`${cur}/VES: ${fmtRate(p.rate)} Bs. por ${cur}`, { size: 11, bold: true });
    w.text(
      `Referencia ${p.source}: ${fmtRate(p.reference_value)} (${fmtDateTime(p.reference_observed_at)}) · margen ${fmtAmount(p.margin_percent)} %` +
        (p.active_rate != null ? ` · tasa activa ${fmtRate(p.active_rate)} (${fmtPct(p.vs_active_percent)})` : " · sin tasa activa"),
      { color: MUTED },
    );
    w.text(`Escenarios: ${p.scenarios.map((x) => `${fmtAmount(x.margin_percent)} % = ${fmtRate(x.rate)}`).join("   ·   ")}`, { color: MUTED, gap: 4 });
  }

  // Fuentes
  w.heading("Indicadores por fuente");
  w.table(
    [
      { label: "Fuente", w: 118 }, { label: "Par", w: 48 }, { label: "Valor", w: 70, align: "right" },
      { label: "24 h", w: 54, align: "right" }, { label: "Mín. 7 d", w: 62, align: "right" },
      { label: "Máx. 7 d", w: 62, align: "right" }, { label: "Antigüedad", w: 52, align: "right" }, { label: "Estado", w: 45.28 },
    ],
    s.sources.map((r) => [
      r.name, `${r.base}/${r.quote}`, fmtRate(r.value), fmtPct(r.change_24h_percent), fmtRate(r.min7), fmtRate(r.max7),
      fmtAge(r.age_minutes), FRESHNESS_LABEL[r.freshness],
    ]),
    { highlight: (i) => s.sources[i].freshness !== "fresh" },
  );
  if (s.sources.some((r) => r.code === "yadio_cad")) {
    w.text("Datos de Yadio CAD: yadio.io (https://yadio.io).", { size: 8, color: MUTED });
  }
  if (s.usd_gap) {
    w.text(`Brecha entre referencias en dólares: ${fmtPct(s.usd_gap.gap_percent)} (${s.usd_gap.min_source} ${fmtRate(s.usd_gap.min_value)} frente a ${s.usd_gap.max_source} ${fmtRate(s.usd_gap.max_value)}).`, { color: MUTED });
  }
  w.text("Cada fuente se muestra con su propio dato y antigüedad. Un dato antiguo o ausente nunca se sustituye por el de otra fuente.", { size: 8, color: MUTED });

  // Tasas activas
  w.heading("Tasas comerciales APRADA activas");
  if (s.commercial_rates.length === 0) w.text("No hay tasas activas.");
  else
    w.table(
      [{ label: "Moneda", w: 70 }, { label: "Tasa", w: 90, align: "right" }, { label: "Referencia", w: 90, align: "right" }, { label: "Fuente", w: 120 }, { label: "Activa desde", w: 141.28 }],
      s.commercial_rates.map((c) => [c.currency, fmtRate(c.rate), fmtRate(c.reference_rate), c.reference_source ?? "—", fmtDateTime(c.activated_at)]),
    );

  // Actividad
  w.heading(`Actividad del ${fmtDate(s.activity.date)}`);
  w.text(`Órdenes creadas: ${s.activity.orders_created} · Pagos enviados: ${s.activity.payouts_sent} · Operaciones abiertas ahora: ${s.activity.open_orders}`);
  if (s.activity.by_currency.length > 0)
    w.table(
      [{ label: "Moneda", w: 70 }, { label: "Volumen enviado", w: 110, align: "right" }, { label: "Bs. pagados", w: 120, align: "right" }, { label: "Comisiones", w: 105, align: "right" }, { label: "Margen cambiario", w: 106.28, align: "right" }],
      s.activity.by_currency.map((b) => [b.currency, fmtAmount(b.send_volume), fmtAmount(b.ves_paid), fmtAmount(b.fees), fmtAmount(b.fx_margin)]),
    );

  w.heading("Liquidez para pagos en Venezuela");
  w.text(`Disponible: ${fmtAmount(s.liquidity_ves.available)} Bs. · Reservado para operaciones en curso: ${fmtAmount(s.liquidity_ves.reserved)} Bs. · Cuentas activas: ${s.liquidity_ves.accounts}`);

  return doc.save();
}
