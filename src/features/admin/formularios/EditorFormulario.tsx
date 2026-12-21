import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowDown, ArrowLeft, ArrowUp, ChevronDown, ChevronUp, Eye, Pencil, Plus, Rocket, Save, Trash2, Undo2 } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useParams } from 'react-router-dom';
import { AreaTexto, Aviso, Botao, Campo as CampoUi, Cartao, Carregando, Modal, Selecao, Selo } from '@/components/ui';
import { RenderizadorFormulario } from '@/features/rdo/RenderizadorFormulario';
import { textoI18n } from '@/i18n';
import { mensagemDeErro } from '@/lib/erros';
import { chaveDoRotulo, ehAnexo, TIPOS_CAMPO, validarEsquema, type Campo, type Dados, type Esquema, type TipoCampo } from '@/lib/esquema';
import { supabase } from '@/lib/supabase';

const IDIOMAS_EDICAO = ['pt-BR', 'es', 'en'] as const;
const mover = <T,>(l: T[], i: number, d: number) => { const c = [...l]; const [x] = c.splice(i, 1); c.splice(i + d, 0, x!); return c; };

export default function EditorFormulario() {
  const { id = '' } = useParams();
  const { t } = useTranslation();
  const q = useQuery({
    queryKey: ['admin-form', id],
    queryFn: async () => {
      const [f, v] = await Promise.all([
        supabase.from('formularios').select('id,chave,nome_i18n,ativo,rascunho,versao_publicada_id').eq('id', id).single(),
        supabase.from('formulario_versoes').select('id,numero,esquema,publicado_em,notas').eq('formulario_id', id).order('numero', { ascending: false }),
      ]);
      if (f.error) throw f.error; if (v.error) throw v.error;
      return { form: f.data as { id: string; chave: string; nome_i18n: Record<string, string>; ativo: boolean; rascunho: Esquema; versao_publicada_id: string | null }, versoes: v.data as { id: string; numero: number; esquema: Esquema; publicado_em: string; notas: string | null }[] };
    },
  });
  if (!q.data) return <Carregando texto={t('app.carregando')} />;
  return <Editor key={id} id={id} dados={q.data} />;
}

type DadosForm = {
  form: { id: string; chave: string; nome_i18n: Record<string, string>; ativo: boolean; rascunho: Esquema; versao_publicada_id: string | null };
  versoes: { id: string; numero: number; esquema: Esquema; publicado_em: string; notas: string | null }[];
};

