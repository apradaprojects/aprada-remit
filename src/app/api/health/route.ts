import { NextResponse } from "next/server";
import { createSystemClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";

export async function GET() {
  const started = Date.now();
  const { error } = await createSystemClient().from("platform_settings").select("key").limit(1);
  return NextResponse.json(
    { status: error ? "degraded" : "ok", database: error ? "error" : "ok", latencyMs: Date.now() - started },
    { status: error ? 503 : 200, headers: { "Cache-Control": "no-store" } },
  );
}
