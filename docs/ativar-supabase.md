# Ativação: GitHub e Supabase

Siga na ordem. Nenhuma senha ou chave deve ser enviada por conversa ou e-mail.

## 0. Antes de tudo
Confirmar com TI / Segurança da Informação em quais contas o sistema pode ficar (pessoais ou corporativas).
Até lá, usar apenas dados de teste.

## 1. GitHub
1. Criar o repositório privado `rdo-integrado` e enviar o conteúdo desta pasta.
2. Settings → Pages → Source: **GitHub Actions**.
3. Settings → Environments: criar `desenvolvimento`, `producao` e `github-pages`. Em `producao`, marcar
   **Required reviewers** (você), para nada ir ao banco de produção sem aprovação.
4. Settings → Branches: proteger `main` exigindo os checks do workflow **CI**.

## 2. Supabase (dois projetos: `rdo-integrado-dev` e `rdo-integrado-prod`, região São Paulo)
1. **Authentication → URL Configuration**
   - Site URL: `https://<usuario>.github.io/rdo-integrado/`
   - Redirect URLs: a mesma URL e `http://localhost:5173/`
2. **Authentication → Providers → Email**: confirmação de e-mail **ligada**.
3. **Authentication → Emails → SMTP**: configurar um SMTP próprio (o envio padrão tem limite baixo por hora).
4. **Authentication → Email Templates** — trocar o link de cada modelo:
   - Confirm signup: `<a href="{{ .SiteURL }}?token_hash={{ .TokenHash }}&type=email">Confirmar e-mail</a>`
   - Invite user: `<a href="{{ .SiteURL }}?token_hash={{ .TokenHash }}&type=invite">Aceitar convite</a>`
   - Reset password: `<a href="{{ .SiteURL }}?token_hash={{ .TokenHash }}&type=recovery">Definir nova senha</a>`
5. **Edge Functions → Secrets**: `APP_URL` = a Site URL; `ALLOWED_ORIGINS` = `https://<usuario>.github.io`.

## 3. Segredos no GitHub (Settings → Secrets and variables → Actions, por ambiente)
| Segredo | Onde encontrar |
| --- | --- |
| `VITE_SUPABASE_URL` | Supabase → Project Settings → API → Project URL |
| `VITE_SUPABASE_ANON_KEY` | mesma tela → anon / publishable key |
| `SUPABASE_PROJECT_REF` | parte da URL: `https://<ref>.supabase.co` |
| `SUPABASE_ACCESS_TOKEN` | supabase.com → Account → Access Tokens |
| `SUPABASE_DB_PASSWORD` | senha definida ao criar o projeto |
| `SUPABASE_DB_URL` | Project Settings → Database → Connection string (só para o backup) |

A **service role** não vai para o GitHub: as Edge Functions já a recebem do Supabase.

## 4. Primeira publicação
1. Actions → **Banco e Edge Functions (Supabase)** → Run workflow → `desenvolvimento`.
2. Fazer um commit na `main` (ou Actions → **Publicar app** → Run workflow).
3. Abrir o app, **Criar conta** com seu e-mail e confirmar pelo link.
4. No SQL Editor do Supabase, abrir `supabase/scripts/primeiro-acesso.sql`, preencher os três valores e executar.
5. Entrar no app: o menu **Acessos** deve aparecer. Teste convidando um segundo e-mail.

## 5. Conferência
- [ ] Cadastro novo sem aprovação vê apenas a tela "Acesso à organização".
- [ ] Convite chega por e-mail e leva à tela "Definir senha".
- [ ] Bloquear um usuário tira o acesso dele na próxima ação.
- [ ] Workflow **CI** verde no último commit.


## Atualizar um banco já instalado (v0.3 → v1.0)

1. SQL Editor → New query → cole `supabase/scripts/atualizar-v1.0.sql` → Run.
2. O aviso de "destructive operations" aparece por causa dos `drop ... if exists`; o script não apaga dados.
3. Conferência: `select count(*) from atividades;` deve mostrar 8 por organização.
