/**
 * Limitador de ventana deslizante en memoria. Suficiente para DEMO y una sola instancia.
 * En producción sustituir por un almacén compartido (Redis/Upstash) manteniendo la interfaz.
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

// Límites compartidos por la aplicación
export const authLimiter = createMemoryRateLimiter(10, 15 * 60 * 1000); // 10 intentos / 15 min
