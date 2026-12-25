import { Building2, FileStack, FileText, GitBranch, Gauge, Image, Layers, Users } from 'lucide-react';

export const SECOES_ADMIN = [
  { rota: '/admin/obras', rotulo: 'admin.secoes.obras', desc: 'admin.secoes.obrasDesc', perm: 'admin.obras', icone: Building2 },
  { rota: '/admin/usuarios', rotulo: 'admin.secoes.usuarios', desc: 'admin.secoes.usuariosDesc', perm: 'admin.usuarios', icone: Users },
  { rota: '/admin/areas', rotulo: 'admin.secoes.areas', desc: 'admin.secoes.areasDesc', perm: 'admin.areas', icone: Layers },
  { rota: '/admin/formularios', rotulo: 'admin.secoes.formularios', desc: 'admin.secoes.formulariosDesc', perm: 'admin.formularios', icone: FileStack },
  { rota: '/admin/fluxos', rotulo: 'admin.secoes.fluxos', desc: 'admin.secoes.fluxosDesc', perm: 'admin.fluxos', icone: GitBranch },
  { rota: '/admin/atividades', rotulo: 'admin.secoes.atividades', desc: 'admin.secoes.atividadesDesc', perm: 'admin.atividades', icone: Gauge },
  { rota: '/admin/marca', rotulo: 'admin.secoes.marca', desc: 'admin.secoes.marcaDesc', perm: 'admin.obras', icone: Image },
  { rota: '/admin/modelos', rotulo: 'admin.secoes.modelos', desc: 'admin.secoes.modelosDesc', perm: 'admin.relatorios', icone: FileText },
] as const;
