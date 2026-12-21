import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, Ban, Pencil, RotateCcw, Search } from 'lucide-react';
import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { AreaTexto, Aviso, Botao, Cartao, Modal, Selo } from '@/components/ui';
import Acessos from '@/features/admin/acessos/Acessos';
import { EditorVinculos, SeletorPerfilAdmin } from '@/features/admin/acessos/componentes';
import { vinculosParaEnvio, type VinculoForm } from '@/features/admin/acessos/vinculos';
import { useAuth } from '@/features/auth/useAuth';
import { textoI18n } from '@/i18n';
import { listarAreas, listarObras, listarPerfis } from '@/lib/consultas';
import { mensagemDeErro } from '@/lib/erros';
import type { StatusMembro } from '@/lib/permissions';
import { supabase } from '@/lib/supabase';

interface Membro {
  id: string; status: StatusMembro; motivo_status: string | null; criado_em: string; perfil_org_id: string | null;
  usuario: { id: string; nome: string; email: string; ultimo_acesso_em: string | null } | null;
  vinculos: { obra_id: string | null; area_id: string | null; perfil_id: string; ativo: boolean; excluido_em: string | null }[];
}
interface Convite { id: string; email: string; status: string; expira_em: string; criado_em: string }

const corStatus = { aguardando: 'amarelo', convite_enviado: 'azul', ativo: 'verde', bloqueado: 'vermelho', rejeitado: 'vermelho' } as const;

