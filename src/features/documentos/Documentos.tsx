import { ChevronLeft, ChevronRight, Download, Eye, FileText, MessageCircle, Share2 } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useSearchParams } from 'react-router-dom';
import { Folha } from '@/components/Folha';
import { Aviso, Botao, Campo, Carregando, Cartao, Selecao, Selo } from '@/components/ui';
import { useCadastros } from '@/features/rdo/hooks';
import { corStatusArea, corStatusRdo } from '@/features/rdo/status';
import { useRdoCompleto } from '@/features/rdo/useRdoCompleto';
import { CompartilharModal, type Envio } from '@/features/relatorios/CompartilharModal';
import { baixarArquivo, compartilharArquivo, entradaDocumento, gerarDocumento, precarregarPdf, textos, type PdfPronto } from '@/features/relatorios/compartilhar';
import { resumoIndividual, resumoWhatsApp } from '@/features/relatorios/modelo';
import { montarModelo } from '@/features/relatorios/montar';
import { textoI18n } from '@/i18n';
import { hojeIso, numeroRdo } from '@/lib/dados';
import { mensagemDeErro } from '@/lib/erros';

export default function Documentos() {
  const { t } = useTranslation();
  const [qs, setQs] = useSearchParams();
  const { obras } = useCadastros();
  const lista = (obras.data ?? []).filter((o) => o.status === 'ativa' || o.id === qs.get('obra'));
  const obra = qs.get('obra') || lista[0]?.id || '';
  const data = qs.get('data') || hojeIso();
  const mudar = (p: Record<string, string>) => setQs({ obra, data, ...p }, { replace: true });
  useEffect(() => { precarregarPdf(); }, []);
  if (obras.isLoading) return <Carregando texto={t('app.carregando')} />;
  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-bold text-marinho">{t('doc.titulo')}</h1>
      <Cartao>
        <div className="grid gap-3 sm:grid-cols-2">
          <Selecao rotulo={t('rdo.obra')} value={obra} onChange={(e) => mudar({ obra: e.target.value })}>{lista.map((o) => <option key={o.id} value={o.id}>{o.codigo} — {o.nome}</option>)}</Selecao>
          <Campo rotulo={t('rdo.data')} type="date" max={hojeIso()} value={data} onChange={(e) => e.target.value && mudar({ data: e.target.value })} />
        </div>
      </Cartao>
      {obra ? <DoDia key={`${obra}|${data}`} obra={obra} data={data} /> : <Aviso>{t('rdo.semObras')}</Aviso>}
    </div>
  );
}

