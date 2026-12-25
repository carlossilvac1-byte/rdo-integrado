/** Título e detalhe de uma atividade nas listas. */
import { useTranslation } from 'react-i18next';
import { textoI18n } from '@/i18n';
import { nomeAtividade } from '@/lib/producao';
import type { Nucleo } from '@/offline/db';
import type { RdoCompleto } from './useRdoCompleto';

export const corSituacao = { concluida: 'verde', em_andamento: 'azul', paralisada: 'vermelho' } as const;

export function useTextosAtividade(rc: RdoCompleto) {
  const { t, i18n } = useTranslation();
  const lng = i18n.language;
  return {
    titulo(n: Nucleo) {
      const a = rc.atividades.find((x) => x.id === n.atividade_id);
      return a ? nomeAtividade(a, textoI18n(a.nome_i18n, lng)) : n.atividade_texto || t('atv.semNome');
    },
    detalhe(n: Nucleo) {
      const torre = rc.estruturas.find((e) => e.id === n.estrutura_id)?.numero;
      const un = rc.atividades.find((x) => x.id === n.atividade_id)?.unidade ?? n.unidade ?? '';
      return [rc.trechos.find((x) => x.id === n.trecho_id)?.nome, torre && `${t('prod.torre')} ${torre}`, n.quantidade_executada !== undefined && `${n.quantidade_executada.toLocaleString(lng)} ${un}`].filter(Boolean).join(' · ');
    },
    area: (id: string) => textoI18n(rc.areasVisiveis.find((x) => x.id === id)?.nome_i18n, lng),
  };
}
