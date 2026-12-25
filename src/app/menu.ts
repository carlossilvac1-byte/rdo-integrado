import { BarChart3, ClipboardList, FileText, Home, Settings, ShieldCheck, Siren, type LucideIcon } from 'lucide-react';
import { ehAdministrador, podeEmAlgumaObra, type Contexto } from '@/lib/permissions';

export interface ItemMenu {
  id: string;
  rotulo: string; // chave i18n
  rota: string;
  rotuloCurto?: string; // barra inferior do celular
  icone: LucideIcon;
  foraDaBarra?: boolean;      // no celular fica no cabeçalho
  visivel: (ctx: Contexto, org: string | null) => boolean;
}

/** Somente itens com funcionalidade real entram no menu (no máximo 6 na barra do celular). */
export const MENU: ItemMenu[] = [
  { id: 'inicio', rotulo: 'menu.inicio', rota: '/', icone: Home, visivel: () => true },
  { id: 'rdos', rotulo: 'menu.rdos', rota: '/rdos', icone: ClipboardList, visivel: (ctx, org) => podeEmAlgumaObra(ctx, org, 'obra.ver') },
  { id: 'ocorrencias', rotulo: 'menu.ocorrencias', rota: '/ocorrencias', icone: Siren, visivel: (ctx, org) => podeEmAlgumaObra(ctx, org, 'registro.ver') },
  { id: 'documentos', rotulo: 'menu.documentos', rotuloCurto: 'menu.curto.documentos', rota: '/documentos', icone: FileText, visivel: (ctx, org) => podeEmAlgumaObra(ctx, org, 'registro.ver') },
  { id: 'producao', rotulo: 'menu.producao', rota: '/producao', icone: BarChart3, visivel: (ctx, org) => podeEmAlgumaObra(ctx, org, 'obra.ver') },
  { id: 'admin', rotulo: 'menu.administracao', rotuloCurto: 'menu.curto.administracao', rota: '/admin', icone: ShieldCheck, visivel: (ctx, org) => ehAdministrador(ctx, org) },
  { id: 'configuracoes', rotulo: 'menu.configuracoes', rotuloCurto: 'menu.curto.configuracoes', rota: '/configuracoes', icone: Settings, foraDaBarra: true, visivel: () => true },
];

export function menuVisivel(ctx: Contexto, org: string | null): ItemMenu[] {
  return MENU.filter((i) => i.visivel(ctx, org));
}
