import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Archive, ArchiveRestore, ArrowLeft, Layers3, Pencil, Plus, TowerControl } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { Aviso, Botao, Campo, Cartao, Modal, Selecao, Selo } from '@/components/ui';
import { useAuth } from '@/features/auth/useAuth';
import { obterEmpresas } from '@/lib/dados';
import { useAtividades } from '@/features/rdo/hooks';
import { Blocos } from './Blocos';
import { mensagemDeErro } from '@/lib/erros';
import { supabase } from '@/lib/supabase';

interface Projeto { id: string; codigo: string; nome: string; tensao_kv: number | null; status: string }
interface ObraAdm { id: string; projeto_id: string; codigo: string; nome: string; tensao_kv: number | null; inicio_previsto: string | null; termino_previsto: string | null; status: string;
  contrato?: string | null; cliente?: string | null; data_ordem_servico?: string | null; horario_trabalho?: string | null; construtora_id?: string | null; catalogo?: string | null }
type Edicao = { tipo: 'projeto'; item?: Projeto } | { tipo: 'obra'; item?: ObraAdm; projeto?: string } | null;

export default function Obras() {
  const { t } = useTranslation();
  const { orgAtual } = useAuth();
  const qc = useQueryClient();
  const [edicao, setEdicao] = useState<Edicao>(null);
  const [form, setForm] = useState<Record<string, string>>({});
  const [erro, setErro] = useState('');
  const [blocos, setBlocos] = useState<ObraAdm | null>(null);
  const empresas = useQuery({ queryKey: ['empresas', orgAtual], queryFn: () => obterEmpresas(orgAtual!), enabled: Boolean(orgAtual) });
  const atividades = useAtividades();
  const catalogos = [...new Set((atividades.data ?? []).map((a) => a.catalogo).filter((c): c is string => Boolean(c)))].map((c) => ({ valor: c, texto: t(`prod.catalogos.${c}`, { defaultValue: c }) }));
  const [ocupado, setOcupado] = useState(false);

  const dados = useQuery({
    queryKey: ['admin-obras', orgAtual], enabled: Boolean(orgAtual),
    queryFn: async () => {
      const [p, o] = await Promise.all([
        supabase.from('projetos').select('id,codigo,nome,tensao_kv,status').eq('organizacao_id', orgAtual!).is('excluido_em', null).order('codigo'),
        supabase.from('obras').select('id,projeto_id,codigo,nome,tensao_kv,inicio_previsto,termino_previsto,status,contrato,cliente,data_ordem_servico,horario_trabalho,construtora_id,catalogo').eq('organizacao_id', orgAtual!).is('excluido_em', null).order('codigo'),
      ]);
      if (p.error) throw p.error; if (o.error) throw o.error;
      return { projetos: p.data as Projeto[], obras: o.data as ObraAdm[] };
    },
  });

  function abrir(e: Edicao) {
    setErro(''); setEdicao(e);
    if (e?.tipo === 'projeto') setForm({ codigo: e.item?.codigo ?? '', nome: e.item?.nome ?? '', tensao_kv: e.item?.tensao_kv?.toString() ?? '' });
    if (e?.tipo === 'obra') setForm({
      projeto_id: e.item?.projeto_id ?? e.projeto ?? dados.data?.projetos[0]?.id ?? '', codigo: e.item?.codigo ?? '', nome: e.item?.nome ?? '',
      tensao_kv: e.item?.tensao_kv?.toString() ?? '', inicio_previsto: e.item?.inicio_previsto ?? '', termino_previsto: e.item?.termino_previsto ?? '',
      contrato: e.item?.contrato ?? '', cliente: e.item?.cliente ?? '', data_ordem_servico: e.item?.data_ordem_servico ?? '',
      horario_trabalho: e.item?.horario_trabalho ?? '', construtora_id: e.item?.construtora_id ?? '', catalogo: e.item?.catalogo ?? '',
    });
  }

  async function salvar(ev: FormEvent) {
    ev.preventDefault();
    if (!edicao) return;
    setOcupado(true); setErro('');
    const tensao = form.tensao_kv ? Number(form.tensao_kv) : null;
    const tabela = edicao.tipo === 'projeto' ? 'projetos' : 'obras';
    const valores = edicao.tipo === 'projeto'
      ? { codigo: form.codigo!.trim(), nome: form.nome!.trim(), tensao_kv: tensao }
      : { projeto_id: form.projeto_id, codigo: form.codigo!.trim(), nome: form.nome!.trim(), tensao_kv: tensao,
          inicio_previsto: form.inicio_previsto || null, termino_previsto: form.termino_previsto || null,
          contrato: form.contrato?.trim() || null, cliente: form.cliente?.trim() || null,
          data_ordem_servico: form.data_ordem_servico || null, horario_trabalho: form.horario_trabalho?.trim() || null,
          construtora_id: form.construtora_id || null, catalogo: form.catalogo || null };
    const r = edicao.item
      ? await supabase.from(tabela).update(valores).eq('id', edicao.item.id)
      : await supabase.from(tabela).insert({ ...valores, organizacao_id: orgAtual });
    setOcupado(false);
    if (r.error) return setErro(r.error.code === '23505' ? t('admin.obras.codigoRepetido') : mensagemDeErro(r.error));
    setEdicao(null);
    await qc.invalidateQueries({ queryKey: ['admin-obras'] });
    await qc.invalidateQueries({ queryKey: ['obras'] });
  }

  async function alternarObra(o: ObraAdm) {
    const r = await supabase.from('obras').update({ status: o.status === 'ativa' ? 'arquivada' : 'ativa' }).eq('id', o.id);
    if (r.error) return setErro(mensagemDeErro(r.error));
    await qc.invalidateQueries({ queryKey: ['admin-obras'] });
    await qc.invalidateQueries({ queryKey: ['obras'] });
  }

  const set = (k: string) => (e: { target: { value: string } }) => setForm((f) => ({ ...f, [k]: e.target.value }));

  return (
    <div className="space-y-4">
      <Link to="/admin" className="inline-flex items-center gap-1 text-sm text-marinho"><ArrowLeft className="h-4 w-4" /> {t('menu.administracao')}</Link>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-2xl font-bold text-marinho">{t('admin.secoes.obras')}</h1>
        <Botao icone={<Plus className="h-4 w-4" />} onClick={() => abrir({ tipo: 'projeto' })}>{t('admin.obras.novoProjeto')}</Botao>
      </div>
      {erro && !edicao && <Aviso tipo="erro">{erro}</Aviso>}
      {dados.data?.projetos.length === 0 && <Aviso>{t('admin.obras.comeceProjeto')}</Aviso>}
      {dados.data?.projetos.map((p) => (
        <Cartao key={p.id} titulo={<span>{p.codigo} — {p.nome}{p.tensao_kv ? ` · ${p.tensao_kv} kV` : ''}</span>}
          acao={<div className="flex gap-1">
            <Botao variante="fantasma" aria-label={t('admin.editar')} icone={<Pencil className="h-4 w-4" />} onClick={() => abrir({ tipo: 'projeto', item: p })} />
            <Botao variante="secundario" icone={<Plus className="h-4 w-4" />} onClick={() => abrir({ tipo: 'obra', projeto: p.id })}>{t('admin.obras.novaObra')}</Botao>
          </div>}>
          <ul className="divide-y divide-slate-100">
            {dados.data.obras.filter((o) => o.projeto_id === p.id).map((o) => (
              <li key={o.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                <div className="min-w-0">
                  <div className="font-medium">{o.codigo} — {o.nome}</div>
                  <div className="text-xs text-slate-500">{[o.inicio_previsto, o.termino_previsto].filter(Boolean).join(' → ')}</div>
                </div>
                <div className="flex items-center gap-1">
                  <Selo cor={o.status === 'ativa' ? 'verde' : 'cinza'}>{t(`admin.obras.status.${o.status}`)}</Selo>
                  <Link to={`/admin/obras/${o.id}/torres`} className="inline-flex min-h-11 items-center gap-1 rounded-lg px-2 text-sm text-marinho hover:bg-marinho-50">
                    <TowerControl className="h-4 w-4" aria-hidden /> {t('admin.obras.torres')}
                  </Link>
                  <Botao variante="fantasma" icone={<Layers3 className="h-4 w-4" />} onClick={() => setBlocos(o)}>{t('bloco.blocos')}</Botao>
                  <Botao variante="fantasma" aria-label={t('admin.editar')} icone={<Pencil className="h-4 w-4" />} onClick={() => abrir({ tipo: 'obra', item: o })} />
                  <Botao variante="fantasma" aria-label={o.status === 'ativa' ? t('admin.obras.arquivar') : t('admin.obras.reativar')}
                    icone={o.status === 'ativa' ? <Archive className="h-4 w-4" /> : <ArchiveRestore className="h-4 w-4" />} onClick={() => void alternarObra(o)} />
                </div>
              </li>
            ))}
          </ul>
        </Cartao>
      ))}

      {blocos && orgAtual && <Blocos org={orgAtual} obra={blocos} catalogos={catalogos} aoFechar={() => setBlocos(null)} />}
      <Modal aberto={edicao !== null} aoFechar={() => setEdicao(null)}
        titulo={edicao?.tipo === 'projeto' ? t('admin.obras.projeto') : t('admin.obras.obra')}>
        <form onSubmit={salvar} className="space-y-3">
          {edicao?.tipo === 'obra' && (
            <Selecao rotulo={t('admin.obras.projeto')} value={form.projeto_id} onChange={set('projeto_id')}>
              {dados.data?.projetos.map((p) => <option key={p.id} value={p.id}>{p.codigo} — {p.nome}</option>)}
            </Selecao>
          )}
          <Campo rotulo={t('admin.obras.codigo')} required maxLength={30} value={form.codigo ?? ''} onChange={set('codigo')} />
          <Campo rotulo={t('admin.obras.nome')} required maxLength={200} value={form.nome ?? ''} onChange={set('nome')} />
          <Campo rotulo={t('admin.obras.tensao')} type="number" min={1} step="0.1" value={form.tensao_kv ?? ''} onChange={set('tensao_kv')} />
          {edicao?.tipo === 'obra' && <div className="grid grid-cols-2 gap-3">
            <Campo rotulo={t('admin.obras.inicio')} type="date" value={form.inicio_previsto ?? ''} onChange={set('inicio_previsto')} />
            <Campo rotulo={t('admin.obras.termino')} type="date" value={form.termino_previsto ?? ''} onChange={set('termino_previsto')} />
          </div>}
          {edicao?.tipo === 'obra' && <>
            <p className="pt-1 text-xs font-semibold uppercase text-slate-500">{t('admin.obras.dadosContrato')}</p>
            <Selecao rotulo={t('bloco.construtora')} value={form.construtora_id ?? ''} onChange={set('construtora_id')}>
              <option value="">{t('bloco.naoDefinida')}</option>
              {(empresas.data ?? []).filter((x) => x.tipo === 'construtora' && (x.ativa || x.id === form.construtora_id)).map((x) => <option key={x.id} value={x.id}>{x.nome_fantasia || x.razao_social}</option>)}
            </Selecao>
            <Selecao rotulo={t('bloco.catalogo')} value={form.catalogo ?? ''} onChange={set('catalogo')}>
              <option value="">{t('bloco.todasAtividades')}</option>
              {catalogos.map((c) => <option key={c.valor} value={c.valor}>{c.texto}</option>)}
            </Selecao>
            <Campo rotulo={t('admin.obras.contrato')} maxLength={120} value={form.contrato ?? ''} onChange={set('contrato')} />
            <Campo rotulo={t('admin.obras.cliente')} maxLength={120} value={form.cliente ?? ''} onChange={set('cliente')} />
            <div className="grid grid-cols-2 gap-3">
              <Campo rotulo={t('admin.obras.dataOs')} type="date" value={form.data_ordem_servico ?? ''} onChange={set('data_ordem_servico')} />
              <Campo rotulo={t('admin.obras.horario')} maxLength={40} placeholder="07:00 às 16:00" value={form.horario_trabalho ?? ''} onChange={set('horario_trabalho')} />
            </div>
          </>}
          {erro && <Aviso tipo="erro">{erro}</Aviso>}
          <div className="flex justify-end gap-2">
            <Botao type="button" variante="secundario" onClick={() => setEdicao(null)}>{t('app.cancelar')}</Botao>
            <Botao type="submit" carregando={ocupado}>{t('app.salvar')}</Botao>
          </div>
        </form>
      </Modal>
    </div>
  );
}
