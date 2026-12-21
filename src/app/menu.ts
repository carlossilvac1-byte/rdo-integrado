import { ClipboardList, Home, Settings, ShieldCheck, type LucideIcon } from 'lucide-react';
import { ehAdministrador, podeEmAlgumaObra, type Contexto } from '@/lib/permissions';

export interface ItemMenu {
  id: string;
  rotulo: string; // chave i18n
  rota: string;
  icone: LucideIcon;
  visivel: (ctx: Contexto, org: string | null) => boolean;
}

/**
 * Somente itens com funcionalidade real entram no menu. Ocorrências,
 * Pendências e Relatórios avulsos entram quando as respectivas etapas
 * forem entregues (o PDF e o WhatsApp já estão no painel do RDO).
 */
export const MENU: ItemMenu[] = [
  { id: 'inicio', rotulo: 'menu.inicio', rota: '/', icone: Home, visivel: () => true },
  { id: 'rdos', rotulo: 'menu.rdos', rota: '/rdos', icone: ClipboardList, visivel: (ctx, org) => podeEmAlgumaObra(ctx, org, 'obra.ver') },
  { id: 'admin', rotulo: 'menu.administracao', rota: '/admin', icone: ShieldCheck, visivel: (ctx, org) => ehAdministrador(ctx, org) },
  { id: 'configuracoes', rotulo: 'menu.configuracoes', rota: '/configuracoes', icone: Settings, visivel: () => true },
];

export function menuVisivel(ctx: Contexto, org: string | null): ItemMenu[] {
  return MENU.filter((i) => i.visivel(ctx, org));
}
