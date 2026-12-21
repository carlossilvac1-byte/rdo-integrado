import { ChevronRight } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { useAuth } from '@/features/auth/useAuth';
import { podeNaOrganizacao } from '@/lib/permissions';
import { SECOES_ADMIN } from './secoes';



export default function AdminInicio() {
  const { t } = useTranslation();
  const { contexto, orgAtual } = useAuth();
  const secoes = SECOES_ADMIN.filter((s) => podeNaOrganizacao(contexto, orgAtual, s.perm));
  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-bold text-marinho">{t('menu.administracao')}</h1>
      <ul className="grid gap-3 sm:grid-cols-2">
        {secoes.map((s) => (
          <li key={s.rota}>
            <Link to={s.rota} className="flex items-center gap-3 rounded-xl bg-white p-4 shadow-sm ring-1 ring-slate-200 hover:ring-marinho/40">
              <s.icone className="h-6 w-6 shrink-0 text-marinho" aria-hidden />
              <div className="min-w-0 flex-1">
                <div className="font-semibold text-marinho">{t(s.rotulo)}</div>
                <div className="text-sm text-slate-600">{t(s.desc)}</div>
              </div>
              <ChevronRight className="h-4 w-4 text-slate-400" aria-hidden />
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}
