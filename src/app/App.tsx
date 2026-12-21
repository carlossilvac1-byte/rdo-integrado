import { useTranslation } from 'react-i18next';
import { HashRouter, Navigate, Route, Routes } from 'react-router-dom';
import { Carregando } from '@/components/ui';
import { useAuth } from '@/features/auth/useAuth';
import { organizacoesAtivas } from '@/lib/permissions';
import { AvisoAtualizacao } from './AvisoAtualizacao';
import { Layout } from './Layout';
import { LimiteDeErro } from './LimiteDeErro';
import Entrar from '@/features/auth/Entrar';
import Cadastrar from '@/features/auth/Cadastrar';
import RecuperarSenha from '@/features/auth/RecuperarSenha';
import DefinirSenha from '@/features/auth/DefinirSenha';
import SolicitarAcesso from '@/features/auth/SolicitarAcesso';
import Inicio from '@/features/inicio/Inicio';
import Configuracoes from '@/features/configuracoes/Configuracoes';
import Acessos from '@/features/admin/acessos/Acessos';

function Rotas() {
  const { t } = useTranslation();
  const { carregando, sessao, contexto, precisaDefinirSenha } = useAuth();

  if (carregando) return <Carregando texto={t('app.carregando')} />;

  if (!sessao) {
    return (
      <Routes>
        <Route path="/entrar" element={<Entrar />} />
        <Route path="/cadastrar" element={<Cadastrar />} />
        <Route path="/recuperar" element={<RecuperarSenha />} />
        <Route path="*" element={<Navigate to="/entrar" replace />} />
      </Routes>
    );
  }

  if (precisaDefinirSenha) return <DefinirSenha />;

  const temAcesso = Boolean(contexto.usuario?.superadmin) || organizacoesAtivas(contexto).length > 0;
  if (!temAcesso) return <SolicitarAcesso />;

  return (
    <Routes>
      <Route element={<Layout />}>
        <Route index element={<Inicio />} />
        <Route path="configuracoes" element={<Configuracoes />} />
        <Route path="admin/acessos" element={<Acessos />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Route>
    </Routes>
  );
}

// Todas as telas entram no pacote principal: o app precisa abrir sem internet.
export function App() {
  return (
    <HashRouter>
      <LimiteDeErro>
        <Rotas />
      </LimiteDeErro>
      <AvisoAtualizacao />
    </HashRouter>
  );
}
