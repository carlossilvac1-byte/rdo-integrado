# Histórico de versões

## 1.1.0 — Importação da Lista de Construção (24/12/2026)
- Torres: importar a planilha .xlsx da Lista de Construção. O app acha a aba e o cabeçalho (mesmo em várias linhas
  mescladas), reconhece as colunas pelo nome (número, operação, progressiva, UTM X/Y, cota, deflexão, vão a vante,
  tipo, alturas útil e total, extensão, pé de referência), ignora os "pontos críticos", converte UTM em latitude e
  longitude pelo fuso escolhido (SIRGAS 2000) e guarda as demais colunas (pernas, fundações, delta H…) com o nome
  da planilha. Prévia com novas e atualizadas e avisos; colunas ajustáveis quando o layout muda.
- Reimportar atualiza pelo número da torre, sem duplicar; torres fora da planilha ficam como estão.
- Exportar as torres da obra para Excel, com todas as colunas importadas.
- Banco: migration 1500 (dados técnicos das estruturas e RPC `importar_estruturas`); script `atualizar-v1.1.sql`.
- Leitor de .xlsx próprio (fflate + XML do navegador), sem bibliotecas de planilha com falhas conhecidas.

## 1.0.0 — Versão final do escopo planejado (24/12/2026)
- **Fluxos de aprovação configuráveis** (migration 1100): por área, com exceção por obra — aprovação automática,
  simples ou revisão + aprovação (quem revisou não aprova); horário limite de envio com alerta; observação
  obrigatória ao declarar "sem ocorrência". Novo status de área "Revisada".
- **Produção diária** (migration 1200): catálogo de atividades por área (unidade; "por torre" ou quantidade),
  metas por obra com período, lançamentos dentro da área do RDO (offline, idempotentes), uma vez por torre,
  e indicadores previsto x previsto até hoje x realizado x aprovado, com ritmo, gráfico diário e Excel.
  Catálogo inicial de 8 atividades de LT criado para cada organização (editável).
- **Ocorrências e Pendências** (migration 1300): registro pela área ou pelo módulo, categoria, gravidade, torre,
  responsável (interno ou externo), prazo, tratativa, conclusão com retorno + data real + foto obrigatória,
  cancelamento por aprovador, reabertura por coordenador, comentários e histórico imutável. Funciona sem internet:
  fotos e alterações sobem juntas, só os campos alterados, com conferência de revisão. Indicadores em pares,
  filtros com contagem, ordem por urgência, contador na aba e exportação para Excel.
- **Modelos de relatório** (migration 1400): padrão da organização ou da obra; título, subtítulo, rodapé, áreas,
  seções, fotos por linha e campos de assinatura. PDF e WhatsApp passam a incluir produção e ocorrências do dia;
  a versão consolidada do RDO também guarda produção e ocorrências.
- Administração: Fluxos de aprovação, Atividades e metas, Modelos de relatório.
- Início com ocorrências em aberto e vencidas; menu com Ocorrências e Produção.
- Login aceita os links dos modelos de e-mail padrão do Supabase (convite e recuperação de senha).
- Scripts `supabase/scripts/instalar-banco-completo.sql` (projeto novo) e `atualizar-v1.0.sql` (banco v0.3).
- Testes: 75 de banco, 70 unitários, 38 de interface (computador e iPhone).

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
