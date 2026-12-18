"use client";

import { Fragment, useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { CheckCheck, List, Loader2, RotateCcw, SendHorizontal, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { simulatorRefreshAction, simulatorResetAction, simulatorSendAction, type SimMessage } from "./actions";

/** Formato de WhatsApp: *negrita*, saltos de línea y enlaces. Sin HTML: todo son nodos de React. */
function Rich({ text }: { text: string }) {
  return (
    <>
      {text.split("\n").map((line, i) => (
        <Fragment key={i}>
          {i > 0 && <br />}
          {line.split(/(\*[^*\n]+\*|https?:\/\/[^\s]+)/g).map((part, j) => {
            if (/^\*[^*]+\*$/.test(part)) return <strong key={j}>{part.slice(1, -1)}</strong>;
            if (/^https?:\/\//.test(part)) {
              const safe = part.replace(/[).,]+$/, "");
              return (
                <a key={j} href={safe} target="_blank" rel="noopener noreferrer" className="break-all text-[#0b6bcb] underline">
                  {part}
                </a>
              );
            }
            return <Fragment key={j}>{part}</Fragment>;
          })}
        </Fragment>
      ))}
    </>
  );
}

const time = (iso: string) => new Date(iso).toLocaleTimeString("es-ES", { hour: "2-digit", minute: "2-digit" });

export function WhatsappSimulator({ initial }: { initial: SimMessage[] }) {
  const router = useRouter();
  const [messages, setMessages] = useState(initial);
  const [text, setText] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [sheet, setSheet] = useState<SimMessage | null>(null);
  const [pending, start] = useTransition();
  const scroller = useRef<HTMLDivElement>(null);

  useEffect(() => {
    scroller.current?.scrollTo({ top: scroller.current.scrollHeight, behavior: "smooth" });
  }, [messages.length, pending]);

  // Avisos de estado (p. ej. cuando el equipo confirma el pago): se recogen cada 8 s
  useEffect(() => {
    const t = setInterval(() => {
      if (document.visibilityState !== "visible") return;
      simulatorRefreshAction().then((r) => setMessages((prev) => (r.messages.length !== prev.length ? r.messages : prev))).catch(() => null);
    }, 8000);
    return () => clearInterval(t);
  }, []);

  const send = (body: string, optionId?: string) => {
    if (pending || (!body.trim() && !optionId)) return;
    setSheet(null);
    setError(null);
    // Muestra el mensaje enseguida; el servidor devuelve la conversación completa
    setMessages((m) => [...m, { id: -Date.now(), direction: "in", kind: "chat", body, options: null, createdAt: new Date().toISOString() }]);
    setText("");
    start(async () => {
      const r = await simulatorSendAction({ text: body, optionId });
      setMessages(r.messages);
      if (r.error) setError(r.error);
      router.refresh();
    });
  };

  const lastOut = [...messages].reverse().find((m) => m.direction === "out");

  return (
    <div className="lg:sticky lg:top-4" data-testid="wa-simulator">
      <div className="mx-auto w-full max-w-[400px] overflow-hidden rounded-[2rem] border-8 border-navy-950 bg-navy-950 shadow-xl">
        <div className="flex items-center gap-3 bg-navy-900 px-4 py-3 text-white">
          <div className="grid size-9 place-items-center rounded-full bg-[var(--yuyo-green)] text-sm font-bold">YU</div>
          <div className="min-w-0 flex-1">
            <p className="text-sm font-semibold leading-tight">YUYO</p>
            <p className="text-xs text-white/70">{pending ? "escribiendo…" : "Cuenta de empresa · simulador"}</p>
          </div>
          <button
            type="button"
            onClick={() => start(async () => { const r = await simulatorResetAction(); setMessages(r.messages); })}
            className="rounded-full p-2 text-white/70 hover:bg-white/10 hover:text-white"
            title="Borrar la conversación del simulador"
            aria-label="Borrar la conversación"
          >
            <RotateCcw className="size-4" />
          </button>
        </div>

        <div className="relative">
          <div ref={scroller} className="h-[520px] space-y-2 overflow-y-auto bg-[#ece5dd] px-3 py-4" data-testid="wa-chat">
            <p className="mx-auto w-fit rounded-md bg-[#fff5c4] px-3 py-1.5 text-center text-[11px] text-[#54656f]">
              Modo demostración: estos mensajes no salen a WhatsApp.
            </p>
            {messages.length === 0 && (
              <p className="mx-auto w-fit rounded-md bg-white/80 px-3 py-1.5 text-center text-xs text-[#54656f]">Escribe «Hola» para empezar.</p>
            )}
            {messages.map((m) => {
              const mine = m.direction === "in";
              const active = m === lastOut;
              return (
                <div key={m.id} className={cn("flex flex-col", mine ? "items-end" : "items-start")}>
                  <div
                    className={cn(
                      "max-w-[85%] rounded-lg px-3 py-2 text-[13.5px] leading-snug text-[#111b21] shadow-sm",
                      mine ? "rounded-tr-none bg-[#d9fdd3]" : "rounded-tl-none bg-white",
                      m.kind === "notification" && "border-l-4 border-[var(--yuyo-teal)]",
                    )}
                    data-testid={mine ? "wa-in" : "wa-out"}
                  >
                    <Rich text={m.body} />
                    <span className="float-right ml-2 mt-1 flex items-center gap-0.5 text-[10px] text-[#667781]">
                      {time(m.createdAt)}{mine && <CheckCheck className="size-3 text-[#53bdeb]" />}
                    </span>
                  </div>
                  {!mine && m.options?.buttons?.length ? (
                    <div className="mt-1 flex w-[85%] flex-col gap-1">
                      {m.options.buttons.map((b) => (
                        <button
                          key={b.id}
                          type="button"
                          disabled={!active || pending}
                          onClick={() => send(b.title, b.id)}
                          className="rounded-lg bg-white py-2 text-center text-[13px] font-medium text-[#0b6bcb] shadow-sm disabled:opacity-50"
                        >
                          {b.title}
                        </button>
                      ))}
                    </div>
                  ) : null}
                  {!mine && m.options?.list ? (
                    <button
                      type="button"
                      disabled={!active || pending}
                      onClick={() => setSheet(m)}
                      className="mt-1 flex w-[85%] items-center justify-center gap-1.5 rounded-lg bg-white py-2 text-[13px] font-medium text-[#0b6bcb] shadow-sm disabled:opacity-50"
                    >
                      <List className="size-4" />{m.options.list.button}
                    </button>
                  ) : null}
                </div>
              );
            })}
            {pending && (
              <div className="flex"><span className="rounded-lg bg-white px-3 py-2 shadow-sm"><Loader2 className="size-4 animate-spin text-[#667781]" /></span></div>
            )}
          </div>

          {sheet?.options?.list && (
            <div className="absolute inset-0 flex flex-col justify-end bg-black/30" data-testid="wa-list-sheet">
              <div className="max-h-[80%] overflow-y-auto rounded-t-2xl bg-white pb-2">
                <div className="flex items-center justify-between border-b px-4 py-3">
                  <p className="text-sm font-semibold">{sheet.options.list.button}</p>
                  <button type="button" onClick={() => setSheet(null)} aria-label="Cerrar"><X className="size-4" /></button>
                </div>
                {sheet.options.list.rows.map((r) => (
                  <button key={r.id} type="button" onClick={() => send(r.title, r.id)} className="block w-full border-b px-4 py-2.5 text-left hover:bg-navy-50">
                    <span className="block text-sm">{r.title}</span>
                    {r.description && <span className="block text-xs text-muted-foreground">{r.description}</span>}
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>

        <form
          onSubmit={(e) => { e.preventDefault(); send(text); }}
          className="flex items-center gap-2 bg-[#f0f2f5] px-3 py-2"
        >
          <input
            value={text}
            onChange={(e) => setText(e.target.value)}
            maxLength={500}
            placeholder="Escribe un mensaje"
            aria-label="Mensaje"
            className="h-10 min-w-0 flex-1 rounded-full bg-white px-4 text-sm outline-none"
            data-testid="wa-input"
          />
          <button type="submit" disabled={pending || !text.trim()} className="grid size-10 place-items-center rounded-full bg-[var(--yuyo-teal)] text-white disabled:opacity-50" aria-label="Enviar">
            <SendHorizontal className="size-4" />
          </button>
        </form>
      </div>
      {error && <p className="mt-2 text-center text-sm text-destructive">{error}</p>}
    </div>
  );
}
