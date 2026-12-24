import { useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, ArrowLeft, Check, ChevronRight, CloudUpload, Eye, FileDown, MessageCircle, Share2, Plus, Send, Siren, Undo2, FileX } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { AreaTexto, Aviso, Botao, Cartao, Carregando, Modal, Selo } from '@/components/ui';
import { useAuth } from '@/features/auth/useAuth';
import { useOnline } from '@/hooks/useOnline';
import { textoI18n } from '@/i18n';
import { dataBr } from '@/lib/dados';
import { mensagemDeErro } from '@/lib/erros';
import { campos, ehAnexo, validar, type Esquema } from '@/lib/esquema';
import { podeNaArea, podeVerArea } from '@/lib/permissions';
import { supabase } from '@/lib/supabase';
import { obterVersao } from '@/lib/dados';
import { useAtividades, useCadastros, useCondicoesLocais, useCondicoesServidor, useEstruturas, useFluxos, useLocais, useProducaoLocal, useProducaoServidor, useRdoDia, useRegistrosServidor, useTorresLancadas } from './hooks';
import { CondicoesDia } from './CondicoesDia';
import { useOcorrencias, usePessoasDaObra } from '@/features/ocorrencias/hooks';
import { baixarPdfIndividual, precarregarPdf, textos } from '@/features/relatorios/compartilhar';
import { CompartilharModal, type Envio } from '@/features/relatorios/CompartilharModal';
import { montarModeloIndividual } from '@/features/relatorios/individual';
import { informativoRegistro, resumoIndividual } from '@/features/relatorios/modelo';
import { modeloVigente, obterModelos } from '@/features/relatorios/config';
import type { EntradaIndividual } from '@/features/relatorios/individual';
import type { CondicoesDados } from '@/offline/db';
import { numeroRdo } from '@/lib/dados';
import { ProducaoArea } from './ProducaoArea';
import { envioAtrasado, fluxoVigente } from '@/lib/fluxos';
import { hojeIso } from '@/lib/dados';
import { mesclarProducao } from '@/lib/producao';
import { valorTexto } from '@/lib/valores';
import { areaEditavel, corStatusArea, voltaAoLancar } from './status';

type Modo = 'enviar' | 'sem_ocorrencia' | 'revisar' | 'aprovar' | 'devolver' | 'novo' | null;

