import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, Eye, FileText, Layers, Lock, RotateCcw, Send, Undo2 } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { AreaTexto, Aviso, Botao, Modal, Selo } from '@/components/ui';
import { progressoAreas } from '@/features/relatorios/modelo';
import { useOnline } from '@/hooks/useOnline';
import { textoI18n } from '@/i18n';
import { hojeIso, obterVersao, type Area } from '@/lib/dados';
import type { RegistroDia } from '@/lib/dia';
import { mensagemDeErro } from '@/lib/erros';
import { campos, validar } from '@/lib/esquema';
import { envioAtrasado, fluxoVigente } from '@/lib/fluxos';
import { faltasNucleo } from '@/lib/nucleo';
import { supabase } from '@/lib/supabase';
import { bancoLocal } from '@/offline/db';
import { useTextosAtividade } from './textosAtividade';
import { sincronizarAgora } from './sincronizarAgora';
import { corStatusArea } from './status';
import type { RdoCompleto } from './useRdoCompleto';

type Modo = { tipo: 'sem_atividade' | 'devolver'; area: Area } | { tipo: 'consolidar' | 'fechar' | 'reabrir' };
class Impedido extends Error {}

export function SecaoFinalizar({ rc, aoAbrir }: { rc: RdoCompleto; aoAbrir: (r: RegistroDia) => void }) {
  const { t, i18n } = useTranslation();
  const lng = i18n.language;
  const qc = useQueryClient();
  const online = useOnline();
  const tx = useTextosAtividade(rc);
  const [modo, setModo] = useState<Modo | null>(null);
  const [texto, setTexto] = useState('');
  const [erro, setErro] = useState('');
  const [aviso, setAviso] = useState('');
  const [ocupado, setOcupado] = useState('');
  const [faltas, setFaltas] = useState<{ r: RegistroDia; texto: string }[]>([]);
  const rdo = rc.rdo;
  const versoes = useQuery({ queryKey: ['versoes', rdo?.id], enabled: Boolean(rdo && online),
    queryFn: async () => (await supabase.from('rdo_versoes').select('numero,motivo,criado_em').eq('rdo_id', rdo!.id).order('numero', { ascending: false })).data ?? [] });

  const ra = (a: string) => rc.rdoAreas.find((x) => x.area_id === a);
  const status = (a: string) => ra(a)?.status ?? 'nao_iniciado';
  const temConteudo = (a: string) => rc.registros.some((r) => r.area_id === a) || rc.producaoAntiga.some((p) => p.area_id === a);
  const nome = (a: Area) => textoI18n(a.nome_i18n, lng);
  const aEnviar = rc.editavel ? rc.areasPreencher.filter((a) => temConteudo(a.id) && ['nao_iniciado', 'em_preenchimento', 'devolvido'].includes(status(a.id))) : [];
  const prog = progressoAreas(rc.areasVisiveis.map((a) => ({ id: a.id, status: status(a.id), sem_ocorrencia: Boolean(ra(a.id)?.sem_ocorrencia) })));
  const pendentes = rc.areasVisiveis.filter((a) => prog.pendentes.some((p) => p.id === a.id));

  async function executar(chave: string, f: () => Promise<string>) {
    setErro(''); setAviso(''); setOcupado(chave);
    try { const m = await f(); setAviso(m); setModo(null); setTexto(''); } catch (e) { setErro(e instanceof Impedido ? e.message : mensagemDeErro(e)); }
    for (const k of ['rdo', 'rdos', 'rdo_areas', 'registros_rdo', 'versoes', 'indicadores']) await qc.invalidateQueries({ queryKey: [k] });
    setOcupado('');
  }
  const rpc = async (nomeRpc: string, args: Record<string, unknown>) => { const r = await supabase.rpc(nomeRpc, args); if (r.error) throw r.error; return r.data; };

  /** Tudo do aparelho precisa estar no servidor antes de enviar para validação. */
  async function subirTudo() {
    await sincronizarAgora(qc);
    const regs = await bancoLocal.registros.where('[obra_id+data]').equals([rc.obraId, rc.data]).filter((r) => r.status !== 'sincronizado').toArray();
    const ids = new Set(rc.registros.map((r) => r.id));
    const fotos = await bancoLocal.fotos.filter((f) => f.alvo !== 'ocorrencia' && ids.has(f.registro_id)).count();
    if (regs.length || fotos) throw new Impedido(t('fin.naoSubiu'));
  }
  async function idArea(area: string) {
    const rid = await rpc('abrir_rdo', { p_obra: rc.obraId, p_data: rc.data });
    const q = await supabase.from('rdo_areas').select('id').eq('rdo_id', rid).eq('area_id', area).single();
    if (q.error) throw q.error;
    return q.data.id as string;
  }

  async function conferir(): Promise<{ r: RegistroDia; texto: string }[]> {
    const out: { r: RegistroDia; texto: string }[] = [];
    for (const r of rc.registros.filter((x) => aEnviar.some((a) => a.id === x.area_id))) {
      const f = r.nucleo ? faltasNucleo(r.nucleo, rc.atividades.find((a) => a.id === r.nucleo!.atividade_id), r.area_id).map((k) => t(`atv.falta.${k}`)) : [];
      const esq = rc.formularios.find((x) => x.versao?.id === r.versao)?.versao?.esquema ?? (await obterVersao(r.versao).catch(() => undefined))?.esquema;
      if (esq) {
        const n: Record<string, number> = {};
        const locais = rc.fotos.filter((x) => x.registro_id === r.id);
        for (const a of rc.anexos) if (a.registro_id === r.id && !locais.some((x) => x.id === a.id)) n[a.campo_chave] = (n[a.campo_chave] ?? 0) + 1;
        for (const a of locais) n[a.campo] = (n[a.campo] ?? 0) + 1;
        for (const e of validar(esq, r.dados, n)) f.push(textoI18n(campos(esq).find((c) => c.chave === e.chave)?.rotulo, lng));
      }
      if (f.length) out.push({ r, texto: `${r.nucleo ? tx.titulo(r.nucleo) : tx.area(r.area_id)}: ${f.join(', ')}` });
    }
    return out;
  }
  const enviar = () => executar('enviar', async () => {
    const f = await conferir();
    setFaltas(f);
    if (f.length) throw new Impedido(t('fin.corrija'));
    await subirTudo();
    for (const a of aEnviar) await rpc('enviar_area', { p_rdo_area: await idArea(a.id) });
    return t('fin.enviado', { areas: aEnviar.map(nome).join(', ') });
  });

  function confirmar() {
    if (!modo) return;
    const obrigatorio = modo.tipo === 'devolver' || modo.tipo === 'reabrir' || (modo.tipo === 'consolidar' && (pendentes.length > 0 || prog.aprovadas === 0))
      || (modo.tipo === 'sem_atividade' && fluxoVigente(rc.fluxos, rc.obraId, modo.area.id).exige_observacao_sem_ocorrencia);
    if (obrigatorio && !texto.trim()) return setErro(t(modo.tipo === 'consolidar' ? 'rdo.justificativaObrigatoria' : modo.tipo === 'sem_atividade' ? 'fluxo.exigeObservacao' : 'admin.acessos.motivoObrigatorio'));
    void executar('modal', async () => {
      const x = texto.trim();
      switch (modo.tipo) {
        case 'sem_atividade': await rpc('declarar_sem_ocorrencia', { p_rdo_area: await idArea(modo.area.id), p_observacao: x || null }); return t('fin.semAtividadeOk');
        case 'devolver': await rpc('devolver_area', { p_rdo_area: ra(modo.area.id)!.id, p_motivo: x }); return t('area.devolvida');
        case 'consolidar': await sincronizarAgora(qc); await rpc('consolidar_rdo', { p_rdo: rdo!.id, p_justificativa: x || null }); return t('rdo.feito.consolidar');
        case 'fechar': await rpc('fechar_rdo', { p_rdo: rdo!.id }); return t('rdo.feito.fechar');
        case 'reabrir': await rpc('reabrir_rdo', { p_rdo: rdo!.id, p_motivo: x }); return t('rdo.feito.reabrir');
      }
    });
  }
  const abrir = (m: Modo) => { setErro(''); setTexto(''); setModo(m); };
  const titulo = !modo ? '' : modo.tipo === 'sem_atividade' ? t('fin.semAtividade') : modo.tipo === 'devolver' ? t('area.modal.devolver') : t(`rdo.${modo.tipo}`);

  return (
    <>
      {aviso && <Aviso tipo="sucesso">{aviso}</Aviso>}
      {erro && !modo && <Aviso tipo="erro">{erro}</Aviso>}
      {faltas.length > 0 && (
        <ul className="space-y-1" data-testid="faltas">{faltas.map((f) => (
          <li key={f.r.id}><button type="button" className="min-h-11 w-full rounded-lg bg-red-50 px-3 py-2 text-left text-sm text-red-800" onClick={() => aoAbrir(f.r)}>{f.texto}</button></li>))}</ul>)}
      {aEnviar.length > 0 && (
        <div>
          <Botao className="min-h-14 w-full bg-verde text-base hover:bg-verde/90" icone={<Send className="h-5 w-5" />} disabled={!online} carregando={ocupado === 'enviar'} onClick={() => void enviar()}>{t('fin.enviar')}</Botao>
          <p className="mt-1 text-xs text-slate-500">{online ? t('fin.enviarQuais', { areas: aEnviar.map(nome).join(', ') }) : t('fin.offline')}</p>
        </div>)}
      <ul className="divide-y divide-slate-100" data-testid="areas-validacao">
        {rc.areasVisiveis.map((a) => {
          const x = ra(a.id); const st = status(a.id); const fl = fluxoVigente(rc.fluxos, rc.obraId, a.id);
          const pode = (p: string) => Boolean(rdo?.status === 'em_preenchimento' && rc.pode(p, a.id));
          const vazia = !temConteudo(a.id);
          const revisar = fl.modo === 'dupla' && st === 'pendente_validacao' && pode('registro.revisar');
          const aprovar = pode('registro.aprovar') && (fl.modo === 'dupla' ? st === 'revisado' : st === 'pendente_validacao' || st === 'revisado');
          const devolver = ['pendente_validacao', 'revisado', 'aprovado'].includes(st) && (pode('registro.devolver') || (st === 'pendente_validacao' && pode('registro.revisar')));
          const semAtividade = rc.editavel && vazia && ['nao_iniciado', 'em_preenchimento', 'devolvido'].includes(st) && rc.areasPreencher.some((y) => y.id === a.id);
          return (
            <li key={a.id} className="flex flex-wrap items-center justify-between gap-2 py-2" data-testid={`area-${a.chave}`}>
              <div className="min-w-0">
                <div className="font-medium text-marinho">{nome(a)}</div>
                <div className="flex flex-wrap gap-1">
                  {x?.sem_ocorrencia ? <Selo cor="verde">{t('fin.semAtividadeDeclarada')}</Selo> : st === 'nao_iniciado' && vazia ? <Selo>{t('dia.naoInformado')}</Selo> : null}
                  {(st !== 'nao_iniciado' || !vazia) && <Selo cor={corStatusArea[st]}>{t(`area.status.${st === 'nao_iniciado' ? 'em_preenchimento' : st}`)}</Selo>}
                </div>
                {st === 'devolvido' && x?.motivo_devolucao && <p className="mt-1 text-sm text-red-700">{t('area.devolvidaPor')}: {x.motivo_devolucao}</p>}
                {envioAtrasado(fl.prazo_envio, x?.status, rc.data, hojeIso(), new Date()) && <p className="mt-1 text-xs text-red-700">{t('fluxo.envioAtrasado', { hora: fl.prazo_envio!.slice(0, 5) })}</p>}
              </div>
              <div className="flex flex-wrap gap-2">
                {semAtividade && <Botao variante="secundario" disabled={!online} onClick={() => abrir({ tipo: 'sem_atividade', area: a })}>{t('fin.semAtividade')}</Botao>}
                {revisar && <Botao icone={<Eye className="h-4 w-4" />} disabled={!online || Boolean(ocupado)} onClick={() => void executar(a.id, async () => { await rpc('revisar_area', { p_rdo_area: x!.id }); return t('area.revisada'); })}>{t('area.revisar')}</Botao>}
                {aprovar && <Botao icone={<Check className="h-4 w-4" />} disabled={!online || Boolean(ocupado)} carregando={ocupado === a.id} onClick={() => void executar(a.id, async () => { await rpc('aprovar_area', { p_rdo_area: x!.id }); return t('area.aprovada'); })}>{t('area.aprovar')}</Botao>}
                {devolver && <Botao variante="secundario" icone={<Undo2 className="h-4 w-4" />} disabled={!online} onClick={() => abrir({ tipo: 'devolver', area: a })}>{t('area.devolver')}</Botao>}
              </div>
            </li>
          );
        })}
      </ul>
      <div className="flex flex-wrap gap-2 border-t border-slate-100 pt-4">
        {rdo?.status === 'em_preenchimento' && rc.pode('rdo.consolidar') && <Botao icone={<Layers className="h-4 w-4" />} disabled={!online} onClick={() => abrir({ tipo: 'consolidar' })}>{t('rdo.consolidar')}</Botao>}
        {rdo?.status === 'consolidado' && rc.pode('rdo.fechar') && <Botao icone={<Lock className="h-4 w-4" />} disabled={!online} onClick={() => abrir({ tipo: 'fechar' })}>{t('rdo.fechar')}</Botao>}
        {rdo && rdo.status !== 'em_preenchimento' && rc.pode('rdo.reabrir') && <Botao variante="secundario" icone={<RotateCcw className="h-4 w-4" />} disabled={!online} onClick={() => abrir({ tipo: 'reabrir' })}>{t('rdo.reabrir')}</Botao>}
        <Link to={`/documentos?obra=${rc.obraId}&data=${rc.data}`} className="inline-flex min-h-11 items-center gap-2 rounded-lg px-4 text-sm font-semibold text-marinho ring-1 ring-inset ring-slate-300"><FileText className="h-4 w-4" aria-hidden />{t('fin.documentos')}</Link>
      </div>
      {(versoes.data?.length ?? 0) > 0 && (
        <div><h3 className="mb-1 text-sm font-semibold text-slate-700">{t('rdo.versoes')}</h3>
          <ul className="space-y-1 text-sm text-slate-600">{versoes.data!.map((v) => <li key={v.numero}>v{v.numero} · {new Date(v.criado_em).toLocaleString(lng)} · {v.motivo}</li>)}</ul></div>)}
      <Modal aberto={modo !== null} titulo={titulo} aoFechar={() => setModo(null)}
        rodape={<><Botao variante="secundario" onClick={() => setModo(null)}>{t('app.cancelar')}</Botao><Botao variante={modo?.tipo === 'devolver' ? 'perigo' : 'primario'} carregando={ocupado === 'modal'} onClick={confirmar}>{t('app.confirmar')}</Botao></>}>
        {modo?.tipo === 'sem_atividade' && <><Aviso>{t('fin.semAtividadeExplica', { area: nome(modo.area) })}</Aviso><AreaTexto rotulo={t('area.observacao')} value={texto} onChange={(e) => setTexto(e.target.value)} /></>}
        {modo?.tipo === 'devolver' && <AreaTexto rotulo={t('admin.acessos.motivo')} required value={texto} onChange={(e) => setTexto(e.target.value)} />}
        {modo?.tipo === 'consolidar' && (pendentes.length || prog.aprovadas === 0
          ? <><Aviso tipo="erro">{pendentes.length ? t('rdo.pendentesAviso', { areas: pendentes.map(nome).join(', ') }) : t('rdo.nenhumaAprovada')}</Aviso><AreaTexto rotulo={t('rdo.justificativa')} required value={texto} onChange={(e) => setTexto(e.target.value)} /></>
          : <p className="text-sm">{t('fin.consolidarOk', { n: prog.semAtividade })}</p>)}
        {modo?.tipo === 'fechar' && <p className="text-sm">{t('rdo.fecharAviso')}</p>}
        {modo?.tipo === 'reabrir' && <AreaTexto rotulo={t('rdo.motivoReabertura')} required value={texto} onChange={(e) => setTexto(e.target.value)} />}
        {erro && <Aviso tipo="erro">{erro}</Aviso>}
      </Modal>
    </>
  );
}
