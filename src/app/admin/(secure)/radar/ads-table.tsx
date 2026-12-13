"use client";

import { useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";

export interface AdRow {
  key: string; side: "BUY" | "SELL"; advertiser: string; merchant: boolean; price: number; available: number;
  min: number; max: number; methods: string[]; orders: number | null; finish: number | null; qualified: boolean;
  reasons: string[]; best: boolean; fetchedAt: string; fiat: string;
}
type SortKey = "price" | "available" | "orders" | "finish" | "min";

const n = (v: number, d = 2) => v.toLocaleString("es-ES", { maximumFractionDigits: d });
const SIDE = { BUY: "Compra", SELL: "Venta" } as const;

export function AdsTable({ rows }: { rows: AdRow[] }) {
  const [side, setSide] = useState<"BUY" | "SELL" | "">(rows.some((r) => r.side === "BUY") ? "BUY" : "SELL");
  const [query, setQuery] = useState("");
  const [method, setMethod] = useState("");
  const [excluded, setExcluded] = useState(false);
  const [sort, setSort] = useState<{ key: SortKey; dir: 1 | -1 }>({ key: "price", dir: 1 });

  const methods = [...new Set(rows.flatMap((r) => r.methods))].sort();
  const shown = rows
    .filter((r) => (!side || r.side === side) && (excluded || r.qualified) && (!method || r.methods.includes(method))
      && r.advertiser.toLowerCase().includes(query.trim().toLowerCase()))
    .sort((a, b) => {
      // Por precio, "ascendente" significa el más competitivo primero en cada lado
      const flip = sort.key === "price" && side === "SELL" ? -1 : 1;
      return ((a[sort.key] ?? -1) - (b[sort.key] ?? -1)) * sort.dir * flip;
    });
  const head = (key: SortKey, label: string) => (
    <TableHead className="text-right" aria-sort={sort.key === key ? (sort.dir === 1 ? "ascending" : "descending") : "none"}>
      <button type="button" className="font-medium hover:underline"
        onClick={() => setSort({ key, dir: sort.key === key ? (sort.dir === 1 ? -1 : 1) : key === "price" || key === "min" ? 1 : -1 })}>
        {label}{sort.key === key ? (sort.dir === 1 ? " ↑" : " ↓") : ""}
      </button>
    </TableHead>
  );

  return (
    <div data-testid="radar-ads">
      <div className="flex flex-wrap items-center gap-3 p-4">
        <NativeSelect aria-label="Operación" value={side} onChange={(e) => setSide(e.target.value as "BUY" | "SELL" | "")}>
          <option value="BUY">Compra de USDT</option>
          <option value="SELL">Venta de USDT</option>
          <option value="">Ambas</option>
        </NativeSelect>
        <NativeSelect aria-label="Método de pago" value={method} onChange={(e) => setMethod(e.target.value)}>
          <option value="">Todos los métodos</option>
          {methods.map((m) => <option key={m}>{m}</option>)}
        </NativeSelect>
        <Input aria-label="Buscar anunciante" placeholder="Buscar anunciante" value={query} onChange={(e) => setQuery(e.target.value)} className="w-48" />
        <label className="flex items-center gap-2 text-sm">
          <Checkbox checked={excluded} onCheckedChange={(v) => setExcluded(v === true)} />Mostrar excluidos
        </label>
        <span className="text-xs text-muted-foreground">{shown.length} anuncios</span>
      </div>
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Anunciante</TableHead>
            <TableHead>Operación</TableHead>
            {head("price", "Precio por USDT")}
            {head("available", "Disponible")}
            {head("min", "Límites")}
            <TableHead>Métodos de pago</TableHead>
            {head("orders", "Órdenes 30 d")}
            {head("finish", "Finalización")}
            <TableHead>Consulta</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {shown.map((r) => (
            <TableRow key={r.key} className={r.qualified ? "" : "opacity-60"}>
              <TableCell>
                <span className="font-medium">{r.advertiser}</span>
                {r.merchant && <span className="ml-1 text-xs text-muted-foreground">comerciante</span>}
                {r.best && <Badge variant="success" className="ml-2">Más competitivo</Badge>}
                {!r.qualified && <div className="text-xs text-destructive">Excluido: {r.reasons.join(", ")}</div>}
              </TableCell>
              <TableCell>{SIDE[r.side]}</TableCell>
              <TableCell className="tabular text-right font-medium">{n(r.price, 4)} {r.fiat}</TableCell>
              <TableCell className="tabular text-right">{n(r.available)}</TableCell>
              <TableCell className="tabular text-right">{n(r.min)} – {n(r.max)}</TableCell>
              <TableCell className="max-w-56 text-xs">{r.methods.join(", ") || "—"}</TableCell>
              <TableCell className="tabular text-right">{r.orders ?? "Sin dato"}</TableCell>
              <TableCell className="tabular text-right">{r.finish === null ? "Sin dato" : `${n(r.finish * 100, 1)} %`}</TableCell>
              <TableCell className="text-xs text-muted-foreground">{r.fetchedAt}</TableCell>
            </TableRow>
          ))}
          {shown.length === 0 && (
            <TableRow><TableCell colSpan={9} className="text-center text-muted-foreground">No hay anuncios con estos filtros.</TableCell></TableRow>
          )}
        </TableBody>
      </Table>
    </div>
  );
}
