import { createHash } from "node:crypto";
import { PDFDocument, StandardFonts, rgb } from "pdf-lib";

/**
 * Justificantes ficticios en PDF para el historial de DEMOSTRACIÓN.
 * Llevan una marca de agua «DEMO» y datos inventados: no son documentos bancarios reales.
 */

export interface DemoReceipt {
  bytes: Uint8Array;
  size: number;
  sha256: string;
  filename: string;
}

interface ReceiptInput {
  title: string;
  bank: string;
  lines: [string, string][];
  filename: string;
}

async function render({ title, bank, lines, filename }: ReceiptInput): Promise<DemoReceipt> {
  const doc = await PDFDocument.create();
  doc.setTitle(`${title} (DEMO)`);
  doc.setProducer("YUYO · demo");
  const page = doc.addPage([420, 560]);
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const navy = rgb(0.04, 0.11, 0.3);
  const grey = rgb(0.42, 0.45, 0.52);

  page.drawRectangle({ x: 0, y: 500, width: 420, height: 60, color: navy });
  page.drawText(bank, { x: 28, y: 524, size: 15, font: bold, color: rgb(1, 1, 1) });
  page.drawText(title, { x: 28, y: 466, size: 13, font: bold, color: navy });
  let y = 432;
  for (const [k, v] of lines) {
    page.drawText(k, { x: 28, y, size: 9, font, color: grey });
    page.drawText(v, { x: 170, y, size: 10, font: bold, color: navy });
    y -= 24;
  }
  page.drawLine({ start: { x: 28, y: y + 6 }, end: { x: 392, y: y + 6 }, thickness: 0.6, color: rgb(0.85, 0.87, 0.9) });
  page.drawText("Documento ficticio generado para la demostración de YUYO.", { x: 28, y: y - 14, size: 8, font, color: grey });
  page.drawText("No es un justificante bancario real.", { x: 28, y: y - 26, size: 8, font, color: grey });
  page.drawText("DEMO", { x: 120, y: 150, size: 96, font: bold, color: rgb(0.9, 0.92, 0.96), opacity: 0.8 });

  const bytes = await doc.save();
  return { bytes, size: bytes.byteLength, sha256: createHash("sha256").update(bytes).digest("hex"), filename };
}

const fmt = (n: number, cur: string) =>
  `${n.toLocaleString("es-ES", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${cur}`;

const SENDER_BANKS: Record<string, string> = { EUR: "Banco Europeo (DEMO)", USD: "US Demo Bank", CAD: "Canada Demo Bank" };

export function paymentReceipt(o: {
  reference: string; sender: string; amount: number; currency: string; date: Date; operationId: string;
}) {
  return render({
    title: o.currency === "EUR" ? "Justificante de transferencia SEPA" : "Wire transfer confirmation",
    bank: SENDER_BANKS[o.currency] ?? "Demo Bank",
    filename: `justificante-${o.reference}.pdf`,
    lines: [
      ["Ordenante", o.sender],
      ["Beneficiario", "YUYO APP, S.L. (DEMO)"],
      ["Importe", fmt(o.amount, o.currency)],
      ["Concepto", o.reference],
      ["Fecha", o.date.toLocaleString("es-ES", { timeZone: "Europe/Madrid" })],
      ["N.º de operación", o.operationId],
    ],
  });
}

export function payoutReceipt(o: {
  reference: string; beneficiary: string; bank: string; amount: number; date: Date; bankReference: string; pagoMovil: boolean;
}) {
  return render({
    title: o.pagoMovil ? "Comprobante de Pago Móvil" : "Comprobante de transferencia",
    bank: "Banesco (DEMO)",
    filename: `pago-${o.reference}.pdf`,
    lines: [
      ["Beneficiario", o.beneficiary],
      ["Banco destino", o.bank],
      ["Monto", fmt(o.amount, "VES")],
      ["Concepto", `Remesa ${o.reference}`],
      ["Fecha", o.date.toLocaleString("es-ES", { timeZone: "America/Caracas" })],
      ["Referencia", o.bankReference],
    ],
  });
}
