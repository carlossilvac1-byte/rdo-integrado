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
  for f in supabase/migrations/2026122400010*.sql supabase/migrations/2026122400020*.sql supabase/migrations/2026122400030*.sql supabase/migrations/2026122400040*.sql; do printf '\n-- >>> %s\n' "$(basename "$f")"; cat "$f"; done
} > supabase/scripts/atualizar-v1.0.sql
{
  cabecalho "atualização para a v1.1 (Lista de Construção)" "Para banco já na v1.0 (pode ser reexecutado)."
  for f in supabase/migrations/2026122400050*.sql; do printf '\n-- >>> %s\n' "$(basename "$f")"; cat "$f"; done
} > supabase/scripts/atualizar-v1.1.sql
{
  cabecalho "atualização para a v1.2 (relatório individual do fiscal)" "Para banco já na v1.1 (pode ser reexecutado)."
  for f in supabase/migrations/2026122400060*.sql; do printf '\n-- >>> %s\n' "$(basename "$f")"; cat "$f"; done
} > supabase/scripts/atualizar-v1.2.sql
{
  cabecalho "atualização para a v1.3 (informativos de campo)" "Para banco já na v1.2 (pode ser reexecutado)."
  for f in supabase/migrations/2026122400070*.sql; do printf '\n-- >>> %s\n' "$(basename "$f")"; cat "$f"; done
} > supabase/scripts/atualizar-v1.3.sql
{
  cabecalho "atualização para a v1.4 (RDO no layout da construtora)" "Para banco já na v1.3 (pode ser reexecutado)."
  for f in supabase/migrations/2026122400080*.sql; do printf '\n-- >>> %s\n' "$(basename "$f")"; cat "$f"; done
} > supabase/scripts/atualizar-v1.4.sql
{
  cabecalho "atualização para a v1.5 (dia sempre aberto)" "Para banco já na v1.4 (pode ser reexecutado)."
  for f in supabase/migrations/2026122400090*.sql; do printf '\n-- >>> %s\n' "$(basename "$f")"; cat "$f"; done
} > supabase/scripts/atualizar-v1.5.sql
{
  cabecalho "atualização para a v2.0 (tela única do RDO)" "Para banco já na v1.5 (pode ser reexecutado)."
  for f in supabase/migrations/2026122500010*.sql; do printf '\n-- >>> %s\n' "$(basename "$f")"; cat "$f"; done
} > supabase/scripts/atualizar-v2.0.sql
wc -c supabase/scripts/*.sql
