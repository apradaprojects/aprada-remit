"use client";

import { Area, CartesianGrid, ComposedChart, Line, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";

/** Cierre diario y rango mín.–máx. de una fuente (fecha local de Madrid). */
export function FxHistoryChart({ data }: { data: Array<{ day: string; close: number; range: [number, number] }> }) {
  const fmt = (v: number) => v.toLocaleString("es-ES", { maximumFractionDigits: 4 });
  return (
    <div className="h-64 w-full" data-testid="fx-history-chart">
      <ResponsiveContainer width="100%" height="100%">
        <ComposedChart data={data} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
          <CartesianGrid vertical={false} stroke="var(--border)" />
          <XAxis dataKey="day" tickLine={false} axisLine={false} fontSize={11} minTickGap={16} stroke="var(--muted-foreground)" />
          <YAxis tickLine={false} axisLine={false} fontSize={11} width={64} domain={["auto", "auto"]} tickFormatter={fmt} stroke="var(--muted-foreground)" />
          <Tooltip
            formatter={(v, name) => (Array.isArray(v) ? [`${fmt(Number(v[0]))} – ${fmt(Number(v[1]))}`, "Rango"] : [fmt(Number(v)), name])}
            contentStyle={{ borderRadius: 8, border: "1px solid var(--border)", fontSize: 12 }}
          />
          <Area dataKey="range" name="Rango" stroke="none" fill="var(--chart-2)" fillOpacity={0.2} />
          <Line dataKey="close" name="Cierre" stroke="var(--chart-1)" strokeWidth={2} dot={data.length < 20} />
        </ComposedChart>
      </ResponsiveContainer>
    </div>
  );
}
