import { supabase } from './supabase';

export interface Obra { id: string; codigo: string; nome: string; status: string }
export interface Area { id: string; chave: string; nome_i18n: Record<string, string>; icone: string; ordem: number }
export interface Perfil { id: string; chave: string; nome_i18n: Record<string, string>; sistema: boolean }

export async function listarObras(org: string): Promise<Obra[]> {
  const { data, error } = await supabase.from('obras').select('id,codigo,nome,status')
    .eq('organizacao_id', org).is('excluido_em', null).order('codigo');
  if (error) throw error;
  return data ?? [];
}

export async function listarAreas(org: string): Promise<Area[]> {
  const { data, error } = await supabase.from('areas').select('id,chave,nome_i18n,icone,ordem')
    .eq('organizacao_id', org).eq('ativa', true).is('excluido_em', null).order('ordem');
  if (error) throw error;
  return data ?? [];
}

export async function listarPerfis(org: string): Promise<Perfil[]> {
  const { data, error } = await supabase.from('perfis_acesso').select('id,chave,nome_i18n,sistema')
    .eq('organizacao_id', org).eq('ativo', true).is('excluido_em', null).order('chave');
  if (error) throw error;
  return data ?? [];
}