function DoDia({ obra, data }: { obra: string; data: string }) {
  const { t, i18n } = useTranslation();
  const lng = i18n.language;
  const rc = useRdoCompleto(obra, data);
  const [soMeus, setSoMeus] = useState(false);
  const [previa, setPrevia] = useState<PdfPronto | null>(null);
  const [envio, setEnvio] = useState<Envio | null>(null);
  const [ocupado, setOcupado] = useState('');
  const [erro, setErro] = useState('');
  if (rc.carregando) return <Carregando texto={t('app.carregando')} />;
  const temAlgo = Boolean(rc.rdo) || rc.registros.length > 0 || Object.keys(rc.dia).length > 0 || rc.efetivo.length > 0;
  const podeGeral = rc.verGeral && rc.pode('relatorio.gerar');

  async function fazer(chave: string, area: string | null, acao: 'ver' | 'baixar' | 'whatsapp') {
    setErro(''); setOcupado(`${chave}:${acao}`);
    const alvo = { area, soMeus: Boolean(area && soMeus) };
    try {
      if (acao === 'whatsapp') {
        const tx = textos(lng);
        const m = montarModelo(await entradaDocumento(rc, lng), alvo, tx);
        setEnvio({ titulo: `${m.numero || m.obraCodigo} - ${m.data}`, texto: area ? resumoIndividual(m, tx) : resumoWhatsApp(m, tx), fotos: area ? m.areas.flatMap((a) => a.registros.flatMap((r) => r.fotos.map((f) => f.path))) : [] });
      } else {
        const p = await gerarDocumento(rc, alvo, lng);
        if (acao === 'ver') setPrevia(p); else baixarArquivo(p.arquivo);
      }
    } catch (e) { setErro(mensagemDeErro(e)); }
    setOcupado('');
  }
  const acoes = (chave: string, nome: string, area: string | null) => (
    <div className="flex gap-2">
      <Botao className="flex-1 sm:flex-none" icone={<Eye className="h-4 w-4" />} disabled={Boolean(ocupado)} carregando={ocupado === `${chave}:ver`} aria-label={`${t('doc.visualizar')} ${nome}`} onClick={() => void fazer(chave, area, 'ver')}>{t('doc.visualizar')}</Botao>
      <Botao variante="secundario" icone={<Download className="h-4 w-4" />} disabled={Boolean(ocupado)} carregando={ocupado === `${chave}:baixar`} aria-label={`${t('doc.baixar')} ${nome}`} title={t('doc.baixar')} onClick={() => void fazer(chave, area, 'baixar')} />
      <Botao variante="secundario" icone={<MessageCircle className="h-4 w-4 text-green-700" />} disabled={Boolean(ocupado)} carregando={ocupado === `${chave}:whatsapp`} aria-label={`${t('rel.whatsapp')} ${nome}`} title={t('rel.whatsapp')} onClick={() => void fazer(chave, area, 'whatsapp')} />
    </div>
  );
  return (
    <>
      {!temAlgo && <Aviso>{t('doc.nadaNoDia')} <Link className="font-semibold underline" to={`/rdo/${obra}/${data}`}>{t('doc.abrirRdo')}</Link></Aviso>}
      {erro && <Aviso tipo="erro">{erro}</Aviso>}
      {podeGeral && (
        <Cartao titulo={<span className="flex items-center gap-2"><FileText className="h-5 w-5" aria-hidden />{t('rdo.geral')}{rc.rdo ? ` · ${numeroRdo(rc.obra!.codigo, rc.rdo.numero)}` : ''}</span>}
          acao={rc.rdo && <Selo cor={corStatusRdo[rc.rdo.status]}>{t(`rdo.status.${rc.rdo.status}`)}</Selo>}>
          <p className="mb-3 text-sm text-slate-600">{t('doc.geralExplica')}</p>
          <div data-testid="doc-geral">{acoes('geral', t('rdo.geral'), null)}</div>
        </Cartao>)}
      <Cartao titulo={t('doc.individuais')}>
        <p className="mb-2 text-sm text-slate-600">{t('doc.individuaisExplica')}</p>
        {rc.verGeral && <label className="mb-2 flex min-h-11 items-center gap-2 text-sm"><input type="checkbox" className="h-5 w-5 rounded" checked={soMeus} onChange={(e) => setSoMeus(e.target.checked)} />{t('doc.soMeus')}</label>}
        <ul className="divide-y divide-slate-100">
          {rc.areasVisiveis.map((a) => {
            const n = rc.registros.filter((r) => r.area_id === a.id).length + rc.producaoAntiga.filter((p) => p.area_id === a.id).length;
            const x = rc.rdoAreas.find((y) => y.area_id === a.id);
            const nome = textoI18n(a.nome_i18n, lng);
            return (
              <li key={a.id} className="flex flex-col gap-2 py-3 sm:flex-row sm:items-center sm:justify-between" data-testid={`doc-${a.chave}`}>
                <div><div className="font-semibold text-marinho">{nome}</div>
                  {n ? <span className="flex flex-wrap gap-1"><Selo>{t('dia.nAtividades', { count: n })}</Selo>{x && x.status !== 'nao_iniciado' && <Selo cor={corStatusArea[x.status]}>{t(`area.status.${x.status}`)}</Selo>}</span>
                    : <Selo>{x?.sem_ocorrencia ? t('fin.semAtividadeDeclarada') : t('dia.naoInformado')}</Selo>}</div>
                {acoes(a.chave, nome, a.id)}
              </li>);
          })}
        </ul>
      </Cartao>
      {previa && <Previa pdf={previa} aoFechar={() => setPrevia(null)} />}
      <CompartilharModal envio={envio} aoFechar={() => setEnvio(null)} />
    </>
  );
}