export default function Usuarios() {
  const { t, i18n } = useTranslation();
  const lng = i18n.language;
  const { orgAtual, contexto } = useAuth();
  const qc = useQueryClient();
  const [aba, setAba] = useState<'usuarios' | 'solicitacoes' | 'convites'>('usuarios');
  const [filtroStatus, setFiltroStatus] = useState<StatusMembro | 'todos'>('todos');
  const [busca, setBusca] = useState('');
  const [editando, setEditando] = useState<Membro | null>(null);
  const [bloqueando, setBloqueando] = useState<Membro | null>(null);
  const [vinculos, setVinculos] = useState<VinculoForm[]>([]);
  const [perfilOrg, setPerfilOrg] = useState('');
  const [motivo, setMotivo] = useState('');
  const [erro, setErro] = useState('');
  const [aviso, setAviso] = useState('');
  const [ocupado, setOcupado] = useState(false);

  const membros = useQuery({
    queryKey: ['membros', orgAtual], enabled: Boolean(orgAtual),
    queryFn: async () => {
      const r = await supabase.from('membros_organizacao')
        .select('id,status,motivo_status,criado_em,perfil_org_id,usuario:usuarios!membros_organizacao_usuario_id_fkey(id,nome,email,ultimo_acesso_em),vinculos:vinculos_obra!vinculos_obra_membro_id_organizacao_id_fkey(obra_id,area_id,perfil_id,ativo,excluido_em)')
        .eq('organizacao_id', orgAtual!).is('excluido_em', null).order('criado_em', { ascending: false });
      if (r.error) throw r.error;
      return r.data as unknown as Membro[];
    },
  });
  const convites = useQuery({
    queryKey: ['convites', orgAtual], enabled: Boolean(orgAtual),
    queryFn: async () => {
      const r = await supabase.from('convites').select('id,email,status,expira_em,criado_em').eq('organizacao_id', orgAtual!).order('criado_em', { ascending: false }).limit(100);
      if (r.error) throw r.error;
      return r.data as Convite[];
    },
  });
  const obras = useQuery({ queryKey: ['obras-adm', orgAtual], queryFn: () => listarObras(orgAtual!), enabled: Boolean(orgAtual) });
  const areas = useQuery({ queryKey: ['areas-adm', orgAtual], queryFn: () => listarAreas(orgAtual!), enabled: Boolean(orgAtual) });
  const perfis = useQuery({ queryKey: ['perfis', orgAtual], queryFn: () => listarPerfis(orgAtual!), enabled: Boolean(orgAtual) });

  const lista = useMemo(() => (membros.data ?? []).filter((m) =>
    (filtroStatus === 'todos' || m.status === filtroStatus)
    && (!busca.trim() || `${m.usuario?.nome} ${m.usuario?.email}`.toLowerCase().includes(busca.trim().toLowerCase()))), [membros.data, filtroStatus, busca]);
  const contagem = (s: StatusMembro) => (membros.data ?? []).filter((m) => m.status === s).length;

  if (!orgAtual) return null;
  const nomeObra = (id: string | null) => (id ? obras.data?.find((o) => o.id === id)?.codigo ?? '…' : t('admin.acessos.todasObras'));
  const nomeArea = (id: string | null) => (id ? textoI18n(areas.data?.find((a) => a.id === id)?.nome_i18n, lng) || '…' : t('admin.acessos.todasAreas'));
  const nomePerfil = (id: string | null) => textoI18n(perfis.data?.find((p) => p.id === id)?.nome_i18n, lng);

  function abrirEdicao(m: Membro) {
    setErro(''); setEditando(m); setPerfilOrg(m.perfil_org_id ?? '');
    const ativos = m.vinculos.filter((v) => v.ativo && !v.excluido_em);
    setVinculos(ativos.length ? ativos.map((v) => ({ obra_id: v.obra_id ?? '', area_id: v.area_id ?? '', perfil_id: v.perfil_id })) : [{ obra_id: '', area_id: '', perfil_id: '' }]);
  }

  async function executar(f: () => PromiseLike<{ error: unknown }>, ok: string) {
    setOcupado(true); setErro('');
    const r = await f();
    setOcupado(false);
    if (r.error) return setErro(mensagemDeErro(r.error));
    setAviso(ok); setEditando(null); setBloqueando(null); setMotivo('');
    await qc.invalidateQueries({ queryKey: ['membros'] });
  }

  const abaBtn = (id: typeof aba, rotulo: string) => (
    <button role="tab" aria-selected={aba === id} onClick={() => setAba(id)}
      className={`whitespace-nowrap rounded-full px-3 py-1.5 text-sm font-medium ${aba === id ? 'bg-marinho text-white' : 'bg-white text-marinho ring-1 ring-slate-200'}`}>{rotulo}</button>
  );

  return (
    <div className="space-y-4">
      <Link to="/admin" className="inline-flex items-center gap-1 text-sm text-marinho"><ArrowLeft className="h-4 w-4" /> {t('menu.administracao')}</Link>
      <h1 className="text-2xl font-bold text-marinho">{t('admin.secoes.usuarios')}</h1>
      <div role="tablist" className="flex gap-2 overflow-x-auto pb-1">
        {abaBtn('usuarios', t('admin.usuarios.abaUsuarios'))}
        {abaBtn('solicitacoes', t('admin.usuarios.abaSolicitacoes', { n: contagem('aguardando') }))}
        {abaBtn('convites', t('admin.usuarios.abaConvites'))}
      </div>
      {aviso && <Aviso tipo="sucesso">{aviso}</Aviso>}
      {erro && !editando && !bloqueando && <Aviso tipo="erro">{erro}</Aviso>}

      {aba === 'solicitacoes' && <Acessos embutido />}

      {aba === 'convites' && (
        <Cartao titulo={t('admin.usuarios.convitesEnviados')}>
          {(convites.data ?? []).length === 0 ? <p className="text-sm text-slate-500">{t('admin.acessos.nenhuma')}</p> : (
            <ul className="divide-y divide-slate-100 text-sm">
              {convites.data!.map((c) => (
                <li key={c.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                  <div><div className="font-medium">{c.email}</div><div className="text-xs text-slate-500">{new Date(c.criado_em).toLocaleDateString(lng)}</div></div>
                  <div className="flex items-center gap-2">
                    <Selo cor={c.status === 'pendente' ? 'azul' : c.status === 'aceito' ? 'verde' : 'cinza'}>{t(`admin.usuarios.convite.${c.status}`)}</Selo>
                    {c.status === 'pendente' && <Botao variante="fantasma" onClick={() => void supabase.rpc('cancelar_convite', { p_convite: c.id }).then(() => qc.invalidateQueries({ queryKey: ['convites'] }))}>{t('app.cancelar')}</Botao>}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </Cartao>
      )}

      {aba === 'usuarios' && <>
        <div className="flex flex-wrap gap-2">
          <label className="relative min-w-[12rem] flex-1">
            <Search className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-slate-400" aria-hidden />
            <input aria-label={t('admin.usuarios.buscar')} placeholder={t('admin.usuarios.buscar')} value={busca} onChange={(e) => setBusca(e.target.value)}
              className="block w-full rounded-lg border-0 py-2.5 pl-9 pr-3 text-sm ring-1 ring-inset ring-slate-300" />
          </label>
          {(['todos', 'ativo', 'aguardando', 'bloqueado', 'rejeitado'] as const).map((s) => (
            <button key={s} onClick={() => setFiltroStatus(s)} aria-pressed={filtroStatus === s}
              className={`rounded-full px-3 py-1.5 text-xs font-medium ${filtroStatus === s ? 'bg-marinho-600 text-white' : 'bg-white text-slate-700 ring-1 ring-slate-200'}`}>
              {s === 'todos' ? t('admin.usuarios.todos') : `${t(`acesso.situacao.${s}`)} (${contagem(s)})`}
            </button>
          ))}
        </div>
        <ul className="space-y-2">
          {lista.map((m) => {
            const ativos = m.vinculos.filter((v) => v.ativo && !v.excluido_em);
            const proprio = m.usuario?.id === contexto.usuario?.id;
            return (
              <li key={m.id}>
                <Cartao>
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="font-semibold text-marinho">{m.usuario?.nome || '—'}</div>
                      <div className="truncate text-sm text-slate-600">{m.usuario?.email}</div>
                      <div className="mt-1 text-xs text-slate-500">
                        {t('admin.usuarios.cadastro')}: {new Date(m.criado_em).toLocaleDateString(lng)} · {t('admin.usuarios.ultimoAcesso')}: {m.usuario?.ultimo_acesso_em ? new Date(m.usuario.ultimo_acesso_em).toLocaleString(lng) : '—'}
                      </div>
                      {m.perfil_org_id && <div className="mt-1"><Selo cor="azul">{nomePerfil(m.perfil_org_id)}</Selo></div>}
                      <ul className="mt-2 space-y-0.5 text-xs text-slate-700">
                        {ativos.map((v, i) => <li key={i}>{nomeObra(v.obra_id)} · {nomeArea(v.area_id)} · {nomePerfil(v.perfil_id)}</li>)}
                      </ul>
                      {m.motivo_status && m.status !== 'ativo' && <p className="mt-1 text-xs text-red-700">{m.motivo_status}</p>}
                    </div>
                    <div className="flex flex-col items-end gap-2">
                      <Selo cor={corStatus[m.status]}>{t(`acesso.situacao.${m.status}`)}</Selo>
                      {!proprio && (m.status === 'ativo' || m.status === 'bloqueado') && (
                        <div className="flex gap-1">
                          <Botao variante="fantasma" icone={<Pencil className="h-4 w-4" />} onClick={() => abrirEdicao(m)}>{t('admin.editar')}</Botao>
                          {m.status === 'ativo'
                            ? <Botao variante="fantasma" icone={<Ban className="h-4 w-4" />} onClick={() => { setErro(''); setBloqueando(m); }}>{t('admin.usuarios.bloquear')}</Botao>
                            : <Botao variante="fantasma" icone={<RotateCcw className="h-4 w-4" />} carregando={ocupado}
                                onClick={() => void executar(() => supabase.rpc('definir_status_membro', { p_membro: m.id, p_status: 'ativo' }), t('admin.usuarios.reativado'))}>{t('admin.usuarios.reativar')}</Botao>}
                        </div>
                      )}
                    </div>
                  </div>
                </Cartao>
              </li>
            );
          })}
        </ul>
      </>}

      <Modal aberto={Boolean(editando)} titulo={t('admin.usuarios.editarAcesso', { nome: editando?.usuario?.nome || editando?.usuario?.email })} aoFechar={() => setEditando(null)}
        rodape={<><Botao variante="secundario" onClick={() => setEditando(null)}>{t('app.cancelar')}</Botao>
          <Botao carregando={ocupado} disabled={vinculos.some((v) => !v.perfil_id)} onClick={() => void executar(() => supabase.rpc('salvar_vinculos',
            { p_membro: editando!.id, p_vinculos: vinculosParaEnvio(vinculos), p_perfil_org: perfilOrg || null }), t('config.salvo'))}>{t('app.salvar')}</Botao></>}>
        <SeletorPerfilAdmin org={orgAtual} valor={perfilOrg} aoMudar={setPerfilOrg} />
        <EditorVinculos org={orgAtual} valor={vinculos} aoMudar={setVinculos} />
        {erro && <Aviso tipo="erro">{erro}</Aviso>}
      </Modal>

      <Modal aberto={Boolean(bloqueando)} titulo={t('admin.usuarios.bloquearTitulo', { nome: bloqueando?.usuario?.nome || bloqueando?.usuario?.email })} aoFechar={() => setBloqueando(null)}
        rodape={<><Botao variante="secundario" onClick={() => setBloqueando(null)}>{t('app.cancelar')}</Botao>
          <Botao variante="perigo" carregando={ocupado} onClick={() => motivo.trim() ? void executar(() => supabase.rpc('definir_status_membro',
            { p_membro: bloqueando!.id, p_status: 'bloqueado', p_motivo: motivo.trim() }), t('admin.usuarios.bloqueado')) : setErro(t('admin.acessos.motivoObrigatorio'))}>{t('admin.usuarios.bloquear')}</Botao></>}>
        <Aviso>{t('admin.usuarios.bloquearAviso')}</Aviso>
        <AreaTexto rotulo={t('admin.acessos.motivo')} required value={motivo} onChange={(e) => setMotivo(e.target.value)} />
        {erro && <Aviso tipo="erro">{erro}</Aviso>}
      </Modal>
    </div>
  );
}
