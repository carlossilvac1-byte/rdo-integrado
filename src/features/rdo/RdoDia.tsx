import { useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, Check, CloudOff, CloudUpload, Save } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { Secao } from '@/components/Secao';
import { Aviso, Botao, Carregando, Selo } from '@/components/ui';
import { CompartilharModal, type Envio } from '@/features/relatorios/CompartilharModal';
import { entradaDocumento, precarregarPdf, textos } from '@/features/relatorios/compartilhar';
import { informativoRegistro } from '@/features/relatorios/modelo';
import { montarModelo } from '@/features/relatorios/montar';
import { useOnline } from '@/hooks/useOnline';
import { dataBr, hojeIso, numeroRdo } from '@/lib/dados';
import { mensagemDeErro } from '@/lib/erros';
import type { RegistroDia } from '@/lib/dia';
import { duplicarNucleo, faltasNucleo } from '@/lib/nucleo';
import { useSync } from '@/offline/sync';
import { AtividadeEditor, type Rascunho } from './AtividadeEditor';
import { OcorrenciaRapida } from './OcorrenciaRapida';
import { SecaoAtividades } from './SecaoAtividades';
import { SecaoComentarios } from './SecaoComentarios';
import { ConflitoDia, SecaoDia } from './SecaoDia';
import { SecaoEfetivo } from './SecaoEfetivo';
import { SecaoFinalizar } from './SecaoFinalizar';
import { SecaoOcorrencias } from './SecaoOcorrencias';
import { sincronizarAgora } from './sincronizarAgora';
import { corStatusRdo } from './status';
import { useRdoCompleto, type RdoCompleto } from './useRdoCompleto';

type IdSecao = 'dia' | 'efetivo' | 'atividades' | 'ocorrencias' | 'comentarios' | 'finalizar';

export default function RdoDia() {
  const { obra = '', data = '' } = useParams();
  const { t } = useTranslation();
  const rc = useRdoCompleto(obra, data);
  if (rc.carregando) return <Carregando texto={t('app.carregando')} />;
  if (!rc.obra || !/^\d{4}-\d{2}-\d{2}$/.test(data)) return <Aviso tipo="erro">{t('dia.semObra')}</Aviso>;
  return <Conteudo key={`${obra}|${data}`} rc={rc} />;
}

/** "Salvo no aparelho" x "Tudo enviado": a pessoa sempre sabe onde o preenchimento está. */
function BarraSalvar({ rc }: { rc: RdoCompleto }) {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const online = useOnline();
  const sync = useSync();
  const [salvando, setSalvando] = useState(false);
  const pendente = sync.pendentes > 0 || rc.registros.some((r) => r.local && r.local.status !== 'sincronizado') || Boolean(rc.diaLocal && rc.diaLocal.status !== 'sincronizado') || Boolean(rc.efLocal && rc.efLocal.status !== 'sincronizado')
    || rc.ocorrencias.some((o) => o.local && o.local.status !== 'sincronizado');
  const [I, texto, cor] = !online ? [CloudOff, t(pendente ? 'dia.salvoOffline' : 'dia.offline'), 'text-amber-700'] as const
    : pendente ? [CloudUpload, t('dia.salvoEnviando'), 'text-amber-700'] as const : [Check, t('dia.tudoSalvo'), 'text-green-700'] as const;
  return (
    <div className="sticky top-14 z-20 -mx-4 flex items-center justify-between gap-2 border-b border-slate-200 bg-fundo/95 px-4 py-2 backdrop-blur md:mx-0 md:rounded-lg md:border">
      <span className={`flex min-w-0 items-center gap-2 text-sm font-medium ${cor}`} role="status" data-testid="estado-salvamento"><I className="h-4 w-4 shrink-0" aria-hidden /><span className="truncate">{texto}</span></span>
      <Botao variante="secundario" icone={<Save className="h-4 w-4" />} carregando={salvando} onClick={() => { setSalvando(true); void sincronizarAgora(qc).finally(() => setSalvando(false)); }}>{t('app.salvar')}</Botao>
    </div>
  );
}

