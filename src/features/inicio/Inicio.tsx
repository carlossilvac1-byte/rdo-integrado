import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Aviso, Cartao, Selo } from '@/components/ui';
import { useAuth } from '@/features/auth/useAuth';
import { textoI18n } from '@/i18n';
import { listarAreas, listarObras } from '@/lib/consultas';
import { organizacoesAtivas } from '@/lib/permissions';

export default function Inicio() {
  const { t, i18n } = useTranslation();
  const { contexto, orgAtual } = useAuth();
  const obras = useQuery({ queryKey: ['obras', orgAtual], queryFn: () => listarObras(orgAtual!), enabled: Boolean(orgAtual) });
  const areas = useQuery({ queryKey: ['areas', orgAtual], queryFn: () => listarAreas(orgAtual!), enabled: Boolean(orgAtual) });
  const vinculos = contexto.vinculos.filter((v) => v.organizacao_id === orgAtual);
  const nomeObra = (id: string | null) => (id ? obras.data?.find((o) => o.id === id)?.codigo ?? '…' : t('inicio.todasObras'));
  const nomeArea = (id: string | null) => (id ? textoI18n(areas.data?.find((a) => a.id === id)?.nome_i18n, i18n.language) || '…' : t('inicio.todasAreas'));

  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-bold text-marinho">{t('inicio.ola', { nome: contexto.usuario?.nome || contexto.usuario?.email })}</h1>

      <Cartao titulo={t('inicio.suasOrganizacoes')}>
        <ul className="divide-y divide-slate-100">
          {organizacoesAtivas(contexto).map((o) => (
            <li key={o.id} className="flex items-center justify-between py-2 text-sm">
              <span className="font-medium">{o.nome}</span>
              <Selo cor={o.id === orgAtual ? 'azul' : 'cinza'}>{o.slug}</Selo>
            </li>
          ))}
        </ul>
      </Cartao>

      <Cartao titulo={t('inicio.seusVinculos')}>
        {vinculos.length === 0 ? <p className="text-sm text-slate-500">{t('inicio.semVinculos')}</p> : (
          <ul className="grid gap-2 sm:grid-cols-2">
            {vinculos.map((v, i) => (
              <li key={i} className="rounded-lg bg-fundo p-3 text-sm">
                <div className="font-semibold text-marinho">{nomeObra(v.obra_id)}</div>
                <div className="text-slate-600">{nomeArea(v.area_id)}</div>
                <div className="mt-1 text-xs text-slate-500">{t('inicio.permissoes', { count: v.permissoes.length })}</div>
              </li>
            ))}
          </ul>
        )}
      </Cartao>

      <Aviso>{t('inicio.emConstrucao')}</Aviso>
    </div>
  );
}
