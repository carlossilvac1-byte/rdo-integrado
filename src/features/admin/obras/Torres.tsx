import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, Download, Trash2, Upload } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useParams } from 'react-router-dom';
import { AreaTexto, Aviso, Botao, Cartao } from '@/components/ui';
import { useAuth } from '@/features/auth/useAuth';
import { mensagemDeErro } from '@/lib/erros';
import { supabase } from '@/lib/supabase';
import { interpretarTorres } from './torres';
import { ImportarListaConstrucao } from './ImportarListaConstrucao';
import { csvTorres, type TorreCompleta } from './exportarTorres';

const IMPEDIMENTOS = ['projeto', 'fundiario', 'equipe_campo', 'situacao_combinada', 'ambiental'] as const;

export default function Torres() {
  const { obra = '' } = useParams();
  const { t, i18n } = useTranslation();
  const { orgAtual } = useAuth();
  const qc = useQueryClient();
  const [texto, setTexto] = useState('');
  const [msg, setMsg] = useState<{ tipo: 'erro' | 'sucesso'; texto: string } | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const q = useQuery({
    queryKey: ['admin-torres', obra],
    queryFn: async () => {
      const [o, e] = await Promise.all([
        supabase.from('obras').select('codigo,nome').eq('id', obra).single(),
        supabase.from('estruturas').select('id,numero,tipo,latitude,longitude,operacao,progressiva_m,utm_e,utm_n,utm_fuso,cota_m,deflexao,vao_vante_m,altura_util_m,altura_total_m,extensao_m,pe_referencia,dados,impedimento').eq('obra_id', obra).is('excluido_em', null).order('ordem').order('numero'),
      ]);
      if (o.error) throw o.error; if (e.error) throw e.error;
      return { obra: o.data, torres: e.data as TorreCompleta[] };
    },
  });
  const previa = texto.trim() ? interpretarTorres(texto, q.data?.torres.map((x) => x.numero)) : null;

  async function importar() {
    if (!previa?.torres.length) return;
    setOcupado(true); setMsg(null);
    const base = q.data?.torres.length ?? 0;
    const r = await supabase.from('estruturas').insert(previa.torres.map((x, i) => ({ ...x, obra_id: obra, organizacao_id: orgAtual, ordem: base + i + 1 })));
    setOcupado(false);
    if (r.error) return setMsg({ tipo: 'erro', texto: mensagemDeErro(r.error) });
    setMsg({ tipo: 'sucesso', texto: t('admin.torres.importadas', { count: previa.torres.length }) });
    setTexto('');
    await qc.invalidateQueries({ queryKey: ['admin-torres', obra] });
    await qc.invalidateQueries({ queryKey: ['estruturas', obra] });
  }

  async function recarregar(texto: string) {
    setMsg({ tipo: 'sucesso', texto });
    await qc.invalidateQueries({ queryKey: ['admin-torres', obra] });
    await qc.invalidateQueries({ queryKey: ['estruturas', obra] });
  }

  function exportar() {
    if (!q.data?.torres.length) return;
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([csvTorres(q.data.torres, (k) => t(`lista.campo.${k}`))], { type: 'text/csv;charset=utf-8' }));
    a.download = `torres_${q.data.obra.codigo}.csv`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }

  async function definirImpedimento(id: string, valor: string) {
    const r = await supabase.from('estruturas').update({ impedimento: valor || null }).eq('id', id);
    if (r.error) return setMsg({ tipo: 'erro', texto: mensagemDeErro(r.error) });
    await qc.invalidateQueries({ queryKey: ['admin-torres', obra] });
  }

  async function remover(id: string) {
    const r = await supabase.from('estruturas').update({ excluido_em: new Date().toISOString() }).eq('id', id);
    if (r.error) return setMsg({ tipo: 'erro', texto: mensagemDeErro(r.error) });
    await qc.invalidateQueries({ queryKey: ['admin-torres', obra] });
    await qc.invalidateQueries({ queryKey: ['estruturas', obra] });
  }

  return (
    <div className="space-y-4">
      <Link to="/admin/obras" className="inline-flex items-center gap-1 text-sm text-marinho"><ArrowLeft className="h-4 w-4" /> {t('admin.secoes.obras')}</Link>
      <h1 className="text-2xl font-bold text-marinho">{t('admin.obras.torres')} · {q.data?.obra.codigo}</h1>
      {msg && <Aviso tipo={msg.tipo}>{msg.texto}</Aviso>}
      <ImportarListaConstrucao obra={obra} existentes={q.data?.torres.map((x) => x.numero) ?? []}
        fusoAtual={q.data?.torres.find((x) => x.utm_fuso)?.utm_fuso ?? null} aoImportar={(m) => void recarregar(m)} />
      <Cartao titulo={t('admin.torres.importar')}>
        <AreaTexto rotulo={t('admin.torres.colar')} rows={5} placeholder={'T-001;Ancoragem;-7.55;-45.24\nT-002;Suspensão'} value={texto} onChange={(e) => setTexto(e.target.value)} />
        {previa && <div className="mt-2 space-y-2 text-sm">
          <p>{t('admin.torres.previa', { count: previa.torres.length })}</p>
          {previa.erros.length > 0 && <Aviso tipo="erro">{previa.erros.join(' · ')}</Aviso>}
        </div>}
        <Botao className="mt-3" icone={<Upload className="h-4 w-4" />} carregando={ocupado} disabled={!previa?.torres.length} onClick={() => void importar()}>
          {t('admin.torres.confirmar')}
        </Botao>
      </Cartao>
      <Cartao titulo={t('admin.torres.cadastradas', { count: q.data?.torres.length ?? 0 })}
        acao={<Botao variante="secundario" icone={<Download className="h-4 w-4" />} disabled={!q.data?.torres.length} onClick={exportar}>{t('app.exportarExcel')}</Botao>}>
        <ul className="divide-y divide-slate-100 text-sm">
          {q.data?.torres.map((x) => (
            <li key={x.id} className="flex items-center justify-between gap-2 py-1.5">
              <span className="min-w-0">
                <b>{x.numero}</b>{x.tipo ? ` · ${x.tipo}` : ''}
                <span className="block text-xs text-slate-500">
                  {[x.progressiva_m != null && `${t('lista.campo.progressiva_m')} ${Number(x.progressiva_m).toLocaleString(i18n.language)}`,
                    x.vao_vante_m != null && `${t('lista.campo.vao_vante_m')} ${Number(x.vao_vante_m).toLocaleString(i18n.language)}`,
                    x.altura_util_m != null && `${t('lista.campo.altura_util_m')} ${Number(x.altura_util_m).toLocaleString(i18n.language)}`,
                    x.latitude != null && `${Number(x.latitude).toFixed(5)}, ${Number(x.longitude).toFixed(5)}`].filter(Boolean).join(' · ')}
                </span>
              </span>
              <span className="flex shrink-0 items-center gap-1">
                <select aria-label={t('imp.rotuloTorre', { torre: x.numero })} value={(x as { impedimento?: string | null }).impedimento ?? ''}
                  onChange={(e) => void definirImpedimento(x.id, e.target.value)}
                  className={`max-w-[9.5rem] rounded-lg border-slate-300 py-1 text-xs ${(x as { impedimento?: string | null }).impedimento ? 'bg-amber-50 text-amber-800' : ''}`}>
                  <option value="">{t('imp.liberada')}</option>
                  {IMPEDIMENTOS.map((k) => <option key={k} value={k}>{t(`imp.tipo.${k}`)}</option>)}
                </select>
                <button aria-label={t('admin.remover')} onClick={() => void remover(x.id)} className="rounded p-2 text-red-600 hover:bg-red-50"><Trash2 className="h-4 w-4" /></button>
              </span>
            </li>
          ))}
        </ul>
      </Cartao>
    </div>
  );
}
