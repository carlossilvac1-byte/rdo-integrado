# ADR 0002 — Aprovação, bloqueio e convites decididos no banco

**Situação:** aceita (21/12/2026)

**Decisão:** aprovar/rejeitar solicitações, bloquear/reativar membros e aceitar convites são funções SQL
`security definer` que conferem `admin.usuarios` antes de agir. Só o envio de e-mail de convite usa uma Edge Function,
porque exige a service role.

**Mudança em relação ao planejamento:** o documento da Etapa 1 previa a Edge Function `aprovar-acesso`. Ela não foi
necessária: a função no banco é mais simples, transacional e testável, e não expõe privilégio extra.

**Consequência:** o bloqueio também apaga as sessões do usuário em `auth.sessions` quando ele não tem outra organização
ativa, encerrando o acesso em todos os aparelhos. O token já emitido continua válido até 1 hora, mas a RLS nega tudo
desde a primeira requisição após o bloqueio.
