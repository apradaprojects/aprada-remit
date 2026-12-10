import Link from "next/link";
import { Logo } from "@/components/brand/logo";
import { Button } from "@/components/ui/button";
import { LocaleSwitcher } from "./locale-switcher";
import { getDictionary } from "@/lib/i18n";
import { getAccess } from "@/modules/access/guards";

export async function SiteHeader() {
  const { locale, t } = await getDictionary();
  const access = await getAccess();

  return (
    <header className="sticky top-0 z-40 border-b bg-white/90 backdrop-blur supports-[backdrop-filter]:bg-white/75">
      <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-2 px-4 sm:gap-4 sm:px-6">
        <Link href="/" aria-label="APRADA REMIT" className="shrink-0">
          <Logo />
        </Link>
        <nav className="hidden items-center gap-6 text-sm text-muted-foreground md:flex">
          <Link href="/#como-funciona" className="hover:text-foreground">{t.nav.howItWorks}</Link>
          <Link href="/#faq" className="hover:text-foreground">{t.nav.faq}</Link>
          <Link href="/#soporte" className="hover:text-foreground">{t.nav.support}</Link>
        </nav>
        <div className="flex items-center gap-2">
          <LocaleSwitcher locale={locale} />
          {access ? (
            <Button asChild size="sm">
              <Link href={access.isStaff ? "/admin" : "/cuenta"}>{access.isStaff ? t.nav.backOffice : t.nav.myAccount}</Link>
            </Button>
          ) : (
            <>
              <Button asChild variant="ghost" size="sm" className="hidden sm:inline-flex">
                <Link href="/login">{t.nav.login}</Link>
              </Button>
              <Button asChild size="sm" className="px-2.5 sm:px-3">
                <Link href="/registro">{t.nav.register}</Link>
              </Button>
            </>
          )}
        </div>
      </div>
    </header>
  );
}
