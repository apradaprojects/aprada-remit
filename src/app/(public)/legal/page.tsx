import type { Metadata } from "next";
import { COMPANY, companyDisplayName, orPending } from "@/config/company";
import { getDictionary } from "@/lib/i18n";
import { EXPRESS_PRIVACY_NOTICE, EXPRESS_PRIVACY_TITLE } from "@/modules/express/notice";

export const metadata: Metadata = { title: "Legal" };

/**
 * Textos legales (BORRADOR para revisión jurídica). Los datos de la empresa salen de src/config/company.ts.
 * Normas de referencia: LSSI-CE (Ley 34/2002), RGPD y LOPDGDD (LO 3/2018), RDL 19/2018 de servicios de pago,
 * Ley 10/2010 de prevención del blanqueo de capitales.
 */

function Section({ id, title, children }: { id: string; title: string; children: React.ReactNode }) {
  return (
    <section id={id} className="scroll-mt-24 space-y-3">
      <h2 className="text-xl font-semibold text-navy-950">{title}</h2>
      <div className="space-y-3 text-sm leading-relaxed text-muted-foreground [&_h3]:pt-2 [&_h3]:font-semibold [&_h3]:text-navy-950 [&_li]:ml-5 [&_li]:list-disc [&_strong]:text-navy-950">
        {children}
      </div>
    </section>
  );
}

