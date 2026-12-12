"use client";

import { Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";

/** Ingresos reconocidos (comisión + margen) por periodo, EUR y USD apilados por concepto. */
export function IncomeChart({ data, currency }: { data: Array<{ day: string; comision: number; margen: number }>; currency: "EUR" | "USD" | "CAD" }) {
  const fmt = (v: number) => v.toLocaleString("es-ES", { style: "currency", currency, maximumFractionDigits: 0 });
  return (
    <div className="h-56 w-full">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
          <CartesianGrid vertical={false} stroke="var(--border)" />
          <XAxis dataKey="day" tickLine={false} axisLine={false} fontSize={11} minTickGap={16} stroke="var(--muted-foreground)" />
          <YAxis tickLine={false} axisLine={false} fontSize={11} width={56} tickFormatter={fmt} stroke="var(--muted-foreground)" />
          <Tooltip formatter={(v) => fmt(Number(v))} cursor={{ fill: "var(--muted)" }} contentStyle={{ borderRadius: 8, border: "1px solid var(--border)", fontSize: 12 }} />
          <Legend iconType="square" wrapperStyle={{ fontSize: 12 }} />
          <Bar dataKey="comision" name="Comisión" stackId="a" fill="var(--chart-1)" maxBarSize={22} />
          <Bar dataKey="margen" name="Margen cambiario" stackId="a" fill="var(--chart-2)" radius={[4, 4, 0, 0]} maxBarSize={22} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}
