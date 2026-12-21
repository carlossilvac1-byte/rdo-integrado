#!/usr/bin/env bash
# Recria o banco de TESTE local e aplica o simulador do Supabase + migrations (duas vezes,
# para provar que podem ser reaplicadas). Uso: npm run db:reset
set -euo pipefail
URL="${TEST_DATABASE_URL:-postgres://postgres:postgres@localhost:5432/rdo_test}"
ADMIN_URL="${URL%/*}/postgres"
DB="${URL##*/}"
psql "$ADMIN_URL" -qc "drop database if exists $DB" -qc "create database $DB"
psql "$URL" -q -v ON_ERROR_STOP=1 -f supabase/tests/00_shim_supabase.sql >/dev/null
for rodada in 1 2; do
  for f in supabase/migrations/*.sql; do
    psql "$URL" -q -v ON_ERROR_STOP=1 -f "$f" >/dev/null 2>&1 || { echo "Falhou: $f (rodada $rodada)"; psql "$URL" -v ON_ERROR_STOP=1 -f "$f"; exit 1; }
  done
done
echo "Banco de teste pronto: migrations aplicadas 2 vezes sem erro."
