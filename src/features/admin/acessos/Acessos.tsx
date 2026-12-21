import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, Mail, Plus, Trash2, X } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { AreaTexto, Aviso, Botao, Campo, Cartao, Modal, Selecao, Selo } from '@/components/ui';
import { useAuth } from '@/features/auth/useAuth';
import { textoI18n } from '@/i18n';
import { listarAreas, listarObras, listarPerfis } from '@/lib/consultas';
import { mensagemDeErro } from '@/lib/erros';
import { supabase } from '@/lib/supabase';
import { vinculosParaEnvio, type VinculoForm } from './vinculos';

interface Solicitacao {
  id: string;
  status: 'aguardando' | 'aprovada' | 'rejeitada';
  mensagem: string | null;
  motivo_decisao: string | null;
  criado_em: string;
  usuario: { nome: string; email: string } | null;
}

function EditorVinculos({ org, valor, aoMudar }: { org: string; valor: VinculoForm[]; aoMudar: (v: VinculoForm[]) => void }) {
  const { t, i18n } = useTranslation();
  const obras = useQuery({ queryKey: ['obras', org], queryFn: () => listarObras(org) });
  const areas = useQuery({ queryKey: ['areas', org], queryFn: () => listarAreas(org) });
  const perfis = useQuery({ queryKey: ['perfis', org], queryFn: () => listarPerfis(org) });
  const operacionais = (perfis.data ?? []).filter((p) => p.chave !== 'admin_org');
  const mudar = (i: number, campo: keyof VinculoForm, v: string) => aoMudar(valor.map((x, j) => (j === i ? { ...x, [campo]: v } : x)));

  return (
    <div className="space-y-3">
      {valor.map((v, i) => (
        <div key={i} className="grid gap-2 rounded-lg bg-fundo p-3 sm:grid-cols-3">
          <Selecao rotulo={t('admin.acessos.obra')} value={v.obra_id} onChange={(e) => mudar(i, 'obra_id', e.target.value)}>
            <option value="">{t('admin.acessos.todasObras')}</option>
            {obras.data?.map((o) => <option key={o.id} value={o.id}>{o.codigo} — {o.nome}</option>)}
          </Selecao>
          <Selecao rotulo={t('admin.acessos.area')} value={v.area_id} onChange={(e) => mudar(i, 'area_id', e.target.value)}>
            <option value="">{t('admin.acessos.todasAreas')}</option>
            {areas.data?.map((a) => <option key={a.id} value={a.id}>{textoI18n(a.nome_i18n, i18n.language)}</option>)}
          </Selecao>
          <div className="flex items-end gap-2">
            <div className="flex-1">
              <Selecao rotulo={t('admin.acessos.perfilOperacional')} required value={v.perfil_id} onChange={(e) => mudar(i, 'perfil_id', e.target.value)}>
                <option value="" disabled>—</option>
                {operacionais.map((p) => <option key={p.id} value={p.id}>{textoI18n(p.nome_i18n, i18n.language)}</option>)}
              </Selecao>
            </div>
            {valor.length > 1 && (
              <button type="button" aria-label="Remover" onClick={() => aoMudar(valor.filter((_, j) => j !== i))} className="mb-1 rounded p-2 text-red-600 hover:bg-red-50">
                <Trash2 className="h-4 w-4" />
              </button>
            )}
          </div>
        </div>
      ))}
      <Botao type="button" variante="fantasma" icone={<Plus className="h-4 w-4" />} onClick={() => aoMudar([...valor, { obra_id: '', area_id: '', perfil_id: '' }])}>
        {t('admin.acessos.adicionarVinculo')}
      </Botao>
    </div>
  );
}

function SeletorPerfilAdmin({ org, valor, aoMudar }: { org: string; valor: string; aoMudar: (v: string) => void }) {
  const { t, i18n } = useTranslation();
  const perfis = useQuery({ queryKey: ['perfis', org], queryFn: () => listarPerfis(org) });
  return (
    <Selecao rotulo={t('admin.acessos.perfilAdmin')} value={valor} onChange={(e) => aoMudar(e.target.value)}>
      <option value="">{t('admin.acessos.nenhumPerfilAdmin')}</option>
      {perfis.data?.filter((p) => p.chave === 'admin_org' || !p.sistema).map((p) => (
        <option key={p.id} value={p.id}>{textoI18n(p.nome_i18n, i18n.language)}</option>
      ))}
    </Selecao>
  );
}

