import { describe, expect, it } from "vitest";
import { primaryLoginAt, sessionExpired, SESSION_IDLE_MINUTES, SESSION_MAX_AGE_HOURS } from "@/lib/supabase/proxy";

const now = 1_800_000_000;

describe("límites de sesión", () => {
  it("toma el inicio de sesión principal e ignora el MFA", () => {
    expect(primaryLoginAt([{ method: "password", timestamp: 100 }, { method: "totp", timestamp: 500 }])).toBe(100);
    expect(primaryLoginAt([])).toBeNull();
  });
  it("caduca a las 24 h aunque haya actividad", () => {
    expect(sessionExpired(now - SESSION_MAX_AGE_HOURS * 3600 - 1, now - 10, now)).toBe(true);
    expect(sessionExpired(now - 3600, now - 10, now)).toBe(false);
  });
  it("caduca por inactividad", () => {
    expect(sessionExpired(now - 7200, now - SESSION_IDLE_MINUTES * 60 - 1, now)).toBe(true);
  });
  it("ignora la marca de actividad de una sesión anterior", () => {
    expect(sessionExpired(now - 5, now - 5 * 3600, now)).toBe(false);
  });
  it("sin marca de actividad no caduca por inactividad", () => {
    expect(sessionExpired(now - 60, null, now)).toBe(false);
  });
});
