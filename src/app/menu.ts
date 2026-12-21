import { Home, Settings, ShieldCheck, type LucideIcon } from 'lucide-react';
import { ehAdministrador, podeNaOrganizacao, type Contexto } from '@/lib/permissions';

export interface ItemMenu {
  id: string;
  rotulo: string; // chave i18n
  rota: string;
  icone: LucideIcon;
  visivel: (ctx: Contexto, org: string | null) => boolean;
}

/**
 * Somente itens com funcionalidade real entram no menu. Os módulos do menu
 * principal da especificação (Dashboard, Obras, RDOs, Áreas, Ocorrências,
 * Pendências, Relatórios) são adicionados aqui à medida que cada etapa
 * os entrega — nunca como tela ilustrativa.
 */
export const MENU: ItemMenu[] = [
  { id: 'inicio', rotulo: 'menu.inicio', rota: '/', icone: Home, visivel: () => true },
  {
    id: 'acessos', rotulo: 'menu.acessos', rota: '/admin/acessos', icone: ShieldCheck,
    visivel: (ctx, org) => ehAdministrador(ctx, org) && podeNaOrganizacao(ctx, org, 'admin.usuarios'),
  },
  { id: 'configuracoes', rotulo: 'menu.configuracoes', rota: '/configuracoes', icone: Settings, visivel: () => true },
];

export function menuVisivel(ctx: Contexto, org: string | null): ItemMenu[] {
  return MENU.filter((i) => i.visivel(ctx, org));
}