function Convidar({ org }: { org: string }) {
  const { t, i18n } = useTranslation();
  const [email, setEmail] = useState('');
  const [perfilOrg, setPerfilOrg] = useState('');
  const [vinculos, setVinculos] = useState<VinculoForm[]>([{ obra_id: '', area_id: '', perfil_id: '' }]);
  const [msg, setMsg] = useState<{ tipo: 'sucesso' | 'erro'; texto: string } | null>(null);
  const [enviando, setEnviando] = useState(false);

  async function enviar(e: FormEvent) {
    e.preventDefault();
    setMsg(null); setEnviando(true);
    const { data, error } = await supabase.functions.invoke('convidar-usuario', {
      body: { organizacao_id: org, email: email.trim(), perfil_org_id: perfilOrg || null, vinculos: vinculosParaEnvio(vinculos), idioma: i18n.language },
    });
    setEnviando(false);
    if (error) {
      let texto = mensagemDeErro(error);
      try { const corpo = await (error as any).context?.json?.(); if (corpo?.erro) texto = corpo.erro; } catch { /* corpo indisponível */ }
      return setMsg({ tipo: 'erro', texto });
    }
    setMsg({ tipo: 'sucesso', texto: data?.situacao === 'usuario_existente' ? t('admin.acessos.usuarioExistente') : t('admin.acessos.conviteEnviado') });
    setEmail(''); setPerfilOrg(''); setVinculos([{ obra_id: '', area_id: '', perfil_id: '' }]);
  }

  return (
    <Cartao titulo={t('admin.acessos.convidar')}>
      <form onSubmit={enviar} className="space-y-4">
        <Campo rotulo={t('admin.acessos.emailConvidado')} type="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
        <SeletorPerfilAdmin org={org} valor={perfilOrg} aoMudar={setPerfilOrg} />
        <EditorVinculos org={org} valor={vinculos} aoMudar={setVinculos} />
        {msg && <Aviso tipo={msg.tipo}>{msg.texto}</Aviso>}
        <Botao type="submit" carregando={enviando} icone={<Mail className="h-4 w-4" />} disabled={vinculos.some((v) => !v.perfil_id)}>
          {t('admin.acessos.enviarConvite')}
        </Botao>
      </form>
    </Cartao>
  );
}

