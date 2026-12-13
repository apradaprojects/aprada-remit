import { describe, expect, it } from "vitest";
import { getFxAdapter } from "@/modules/fx/adapters/registry";
import { parseYadioCad, YadioCadFxAdapter } from "@/modules/fx/adapters/yadio";

// Forma real de la respuesta (recortada).
const BODY = { BTC: 68879.58, CAD: { USD: 0.696266, VES: 753.269128 }, base: "CAD", timestamp: 1797188409166 };
const fakeFetch = (body: string, status = 200) =>
  (async () => new Response(body, { status })) as unknown as typeof fetch;

describe("Adaptador Yadio (CAD/VES)", () => {
  it("lee el bolívar y la fecha de la respuesta", async () => {
    const r = await new YadioCadFxAdapter("yadio_cad", fakeFetch(JSON.stringify(BODY))).fetchLatest();
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.observation).toMatchObject({ sourceCode: "yadio_cad", value: "753.269128", baseCurrency: "CAD", quoteCurrency: "VES" });
      expect(r.observation.observedAt.getTime()).toBe(BODY.timestamp);
    }
  });

  it("rechaza otra base, valores no válidos y respuestas rotas", async () => {
    expect(parseYadioCad({ ...BODY, base: "USD" })).toBeNull();
    expect(parseYadioCad({ ...BODY, CAD: { VES: 0 } })).toBeNull();
    expect(parseYadioCad({ ...BODY, CAD: {} })).toBeNull();
    expect(parseYadioCad({ ...BODY, timestamp: undefined })).toBeNull();
    expect(parseYadioCad(null)).toBeNull();
    const r = await new YadioCadFxAdapter("yadio_cad", fakeFetch("<html>")).fetchLatest();
    expect(r.ok).toBe(false);
    const r503 = await new YadioCadFxAdapter("yadio_cad", fakeFetch("", 503)).fetchLatest();
    expect(r503).toEqual({ ok: false, error: "Yadio respondió HTTP 503", retriable: true });
  });

  it("está registrado como fuente automática", () => {
    expect(getFxAdapter("yadio_cad", "yadio_cad").isAutomated()).toBe(true);
  });
});
