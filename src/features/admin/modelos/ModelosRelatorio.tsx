import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, Plus } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { Aviso, Botao, Campo, Cartao, Modal, Selecao, Selo } from '@/components/ui';
import { useAuth } from '@/features/auth/useAuth';
import { CAMPOS_OCULTAVEIS, configEfetiva, SECOES, type ConfigRelatorio, type ModeloRelatorio } from '@/features/relatorios/config';
import { CampoLogo } from '@/components/CampoLogo';
import { obterEmpresas } from '@/lib/dados';
import { useCadastros } from '@/features/rdo/hooks';
import { textoI18n } from '@/i18n';
import { mensagemDeErro } from '@/lib/erros';
import { supabase } from '@/lib/supabase';

type Edicao = { id?: string; nome: string; escopo: string; padrao: boolean; ativo: boolean; config: ConfigRelatorio };

export default function ModelosRelatorio() {
  const { t, i18n } = useTranslation();
  const lng = i18n.language;
  const { orgAtual } = useAuth();
  const { obras, areas } = useCadastros();
  const qc = useQueryClient();
  const [ed, setEd] = useState<Edicao | null>(null);
  const [erro, setErro] = useState('');
  const [ocupado, setOcupado] = useState(false);
  const empresas = useQuery({ queryKey: ['empresas', orgAtual], queryFn: () => obterEmpresas(orgAtual!), enabled: Boolean(orgAtual) });
  const escopoDe = (m: ModeloRelatorio) => (m.obra_id ? `obra:${m.obra_id}` : m.construtora_id ? `empresa:${m.construtora_id}` : '');
  const nomeEscopo = (m: ModeloRelatorio) => (m.obra_id ? obras.data?.find((o) => o.id === m.obra_id)?.codigo : m.construtora_id ? empresas.data?.find((x) => x.id === m.construtora_id)?.razao_social : t('modelo.todaOrganizacao'));
  const q = useQuery({ queryKey: ['admin-modelos', orgAtual], enabled: Boolean(orgAtual), queryFn: async () => {
    const r = await supabase.from('modelos_relatorio').select('id,obra_id,construtora_id,nome,padrao,ativo,config').eq('organizacao_id', orgAtual!).is('excluido_em', null).order('nome');
    if (r.error) throw r.error;
    return r.data as ModeloRelatorio[];
  } });

  async function salvar(e: FormEvent) {
    e.preventDefault();
    if (!ed) return;
    setErro(''); setOcupado(true);
    const c = ed.config;
    const config: ConfigRelatorio = {
      ...(c.titulo?.trim() ? { titulo: c.titulo.trim() } : {}), ...(c.subtitulo?.trim() ? { subtitulo: c.subtitulo.trim() } : {}),
      ...(c.rodape?.trim() ? { rodape: c.rodape.trim() } : {}), areas: c.areas?.length ? c.areas : null,
      secoes: configEfetiva(c).secoes, fotos_por_linha: c.fotos_por_linha ?? 2, assinaturas: (c.assinaturas ?? []).map((x) => x.trim()).filter(Boolean),
      layout: c.layout ?? 'padrao', logo_construtora: c.logo_construtora !== false, catalogo_completo: configEfetiva(c).catalogo_completo, campos_ocultos: c.campos_ocultos ?? [],
      ...(c.logo_path ? { logo_path: c.logo_path } : {}),
      ...(c.codigo_documento?.trim() ? { codigo_documento: c.codigo_documento.trim() } : {}),
      ...(c.revisao_documento?.trim() ? { revisao_documento: c.revisao_documento.trim() } : {}),
    };
    const [tipo, idEscopo] = ed.escopo.split(':');
    // Só um padrão por escopo: desmarca o anterior antes de marcar este
    if (ed.padrao && ed.ativo) {
      const outros = (q.data ?? []).filter((m) => m.padrao && m.id !== ed.id && escopoDe(m) === ed.escopo);
      for (const m of outros) {
        const r = await supabase.from('modelos_relatorio').update({ padrao: false }).eq('id', m.id);
        if (r.error) { setOcupado(false); return setErro(mensagemDeErro(r.error)); }
      }
    }
    const corpo = { nome: ed.nome.trim(), obra_id: tipo === 'obra' ? idEscopo : null, construtora_id: tipo === 'empresa' ? idEscopo : null, padrao: ed.padrao, ativo: ed.ativo, config };
    const r = ed.id ? await supabase.from('modelos_relatorio').update(corpo).eq('id', ed.id)
      : await supabase.from('modelos_relatorio').insert({ organizacao_id: orgAtual, ...corpo });
    setOcupado(false);
    if (r.error) return setErro(mensagemDeErro(r.error));
    setEd(null);
    await qc.invalidateQueries({ queryKey: ['admin-modelos'] });
    await qc.invalidateQueries({ queryKey: ['modelos'] });
  }

  const setCfg = (p: Partial<ConfigRelatorio>) => setEd((x) => x && { ...x, config: { ...x.config, ...p } });
  const efetiva = configEfetiva(ed?.config);
  const assinaturas = [...(ed?.config.assinaturas ?? []), '', '', '', ''].slice(0, 4);

  return (
    <div className="space-y-4">
      <Link to="/admin" className="inline-flex items-center gap-1 text-sm text-marinho"><ArrowLeft className="h-4 w-4" /> {t('menu.administracao')}</Link>
      <div className="flex items-center justify-between gap-2">
        <h1 className="text-2xl font-bold text-marinho">{t('admin.secoes.modelos')}</h1>
        <Botao icone={<Plus className="h-4 w-4" />} onClick={() => { setErro(''); setEd({ nome: '', escopo: '', padrao: !(q.data ?? []).some((m) => m.padrao && !escopoDe(m)), ativo: true, config: { fotos_por_linha: 2 } }); }}>{t('modelo.novo')}</Botao>
      </div>
      <Aviso>{t('modelo.explica')}</Aviso>
      {erro && !ed && <Aviso tipo="erro">{erro}</Aviso>}
      <Cartao>
        {(q.data ?? []).length === 0 ? <p className="text-sm text-slate-500">{t('modelo.nenhum')}</p> : (
          <ul className="divide-y divide-slate-100">
            {q.data!.map((m) => (
              <li key={m.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                <div>
                  <div className="font-medium">{m.nome}</div>
                  <div className="text-xs text-slate-500">{nomeEscopo(m)}</div>
                </div>
                <div className="flex items-center gap-1">
                  {m.padrao && <Selo cor="verde">{t('modelo.padrao')}</Selo>}
                  {!m.ativo && <Selo>{t('admin.inativa')}</Selo>}
                  <Botao variante="fantasma" onClick={() => { setErro(''); setEd({ id: m.id, nome: m.nome, escopo: escopoDe(m), padrao: m.padrao, ativo: m.ativo, config: m.config ?? {} }); }}>{t('admin.editar')}</Botao>
                </div>
              </li>
            ))}
          </ul>
        )}
      </Cartao>

      <Modal aberto={ed !== null} titulo={ed?.id ? t('modelo.editar') : t('modelo.novo')} aoFechar={() => setEd(null)}>
        {ed && <form onSubmit={salvar} className="space-y-3">
          <Campo rotulo={t('admin.nome')} required minLength={2} maxLength={120} value={ed.nome} onChange={(e) => setEd({ ...ed, nome: e.target.value })} />
          <Selecao rotulo={t('modelo.vale')} value={ed.escopo} onChange={(e) => setEd({ ...ed, escopo: e.target.value })}>
            <option value="">{t('modelo.todaOrganizacao')}</option>
            {(empresas.data ?? []).filter((x) => x.tipo === 'construtora').map((x) => <option key={x.id} value={`empresa:${x.id}`}>{t('bloco.construtora')}: {x.nome_fantasia || x.razao_social}</option>)}
            {(obras.data ?? []).map((o) => <option key={o.id} value={`obra:${o.id}`}>{t('rel.obra')}: {o.codigo} - {o.nome}</option>)}
          </Selecao>
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={ed.padrao} onChange={(e) => setEd({ ...ed, padrao: e.target.checked })} />{t('modelo.usarComoPadrao')}</label>
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={ed.ativo} onChange={(e) => setEd({ ...ed, ativo: e.target.checked })} />{t('admin.ativa')}</label>
          <Selecao rotulo={t('modelo.layout')} value={ed.config.layout ?? 'padrao'} onChange={(e) => setCfg({ layout: e.target.value as 'padrao' | 'construtora' })}>
            <option value="padrao">{t('modelo.layoutOp.padrao')}</option>
            <option value="construtora">{t('modelo.layoutOp.construtora')}</option>
          </Selecao>
          <>
            {ed.config.layout === 'construtora' && <Aviso>{t('modelo.layoutExplica')}</Aviso>}
            <div className="grid grid-cols-[1fr_6rem] gap-3">
              <Campo rotulo={`${t('modelo.codigoDoc')} (${t('form.opcional')})`} maxLength={40} placeholder="PRO-0000" value={ed.config.codigo_documento ?? ''} onChange={(e) => setCfg({ codigo_documento: e.target.value })} />
              <Campo rotulo={t('modelo.revisaoDoc')} maxLength={10} placeholder="00" value={ed.config.revisao_documento ?? ''} onChange={(e) => setCfg({ revisao_documento: e.target.value })} />
            </div>
          </>
          {orgAtual && <CampoLogo id="modelo" rotulo={t('marca.doModelo')} org={orgAtual} caminho={ed.config.logo_path} aoSalvar={async (p) => setCfg({ logo_path: p ?? undefined })} />}
          <label className="flex min-h-11 items-center gap-2 text-sm"><input type="checkbox" checked={efetiva.logo_construtora} onChange={(e) => setCfg({ logo_construtora: e.target.checked })} />{t('modelo.logoConstrutora')}</label>
          <label className="flex min-h-11 items-center gap-2 text-sm"><input type="checkbox" checked={efetiva.catalogo_completo} onChange={(e) => setCfg({ catalogo_completo: e.target.checked })} />{t('modelo.catalogoCompleto')}</label>
          <Campo rotulo={`${t('modelo.titulo')} (${t('form.opcional')})`} maxLength={120} placeholder={t('rel.tituloDoc')} value={ed.config.titulo ?? ''} onChange={(e) => setCfg({ titulo: e.target.value })} />
          <Campo rotulo={`${t('modelo.subtitulo')} (${t('form.opcional')})`} maxLength={200} value={ed.config.subtitulo ?? ''} onChange={(e) => setCfg({ subtitulo: e.target.value })} />
          <fieldset className="space-y-1">
            <legend className="text-sm font-medium text-slate-700">{t('modelo.areas')}</legend>
            <p className="text-xs text-slate-500">{t('modelo.areasExplica')}</p>
            {(areas.data ?? []).filter((a) => a.ativa).map((a) => (
              <label key={a.id} className="flex items-center gap-2 text-sm">
                <input type="checkbox" checked={Boolean(ed.config.areas?.includes(a.chave))}
                  onChange={(e) => setCfg({ areas: e.target.checked ? [...(ed.config.areas ?? []), a.chave] : (ed.config.areas ?? []).filter((x) => x !== a.chave) })} />
                {textoI18n(a.nome_i18n, lng)}
              </label>
            ))}
          </fieldset>
          <fieldset className="space-y-1">
            <legend className="text-sm font-medium text-slate-700">{t('modelo.secoes')}</legend>
            {SECOES.map((s) => (
              <label key={s} className="flex items-center gap-2 text-sm">
                <input type="checkbox" checked={efetiva.secoes[s]} onChange={(e) => setCfg({ secoes: { ...efetiva.secoes, [s]: e.target.checked } })} />
                {t(`modelo.secao.${s}`)}
              </label>
            ))}
          </fieldset>
          <fieldset className="space-y-1">
            <legend className="text-sm font-medium text-slate-700">{t('modelo.campos')}</legend>
            <p className="text-xs text-slate-500">{t('modelo.camposExplica')}</p>
            {CAMPOS_OCULTAVEIS.map((c) => (
              <label key={c} className="flex items-center gap-2 text-sm">
                <input type="checkbox" checked={!efetiva.campos_ocultos.includes(c)} onChange={(e) => setCfg({ campos_ocultos: e.target.checked ? efetiva.campos_ocultos.filter((x) => x !== c) : [...efetiva.campos_ocultos, c] })} />
                {t(`modelo.campo.${c}`)}
              </label>
            ))}
          </fieldset>
          <Selecao rotulo={t('modelo.fotosPorLinha')} value={ed.config.fotos_por_linha ?? 2} onChange={(e) => setCfg({ fotos_por_linha: Number(e.target.value) as 1 | 2 | 3 })}>
            {[1, 2, 3].map((n) => <option key={n} value={n}>{n}</option>)}
          </Selecao>
          {efetiva.secoes.assinaturas && (
            <fieldset className="space-y-2">
              <legend className="text-sm font-medium text-slate-700">{t('modelo.assinaturas')}</legend>
              {assinaturas.map((v, i) => (
                <Campo key={i} rotulo={t('modelo.assinaturaN', { n: i + 1 })} maxLength={120} value={v} placeholder={t('modelo.assinaturaDica')}
                  onChange={(e) => { const l = [...assinaturas]; l[i] = e.target.value; setCfg({ assinaturas: l }); }} />
              ))}
            </fieldset>
          )}
          <Campo rotulo={`${t('modelo.rodape')} (${t('form.opcional')})`} maxLength={300} value={ed.config.rodape ?? ''} onChange={(e) => setCfg({ rodape: e.target.value })} />
          {erro && <Aviso tipo="erro">{erro}</Aviso>}
          <div className="flex justify-end gap-2">
            <Botao type="button" variante="secundario" onClick={() => setEd(null)}>{t('app.cancelar')}</Botao>
            <Botao type="submit" carregando={ocupado}>{t('app.salvar')}</Botao>
          </div>
        </form>}
      </Modal>
    </div>
  );
}
