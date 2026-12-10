import { Logo } from "@/components/brand/logo";

export default function OfflinePage() {
  return (
    <main className="flex flex-1 flex-col items-center justify-center gap-4 p-8 text-center">
      <Logo />
      <h1 className="text-xl font-semibold">Sin conexión</h1>
      <p className="max-w-sm text-sm text-muted-foreground">
        Por seguridad, la información de tus operaciones solo se muestra con conexión. Vuelve a intentarlo cuando
        recuperes la red.
      </p>
    </main>
  );
}