/** Páginas desenhadas pelo próprio app: o iPhone e o app instalado não mostram PDF dentro da página. */
function Previa({ pdf, aoFechar }: { pdf: PdfPronto; aoFechar: () => void }) {
  const { t } = useTranslation();
  const tela = useRef<HTMLCanvasElement>(null);
  const [pagina, setPagina] = useState(1);
  const [aviso, setAviso] = useState('');
  const [falhou, setFalhou] = useState(false);
  useEffect(() => {
    let vivo = true;
    let tarefa: { cancel: () => void } | undefined;
    void (async () => {
      try {
        const { abrirPdf } = await import('./visualizador');
        const doc = await abrirPdf(pdf.arquivo);
        const p = await doc.getPage(pagina);
        if (!vivo || !tela.current) return;
        const base = p.getViewport({ scale: 1 });
        const largura = tela.current.parentElement!.clientWidth;
        const v = p.getViewport({ scale: (largura / base.width) * Math.min(3, Math.max(2, window.devicePixelRatio || 1)) });
        tela.current.width = v.width; tela.current.height = v.height;
        const r = p.render({ canvas: tela.current, viewport: v });
        tarefa = r;
        await r.promise;
        if (vivo && tela.current) tela.current.dataset.pronta = String(pagina);
      } catch (e) { if (vivo && (e as { name?: string })?.name !== 'RenderingCancelledException') setFalhou(true); }
    })();
    return () => { vivo = false; tarefa?.cancel(); };
  }, [pdf, pagina]);
  async function compartilhar() {
    const r = await compartilharArquivo(pdf.arquivo, pdf.titulo);
    if (r === 'baixado') setAviso(t('doc.baixado'));
  }
  return (
    <Folha titulo={pdf.titulo} aoFechar={aoFechar} rodape={<>
      <Botao className="flex-1" icone={<Share2 className="h-4 w-4" />} onClick={() => void compartilhar()}>{t('doc.compartilhar')}</Botao>
      <Botao className="flex-1" variante="secundario" icone={<Download className="h-4 w-4" />} onClick={() => baixarArquivo(pdf.arquivo)}>{t('doc.baixar')}</Botao></>}>
      {aviso && <Aviso tipo="sucesso">{aviso}</Aviso>}
      {pdf.fotosFaltando > 0 && <Aviso tipo="erro">{t('rel.fotosIndisponiveis', { count: pdf.fotosFaltando })}</Aviso>}
      {falhou && <Aviso tipo="erro">{t('doc.previaFalhou')}</Aviso>}
      <div className="overflow-hidden rounded ring-1 ring-slate-300"><canvas ref={tela} className="block w-full" data-testid="previa-pdf" role="img" aria-label={t('rel.pagina', { x: pagina, y: pdf.paginas })} /></div>
      <div className="flex items-center justify-center gap-4">
        <button type="button" aria-label={t('doc.anterior')} disabled={pagina <= 1} onClick={() => setPagina(pagina - 1)} className="flex h-11 w-11 items-center justify-center rounded-lg ring-1 ring-slate-300 disabled:opacity-40"><ChevronLeft className="h-5 w-5" /></button>
        <span className="text-sm">{t('rel.pagina', { x: pagina, y: pdf.paginas })}</span>
        <button type="button" aria-label={t('doc.proxima')} disabled={pagina >= pdf.paginas} onClick={() => setPagina(pagina + 1)} className="flex h-11 w-11 items-center justify-center rounded-lg ring-1 ring-slate-300 disabled:opacity-40"><ChevronRight className="h-5 w-5" /></button>
      </div>
    </Folha>
  );
}