export default async function LegalPage() {
  const { locale } = await getDictionary();
  const name = companyDisplayName();
  const nif = orPending(COMPANY.nif, "NIF pendiente");
  const address = orPending(COMPANY.address, "domicilio social pendiente");
  const registry = orPending(COMPANY.mercantileRegistry, "datos registrales pendientes de inscripción");
  const bde = orPending(COMPANY.bdeRegistryNumber, "número pendiente");
  const privacyEmail = orPending(COMPANY.privacyEmail, "correo de privacidad pendiente");
  const complaintsEmail = orPending(COMPANY.complaintsEmail, "correo de reclamaciones pendiente");
  const supportEmail = orPending(COMPANY.supportEmail, "correo de soporte pendiente");

  return (
    <div className="mx-auto max-w-3xl space-y-12 px-4 py-14 sm:px-6">
      <div className="space-y-3">
        <h1 className="text-3xl font-semibold text-navy-950">Información legal</h1>
        <div className="rounded-lg border border-warning/30 bg-warning-soft p-4 text-sm text-warning">
          Borrador pendiente de revisión por asesoría jurídica. {COMPANY.brand} está en entorno de demostración y todavía no
          presta servicios de pago. Versión de {COMPANY.legalVersion}.
          {locale === "en" && " English translation pending legal review: the Spanish version prevails."}
        </div>
        <nav className="flex flex-wrap gap-x-4 gap-y-1 text-sm">
          {[["aviso", "Aviso legal"], ["privacidad", "Privacidad"], ["terminos", "Términos y condiciones"], ["cookies", "Cookies"], ["envio-expres", "Envío exprés"]].map(([id, label]) => (
            <a key={id} href={`#${id}`} className="text-navy-700 underline-offset-4 hover:underline">{label}</a>
          ))}
        </nav>
      </div>

      <Section id="aviso" title="Aviso legal">
        <p>En cumplimiento del artículo 10 de la Ley 34/2002, de servicios de la sociedad de la información y de comercio electrónico (LSSI-CE), se informa:</p>
        <ul>
          <li><strong>Titular:</strong> {name}, sociedad de responsabilidad limitada española, participada por {COMPANY.parent}.</li>
          <li><strong>NIF:</strong> {nif}</li>
          <li><strong>Domicilio social:</strong> {address}</li>
          <li><strong>Registro Mercantil:</strong> {registry}</li>
          <li><strong>Autorización:</strong> entidad de pago con poco volumen de negocio inscrita en el Registro Especial del Banco de España (art. 14 del Real Decreto-ley 19/2018) con el n.º {bde}. Supervisor: Banco de España, calle de Alcalá 48, 28014 Madrid.</li>
          <li><strong>Contacto:</strong> {supportEmail}</li>
        </ul>
        <p>La marca {COMPANY.brand}, el logotipo, el diseño y el software de esta web pertenecen al titular o a su matriz. No se permite su reproducción sin autorización escrita.</p>
        <p>El titular no responde de los contenidos de webs de terceros enlazadas (por ejemplo, fuentes de referencia de tipos de cambio), que se muestran solo a título informativo.</p>
        <p>Estas condiciones se rigen por la ley española. Para cualquier controversia con consumidores serán competentes los juzgados del domicilio del consumidor.</p>
      </Section>

      <Section id="privacidad" title="Política de privacidad">
        <h3>1. Responsable del tratamiento</h3>
        <p>{name}, NIF {nif}, {address}. Contacto de protección de datos: {privacyEmail}.</p>

        <h3>2. Qué datos tratamos</h3>
        <ul>
          <li><strong>Identificación y contacto:</strong> nombre y apellidos, correo, teléfono, dirección, país de residencia y fecha de nacimiento.</li>
          <li><strong>Verificación de identidad:</strong> tipo y número de documento (cifrado), imágenes del documento y, cuando se usa, una selfie de comprobación.</li>
          <li><strong>Operaciones:</strong> importes, divisas, tipo de cambio, comisiones, justificantes de pago y estado de cada envío.</li>
          <li><strong>Beneficiarios:</strong> nombre, documento (cifrado), banco, cuenta (cifrada) o teléfono de Pago Móvil.</li>
          <li><strong>Seguridad:</strong> registros de acceso, un identificador aleatorio del dispositivo y alertas de prevención de fraude.</li>
        </ul>

        <h3>3. Para qué y con qué base legal</h3>
        <ul>
          <li>Abrir y gestionar tu cuenta y ejecutar los envíos que solicitas: ejecución del contrato (art. 6.1.b RGPD).</li>
          <li>Verificar tu identidad, conservar registros y, en su caso, comunicar operaciones al SEPBLAC: obligación legal de la Ley 10/2010 de prevención del blanqueo de capitales (art. 6.1.c RGPD).</li>
          <li>Prevenir el fraude y proteger las cuentas: interés legítimo (art. 6.1.f RGPD). Las alertas automáticas de riesgo siempre las revisa una persona antes de tomar una decisión.</li>
          <li>Cumplir obligaciones contables, fiscales y de supervisión del Banco de España: obligación legal.</li>
        </ul>
        <p>No usamos tus datos para publicidad ni elaboramos perfiles comerciales. No vendemos tus datos.</p>

        <h3>4. Cuánto tiempo los conservamos</h3>
        <p>Los datos de identificación y de las operaciones se conservan <strong>10 años</strong> desde el fin de la relación o desde la operación (art. 25 de la Ley 10/2010). A partir del quinto año solo puede consultarlos el equipo de cumplimiento. La selfie se borra tras la verificación. El resto de datos se borra al cerrar la cuenta, salvo que una ley obligue a conservarlos.</p>

        <h3>5. Quién más accede a tus datos</h3>
        <p>Proveedores que tratan datos por nuestra cuenta, con contrato de encargo y medidas de seguridad:</p>
        <ul>
          <li>Supabase (base de datos y archivos, alojados en la Unión Europea, región de París).</li>
          <li>Vercel (alojamiento de la web; puede tratar datos técnicos en EE. UU. con cláusulas contractuales tipo o el Marco de Privacidad de Datos UE-EE. UU.).</li>
          <li>Proveedor de verificación de identidad y proveedor de correo transaccional (pendientes de contratación).</li>
          <li>Entidades bancarias que reciben tu pago y la entidad que paga al beneficiario en Venezuela. Enviar los datos del beneficiario a Venezuela es necesario para ejecutar el envío que pides (art. 49.1.b RGPD).</li>
          <li>Autoridades (SEPBLAC, Banco de España, Agencia Tributaria, juzgados) cuando la ley lo exige.</li>
        </ul>

        <h3>6. Tus derechos</h3>
        <p>Puedes ejercer los derechos de acceso, rectificación, supresión, oposición, limitación y portabilidad escribiendo a {privacyEmail}. Algunos datos no se pueden borrar mientras la Ley 10/2010 obligue a conservarlos. Si no estás conforme con la respuesta, puedes reclamar ante la Agencia Española de Protección de Datos (aepd.es).</p>

        <h3>7. Seguridad</h3>
        <p>Los documentos y números de cuenta se guardan cifrados (AES-256). El acceso del personal exige doble factor de autenticación y queda registrado en un registro de auditoría que no se puede modificar.</p>
      </Section>

      <Section id="terminos" title="Términos y condiciones del servicio">
        <h3>1. El servicio</h3>
        <p>{name} permite enviar dinero desde Europa, Estados Unidos y Canadá a beneficiarios en Venezuela, que lo reciben en bolívares (VES) en su cuenta bancaria o por Pago Móvil.</p>

        <h3>2. Requisitos</h3>
        <ul>
          <li>Ser mayor de edad y residir en un país donde prestemos el servicio.</li>
          <li>Verificar tu identidad antes de tu primer envío.</li>
          <li>Pagar desde una cuenta a tu nombre. No aceptamos pagos de terceros.</li>
        </ul>

        <h3>3. Cotización, comisión y tipo de cambio</h3>
        <p>Antes de confirmar ves el importe que envías, la comisión, el tipo de cambio aplicado y lo que recibe el beneficiario. La cotización es válida durante <strong>10 minutos</strong>. Si confirmas dentro de ese plazo, las condiciones quedan fijadas para esa operación aunque después cambie el tipo de cambio.</p>

        <h3>4. Pago</h3>
        <p>Tienes <strong>2 horas</strong> para hacer la transferencia con la referencia indicada. Si no recibimos el pago en ese plazo, la operación vence. Subir un justificante no significa que hayamos recibido el dinero: lo confirmamos en nuestra cuenta antes de pagar al beneficiario.</p>

        <h3>5. Entrega al beneficiario</h3>
        <p>Con los fondos confirmados, el pago en Venezuela se hace normalmente el mismo día hábil. Te avisamos cuando el beneficiario ha cobrado y puedes descargar el comprobante. Eres responsable de que los datos del beneficiario sean correctos.</p>

        <h3>6. Límites</h3>
        <ul>
          <li>Hasta 3 operaciones pendientes de pago a la vez y hasta 3.000 (en la divisa de envío) cada 24 horas.</li>
          <li>Envío exprés sin cuenta completa: hasta 3 envíos y 1.000 € por trimestre natural, a un máximo de 2 beneficiarios.</li>
        </ul>

        <h3>7. Cancelaciones y reembolsos</h3>
        <p>Puedes cancelar mientras no hayas pagado. Si ya pagaste y la operación no puede completarse, te devolvemos el importe íntegro a la cuenta de origen.</p>

        <h3>8. Controles legales</h3>
        <p>Por la normativa de prevención del blanqueo de capitales podemos pedirte información adicional (por ejemplo, el origen de los fondos), retener una operación mientras la revisamos o rechazarla. Cuando la ley lo permita, te explicaremos el motivo.</p>

        <h3>9. Reclamaciones</h3>
        <p>Escribe a nuestro servicio de atención al cliente ({complaintsEmail}). Respondemos en un plazo máximo de 15 días hábiles (un mes en casos excepcionales), según el Real Decreto-ley 19/2018. Si no estás de acuerdo con la respuesta, puedes acudir al Departamento de Conducta de Entidades del Banco de España.</p>

        <h3>10. Ley aplicable</h3>
        <p>Este contrato se rige por la ley española. Puedes acceder a estas condiciones en cualquier momento desde esta página y pedirlas por correo.</p>
      </Section>

      <Section id="cookies" title="Política de cookies">
        <p>Solo usamos <strong>cookies técnicas</strong>, necesarias para que la web funcione. Están exentas de consentimiento (art. 22.2 LSSI-CE), por eso no mostramos un banner. No usamos cookies de analítica ni de publicidad.</p>
        <ul>
          <li><strong>sb-…</strong>: mantiene tu sesión iniciada de forma segura.</li>
          <li><strong>ar_last_seen</strong>: cierra la sesión tras 60 minutos sin actividad.</li>
          <li><strong>yuyo_locale</strong>: recuerda el idioma elegido.</li>
          <li><strong>ar_send_currency</strong>: recuerda la moneda de envío elegida en la calculadora.</li>
          <li><strong>ar_dev</strong>: identificador aleatorio del dispositivo para prevenir fraude en el envío exprés.</li>
          <li><strong>ar_express_email</strong>: recuerda tu correo durante el acceso con código del envío exprés.</li>
        </ul>
      </Section>

      <Section id="envio-expres" title="Privacidad del envío exprés">
        <p><strong>{EXPRESS_PRIVACY_TITLE}</strong> {EXPRESS_PRIVACY_NOTICE}</p>
      </Section>
    </div>
  );
}
