"use client";

import { useState } from "react";
import { CheckCircle2, Loader2, Play } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { DemoCursor } from "@/modules/demo/runner";
import { runDemoHistoryAction } from "./actions";

export function DemoHistoryRunner({ initial, total }: { initial: DemoCursor | null; total: number }) {
  const [cursor, setCursor] = useState<DemoCursor | null>(initial);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [log, setLog] = useState<string[]>([]);
  const done = cursor?.phase === "done";
  const pct = cursor ? Math.round((cursor.next / total) * 100) : 0;

  async function run() {
    setRunning(true);
    setError(null);
    let c = cursor;
    try {
      for (;;) {
        const r = await runDemoHistoryAction(c);
        if ("error" in r) {
          setError(r.error);
          break;
        }
        c = r.cursor;
        setCursor(c);
        setLog((l) => [...l, ...r.log].slice(-12));
        if (c.phase === "done") break;
      }
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setRunning(false);
    }
  }

  return (
    <div className="space-y-4">
      <div className="h-2.5 w-full overflow-hidden rounded-full bg-navy-50">
        <div className="h-full rounded-full bg-success transition-all" style={{ width: `${done ? 100 : pct}%` }} />
      </div>
      <p className="text-sm text-muted-foreground" data-testid="demo-progress">
        {done
          ? `Terminado: ${cursor!.done} operaciones generadas${cursor!.failed ? ` (${cursor!.failed} canceladas por las reglas de la app)` : ""}.`
          : cursor
            ? `${cursor.next} de ${total} operaciones (${pct} %).`
            : "Tarda unos dos minutos. Puedes dejar esta pestaña abierta mientras termina."}
      </p>
      {done ? (
        <p className="flex items-center gap-2 text-sm font-medium text-success"><CheckCircle2 className="size-4" />Historial listo. Revisa el panel, la tesorería y la contabilidad.</p>
      ) : (
        <Button onClick={run} disabled={running} data-testid="demo-run">
          {running ? <Loader2 className="animate-spin" /> : <Play />}
          {running ? "Generando…" : cursor ? "Continuar" : "Generar historial de demostración"}
        </Button>
      )}
      {error && <p className="text-sm text-destructive" role="alert">{error}</p>}
      {log.length > 0 && (
        <ul className="space-y-1 rounded-lg bg-navy-50/60 p-3 font-mono text-xs text-muted-foreground">
          {log.map((l, i) => <li key={i}>{l}</li>)}
        </ul>
      )}
    </div>
  );
}
