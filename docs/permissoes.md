# Permissões

Dois níveis:

1. **Papel na organização** (`membros_organizacao.perfil_org_id`): permissões `admin.*`.
2. **Vínculos de obra** (`vinculos_obra`): obra (ou todas) + área (ou todas) + papel com permissões operacionais.

| Papel padrão | Nível | Permissões |
| --- | --- | --- |
| Administrador da organização | organização | todas as `admin.*` |
| Gestor de obra | obra | ver, dashboard, revisar, aprovar, devolver, abrir, consolidar, fechar e reabrir RDO, relatórios |
| Coordenador de área | obra + área | ver, dashboard, preencher, revisar, aprovar, devolver, relatórios |
| Técnico de campo | obra + área | ver, preencher, abrir RDO |
| Leitor | obra | ver, dashboard, registros, relatórios |

Os papéis padrão podem ter as permissões ajustadas pelo administrador; não podem ser apagados nem ter a chave alterada.
Papéis novos podem ser criados por organização. O catálogo completo está na tabela `permissoes`.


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
