import { NextResponse, type NextRequest } from "next/server";
import { createServerClient } from "@supabase/ssr";

const PROTECTED_PREFIXES = ["/cuenta", "/admin"];

/** Duración máxima de una sesión desde el inicio de sesión, aunque se use a diario. */
export const SESSION_MAX_AGE_HOURS = 24;
/** Cierre por inactividad. */
export const SESSION_IDLE_MINUTES = 60;
const LAST_SEEN_COOKIE = "ar_last_seen";

type Amr = { method: string; timestamp: number }[];

/** Momento del inicio de sesión principal (contraseña, enlace, recuperación), sin contar el MFA. */
export function primaryLoginAt(amr: Amr | undefined): number | null {
  const ts = (amr ?? []).filter((m) => !/totp|mfa/.test(m.method)).map((m) => m.timestamp);
  return ts.length ? Math.max(...ts) : null;
}

export function sessionExpired(loginAt: number | null, lastSeen: number | null, now = Date.now() / 1000): boolean {
  if (loginAt !== null && now - loginAt > SESSION_MAX_AGE_HOURS * 3600) return true;
  // Una marca de actividad anterior al inicio de sesión actual es de otra sesión: se ignora
  if (lastSeen !== null && (loginAt === null || lastSeen >= loginAt) && now - lastSeen > SESSION_IDLE_MINUTES * 60) return true;
  return false;
}

/** Refresca la sesión en cada petición y redirige al login las rutas privadas. */
export async function updateSession(request: NextRequest) {
  let response = NextResponse.next({ request });

  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!,
    {
      cookies: {
        getAll() {
          return request.cookies.getAll();
        },
        setAll(cookiesToSet) {
          cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value));
          response = NextResponse.next({ request });
          cookiesToSet.forEach(({ name, value, options }) => response.cookies.set(name, value, options));
        },
      },
    },
  );

  // getClaims valida el JWT (no confiar en getSession en servidor)
  const { data } = await supabase.auth.getClaims();
  const isAuthenticated = Boolean(data?.claims?.sub);
  const path = request.nextUrl.pathname;
  const isProtected = PROTECTED_PREFIXES.some((p) => path === p || path.startsWith(`${p}/`));

  if (isAuthenticated) {
    const now = Math.floor(Date.now() / 1000);
    const lastRaw = Number(request.cookies.get(LAST_SEEN_COOKIE)?.value);
    const lastSeen = Number.isFinite(lastRaw) && lastRaw > 0 ? lastRaw : null;
    if (sessionExpired(primaryLoginAt(data?.claims?.amr as Amr | undefined), lastSeen, now)) {
      // Sesión demasiado antigua o inactiva: se revoca y se pide iniciar sesión de nuevo
      await supabase.auth.signOut({ scope: "local" });
      const url = request.nextUrl.clone();
      url.pathname = "/login";
      url.search = isProtected ? `?next=${encodeURIComponent(path)}&expirada=1` : "?expirada=1";
      const redirect = NextResponse.redirect(url);
      response.cookies.getAll().forEach((c) => redirect.cookies.set(c));
      redirect.cookies.delete(LAST_SEEN_COOKIE);
      return redirect;
    }
    response.cookies.set(LAST_SEEN_COOKIE, String(now), {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax",
      path: "/",
      maxAge: SESSION_MAX_AGE_HOURS * 3600,
    });
  }

  if (!isAuthenticated && isProtected) {
    const url = request.nextUrl.clone();
    url.pathname = "/login";
    url.search = `?next=${encodeURIComponent(path)}`;
    return NextResponse.redirect(url);
  }

  return response;
}
