# Histórico de versões

## 0.2.0 — Etapa 2: infraestrutura (21/12/2026)
- Migrations 0100–0500: estrutura multiempresa, identidade e papéis, funções de acesso, RLS, auditoria e Storage.
- RPCs de acesso: solicitar, decidir, convidar, aceitar convite, bloquear/reativar, contexto do usuário.
- Edge Function `convidar-usuario`.
- App: entrar, criar conta, recuperar e definir senha, solicitar acesso, início, configurações, solicitações e convites.
- i18n pt-BR, es, en; PWA instalável; indicador ONLINE/OFFLINE.
- CI: typecheck, lint, unitários, migrations 2x + testes de RLS, Playwright, build; publicação após CI verde.
