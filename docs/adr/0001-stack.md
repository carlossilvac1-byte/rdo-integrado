# ADR 0001 — Stack do RDO Integrado

**Situação:** aceita (21/12/2026)

**Decisão:** React 18 + TypeScript + Vite + Tailwind; Supabase; vite-plugin-pwa; Dexie (IndexedDB) a partir da Etapa 4;
jsPDF em Web Worker na Etapa 6; i18next; Vitest, Playwright e testes de RLS em Postgres real.

**Motivo:** exigido pela especificação; o construtor de formulários dinâmicos, o versionamento de esquemas e a
internacionalização se beneficiam de tipagem e componentes. Dos apps anteriores (JavaScript puro) foram mantidos:
fotos gravadas como bytes, funções `security definer`, recebimento por cursor `recebido_em`, exclusão lógica,
ids como texto no Storage e modal próprio no lugar de `confirm()`.

**Consequência:** há etapa de build; a publicação é feita pelo GitHub Actions, não por upload manual de arquivos.
