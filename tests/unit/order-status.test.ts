import { describe, expect, it } from "vitest";
import { canTransition, HAPPY_PATH, nextStatuses, ORDER_STATUS_LABELS, ORDER_STATUSES } from "@/modules/orders/status";

describe("máquina de estados de órdenes", () => {
  it("el camino feliz es una secuencia de transiciones válidas", () => {
    for (let i = 0; i < HAPPY_PATH.length - 1; i++) {
      expect(canTransition(HAPPY_PATH[i], HAPPY_PATH[i + 1])).toBe(true);
    }
  });

  it("no se puede completar sin pasar por pago al beneficiario", () => {
    expect(canTransition("funds_confirmed", "completed")).toBe(false);
    expect(canTransition("pending_payment", "funds_confirmed")).toBe(false);
    expect(canTransition("proof_uploaded", "funds_confirmed")).toBe(false); // el comprobante NO confirma fondos
  });

  it("los estados finales no tienen salida", () => {
    expect(nextStatuses("completed")).toEqual([]);
    expect(nextStatuses("refunded")).toEqual([]);
    expect(nextStatuses("cancelled")).toEqual([]);
  });

  it("todos los estados tienen etiqueta en ES y EN", () => {
    for (const s of ORDER_STATUSES) {
      expect(ORDER_STATUS_LABELS[s].es).toBeTruthy();
      expect(ORDER_STATUS_LABELS[s].en).toBeTruthy();
    }
  });
});