export default function Acessos() {
  const { t, i18n } = useTranslation();
  const { orgAtual } = useAuth();
  const qc = useQueryClient();
  const [aba, setAba] = useState<'aguardando' | 'decididas' | 'convidar'>('aguardando');
  const [decidindo, setDecidindo] = useState<{ s: Solicitacao; aprovar: boolean } | null>(null);
  const [motivo, setMotivo] = useState('');
  const [perfilOrg, setPerfilOrg] = useState('');
  const [vinculos, setVinculos] = useState<VinculoForm[]>([{ obra_id: '', area_id: '', perfil_id: '' }]);
  const [erro, setErro] = useState('');
  const [aviso, setAviso] = useState('');
  const [enviando, setEnviando] = useState(false);

  const lista = useQuery({
    queryKey: ['solicitacoes', orgAtual],
    enabled: Boolean(orgAtual),
    queryFn: async () => {
      const { data, error } = await supabase.from('solicitacoes_acesso')
        .select('id,status,mensagem,motivo_decisao,criado_em,usuario:usuarios!solicitacoes_acesso_usuario_id_fkey(nome,email)')
        .eq('organizacao_id', orgAtual!).order('criado_em', { ascending: false });
      if (error) throw error;
      return (data ?? []) as unknown as Solicitacao[];
    },
  });

  if (!orgAtual) return null;
  const aguardando = lista.data?.filter((s) => s.status === 'aguardando') ?? [];
  const decididas = lista.data?.filter((s) => s.status !== 'aguardando') ?? [];
  const visiveis = aba === 'aguardando' ? aguardando : decididas;

  function abrir(s: Solicitacao, aprovar: boolean) {
    setDecidindo({ s, aprovar }); setMotivo(''); setErro(''); setPerfilOrg('');
    setVinculos([{ obra_id: '', area_id: '', perfil_id: '' }]);
  }

  async function decidir() {
    if (!decidindo) return;
    setErro('');
    if (!decidindo.aprovar && !motivo.trim()) return setErro(t('admin.acessos.motivoObrigatorio'));
    setEnviando(true);
    const { error } = await supabase.rpc('decidir_solicitacao', {
      p_solicitacao: decidindo.s.id,
      p_aprovar: decidindo.aprovar,
      p_motivo: motivo.trim() || null,
      p_perfil_org: perfilOrg || null,
      p_vinculos: decidindo.aprovar ? vinculosParaEnvio(vinculos) : [],
    });
    setEnviando(false);
    if (error) return setErro(mensagemDeErro(error));
    setAviso(decidindo.aprovar ? t('admin.acessos.aprovadoMsg') : t('admin.acessos.rejeitadoMsg'));
    setDecidindo(null);
    await qc.invalidateQueries({ queryKey: ['solicitacoes', orgAtual] });
  }

  const abaBtn = (id: typeof aba, rotulo: string, n?: number) => (
    <button
      role="tab"
      aria-selected={aba === id}
      onClick={() => setAba(id)}
      className={`whitespace-nowrap rounded-full px-3 py-1.5 text-sm font-medium ${aba === id ? 'bg-marinho text-white' : 'bg-white text-marinho ring-1 ring-slate-200'}`}
    >
      {rotulo}{n !== undefined && <span className="ml-1 opacity-80">({n})</span>}
    </button>
  );

  const nome = decidindo?.s.usuario?.nome || decidindo?.s.usuario?.email || '';

  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-bold text-marinho">{t('admin.acessos.titulo')}</h1>
      <div role="tablist" className="flex gap-2 overflow-x-auto pb-1">
        {abaBtn('aguardando', t('admin.acessos.aguardando'), aguardando.length)}
        {abaBtn('decididas', t('admin.acessos.decididas'), decididas.length)}
        {abaBtn('convidar', t('admin.acessos.convidar'))}
      </div>
      {aviso && <Aviso tipo="sucesso">{aviso}</Aviso>}
      {lista.error && <Aviso tipo="erro">{mensagemDeErro(lista.error)}</Aviso>}

      {aba === 'convidar' ? <Convidar org={orgAtual} /> : (
        visiveis.length === 0 ? <Cartao><p className="text-sm text-slate-500">{t('admin.acessos.nenhuma')}</p></Cartao> : (
          <ul className="space-y-3">
            {visiveis.map((s) => (
              <li key={s.id}>
                <Cartao>
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="font-semibold text-marinho">{s.usuario?.nome || '—'}</div>
                      <div className="truncate text-sm text-slate-600">{s.usuario?.email}</div>
                      <div className="mt-1 text-xs text-slate-500">
                        {t('admin.acessos.solicitadoEm', { data: new Date(s.criado_em).toLocaleString(i18n.language) })}
                      </div>
                      {s.mensagem && <p className="mt-2 rounded bg-fundo p-2 text-sm">{s.mensagem}</p>}
                      {s.motivo_decisao && <p className="mt-2 text-sm text-red-700">{s.motivo_decisao}</p>}
                    </div>
                    {s.status === 'aguardando' ? (
                      <div className="flex gap-2">
                        <Botao variante="secundario" icone={<X className="h-4 w-4" />} onClick={() => abrir(s, false)}>{t('admin.acessos.rejeitar')}</Botao>
                        <Botao icone={<Check className="h-4 w-4" />} onClick={() => abrir(s, true)}>{t('admin.acessos.aprovar')}</Botao>
                      </div>
                    ) : (
                      <Selo cor={s.status === 'aprovada' ? 'verde' : 'vermelho'}>{t(`acesso.situacao.${s.status === 'aprovada' ? 'ativo' : 'rejeitado'}`)}</Selo>
                    )}
                  </div>
                </Cartao>
              </li>
            ))}
          </ul>
        )
      )}

      <Modal
        aberto={Boolean(decidindo)}
        titulo={decidindo?.aprovar ? t('admin.acessos.aprovarTitulo', { nome }) : t('admin.acessos.rejeitarTitulo', { nome })}
        aoFechar={() => setDecidindo(null)}
        rodape={<>
          <Botao variante="secundario" onClick={() => setDecidindo(null)}>{t('app.cancelar')}</Botao>
          <Botao
            variante={decidindo?.aprovar ? 'primario' : 'perigo'}
            carregando={enviando}
            disabled={Boolean(decidindo?.aprovar && vinculos.some((v) => !v.perfil_id))}
            onClick={() => void decidir()}
          >
            {decidindo?.aprovar ? t('admin.acessos.aprovar') : t('admin.acessos.rejeitar')}
          </Botao>
        </>}
      >
        {decidindo?.aprovar ? (
          <>
            <SeletorPerfilAdmin org={orgAtual} valor={perfilOrg} aoMudar={setPerfilOrg} />
            <EditorVinculos org={orgAtual} valor={vinculos} aoMudar={setVinculos} />
          </>
        ) : (
          <AreaTexto rotulo={t('admin.acessos.motivo')} required value={motivo} onChange={(e) => setMotivo(e.target.value)} />
        )}
        {erro && <Aviso tipo="erro">{erro}</Aviso>}
      </Modal>
    </div>
  );
}
