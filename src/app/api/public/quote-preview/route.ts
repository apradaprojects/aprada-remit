import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { computeQuote } from "@/lib/money";
import { createMemoryRateLimiter } from "@/lib/rate-limit";
import { getActiveCommercialRate, getQuoteValiditySeconds } from "@/modules/rates/active-rate";

/**
 * Vista previa pública de la calculadora. NO crea cotización (eso exige cuenta: Fase 2).
 * Todos los valores proceden de la configuración del servidor.
 */
const limiter = createMemoryRateLimiter(120, 60_000);

const querySchema = z.object({
  currency: z.enum(["EUR", "USD"]),
  amount: z
    .string()
    .regex(/^\d{1,7}(\.\d{1,2})?$/, "Importe no válido"),
});

export async function GET(request: NextRequest) {
  const ip = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "local";
  const rl = limiter.check(`preview:${ip}`);
  if (!rl.allowed) {
    return NextResponse.json({ error: "rate_limited" }, { status: 429, headers: { "Retry-After": String(rl.retryAfterSeconds) } });
  }

  const parsed = querySchema.safeParse({
    currency: request.nextUrl.searchParams.get("currency"),
    amount: request.nextUrl.searchParams.get("amount"),
  });
  if (!parsed.success) return NextResponse.json({ error: "invalid_input" }, { status: 400 });

  const { currency, amount } = parsed.data;
  const [rate, validitySeconds] = await Promise.all([getActiveCommercialRate(currency), getQuoteValiditySeconds()]);
  if (!rate) {
    return NextResponse.json({ available: false, currency }, { headers: { "Cache-Control": "no-store" } });
  }

  const limits = { min: String(rate.fee.minSendAmount), max: String(rate.fee.maxSendAmount) };
  try {
    const q = computeQuote(amount, rate.rate, rate.fee);
    return NextResponse.json(
      {
        available: true,
        currency,
        sendAmount: q.sendAmount.toFixed(2),
        feeAmount: q.feeAmount.toFixed(2),
        netAmount: q.netAmount.toFixed(2),
        rate: q.rateApplied.toString(),
        receiveAmountVes: q.receiveAmountVes.toFixed(2),
        validitySeconds,
        limits,
        computedAt: new Date().toISOString(),
      },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (e) {
    if (e instanceof RangeError) {
      return NextResponse.json({ available: true, currency, outOfRange: true, limits }, { headers: { "Cache-Control": "no-store" } });
    }
    throw e;
  }
}
