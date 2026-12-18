import Link from "next/link";
import { Logo } from "@/components/brand/logo";
import { LocaleSwitcher } from "./locale-switcher";
import { getDictionary } from "@/lib/i18n";
import { getAccess } from "@/modules/access/guards";

/** Cabecera pública sobre el azul de marca: menú limpio, idioma, acceso y registro en píldora teal. */
export async function SiteHeader() {
  const { locale, t } = await getDictionary();
  const access = await getAccess();

  return (
    <header className="sticky top-0 z-40 bg-navy-900 text-white">
      <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-2 px-4 sm:h-[72px] sm:gap-4 sm:px-6">
        <Link href="/" aria-label="YUYO" className="shrink-0">
          <Logo inverted />
        </Link>
        <nav className="hidden items-center gap-1 text-sm font-medium md:flex">
          {[
            { href: "/#como-funciona", label: t.nav.howItWorks },
            { href: "/#whatsapp", label: "WhatsApp" },
            { href: "/#faq", label: t.nav.faq },
            { href: "/#soporte", label: t.nav.support },
          ].map((item) => (
            <Link key={item.href} href={item.href} className="rounded-full px-4 py-2 text-white/85 transition-colors hover:bg-white/10 hover:text-white">
              {item.label}
            </Link>
          ))}
        </nav>
        <div className="flex items-center gap-1.5 sm:gap-3">
          <LocaleSwitcher locale={locale} tone="dark" />
          {access ? (
            <Link
              href={access.isStaff ? "/admin" : "/cuenta"}
              className="inline-flex h-9 items-center rounded-full bg-white px-4 text-sm font-semibold text-navy-900 transition-colors hover:bg-white/90"
            >
              {access.isStaff ? t.nav.backOffice : t.nav.myAccount}
            </Link>
          ) : (
            <>
              <Link href="/login" className="hidden rounded-full px-3 py-2 text-sm font-semibold text-white hover:bg-white/10 sm:inline-flex">
                {t.nav.login}
              </Link>
              <Link
                href="/registro"
                className="inline-flex h-9 items-center rounded-full bg-primary px-3.5 text-sm font-semibold text-white transition-colors hover:bg-[var(--brand-hover)] sm:h-10 sm:px-5"
              >
                {t.nav.register}
              </Link>
            </>
          )}
        </div>
      </div>
    </header>
  );
}
