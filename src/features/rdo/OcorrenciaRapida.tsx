import { useQueryClient } from '@tanstack/react-query';
import { Camera, Images, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Folha } from '@/components/Folha';
import { Miniatura } from '@/components/Miniatura';
import { BuscaSelecao, NumeroAuto, Opcoes, TextoAuto } from '@/components/entradas';
import { Aviso, Botao, Campo, Selecao } from '@/components/ui';
import { useFotosOcorrencia } from '@/features/ocorrencias/hooks';
import { IMPEDIMENTOS_TORRE } from '@/features/relatorios/montar';
import { textoI18n } from '@/i18n';
import { hojeIso } from '@/lib/dados';
import { CATEGORIAS, GRAVIDADES, camposAlterados, novaOcorrencia, validarOcorrencia } from '@/lib/ocorrencias';
import { agoraMs } from '@/lib/tempo';
import { bancoLocal, type OcorrenciaDados } from '@/offline/db';
import { erroDeArquivo, guardarArquivo } from './fotosLocais';
import { agendarSincronizacao } from './sincronizarAgora';
import type { RdoCompleto } from './useRdoCompleto';

const TIPOS = ['ocorrencia', 'impedimento', 'pendencia'] as const;

export function OcorrenciaRapida({ rc, aoFechar }: { rc: RdoCompleto; aoFechar: () => void }) {
  const { t, i18n } = useTranslation();
  const qc = useQueryClient();
  const [id] = useState(() => crypto.randomUUID());
  const [area, setArea] = useState(rc.areasPreencher[0]?.id ?? '');
  const [d, setD] = useState<OcorrenciaDados>(() => novaOcorrencia(rc.data));
  const [erros, setErros] = useState<string[]>([]);
  const [erro, setErro] = useState('');
  const fotos = useFotosOcorrencia(id);
  const set = (p: Partial<OcorrenciaDados>) => setD((x) => ({ ...x, ...p }));

  async function salvar() {
    // Sem título: usa o começo da descrição, para não pedir a mesma coisa duas vezes
    const titulo = d.titulo.trim() || (d.descricao ?? '').trim().split('\n')[0]!.slice(0, 80);
    const dados = { ...d, titulo, impedimento: d.tipo === 'impedimento' ? d.impedimento : null };
    const e = validarOcorrencia(dados, hojeIso(), 0);
    setErros(e);
    if (e.length || !rc.org || !area) return;
    const agora = agoraMs();
    await bancoLocal.ocorrencias.put({ id, org: rc.org, obra_id: rc.obraId, area_id: area, dados, alterados: camposAlterados(dados, null), revisao: 0, status: 'pendente', criado_em: agora, atualizado_em: agora });
    agendarSincronizacao(qc, 300);
    aoFechar();
  }
  async function cancelar() {
    await bancoLocal.fotos.where('registro_id').equals(id).delete();
    aoFechar();
  }
  async function adicionar(fs: File[]) {
    setErro('');
    try { for (const f of fs) await guardarArquivo({ registro_id: id, alvo: 'ocorrencia', fase: 'registro', org: rc.org!, obra_id: rc.obraId, campo: 'fotos' }, f, 'fotos'); } catch (e) { setErro(erroDeArquivo(e)); }
  }
  const botaoFoto = (camera: boolean) => (
    <label className="inline-flex min-h-12 flex-1 cursor-pointer items-center justify-center gap-2 rounded-lg px-3 text-sm font-medium text-marinho ring-1 ring-inset ring-slate-300 focus-within:ring-2 focus-within:ring-marinho">
      {camera ? <Camera className="h-5 w-5" aria-hidden /> : <Images className="h-5 w-5" aria-hidden />}{camera ? t('form.tirarFoto') : t('form.galeria')}
      <input type="file" accept="image/*" className="sr-only" data-testid={camera ? 'foto-ocorrencia' : 'galeria-ocorrencia'} {...(camera ? { capture: 'environment' as const } : { multiple: true })}
        onChange={(e) => { const fs = [...(e.target.files ?? [])]; e.target.value = ''; void adicionar(fs); }} />
    </label>
  );

  return (
    <Folha titulo={t('dia.novaOcorrencia')} aoFechar={() => void cancelar()} rodape={<><Botao variante="secundario" onClick={() => void cancelar()}>{t('app.cancelar')}</Botao><Botao className="flex-1" onClick={() => void salvar()}>{t('dia.salvarOcorrencia')}</Botao></>}>
      <Opcoes rotulo={t('oc.campo.tipo')} obrigatorio valor={d.tipo} aoMudar={(x) => x && set({ tipo: x, categoria: x === 'impedimento' ? 'interferencia' : d.categoria })} opcoes={TIPOS.map((x) => ({ valor: x, texto: t(`oc.tipo.${x}`) }))} />
      {rc.areasPreencher.length > 1 && (
        <Selecao rotulo={t('oc.campo.area')} value={area} onChange={(e) => setArea(e.target.value)}>
          {rc.areasPreencher.map((a) => <option key={a.id} value={a.id}>{textoI18n(a.nome_i18n, i18n.language)}</option>)}
        </Selecao>)}
      {d.tipo === 'impedimento' ? (
        <div className="grid gap-4 sm:grid-cols-2">
          <Selecao rotulo={`${t('dia.motivoImpedimento')} *`} value={d.impedimento ?? ''} onChange={(e) => set({ impedimento: e.target.value || null })}>
            <option value="">{t('form.selecione')}</option>
            {IMPEDIMENTOS_TORRE.map((x) => <option key={x} value={x}>{t(`imp.tipo.${x}`)}</option>)}
          </Selecao>
          <NumeroAuto rotulo={t('dia.torresAfetadas')} step={1} max={5000} valor={d.torres_afetadas ?? undefined} aoMudar={(x) => set({ torres_afetadas: x === undefined ? null : Math.min(5000, Math.max(0, Math.trunc(x))) })} />
        </div>
      ) : (
        <Selecao rotulo={t('oc.campo.categoria')} value={d.categoria} onChange={(e) => set({ categoria: e.target.value })}>
          {CATEGORIAS.map((c) => <option key={c} value={c}>{t(`oc.categoria.${c}`)}</option>)}
        </Selecao>
      )}
      <TextoAuto rotulo={`${t('oc.campo.descricao')} *`} linhas={3} max={4000} valor={d.descricao ?? ''} aoMudar={(x) => set({ descricao: x || null })} />
      <Opcoes rotulo={t('oc.campo.gravidade')} obrigatorio valor={d.gravidade} aoMudar={(x) => x && set({ gravidade: x })} opcoes={GRAVIDADES.map((g) => ({ valor: g, texto: t(`oc.gravidade.${g}`) }))} />
      <Opcoes rotulo={t('dia.situacao')} obrigatorio valor={d.status === 'em_andamento' ? 'em_andamento' : 'aberta'} aoMudar={(x) => x && set({ status: x })} opcoes={(['aberta', 'em_andamento'] as const).map((x) => ({ valor: x, texto: t(`oc.status.${x}`) }))} />
      <BuscaSelecao rotulo={t('atv.torre')} itens={rc.estruturas.map((e) => ({ id: e.id, texto: e.numero, detalhe: e.tipo ?? undefined }))} valor={d.estrutura_id ?? undefined} aoEscolher={(x) => set({ estrutura_id: x ?? null })} placeholder={t('atv.buscarTorre')} />
      <div className="grid gap-4 sm:grid-cols-2">
        <TextoAuto rotulo={t('atv.frente')} max={200} valor={d.frente ?? ''} aoMudar={(x) => set({ frente: x || null })} />
        <TextoAuto rotulo={t('oc.campo.responsavel')} max={120} valor={d.responsavel_nome ?? ''} aoMudar={(x) => set({ responsavel_nome: x || null })} />
        <Campo rotulo={t('oc.campo.prazo')} type="date" min={d.data_ocorrencia} value={d.prazo ?? ''} onChange={(e) => set({ prazo: e.target.value || null })} />
      </div>
      <div className="space-y-2">
        <span className="block text-sm font-medium text-slate-700">{t('oc.fotos')}</span>
        {fotos.length > 0 && (
          <ul className="grid grid-cols-4 gap-2">{fotos.map((f) => (
            <li key={f.id} className="relative overflow-hidden rounded-lg bg-slate-100"><Miniatura bytes={f.bytes} mime={f.mime} />
              <button type="button" aria-label={t('form.removerArquivo')} onClick={() => void bancoLocal.fotos.delete(f.id)} className="absolute right-1 top-1 rounded-full bg-white/90 p-1 text-red-600 shadow"><Trash2 className="h-4 w-4" /></button></li>))}</ul>)}
        <div className="flex gap-2">{botaoFoto(true)}{botaoFoto(false)}</div>
      </div>
      {erro && <Aviso tipo="erro">{erro}</Aviso>}
      {erros.length > 0 && <Aviso tipo="erro">{erros.map((k) => t(k)).join(' ')}</Aviso>}
    </Folha>
  );
}
