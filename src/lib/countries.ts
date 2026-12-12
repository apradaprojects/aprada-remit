// Países de residencia admitidos (corredores Europa / EE. UU. / Canadá). Ampliable.
export const RESIDENCE_COUNTRIES: Array<[code: string, es: string, en: string]> = [
  ["ES", "España", "Spain"],
  ["US", "Estados Unidos", "United States"],
  ["CA", "Canadá", "Canada"],
  ["PT", "Portugal", "Portugal"],
  ["IT", "Italia", "Italy"],
  ["FR", "Francia", "France"],
  ["DE", "Alemania", "Germany"],
  ["NL", "Países Bajos", "Netherlands"],
  ["BE", "Bélgica", "Belgium"],
  ["IE", "Irlanda", "Ireland"],
];

// Países emisores de documento (residentes en Europa/EE. UU., muchos con pasaporte venezolano)
export const DOCUMENT_COUNTRIES: Array<[string, string]> = [
  ["ES", "España"], ["VE", "Venezuela"], ["US", "Estados Unidos"], ["CA", "Canadá"], ["CO", "Colombia"], ["PT", "Portugal"],
  ["IT", "Italia"], ["FR", "Francia"], ["DE", "Alemania"], ["AR", "Argentina"], ["PE", "Perú"], ["CL", "Chile"],
  ["EC", "Ecuador"], ["MX", "México"], ["DO", "República Dominicana"], ["CU", "Cuba"], ["GB", "Reino Unido"],
];

export const PROFILE_DOCUMENT_TYPES = {
  passport: "Pasaporte",
  national_id: "DNI / documento nacional",
  residence_permit: "NIE / permiso de residencia",
  driver_license: "Permiso de conducir",
} as const;
export type ProfileDocumentType = keyof typeof PROFILE_DOCUMENT_TYPES;
