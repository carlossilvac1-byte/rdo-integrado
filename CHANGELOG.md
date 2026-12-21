# Histórico de versões

## 0.3.0 — Primeira versão utilizável (Etapas 3 a 7, escopo v1) (21/12/2026)
- Banco 0600–1000: formulários versionados com validação no servidor, seis formulários padrão (pt/es/en),
  RDO diário, áreas, registros, anexos, transições, versões imutáveis, Central de Usuários, participantes.
- Campo: RDO do dia por obra, registro por área com formulário dinâmico, fotos comprimidas, GPS, torres.
- Offline: cadastros no aparelho, rascunhos e fotos (em bytes) em IndexedDB, fila idempotente,
  conflito de revisão com escolha do usuário, tela de pendências, indicador com 5 estados.
- Fluxo: enviar para validação, declarar sem ocorrência, aprovar, devolver com motivo,
  consolidar (parcial com justificativa), fechar, reabrir com motivo e nova versão.
- Relatórios: PDF A4 com fotos, aprovações e histórico; resumo para WhatsApp pelo compartilhamento nativo.
- Administração: projetos, obras, torres (colar da planilha), áreas, Central de Usuários, construtor de formulários.
- Dashboard com indicadores do dia.

## 0.2.0 — Etapa 2: infraestrutura (21/12/2026)
- Migrations 0100–0500: estrutura multiempresa, identidade e papéis, funções de acesso, RLS, auditoria e Storage.
- RPCs de acesso: solicitar, decidir, convidar, aceitar convite, bloquear/reativar, contexto do usuário.
- Edge Function `convidar-usuario`.
- App: entrar, criar conta, recuperar e definir senha, solicitar acesso, início, configurações, solicitações e convites.
- i18n pt-BR, es, en; PWA instalável; indicador ONLINE/OFFLINE.
- CI: typecheck, lint, unitários, migrations 2x + testes de RLS, Playwright, build; publicação após CI verde.
