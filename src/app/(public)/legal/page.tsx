import type { Metadata } from "next";
import { EXPRESS_PRIVACY_NOTICE, EXPRESS_PRIVACY_TITLE } from "@/modules/express/notice";

export const metadata: Metadata = { title: "Legal" };

export default function LegalPage() {
  return (
    <div className="mx-auto max-w-3xl space-y-10 px-4 py-14 sm:px-6">
      <div className="rounded-lg border border-warning/30 bg-warning-soft p-4 text-sm text-warning">
        Textos legales pendientes de redacción y revisión por asesoría jurídica (Fase 7). APRADA REMIT se encuentra en
        entorno de demostración y no presta servicios de pago.
      </div>
      {[
        ["aviso", "Aviso legal", "Titular: Aprada Projects LLC (EE. UU.). Datos registrales y de contacto pendientes de completar."],
        ["privacidad", "Política de privacidad", "Pendiente: responsable del tratamiento, finalidades, bases legales (RGPD), plazos de conservación, encargados (Supabase, proveedor KYC, correo) y derechos."],
        ["terminos", "Términos y condiciones", "Pendiente: condiciones del servicio, validez de cotizaciones, plazos de pago, reembolsos, límites y reclamaciones."],
      ].map(([id, title, body]) => (
        <section key={id} id={id} className="scroll-mt-24 space-y-2">
          <h2 className="text-xl font-semibold text-navy-950">{title}</h2>
          <p className="text-sm leading-relaxed text-muted-foreground">{body}</p>
        </section>
      ))}
      <section id="envio-expres" className="scroll-mt-24 space-y-2">
        <h2 className="text-xl font-semibold text-navy-950">Privacidad del envío exprés</h2>
        <p className="text-sm leading-relaxed text-muted-foreground"><strong>{EXPRESS_PRIVACY_TITLE}</strong> {EXPRESS_PRIVACY_NOTICE}</p>
      </section>
    </div>
  );
}
