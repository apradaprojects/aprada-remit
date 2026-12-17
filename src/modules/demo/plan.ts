/**
 * Plan del historial de DEMOSTRACIÓN: personas, beneficiarios y operaciones ficticias.
 * Es determinista (misma semilla y misma fecha ancla = mismo plan), así el generador
 * puede ejecutarse por tramos y continuar donde se quedó.
 * Todos los nombres, documentos y cuentas son inventados.
 */

export type DemoCurrency = "EUR" | "USD" | "CAD";

export interface DemoClient {
  key: string;
  email: string;
  firstName: string;
  lastName: string;
  phone: string;
  country: string;
  city: string;
  region: string;
  address: string;
  postalCode: string;
  documentType: string;
  documentCountry: string;
  documentNumber: string;
  dateOfBirth: string;
  locale: "es" | "en";
  currency: DemoCurrency;
  createdDaysAgo: number;
  beneficiaries: DemoBeneficiary[];
}

export interface DemoBeneficiary {
  key: string;
  firstName: string;
  lastName: string;
  alias: string;
  documentType: "V" | "E";
  documentNumber: string;
  payoutMethod: "bank_transfer" | "pago_movil";
  bankCode: string;
  accountType: "corriente" | "ahorro" | "pago_movil";
  accountNumber: string | null;
  pagoMovilPhone: string | null;
}

export type DemoTarget =
  | "completed" | "cancelled" | "payment_expired" | "refunded" | "under_review"
  | "pending_payment" | "proof_uploaded" | "payment_under_review" | "funds_confirmed" | "pending_payout"
  | "payout_sent";

export interface DemoOrder {
  index: number;
  clientKey: string;
  beneficiaryKey: string;
  currency: DemoCurrency;
  amount: number;
  target: DemoTarget;
  /** ISO de creación (en el pasado) */
  createdAt: string;
  risk?: DemoRisk;
}

export interface DemoRisk {
  rule: string;
  severity: "low" | "medium" | "high";
  summary: string;
  review?: "dismissed" | "confirmed";
  note?: string;
}

export interface DemoTreasuryStep {
  beforeOrder: number;
  at: string;
  kind: "purchase";
  from: DemoCurrency;
  share: number;
}

export interface DemoPlan {
  anchor: string;
  clients: DemoClient[];
  orders: DemoOrder[];
  treasury: DemoTreasuryStep[];
}

/** Clave fija de la cuenta de cliente de demostración que ya existe (se reutiliza, no se crea). */
export const EXISTING_DEMO_CLIENT = "cliente.demo";

export const DEMO_DAYS = 60;

/** Tasas de la demo, alineadas con Binance P2P de diciembre de 2026 (USDT/VES ≈ 1.065; EUR/USDT ≈ 0,94). */
export const DEMO_RATES: { currency: DemoCurrency; payout: "VES" | "USDT"; rate: number; reference: number }[] = [
  { currency: "EUR", payout: "VES", rate: 1098, reference: 1131 },
  { currency: "USD", payout: "VES", rate: 1031, reference: 1062 },
  { currency: "CAD", payout: "VES", rate: 684, reference: 705 },
  { currency: "EUR", payout: "USDT", rate: 1.04, reference: 1.063 },
  { currency: "USD", payout: "USDT", rate: 0.975, reference: 0.997 },
  { currency: "CAD", payout: "USDT", rate: 0.645, reference: 0.662 },
];

export const DEMO_VES_ACCOUNT = {
  name: "Pagos VES · Banesco (DEMO)",
  bankName: "Banesco (DEMO)",
  masked: "0134 •••• 2210",
  openingBalance: 60_000_000,
};

