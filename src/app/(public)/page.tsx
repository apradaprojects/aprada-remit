import Link from "next/link";
import { ArrowRight, CheckCheck, CheckCircle2, Mail, MessageCircle, Zap } from "lucide-react";
import { FlowBackground } from "@/components/brand/flow-background";
import { Calculator } from "@/components/calculator/calculator";
import { getDictionary } from "@/lib/i18n";
import { detectSendCurrency } from "@/lib/region-server";
import { cloudConfig } from "@/modules/whatsapp/cloud-api";

/** *negrita* de WhatsApp en el chat de ejemplo (texto fijo del diccionario) */
function ChatText({ text }: { text: string }) {
  return (
    <>
      {text.split("\n").map((line, i) => (
        <span key={i} className="block">
          {line.split(/(\*[^*]+\*)/g).map((part, j) => (/^\*[^*]+\*$/.test(part) ? <strong key={j}>{part.slice(1, -1)}</strong> : part))}
        </span>
      ))}
    </>
  );
}

export default async function HomePage() {
  const { locale, t } = await getDictionary();
  const { currency, detected } = await detectSendCurrency();
  const waNumber = cloudConfig()?.businessNumber ?? null;
  const w = t.whatsapp;
  const chat = [
    { me: true, text: w.chat.user1 }, { me: false, text: w.chat.bot1 },
    { me: true, text: w.chat.user2 }, { me: false, text: w.chat.bot2 },
    { me: true, text: w.chat.user3 }, { me: false, text: w.chat.bot3 },
  ];

  return (
    <>
      {/* Bloque marino de lado a lado con titular en Manrope */}
      <section className="relative isolate">
        <div className="absolute inset-x-0 top-0 -z-10 h-[30rem] overflow-hidden bg-navy-900 sm:h-[33rem]">
          <FlowBackground />
        </div>
        <div className="mx-auto max-w-5xl px-4 pt-8 text-center text-white sm:px-6 sm:pt-12">
          <p className="inline-flex items-center gap-2 rounded-full bg-white/10 px-3.5 py-1.5 text-xs font-medium text-white/90 ring-1 ring-white/15">
            <span className="size-1.5 rounded-full bg-[var(--yuyo-green)]" aria-hidden />
            {t.hero.eyebrow}
          </p>
          <h1 className="mx-auto mt-5 max-w-4xl text-[2.6rem] leading-[1.02] font-semibold tracking-[-0.035em] sm:text-6xl lg:text-[4.25rem]">
            {t.hero.headlineA}
            {t.hero.headlineB}
            <span className="text-[var(--yuyo-green)]">{t.hero.headlineC}</span>
            {t.hero.headlineD}
          </h1>
          <p className="mx-auto mt-5 max-w-2xl text-base leading-relaxed text-white/80 sm:text-lg">{t.hero.subtitle}</p>
        </div>

        <div className="relative mt-8 px-4 sm:mt-10 sm:px-6">
          <Calculator t={t.calculator} locale={locale} initialCurrency={currency} detected={detected} />
        </div>

        <div className="mx-auto mt-8 flex max-w-5xl flex-col items-center gap-5 px-4 sm:px-6">
          <ul className="flex flex-wrap justify-center gap-x-6 gap-y-2.5 text-sm text-navy-950">
            {[t.hero.trust1, t.hero.trust2, t.hero.trust3].map((item) => (
              <li key={item} className="flex items-center gap-2">
                <CheckCircle2 className="size-4 text-success" aria-hidden />
                {item}
              </li>
            ))}
          </ul>
          <Link
            href="/envio-expres"
            data-testid="home-express"
            className="group inline-flex items-center gap-2 rounded-full bg-navy-50 px-5 py-3 text-sm font-semibold text-navy-900 ring-1 ring-navy-100 transition-colors hover:bg-navy-100"
          >
            <Zap className="size-4" aria-hidden />
            {t.hero.express}
            <ArrowRight className="size-4 transition-transform group-hover:translate-x-0.5" aria-hidden />
          </Link>
        </div>
      </section>

      <section id="como-funciona" className="mx-auto max-w-6xl scroll-mt-24 px-4 py-20 sm:px-6">
        <h2 className="text-3xl font-semibold tracking-tight text-navy-950 sm:text-4xl">
          {t.how.title}
        </h2>
        <ol className="mt-10 grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
          {t.how.steps.map((step, i) => (
            <li key={step.title} className="rounded-3xl bg-navy-50 p-6">
              <span className="tabular flex size-10 items-center justify-center rounded-full bg-primary text-base font-semibold text-white">
                {i + 1}
              </span>
              <h3 className="mt-5 text-lg font-semibold text-navy-950">{step.title}</h3>
              <p className="mt-1.5 text-sm leading-relaxed text-muted-foreground">{step.body}</p>
            </li>
          ))}
        </ol>
      </section>

      <section id="whatsapp" className="scroll-mt-24 bg-[var(--yuyo-white)]" data-testid="home-whatsapp">
        <div className="mx-auto grid max-w-6xl items-center gap-12 px-4 py-20 sm:px-6 lg:grid-cols-[1.1fr_0.9fr]">
          <div>
            <p className="inline-flex items-center gap-2 rounded-full bg-[var(--yuyo-green)]/15 px-3 py-1 text-xs font-semibold text-[var(--yuyo-teal)]">
              <MessageCircle className="size-3.5" aria-hidden />{w.eyebrow}
            </p>
            <h2 className="mt-4 text-3xl font-semibold tracking-tight text-navy-950 sm:text-4xl">{w.title}</h2>
            <p className="mt-4 max-w-xl text-base leading-relaxed text-muted-foreground">{w.body}</p>
            <ul className="mt-6 space-y-3">
              {w.points.map((p) => (
                <li key={p} className="flex items-start gap-2.5 text-sm text-navy-950">
                  <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-success" aria-hidden />{p}
                </li>
              ))}
            </ul>
            <div className="mt-8 flex flex-wrap gap-3">
              <Link href="/registro" className="group inline-flex items-center gap-2 rounded-full bg-primary px-5 py-3 text-sm font-semibold text-white transition-colors hover:bg-navy-800">
                {w.cta}<ArrowRight className="size-4 transition-transform group-hover:translate-x-0.5" aria-hidden />
              </Link>
              <Link href="/login?next=/cuenta/whatsapp" className="inline-flex items-center gap-2 rounded-full bg-white px-5 py-3 text-sm font-semibold text-navy-900 ring-1 ring-navy-100 transition-colors hover:bg-navy-50">
                {w.ctaLinked}
              </Link>
              {waNumber && (
                <a href={`https://wa.me/${waNumber}`} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-2 rounded-full bg-[var(--yuyo-green)] px-5 py-3 text-sm font-semibold text-white">
                  <MessageCircle className="size-4" aria-hidden />{w.open}
                </a>
              )}
            </div>
            <p className="mt-4 text-xs text-muted-foreground">{w.note}</p>
          </div>

          <div className="mx-auto w-full max-w-[340px]" aria-hidden>
            <div className="overflow-hidden rounded-[2rem] border-8 border-navy-950 bg-navy-950 shadow-2xl">
              <div className="flex items-center gap-3 bg-navy-900 px-4 py-3 text-white">
                <div className="grid size-8 place-items-center rounded-full bg-[var(--yuyo-green)] text-xs font-bold">YU</div>
                <div>
                  <p className="text-sm font-semibold leading-tight">YUYO</p>
                  <p className="text-[11px] text-white/70">WhatsApp</p>
                </div>
              </div>
              <div className="space-y-2 bg-[#ece5dd] px-3 py-4">
                {chat.map((m, i) => (
                  <div key={i} className={m.me ? "flex justify-end" : "flex justify-start"}>
                    <div className={`max-w-[85%] rounded-lg px-3 py-2 text-[13px] leading-snug text-[#111b21] shadow-sm ${m.me ? "rounded-tr-none bg-[#d9fdd3]" : "rounded-tl-none bg-white"}`}>
                      <ChatText text={m.text} />
                      {m.me && <CheckCheck className="ml-auto mt-0.5 size-3 text-[#53bdeb]" />}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      </section>

      <section id="faq" className="scroll-mt-24">
        <div className="mx-auto max-w-3xl px-4 py-20 sm:px-6">
          <h2 className="text-3xl font-semibold tracking-tight text-navy-950 sm:text-4xl">{t.faq.title}</h2>
          <div className="mt-8 space-y-3">
            {t.faq.items.map((item) => (
              <details key={item.q} className="group rounded-2xl bg-white px-6 py-5 shadow-xs ring-1 ring-black/5">
                <summary className="flex cursor-pointer list-none items-center justify-between gap-4 font-semibold text-navy-950">
                  {item.q}
                  <span className="flex size-7 shrink-0 items-center justify-center rounded-full bg-navy-50 text-navy-900 transition-transform group-open:rotate-45" aria-hidden>+</span>
                </summary>
                <p className="mt-3 text-sm leading-relaxed text-muted-foreground">{item.a}</p>
              </details>
            ))}
          </div>
        </div>
      </section>

      <section id="soporte" className="mx-auto max-w-6xl scroll-mt-24 px-4 py-20 sm:px-6">
        <div className="relative flex flex-col items-start justify-between gap-6 overflow-hidden rounded-[2rem] bg-navy-900 p-8 text-white sm:p-10 md:flex-row md:items-center">
          <div>
            <h2 className="text-2xl font-semibold sm:text-3xl">{t.contact.title}</h2>
            <p className="mt-2 max-w-xl text-sm text-white/75">{t.contact.body}</p>
          </div>
          <div className="text-sm">
            <p className="flex items-center gap-2 rounded-full bg-white px-4 py-2.5 font-semibold text-navy-900"><Mail className="size-4" />{t.contact.email}</p>
            <p className="mt-2 text-xs text-white/60">{t.contact.emailNote}</p>
          </div>
        </div>
      </section>
    </>
  );
}
