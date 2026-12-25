import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ChevronDown, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Folha } from '@/components/Folha';
import { BuscaSelecao, NumeroAuto, Opcoes, TextoAuto } from '@/components/entradas';
import { Aviso, Botao } from '@/components/ui';
import { textoI18n } from '@/i18n';
import { obterVersao, urlsAssinadas } from '@/lib/dados';
import { gravarAtividade, type RegistroDia } from '@/lib/dia';
import { mensagemDeErro } from '@/lib/erros';
import { ehAnexo, limparOcultos, validar, type Campo, type Dados } from '@/lib/esquema';
import { SITUACOES, UNIDADES, atividadesDoBloco, faltasNucleo, limparNucleo } from '@/lib/nucleo';
import { supabase } from '@/lib/supabase';
import { bancoLocal, type Nucleo } from '@/offline/db';
import { erroDeArquivo, guardarArquivo } from './fotosLocais';
import { RenderizadorFormulario, type ArquivoExibido } from './RenderizadorFormulario';
import { agendarSincronizacao } from './sincronizarAgora';
import type { RdoCompleto } from './useRdoCompleto';

export interface Rascunho { id: string; area: string; dados: Dados; nucleo: Nucleo; atual?: RegistroDia }
interface Props { rc: RdoCompleto; rascunho: Rascunho; editavel: boolean; aoFechar: () => void; aoOutra: (area: string, trecho?: string) => void }

