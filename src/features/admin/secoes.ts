import { Building2, FileStack, Layers, Users } from 'lucide-react';

export const SECOES_ADMIN = [
  { rota: '/admin/obras', rotulo: 'admin.secoes.obras', desc: 'admin.secoes.obrasDesc', perm: 'admin.obras', icone: Building2 },
  { rota: '/admin/usuarios', rotulo: 'admin.secoes.usuarios', desc: 'admin.secoes.usuariosDesc', perm: 'admin.usuarios', icone: Users },
  { rota: '/admin/areas', rotulo: 'admin.secoes.areas', desc: 'admin.secoes.areasDesc', perm: 'admin.areas', icone: Layers },
  { rota: '/admin/formularios', rotulo: 'admin.secoes.formularios', desc: 'admin.secoes.formulariosDesc', perm: 'admin.formularios', icone: FileStack },
] as const;
