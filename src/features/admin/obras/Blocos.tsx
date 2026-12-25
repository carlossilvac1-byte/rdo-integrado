import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowDown, ArrowUp, Plus, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Aviso, Botao, Modal } from '@/components/ui';
import { obterTrechos } from '@/lib/dados';
import { mensagemDeErro } from '@/lib/erros';
import { supabase } from '@/lib/supabase';

/** Blocos da obra (ex.: linha e seccionamento): cada um com tabela de atividades e comentários próprios no RDO. */
export function Blocos({ org, obra, catalogos, aoFechar }: { org: string; obra: { id: string; codigo: string }; catalogos: { valor: string; texto: string }[]; aoFechar: () => void }) {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['trechos', obra.id], queryFn: () => obterTrechos(obra.id) });
  const [ed, setEd] = useState<{ id?: string; nome: string; catalogo: string }[] | null>(null);
  const [erro, setErro] = useState('');
  const [ocupado, setOcupado] = useState(false);
  const linhas = ed ?? (q.data ?? []).map((x) => ({ id: x.id, nome: x.nome, catalogo: x.catalogo ?? '' }));
  const mudar = (i: number, p: Partial<(typeof linhas)[number]>) => setEd(linhas.map((l, j) => (j === i ? { ...l, ...p } : l)));
  const mover = (i: number, d: number) => { const n = [...linhas]; const [x] = n.splice(i, 1); n.splice(i + d, 0, x!); setEd(n); };

  async function salvar() {
    setErro('');
    if (linhas.some((l) => !l.nome.trim())) return setErro(t('bloco.semNome'));
    setOcupado(true);
    try {
      for (const antigo of q.data ?? []) if (!linhas.some((l) => l.id === antigo.id)) {
        const r = await supabase.from('trechos').update({ excluido_em: new Date().toISOString() }).eq('id', antigo.id);
        if (r.error) throw r.error;
      }
      for (const [i, l] of linhas.entries()) {
        const corpo = { nome: l.nome.trim(), catalogo: l.catalogo || null, ordem: i + 1 };
        const r = l.id ? await supabase.from('trechos').update(corpo).eq('id', l.id) : await supabase.from('trechos').insert({ ...corpo, organizacao_id: org, obra_id: obra.id });
        if (r.error) throw r.error;
      }
      await qc.invalidateQueries({ queryKey: ['trechos'] });
      aoFechar();
    } catch (e) { setErro(mensagemDeErro(e)); }
    setOcupado(false);
  }
  const campo = 'w-full rounded-lg border-0 bg-white px-3 py-2.5 text-base ring-1 ring-inset ring-slate-300 sm:text-sm';
  return (
    <Modal aberto titulo={t('bloco.titulo', { obra: obra.codigo })} aoFechar={aoFechar}
      rodape={<><Botao variante="secundario" onClick={aoFechar}>{t('app.cancelar')}</Botao><Botao carregando={ocupado} onClick={() => void salvar()}>{t('app.salvar')}</Botao></>}>
      <Aviso>{t('bloco.explica')}</Aviso>
      <ul className="space-y-3">
        {linhas.map((l, i) => (
          <li key={l.id ?? `n${i}`} className="space-y-2 rounded-lg bg-fundo p-3">
            <input aria-label={t('bloco.nome')} placeholder={t('bloco.exemplo')} maxLength={120} className={campo} value={l.nome} onChange={(e) => mudar(i, { nome: e.target.value })} />
            <div className="flex gap-1">
              <select aria-label={t('bloco.catalogo')} className={campo} value={l.catalogo} onChange={(e) => mudar(i, { catalogo: e.target.value })}>
                <option value="">{t('bloco.catalogoObra')}</option>{catalogos.map((c) => <option key={c.valor} value={c.valor}>{c.texto}</option>)}
              </select>
              <Botao variante="fantasma" aria-label={t('admin.subir')} disabled={i === 0} icone={<ArrowUp className="h-4 w-4" />} onClick={() => mover(i, -1)} />
              <Botao variante="fantasma" aria-label={t('admin.descer')} disabled={i === linhas.length - 1} icone={<ArrowDown className="h-4 w-4" />} onClick={() => mover(i, 1)} />
              <Botao variante="fantasma" className="text-red-700" aria-label={t('admin.remover')} icone={<Trash2 className="h-4 w-4" />} onClick={() => setEd(linhas.filter((_, j) => j !== i))} />
            </div>
          </li>))}
      </ul>
      <Botao variante="secundario" icone={<Plus className="h-4 w-4" />} onClick={() => setEd([...linhas, { nome: '', catalogo: '' }])}>{t('bloco.novo')}</Botao>
      {erro && <Aviso tipo="erro">{erro}</Aviso>}
    </Modal>
  );
}