function Editor({ id, dados }: { id: string; dados: DadosForm }) {
  const { t, i18n } = useTranslation();
  const lng = i18n.language;
  const qc = useQueryClient();
  const q = { data: dados };
  const [esquema, setEsquema] = useState<Esquema>(dados.form.rascunho);
  const [nome, setNome] = useState<Record<string, string>>(dados.form.nome_i18n);
  const [ativo, setAtivo] = useState(dados.form.ativo);
  const [aberto, setAberto] = useState<string | null>(null);
  const [chaveManual, setChaveManual] = useState<Set<string>>(new Set());
  const [modo, setModo] = useState<'editar' | 'previa'>('editar');
  const [previa, setPrevia] = useState<Dados>({});
  const [msg, setMsg] = useState<{ tipo: 'erro' | 'sucesso' | 'info'; texto: string } | null>(null);
  const [publicando, setPublicando] = useState(false);
  const [notas, setNotas] = useState('');
  const [ocupado, setOcupado] = useState(false);

  const publicadas = new Map<string, TipoCampo>();
  for (const v of q.data.versoes) for (const s of v.esquema.secoes) for (const c of s.campos) if (!publicadas.has(c.chave)) publicadas.set(c.chave, c.tipo);
  const todos = esquema.secoes.flatMap((s) => s.campos);
  const errosLocais = validarEsquema(esquema);
  const publicada = q.data.versoes.find((v) => v.id === q.data.form.versao_publicada_id);
  const alterado = JSON.stringify(esquema) !== JSON.stringify(publicada?.esquema) || JSON.stringify(nome) !== JSON.stringify(q.data.form.nome_i18n) || ativo !== q.data.form.ativo;

  const setSecao = (si: number, f: (s: Esquema['secoes'][number]) => Esquema['secoes'][number]) =>
    setEsquema((e) => ({ secoes: e.secoes.map((s, i) => (i === si ? f(s) : s)) }));
  const setCampo = (si: number, ci: number, patch: Partial<Campo>) =>
    setSecao(si, (s) => ({ ...s, campos: s.campos.map((c, i) => (i === ci ? limpar({ ...c, ...patch }) : c)) }));
  const chaveUnica = (base: string, atual?: string) => {
    let k = base || 'campo'; let n = 2;
    while (todos.some((c) => c.chave === k && c.chave !== atual)) k = `${base}_${n++}`;
    return k;
  };
  function limpar(c: Campo): Campo {
    const out: Campo = { chave: c.chave, tipo: c.tipo, rotulo: c.rotulo };
    if (c.obrigatorio) out.obrigatorio = true;
    if ((c.tipo === 'selecao' || c.tipo === 'selecao_multipla') && c.opcoes) out.opcoes = c.opcoes;
    if ((c.tipo === 'numero' || ehAnexo(c.tipo)) && c.min !== undefined) out.min = c.min;
    if ((c.tipo === 'numero' || ehAnexo(c.tipo)) && c.max !== undefined) out.max = c.max;
    if (c.tipo === 'numero' && c.unidade) out.unidade = c.unidade;
    if (c.indicador) out.indicador = c.indicador;
    if (c.visivel_se) out.visivel_se = c.visivel_se;
    return out;
  }
  function textoErro(e: string) {
    const [cod, arg] = e.split(':');
    return t(`admin.forms.erro.${cod}`, { campo: arg });
  }

  async function salvar(): Promise<boolean> {
    setOcupado(true); setMsg(null);
    const nomeLimpo = Object.fromEntries(Object.entries(nome).filter(([, v]) => v?.trim()));
    const limpo: Esquema = { secoes: esquema.secoes.map((x) => ({ ...x, campos: x.campos.map((c) => (c.opcoes ? { ...c, opcoes: c.opcoes.map((o) => o.trim()).filter(Boolean) } : c)) })) };
    setEsquema(limpo);
    const r = await supabase.from('formularios').update({ rascunho: limpo, nome_i18n: nomeLimpo, ativo }).eq('id', id);
    setOcupado(false);
    if (r.error) { setMsg({ tipo: 'erro', texto: mensagemDeErro(r.error) }); return false; }
    await qc.invalidateQueries({ queryKey: ['admin-forms'] });
    await qc.invalidateQueries({ queryKey: ['formularios'] });
    setMsg({ tipo: 'sucesso', texto: t('admin.forms.rascunhoSalvo') });
    return true;
  }

  async function publicar() {
    if (!(await salvar())) return;
    setOcupado(true);
    const r = await supabase.rpc('publicar_formulario', { p_formulario: id, p_notas: notas.trim() || null });
    setOcupado(false); setPublicando(false);
    if (r.error) return setMsg({ tipo: 'erro', texto: (r.error as { message: string }).message });
    setNotas('');
    setMsg({ tipo: 'sucesso', texto: t('admin.forms.publicado') });
    await qc.invalidateQueries({ queryKey: ['admin-form', id] });
    await qc.invalidateQueries({ queryKey: ['formularios'] });
  }

  function novoCampo(si: number) {
    const chave = chaveUnica('novo_campo');
    setSecao(si, (s) => ({ ...s, campos: [...s.campos, { chave, tipo: 'texto', rotulo: { 'pt-BR': '' } }] }));
    setAberto(chave);
  }

  return (
    <div className="space-y-4 pb-24">
      <Link to="/admin/formularios" className="inline-flex items-center gap-1 text-sm text-marinho"><ArrowLeft className="h-4 w-4" /> {t('admin.secoes.formularios')}</Link>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-2xl font-bold text-marinho">{textoI18n(nome, lng) || '—'}</h1>
        <div className="flex gap-1">
          {publicada ? <Selo cor="verde">{t('admin.forms.publicadaV', { n: publicada.numero })}</Selo> : <Selo cor="amarelo">{t('admin.forms.naoPublicado')}</Selo>}
          {alterado && <Selo cor="amarelo">{t('admin.forms.rascunhoAlterado')}</Selo>}
        </div>
      </div>
      {msg && <Aviso tipo={msg.tipo === 'info' ? 'info' : msg.tipo}>{msg.texto}</Aviso>}

      <Cartao titulo={t('admin.forms.identificacao')}>
        <div className="grid gap-3 sm:grid-cols-3">
          {IDIOMAS_EDICAO.map((l) => <CampoUi key={l} rotulo={`${t('admin.nome')} (${l})`} required={l === 'pt-BR'} value={nome[l] ?? ''} onChange={(e) => setNome({ ...nome, [l]: e.target.value })} />)}
        </div>
        <label className="mt-3 flex items-center gap-2 text-sm"><input type="checkbox" className="h-5 w-5" checked={ativo} onChange={(e) => setAtivo(e.target.checked)} /> {t('admin.forms.ativoParaUso')}</label>
      </Cartao>

      <div role="tablist" className="flex gap-2">
        <Botao variante={modo === 'editar' ? 'primario' : 'secundario'} icone={<Pencil className="h-4 w-4" />} onClick={() => setModo('editar')}>{t('admin.forms.editar')}</Botao>
        <Botao variante={modo === 'previa' ? 'primario' : 'secundario'} icone={<Eye className="h-4 w-4" />} onClick={() => setModo('previa')}>{t('admin.forms.previa')}</Botao>
      </div>

      {modo === 'previa' ? (
        <Cartao><div className="mx-auto max-w-md"><RenderizadorFormulario esquema={esquema} dados={previa} aoMudar={setPrevia} /></div></Cartao>
      ) : esquema.secoes.map((s, si) => (
        <Cartao key={si} titulo={
          <input aria-label={t('admin.forms.tituloSecao')} value={s.titulo['pt-BR'] ?? ''} placeholder={t('admin.forms.tituloSecao')}
            onChange={(e) => setSecao(si, (x) => ({ ...x, titulo: { ...x.titulo, 'pt-BR': e.target.value } }))}
            className="w-full rounded border-0 bg-transparent p-0 text-base font-semibold text-marinho focus:ring-0" />
        } acao={<div className="flex">
          <Botao variante="fantasma" aria-label={t('admin.subir')} disabled={si === 0} icone={<ArrowUp className="h-4 w-4" />} onClick={() => setEsquema({ secoes: mover(esquema.secoes, si, -1) })} />
          <Botao variante="fantasma" aria-label={t('admin.descer')} disabled={si === esquema.secoes.length - 1} icone={<ArrowDown className="h-4 w-4" />} onClick={() => setEsquema({ secoes: mover(esquema.secoes, si, 1) })} />
          <Botao variante="fantasma" aria-label={t('admin.remover')} disabled={esquema.secoes.length === 1} icone={<Trash2 className="h-4 w-4" />} onClick={() => setEsquema({ secoes: esquema.secoes.filter((_, i) => i !== si) })} />
        </div>}>
          <div className="mb-3 grid gap-2 sm:grid-cols-2">
            {(['es', 'en'] as const).map((l) => <CampoUi key={l} rotulo={`${t('admin.forms.tituloSecao')} (${l})`} value={s.titulo[l] ?? ''} onChange={(e) => setSecao(si, (x) => ({ ...x, titulo: { ...x.titulo, [l]: e.target.value } }))} />)}
          </div>
          <ul className="space-y-2">
            {s.campos.map((c, ci) => {
              const travado = publicadas.has(c.chave);
              const anteriores = todos.slice(0, todos.findIndex((x) => x.chave === c.chave)).filter((x) => ['sim_nao', 'selecao', 'checkbox', 'selecao_multipla'].includes(x.tipo));
              const cond = c.visivel_se ? todos.find((x) => x.chave === c.visivel_se!.campo) : undefined;
              const exp = aberto === c.chave;
              return (
                <li key={c.chave} className="rounded-lg ring-1 ring-slate-200" data-testid={`campo-editor-${c.chave}`}>
                  <div className="flex items-center gap-1 p-2">
                    <button type="button" className="flex min-h-11 flex-1 items-center gap-2 text-left text-sm" onClick={() => setAberto(exp ? null : c.chave)} aria-expanded={exp}>
                      {exp ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
                      <span className="min-w-0">
                        <span className="block truncate font-medium">{c.rotulo['pt-BR'] || t('admin.forms.semRotulo')}</span>
                        <span className="block text-xs text-slate-500">{t(`tipo.${c.tipo}`)}{c.obrigatorio ? ` · ${t('admin.forms.obrigatorio')}` : ''}{c.visivel_se ? ` · ${t('admin.forms.condicional')}` : ''}</span>
                      </span>
                    </button>
                    <Botao variante="fantasma" aria-label={t('admin.subir')} disabled={ci === 0} icone={<ArrowUp className="h-4 w-4" />} onClick={() => setSecao(si, (x) => ({ ...x, campos: mover(x.campos, ci, -1) }))} />
                    <Botao variante="fantasma" aria-label={t('admin.descer')} disabled={ci === s.campos.length - 1} icone={<ArrowDown className="h-4 w-4" />} onClick={() => setSecao(si, (x) => ({ ...x, campos: mover(x.campos, ci, 1) }))} />
                    <Botao variante="fantasma" aria-label={t('admin.remover')} icone={<Trash2 className="h-4 w-4 text-red-600" />} onClick={() => setSecao(si, (x) => ({ ...x, campos: x.campos.filter((_, i) => i !== ci) }))} />
                  </div>
                  {exp && (
                    <div className="grid gap-3 border-t border-slate-100 p-3 sm:grid-cols-2">
                      <Selecao rotulo={t('admin.forms.tipo')} value={c.tipo} disabled={travado} onChange={(e) => setCampo(si, ci, { tipo: e.target.value as TipoCampo })}>
                        {TIPOS_CAMPO.map((tp) => <option key={tp} value={tp}>{t(`tipo.${tp}`)}</option>)}
                      </Selecao>
                      <CampoUi rotulo={t('admin.chave')} value={c.chave} disabled={travado} ajuda={travado ? t('admin.forms.chaveTravada') : t('admin.forms.chaveAjuda')}
                        onChange={(e) => { setChaveManual(new Set(chaveManual).add(e.target.value)); setAberto(e.target.value); setCampo(si, ci, { chave: e.target.value }); }} />
                      {IDIOMAS_EDICAO.map((l) => (
                        <CampoUi key={l} rotulo={`${t('admin.forms.rotulo')} (${l})`} required={l === 'pt-BR'} value={c.rotulo[l] ?? ''}
                          onChange={(e) => {
                            const patch: Partial<Campo> = { rotulo: { ...c.rotulo, [l]: e.target.value } };
                            if (l === 'pt-BR' && !travado && !chaveManual.has(c.chave)) { patch.chave = chaveUnica(chaveDoRotulo(e.target.value), c.chave); setAberto(patch.chave); }
                            setCampo(si, ci, patch);
                          }} />
                      ))}
                      <label className="flex items-center gap-2 text-sm"><input type="checkbox" className="h-5 w-5" checked={Boolean(c.obrigatorio)} onChange={(e) => setCampo(si, ci, { obrigatorio: e.target.checked })} /> {t('admin.forms.obrigatorio')}</label>
                      {(c.tipo === 'selecao' || c.tipo === 'selecao_multipla') && (
                        <AreaTexto rotulo={t('admin.forms.opcoes')} rows={4} value={(c.opcoes ?? []).join('\n')}
                          onChange={(e) => setCampo(si, ci, { opcoes: e.target.value.split('\n').map((x) => x.trimStart()).filter((x, i, a) => x || i === a.length - 1) })} />
                      )}
                      {(c.tipo === 'numero' || ehAnexo(c.tipo)) && <div className="grid grid-cols-2 gap-2">
                        <CampoUi rotulo={ehAnexo(c.tipo) ? t('admin.forms.minArquivos') : t('admin.forms.minimo')} type="number" value={c.min ?? ''} onChange={(e) => setCampo(si, ci, { min: e.target.value === '' ? undefined : Number(e.target.value) })} />
                        <CampoUi rotulo={ehAnexo(c.tipo) ? t('admin.forms.maxArquivos') : t('admin.forms.maximo')} type="number" value={c.max ?? ''} onChange={(e) => setCampo(si, ci, { max: e.target.value === '' ? undefined : Number(e.target.value) })} />
                      </div>}
                      {c.tipo === 'numero' && <CampoUi rotulo={t('admin.forms.unidade')} value={c.unidade ?? ''} onChange={(e) => setCampo(si, ci, { unidade: e.target.value || undefined })} />}
                      <div className="space-y-2 sm:col-span-2">
                        <Selecao rotulo={t('admin.forms.mostrarQuando')} value={c.visivel_se?.campo ?? ''}
                          onChange={(e) => {
                            const alvo = todos.find((x) => x.chave === e.target.value);
                            setCampo(si, ci, { visivel_se: alvo ? { campo: alvo.chave, igual: alvo.tipo === 'sim_nao' || alvo.tipo === 'checkbox' ? true : alvo.opcoes?.[0] ?? '' } : undefined });
                          }}>
                          <option value="">{t('admin.forms.sempre')}</option>
                          {anteriores.map((x) => <option key={x.chave} value={x.chave}>{x.rotulo['pt-BR'] || x.chave}</option>)}
                        </Selecao>
                        {cond && (
                          <Selecao rotulo={t('admin.forms.forIgual')} value={JSON.stringify(c.visivel_se!.igual)} onChange={(e) => setCampo(si, ci, { visivel_se: { campo: cond.chave, igual: JSON.parse(e.target.value) } })}>
                            {cond.tipo === 'sim_nao' || cond.tipo === 'checkbox'
                              ? <><option value="true">{t('form.sim')}</option><option value="false">{t('form.nao')}</option></>
                              : (cond.opcoes ?? []).map((o) => <option key={o} value={JSON.stringify(o)}>{o}</option>)}
                          </Selecao>
                        )}
                      </div>
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
          <Botao className="mt-3" variante="fantasma" icone={<Plus className="h-4 w-4" />} onClick={() => novoCampo(si)}>{t('admin.forms.adicionarCampo')}</Botao>
        </Cartao>
      ))}
      {modo === 'editar' && <Botao variante="secundario" icone={<Plus className="h-4 w-4" />}
        onClick={() => setEsquema({ secoes: [...esquema.secoes, { chave: `secao_${esquema.secoes.length + 1}_${Date.now().toString(36).slice(-3)}`, titulo: { 'pt-BR': '' }, campos: [] }] })}>
        {t('admin.forms.adicionarSecao')}</Botao>}

      {errosLocais.length > 0 && <Aviso tipo="erro">{errosLocais.map(textoErro).join(' · ')}</Aviso>}

      {q.data.versoes.length > 0 && (
        <Cartao titulo={t('admin.forms.historico')}>
          <ul className="space-y-1 text-sm text-slate-600">
            {q.data.versoes.map((v) => <li key={v.id}>v{v.numero} · {new Date(v.publicado_em).toLocaleString(lng)}{v.notas ? ` · ${v.notas}` : ''}</li>)}
          </ul>
        </Cartao>
      )}

      <div className="fixed inset-x-0 bottom-16 z-20 border-t border-slate-200 bg-white/95 p-3 backdrop-blur md:bottom-0 md:left-60">
        <div className="mx-auto flex max-w-5xl flex-wrap gap-2">
          {publicada && alterado && <Botao variante="secundario" icone={<Undo2 className="h-4 w-4" />} onClick={() => { setEsquema(publicada.esquema); setNome(q.data.form.nome_i18n); setAtivo(q.data.form.ativo); }}>{t('admin.forms.descartar')}</Botao>}
          <Botao variante="secundario" icone={<Save className="h-4 w-4" />} carregando={ocupado && !publicando} onClick={() => void salvar()}>{t('admin.forms.salvarRascunho')}</Botao>
          <Botao className="flex-1" icone={<Rocket className="h-4 w-4" />} disabled={errosLocais.length > 0} onClick={() => setPublicando(true)}>{t('admin.forms.publicar')}</Botao>
        </div>
      </div>

      <Modal aberto={publicando} titulo={t('admin.forms.publicar')} aoFechar={() => setPublicando(false)}
        rodape={<><Botao variante="secundario" onClick={() => setPublicando(false)}>{t('app.cancelar')}</Botao><Botao carregando={ocupado} onClick={() => void publicar()}>{t('admin.forms.publicar')}</Botao></>}>
        <Aviso>{t('admin.forms.publicarAviso')}</Aviso>
        <CampoUi rotulo={t('admin.forms.notas')} value={notas} onChange={(e) => setNotas(e.target.value)} />
      </Modal>
    </div>
  );
}
