import { ComingSoon } from "@/components/layout/coming-soon";
import { getDictionary } from "@/lib/i18n";

export default async function Page() {
  const { t } = await getDictionary();
  return <ComingSoon title={t.account.notifications} description={t.account.comingSoon} phase={3} />;
}
