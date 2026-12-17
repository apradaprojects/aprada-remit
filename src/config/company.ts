/**
 * DATOS DE LA EMPRESA TITULAR — único sitio donde se cambian.
 * Aparecen en el aviso legal, la privacidad, los términos, el pie de página y los justificantes.
 * Rellena los campos `null` cuando la sociedad esté inscrita y autorizada.
 */
export const COMPANY = {
  brand: "YUYO",
  legalName: "Yuyo App, S.L.",
  /** true mientras la sociedad no esté inscrita en el Registro Mercantil */
  inFormation: true,
  nif: null as string | null,
  address: null as string | null,
  /** p. ej. "Registro Mercantil de Madrid, tomo X, folio Y, hoja M-Z" */
  mercantileRegistry: null as string | null,
  /** Número en el Registro Especial de Entidades de Pago del Banco de España (art. 14 RDL 19/2018) */
  bdeRegistryNumber: null as string | null,
  /** Socio único / matriz */
  parent: "Aprada Projects LLC (Estados Unidos)",
  /** Correos de contacto: se rellenan cuando exista el dominio definitivo */
  supportEmail: null as string | null,
  privacyEmail: null as string | null,
  complaintsEmail: null as string | null,
  website: "https://aprada-remit-demo.vercel.app",
  /** Fecha de la versión de los textos legales */
  legalVersion: "17/12/2026",
} as const;

/** Nombre para mostrar: "Yuyo App, S.L. (en constitución)" */
export function companyDisplayName() {
  return COMPANY.inFormation ? `${COMPANY.legalName} (en constitución)` : COMPANY.legalName;
}

/** Valor o marcador visible de dato pendiente */
export function orPending(v: string | null, label = "pendiente") {
  return v ?? `[${label}]`;
}
