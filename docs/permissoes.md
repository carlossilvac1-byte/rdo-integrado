# Permissões

Dois níveis:

1. **Papel na organização** (`membros_organizacao.perfil_org_id`): permissões `admin.*`.
2. **Vínculos de obra** (`vinculos_obra`): obra (ou todas) + área (ou todas) + papel com permissões operacionais.

| Papel padrão | Nível | Permissões |
| --- | --- | --- |
| Administrador da organização | organização | todas as `admin.*` (+ `rdo.ver_geral` quando tiver vínculo de obra) |
| Gestor de obra | obra | ver, dashboard, revisar, aprovar, devolver, abrir, consolidar, fechar e reabrir RDO, relatórios, **ver RDO Geral** |
| Coordenador de área | obra + área | ver, dashboard, preencher, revisar, aprovar, devolver, relatórios |
| Técnico de campo | obra + área | ver, preencher, abrir RDO |
| Leitor | obra | ver, dashboard, registros, relatórios, **ver RDO Geral** |

Os papéis padrão podem ter as permissões ajustadas pelo administrador; não podem ser apagados nem ter a chave alterada.
Papéis novos podem ser criados por organização. O catálogo completo está na tabela `permissoes`.


## Relatório individual e RDO Geral (v1.2)

- Cada fiscal gera, na tela da área, o **Relatório do dia** (PDF + texto para WhatsApp) com o que ele lançou:
  condições do dia, registros, fotos, produção e ocorrências. Sai do aparelho, sem internet e sem depender das outras áreas.
- `rdo.ver_geral` (**Ver RDO Geral**) libera o RDO Geral (PDF/WhatsApp de todas as áreas), as versões consolidadas
  e os lançamentos de todos os fiscais. Nasce no Administrador, no Gestor de obra e no Leitor.
- Sem essa permissão, o fiscal lê só os próprios lançamentos (regra no banco, `privado.ver_lancamento`).
  Quem revisa, aprova ou devolve a área vê os lançamentos de todos os fiscais **daquela área** e pode escolher
  "Área inteira" no relatório.
- Para autorizar alguém a ver o detalhamento, o administrador dá a essa pessoa o papel Gestor de obra ou Leitor
  no vínculo da obra (Administração > Usuários).
- Vários fiscais na mesma área / outra torre: enquanto o RDO do dia estiver em preenchimento, a área sempre aceita
  lançamentos, mesmo enviada ou aprovada (v1.5). O novo lançamento devolve a área para "em preenchimento" (fica no
  histórico) e ela é enviada de novo. Só a consolidação do RDO fecha o dia.
- Consolidação: área sem nenhuma atividade no dia não é pendência e não pede justificativa. Sem nenhuma área aprovada,
  a justificativa continua obrigatória.

## Ocorrências e Pendências (v1.0)

As regras usam as mesmas permissões operacionais, na obra e na área da ocorrência:

| Ação | Quem pode |
| --- | --- |
| Registrar | quem tem `registro.preencher` na área |
| Ver | quem tem `registro.ver` na área, ou o responsável designado |
| Alterar dados (título, tipo, gravidade, torre…) | o autor enquanto "Aberta", ou quem tem `registro.revisar` |
| Designar responsável e prazo | `registro.revisar` |
| Iniciar tratativa e concluir | o responsável, o autor ou `registro.revisar` |
| Cancelar (com motivo) | `registro.aprovar` |
| Reabrir | `registro.revisar` |

Concluir exige tratativa, data real (entre a data da ocorrência e hoje) e ao menos uma foto de conclusão.

## Fluxos de aprovação (v1.0)

| Modo | Envio | Revisão | Aprovação |
| --- | --- | --- | --- |
| Aprovação automática | `registro.preencher` (já aprova) | — | — |
| Aprovação simples (padrão) | `registro.preencher` | — | `registro.aprovar` |
| Revisão + aprovação | `registro.preencher` | `registro.revisar` | `registro.aprovar`, por pessoa diferente de quem revisou |

Configuração: `admin.fluxos`. Atividades e metas: `admin.atividades`. Modelos de relatório: `admin.relatorios`.

## Tela única do RDO (v2.0)
| Ação | Quem |
|---|---|
| Condições, observações e efetivo do dia | quem preenche qualquer área da obra |
| Atividades e declaração "não houve ocorrência" | quem preenche aquela área |
| Comentários da contratada e da contratante | `rdo.consolidar` ou `rdo.ver_geral` |
| Ver lançamentos de colegas | quem revisa/aprova a área ou tem `rdo.ver_geral` |
| PDF Geral | `rdo.ver_geral` + `relatorio.gerar` |
| Logomarca da organização | `admin.organizacao` |
| Construtoras e suas logomarcas | `admin.obras` |
