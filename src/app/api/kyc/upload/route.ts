import { randomUUID } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { createSystemClient } from "@/lib/supabase/admin";
import { createMemoryRateLimiter } from "@/lib/rate-limit";
import { KYC_FILE_KINDS, MAX_UPLOAD_BYTES, sniffUpload } from "@/modules/kyc/files";

/**
 * Subida de documentos de identidad. El navegador nunca escribe en Storage:
 * el servidor valida sesión, estado KYC, tamaño y tipo REAL del fichero (firma),
 * y lo guarda en el bucket privado con un nombre aleatorio bajo la carpeta del usuario.
 */
const limiter = createMemoryRateLimiter(20, 60 * 60_000);

export async function POST(request: NextRequest) {
  const supabase = await createClient();
  const { data: claims } = await supabase.auth.getClaims();
  const userId = claims?.claims?.sub as string | undefined;
  if (!userId) return NextResponse.json({ error: "Sesión no válida." }, { status: 401 });

  const rl = limiter.check(`kyc-upload:${userId}`);
  if (!rl.allowed) return NextResponse.json({ error: "Demasiadas subidas. Inténtalo más tarde." }, { status: 429 });

  const { data: account } = await supabase.from("users").select("account_type, status, kyc_status").eq("id", userId).single();
  if (!account || account.account_type !== "client" || account.status !== "active") {
    return NextResponse.json({ error: "Operación no permitida." }, { status: 403 });
  }
  if (!["not_started", "rejected", "expired"].includes(account.kyc_status)) {
    return NextResponse.json({ error: "Ya tienes una verificación en curso o aprobada." }, { status: 409 });
  }

  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return NextResponse.json({ error: "Solicitud no válida." }, { status: 400 });
  }
  const kind = z.enum(KYC_FILE_KINDS).safeParse(form.get("kind"));
  const file = form.get("file");
  if (!kind.success || !(file instanceof File)) return NextResponse.json({ error: "Solicitud no válida." }, { status: 400 });
  if (file.size === 0 || file.size > MAX_UPLOAD_BYTES) {
    return NextResponse.json({ error: "El fichero debe pesar como máximo 10 MB." }, { status: 413 });
  }
  const bytes = new Uint8Array(await file.arrayBuffer());
  const type = sniffUpload(bytes);
  if (!type) return NextResponse.json({ error: "Formato no admitido. Usa JPG, PNG, WEBP o PDF." }, { status: 415 });

  const path = `${userId}/kyc/${randomUUID()}.${type.ext}`;
  const { error } = await createSystemClient().storage.from("kyc-documents").upload(path, bytes, {
    contentType: type.mime,
    upsert: false,
  });
  if (error) return NextResponse.json({ error: "No se pudo guardar el fichero." }, { status: 500 });
  return NextResponse.json({ kind: kind.data, path, size: file.size, mime: type.mime });
}
