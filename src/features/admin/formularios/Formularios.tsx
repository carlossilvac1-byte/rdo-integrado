import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, ChevronRight, Plus } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useNavigate } from 'react-router-dom';
import { Aviso, Botao, Campo, Cartao, Modal, Selecao, Selo } from '@/components/ui';
import { useAuth } from '@/features/auth/useAuth';
import { textoI18n } from '@/i18n';
import { chaveDoRotulo } from '@/lib/esquema';
import { mensagemDeErro } from '@/lib/erros';
import { supabase } from '@/lib/supabase';

interface FormAdm { id: string; area_id: string; chave: string; nome_i18n: Record<string, string>; ativo: boolean; rascunho: unknown; versao: { numero: number; esquema: unknown } | null }

export default function Formularios() {
  const { t, i18n } = useTranslation();
  const lng = i18n.language;
  const { orgAtual } = useAuth();
  const nav = useNavigate();
  const qc = useQueryClient();
  const [novo, setNovo] = useState<{ area: string; nome: string } | null>(null);
  const [erro, setErro] = useState('');
  const q = useQuery({
    queryKey: ['admin-forms', orgAtual], enabled: Boolean(orgAtual),
    queryFn: async () => {
      const [f, a] = await Promise.all([
        supabase.from('formularios').select('id,area_id,chave,nome_i18n,ativo,rascunho,versao:formulario_versoes!formularios_versao_publicada_fk(numero,esquema)').eq('organizacao_id', orgAtual!).is('excluido_em', null).order('ordem').order('chave'),
        supabase.from('areas').select('id,nome_i18n,ordem,ativa').eq('organizacao_id', orgAtual!).is('excluido_em', null).order('ordem'),
      ]);
      if (f.error) throw f.error; if (a.error) throw a.error;
      return { forms: f.data as unknown as FormAdm[], areas: a.data as { id: string; nome_i18n: Record<string, string>; ativa: boolean }[] };
    },
  });

  async function criar(e: FormEvent) {
    e.preventDefault();
    if (!novo) return;
    setErro('');
    const nome = novo.nome.trim();
    const r = await supabase.from('formularios').insert({
      organizacao_id: orgAtual, area_id: novo.area, chave: `${chaveDoRotulo(nome)}_${Date.now().toString(36).slice(-4)}`,
      nome_i18n: { 'pt-BR': nome },
      rascunho: { secoes: [{ chave: 'principal', titulo: { 'pt-BR': 'Dados' }, campos: [] }] },
    }).select('id').single();
    if (r.error) return setErro(mensagemDeErro(r.error));
    await qc.invalidateQueries({ queryKey: ['admin-forms'] });
    nav(`/admin/formularios/${r.data.id}`);
  }

  return (
    <div className="space-y-4">
      <Link to="/admin" className="inline-flex items-center gap-1 text-sm text-marinho"><ArrowLeft className="h-4 w-4" /> {t('menu.administracao')}</Link>
      <div className="flex items-center justify-between gap-2">
        <h1 className="text-2xl font-bold text-marinho">{t('admin.secoes.formularios')}</h1>
        <Botao icone={<Plus className="h-4 w-4" />} onClick={() => setNovo({ area: q.data?.areas[0]?.id ?? '', nome: '' })}>{t('admin.forms.novo')}</Botao>
      </div>
      <Aviso>{t('admin.forms.explica')}</Aviso>
      {q.data?.areas.map((a) => {
        const fs = q.data.forms.filter((f) => f.area_id === a.id);
        return (
          <Cartao key={a.id} titulo={textoI18n(a.nome_i18n, lng)}>
            {fs.length === 0 ? <p className="text-sm text-slate-500">{t('admin.forms.nenhum')}</p> : (
              <ul className="divide-y divide-slate-100">
                {fs.map((f) => {
                  const alterado = JSON.stringify(f.rascunho) !== JSON.stringify(f.versao?.esquema);
                  return (
                    <li key={f.id}>
                      <Link to={`/admin/formularios/${f.id}`} className="flex items-center justify-between gap-2 py-2">
                        <span className="font-medium">{textoI18n(f.nome_i18n, lng)}</span>
                        <span className="flex items-center gap-1">
                          {f.versao ? <Selo cor="verde">v{f.versao.numero}</Selo> : <Selo cor="amarelo">{t('admin.forms.naoPublicado')}</Selo>}
                          {f.versao && alterado && <Selo cor="amarelo">{t('admin.forms.rascunhoAlterado')}</Selo>}
                          {!f.ativo && <Selo>{t('admin.inativa')}</Selo>}
                          <ChevronRight className="h-4 w-4 text-slate-400" aria-hidden />
                        </span>
                      </Link>
                    </li>
                  );
                })}
              </ul>
            )}
          </Cartao>
        );
      })}
      <Modal aberto={novo !== null} titulo={t('admin.forms.novo')} aoFechar={() => setNovo(null)}>
        <form onSubmit={criar} className="space-y-3">
          <Selecao rotulo={t('admin.acessos.area')} value={novo?.area ?? ''} onChange={(e) => setNovo((n) => n && { ...n, area: e.target.value })}>
            {q.data?.areas.map((a) => <option key={a.id} value={a.id}>{textoI18n(a.nome_i18n, lng)}</option>)}
          </Selecao>
          <Campo rotulo={t('admin.nome')} required minLength={3} value={novo?.nome ?? ''} onChange={(e) => setNovo((n) => n && { ...n, nome: e.target.value })} />
          {erro && <Aviso tipo="erro">{erro}</Aviso>}
          <div className="flex justify-end gap-2">
            <Botao type="button" variante="secundario" onClick={() => setNovo(null)}>{t('app.cancelar')}</Botao>
            <Botao type="submit">{t('admin.forms.criar')}</Botao>
          </div>
        </form>
      </Modal>
    </div>
  );
}
