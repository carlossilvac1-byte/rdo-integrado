import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, ChevronRight, Plus, FileDown, Lock, MessageCircle, RotateCcw, Layers } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useParams } from 'react-router-dom';
import { AreaTexto, Aviso, Botao, Cartao, Carregando, Modal, Selo } from '@/components/ui';
import { useAuth } from '@/features/auth/useAuth';
import { baixarPdfRdo, compartilharResumoRdo } from '@/features/relatorios/compartilhar';
import { textoI18n } from '@/i18n';
import { dataBr, numeroRdo } from '@/lib/dados';
import { mensagemDeErro } from '@/lib/erros';
import { podeNaArea, podeVerGeral } from '@/lib/permissions';
import { progressoAreas } from '@/features/relatorios/modelo';
import { supabase } from '@/lib/supabase';
import { useOnline } from '@/hooks/useOnline';
import { useCadastros, useLocais, useRdoDia } from './hooks';
import { EfetivoDia } from './EfetivoDia';
import { corStatusArea, corStatusRdo } from './status';

type Acao = 'consolidar' | 'fechar' | 'reabrir' | null;
const novoId = () => crypto.randomUUID();

export default function RdoPainel() {
  const { obra = '', data = '' } = useParams();
  const { t, i18n } = useTranslation();
  const qc = useQueryClient();
  const online = useOnline();
  const { contexto, orgAtual } = useAuth();
  const { obras, areas, formularios } = useCadastros();
  const rdoQ = useRdoDia(obra, data);
  const { registros: locais } = useLocais(obra, data);
  const [acao, setAcao] = useState<Acao>(null);
  const [texto, setTexto] = useState('');
  const [erro, setErro] = useState('');
  const [aviso, setAviso] = useState('');
  const [ocupado, setOcupado] = useState(false);
  const [coment, setComent] = useState<{ contratada: string; contratante: string } | null>(null);
  const versoes = useQuery({
    queryKey: ['versoes', rdoQ.data?.rdo?.id],
    enabled: Boolean(rdoQ.data?.rdo?.id && online),
    queryFn: async () => (await supabase.from('rdo_versoes').select('numero,motivo,criado_em').eq('rdo_id', rdoQ.data!.rdo!.id).order('numero', { ascending: false })).data ?? [],
  });

  const o = obras.data?.find((x) => x.id === obra);
  if (!o || rdoQ.isLoading || areas.isLoading) return <Carregando texto={t('app.carregando')} />;
  const rdo = rdoQ.data?.rdo ?? null;
  const rdoAreas = rdoQ.data?.areas ?? [];
  const pode = (p: string) => podeNaArea(contexto, orgAtual, obra, null, p);
  const verGeral = podeVerGeral(contexto, orgAtual, obra);
  // Fiscal vê só as áreas em que atua; quem vê o geral, todas
  const ativas = (areas.data ?? []).filter((a) => a.ativa && (verGeral || podeNaArea(contexto, orgAtual, obra, a.id, 'registro.ver')));
  const situacao = (id: string) => rdoAreas.find((x) => x.area_id === id) ?? { status: 'nao_iniciado' as const, sem_ocorrencia: false };
  const prog = progressoAreas(ativas.map((a) => ({ ...situacao(a.id), id: a.id })));
  const pendentes = ativas.filter((a) => prog.pendentes.some((p) => p.id === a.id));
  const semAtividade = (id: string) => { const x = situacao(id); return x.status === 'nao_iniciado' && !x.sem_ocorrencia; };

  async function executar() {
    if (!rdo) return;
    setErro('');
    if (acao === 'consolidar' && (pendentes.length > 0 || prog.aprovadas === 0) && !texto.trim()) return setErro(t('rdo.justificativaObrigatoria'));
    if (acao === 'reabrir' && !texto.trim()) return setErro(t('rdo.motivoObrigatorio'));
    setOcupado(true);
    const r = acao === 'consolidar' ? await supabase.rpc('consolidar_rdo', { p_rdo: rdo.id, p_justificativa: texto.trim() || null })
      : acao === 'fechar' ? await supabase.rpc('fechar_rdo', { p_rdo: rdo.id })
      : await supabase.rpc('reabrir_rdo', { p_rdo: rdo.id, p_motivo: texto.trim() });
    setOcupado(false);
    if (r.error) return setErro(mensagemDeErro(r.error));
    setAviso(t(`rdo.feito.${acao}`)); setAcao(null); setTexto('');
    await qc.invalidateQueries({ queryKey: ['rdo', obra, data] });
    await qc.invalidateQueries({ queryKey: ['versoes'] });
  }

  async function salvarComentarios() {
    if (!rdo || !coment) return;
    setErro(''); setOcupado(true);
    const r = await supabase.rpc('salvar_comentarios_rdo', { p_rdo: rdo.id, p_contratada: coment.contratada, p_contratante: coment.contratante });
    setOcupado(false);
    if (r.error) return setErro(mensagemDeErro(r.error));
    setComent(null); setAviso(t('app.salvo'));
    await qc.invalidateQueries({ queryKey: ['rdo', obra, data] });
  }

  async function relatorio(tipo: 'pdf' | 'whatsapp') {
    if (!rdo) return;
    setErro(''); setOcupado(true);
    try {
      if (tipo === 'pdf') await baixarPdfRdo(rdo.id, i18n.language);
      else await compartilharResumoRdo(rdo.id, i18n.language);
    } catch (e) { setErro(mensagemDeErro(e)); }
    setOcupado(false);
  }

  return (
    <div className="space-y-4">
      <Link to="/rdos" className="inline-flex items-center gap-1 text-sm text-marinho"><ArrowLeft className="h-4 w-4" /> {t('rdo.titulo')}</Link>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-marinho">{rdo ? numeroRdo(o.codigo, rdo.numero) : o.codigo}</h1>
          <p className="text-sm text-slate-600">{o.nome} · {dataBr(data, i18n.language)}</p>
        </div>
        <Selo cor={rdo ? corStatusRdo[rdo.status] : 'cinza'}>
          {rdo ? t(`rdo.status.${rdo.status}`) : t('rdo.naoAberto')}{rdo?.parcial ? ` · ${t('rdo.parcial')}` : ''}
        </Selo>
      </div>
      {!rdo && <Aviso>{t('rdo.explicaAbertura')}</Aviso>}
      {rdo?.justificativa && <Aviso>{t('rdo.justificativa')}: {rdo.justificativa}</Aviso>}
      {aviso && <Aviso tipo="sucesso">{aviso}</Aviso>}
      {erro && !acao && <Aviso tipo="erro">{erro}</Aviso>}

      {!verGeral && <Aviso>{t('ind.dicaPainel')}</Aviso>}
      <Cartao titulo={verGeral ? t('rdo.areas') : t('rdo.minhasAreas')} acao={<span className="text-sm text-slate-500" data-testid="progresso">
        {prog.comAtividade ? t('rdo.progresso', { n: prog.aprovadas, total: prog.comAtividade }) : t('rdo.nenhumaAtividade')}</span>}>
        <ul className="grid gap-2 sm:grid-cols-2">
          {ativas.map((a) => {
            const ra = rdoAreas.find((x) => x.area_id === a.id);
            const st = ra?.status ?? 'nao_iniciado';
            const nLocal = locais.filter((r) => r.area_id === a.id && r.status !== 'sincronizado' && !r.excluir).length;
            return (
              <li key={a.id} className="flex items-stretch gap-1">
                <Link to={`/rdo/${obra}/${data}/area/${a.id}`} data-testid={`area-${a.chave}`}
                  className="flex min-w-0 flex-1 items-center justify-between gap-2 rounded-lg bg-fundo p-3 ring-1 ring-transparent hover:ring-marinho/30">
                  <div className="min-w-0">
                    <div className="truncate font-semibold text-marinho">{textoI18n(a.nome_i18n, i18n.language)}</div>
                    <div className="mt-1 flex flex-wrap gap-1">
                      {semAtividade(a.id) ? <Selo>{t('rel.semAtividade')}</Selo> : <Selo cor={corStatusArea[st]}>{t(`area.status.${st}`)}</Selo>}
                      {ra?.sem_ocorrencia && <Selo>{t('area.semOcorrencia')}</Selo>}
                      {nLocal > 0 && <Selo cor="amarelo">{t('sync.naFilaN', { count: nLocal })}</Selo>}
                    </div>
                  </div>
                  <ChevronRight className="h-4 w-4 shrink-0 text-slate-400" aria-hidden />
                </Link>
                {(!rdo || rdo.status === 'em_preenchimento') && podeNaArea(contexto, orgAtual, obra, a.id, 'registro.preencher') && (
                  <Link to={(() => {
                    const fs = (formularios.data ?? []).filter((x) => x.area_id === a.id && x.ativo && x.versao);
                    return fs.length === 1 ? `/rdo/${obra}/${data}/area/${a.id}/registro/${novoId()}?f=${fs[0]!.id}` : `/rdo/${obra}/${data}/area/${a.id}?novo=1`;
                  })()} aria-label={t('rdo.novoNaArea', { area: textoI18n(a.nome_i18n, i18n.language) })}
                    title={t('rdo.novoNaArea', { area: textoI18n(a.nome_i18n, i18n.language) })}
                    className="flex w-12 shrink-0 items-center justify-center rounded-lg bg-verde text-white hover:bg-verde/90">
                    <Plus className="h-5 w-5" aria-hidden />
                  </Link>
                )}
              </li>
            );
          })}
        </ul>
      </Cartao>

      {orgAtual && contexto.usuario && (pode('registro.preencher') || verGeral) && (
        <EfetivoDia org={orgAtual} obra={obra} data={data} eu={contexto.usuario.id} verGeral={verGeral}
          editavel={pode('registro.preencher') && (!rdo || rdo.status === 'em_preenchimento')} />
      )}

      {rdo && (verGeral || pode('rdo.consolidar')) && (
        <Cartao titulo={t('coment.titulo')} acao={rdo.status === 'em_preenchimento' && !coment && (
          <Botao variante="secundario" onClick={() => setComent({ contratada: rdo.comentario_contratada ?? '', contratante: rdo.comentario_contratante ?? '' })}>{t('app.editar')}</Botao>)}>
          {!coment ? (
            <dl className="space-y-2 text-sm" data-testid="comentarios-rdo">
              <div><dt className="text-xs font-semibold uppercase text-slate-500">{t('coment.contratada')}</dt><dd className="whitespace-pre-wrap">{rdo.comentario_contratada || '-'}</dd></div>
              <div><dt className="text-xs font-semibold uppercase text-slate-500">{t('coment.contratante')}</dt><dd className="whitespace-pre-wrap">{rdo.comentario_contratante || '-'}</dd></div>
            </dl>
          ) : (
            <div className="space-y-3">
              <AreaTexto rotulo={t('coment.contratada')} maxLength={3000} value={coment.contratada} onChange={(e) => setComent({ ...coment, contratada: e.target.value })} />
              <AreaTexto rotulo={t('coment.contratante')} maxLength={3000} value={coment.contratante} onChange={(e) => setComent({ ...coment, contratante: e.target.value })} />
              <div className="flex gap-2">
                <Botao carregando={ocupado} disabled={!online} onClick={() => void salvarComentarios()}>{t('app.salvar')}</Botao>
                <Botao variante="secundario" onClick={() => setComent(null)}>{t('app.cancelar')}</Botao>
              </div>
            </div>
          )}
        </Cartao>
      )}

      {rdo && (verGeral || pode('rdo.consolidar') || pode('rdo.fechar') || pode('rdo.reabrir')) && (
        <Cartao titulo={t('rdo.geral')}>
          <div className="flex flex-wrap gap-2">
            {rdo.status === 'em_preenchimento' && pode('rdo.consolidar') && (
              <Botao icone={<Layers className="h-4 w-4" />} disabled={!online} onClick={() => { setAcao('consolidar'); setErro(''); }}>{t('rdo.consolidar')}</Botao>)}
            {rdo.status === 'consolidado' && pode('rdo.fechar') && (
              <Botao icone={<Lock className="h-4 w-4" />} disabled={!online} onClick={() => { setAcao('fechar'); setErro(''); }}>{t('rdo.fechar')}</Botao>)}
            {rdo.status !== 'em_preenchimento' && pode('rdo.reabrir') && (
              <Botao variante="secundario" icone={<RotateCcw className="h-4 w-4" />} disabled={!online} onClick={() => { setAcao('reabrir'); setErro(''); }}>{t('rdo.reabrir')}</Botao>)}
            {verGeral && pode('relatorio.gerar') && <>
              <Botao variante="secundario" icone={<FileDown className="h-4 w-4" />} disabled={!online} carregando={ocupado && !acao} onClick={() => void relatorio('pdf')}>{t('rel.pdf')}</Botao>
              <Botao variante="secundario" icone={<MessageCircle className="h-4 w-4" />} disabled={!online} onClick={() => void relatorio('whatsapp')}>{t('rel.whatsapp')}</Botao>
            </>}
          </div>
          {!online && <p className="mt-2 text-xs text-slate-500">{t('rdo.precisaInternet')}</p>}
          {(versoes.data?.length ?? 0) > 0 && (
            <div className="mt-4">
              <h3 className="mb-1 text-sm font-semibold text-slate-700">{t('rdo.versoes')}</h3>
              <ul className="space-y-1 text-sm text-slate-600">
                {versoes.data!.map((v) => <li key={v.numero}>v{v.numero} · {new Date(v.criado_em).toLocaleString(i18n.language)} · {v.motivo}</li>)}
              </ul>
            </div>
          )}
        </Cartao>
      )}

      <Modal aberto={acao !== null} titulo={acao ? t(`rdo.${acao}`) : ''} aoFechar={() => setAcao(null)}
        rodape={<>
          <Botao variante="secundario" onClick={() => setAcao(null)}>{t('app.cancelar')}</Botao>
          <Botao carregando={ocupado} onClick={() => void executar()}>{t('app.confirmar')}</Botao>
        </>}>
        {acao === 'consolidar' && (pendentes.length > 0 ? <>
          <Aviso tipo="erro">{t('rdo.pendentesAviso', { areas: pendentes.map((a) => textoI18n(a.nome_i18n, i18n.language)).join(', ') })}</Aviso>
          <AreaTexto rotulo={t('rdo.justificativa')} required value={texto} onChange={(e) => setTexto(e.target.value)} />
        </> : prog.aprovadas === 0 ? <>
          <Aviso tipo="erro">{t('rdo.nenhumaAprovada')}</Aviso>
          <AreaTexto rotulo={t('rdo.justificativa')} required value={texto} onChange={(e) => setTexto(e.target.value)} />
        </> : <p className="text-sm">{t('rdo.consolidarOk', { semAtividade: prog.semAtividade })}</p>)}
        {acao === 'fechar' && <p className="text-sm">{t('rdo.fecharAviso')}</p>}
        {acao === 'reabrir' && <AreaTexto rotulo={t('rdo.motivoReabertura')} required value={texto} onChange={(e) => setTexto(e.target.value)} />}
        {erro && <Aviso tipo="erro">{erro}</Aviso>}
      </Modal>
    </div>
  );
}
