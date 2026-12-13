"use client";

import { CartesianGrid, Legend, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";

export type Series = { key: string; name: string; color: string };

export function RadarChart({ data, series, unit = "", testId }: {
  data: Array<Record<string, string | number | null>>; series: Series[]; unit?: string; testId: string;
}) {
  const fmt = (v: number) => `${v.toLocaleString("es-ES", { maximumFractionDigits: 4 })}${unit}`;
  return (
    <div className="h-64 w-full" data-testid={testId}>
      <ResponsiveContainer width="100%" height="100%">
        <LineChart data={data} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
          <CartesianGrid vertical={false} stroke="var(--border)" />
          <XAxis dataKey="t" tickLine={false} axisLine={false} fontSize={11} minTickGap={32} stroke="var(--muted-foreground)" />
          <YAxis tickLine={false} axisLine={false} fontSize={11} width={72} domain={["auto", "auto"]} tickFormatter={fmt} stroke="var(--muted-foreground)" />
          <Tooltip formatter={(v, name) => [fmt(Number(v)), name]} contentStyle={{ borderRadius: 8, border: "1px solid var(--border)", fontSize: 12 }} />
          <Legend wrapperStyle={{ fontSize: 12 }} />
          {series.map((s) => (
            <Line key={s.key} dataKey={s.key} name={s.name} stroke={s.color} strokeWidth={2} dot={data.length < 20} connectNulls={false} />
          ))}
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
}
