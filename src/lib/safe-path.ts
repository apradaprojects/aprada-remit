/**
 * Solo rutas internas para redirecciones tras login o enlaces de correo.
 * Rechaza «//host» y «/\host» (los navegadores tratan «\» como «/», lo que permitiría
 * una redirección abierta), esquemas, espacios y caracteres de control.
 */
export function safeInternalPath(value: unknown, fallback: string | null = null): string | null {
  const v = typeof value === "string" ? value : "";
  if (!/^\/(?![/\\])[^\s\\]*$/.test(v) || v.length > 512) return fallback;
  try {
    const u = new URL(v, "https://interno.invalid");
    if (u.origin !== "https://interno.invalid") return fallback;
    return u.pathname + u.search + u.hash;
  } catch {
    return fallback;
  }
}
