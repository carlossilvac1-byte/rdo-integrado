import { useTranslation } from 'react-i18next';
import { HashRouter, Navigate, Route, Routes, useParams } from 'react-router-dom';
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
import AdminInicio from '@/features/admin/AdminInicio';
import Areas from '@/features/admin/areas/Areas';
import EditorFormulario from '@/features/admin/formularios/EditorFormulario';
import Formularios from '@/features/admin/formularios/Formularios';
import Obras from '@/features/admin/obras/Obras';
import Torres from '@/features/admin/obras/Torres';
import Usuarios from '@/features/admin/usuarios/Usuarios';
import Documentos from '@/features/documentos/Documentos';
import Marca from '@/features/admin/marca/Marca';
import RdoLista from '@/features/rdo/RdoLista';
import RdoDia from '@/features/rdo/RdoDia';
import RegistroEditor from '@/features/rdo/RegistroEditor';
import Sincronizacao from '@/features/rdo/Sincronizacao';
import Ocorrencias from '@/features/ocorrencias/Ocorrencias';
import OcorrenciaEditor from '@/features/ocorrencias/OcorrenciaEditor';
import Producao from '@/features/producao/Producao';
import Fluxos from '@/features/admin/fluxos/Fluxos';
import Atividades from '@/features/admin/atividades/Atividades';
import ModelosRelatorio from '@/features/admin/modelos/ModelosRelatorio';

/** Endereço antigo da área: agora tudo fica na tela única do RDO. */
function AreaAntiga() {
  const { obra, data, area } = useParams();
  return <Navigate to={`/rdo/${obra}/${data}?area=${area}`} replace />;
}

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
        <Route path="rdos" element={<RdoLista />} />
        <Route path="rdo/:obra/:data" element={<RdoDia />} />
        <Route path="rdo/:obra/:data/area/:area" element={<AreaAntiga />} />
        <Route path="rdo/:obra/:data/area/:area/registro/:id" element={<RegistroEditor />} />
        <Route path="sincronizacao" element={<Sincronizacao />} />
        <Route path="ocorrencias" element={<Ocorrencias />} />
        <Route path="ocorrencias/nova" element={<OcorrenciaEditor />} />
        <Route path="ocorrencias/:id" element={<OcorrenciaEditor />} />
        <Route path="documentos" element={<Documentos />} />
        <Route path="producao" element={<Producao />} />
        <Route path="admin" element={<AdminInicio />} />
        <Route path="admin/obras" element={<Obras />} />
        <Route path="admin/obras/:obra/torres" element={<Torres />} />
        <Route path="admin/usuarios" element={<Usuarios />} />
        <Route path="admin/acessos" element={<Navigate to="/admin/usuarios" replace />} />
        <Route path="admin/areas" element={<Areas />} />
        <Route path="admin/formularios" element={<Formularios />} />
        <Route path="admin/formularios/:id" element={<EditorFormulario />} />
        <Route path="admin/fluxos" element={<Fluxos />} />
        <Route path="admin/atividades" element={<Atividades />} />
        <Route path="admin/marca" element={<Marca />} />
        <Route path="admin/modelos" element={<ModelosRelatorio />} />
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