export default function AreaDia() {
  const { obra = '', data = '', area = '' } = useParams();
  const { t, i18n } = useTranslation();
  const nav = useNavigate();
  const qc = useQueryClient();
  const online = useOnline();
  const { contexto, orgAtual } = useAuth();
  const { areas, formularios, obras } = useCadastros();
  const estruturas = useEstruturas(obra);
  const rdoQ = useRdoDia(obra, data);
  const ra = rdoQ.data?.areas.find((x) => x.area_id === area);
  const servidor = useRegistrosServidor(ra?.id);
  const { registros: locaisDia, fotos } = useLocais(obra, data);
  const atividades = useAtividades();
  const fluxos = useFluxos();
  const prodServidor = useProducaoServidor(ra?.id);
  const prodLocal = useProducaoLocal(obra, data);
  const torresLancadas = useTorresLancadas(obra);
  const [busca] = useSearchParams();
  // Atalho do painel ("+" da área com mais de um formulário): já abre a escolha do formulário
  const [modo, setModo] = useState<Modo>(() => (busca.get('novo') === '1' ? 'novo' : null));
  const [texto, setTexto] = useState('');
  const [erro, setErro] = useState('');
  const [aviso, setAviso] = useState('');
  const [ocupado, setOcupado] = useState(false);
  const [escopo, setEscopo] = useState<'meus' | 'area'>('meus');
  const [gerando, setGerando] = useState<'' | 'pdf' | 'whatsapp'>('');
  const [envio, setEnvio] = useState<Envio | null>(null);
  const condServidor = useCondicoesServidor(obra, data);
  const condLocais = useCondicoesLocais(obra, data);
  const oc = useOcorrencias();
  const pessoas = usePessoasDaObra(obra);
  useEffect(() => { precarregarPdf(); }, []);


  const a = areas.data?.find((x) => x.id === area);
  if (!a || rdoQ.isLoading) return <Carregando texto={t('app.carregando')} />;
  const lng = i18n.language;
  const rdo = rdoQ.data?.rdo;
  const status = ra?.status ?? 'nao_iniciado';
  const forms = (formularios.data ?? []).filter((f) => f.area_id === area && f.ativo && f.versao);
  const pode = (p: string) => podeNaArea(contexto, orgAtual, obra, area, p);

  const locais = locaisDia.filter((r) => r.area_id === area);
  const idsLocais = new Set(locais.map((r) => r.id));
  const lista = [
    ...locais.filter((r) => !r.excluir).map((r) => ({ id: r.id, versao: r.formulario_versao_id, dados: r.dados, local: r })),
    ...(servidor.data?.registros ?? []).filter((r) => !idsLocais.has(r.id)).map((r) => ({ id: r.id, versao: r.formulario_versao_id, dados: r.dados, local: undefined })),
  ];
  const nomeForm = (versaoId: string) => {
    const f = (formularios.data ?? []).find((x) => x.versao?.id === versaoId) ?? (formularios.data ?? []).find((x) => x.area_id === area);
    return f ? textoI18n(f.nome_i18n, lng) : '';
  };
  const esquemaDe = (versaoId: string) => (formularios.data ?? []).find((x) => x.versao?.id === versaoId)?.versao?.esquema;
  const prodLinhas = mesclarProducao(prodLocal.filter((p) => p.area_id === area), prodServidor.data ?? []);
  const temConteudo = lista.length > 0 || prodLinhas.length > 0;
  const temFila = locais.some((r) => r.status !== 'sincronizado') || fotos.some((f) => idsLocais.has(f.registro_id))
    || prodLocal.some((p) => p.area_id === area && p.status !== 'sincronizado');
  const fluxo = fluxoVigente(fluxos.data ?? [], obra, area);
  const editavel = areaEditavel(rdo?.status) && pode('registro.preencher');
  const atrasada = envioAtrasado(fluxo.prazo_envio, ra?.status, data, hojeIso(), new Date());
  const emValidacao = rdo?.status === 'em_preenchimento';
  const podeRevisar = emValidacao && fluxo.modo === 'dupla' && status === 'pendente_validacao' && pode('registro.revisar');
  const podeAprovar = emValidacao && pode('registro.aprovar') && (fluxo.modo === 'dupla' ? status === 'revisado' : status === 'pendente_validacao' || status === 'revisado');
  const podeDevolver = emValidacao && (status === 'pendente_validacao' || status === 'revisado' || status === 'aprovado')
    && (pode('registro.devolver') || (status === 'pendente_validacao' && pode('registro.revisar')));
  const obraCodigo = obras.data?.find((o) => o.id === obra)?.codigo ?? '';
  const eu = contexto.usuario?.id ?? '';
  const verArea = podeVerArea(contexto, orgAtual, obra, area);
  const condLocal = condLocais.find((c) => c.area_id === area);
  const condMinhaServidor = (condServidor.data ?? []).find((c) => c.area_id === area && c.autor_id === eu);
  const condMinha: CondicoesDados | null = condLocal?.dados ?? (condMinhaServidor ? {
    clima_manha: (condMinhaServidor.clima_manha ?? '') as CondicoesDados['clima_manha'], clima_tarde: (condMinhaServidor.clima_tarde ?? '') as CondicoesDados['clima_tarde'],
    condicao: (condMinhaServidor.condicao ?? '') as CondicoesDados['condicao'], efetivo: condMinhaServidor.efetivo,
    pluviometria_mm: condMinhaServidor.pluviometria_mm != null ? Number(condMinhaServidor.pluviometria_mm) : null, observacao: condMinhaServidor.observacao ?? '' } : null);
  const podeCondicoes = pode('registro.preencher') && (!rdo || rdo.status === 'em_preenchimento');
  const ocsArea = oc.lista.filter((o) => o.obra_id === obra && o.area_id === area);
  const naFila = locais.filter((r) => r.status !== 'sincronizado').length + fotos.filter((f) => idsLocais.has(f.registro_id)).length
    + prodLocal.filter((p) => p.area_id === area && p.status !== 'sincronizado').length
    + (condLocal && condLocal.status !== 'sincronizado' ? 1 : 0)
    + ocsArea.filter((o) => o.local && o.local.status !== 'sincronizado').length;

  /** Junta o que está no aparelho e o que já veio do servidor: o relatório sai mesmo sem internet. */
  async function entradaRelatorio(): Promise<EntradaIndividual> {
    const o = obras.data?.find((x) => x.id === obra);
    const org = contexto.organizacoes.find((x) => x.id === orgAtual);
    const versoes: EntradaIndividual['versoes'] = {};
    for (const r of lista) {
      if (versoes[r.versao]) continue;
      const f = (formularios.data ?? []).find((x) => x.versao?.id === r.versao);
      const v = f?.versao ?? await obterVersao(r.versao).catch(() => undefined);
      const form = f ?? (formularios.data ?? []).find((x) => x.area_id === area);
      if (v) versoes[r.versao] = { numero: v.numero, esquema: v.esquema, formulario: form?.nome_i18n };
    }
    const servidorCond = (condServidor.data ?? []).filter((c) => c.area_id === area && !(condLocal && c.autor_id === eu));
    const modelos = orgAtual ? await obterModelos(orgAtual).catch(() => []) : [];
    return {
      idioma: lng, organizacao: org?.nome ?? '', obra: { codigo: o?.codigo ?? '', nome: o?.nome ?? '' },
      numero: rdo ? numeroRdo(o?.codigo ?? '', rdo.numero) : null, data, dataTexto: dataBr(data, lng),
      area: { chave: a!.chave, nome: a!.nome_i18n }, status, semOcorrencia: Boolean(ra?.sem_ocorrencia), observacao: ra?.observacao ?? null,
      usuario: { id: eu, nome: contexto.usuario?.nome || contexto.usuario?.email || '' }, escopo: verArea ? escopo : 'meus',
      registros: lista.map((r) => ({ id: r.id, versao: r.versao, dados: r.dados,
        autorId: r.local ? null : (servidor.data?.registros ?? []).find((x) => x.id === r.id)?.autor_id ?? null })),
      versoes,
      fotos: [
        ...fotos.filter((f) => f.alvo !== 'ocorrencia' && lista.some((r) => r.id === f.registro_id) && f.mime.startsWith('image/'))
          .map((f) => ({ registroId: f.registro_id, chave: `local:${f.id}`, campo: f.campo, mime: f.mime })),
        ...(servidor.data?.anexos ?? []).filter((x) => x.mime.startsWith('image/'))
          .map((x) => ({ registroId: x.registro_id, chave: x.storage_path, campo: x.campo_chave, mime: x.mime })),
      ],
      producao: prodLinhas, atividades: atividades.data ?? [], estruturas: estruturas.data ?? [],
      ocorrencias: ocsArea,
      condicoes: [
        ...(condLocal ? [{ ...condLocal.dados, autorId: eu }] : []),
        ...servidorCond.map((c) => ({ clima_manha: (c.clima_manha ?? '') as CondicoesDados['clima_manha'], clima_tarde: (c.clima_tarde ?? '') as CondicoesDados['clima_tarde'],
          condicao: (c.condicao ?? '') as CondicoesDados['condicao'], efetivo: c.efetivo,
          pluviometria_mm: c.pluviometria_mm != null ? Number(c.pluviometria_mm) : null, observacao: c.observacao ?? '', autorId: c.autor_id })),
      ],
      pessoas: pessoas.data ?? [], naFila, config: modeloVigente(modelos, obra)?.config ?? null, obraDoc: o,
      emitidoEm: new Date().toLocaleString(lng, { dateStyle: 'short', timeStyle: 'short' }),
    };
  }

  async function relatorio(tipo: 'pdf' | 'whatsapp') {
    setErro(''); setGerando(tipo);
    try {
      const e = await entradaRelatorio();
      if (tipo === 'pdf') await baixarPdfIndividual(e);
      else {
        const tx = textos(lng);
        const m = montarModeloIndividual(e, tx);
        setEnvio({ titulo: `${m.individual!.area} - ${m.data}`, texto: resumoIndividual(m, tx),
          fotos: m.areas.flatMap((x) => x.registros.flatMap((r) => r.fotos.map((f) => f.path))) });
      }
    } catch (e) { setErro(mensagemDeErro(e)); }
    setGerando('');
  }

  /** Um registro = uma mensagem com as fotos dele (como os informativos dos grupos). */
  async function compartilharRegistro(id: string) {
    setErro('');
    try {
      const tx = textos(lng);
      const e = await entradaRelatorio();
      const m = montarModeloIndividual({ ...e, escopo: verArea ? 'area' : 'meus' }, tx);
      const r = m.areas[0]?.registros.find((x) => x.id === id);
      if (!r) return;
      setEnvio({ titulo: `${r.formulario} - ${m.data}`, texto: informativoRegistro(m, r, tx), fotos: r.fotos.map((f) => f.path) });
    } catch (e) { setErro(mensagemDeErro(e)); }
  }

  async function recarregar() {
    await qc.invalidateQueries({ queryKey: ['rdo', obra, data] });
    await qc.invalidateQueries({ queryKey: ['registros'] });
    await qc.invalidateQueries({ queryKey: ['producao'] });
  }

  async function idDaArea(): Promise<string> {
    if (ra) return ra.id;
    const ab = await supabase.rpc('abrir_rdo', { p_obra: obra, p_data: data });
    if (ab.error) throw ab.error;
    const q = await supabase.from('rdo_areas').select('id').eq('rdo_id', ab.data).eq('area_id', area).single();
    if (q.error) throw q.error;
    return q.data.id;
  }

  async function enviar() {
    setErro('');
    // Conferência no aparelho antes de chamar o servidor
    const anexosPor = (id: string) => {
      const m: Record<string, number> = {};
      for (const x of servidor.data?.anexos ?? []) if (x.registro_id === id) m[x.campo_chave] = (m[x.campo_chave] ?? 0) + 1;
      return m;
    };
    const problemas: string[] = [];
    for (const [i, r] of lista.entries()) {
      const esq: Esquema | undefined = esquemaDe(r.versao) ?? (await obterVersao(r.versao).catch(() => undefined))?.esquema;
      if (!esq) continue;
      const e = validar(esq, r.dados, anexosPor(r.id));
      if (e.length) problemas.push(`${t('area.registroN', { n: i + 1 })}: ${e.map((x) => textoI18n(campos(esq).find((c) => c.chave === x.chave)?.rotulo, lng)).join(', ')}`);
    }
    if (problemas.length) return setErro(`${t('area.corrijaAntes')} ${problemas.join(' | ')}`);
    await rpc(() => supabase.rpc('enviar_area', { p_rdo_area: ra!.id }), t('area.enviada'));
  }

  async function rpc(f: () => PromiseLike<{ error: unknown }>, ok: string) {
    setOcupado(true); setErro('');
    const r = await f();
    setOcupado(false);
    if (r.error) { setErro(mensagemDeErro(r.error)); return false; }
    setAviso(ok); setModo(null); setTexto('');
    await recarregar();
    return true;
  }

  function novo(formId: string) {
    nav(`/rdo/${obra}/${data}/area/${area}/registro/${crypto.randomUUID()}?f=${formId}`);
  }
  const iniciarNovo = () => (forms.length === 1 ? novo(forms[0]!.id) : setModo('novo'));

  return (
    <div className="space-y-4">
      <Link to={`/rdo/${obra}/${data}`} className="inline-flex items-center gap-1 text-sm text-marinho"><ArrowLeft className="h-4 w-4" /> {obraCodigo} · {dataBr(data, lng)}</Link>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <h1 className="text-2xl font-bold text-marinho">{textoI18n(a.nome_i18n, lng)}</h1>
        <Selo cor={corStatusArea[status]}>{t(`area.status.${status}`)}</Selo>
      </div>
      {ra?.motivo_devolucao && status === 'devolvido' && <Aviso tipo="erro">{t('area.devolvidaPor')}: {ra.motivo_devolucao}</Aviso>}
      {ra?.sem_ocorrencia && <Aviso>{t('area.semOcorrenciaDeclarada')}{ra.observacao ? `: ${ra.observacao}` : ''}</Aviso>}
      {status === 'nao_iniciado' && !ra?.sem_ocorrencia && <Aviso>{t('area.naoIniciadaAviso')}</Aviso>}
      {editavel && forms.length > 0 && (
        <Botao className="w-full sm:w-auto" icone={<Plus className="h-5 w-5" />} onClick={iniciarNovo} data-testid="novo-registro-topo">{t('area.novoRegistroFrente')}</Botao>
      )}
      {editavel && voltaAoLancar(ra?.status) && <Aviso>{t('area.aceitaNovoLancamento')}</Aviso>}
      {aviso && <Aviso tipo="sucesso">{aviso}</Aviso>}
      {erro && !modo && <Aviso tipo="erro">{erro}</Aviso>}
      {atrasada && <Aviso tipo="erro">{t('fluxo.envioAtrasado', { hora: fluxo.prazo_envio!.slice(0, 5) })}</Aviso>}

      {orgAtual && (
        <CondicoesDia key={`${condLocal?.atualizado_em ?? 0}`} org={orgAtual} obra={obra} data={data} area={area}
          atual={condMinha} local={condLocal} editavel={podeCondicoes} />
      )}

      <Cartao titulo={t('area.registros')}>
        {lista.length === 0 ? <p className="text-sm text-slate-500">{t('area.semRegistros')}</p> : (
          <ul className="space-y-2">
            {lista.map((r) => {
              const esq = esquemaDe(r.versao);
              const resumo = esq ? campos(esq).filter((c) => !ehAnexo(c.tipo) && r.dados[c.chave] !== undefined).slice(0, 3)
                .map((c) => `${textoI18n(c.rotulo, lng)}: ${valorTexto(c, r.dados[c.chave], t('form.sim'), t('form.nao'), estruturas.data)}`) : [];
              const nFotos = (servidor.data?.anexos ?? []).filter((x) => x.registro_id === r.id).length + fotos.filter((f) => f.registro_id === r.id).length;
              const st = r.local?.status;
              return (
                <li key={r.id} className="flex items-stretch gap-1">
                  <Link to={`/rdo/${obra}/${data}/area/${area}/registro/${r.id}`} className="flex min-w-0 flex-1 items-center justify-between gap-2 rounded-lg bg-fundo p-3">
                    <div className="min-w-0 text-sm">
                      <div className="font-semibold text-marinho">{nomeForm(r.versao)}</div>
                      {resumo.map((l) => <div key={l} className="truncate text-slate-600">{l}</div>)}
                      <div className="mt-1 flex flex-wrap gap-1">
                        {nFotos > 0 && <Selo>{t('area.anexosN', { count: nFotos })}</Selo>}
                        {st === 'pendente' && <Selo cor="amarelo"><CloudUpload className="mr-1 h-3 w-3" />{t('sync.naFila')}</Selo>}
                        {st === 'erro' && <Selo cor="vermelho">{t('sync.erro')}</Selo>}
                        {st === 'conflito' && <Selo cor="vermelho"><AlertTriangle className="mr-1 h-3 w-3" />{t('sync.conflito')}</Selo>}
                      </div>
                    </div>
                    <ChevronRight className="h-4 w-4 shrink-0 text-slate-400" aria-hidden />
                  </Link>
                  <button type="button" onClick={() => void compartilharRegistro(r.id)} aria-label={t('comp.registro')} title={t('comp.registro')}
                    className="flex w-11 shrink-0 items-center justify-center rounded-lg bg-fundo text-verde hover:bg-verde/10">
                    <Share2 className="h-5 w-5" aria-hidden />
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </Cartao>

      {orgAtual && (
        <ProducaoArea org={orgAtual} obra={obra} data={data} area={area} atividades={atividades.data ?? []} estruturas={estruturas.data ?? []}
          linhas={prodLinhas} torresLancadas={torresLancadas.data ?? []} editavel={editavel} />
      )}

      <Cartao titulo={t('area.fluxo')} acao={<span className="text-xs text-slate-500" data-testid="modo-fluxo">
        {t(`fluxo.modo.${fluxo.modo}`)}{fluxo.prazo_envio ? ` · ${t('fluxo.ate', { hora: fluxo.prazo_envio.slice(0, 5) })}` : ''}</span>}>
        <div className="flex flex-wrap gap-2">
          {editavel && temConteudo && ra && !voltaAoLancar(status) && (
            <Botao icone={<Send className="h-4 w-4" />} disabled={!online || temFila} onClick={() => void enviar()} carregando={ocupado && !modo}>{t('area.enviar')}</Botao>)}
          {editavel && !temConteudo && !voltaAoLancar(status) && (
            <Botao variante="secundario" icone={<FileX className="h-4 w-4" />} disabled={!online} onClick={() => setModo('sem_ocorrencia')}>{t('area.declararSemOcorrencia')}</Botao>)}
          {podeRevisar && (
            <Botao icone={<Eye className="h-4 w-4" />} disabled={!online} onClick={() => setModo('revisar')}>{t('area.revisar')}</Botao>)}
          {podeAprovar && (
            <Botao icone={<Check className="h-4 w-4" />} disabled={!online} onClick={() => setModo('aprovar')}>{t('area.aprovar')}</Botao>)}
          {podeDevolver && (
            <Botao variante="secundario" icone={<Undo2 className="h-4 w-4" />} disabled={!online} onClick={() => setModo('devolver')}>{t('area.devolver')}</Botao>)}
          {pode('registro.preencher') && (
            <Botao variante="secundario" icone={<Siren className="h-4 w-4" />} onClick={() => nav(`/ocorrencias/nova?obra=${obra}&area=${area}&data=${data}`)}>
              {t('oc.registrar')}</Botao>)}
        </div>
        {temFila && editavel && <p className="mt-2 text-xs text-amber-700">{t('area.aguardeFila')}</p>}
        {!online && <p className="mt-2 text-xs text-slate-500">{t('area.offlineFluxo')}</p>}
        {!editavel && !pode('registro.aprovar') && status !== 'nao_iniciado' && <p className="mt-2 text-xs text-slate-500">{t('area.somenteLeitura')}</p>}
      </Cartao>

      <Cartao titulo={t('ind.cartao')}>
        <p className="mb-3 text-sm text-slate-600">{t('ind.explica')}</p>
        {verArea && (
          <div className="mb-3 inline-flex rounded-lg bg-fundo p-1 text-sm" role="group" aria-label={t('ind.escopo')}>
            {(['meus', 'area'] as const).map((x) => (
              <button key={x} type="button" aria-pressed={escopo === x} onClick={() => setEscopo(x)}
                className={`rounded-md px-3 py-1.5 font-medium ${escopo === x ? 'bg-white text-marinho shadow-sm' : 'text-slate-600'}`}>
                {t(`ind.escopoOp.${x}`)}</button>
            ))}
          </div>
        )}
        <div className="flex flex-wrap gap-2">
          <Botao icone={<FileDown className="h-4 w-4" />} carregando={gerando === 'pdf'} disabled={Boolean(gerando)} onClick={() => void relatorio('pdf')}>{t('ind.pdf')}</Botao>
          <Botao variante="secundario" icone={<MessageCircle className="h-4 w-4" />} carregando={gerando === 'whatsapp'} disabled={Boolean(gerando)}
            onClick={() => void relatorio('whatsapp')}>{t('ind.whatsapp')}</Botao>
        </div>
        {naFila > 0 && <p className="mt-2 text-xs text-amber-700">{t('ind.naFila', { count: naFila })}</p>}
        {!online && <p className="mt-2 text-xs text-slate-500">{t('ind.offline')}</p>}
      </Cartao>

      <CompartilharModal envio={envio} aoFechar={() => setEnvio(null)} />

      <Modal aberto={modo !== null} aoFechar={() => setModo(null)}
        titulo={modo === 'novo' ? t('area.escolhaFormulario') : modo ? t(`area.modal.${modo}`) : ''}
        rodape={modo && modo !== 'novo' ? <>
          <Botao variante="secundario" onClick={() => setModo(null)}>{t('app.cancelar')}</Botao>
          <Botao variante={modo === 'devolver' ? 'perigo' : 'primario'} carregando={ocupado} onClick={() => void (
            modo === 'aprovar' ? rpc(() => supabase.rpc('aprovar_area', { p_rdo_area: ra!.id }), t('area.aprovada'))
            : modo === 'revisar' ? rpc(() => supabase.rpc('revisar_area', { p_rdo_area: ra!.id }), t('area.revisada'))
            : modo === 'devolver' ? (texto.trim() ? rpc(() => supabase.rpc('devolver_area', { p_rdo_area: ra!.id, p_motivo: texto.trim() }), t('area.devolvida')) : setErro(t('admin.acessos.motivoObrigatorio')))
            : (async () => {
                if (fluxo.exige_observacao_sem_ocorrencia && !texto.trim()) return setErro(t('fluxo.exigeObservacao'));
                setOcupado(true);
                try {
                  const id = await idDaArea();
                  await rpc(() => supabase.rpc('declarar_sem_ocorrencia', { p_rdo_area: id, p_observacao: texto.trim() || null }), t('area.semOcorrenciaOk'));
                } catch (e) { setErro(mensagemDeErro(e)); setOcupado(false); }
              })())}>{t('app.confirmar')}</Botao>
        </> : undefined}>
        {modo === 'novo' && (
          <ul className="space-y-2">
            {forms.map((f) => (
              <li key={f.id}><button className="w-full rounded-lg bg-fundo p-3 text-left font-medium text-marinho" onClick={() => novo(f.id)}>{textoI18n(f.nome_i18n, lng)}</button></li>
            ))}
          </ul>
        )}
        {modo === 'aprovar' && <p className="text-sm">{t('area.aprovarAviso')}</p>}
        {modo === 'revisar' && <p className="text-sm">{t('area.revisarAviso')}</p>}
        {modo === 'devolver' && <AreaTexto rotulo={t('admin.acessos.motivo')} required value={texto} onChange={(e) => setTexto(e.target.value)} />}
        {modo === 'sem_ocorrencia' && <>
          <Aviso>{t('area.semOcorrenciaExplica')}</Aviso>
          <AreaTexto rotulo={t('area.observacao')} required={fluxo.exige_observacao_sem_ocorrencia} value={texto} onChange={(e) => setTexto(e.target.value)} />
        </>}
        {erro && modo && <Aviso tipo="erro">{erro}</Aviso>}
      </Modal>
    </div>
  );
}
