import { describe, expect, it } from "vitest";
import { safeInternalPath } from "@/lib/safe-path";

describe("redirecciones internas", () => {
  it("acepta rutas internas", () => {
    expect(safeInternalPath("/cuenta")).toBe("/cuenta");
    expect(safeInternalPath("/admin/operaciones?estado=open#x")).toBe("/admin/operaciones?estado=open#x");
  });
  it("rechaza redirecciones abiertas y variantes", () => {
    for (const bad of ["//evil.com", "/\\evil.com", "\\\\evil.com", "https://evil.com", "javascript:alert(1)", "/ cuenta", "/%0d%0aSet-Cookie", "", null, 42]) {
      const r = safeInternalPath(bad as string, "/cuenta");
      expect(r === "/cuenta" || (typeof r === "string" && r.startsWith("/") && !r.startsWith("//"))).toBe(true);
    }
    expect(safeInternalPath("/\\evil.com", "/cuenta")).toBe("/cuenta");
    expect(safeInternalPath("//evil.com", null)).toBeNull();
  });
});
