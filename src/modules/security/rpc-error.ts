/**
 * Convierte un error de RPC de Postgres en un mensaje apto para el usuario.
 * Las funciones SQL lanzan mensajes en español pensados para mostrarse; se eliminan
 * los prefijos técnicos (p. ej. "OUT_OF_RANGE: ") y se ocultan errores internos.
 */
export function rpcErrorMessage(error: { message?: string; code?: string } | null | undefined): string {
  if (!error?.message) return "No se pudo completar la operación.";
  const { code } = error;
  const userFacing = code === "P0001" || code === "22023" || code === "42501";
  if (!userFacing) return "No se pudo completar la operación. Inténtalo de nuevo.";
  return error.message.replace(/^[A-Z_]+:\s*/, "");
}

export function rpcErrorCode(error: { message?: string } | null | undefined): string | null {
  const m = error?.message?.match(/^([A-Z_]+):/);
  return m ? m[1] : null;
}
