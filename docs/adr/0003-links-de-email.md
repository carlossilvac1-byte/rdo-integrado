# ADR 0003 — Links de e-mail com token_hash

**Situação:** aceita (21/12/2026)

**Decisão:** os modelos de e-mail do Supabase apontam para `{{ .SiteURL }}?token_hash={{ .TokenHash }}&type=<tipo>`.
O app troca o token com `verifyOtp` ao abrir e limpa a URL.

**Motivo:** o app usa HashRouter (necessário no GitHub Pages) e o fluxo PKCE. Os links padrão colocam tokens no
fragmento `#`, que conflitaria com as rotas. O formato com `token_hash` também funciona quando o link é aberto em
outro aparelho ou navegador.
