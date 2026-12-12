import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { computeQuote } from "@/lib/money";
import { ipFrom } from "@/lib/client-ip";
import { LIMITS, rateLimit } from "@/lib/rate-limit-server";
import { getActiveCommercialRate, getQuoteValiditySeconds } from "@/modules/rates/active-rate";

/**
 * Vista previa pública de la calculadora. NO crea cotización (eso exige cuenta: Fase 2).
 * Todos los valores proceden de la configuración del servidor.
 */
const querySchema = z.object({
  currency: z.enum(["EUR", "USD", "CAD"]),
  payout: z.enum(["VES", "USDT"]).default("VES"),
  amount: z
    .string()
    .regex(/^\d{1,7}(\.\d{1,2})?$/, "Importe no válido"),
});

export async function GET(request: NextRequest) {
  const rl = await rateLimit("preview", ipFrom(request.headers), ...LIMITS.preview);
  if (!rl.allowed) {
    return NextResponse.json({ error: "rate_limited" }, { status: 429, headers: { "Retry-After": String(rl.retryAfterSeconds) } });
  }

  const parsed = querySchema.safeParse({
    currency: request.nextUrl.searchParams.get("currency"),
    payout: request.nextUrl.searchParams.get("payout") ?? undefined,
    amount: request.nextUrl.searchParams.get("amount"),
  });
  if (!parsed.success) return NextResponse.json({ error: "invalid_input" }, { status: 400 });

  const { currency, payout, amount } = parsed.data;
  const [rate, validitySeconds] = await Promise.all([getActiveCommercialRate(currency, payout), getQuoteValiditySeconds()]);
  if (!rate) {
    return NextResponse.json({ available: false, currency, payout }, { headers: { "Cache-Control": "no-store" } });
  }

  const limits = { min: String(rate.fee.minSendAmount), max: String(rate.fee.maxSendAmount) };
  try {
    const q = computeQuote(amount, rate.rate, rate.fee);
    return NextResponse.json(
      {
        available: true,
        currency,
        payout,
        sendAmount: q.sendAmount.toFixed(2),
        feeAmount: q.feeAmount.toFixed(2),
        netAmount: q.netAmount.toFixed(2),
        rate: q.rateApplied.toString(),
        receiveAmount: q.receiveAmount.toFixed(2),
        validitySeconds,
        limits,
        computedAt: new Date().toISOString(),
      },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (e) {
    if (e instanceof RangeError) {
      return NextResponse.json({ available: true, currency, payout, outOfRange: true, limits }, { headers: { "Cache-Control": "no-store" } });
    }
    throw e;
  }
}
