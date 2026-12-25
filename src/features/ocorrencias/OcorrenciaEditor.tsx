import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, Ban, Camera, CheckCircle2, CloudUpload, MessageSquare, Play, RotateCcw, Save, Trash2 } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { Miniatura } from '@/components/Miniatura';
import { AreaTexto, Aviso, Botao, Campo, Cartao, Carregando, Modal, Selecao, Selo } from '@/components/ui';
import { useAuth } from '@/features/auth/useAuth';
import { useCadastros, useEstruturas } from '@/features/rdo/hooks';
import { sincronizarAgora } from '@/features/rdo/sincronizarAgora';
import { useOnline } from '@/hooks/useOnline';
import { textoI18n } from '@/i18n';
import { dataBr, hojeIso, urlsAssinadas } from '@/lib/dados';
import { mensagemDeErro } from '@/lib/erros';
import { CATEGORIAS, GRAVIDADES, camposAlterados, novaOcorrencia, permissoesOcorrencia, validarOcorrencia, vencida, type Ocorrencia, type OcorrenciaServidor } from '@/lib/ocorrencias';
import { podeNaArea } from '@/lib/permissions';
import { supabase } from '@/lib/supabase';
import { agoraMs } from '@/lib/tempo';
import { bancoLocal, type OcorrenciaDados, type OcorrenciaLocal } from '@/offline/db';
import { prepararArquivo } from '@/offline/fotos';
import { IMPEDIMENTOS_TORRE } from '@/features/relatorios/montar';
import { corGravidade, corStatusOc } from './cores';
import { useDetalheOcorrencia, useFotosOcorrencia, useOcorrencias, usePessoasDaObra } from './hooks';

type Fase = 'registro' | 'tratativa' | 'conclusao';
type Acao = 'concluir' | 'cancelar' | null;

/** Carrega a ocorrência (ou prepara uma nova) e abre o editor com o estado inicial certo. */
export default function OcorrenciaEditor() {
  const { id: idRota } = useParams();
  const [qs] = useSearchParams();
  const { t } = useTranslation();
  const { lista, servidor, carregando } = useOcorrencias();
  const [idNovo] = useState(() => crypto.randomUUID());
  const id = idRota ?? idNovo;
  const atual = lista.find((o) => o.id === id);
  if (carregando && idRota) return <Carregando texto={t('app.carregando')} />;
  if (idRota && !atual) return <Aviso tipo="erro">{t('oc.naoEncontrada')}</Aviso>;
  return <Editor key={id} id={id} atual={atual}
    doServidor={servidor.find((s) => s.id === id) ?? null}
    inicial={{ obra: qs.get('obra') ?? '', area: qs.get('area') ?? '', data: qs.get('data') ?? hojeIso() }} />;
}

