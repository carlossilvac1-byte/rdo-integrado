# Arquitetura

O planejamento completo (Etapa 1) está no documento "RDO Integrado — Planejamento técnico (Etapa 1)".
Resumo do que está implementado:

- **App (navegador):** React + TypeScript + Tailwind, PWA (vite-plugin-pwa), HashRouter (compatível com GitHub Pages).
  Usa somente a chave anon. Menus e botões seguem as permissões de `meu_contexto()`, mas isso não é segurança.
- **Banco:** Postgres do Supabase com RLS em todas as tabelas. Funções `privado.*` decidem acesso:
  `membro_ativo(org)`, `pode_org(acao, org)`, `pode(acao, obra, area)`, `ver_obra(obra, org)`.
- **Operações de acesso:** RPCs `security definer` que conferem a permissão antes de agir:
  `solicitar_acesso`, `decidir_solicitacao`, `registrar_convite`, `aceitar_convites`, `definir_status_membro`, `meu_contexto`.
- **Edge Function `convidar-usuario`:** registra o convite com o token do administrador (permissão checada no banco)
  e só então usa a service role para enviar o e-mail.
- **Storage:** bucket privado `evidencias`, caminho `org/<org>/obra/<obra>/...`, políticas comparando ids como texto.
- **Auditoria:** gatilho genérico grava antes/depois/campos alterados/autor em `auditoria`.

Decisões registradas em `docs/adr/`.

## v0.3 (operação)
- Escrita operacional só por RPC (`salvar_registro`, `registrar_anexo`, `enviar_area`, `aprovar_area`, `devolver_area`,
  `declarar_sem_ocorrencia`, `consolidar_rdo`, `fechar_rdo`, `reabrir_rdo`, `publicar_formulario`, `salvar_vinculos`).
- `privado.validar_dados` confere cada registro contra a versão do formulário no envio; o app repete a mesma regra
  (`src/lib/esquema.ts`) apenas para avisar antes.
- Fila offline: `src/offline/` (ADR 0004). Relatórios: `src/features/relatorios/`.
