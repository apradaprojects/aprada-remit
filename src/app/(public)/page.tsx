import Link from "next/link";
import { CheckCircle2, Mail, Zap } from "lucide-react";
import { Calculator } from "@/components/calculator/calculator";
import { getDictionary } from "@/lib/i18n";

export default async function HomePage() {
  const { locale, t } = await getDictionary();

  return (
    <>
      <section className="relative overflow-hidden border-b bg-gradient-to-b from-navy-50 to-white">
        <div className="mx-auto grid max-w-6xl items-center gap-10 px-4 py-8 sm:px-6 sm:py-12 md:grid-cols-[1.1fr_1fr] md:py-20">
          <div className="space-y-6">
            <p className="text-xs font-semibold tracking-[0.18em] text-navy-700 uppercase">{t.hero.eyebrow}</p>
            <h1 className="text-3xl leading-[1.1] font-semibold tracking-tight text-navy-950 sm:text-5xl">{t.hero.title}</h1>
            <p className="max-w-xl text-base leading-relaxed text-muted-foreground sm:text-lg">{t.hero.subtitle}</p>
            <ul className="space-y-2.5 text-sm text-navy-900">
              {[t.hero.trust1, t.hero.trust2, t.hero.trust3].map((item) => (
                <li key={item} className="flex items-center gap-2.5">
                  <CheckCircle2 className="size-4 text-success" aria-hidden />
                  {item}
                </li>
              ))}
            </ul>
            <Link href="/envio-expres" data-testid="home-express"
              className="inline-flex items-center gap-2 rounded-lg border border-navy-200 bg-white px-4 py-2.5 text-sm font-medium text-navy-900 shadow-xs hover:bg-navy-50">
              <Zap className="size-4 text-navy-700" aria-hidden />
              {locale === "en" ? "One-off transfer? Send without creating a full account" : "¿Un envío puntual? Envía sin crear una cuenta completa"}
            </Link>
          </div>
          <div className="md:pl-6">
            <Calculator t={t.calculator} locale={locale} />
          </div>
        </div>
      </section>

      <section id="como-funciona" className="mx-auto max-w-6xl scroll-mt-20 px-4 py-16 sm:px-6">
        <h2 className="text-2xl font-semibold tracking-tight text-navy-950">{t.how.title}</h2>
        <ol className="mt-8 grid gap-6 sm:grid-cols-2 lg:grid-cols-4">
          {t.how.steps.map((step, i) => (
            <li key={step.title} className="rounded-xl border p-5">
              <span className="tabular flex size-8 items-center justify-center rounded-full bg-navy-900 text-sm font-semibold text-white">
                {i + 1}
              </span>
              <h3 className="mt-4 font-medium text-navy-950">{step.title}</h3>
              <p className="mt-1.5 text-sm leading-relaxed text-muted-foreground">{step.body}</p>
            </li>
          ))}
        </ol>
      </section>

      <section id="faq" className="scroll-mt-20 border-y bg-navy-50/40">
        <div className="mx-auto max-w-3xl px-4 py-16 sm:px-6">
          <h2 className="text-2xl font-semibold tracking-tight text-navy-950">{t.faq.title}</h2>
          <div className="mt-6 divide-y rounded-xl border bg-white">
            {t.faq.items.map((item) => (
              <details key={item.q} className="group px-5 py-4">
                <summary className="flex cursor-pointer list-none items-center justify-between gap-4 font-medium text-navy-950">
                  {item.q}
                  <span className="text-muted-foreground transition-transform group-open:rotate-45" aria-hidden>+</span>
                </summary>
                <p className="mt-2 text-sm leading-relaxed text-muted-foreground">{item.a}</p>
              </details>
            ))}
          </div>
        </div>
      </section>

      <section id="soporte" className="mx-auto max-w-6xl scroll-mt-20 px-4 py-16 sm:px-6">
        <div className="flex flex-col items-start justify-between gap-6 rounded-2xl bg-navy-900 p-8 text-white md:flex-row md:items-center">
          <div>
            <h2 className="text-xl font-semibold">{t.contact.title}</h2>
            <p className="mt-1.5 max-w-xl text-sm text-white/70">{t.contact.body}</p>
          </div>
          <div className="text-sm">
            <p className="flex items-center gap-2 font-medium"><Mail className="size-4" />{t.contact.email}</p>
            <p className="mt-1 text-xs text-white/50">{t.contact.emailNote}</p>
          </div>
        </div>
      </section>
    </>
  );
}
