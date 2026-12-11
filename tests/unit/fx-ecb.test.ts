import { describe, expect, it } from "vitest";
import { EcbFxAdapter, parseEcbCsv } from "@/modules/fx/adapters/ecb";

const CSV = `KEY,FREQ,CURRENCY,CURRENCY_DENOM,EXR_TYPE,EXR_SUFFIX,TIME_PERIOD,OBS_VALUE
EXR.D.USD.EUR.SP00.A,D,USD,EUR,SP00,A,2026-12-10,1.0842`;

const fakeFetch = (body: string, status = 200) =>
  (async () => new Response(body, { status })) as unknown as typeof fetch;

describe("Adaptador BCE (EUR/USD)", () => {
  it("lee TIME_PERIOD y OBS_VALUE por nombre de columna", () => {
    expect(parseEcbCsv(CSV)).toEqual({ value: "1.0842", period: "2026-12-10" });
    expect(parseEcbCsv("A,B\n1,2")).toBeNull();
    expect(parseEcbCsv(CSV.replace("1.0842", "NaN"))).toBeNull();
    expect(parseEcbCsv("")).toBeNull();
  });

  it("devuelve la observación del día con su fecha, sin inventar valores", async () => {
    const r = await new EcbFxAdapter("ecb_eur_usd", fakeFetch(CSV)).fetchLatest();
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.observation).toMatchObject({ sourceCode: "ecb_eur_usd", value: "1.0842", baseCurrency: "EUR", quoteCurrency: "USD" });
      expect(r.observation.observedAt.toISOString()).toBe("2026-12-10T14:00:00.000Z");
    }
  });

  it("un error HTTP o de red es un error de la fuente (sin valor sustituto)", async () => {
    const r503 = await new EcbFxAdapter("ecb_eur_usd", fakeFetch("", 503)).fetchLatest();
    expect(r503).toEqual({ ok: false, error: "El BCE respondió HTTP 503", retriable: true });
    const r404 = await new EcbFxAdapter("ecb_eur_usd", fakeFetch("", 404)).fetchLatest();
    expect(r404.ok === false && r404.retriable).toBe(false);
    const down = await new EcbFxAdapter("ecb_eur_usd", (async () => { throw new Error("ECONNRESET"); }) as unknown as typeof fetch).fetchLatest();
    expect(down.ok).toBe(false);
    const bad = await new EcbFxAdapter("ecb_eur_usd", fakeFetch("<html>")).fetchLatest();
    expect(bad).toMatchObject({ ok: false, retriable: false });
  });
});
