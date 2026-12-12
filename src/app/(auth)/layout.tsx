import Link from "next/link";
import { Logo } from "@/components/brand/logo";
import { LocaleSwitcher } from "@/components/layout/locale-switcher";
import { getLocale } from "@/lib/i18n";

export default async function AuthLayout({ children }: { children: React.ReactNode }) {
  const locale = await getLocale();
  return (
    <div className="theme-remit relative isolate flex flex-1 flex-col bg-[#f6f7fb]">
      <div aria-hidden className="absolute inset-x-0 top-0 -z-10 h-[76px] bg-navy-900" />
      <div aria-hidden className="remit-stripes absolute inset-x-0 top-[76px] -z-10 h-6 opacity-40" />
      <header className="mx-auto flex w-full max-w-6xl items-center justify-between h-[76px] px-4 sm:px-6">
        <Link href="/" aria-label="APRADA REMIT"><Logo inverted /></Link>
        <LocaleSwitcher locale={locale} tone="dark" />
      </header>
      <main className="flex flex-1 items-start justify-center px-4 pt-6 pb-16 sm:pt-10">{children}</main>
    </div>
  );
}
