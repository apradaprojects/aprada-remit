#!/usr/bin/env bash
# =============================================================================
# APRADA REMIT · Simulacro de restauración (hacer al menos una vez al mes)
#
# Descifra una copia de scripts/backup.sh, restaura la BD en una base de datos
# NUEVA y vacía (nunca la de producción), y comprueba contra el manifiesto:
# recuentos, libro mayor cuadrado por divisa y sumas SHA-256 de los ficheros.
#
#   AGE_IDENTITY=~/claves/aprada-backup.key \
#   RESTORE_DATABASE_URL=postgresql://…/restore_drill \
#   scripts/restore-drill.sh backups/aprada-remit-<fecha>.tar.age
# =============================================================================
set -euo pipefail
ARCHIVE="${1:?Uso: restore-drill.sh <copia.tar.age>}"
: "${AGE_IDENTITY:?Falta AGE_IDENTITY (fichero de clave privada age)}"
: "${RESTORE_DATABASE_URL:?Falta RESTORE_DATABASE_URL (BD vacía de pruebas)}"
PG_RESTORE="${PG_RESTORE:-pg_restore}"
PSQL="${PSQL:-psql}"
WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT

case "$RESTORE_DATABASE_URL" in
  *prod*|*production*) echo "✘ Negado: la URL parece de producción." >&2; exit 2 ;;
esac

age -d -i "$AGE_IDENTITY" "$ARCHIVE" | tar -C "$WORK" -xf -
echo "→ Ficheros: verificando SHA-256…"
(cd "$WORK" && sha256sum --quiet -c storage.sha256) && echo "  ✔ ficheros íntegros"
grep -q "sha256.database=$(sha256sum "$WORK/database.dump" | cut -d' ' -f1)" "$WORK/MANIFEST.txt" && echo "  ✔ volcado íntegro"

echo "→ Restaurando en la BD de simulacro…"
$PG_RESTORE --no-owner --no-privileges --dbname="$RESTORE_DATABASE_URL" < "$WORK/database.dump" 2> "$WORK/restore.log" || true
grep -c "error:" "$WORK/restore.log" | xargs -I{} echo "  (avisos de pg_restore: {}; ver detalle si alguna tabla falta)"

fail=0
while IFS='=' read -r key expected; do
  case "$key" in
    rows.*)
      t="${key#rows.}"
      got=$($PSQL "$RESTORE_DATABASE_URL" -At -c "select count(*) from public.$t")
      ;;
    ledger_balance.*)
      c="${key#ledger_balance.}"
      got=$($PSQL "$RESTORE_DATABASE_URL" -At -c "select sum(case when side = 'debit' then amount else -amount end) from public.ledger_entries where currency = '$c'")
      ;;
    *) continue ;;
  esac
  if [ "$got" = "$expected" ]; then echo "  ✔ $key = $got"; else echo "  ✘ $key: esperado $expected, restaurado $got"; fail=1; fi
done < "$WORK/MANIFEST.txt"

[ "$fail" = 0 ] && echo "✔ Simulacro correcto" || { echo "✘ Simulacro con diferencias"; exit 1; }