function Conteudo({ rc }: { rc: RdoCompleto }) {
  const { t, i18n } = useTranslation();
  const lng = i18n.language;
  const [qs] = useSearchParams();
  const futuro = rc.data > hojeIso();
  const editavel = rc.editavel && !futuro && rc.areasPreencher.length > 0;
  const validas = rc.ocorrencias.filter((o) => o.status !== 'cancelada');
  const nMao = rc.efetivo.filter((x) => x.categoria !== 'equipamento').reduce((s, x) => s + x.quantidade, 0);
  const nEq = rc.efetivo.filter((x) => x.categoria === 'equipamento').reduce((s, x) => s + x.quantidade, 0);
  const incompletas = rc.registros.filter((r) => r.nucleo && faltasNucleo(r.nucleo, rc.atividades.find((a) => a.id === r.nucleo!.atividade_id), r.area_id).length).length;
  const nAtividades = rc.registros.length + rc.producaoAntiga.length;
  const v = rc.dia;
  const clima = [v.clima_manha, v.clima_tarde].filter(Boolean).map((c) => t(`cond.clima.${String(c)}`)).join(' / ');
  const climaOk = Boolean(v.clima_manha && v.clima_tarde && v.condicao);
  const minhas = rc.areasPreencher.length ? rc.areasPreencher : rc.areasVisiveis;
  const ocInformadas = minhas.filter((a) => validas.some((o) => o.area_id === a.id) || v[`sem_ocorrencia:${a.id}`] === true).length;
  const enviadas = minhas.filter((a) => ['pendente_validacao', 'revisado', 'aprovado'].includes(rc.rdoAreas.find((x) => x.area_id === a.id)?.status ?? '')).length;
  const comentou = Boolean(v.observacoes_gerais || Object.keys(v).some((k) => k.startsWith('comentario') && v[k]));

  const [abertas, setAbertas] = useState<Set<IdSecao>>(() => new Set(editavel && !climaOk ? ['dia'] : ['atividades']));
  const alternar = (id: IdSecao) => setAbertas((x) => { const n = new Set(x); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const [rascunho, setRascunho] = useState<Rascunho | null>(null);
  const [ocNova, setOcNova] = useState(false);
  const [envio, setEnvio] = useState<Envio | null>(null);
  const [erro, setErro] = useState('');
  useEffect(() => { precarregarPdf(); }, []);

  const chaveUltima = `rdo-ultima-area:${rc.obraId}`;
  function areaInicial(preferida?: string) {
    let guardada: string | null = null;
    try { guardada = localStorage.getItem(chaveUltima); } catch { /* sem armazenamento */ }
    return [preferida, qs.get('area'), guardada].find((a) => a && rc.areasPreencher.some((x) => x.id === a)) ?? rc.areasPreencher[0]!.id;
  }
  function nova(area?: string, trecho?: string) {
    const a = areaInicial(area);
    try { localStorage.setItem(chaveUltima, a); } catch { /* sem armazenamento */ }
    setRascunho({ id: crypto.randomUUID(), area: a, dados: {}, nucleo: { trecho_id: trecho ?? (rc.trechos.length === 1 ? rc.trechos[0]!.id : undefined) } });
  }
  const abrir = (r: RegistroDia) => setRascunho({ id: r.id, area: r.area_id, dados: r.dados, nucleo: r.nucleo ?? {}, atual: r });
  const duplicar = (r: RegistroDia) => setRascunho({ id: crypto.randomUUID(), area: r.area_id, dados: {}, nucleo: duplicarNucleo(r.nucleo!) });
  async function compartilhar(r: RegistroDia) {
    setErro('');
    try {
      const tx = textos(lng);
      const m = montarModelo(await entradaDocumento(rc, lng), { area: r.area_id }, tx);
      const reg = m.areas[0]?.registros.find((x) => x.id === r.id);
      if (reg) setEnvio({ titulo: `${reg.formulario} - ${m.data}`, texto: informativoRegistro(m, reg, tx), fotos: reg.fotos.map((f) => f.path) });
    } catch (e) { setErro(mensagemDeErro(e)); }
  }

  const secao = (id: IdSecao, numero: number, titulo: string, resumo: string, pronto: boolean, conteudo: React.ReactNode) => (
    <Secao id={id} numero={numero} titulo={titulo} resumo={resumo} pronto={pronto} aberta={abertas.has(id)} aoAlternar={() => alternar(id)}>{conteudo}</Secao>
  );
  const NI = t('dia.naoInformado');

  return (
    <div className="space-y-3">
      <Link to="/rdos" className="inline-flex min-h-11 items-center gap-1 text-sm text-marinho"><ArrowLeft className="h-4 w-4" /> {t('rdo.titulo')}</Link>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-2xl font-bold text-marinho">{rc.rdo ? numeroRdo(rc.obra!.codigo, rc.rdo.numero) : rc.obra!.codigo}</h1>
          <p className="text-sm text-slate-600">{rc.obra!.nome} · {dataBr(rc.data, lng)}</p>
        </div>
        <Selo cor={rc.rdo ? corStatusRdo[rc.rdo.status] : 'cinza'}>{rc.rdo ? t(`rdo.status.${rc.rdo.status}`) : t('dia.novo')}{rc.rdo?.parcial ? ` · ${t('rdo.parcial')}` : ''}</Selo>
      </div>
      {futuro && <Aviso tipo="erro">{t('dia.futuro')}</Aviso>}
      {!rc.editavel && <Aviso>{t('dia.fechado')}</Aviso>}
      {rc.rdo?.justificativa && <Aviso>{t('rdo.justificativa')}: {rc.rdo.justificativa}</Aviso>}
      {erro && <Aviso tipo="erro">{erro}</Aviso>}
      {editavel && <BarraSalvar rc={rc} />}
      <ConflitoDia rc={rc} />

      {secao('dia', 1, t('dia.sec.dia'), climaOk ? [clima, t(`cond.condicaoOp.${String(v.condicao)}`)].join(' · ') : clima || NI, climaOk, <SecaoDia rc={rc} editavel={editavel} />)}
      {secao('efetivo', 2, t('dia.sec.efetivo'), rc.efetivo.length ? t('dia.resumoEfetivo', { pessoas: nMao, equipamentos: nEq }) : NI, rc.efetivo.length > 0, <SecaoEfetivo rc={rc} editavel={editavel} />)}
      {secao('atividades', 3, t('dia.sec.atividades'), nAtividades ? [t('dia.nAtividades', { count: nAtividades }), incompletas ? t('dia.nIncompletas', { count: incompletas }) : ''].filter(Boolean).join(' · ') : NI, nAtividades > 0 && !incompletas,
        <SecaoAtividades rc={rc} editavel={editavel} aoNova={() => nova()} aoAbrir={abrir} aoDuplicar={duplicar} aoCompartilhar={(r) => void compartilhar(r)} />)}
      {secao('ocorrencias', 4, t('dia.sec.ocorrencias'), validas.length ? t('dia.nOcorrencias', { count: validas.length }) : ocInformadas === minhas.length ? t('dia.semOcorrencia') : ocInformadas ? t('dia.parte', { n: ocInformadas, total: minhas.length }) : NI, ocInformadas === minhas.length,
        <SecaoOcorrencias rc={rc} editavel={editavel} aoNova={() => setOcNova(true)} />)}
      {secao('comentarios', 5, t('dia.sec.comentarios'), comentou ? t('dia.preenchido') : t('dia.opcional'), comentou, <SecaoComentarios rc={rc} editavel={editavel} />)}
      {secao('finalizar', 6, t('dia.sec.finalizar'), t('dia.resumoEnvio', { n: enviadas, total: minhas.length }), enviadas > 0 && enviadas === minhas.length, <SecaoFinalizar rc={rc} aoAbrir={abrir} />)}

      {rascunho && <AtividadeEditor key={rascunho.id} rc={rc} rascunho={rascunho} editavel={editavel && rc.pode('registro.preencher', rascunho.area)} aoFechar={() => setRascunho(null)} aoOutra={(a, b) => nova(a, b)} />}
      {ocNova && <OcorrenciaRapida rc={rc} aoFechar={() => setOcNova(false)} />}
      <CompartilharModal envio={envio} aoFechar={() => setEnvio(null)} />
    </div>
  );
}
