/**
 * Limitador de ventana deslizante en memoria (una instancia). Desde la Fase 6 la aplicación
 * usa el limitador compartido en Postgres (rate-limit-server.ts); este queda como respaldo
 * si la BD no responde.
 */
export interface RateLimiter {
  check(key: string): { allowed: boolean; remaining: number; retryAfterSeconds: number };
}

export function createMemoryRateLimiter(limit: number, windowMs: number): RateLimiter {
  const hits = new Map<string, number[]>();
  return {
    check(key) {
      const now = Date.now();
      const recent = (hits.get(key) ?? []).filter((t) => now - t < windowMs);
      if (recent.length >= limit) {
        hits.set(key, recent);
        const retryAfterSeconds = Math.ceil((windowMs - (now - recent[0])) / 1000);
        return { allowed: false, remaining: 0, retryAfterSeconds };
      }
      recent.push(now);
      hits.set(key, recent);
      return { allowed: true, remaining: limit - recent.length, retryAfterSeconds: 0 };
    },
  };
}
