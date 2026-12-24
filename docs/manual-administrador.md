# Manual do administrador — RDO Integrado v1.0

Tudo abaixo é feito pelo próprio app, no menu **Admin** (no computador, **Administração**), sem programação.

## 1. Primeiros passos

1. **Projetos e obras** — cadastre o projeto (ex.: LT 500 kV Colinas–Ribeiro Gonçalves C3) e cada lote como obra
   (TN02, TN05, TN07, TN13), com tensão e datas.
2. **Torres** — em cada obra, toque em **Importar Lista de Construção (Excel)** e escolha o .xlsx. O app acha a aba e
   as colunas; confira a prévia e o fuso UTM (23S na LT Colinas–Ribeiro Gonçalves) e importe. Se o layout de outro
   projeto tiver colunas com nomes diferentes, ajuste em "conferir" antes de importar. Para atualizar a lista
   (nova revisão), importe de novo: as torres são atualizadas pelo número. **Exportar para Excel** baixa a lista.
3. **Áreas** — as seis áreas padrão já existem (Engenharia, SSO, Meio Ambiente, Infraestrutura, Qualidade e Logística).
   Renomeie, reordene, desative ou crie novas.
4. **Central de Usuários** — aprove os pedidos de acesso. Cada pessoa cria a conta no app, informa o código da
   organização (`edp-transmissao`) e você escolhe obra, área e perfil. Bloqueio e troca de vínculos também ficam aqui.

## 2. Formulários

Cada área tem um formulário padrão. Em **Formulários** você inclui, remove ou reordena campos (texto, número,
seleção, sim/não, data, torre, fotos, documentos, localização), define obrigatórios e condições, e publica.
Cada publicação gera uma versão nova; registros antigos continuam presos à versão em que foram feitos.

## 3. Fluxos de aprovação

Em **Fluxos de aprovação**, para cada área:

- **Aprovação automática** — o envio do técnico já aprova (áreas de baixo risco).
- **Aprovação simples** — o técnico envia, o coordenador aprova ou devolve (padrão).
- **Revisão + aprovação** — o técnico envia, um revisor confere e outra pessoa aprova.
- **Horário limite de envio** — depois dele, a área do dia aparece com alerta de atraso.
- **Exigir observação ao declarar "sem ocorrência"** — impede declarações em branco.

Use **Exceções por obra** quando um lote precisar de regra diferente (ex.: revisão dupla só na TN13).

## 4. Atividades e metas (produção)

- O catálogo já vem com 8 atividades de LT (supressão, acessos, escavação, concretagem, aterramento, montagem,
  lançamento de cabos e grampeação). Edite nomes, unidades e área responsável, ou crie outras.
- **Por torre**: a atividade é lançada uma vez por torre (ex.: montagem). Sem meta cadastrada, o previsto é o número
  de torres da obra.
- **Metas por obra**: informe a quantidade prevista e, se quiser acompanhar o ritmo, início e término. O painel de
  **Produção** mostra previsto até hoje, realizado, aprovado e se a atividade está adiantada, no ritmo ou atrasada.

## 5. Modelos de relatório

Em **Modelos de relatório**, crie o modelo padrão da organização e, se precisar, um por obra:
título e subtítulo do documento, áreas incluídas, seções (situação das áreas, registros, fotos, produção, ocorrências,
histórico, assinaturas), fotos por linha (1, 2 ou 3), até 4 campos de assinatura e texto de rodapé.
Sem modelo, o PDF sai completo.

## 6. Rotina diária

| Quem | O quê |
| --- | --- |
| Técnico | Abre o RDO do dia, preenche registros, lança produção, registra ocorrências, envia a área (funciona sem internet) |
| Revisor / coordenador | Revisa, aprova ou devolve com motivo; designa responsáveis e prazos das ocorrências |
| Gestor | Consolida o RDO Geral (com justificativa se houver área pendente), fecha, gera PDF e WhatsApp |
| Responsável pela ocorrência | Inicia a tratativa e conclui com retorno, data real e foto |

Editar um RDO fechado exige reabrir com motivo; a versão anterior fica guardada.

## 7. Atualização do banco

Para atualizar um banco já instalado, cole `supabase/scripts/atualizar-v1.0.sql` no SQL Editor do Supabase e execute.
O script é aditivo (não apaga dados) e pode ser reexecutado. Projeto novo: `instalar-banco-completo.sql`.

## 8. E-mails de confirmação

Sem SMTP próprio, o Supabase só envia e-mails para a equipe da conta Supabase, com limite por hora. Configure um SMTP
(Authentication → Emails → SMTP Settings) para que todos recebam confirmação de cadastro e recuperação de senha.
