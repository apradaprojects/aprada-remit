import type { Metadata, Viewport } from "next";
import "@fontsource-variable/manrope";
import { GeistMono } from "geist/font/mono";
import { DemoBanner } from "@/components/layout/demo-banner";
import { ServiceWorkerRegister } from "@/components/layout/sw-register";
import { getDictionary } from "@/lib/i18n";
import { isDemo } from "@/lib/env";
import "./globals.css";

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getDictionary();
  return {
    title: { default: t.meta.title, template: "%s · YUYO" },
    description: t.meta.description,
    applicationName: "YUYO",
    appleWebApp: { capable: true, title: "YUYO", statusBarStyle: "default" },
    icons: { icon: "/icons/icon.svg", apple: "/icons/apple-touch-icon.png" },
    robots: isDemo ? { index: false, follow: false } : undefined,
  };
}

export const viewport: Viewport = {
  themeColor: "#102D46",
  width: "device-width",
  initialScale: 1,
};

export default async function RootLayout({ children }: LayoutProps<"/">) {
  const { locale, t } = await getDictionary();
  return (
    <html lang={locale} className={`${GeistMono.variable} h-full antialiased`}>
      <body className="flex min-h-full flex-col font-sans">
        {isDemo && <DemoBanner text={t.demo.banner} />}
        {children}
        <ServiceWorkerRegister />
      </body>
    </html>
  );
}
