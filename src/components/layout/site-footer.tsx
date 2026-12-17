import Link from "next/link";
import { Logo } from "@/components/brand/logo";
import { getDictionary } from "@/lib/i18n";
import { companyDisplayName } from "@/config/company";

export async function SiteFooter() {
  const { t } = await getDictionary();
  return (
    <footer className="mt-auto border-t bg-[var(--yuyo-white)]">
      <div className="mx-auto grid max-w-6xl gap-6 px-4 py-10 sm:px-6 md:grid-cols-[1fr_auto]">
        <div className="space-y-3">
          <Logo />
          <p className="max-w-md text-xs leading-relaxed text-muted-foreground">{t.footer.disclaimer}</p>
          <p className="text-xs text-muted-foreground">
            {t.footer.cadSource}{" "}
            <a href="https://yadio.io" target="_blank" rel="noreferrer" className="underline hover:text-foreground">yadio.io</a>
          </p>
        </div>
        <nav className="flex gap-5 text-sm text-muted-foreground md:items-start">
          <Link href="/legal#aviso" className="hover:text-foreground">{t.footer.legal}</Link>
          <Link href="/legal#privacidad" className="hover:text-foreground">{t.footer.privacy}</Link>
          <Link href="/legal#terminos" className="hover:text-foreground">{t.footer.terms}</Link>
          <Link href="/legal#cookies" className="hover:text-foreground">Cookies</Link>
        </nav>
      </div>
      <div className="border-t">
        <p className="mx-auto max-w-6xl px-4 py-4 text-xs text-muted-foreground sm:px-6">
          © {new Date().getFullYear()} {companyDisplayName()}. {t.footer.rights}
        </p>
      </div>
    </footer>
  );
}
