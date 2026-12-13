/**
 * Fondo animado de la portada: trayectorias que entran por los dos lados y confluyen,
 * el mismo gesto del logo. Solo SVG y CSS (sin JavaScript, vídeo ni degradados).
 * Las duraciones dividen 12 s para que el movimiento se repita sin saltos.
 */
const LINES = [
  { y: 30, bend: 330, tone: "teal", dur: 6, delay: 0 },
  { y: 130, bend: 400, tone: "green", dur: 4, delay: 1.6 },
  { y: 235, bend: 360, tone: "teal", dur: 6, delay: 3.4 },
  { y: 345, bend: 300, tone: "green", dur: 4, delay: 2.8 },
] as const;

export function FlowBackground() {
  return (
    <svg
      aria-hidden
      focusable="false"
      className="flow-bg absolute inset-0 size-full"
      viewBox="0 0 1440 528"
      preserveAspectRatio="none"
    >
      {LINES.flatMap((line, i) =>
        (["left", "right"] as const).map((side) => {
          const d = `M -40 ${line.y} C ${line.bend} ${line.y}, 470 455, 720 560`;
          // El lado derecho es el espejo del izquierdo, con el color alterno y desfasado.
          const tone = side === "left" ? line.tone : line.tone === "teal" ? "green" : "teal";
          const delay = side === "left" ? line.delay : line.delay + line.dur / 2;
          return (
            <g key={`${side}-${i}`} className={`flow-${tone}`} transform={side === "right" ? "matrix(-1 0 0 1 1440 0)" : undefined}>
              <path d={d} className="flow-track" />
              <path d={d} pathLength={100} className="flow-pulse" style={{ animationDuration: `${line.dur}s`, animationDelay: `-${delay}s` }} />
              <path d={d} pathLength={100} className="flow-head" style={{ animationDuration: `${line.dur}s`, animationDelay: `-${delay}s` }} />
            </g>
          );
        }),
      )}
    </svg>
  );
}