function Editor({ id, atual, doServidor, inicial }: { id: string; atual?: Ocorrencia; doServidor: OcorrenciaServidor | null; inicial: { obra: string; area: string; data: string } }) {
  const { t, i18n } = useTranslation();
  const lng = i18n.language;
  const nav = useNavigate();
  const qc = useQueryClient();
  const online = useOnline();
  const { contexto, orgAtual } = useAuth();
  const { obras, areas } = useCadastros();
  const novo = !atual;
  const hoje = hojeIso();
  const [obra, setObra] = useState(atual?.obra_id ?? inicial.obra);
  const [area, setArea] = useState(atual?.area_id ?? inicial.area);
  const [d, setD] = useState<OcorrenciaDados>(() => {
    if (!atual) return { ...novaOcorrencia(inicial.data > hoje ? hoje : inicial.data) };
    const { tipo, categoria, gravidade, titulo, descricao, data_ocorrencia, estrutura_id, responsavel_id, responsavel_nome, prazo, status, retorno, concluida_em, motivo_cancelamento, impedimento = null, torres_afetadas = null, frente = null } = atual;
    return { tipo, categoria, gravidade, titulo, descricao, data_ocorrencia, estrutura_id, responsavel_id, responsavel_nome, prazo, status, retorno, concluida_em, motivo_cancelamento, impedimento, torres_afetadas, frente };
  });
  const [acao, setAcao] = useState<Acao>(null);
  const [erros, setErros] = useState<string[]>([]);
  const [erro, setErro] = useState('');
  const [comentario, setComentario] = useState('');
  const estruturas = useEstruturas(obra || undefined);
  const pessoas = usePessoasDaObra(obra || undefined);
  const detalhe = useDetalheOcorrencia(id, Boolean(doServidor));
  const fotosLocais = useFotosOcorrencia(id);
  const anexos = detalhe.data?.anexos ?? [];
  const urls = useQuery({ queryKey: ['urls-oc', anexos.map((a) => a.storage_path)], enabled: online && anexos.length > 0,
    queryFn: () => urlsAssinadas(anexos.map((a) => a.storage_path)) });

  const eu = contexto.usuario?.id;
  const obrasPermitidas = (obras.data ?? []).filter((o) => o.status === 'ativa' && podeNaArea(contexto, orgAtual, o.id, null, 'registro.preencher'));
  const areasPermitidas = (areas.data ?? []).filter((a) => a.ativa && obra && podeNaArea(contexto, orgAtual, obra, a.id, 'registro.preencher'));
  const pode = (p: string) => Boolean(obra && area && podeNaArea(contexto, orgAtual, obra, area, p));
  const perm = permissoesOcorrencia({
    novo, status: atual?.status ?? 'aberta', ehAutor: novo || atual?.autor_id === eu || (atual?.local?.revisao === 0),
    ehResponsavel: Boolean(eu && atual?.responsavel_id === eu), preencher: pode('registro.preencher'), revisar: pode('registro.revisar'), aprovar: pode('registro.aprovar'),
  });
  const set = <K extends keyof OcorrenciaDados>(k: K, v: OcorrenciaDados[K]) => setD((x) => ({ ...x, [k]: v }));
  const nomePessoa = (pid: string | null) => detalhe.data?.pessoas.find((p) => p.id === pid)?.nome ?? pessoas.data?.find((p) => p.id === pid)?.nome ?? '-';
  const fotosConclusao = fotosLocais.filter((f) => f.fase === 'conclusao').length + anexos.filter((a) => a.fase === 'conclusao').length;

  async function gravar(mudancas: Partial<OcorrenciaDados> = {}) {
    setErro('');
    if (!orgAtual || !obra || !area) return setErros(['oc.erro.obraArea']);
    const dados = { ...d, ...mudancas };
    const e = validarOcorrencia(dados, hoje, fotosConclusao);
    setErros(e);
    if (e.length) return false;
    const local = atual?.local;
    const pendenteAntes = local && local.status !== 'sincronizado' ? local : undefined;
    const revisao = pendenteAntes?.revisao ?? doServidor?.revisao ?? 0;
    const alterados = revisao === 0 ? camposAlterados(dados, null)
      : [...new Set([...(pendenteAntes?.alterados ?? []), ...camposAlterados(dados, doServidor)])];
    const agora = agoraMs();
    const reg: OcorrenciaLocal = { id, org: orgAtual, obra_id: obra, area_id: area, dados, alterados, revisao, status: 'pendente', criado_em: local?.criado_em ?? agora, atualizado_em: agora };
    await bancoLocal.ocorrencias.put(reg);
    setD(dados);
    setAcao(null);
    if (navigator.onLine) void sincronizarAgora(qc);
    if (novo) nav(`/ocorrencias/${id}`, { replace: true });
    return true;
  }

  async function adicionarFoto(fase: Fase, arquivo: File) {
    setErro('');
    try {
      const { bytes, mime } = await prepararArquivo(arquivo, 'fotos');
      const pos: GeolocationPosition | undefined = await new Promise((r) => navigator.geolocation?.getCurrentPosition(r, () => r(undefined), { timeout: 4000, maximumAge: 60000 }) ?? r(undefined));
      const fid = crypto.randomUUID();
      await bancoLocal.fotos.put({ id: fid, registro_id: id, alvo: 'ocorrencia', fase, org: orgAtual!, obra_id: obra, campo: 'fotos', bytes, mime, tamanho: bytes.byteLength,
        latitude: pos?.coords.latitude, longitude: pos?.coords.longitude, capturado_em: agoraMs(), status: 'pendente' });
      if (!(await bancoLocal.fotos.get(fid))) throw new Error(t('registro.fotoNaoGravada'));
    } catch (e) {
      const m = e instanceof Error ? e.message : '';
      setErro(m === 'arquivoInvalido' ? t('registro.arquivoInvalido') : mensagemDeErro(e));
    }
  }

  async function resolverConflito(manterMinha: boolean) {
    const l = atual?.local;
    if (!l?.servidor) return;
    if (manterMinha) await bancoLocal.ocorrencias.update(id, { status: 'pendente', revisao: l.servidor.revisao, servidor: undefined, atualizado_em: agoraMs() });
    else await bancoLocal.ocorrencias.delete(id);
    if (navigator.onLine) void sincronizarAgora(qc);
  }

  async function comentar(e: FormEvent) {
    e.preventDefault();
    if (!comentario.trim()) return;
    const r = await supabase.rpc('comentar_ocorrencia', { p_id: id, p_texto: comentario.trim(), p_client_op: crypto.randomUUID() });
    if (r.error) return setErro(mensagemDeErro(r.error));
    setComentario('');
    await qc.invalidateQueries({ queryKey: ['ocorrencia', id] });
  }

  const seletorFoto = (fase: Fase) => (
    <label className="inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-lg bg-white px-4 text-sm font-semibold text-marinho ring-1 ring-inset ring-slate-300 hover:bg-slate-50">
      <Camera className="h-4 w-4" aria-hidden /> {t(`oc.foto.${fase}`)}
      <input type="file" accept="image/*" capture="environment" className="sr-only" data-testid={`foto-${fase}`}
        onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void adicionarFoto(fase, f); }} />
    </label>
  );

  const galeria = (fase?: Fase) => {
    const srv = anexos.filter((a) => !fase || a.fase === fase);
    const loc = fotosLocais.filter((f) => !fase || f.fase === fase);
    if (!srv.length && !loc.length) return null;
    return (
      <ul className="grid grid-cols-3 gap-2 sm:grid-cols-5">
        {srv.map((a) => (
          <li key={a.id} className="overflow-hidden rounded-lg bg-slate-100">
            {urls.data?.[a.storage_path] ? <img src={urls.data[a.storage_path]} alt="" className="aspect-square w-full object-cover" /> : <div className="aspect-square" />}
            <div className="px-1 py-0.5 text-[10px] text-slate-600">{t(`oc.fase.${a.fase}`)}</div>
          </li>
        ))}
        {loc.map((f) => (
          <li key={f.id} className="relative overflow-hidden rounded-lg bg-slate-100">
            <Miniatura bytes={f.bytes} mime={f.mime} />
            <div className="flex items-center justify-between px-1 py-0.5 text-[10px] text-amber-700">
              <span><CloudUpload className="mr-0.5 inline h-3 w-3" />{t(`oc.fase.${f.fase ?? 'registro'}`)}</span>
              <button type="button" aria-label={t('app.excluir')} onClick={() => void bancoLocal.fotos.delete(f.id)}><Trash2 className="h-3 w-3" /></button>
            </div>
          </li>
        ))}
      </ul>
    );
  };

  const status = atual?.status ?? 'aberta';
  const ro = !perm.conteudo;
  const obraAtual = obras.data?.find((o) => o.id === obra);
  const fotosSoltas = fotosLocais.length > 0 && (!atual?.local || atual.local.status === 'sincronizado');

  return (
    <div className="space-y-4">
      <Link to="/ocorrencias" className="inline-flex items-center gap-1 text-sm text-marinho"><ArrowLeft className="h-4 w-4" /> {t('menu.ocorrencias')}</Link>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <h1 className="text-2xl font-bold text-marinho">{novo ? t('oc.nova') : d.titulo}</h1>
        {!novo && <div className="flex flex-wrap gap-1">
          <Selo cor={corStatusOc[status]}>{t(`oc.status.${status}`)}</Selo>
          <Selo cor={corGravidade[d.gravidade]}>{t(`oc.gravidade.${d.gravidade}`)}</Selo>
          {vencida({ status, prazo: atual?.prazo ?? null }, hoje) && <Selo cor="vermelho">{t('oc.vencida')}</Selo>}
        </div>}
      </div>

      {atual?.local?.status === 'conflito' && (
        <Aviso tipo="erro">
          <p>{t('oc.conflito')}</p>
          <div className="mt-2 flex flex-wrap gap-2">
            <Botao variante="secundario" onClick={() => void resolverConflito(true)}>{t('registro.manterMinha')}</Botao>
            <Botao variante="secundario" onClick={() => void resolverConflito(false)}>{t('registro.usarServidor')}</Botao>
          </div>
        </Aviso>
      )}
      {atual?.local?.status === 'erro' && <Aviso tipo="erro">{t('sync.erro')}: {atual.local.erro}</Aviso>}
      {atual?.local?.status === 'pendente' && <Aviso>{t('oc.naFila')}</Aviso>}
      {erro && <Aviso tipo="erro">{erro}</Aviso>}
      {erros.length > 0 && !acao && <Aviso tipo="erro">{erros.map((k) => t(k)).join(' ')}</Aviso>}
      {fotosSoltas && <Aviso>{t('oc.fotosAoSalvar')}</Aviso>}

      <Cartao titulo={t('oc.dados')}>
        <form className="grid gap-3 sm:grid-cols-2" onSubmit={(e) => { e.preventDefault(); void gravar(); }}>
          {novo ? <>
            <Selecao rotulo={t('rel.obra')} required value={obra} onChange={(e) => { setObra(e.target.value); setArea(''); set('estrutura_id', null); }}>
              <option value="">{t('form.selecione')}</option>
              {obrasPermitidas.map((o) => <option key={o.id} value={o.id}>{o.codigo} - {o.nome}</option>)}
            </Selecao>
            <Selecao rotulo={t('oc.campo.area')} required value={area} onChange={(e) => setArea(e.target.value)}>
              <option value="">{t('form.selecione')}</option>
              {areasPermitidas.map((a) => <option key={a.id} value={a.id}>{textoI18n(a.nome_i18n, lng)}</option>)}
            </Selecao>
          </> : <p className="text-sm text-slate-600 sm:col-span-2">{obraAtual?.codigo} - {obraAtual?.nome} · {textoI18n(areas.data?.find((a) => a.id === area)?.nome_i18n, lng)}</p>}
          <Selecao rotulo={t('oc.campo.tipo')} disabled={ro} value={d.tipo} onChange={(e) => set('tipo', e.target.value as OcorrenciaDados['tipo'])}>
            <option value="ocorrencia">{t('oc.tipo.ocorrencia')}</option>
            <option value="pendencia">{t('oc.tipo.pendencia')}</option>
            <option value="impedimento">{t('oc.tipo.impedimento')}</option>
          </Selecao>
          {d.tipo === 'impedimento' && <>
            <Selecao rotulo={t('dia.motivoImpedimento')} required disabled={ro} value={d.impedimento ?? ''} onChange={(e) => set('impedimento', e.target.value || null)}>
              <option value="">{t('form.selecione')}</option>
              {IMPEDIMENTOS_TORRE.map((x) => <option key={x} value={x}>{t(`imp.tipo.${x}`)}</option>)}
            </Selecao>
            <Campo rotulo={t('dia.torresAfetadas')} type="number" min={0} max={5000} step={1} disabled={ro} value={d.torres_afetadas ?? ''} onChange={(e) => set('torres_afetadas', e.target.value === '' ? null : Math.trunc(Number(e.target.value)))} />
          </>}
          <Campo rotulo={`${t('atv.frente')} (${t('form.opcional')})`} maxLength={200} disabled={ro} value={d.frente ?? ''} onChange={(e) => set('frente', e.target.value || null)} />
          <Selecao rotulo={t('oc.campo.categoria')} disabled={ro} value={d.categoria} onChange={(e) => set('categoria', e.target.value)}>
            {CATEGORIAS.map((c) => <option key={c} value={c}>{t(`oc.categoria.${c}`)}</option>)}
          </Selecao>
          <div className="sm:col-span-2"><Campo rotulo={t('oc.campo.titulo')} required minLength={3} maxLength={160} disabled={ro} value={d.titulo} onChange={(e) => set('titulo', e.target.value)} /></div>
          <div className="sm:col-span-2"><AreaTexto rotulo={t('oc.campo.descricao')} maxLength={4000} disabled={ro} value={d.descricao ?? ''} onChange={(e) => set('descricao', e.target.value || null)} /></div>
          <Selecao rotulo={t('oc.campo.gravidade')} disabled={ro} value={d.gravidade} onChange={(e) => set('gravidade', e.target.value as OcorrenciaDados['gravidade'])}>
            {GRAVIDADES.map((g) => <option key={g} value={g}>{t(`oc.gravidade.${g}`)}</option>)}
          </Selecao>
          <Campo rotulo={t('oc.campo.data')} type="date" max={hoje} disabled={ro} value={d.data_ocorrencia} onChange={(e) => set('data_ocorrencia', e.target.value)} />
          <Selecao rotulo={`${t('prod.torre')} (${t('form.opcional')})`} disabled={ro || !obra} value={d.estrutura_id ?? ''} onChange={(e) => set('estrutura_id', e.target.value || null)}>
            <option value="">-</option>
            {(estruturas.data ?? []).map((s) => <option key={s.id} value={s.id}>{s.numero}</option>)}
          </Selecao>
          <Campo rotulo={`${t('oc.campo.prazo')} (${t('form.opcional')})`} type="date" min={d.data_ocorrencia} disabled={!(novo ? perm.conteudo : perm.designar)}
            value={d.prazo ?? ''} onChange={(e) => set('prazo', e.target.value || null)} />
          <Selecao rotulo={t('oc.campo.responsavel')} disabled={!perm.designar} value={d.responsavel_id ?? ''} onChange={(e) => set('responsavel_id', e.target.value || null)}>
            <option value="">-</option>
            {(pessoas.data ?? []).map((p) => <option key={p.id} value={p.id}>{p.nome}</option>)}
          </Selecao>
          <Campo rotulo={`${t('oc.campo.responsavelExterno')} (${t('form.opcional')})`} maxLength={120} disabled={!(novo ? perm.conteudo : perm.designar)}
            value={d.responsavel_nome ?? ''} onChange={(e) => set('responsavel_nome', e.target.value || null)} />
          {(perm.tratar || d.retorno) && status !== 'cancelada' && (
            <div className="sm:col-span-2"><AreaTexto rotulo={t('oc.campo.retorno')} maxLength={4000} disabled={!perm.tratar} value={d.retorno ?? ''} onChange={(e) => set('retorno', e.target.value || null)} /></div>)}
          {status === 'cancelada' && d.motivo_cancelamento && <p className="text-sm text-slate-600 sm:col-span-2">{t('oc.motivoCancelamento')}: {d.motivo_cancelamento}</p>}
          {status === 'concluida' && d.concluida_em && <p className="text-sm text-slate-600 sm:col-span-2">{t('oc.campo.concluidaEm')}: {dataBr(d.concluida_em, lng)}</p>}
          {(perm.conteudo || perm.designar || perm.tratar) && (
            <div className="sm:col-span-2"><Botao type="submit" icone={<Save className="h-4 w-4" />}>{t('app.salvar')}</Botao></div>)}
        </form>
      </Cartao>

      <Cartao titulo={t('oc.fotos')} acao={perm.fotos && status !== 'cancelada' && seletorFoto(status === 'aberta' ? 'registro' : 'tratativa')}>
        {galeria()}
        {!anexos.length && !fotosLocais.length && <p className="text-sm text-slate-500">{t('oc.semFotos')}</p>}
      </Cartao>

      {!novo && (
        <Cartao titulo={t('oc.andamento')}>
          <div className="flex flex-wrap gap-2">
            {perm.tratar && status === 'aberta' && <Botao icone={<Play className="h-4 w-4" />} onClick={() => void gravar({ status: 'em_andamento' })}>{t('oc.acao.iniciar')}</Botao>}
            {perm.tratar && (status === 'aberta' || status === 'em_andamento') && (
              <Botao icone={<CheckCircle2 className="h-4 w-4" />} onClick={() => { setErros([]); set('concluida_em', d.concluida_em ?? hoje); setAcao('concluir'); }}>{t('oc.acao.concluir')}</Botao>)}
            {perm.cancelar && <Botao variante="secundario" icone={<Ban className="h-4 w-4" />} onClick={() => { setErros([]); setAcao('cancelar'); }}>{t('oc.acao.cancelar')}</Botao>}
            {perm.reabrir && <Botao variante="secundario" icone={<RotateCcw className="h-4 w-4" />} onClick={() => void gravar({ status: 'aberta', concluida_em: null })}>{t('oc.acao.reabrir')}</Botao>}
          </div>
          {!perm.tratar && !perm.cancelar && !perm.reabrir && <p className="text-sm text-slate-500">{t('oc.somenteLeitura')}</p>}
        </Cartao>
      )}

      {!novo && doServidor && (
        <Cartao titulo={t('oc.historico')}>
          <ol className="space-y-2 text-sm">
            {(detalhe.data?.eventos ?? []).map((ev) => (
              <li key={ev.id} className="border-l-2 border-slate-200 pl-3">
                <div className="text-xs text-slate-500">{new Date(ev.em).toLocaleString(lng, { dateStyle: 'short', timeStyle: 'short' })} · {nomePessoa(ev.ator_id)}</div>
                <div>
                  {ev.tipo === 'status' ? `${t(`oc.status.${ev.de}`)} → ${t(`oc.status.${ev.para}`)}`
                    : ev.tipo === 'anexo' ? t('oc.evento.anexo', { fase: t(`oc.fase.${ev.para ?? 'registro'}`) })
                    : ev.tipo === 'alterada' ? t('oc.evento.alterada', { campos: (ev.texto ?? '').split(', ').map((c) => t(`oc.campoChave.${c}`, { defaultValue: c })).join(', ') })
                    : t(`oc.evento.${ev.tipo}`)}
                  {ev.texto && ev.tipo !== 'alterada' && ev.tipo !== 'criada' && <span className="text-slate-600">: {ev.texto}</span>}
                </div>
              </li>
            ))}
          </ol>
          <form onSubmit={comentar} className="mt-3 flex gap-2">
            <input aria-label={t('oc.comentario')} placeholder={t('oc.comentario')} value={comentario} onChange={(e) => setComentario(e.target.value)} maxLength={2000}
              className="block w-full rounded-lg border-0 px-3 py-2.5 text-sm ring-1 ring-inset ring-slate-300 focus:ring-2 focus:ring-marinho" />
            <Botao type="submit" variante="secundario" disabled={!online || !comentario.trim()} icone={<MessageSquare className="h-4 w-4" />}>{t('oc.comentar')}</Botao>
          </form>
        </Cartao>
      )}

      <Modal aberto={acao === 'concluir'} titulo={t('oc.acao.concluir')} aoFechar={() => setAcao(null)}
        rodape={<><Botao variante="secundario" onClick={() => setAcao(null)}>{t('app.cancelar')}</Botao>
          <Botao onClick={() => void gravar({ status: 'concluida' })}>{t('app.confirmar')}</Botao></>}>
        <AreaTexto rotulo={t('oc.campo.retorno')} required value={d.retorno ?? ''} onChange={(e) => set('retorno', e.target.value || null)} />
        <Campo rotulo={t('oc.campo.concluidaEm')} type="date" required min={d.data_ocorrencia} max={hoje} value={d.concluida_em ?? ''} onChange={(e) => set('concluida_em', e.target.value || null)} />
        <div className="space-y-2">
          {seletorFoto('conclusao')}
          {galeria('conclusao')}
          <p className="text-xs text-slate-500">{t('oc.fotoConclusaoExplica')}</p>
        </div>
        {erros.length > 0 && <Aviso tipo="erro">{erros.map((k) => t(k)).join(' ')}</Aviso>}
      </Modal>

      <Modal aberto={acao === 'cancelar'} titulo={t('oc.acao.cancelar')} aoFechar={() => setAcao(null)}
        rodape={<><Botao variante="secundario" onClick={() => setAcao(null)}>{t('app.voltar')}</Botao>
          <Botao variante="perigo" onClick={() => void gravar({ status: 'cancelada' })}>{t('app.confirmar')}</Botao></>}>
        <AreaTexto rotulo={t('oc.motivoCancelamento')} required value={d.motivo_cancelamento ?? ''} onChange={(e) => set('motivo_cancelamento', e.target.value || null)} />
        {erros.length > 0 && <Aviso tipo="erro">{erros.map((k) => t(k)).join(' ')}</Aviso>}
      </Modal>
    </div>
  );
}
