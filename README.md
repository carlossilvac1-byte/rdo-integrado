# RDO Integrado

Plataforma multiempresa de Relatório Diário de Obras para obras de transmissão de energia.
PWA em React + TypeScript, com Supabase (Postgres, Auth, Storage, Edge Functions).

> **Situação: Etapa 2 (infraestrutura) concluída.** Autenticação, isolamento multiempresa,
> papéis, convites e aprovação de acesso estão prontos e testados. Os módulos operacionais
> chegam nas próximas etapas. Não use dados reais até a hospedagem ser autorizada (ver `docs/ativar-supabase.md`).

## Como rodar localmente

```bash
npm ci
cp .env.example .env.local     # preencha URL e chave anon do projeto Supabase de desenvolvimento
npm run dev                    # http://localhost:5173
```

## Verificações (as mesmas do CI)

| Comando | O que faz |
| --- | --- |
| `npm run typecheck` | TypeScript estrito |
| `npm run lint` | ESLint, zero avisos |
| `npm test` | Testes unitários (Vitest) |
| `npm run db:reset && npm run test:db` | Aplica as migrations duas vezes num Postgres 16 local e roda os testes de RLS e isolamento |
| `npm run test:e2e` | Testes de interface (Playwright) em computador e iPhone, com Supabase simulado |
| `npm run build` | Build de produção + service worker |

Sem acesso ao download de navegadores do Playwright, use um Chrome instalado:
`PW_CHROME_PATH=/caminho/do/chrome npm run test:e2e`.

## Estrutura

```
src/            app (features/, components/, lib/, i18n/)
supabase/       migrations/, functions/, scripts/, tests/ (simulador do Supabase para o CI)
tests/          integration/ (banco) e e2e/ (Playwright)
docs/           arquitetura, ADRs, ativação do Supabase, permissões
.github/        CI, publicação, banco e backup
```

## Regras do repositório

- Nunca versionar `.env`, senhas, tokens ou a service role. A service role existe só nas Edge Functions.
- Migration aplicada não é editada: toda mudança é uma migration nova.
- Toda funcionalidade entra com teste. O CI bloqueia a publicação se algo falhar.
- Exclusão é lógica (`excluido_em`); o histórico fica na tabela `auditoria`.