// PRNG determinista (mulberry32)
function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const SENDERS: [string, string, string, string, string, string, string, DemoCurrency, "es" | "en"][] = [
  // nombre, apellidos, país, ciudad, región, dirección, CP, moneda, idioma
  ["Andreína", "Morales Rivas", "ES", "Madrid", "Madrid", "Calle de Alcalá 214, 3.º B", "28028", "EUR", "es"],
  ["José Gregorio", "Linares Paz", "ES", "Barcelona", "Barcelona", "Carrer de Mallorca 402, 1.º 2.ª", "08013", "EUR", "es"],
  ["Mariela", "Contreras Díaz", "ES", "Valencia", "Valencia", "Avinguda del Port 88, 5", "46023", "EUR", "es"],
  ["Luis Alfredo", "Bracho Urdaneta", "ES", "Málaga", "Málaga", "Calle Carretería 37, 2.º", "29008", "EUR", "es"],
  ["Génesis", "Paredes Ochoa", "ES", "Tenerife", "Santa Cruz de Tenerife", "Calle Castillo 21, 4.º A", "38002", "EUR", "es"],
  ["Rafael", "Quintero Salas", "ES", "Madrid", "Madrid", "Calle de Bravo Murillo 150, 6.º C", "28020", "EUR", "es"],
  ["Daniela", "Fuenmayor Rojas", "PT", "Lisboa", "Lisboa", "Rua Augusta 120, 3.º", "1100-053", "EUR", "es"],
  ["Carlos Eduardo", "Villalobos Pérez", "IT", "Milán", "Lombardía", "Via Padova 55", "20127", "EUR", "es"],
  ["Yusmary", "Hernández Gil", "ES", "Zaragoza", "Zaragoza", "Paseo de la Independencia 9, 2.º", "50001", "EUR", "es"],
  ["Ricardo", "Añez Montilla", "US", "Doral", "Florida", "8250 NW 36th St, Apt 412", "33166", "USD", "es"],
  ["Valentina", "Ramírez Castillo", "US", "Houston", "Texas", "2100 Westheimer Rd, Apt 305", "77098", "USD", "en"],
  ["Miguel Ángel", "Soto Briceño", "US", "Orlando", "Florida", "4501 S Kirkman Rd, Unit 210", "32811", "USD", "es"],
  ["Stephanie", "González Marcano", "US", "New York", "New York", "315 W 57th St, Apt 9C", "10019", "USD", "en"],
  ["Héctor", "Medina Zambrano", "CA", "Toronto", "Ontario", "88 Harbour St, Unit 1704", "M5J 0C3", "CAD", "es"],
  ["Gabriela", "Peña Arismendi", "CA", "Vancouver", "British Columbia", "1255 Seymour St, Unit 808", "V6B 0H1", "CAD", "en"],
  ["Óscar", "Uzcátegui León", "CA", "Calgary", "Alberta", "220 12 Ave SE, Unit 1502", "T2G 0R5", "CAD", "es"],
];

const RECEIVERS: [string, string, string][] = [
  ["Carmen", "Rivas de Morales", "Mamá"], ["Pedro", "Morales", "Papá"], ["Luisa", "Linares", "Hermana"],
  ["Ana Teresa", "Díaz", "Abuela"], ["Jesús", "Contreras", "Hermano"], ["Rosa", "Urdaneta", "Mamá"],
  ["Francisco", "Bracho", "Tío"], ["Milagros", "Ochoa", "Mamá"], ["Ramón", "Paredes", "Papá"],
  ["Yolanda", "Salas", "Mamá"], ["Isabel", "Rojas", "Tía"], ["Enrique", "Fuenmayor", "Papá"],
  ["Gladys", "Pérez", "Mamá"], ["Antonio", "Villalobos", "Hermano"], ["Nelly", "Gil", "Mamá"],
  ["Eduardo", "Hernández", "Primo"], ["Maritza", "Montilla", "Mamá"], ["Alejandro", "Añez", "Hijo"],
  ["Elena", "Castillo", "Abuela"], ["Jorge", "Ramírez", "Papá"], ["Thais", "Briceño", "Mamá"],
  ["Wilmer", "Soto", "Hermano"], ["Beatriz", "Marcano", "Mamá"], ["Douglas", "González", "Papá"],
  ["Iraida", "Zambrano", "Mamá"], ["Néstor", "Medina", "Hermano"], ["Lourdes", "Arismendi", "Mamá"],
  ["Rubén", "Peña", "Papá"], ["Aura", "León", "Mamá"], ["Freddy", "Uzcátegui", "Hermano"],
  ["Mercedes", "Rodríguez", "Mamá"], ["Alexis", "Fernández", "Hermano"],
];

const BANKS = ["0102", "0134", "0105", "0108", "0191", "0172", "0114", "0174", "0171", "0163"];

function digits(r: () => number, n: number) {
  let s = "";
  for (let i = 0; i < n; i++) s += Math.floor(r() * 10);
  return s;
}

function pick<T>(r: () => number, items: T[]) {
  return items[Math.floor(r() * items.length)];
}

function slug(s: string) {
  return s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z]+/g, ".").replace(/^\.|\.$/g, "");
}

