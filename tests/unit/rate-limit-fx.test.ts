import { describe, expect, it } from "vitest";
import { createMemoryRateLimiter } from "@/lib/rate-limit";
import { freshness } from "@/modules/fx/freshness";
import { getFxAdapter } from "@/modules/fx/adapters/registry";

describe("rate limiting", () => {
  it("bloquea al superar el límite de la ventana", () => {
    const rl = createMemoryRateLimiter(3, 60_000);
    expect(rl.check("ip").allowed).toBe(true);
    expect(rl.check("ip").allowed).toBe(true);
    expect(rl.check("ip").allowed).toBe(true);
    const blocked = rl.check("ip");
    expect(blocked.allowed).toBe(false);
    expect(blocked.retryAfterSeconds).toBeGreaterThan(0);
    expect(rl.check("otra-ip").allowed).toBe(true);
  });
});

describe("FX", () => {
  const now = new Date("2026-12-10T10:00:00Z");
  it("marca como antiguo un dato fuera de plazo y nunca como fresco", () => {
    expect(freshness(new Date("2026-12-10T09:30:00Z"), 60, null, now)).toBe("fresh");
    expect(freshness(new Date("2026-12-09T09:00:00Z"), 60, null, now)).toBe("stale");
    expect(freshness(null, 60, "timeout", now)).toBe("error");
    expect(freshness(null, 60, null, now)).toBe("no_data");
  });

  it("los adaptadores manuales no inventan valores", async () => {
    const r = await getFxAdapter("binance_p2p", "binance_p2p").fetchLatest();
    expect(r.ok).toBe(false);
    expect(getFxAdapter("bcv", "bcv_usd").isAutomated()).toBe(false);
    expect(() => getFxAdapter("desconocida", "x")).toThrow();
  });
});
