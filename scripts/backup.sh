#!/usr/bin/env bash
# =============================================================================
# APRADA REMIT · Copia de seguridad externa cifrada (complementa la de Supabase)
#
# Qué guarda:
#   1. Volcado lógico completo de la base de datos (pg_dump, formato custom).
#   2. Los ficheros privados de Storage (KYC, comprobantes, justificantes, informes),
#      que las copias de Supabase NO incluyen.
#   3. Un manifiesto con recuentos y sumas SHA-256 para verificar la restauración.
# Todo se empaqueta y se cifra con age (clave pública): el servidor que hace la copia
# no puede descifrarla. La clave privada se guarda fuera de línea (ver docs/12).
#
# Variables (nunca en el repositorio):
#   BACKUP_DATABASE_URL   conexión directa a Postgres (usuario con lectura total)
#   SUPABASE_URL          https://<ref>.supabase.co
#   SUPABASE_SECRET_KEY   clave secreta (solo para descargar ficheros de Storage)
#   BACKUP_AGE_RECIPIENT  clave pública age (age1...)
#   BACKUP_OUT_DIR        carpeta de salida (por defecto ./backups)
#   PG_DUMP / PSQL        binarios (la versión de pg_dump debe ser >= la del servidor)
# =============================================================================
set -euo pipefail

: "${BACKUP_DATABASE_URL:?Falta BACKUP_DATABASE_URL}"
: "${SUPABASE_URL:?Falta SUPABASE_URL}"
: "${SUPABASE_SECRET_KEY:?Falta SUPABASE_SECRET_KEY}"
: "${BACKUP_AGE_RECIPIENT:?Falta BACKUP_AGE_RECIPIENT (clave pública age)}"
PG_DUMP="${PG_DUMP:-pg_dump}"
PSQL="${PSQL:-psql}"
OUT_DIR="${BACKUP_OUT_DIR:-./backups}"
STAMP="$(date -u +%Y%m%dT%H%M%SZ)"
WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT
umask 077
mkdir -p "$OUT_DIR" "$WORK/storage"

echo "→ Volcando base de datos…"
$PG_DUMP --format=custom --no-owner --no-privileges "$BACKUP_DATABASE_URL" > "$WORK/database.dump"

echo "→ Descargando ficheros de Storage…"
$PSQL "$BACKUP_DATABASE_URL" -At -F $'\t' -c \
  "select bucket_id, name from storage.objects where name not like '%/.emptyFolderPlaceholder' order by bucket_id, name" \
  > "$WORK/objects.tsv"
count=0
while IFS=$'\t' read -r bucket name; do
  [ -z "$bucket" ] && continue
  dest="$WORK/storage/$bucket/$name"
  mkdir -p "$(dirname "$dest")"
  curl -fsS -o "$dest" -H "apikey: $SUPABASE_SECRET_KEY" -H "Authorization: Bearer $SUPABASE_SECRET_KEY" \
    "$SUPABASE_URL/storage/v1/object/$bucket/$name"
  count=$((count + 1))
done < "$WORK/objects.tsv"

echo "→ Generando manifiesto…"
{
  echo "created_at_utc=$STAMP"
  echo "storage_objects=$count"
  $PSQL "$BACKUP_DATABASE_URL" -At -c "
    select 'rows.' || t || '=' || n from (
      select 'users' t, count(*) n from public.users union all
      select 'remittance_orders', count(*) from public.remittance_orders union all
      select 'ledger_entries', count(*) from public.ledger_entries union all
      select 'audit_logs', count(*) from public.audit_logs union all
      select 'risk_alerts', count(*) from public.risk_alerts
    ) x order by t"
  $PSQL "$BACKUP_DATABASE_URL" -At -c "
    select 'ledger_balance.' || currency || '=' || sum(case when side = 'debit' then amount else -amount end)
    from public.ledger_entries group by currency order by currency"
  echo "sha256.database=$(sha256sum "$WORK/database.dump" | cut -d' ' -f1)"
} > "$WORK/MANIFEST.txt"
(cd "$WORK" && find storage -type f -print0 | sort -z | xargs -0 -r sha256sum > storage.sha256)

ARCHIVE="$OUT_DIR/aprada-remit-$STAMP.tar.age"
tar -C "$WORK" -cf - database.dump objects.tsv storage storage.sha256 MANIFEST.txt | age -r "$BACKUP_AGE_RECIPIENT" -o "$ARCHIVE"
echo "✔ Copia cifrada: $ARCHIVE ($(du -h "$ARCHIVE" | cut -f1)), $count ficheros"
cat "$WORK/MANIFEST.txt"
