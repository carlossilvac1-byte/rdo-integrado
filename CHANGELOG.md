# Histórico de versões

## 2.0.0 — Tela única do RDO, documentos por área e logomarcas (25/12/2026)
- **Tela única** por obra e data, em seis blocos que abrem e fecham: condições do dia; efetivo e equipamentos;
  atividades executadas; impedimentos e ocorrências; comentários; salvar e finalizar. Tudo é salvo sozinho no
  aparelho e enviado em seguida; a barra no topo mostra se está salvo, enviando ou sem internet.
- **Atividades** ilimitadas no dia: área, bloco, atividade (busca), torre (busca), situação, quantidade, descrição,
  fotos (câmera ou várias da galeria), documentos e detalhes opcionais. "Concluir e adicionar outra" e "Repetir em
  outra torre". A atividade por torre conta uma vez, quando concluída.
- **Efetivo único por RDO** e **condições únicas por RDO**, com aviso quando outra pessoa mudou os mesmos dados.
- **Ocorrências**: tipo Impedimento (motivo e quantidade de torres), registro dentro do RDO e declaração explícita
  "Não houve ocorrência" por área. Área em silêncio aparece como **"Não informado"**, nunca como "sem ocorrência".
- **Documentos e Relatórios**: PDF Geral e PDF de cada área, com prévia, download e compartilhamento. O PDF da área
  não depende da consolidação e sai sem internet.
- **Logomarcas** da organização, das construtoras e por modelo, com validação e prévia; aparecem no app e nos PDFs.
- **Modelos** por organização, construtora ou obra: seções, campos opcionais da atividade, lista completa de itens.
- **Blocos da obra** (ex.: linha e seccionamento), cada um com lista de atividades e comentários próprios; catálogos
  de atividades no padrão de RDO de construtora.
- **Início** com RDOs em preenchimento, aguardando validação, devolvidos e aprovados, ocorrências e produção diária.
- Os formulários anteriores ficam desativados (podem ser reativados); registros antigos continuam consultáveis.
- Banco: migration 20261225000100; script `atualizar-v2.0.sql`.

## 1.5.0 — Dia sempre aberto e PDFs com padrão de documento de obra (24/12/2026)
- **Área não trava mais**: enquanto o RDO do dia estiver em preenchimento, qualquer área aceita novos registros
  (outra torre, outra frente, outro fiscal), mesmo já enviada ou aprovada. O novo lançamento (ou foto) devolve a
  área para "em preenchimento" com registro no histórico, e ela é enviada/aprovada de novo. Só a consolidação
  do RDO fecha o dia.
- Botão grande **"Novo registro (outra torre ou frente)"** no topo da área e botão **"+"** em cada área do
  painel do RDO (abre direto o formulário quando a área tem um só).
- **PDF do relatório individual e do RDO Geral redesenhados** no padrão de documento de obra (como as planilhas
  de RDO das construtoras): cabeçalho com organização, título, nº, data e dia da semana, contrato, data da OS,
  início/término, duração restante e clima (Bom/Parcial/Chuva, pluviometria, horário) em todas as páginas;
  grade com bordas; faixas de seção; campos do formulário em quadro rótulo/valor; fotos em moldura numeradas
  "Imagem N"; tabelas de condições, produção, ocorrências e histórico; quadro de assinaturas; rodapé com
  código, revisão e "Página x de y".
- Banco: migration 1900; script `atualizar-v1.5.sql`.

## 1.4.0 — RDO no layout da construtora (24/12/2026)
- **Modelo de relatório "Modelo da construtora"** para o PDF do RDO Geral, no mesmo formato do RDO usado nos
  contratos de LT: cabeçalho com nº, data e dia da semana, contrato, data da OS, início/término e duração
  restante, projeto e cliente; condições climáticas manhã/tarde (Bom/Parcial/Chuva), pluviometria e horário;
  efetivo (mão de obra indireta e direta por empresa e função, totais) e equipamentos; atividades executadas
  por item e grupo (Und. Km/Tr, quantidade do dia e torres na descrição); impedimentos da construção (torres e
  %); comentários da contratada e da contratante; fiscalização e ocorrências; assinaturas (Nome | Cargo);
  registro fotográfico numerado; rodapé com código, revisão e página. Cabeçalho repetido em todas as páginas.