/** Uma atividade numa folha só: área, atividade, torre, situação, quantidade e fotos. Cada toque já fica salvo no aparelho. */
export function AtividadeEditor({ rc, rascunho, editavel, aoFechar, aoOutra }: Props) {
  const { t, i18n } = useTranslation();
  const lng = i18n.language;
  const qc = useQueryClient();
  const { id } = rascunho;
  const [area, setArea] = useState(rascunho.area);
  const [n, setN] = useState<Nucleo>(rascunho.nucleo);
  const [dados, setDados] = useState<Dados>(rascunho.dados);
  const [mais, setMais] = useState(false);
  const [erro, setErro] = useState('');
  const [mostrarFaltas, setMostrarFaltas] = useState(false);
  const [excluindo, setExcluindo] = useState(false);

  const vivo = rc.registros.find((r) => r.id === id) ?? rascunho.atual;
  const local = vivo?.local;
  const formAtual = rc.formularios.find((f) => f.area_id === area && f.uso === 'atividade' && f.ativo && f.versao);
  const versaoId = vivo?.versao && vivo.area_id === area ? vivo.versao : formAtual?.versao?.id;
  const versaoQ = useQuery({ queryKey: ['versao', versaoId], queryFn: () => obterVersao(versaoId!), enabled: Boolean(versaoId) });
  const esquema = formAtual?.versao?.id === versaoId ? formAtual?.versao?.esquema : versaoQ.data?.esquema;
  const oculto = (k: string) => rc.config.campos_ocultos.includes(k);

  const trecho = rc.trechos.find((x) => x.id === n.trecho_id);
  const catalogo = atividadesDoBloco(rc.atividades, trecho?.catalogo, rc.obra?.catalogo);
  const itens = [...catalogo.filter((a) => a.area_id === area), ...catalogo.filter((a) => a.area_id !== area)];
  const atividade = rc.atividades.find((a) => a.id === n.atividade_id);
  const textoAtividade = (a: (typeof itens)[number]) => ({ id: a.id, texto: `${a.codigo ? `${a.codigo} ` : ''}${textoI18n(a.nome_i18n, lng)}`, grupo: a.grupo || t('atv.semGrupo'), detalhe: a.unidade });
  const opcoesAtividade = [...itens, ...(atividade && !itens.includes(atividade) ? [atividade] : [])].map(textoAtividade);

  const fotosLocais = rc.fotos.filter((f) => f.registro_id === id && f.alvo !== 'ocorrencia');
  const anexos = rc.anexos.filter((a) => a.registro_id === id && !fotosLocais.some((f) => f.id === a.id));
  const urls = useQuery({ queryKey: ['urls', anexos.map((a) => a.id).join()], enabled: anexos.length > 0,
    queryFn: () => urlsAssinadas(anexos.filter((a) => a.mime.startsWith('image/')).map((a) => a.storage_path)) });
  const arquivos: Record<string, ArquivoExibido[]> = {};
  for (const a of anexos) (arquivos[a.campo_chave] ??= []).push({ id: a.id, mime: a.mime, url: urls.data?.[a.storage_path] });
  for (const f of fotosLocais) (arquivos[f.campo] ??= []).push({ id: f.id, mime: f.mime, bytes: f.bytes, pendente: true });
  const contagem = Object.fromEntries(Object.entries(arquivos).map(([k, v]) => [k, v.length]));

  const faltas = faltasNucleo(n, atividade, area).map((k) => t(`atv.falta.${k}`));
  const errosForm = esquema ? validar(esquema, dados, contagem) : [];
  const errosCampos = Object.fromEntries(errosForm.map((x) => [x.chave, t(`form.erro.${x.mensagem.split(':')[0]}`, { n: x.mensagem.split(':')[1] })]));
  const existe = Boolean(vivo);
  const areaTravada = (vivo?.revisao ?? 0) > 0 || (local?.revisao ?? 0) > 0 || Boolean(local?.op_id);

  const base = (a = area, versao = versaoId) => ({ id, org: rc.org!, obra_id: rc.obraId, data: rc.data, area_id: a, formulario_versao_id: versao!, revisao: vivo?.revisao ?? 0 });
  async function persistir(nucleo: Nucleo, d: Dados, b = base()) {
    if (!rc.org || !b.formulario_versao_id) return;
    try {
      await gravarAtividade(b, { nucleo: limparNucleo(nucleo), dados: esquema ? limparOcultos(esquema, d) : d });
      agendarSincronizacao(qc);
    } catch (e) { setErro(mensagemDeErro(e)); }
  }
  const mudar = (p: Partial<Nucleo>) => { const novo = { ...n, ...p }; setN(novo); void persistir(novo, dados); };
  const mudarDados = (d: Dados) => { setDados(d); void persistir(n, d); };

  function trocarArea(a: string | undefined) {
    if (!a || a === area) return;
    const f = rc.formularios.find((x) => x.area_id === a && x.uso === 'atividade' && x.ativo && x.versao);
    setArea(a); setDados({});
    if (existe && f?.versao) void persistir(n, {}, base(a, f.versao.id));
  }
  function escolherAtividade(aid: string | undefined) {
    const a = rc.atividades.find((x) => x.id === aid);
    // Por torre conta uma vez, quando concluída: quantidade 1 já preenchida
    mudar({ atividade_id: aid, atividade_texto: undefined, unidade: a?.unidade ?? n.unidade });
  }
  async function adicionar(c: Campo, arquivo: File) {
    setErro('');
    try {
      if (!(await bancoLocal.registros.get(id))) await persistir(n, dados);   // a foto precisa de dono no aparelho
      await guardarArquivo({ registro_id: id, org: rc.org!, obra_id: rc.obraId, campo: c.chave }, arquivo, c.tipo as 'fotos' | 'documentos');
      agendarSincronizacao(qc);
    } catch (e) { setErro(erroDeArquivo(e)); }
  }
  async function remover(_c: Campo, aid: string) {
    if (fotosLocais.some((f) => f.id === aid)) return void bancoLocal.fotos.delete(aid);
    if (!navigator.onLine) return setErro(t('registro.removerOnline'));
    const r = await supabase.rpc('excluir_anexo', { p_id: aid });
    if (r.error) return setErro(mensagemDeErro(r.error));
    await qc.invalidateQueries({ queryKey: ['registros_rdo'] });
  }
  async function excluir() {
    if (existe && versaoId) await gravarAtividade(base(), { nucleo: limparNucleo(n), dados }, true);
    agendarSincronizacao(qc, 0);
    aoFechar();
  }
  async function resolver(meu: boolean) {
    if (!local?.servidor) return;
    if (meu) await bancoLocal.registros.update(id, { status: 'pendente', revisao: local.servidor.revisao, servidor: undefined, erro: undefined });
    else { setN(local.servidor.nucleo ?? {}); setDados(local.servidor.dados); await bancoLocal.registros.delete(id); }
    agendarSincronizacao(qc, 0);
  }
  function concluir(outra: boolean) {
    if (!editavel) return aoFechar();
    if ((faltas.length || errosForm.length) && !mostrarFaltas) { setMostrarFaltas(true); return; }
    agendarSincronizacao(qc, 300);
    if (outra) aoOutra(area, n.trecho_id); else aoFechar();
  }

  const especificos = esquema && { secoes: esquema.secoes.map((s) => ({ ...s, campos: s.campos.filter((c) => ehAnexo(c.tipo) || c.obrigatorio || !oculto('especificos')) })).filter((s) => s.campos.length) };
  const nomeArea = (a: string) => textoI18n(rc.areasVisiveis.find((x) => x.id === a)?.nome_i18n, lng);
  const porTorre = atividade?.por_estrutura;
  const paralisada = n.situacao === 'paralisada' || n.houve_paralisacao;
  const horas = (v: number | undefined) => (v === undefined ? undefined : Math.min(24, Math.max(0, v)));

  return (
    <Folha titulo={existe ? t('atv.editar') : t('atv.nova')} aoFechar={aoFechar}
      rodape={editavel ? <>
        <Botao className="flex-1" onClick={() => concluir(false)}>{mostrarFaltas && (faltas.length || errosForm.length) ? t('atv.fecharIncompleta') : t('atv.concluir')}</Botao>
        <Botao className="flex-1" variante="secundario" onClick={() => concluir(true)}>{t('atv.concluirOutra')}</Botao>
      </> : <Botao className="flex-1" onClick={aoFechar}>{t('app.fechar')}</Botao>}>
      {local?.status === 'conflito' && (
        <Aviso tipo="erro">
          <p>{t('registro.conflito')}</p>
          <div className="mt-2 flex flex-wrap gap-2">
            <Botao variante="secundario" onClick={() => void resolver(true)}>{t('registro.manterMinha')}</Botao>
            <Botao variante="secundario" onClick={() => void resolver(false)}>{t('registro.usarServidor')}</Botao>
          </div>
        </Aviso>
      )}
      {local?.status === 'erro' && <Aviso tipo="erro">{t('registro.erroEnvio')}: {local.erro}</Aviso>}
      {erro && <Aviso tipo="erro">{erro}</Aviso>}
      {mostrarFaltas && (faltas.length > 0 || errosForm.length > 0) && <Aviso tipo="erro"><span data-testid="faltas-atividade">{t('atv.falta.titulo')} {[...faltas, ...(errosForm.length ? [t('atv.falta.camposArea')] : [])].join(', ')}. {t('atv.falta.salva')}</span></Aviso>}

      {areaTravada || !editavel || rc.areasPreencher.length <= 1
        ? <p className="text-sm font-semibold text-marinho">{nomeArea(area)}</p>
        : <Opcoes rotulo={t('atv.area')} obrigatorio valor={area} aoMudar={trocarArea} opcoes={rc.areasPreencher.map((a) => ({ valor: a.id, texto: textoI18n(a.nome_i18n, lng) }))} />}
      {!formAtual && !vivo && <Aviso tipo="erro">{t('atv.semFormulario')}</Aviso>}
      {rc.trechos.length > 0 && <Opcoes rotulo={t('atv.bloco')} disabled={!editavel} valor={n.trecho_id} aoMudar={(x) => mudar({ trecho_id: x })} opcoes={rc.trechos.map((x) => ({ valor: x.id, texto: x.nome }))} />}
      <BuscaSelecao rotulo={t('atv.atividade')} obrigatorio disabled={!editavel} itens={opcoesAtividade} valor={n.atividade_id} aoEscolher={escolherAtividade} placeholder={t('atv.buscarAtividade')}
        textoLivre={n.atividade_texto} livre={(x) => mudar({ atividade_texto: x.slice(0, 200) || undefined, atividade_id: undefined })} vazio={t('atv.digiteAtividade')} />
      <BuscaSelecao rotulo={t('atv.torre')} obrigatorio={Boolean(porTorre && atividade?.area_id === area)} disabled={!editavel} valor={n.estrutura_id} aoEscolher={(x) => mudar({ estrutura_id: x })} placeholder={t('atv.buscarTorre')}
        itens={rc.estruturas.map((e) => ({ id: e.id, texto: e.numero, detalhe: e.tipo ?? undefined }))} vazio={rc.estruturas.length ? undefined : t('prod.semTorres')} />
      <Opcoes rotulo={t('atv.situacao')} obrigatorio disabled={!editavel} valor={n.situacao} aoMudar={(x) => mudar({ situacao: x })} opcoes={SITUACOES.map((s) => ({ valor: s, texto: t(`atv.sit.${s}`) }))} />
      {porTorre && atividade?.area_id === area
        ? <p className="text-xs text-slate-500">{t('atv.porTorreExplica')}</p>
        : <NumeroAuto rotulo={t('atv.quantidade')} disabled={!editavel} obrigatorio={Boolean(atividade && atividade.area_id === area && n.situacao && n.situacao !== 'paralisada')} valor={n.quantidade_executada} aoMudar={(x) => mudar({ quantidade_executada: x, unidade: atividade?.unidade ?? n.unidade ?? 'un' })}
          sufixo={atividade ? <span className="shrink-0 text-sm font-medium text-slate-600">{atividade.unidade}</span> : (
            <select aria-label={t('atv.unidade')} disabled={!editavel} value={n.unidade ?? 'un'} onChange={(e) => mudar({ unidade: e.target.value })} className="rounded-lg border-0 bg-white py-2.5 pl-3 pr-8 text-base ring-1 ring-inset ring-slate-300 sm:text-sm">
              {UNIDADES.map((u) => <option key={u} value={u}>{u}</option>)}
            </select>)} />}
      {paralisada && <TextoAuto rotulo={`${t('atv.motivo')} *`} linhas={2} disabled={!editavel} valor={n.motivo_paralisacao} aoMudar={(x) => mudar({ motivo_paralisacao: x })} />}
      {!oculto('descricao') && <TextoAuto rotulo={t('atv.descricao')} linhas={3} disabled={!editavel} valor={n.descricao} aoMudar={(x) => mudar({ descricao: x })} />}

      {especificos && <RenderizadorFormulario esquema={especificos} dados={dados} aoMudar={mudarDados} somenteLeitura={!editavel} arquivos={arquivos}
        aoAdicionarArquivo={adicionar} aoRemoverArquivo={(c, x) => void remover(c, x)} estruturas={rc.estruturas} erros={mostrarFaltas ? errosCampos : {}} />}

      <div className="rounded-lg ring-1 ring-slate-200">
        <button type="button" aria-expanded={mais} onClick={() => setMais(!mais)} className="flex min-h-12 w-full items-center justify-between px-3 text-sm font-medium text-marinho">{t('atv.mais')}<ChevronDown className={`h-4 w-4 ${mais ? 'rotate-180' : ''}`} aria-hidden /></button>
        {mais && (
          <div className="grid gap-4 border-t border-slate-100 p-3 sm:grid-cols-2">
            {!oculto('quantidade_planejada') && <NumeroAuto rotulo={t('atv.planejada')} disabled={!editavel} valor={n.quantidade_planejada} aoMudar={(x) => mudar({ quantidade_planejada: x })} />}
            {!oculto('horas_trabalhadas') && <NumeroAuto rotulo={t('atv.horas')} max={24} disabled={!editavel} valor={n.horas_trabalhadas} aoMudar={(x) => mudar({ horas_trabalhadas: horas(x) })} />}
            {!oculto('frente') && <TextoAuto rotulo={t('atv.frente')} max={200} disabled={!editavel} valor={n.frente} aoMudar={(x) => mudar({ frente: x })} />}
            {!oculto('empresa') && <TextoAuto rotulo={t('atv.empresa')} max={200} disabled={!editavel} valor={n.empresa} aoMudar={(x) => mudar({ empresa: x })} />}
            {!oculto('responsavel') && <TextoAuto rotulo={t('atv.responsavel')} max={200} disabled={!editavel} valor={n.responsavel} aoMudar={(x) => mudar({ responsavel: x })} />}
            {!oculto('efetivo') && <NumeroAuto rotulo={t('atv.efetivo')} max={5000} step={1} disabled={!editavel} valor={n.efetivo} aoMudar={(x) => mudar({ efetivo: x === undefined ? undefined : Math.min(5000, Math.max(0, Math.trunc(x))) })} />}
            {!oculto('equipamentos') && <TextoAuto rotulo={t('atv.equipamentos')} disabled={!editavel} valor={n.equipamentos} aoMudar={(x) => mudar({ equipamentos: x })} />}
            {!oculto('paralisacao') && n.situacao !== 'paralisada' && (
              <label className="flex min-h-11 items-center gap-2 text-sm font-medium text-slate-700"><input type="checkbox" className="h-5 w-5 rounded" disabled={!editavel} checked={Boolean(n.houve_paralisacao)} onChange={(e) => mudar({ houve_paralisacao: e.target.checked || undefined })} />{t('atv.houveParalisacao')}</label>)}
            {!oculto('paralisacao') && paralisada && <NumeroAuto rotulo={t('atv.horasParadas')} max={24} disabled={!editavel} valor={n.horas_paralisadas} aoMudar={(x) => mudar({ horas_paralisadas: horas(x) })} />}
            {!oculto('observacoes') && <div className="sm:col-span-2"><TextoAuto rotulo={t('atv.observacoes')} linhas={2} disabled={!editavel} valor={n.observacoes} aoMudar={(x) => mudar({ observacoes: x })} /></div>}
          </div>
        )}
      </div>
      {editavel && existe && (excluindo ? (
        <Aviso tipo="erro"><p>{t('registro.excluirAviso')}</p><div className="mt-2 flex gap-2"><Botao variante="perigo" onClick={() => void excluir()}>{t('atv.excluir')}</Botao><Botao variante="secundario" onClick={() => setExcluindo(false)}>{t('app.cancelar')}</Botao></div></Aviso>
      ) : <Botao variante="fantasma" className="text-red-700" icone={<Trash2 className="h-4 w-4" />} onClick={() => setExcluindo(true)}>{t('atv.excluir')}</Botao>)}
    </Folha>
  );
}