function beneficiariesFor(r: () => number, clientIdx: number, count: number): DemoBeneficiary[] {
  const out: DemoBeneficiary[] = [];
  for (let i = 0; i < count; i++) {
    const [first, last, alias] = RECEIVERS[(clientIdx * 2 + i) % RECEIVERS.length];
    const pm = r() < 0.3;
    const bank = pick(r, BANKS);
    out.push({
      key: `${clientIdx}-${i}`,
      firstName: first,
      lastName: last,
      alias,
      documentType: r() < 0.92 ? "V" : "E",
      documentNumber: String(4_000_000 + Math.floor(r() * 26_000_000)),
      payoutMethod: pm ? "pago_movil" : "bank_transfer",
      bankCode: bank,
      accountType: pm ? "pago_movil" : r() < 0.6 ? "corriente" : "ahorro",
      accountNumber: pm ? null : `${bank}${digits(r, 16)}`,
      pagoMovilPhone: pm ? `+58${pick(r, ["412", "414", "424", "416", "426"])}${digits(r, 7)}` : null,
    });
  }
  return out;
}

/** Plan completo. `anchor` = fecha de referencia (ISO); las operaciones se reparten en los 60 días previos. */
export function buildDemoPlan(anchorIso: string, seed = 20261217): DemoPlan {
  const r = rng(seed);
  const anchor = new Date(anchorIso);
  const day = 86_400_000;

  const clients: DemoClient[] = SENDERS.map((s, i) => {
    const [first, last, country, city, region, address, postal, currency, locale] = s;
    const nie = country === "ES" ? r() < 0.7 : false;
    return {
      key: `c${i}`,
      email: `${slug(first.split(" ")[0])}.${slug(last.split(" ")[0])}@cliente-demo.yuyo.test`,
      firstName: first,
      lastName: last,
      phone:
        country === "ES" ? `+346${digits(r, 8)}` : country === "US" || country === "CA" ? `+1${pick(r, ["305", "713", "407", "212", "416", "604", "403"])}${digits(r, 7)}`
        : country === "PT" ? `+3519${digits(r, 8)}` : `+393${digits(r, 9)}`,
      country,
      city,
      region,
      address,
      postalCode: postal,
      documentType: nie ? "residence_permit" : "passport",
      documentCountry: nie ? "ES" : "VE",
      documentNumber: nie ? `Y${digits(r, 7)}${pick(r, ["A", "B", "K", "M", "T", "X"])}` : `${digits(r, 9)}`,
      dateOfBirth: `${1962 + Math.floor(r() * 38)}-${String(1 + Math.floor(r() * 12)).padStart(2, "0")}-${String(1 + Math.floor(r() * 28)).padStart(2, "0")}`,
      locale,
      currency,
      createdDaysAgo: DEMO_DAYS + 2 - Math.floor(r() * 20) - (currency === "CAD" ? 18 : 0),
      beneficiaries: beneficiariesFor(r, i, 1 + Math.floor(r() * 3)),
    };
  });

  // Cliente de demostración existente: también tiene historial
  clients.push({
    key: EXISTING_DEMO_CLIENT, email: "", firstName: "", lastName: "", phone: "", country: "ES", city: "", region: "",
    address: "", postalCode: "", documentType: "", documentCountry: "", documentNumber: "", dateOfBirth: "",
    locale: "es", currency: "EUR", createdDaysAgo: DEMO_DAYS + 3,
    beneficiaries: beneficiariesFor(r, 40, 3),
  });

  const orders: DemoOrder[] = [];
  const treasury: DemoTreasuryStep[] = [];
  const weights = clients.map((c) => (c.key === EXISTING_DEMO_CLIENT ? 0.6 : 0.5 + r()));
  for (let d = DEMO_DAYS; d >= 0; d--) {
    // Crecimiento: de ~2 a ~7 operaciones al día, menos en fin de semana
    const date = new Date(anchor.getTime() - d * day);
    const weekend = [0, 6].includes(date.getUTCDay());
    const base = 2 + (5 * (DEMO_DAYS - d)) / DEMO_DAYS;
    let n = Math.max(1, Math.round(base * (weekend ? 0.7 : 1) + (r() - 0.5) * 2));
    if (d === 0) n = 6;
    for (let k = 0; k < n; k++) {
      // Cliente ponderado; los de Canadá empiezan a enviar con el lanzamiento (hace 40 días)
      let c: DemoClient;
      for (;;) {
        let x = r() * weights.reduce((a, b) => a + b, 0);
        let idx = 0;
        while (x > weights[idx]) x -= weights[idx++];
        c = clients[idx];
        if (c.currency !== "CAD" || d <= 40) break;
      }
      const ben = pick(r, c.beneficiaries);
      const raw = Math.exp(Math.log(60) + r() * Math.log(900 / 60));
      const amount = Math.min(1800, Math.max(25, Math.round(raw / 5) * 5));
      // Hora del día (Madrid) entre 8:00 y 22:00 → UTC aprox.
      const hour = 7 + Math.floor(r() * 14);
      const minute = Math.floor(r() * 60);
      let created = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate(), hour, minute));
      // Nunca en el futuro: las de hoy, como tarde 2 horas antes del ancla
      if (created.getTime() > anchor.getTime() - 2 * 3_600_000) {
        created = new Date(anchor.getTime() - (2 + r() * 10) * 3_600_000);
      }
      let target: DemoTarget;
      if (d >= 2) {
        const x = r();
        target = x < 0.905 ? "completed" : x < 0.945 ? "cancelled" : x < 0.975 ? "payment_expired" : "refunded";
      } else {
        target = "completed";
      }
      orders.push({ index: 0, clientKey: c.key, beneficiaryKey: ben.key, currency: c.currency, amount, target, createdAt: created.toISOString() });
    }
  }
  orders.sort((a, b) => a.createdAt.localeCompare(b.createdAt));

  // Operaciones abiertas de las últimas horas: muestran cada fase del flujo
  const openTargets: DemoTarget[] = [
    "pending_payout", "funds_confirmed", "payment_under_review", "proof_uploaded", "proof_uploaded",
    "payout_sent", "under_review", "pending_payment", "pending_payout",
  ];
  const now = anchor.getTime();
  const recent = orders.filter((o) => new Date(o.createdAt).getTime() > now - day * 1.5);
  const usedClients = new Set<string>();
  let t = 0;
  for (let i = recent.length - 1; i >= 0 && t < openTargets.length; i--) {
    const o = recent[i];
    if (usedClients.has(o.clientKey)) continue;
    usedClients.add(o.clientKey);
    o.target = openTargets[t++];
  }
  // Las abiertas, fechadas en las últimas horas antes del ancla
  let minutesAgo = 25;
  for (const o of orders) {
    if (o.target === "completed" || ["cancelled", "payment_expired", "refunded"].includes(o.target)) continue;
    o.createdAt = new Date(now - minutesAgo * 60_000).toISOString();
    minutesAgo += 35;
  }
  // La pendiente de pago, la más reciente (su plazo de 2 horas sigue abierto al terminar)
  const pending = orders.find((o) => o.target === "pending_payment");
  if (pending) pending.createdAt = new Date(now - 10 * 60_000).toISOString();
  orders.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  orders.forEach((o, i) => (o.index = i));

  // Alertas de riesgo de ejemplo: unas revisadas en el historial y otras abiertas hoy
  const big = orders.filter((o) => o.target === "completed" && o.amount >= 700).slice(0, 5);
  big.forEach((o, i) => {
    o.risk = i % 2 === 0
      ? { rule: "new_beneficiary_high_amount", severity: "low", summary: `Importe de ${o.amount} ${o.currency} a un beneficiario con poco historial.`,
          review: "dismissed", note: "Revisado: beneficiario familiar directo, importe coherente con envíos anteriores." }
      : { rule: "velocity", severity: "medium", summary: "3 órdenes creadas en la última hora.",
          review: "dismissed", note: "Revisado: el cliente repartió el envío entre varios familiares. Sin indicios." };
  });
  const review = orders.find((o) => o.target === "under_review");
  if (review) {
    review.amount = 1650;
    review.risk = { rule: "new_account_high_amount", severity: "medium",
      summary: "Importe de 1650 superior a lo habitual para este cliente: revisar origen de fondos." };
  }
  const fresh = orders.find((o) => o.target === "proof_uploaded");
  if (fresh) {
    fresh.risk = { rule: "shared_phone", severity: "medium",
      summary: "El teléfono del cliente coincide con el de otra cuenta registrada." };
  }

  // Compras de liquidez periódicas (EUR → VES y USD → VES)
  for (const dAgo of [46, 33, 20, 9]) {
    const at = new Date(now - dAgo * day + 9 * 3_600_000).toISOString();
    const before = orders.findIndex((o) => o.createdAt > at);
    treasury.push({ beforeOrder: before, at, kind: "purchase", from: "EUR", share: 0.7 });
    treasury.push({ beforeOrder: before, at: new Date(new Date(at).getTime() + 3_600_000).toISOString(), kind: "purchase", from: "USD", share: 0.6 });
  }

  return { anchor: anchorIso, clients, orders, treasury };
}