- **Efetivo e equipamentos do dia** no painel do RDO: cada pessoa informa a sua lista (direta, indireta,
  equipamentos), com "Copiar do último dia"; funciona sem internet; o RDO Geral soma por empresa + função.
- **Comentários do RDO** (contratada e contratante), por gestor ou perfil com "Ver RDO Geral".
- Obra: contrato, cliente, data da ordem de serviço e horário de trabalho.
- Atividades: item e grupo (WBS) e botão **Importar catálogo de LT** (59 itens: canteiro, topografia, acessos,
  supressão, fundações estaiadas/autoportantes, aterramento, pátio, montagens, lançamento de para-raios, OPGW e
  condutor, serviços finais, entrega da linha). Não altera atividades existentes.
- Torres: impedimento por torre (projeto, fundiário, equipes de campo, situação combinada, ambiental).
- Condições do dia: pluviometria (mm).
- Banco: migration 1800; script `atualizar-v1.4.sql`.

## 1.3.0 — Informativos de campo para WhatsApp (24/12/2026)
- Texto do WhatsApp no formato dos informativos que os fiscais já mandam nos grupos: cabeçalho da área
  ("🔵 INFORMATIVO SSO"), obra, local/torre, campos em negrito, checklist em ✅, atividades em lista,
  avanço em %, líder/equipe, data e fiscal.
- **Um registro = uma mensagem com as fotos dele**: botão de compartilhar em cada registro da área. As fotos
  vão anexadas (até 10, reduzidas), pelo menu do aparelho; o texto fica copiado para colar na legenda caso o
  WhatsApp envie só as fotos. Prévia antes de enviar e botão "Copiar texto".
- "Enviar por WhatsApp" do Relatório do dia também mostra a prévia e anexa as fotos.
- Novos formulários padrão (não alteram os existentes): **Informativo SSO (inspeção de frente)** — atividade,
  empresa, torre/local, checklist de inspeção (APR, DDS, PT, EPIs, ferramental, máquinas, isolamento, altura,
  talude/escoramento, área de vivência), desvio e ação, líder da equipe, fotos; e **Informativo de frente
  (acompanhamento)** em Engenharia — torre/local, atividades uma por linha, situação, avanço %, motivo de
  paralisação, equipe, empresa, fotos. Editáveis no construtor.
- Banco: migration 1700 (formulários informativos); script `atualizar-v1.3.sql`.

## 1.2.0 — Relatório individual do fiscal (24/12/2026)
- **Relatório do dia por fiscal**: na tela de cada área, PDF e texto para WhatsApp com o que o fiscal lançou
  (condições do dia, registros com fotos, produção e ocorrências). Montado no aparelho: funciona sem internet,
  inclui o que ainda está na fila e não depende das outras áreas. Quem trata a área escolhe "Meus lançamentos"
  ou "Área inteira". O PDF traz área, fiscal, RDO e assinatura do fiscal (mais as do modelo, ex.: Contratada).
- **Condições do dia** por fiscal: clima manhã e tarde, condição de trabalho (praticável, em parte, impraticável),
  efetivo na frente e observação. Grava no aparelho e sobe pela fila; entra no RDO Geral e na versão consolidada.
- **RDO Geral restrito**: nova permissão "Ver RDO Geral" (administrador, gestor de obra e leitor). O fiscal vê só
  as próprias áreas e os próprios lançamentos (regra no banco); o PDF/WhatsApp geral some para ele.
- **Não trava mais por área sem atividade**: progresso conta só as áreas com atividade ("1 de 1 áreas com atividade
  aprovadas"); consolidar não pede justificativa por área sem lançamento no dia.
- **Vários fiscais na mesma área**: área enviada (não aprovada) continua aceitando lançamentos e volta para
  "em preenchimento" com registro no histórico.
- Banco: migration 1600 (`rdo.ver_geral`, `condicoes_dia`, `salvar_condicoes`, `torres_lancadas`, novas regras de
  leitura, consolidação e área editável); script `atualizar-v1.2.sql`.
- Modelos de referência pesquisados: anexos de RDO de contratos públicos (clima manhã/tarde, mão de obra,
  equipamentos, fotos, assinaturas) e apps de diário de obra (registro no celular, offline, PDF e WhatsApp na hora).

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
