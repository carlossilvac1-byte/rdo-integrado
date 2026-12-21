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
