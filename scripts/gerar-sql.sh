#!/usr/bin/env bash
# Gera os scripts para colar no SQL Editor do Supabase a partir das migrations:
#  - instalar-banco-completo.sql : projeto novo (todas as migrations)
#  - atualizar-v1.0.sql          : banco já instalado com a v0.3 (só as da v1.0)
set -euo pipefail
cd "$(dirname "$0")/.."
cabecalho() {
  cat <<TXT
-- =====================================================================
-- RDO INTEGRADO — $1
-- Colar no SQL Editor do Supabase e executar. $2
-- Gerado a partir de supabase/migrations/ (não editar à mão).
-- =====================================================================
TXT
}
{
  cabecalho "instalação completa do banco" "Para projeto novo (pode ser reexecutado)."
  for f in supabase/migrations/*.sql; do printf '\n-- >>> %s\n' "$(basename "$f")"; cat "$f"; done
} > supabase/scripts/instalar-banco-completo.sql
{
  cabecalho "atualização para a v1.0" "Para banco já instalado com a v0.3 (pode ser reexecutado)."
  for f in supabase/migrations/202612240*.sql; do printf '\n-- >>> %s\n' "$(basename "$f")"; cat "$f"; done
} > supabase/scripts/atualizar-v1.0.sql
wc -c supabase/scripts/instalar-banco-completo.sql supabase/scripts/atualizar-v1.0.sql
