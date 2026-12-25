import { useQueryClient } from '@tanstack/react-query';
import { LogOut, Settings } from 'lucide-react';
import { useEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { NavLink, Outlet } from 'react-router-dom';
import { useAuth } from '@/features/auth/useAuth';
import { apiSupabase, baixarCadastros, obterObras } from '@/lib/dados';
import { baixarCadastrosExtras } from '@/lib/cadastrosExtras';
import { useLogo } from '@/lib/logo';
import { organizacoesAtivas } from '@/lib/permissions';
import { registrarEventosDeRede, useSync } from '@/offline/sync';
import { IndicadorConexao } from './IndicadorConexao';
import { menuVisivel } from './menu';
import { ContadorOcorrencias } from './ContadorOcorrencias';

export function Layout() {
  const { t } = useTranslation();
  const { contexto, orgAtual, setOrgAtual, sair } = useAuth();
  const itens = menuVisivel(contexto, orgAtual);
  const orgs = organizacoesAtivas(contexto);
  const qc = useQueryClient();

  // Fila de sincronização: ao voltar a rede, a cada 30 s e ao sair do app
  useEffect(() => registrarEventosDeRede(apiSupabase), []);
  // Cadastros da organização ficam no aparelho para uso sem internet
  useEffect(() => {
    if (!orgAtual) return;
    const baixar = () => void baixarCadastros(orgAtual)
      .then(async () => { await baixarCadastrosExtras(orgAtual, await obterObras(orgAtual)); await qc.invalidateQueries({ queryKey: ['estruturas'] }); })
      .catch(() => undefined);
    baixar();
    window.addEventListener('online', baixar);
    return () => window.removeEventListener('online', baixar);
  }, [orgAtual, qc]);

  // Fim de cada ciclo da fila: recarrega o que veio do servidor
  const sync = useSync();
  const org = contexto.organizacoes.find((o) => o.id === orgAtual);
  const logo = useLogo(org?.logo_path);
  const marca = logo && <span className="flex h-9 items-center rounded bg-white px-2 py-1"><img src={logo.dataUrl} alt={org?.nome ?? ''} className="h-7 max-w-[8rem] object-contain" data-testid="logo-app" /></span>;
  const anterior = useRef(sync.estado);
  useEffect(() => {
    if (anterior.current === 'sincronizando' && (sync.estado === 'sincronizado' || sync.estado === 'erro')) {
      for (const k of ['registros', 'rdo', 'rdos', 'rdo_areas', 'producao', 'ocorrencias', 'ocorrencia', 'indicadores', 'torres_lancadas', 'registros_rdo', 'producao_rdo', 'efetivo']) {
        void qc.invalidateQueries({ queryKey: [k] });
      }
    }
    anterior.current = sync.estado;
  }, [sync.estado, qc]);

  const link = ({ isActive }: { isActive: boolean }) =>
    `flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium ${isActive ? 'bg-white/15 text-white' : 'text-white/80 hover:bg-white/10'}`;
  const linkInferior = ({ isActive }: { isActive: boolean }) =>
    `flex flex-1 flex-col items-center gap-0.5 py-2 text-[11px] font-medium ${isActive ? 'text-marinho' : 'text-slate-500'}`;

  return (
    <div className="flex min-h-dvh bg-fundo">
      {/* Menu lateral (computador) */}
      <aside className="hidden w-60 shrink-0 flex-col bg-marinho p-4 text-white md:flex">
        <div className="mb-6 space-y-2">{logo && <span className="flex h-14 items-center justify-center rounded-lg bg-white p-2"><img src={logo.dataUrl} alt={org?.nome ?? ''} className="max-h-full max-w-full object-contain" /></span>}<div className="text-lg font-bold">{t('app.nome')}</div></div>
        <nav className="flex flex-1 flex-col gap-1">
          {itens.map((i) => (
            <NavLink key={i.id} to={i.rota} end={i.rota === '/'} className={link}>
              <i.icone className="h-4 w-4" aria-hidden /> {t(i.rotulo)}
              {i.id === 'ocorrencias' && <ContadorOcorrencias />}
            </NavLink>
          ))}
        </nav>
        <button onClick={() => void sair()} className="flex items-center gap-3 rounded-lg px-3 py-2 text-sm text-white/80 hover:bg-white/10">
          <LogOut className="h-4 w-4" aria-hidden /> {t('app.sair')}
        </button>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 flex items-center justify-between gap-3 bg-marinho px-4 py-3 text-white md:bg-white md:text-marinho md:shadow-sm">
          <div className="flex min-w-0 items-center gap-2">
            <span className="md:hidden">{marca ?? <span className="font-bold">{t('app.nome')}</span>}</span>
            {orgs.length > 1 ? (
              <select
                aria-label={t('menu.organizacao')}
                value={orgAtual ?? ''}
                onChange={(e) => setOrgAtual(e.target.value)}
                className="max-w-[12rem] truncate rounded-md border-0 bg-white/10 py-1 pl-2 pr-7 text-sm md:bg-marinho-50"
              >
                {orgs.map((o) => <option key={o.id} value={o.id} className="text-slate-900">{o.nome}</option>)}
              </select>
            ) : (
              <span className="hidden truncate text-sm font-medium md:inline">{orgs[0]?.nome}</span>
            )}
          </div>
          <div className="flex items-center gap-1"><IndicadorConexao />
            <NavLink to="/configuracoes" aria-label={t('menu.configuracoes')} className="flex h-10 w-10 items-center justify-center rounded-lg md:hidden"><Settings className="h-5 w-5" aria-hidden /></NavLink></div>
        </header>

        <main className="mx-auto w-full max-w-5xl flex-1 p-4 pb-28 md:p-6">
          <Outlet />
        </main>

        {/* Navegação inferior (celular) */}
        <nav className="fixed inset-x-0 bottom-0 z-30 flex border-t border-slate-200 bg-white pb-[env(safe-area-inset-bottom)] md:hidden">
          {itens.filter((i) => !i.foraDaBarra).map((i) => (
            <NavLink key={i.id} to={i.rota} end={i.rota === '/'} className={linkInferior} aria-label={t(i.rotulo)}>
              <span className="relative"><i.icone className="h-5 w-5" aria-hidden />
                {i.id === 'ocorrencias' && <span className="absolute -right-3 -top-2"><ContadorOcorrencias /></span>}</span>
              <span className="max-w-full truncate px-0.5">{t(i.rotuloCurto ?? i.rotulo)}</span>
            </NavLink>
          ))}
        </nav>
      </div>
    </div>
  );
}
