#!/usr/bin/env bash
# Lance les migrations et les tests RLS sur un PostgreSQL jetable (aucun projet Supabase touché).
# Usage : supabase/tests/run-local.sh   (nécessite les binaires PostgreSQL 15+)
set -euo pipefail
cd "$(dirname "$0")/../.."
BIN=$(ls -d /usr/lib/postgresql/*/bin 2>/dev/null | sort -V | tail -1 || true)
[ -n "$BIN" ] && export PATH="$BIN:$PATH"
DIR=$(mktemp -d); PORT=${PGPORT_TEST:-54329}
trap 'pg_ctl -D "$DIR/data" -m immediate stop >/dev/null 2>&1 || true; rm -rf "$DIR"' EXIT
initdb -D "$DIR/data" -A trust -U postgres >/dev/null
pg_ctl -D "$DIR/data" -o "-p $PORT -k $DIR -c listen_addresses=''" -l "$DIR/log" -w start >/dev/null
PSQL="psql -X -q -h $DIR -p $PORT -U postgres -d postgres -v ON_ERROR_STOP=1"
$PSQL -f supabase/tests/shim.sql
for f in supabase/migrations/*.sql; do echo "-> $f"; $PSQL -f "$f"; done
$PSQL -f supabase/tests/rls.test.sql
