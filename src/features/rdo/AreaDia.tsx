import { useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, ArrowLeft, Check, ChevronRight, CloudUpload, Eye, Plus, Send, Siren, Undo2, FileX } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { AreaTexto, Aviso, Botao, Cartao, Carregando, Modal, Selo } from '@/components/ui';
import { useAuth } from '@/features/auth/useAuth';
import { useOnline } from '@/hooks/useOnline';
import { textoI18n } from '@/i18n';
import { dataBr } from '@/lib/dados';
import { mensagemDeErro } from '@/lib/erros';
import { campos, ehAnexo, validar, type Esquema } from '@/lib/esquema';
import { podeNaArea } from '@/lib/permissions';
import { supabase } from '@/lib/supabase';
import { obterVersao } from '@/lib/dados';
import { useAtividades, useCadastros, useEstruturas, useFluxos, useLocais, useProducaoLocal, useProducaoServidor, useRdoDia, useRegistrosServidor, useTorresLancadas } from './hooks';
import { ProducaoArea } from './ProducaoArea';
import { envioAtrasado, fluxoVigente } from '@/lib/fluxos';
import { hojeIso } from '@/lib/dados';
import { mesclarProducao } from '@/lib/producao';
import { valorTexto } from '@/lib/valores';
import { areaEditavel, corStatusArea } from './status';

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
  const [modo, setModo] = useState<Modo>(null);
  const [texto, setTexto] = useState('');
  const [erro, setErro] = useState('');
  const [aviso, setAviso] = useState('');
  const [ocupado, setOcupado] = useState(false);

  const a = areas.data?.find((x) => x.id === area);
  if (!a || rdoQ.isLoading) return <Carregando texto={t('app.carregando')} />;
  const lng = i18n.language;
  const rdo = rdoQ.data?.rdo;
  const status = ra?.status ?? 'nao_iniciado';
  const forms = (formularios.data ?? []).filter((f) => f.area_id === area && f.ativo && f.versao);
  const pode = (p: string) => podeNaArea(contexto, orgAtual, obra, area, p);
  const editavel = areaEditavel(rdo?.status, ra?.status) && pode('registro.preencher');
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
  const atrasada = envioAtrasado(fluxo.prazo_envio, ra?.status, data, hojeIso(), new Date());
  const emValidacao = rdo?.status === 'em_preenchimento';
  const podeRevisar = emValidacao && fluxo.modo === 'dupla' && status === 'pendente_validacao' && pode('registro.revisar');
  const podeAprovar = emValidacao && pode('registro.aprovar') && (fluxo.modo === 'dupla' ? status === 'revisado' : status === 'pendente_validacao' || status === 'revisado');
  const podeDevolver = emValidacao && (status === 'pendente_validacao' || status === 'revisado' || status === 'aprovado')
    && (pode('registro.devolver') || (status === 'pendente_validacao' && pode('registro.revisar')));
  const obraCodigo = obras.data?.find((o) => o.id === obra)?.codigo ?? '';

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
      {aviso && <Aviso tipo="sucesso">{aviso}</Aviso>}
      {erro && !modo && <Aviso tipo="erro">{erro}</Aviso>}
      {atrasada && <Aviso tipo="erro">{t('fluxo.envioAtrasado', { hora: fluxo.prazo_envio!.slice(0, 5) })}</Aviso>}

      <Cartao titulo={t('area.registros')} acao={editavel && forms.length > 0 && (
        <Botao icone={<Plus className="h-4 w-4" />} onClick={() => (forms.length === 1 ? novo(forms[0]!.id) : setModo('novo'))}>{t('area.novoRegistro')}</Botao>
      )}>
        {lista.length === 0 ? <p className="text-sm text-slate-500">{t('area.semRegistros')}</p> : (
          <ul className="space-y-2">
            {lista.map((r) => {
              const esq = esquemaDe(r.versao);
              const resumo = esq ? campos(esq).filter((c) => !ehAnexo(c.tipo) && r.dados[c.chave] !== undefined).slice(0, 3)
                .map((c) => `${textoI18n(c.rotulo, lng)}: ${valorTexto(c, r.dados[c.chave], t('form.sim'), t('form.nao'), estruturas.data)}`) : [];
              const nFotos = (servidor.data?.anexos ?? []).filter((x) => x.registro_id === r.id).length + fotos.filter((f) => f.registro_id === r.id).length;
              const st = r.local?.status;
              return (
                <li key={r.id}>
                  <Link to={`/rdo/${obra}/${data}/area/${area}/registro/${r.id}`} className="flex items-center justify-between gap-2 rounded-lg bg-fundo p-3">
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
          {editavel && temConteudo && ra && (
            <Botao icone={<Send className="h-4 w-4" />} disabled={!online || temFila} onClick={() => void enviar()} carregando={ocupado && !modo}>{t('area.enviar')}</Botao>)}
          {editavel && !temConteudo && (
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
