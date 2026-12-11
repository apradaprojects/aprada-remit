import { safeInternalPath } from "@/lib/safe-path";
import { NextResponse, type NextRequest } from "next/server";
import type { EmailOtpType } from "@supabase/supabase-js";
import { createClient } from "@/lib/supabase/server";
import { registerDevice } from "@/modules/express/server";

/** Confirmación de email / enlaces de Supabase Auth */
export async function GET(request: NextRequest) {
  const { searchParams, origin } = request.nextUrl;
  const nextParam = searchParams.get("next") ?? "/cuenta";
  const next = safeInternalPath(nextParam, "/cuenta")!;
  const supabase = await createClient();

  const code = searchParams.get("code");
  const tokenHash = searchParams.get("token_hash");
  const type = searchParams.get("type") as EmailOtpType | null;

  const { error } = code
    ? await supabase.auth.exchangeCodeForSession(code)
    : tokenHash && type
      ? await supabase.auth.verifyOtp({ token_hash: tokenHash, type })
      : { error: new Error("missing_code") };

  if (!error) {
    // Vinculación de identidades (antifraude): solo clientes; el personal no se registra aquí
    const { data } = await supabase.auth.getUser();
    const { data: access } = await supabase.rpc("my_access");
    if (data.user && !(access as { is_staff?: boolean } | null)?.is_staff) await registerDevice(data.user.id);
  }
  return NextResponse.redirect(new URL(error ? "/login?error=link" : next, origin));
}
