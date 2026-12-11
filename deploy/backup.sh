#!/usr/bin/env bash
# Encrypted PostgreSQL backup with retention. UNTESTED on a production host (the development drill is
# scripts/backup-restore-drill.ps1); run a restore drill on staging before relying on this.
#
# Required env: PGHOST PGPORT PGUSER PGPASSWORD PGDATABASE  BACKUP_DIR  AGE_RECIPIENT (age public key)
# Optional env: BACKUP_RETENTION_DAYS (default 30)   BACKUP_UPLOAD_CMD (e.g. 'aws s3 cp - s3://bucket/$name')
#
# The dump is custom-format, encrypted with `age` (https://age-encryption.org) so a stolen backup is unreadable.
# Monitoring: a successful run touches $BACKUP_DIR/LAST_SUCCESS; alert if it is older than 26 hours.
set -euo pipefail

: "${BACKUP_DIR:?}" "${AGE_RECIPIENT:?}" "${PGDATABASE:?}"
RETENTION="${BACKUP_RETENTION_DAYS:-30}"
mkdir -p "$BACKUP_DIR"
stamp="$(date -u +%Y%m%dT%H%M%SZ)"
name="${PGDATABASE}_${stamp}.dump.age"
tmp="$BACKUP_DIR/.$name.partial"

pg_dump --format=custom --no-owner=false "$PGDATABASE" | age -r "$AGE_RECIPIENT" -o "$tmp"
sha256sum "$tmp" | awk '{print $1}' > "$tmp.sha256"
mv "$tmp" "$BACKUP_DIR/$name"; mv "$tmp.sha256" "$BACKUP_DIR/$name.sha256"

if [[ -n "${BACKUP_UPLOAD_CMD:-}" ]]; then
  # shellcheck disable=SC2086
  eval "cat \"$BACKUP_DIR/$name\" | ${BACKUP_UPLOAD_CMD//\$name/$name}"
fi

find "$BACKUP_DIR" -name "${PGDATABASE}_*.dump.age*" -mtime +"$RETENTION" -delete
touch "$BACKUP_DIR/LAST_SUCCESS"
echo "backup ok: $BACKUP_DIR/$name"

# RESTORE (do this monthly on a scratch database - see docs/DEPLOYMENT.md section 5):
#   age -d -i key.txt "$BACKUP_DIR/$name" | pg_restore --dbname=scratch_db --exit-on-error
#   python -m app.cli verify-audit      # with DATABASE_URL pointing at scratch_db
