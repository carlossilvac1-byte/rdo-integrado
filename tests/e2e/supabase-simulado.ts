/**
 * Supabase simulado para testes de interface: guarda estado em memória
 * (obras, áreas, formulários, RDO, registros, anexos) e registra cada chamada.
 * As regras de segurança reais são testadas no Postgres (tests/integration).
 */
import { readFileSync } from 'node:fs';
import type { Page, Route } from '@playwright/test';

export const ORG = '11111111-1111-4111-8111-111111111111';
export const OBRA = '22222222-2222-4222-8222-222222222222';
export const PERFIL_TEC = '33333333-3333-4333-8333-333333333333';
export const PERFIL_ADMIN = '44444444-4444-4444-8444-444444444444';
export const AREA_ENG = '55555555-5555-4555-8555-555555555555';
export const AREA_SSO = '55555555-5555-4555-8555-555555555556';
export const SOL = '66666666-6666-4666-8666-666666666666';
export const FORM_ENG = '88888888-8888-4888-8888-888888888888';
export const VERSAO_ENG = '99999999-9999-4999-8999-999999999999';
export const TORRE = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
export const TORRE2 = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaab';
export const ATIV_ESC = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1';
export const ATIV_CABOS = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb2';
const USUARIO = '77777777-7777-4777-8777-777777777777';
const ESQUEMA = JSON.parse(readFileSync('tests/fixtures/esquema-producao.json', 'utf8'));
const FOTO = readFileSync('tests/fixtures/foto-paisagem.jpg');

type Perfil = 'sem-acesso' | 'tecnico' | 'admin' | 'coordenador';

export const AREAS_SIM = [['engenharia', 'Engenharia'], ['sso', 'SSO'], ['meio_ambiente', 'Meio Ambiente'], ['infraestrutura', 'Infraestrutura'], ['qualidade', 'Qualidade'], ['logistica', 'Logística']] as const;
export const idArea = (i: number) => `55555555-5555-4555-8555-55555555555${5 + i <= 9 ? 5 + i : 'a'}`;
const ESQ_ATIVIDADE = { secoes: [{ chave: 'evidencias', titulo: { 'pt-BR': 'Fotos e documentos' }, campos: [
  { chave: 'fotos', tipo: 'fotos', rotulo: { 'pt-BR': 'Fotos' }, max: 30 }, { chave: 'documentos', tipo: 'documentos', rotulo: { 'pt-BR': 'Documentos' }, max: 5 }] }] };
const ESQ_SSO = { secoes: [{ chave: 'sso', titulo: { 'pt-BR': 'Segurança' }, campos: [{ chave: 'houve_desvio', tipo: 'sim_nao', rotulo: { 'pt-BR': 'Houve desvio?' }, obrigatorio: true }] }, ...ESQ_ATIVIDADE.secoes] };

export function contexto(perfil: Perfil, logo: string | null = null) {
  const admin = perfil === 'admin' || perfil === 'coordenador';
  const usuario = { id: USUARIO, email: 'carlos@teste.local', nome: 'Carlos Teste', idioma: 'pt-BR', superadmin: false, status: 'ativo' };
  if (perfil === 'sem-acesso') {
    return { usuario, organizacoes: [{ id: ORG, slug: 'edp-teste', nome: 'EDP Teste', logo_path: null, idiomas: ['pt-BR'], status: 'aguardando', permissoes: [] }], vinculos: [] };
  }
  const gestor = ['dashboard.ver', 'obra.ver', 'rdo.abrir', 'rdo.consolidar', 'rdo.fechar', 'rdo.reabrir', 'registro.aprovar', 'registro.devolver', 'registro.revisar', 'registro.ver', 'relatorio.gerar', 'rdo.ver_geral'];
  return {
    usuario,
    organizacoes: [{ id: ORG, slug: 'edp-teste', nome: 'EDP Teste', logo_path: logo, idiomas: ['pt-BR', 'es', 'en'], status: 'ativo',
      permissoes: admin ? ['admin.organizacao', 'admin.areas', 'admin.formularios', 'admin.obras', 'admin.usuarios', 'admin.fluxos', 'admin.atividades', 'admin.relatorios'] : [] }],
    vinculos: [{ organizacao_id: ORG, obra_id: admin ? null : OBRA, area_id: admin ? null : AREA_ENG,
      permissoes: perfil === 'coordenador' ? [...gestor, 'registro.preencher'] : perfil === 'admin' ? gestor : ['obra.ver', 'rdo.abrir', 'registro.preencher', 'registro.ver'] }],
  };
}

function jwtFalso() {
  const b64 = (o: object) => Buffer.from(JSON.stringify(o)).toString('base64url');
  return `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ sub: USUARIO, role: 'authenticated', exp: Math.floor(Date.now() / 1000) + 3600 })}.assinatura`;
}

const json = (route: Route, corpo: unknown, status = 200) =>
  route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(corpo) });

const hoje = () => { const d = new Date(); return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10); };

export interface Estado {
  tabelas: Record<string, any[]>;
  ops: Map<string, unknown>;
  arquivos: string[];
  conteudo: Map<string, Buffer>;
}

export function estadoInicial(): Estado {
  const nome = (pt: string) => ({ 'pt-BR': pt });
  return {
    ops: new Map(), arquivos: [], conteudo: new Map(),
    tabelas: {
      obras: [{ id: OBRA, organizacao_id: ORG, projeto_id: 'p1', codigo: 'TN13', nome: 'Lote 13', status: 'ativa', tensao_kv: 500, inicio_previsto: null, termino_previsto: null }],
      projetos: [{ id: 'p1', organizacao_id: ORG, codigo: 'LT-C3', nome: 'LT 500 kV Colinas–Ribeiro Gonçalves C3', tensao_kv: 500, status: 'ativo' }],
      areas: AREAS_SIM.map(([chave, n], i) => ({ id: idArea(i), organizacao_id: ORG, chave, nome_i18n: chave === 'engenharia' ? { 'pt-BR': n, es: 'Ingeniería', en: 'Engineering' } : nome(n), descricao_i18n: {}, icone: 'x', ordem: i + 1, ativa: true, excluido_em: null })),
      formularios: [{ id: FORM_ENG, organizacao_id: ORG, area_id: AREA_ENG, chave: 'producao_diaria', nome_i18n: nome('Produção diária'), ordem: 0, ativo: true,
        rascunho: ESQUEMA, versao_publicada_id: VERSAO_ENG, versao: { id: VERSAO_ENG, numero: 1, esquema: ESQUEMA }, versoes: [{ id: VERSAO_ENG }], uso: 'registro' },
        ...AREAS_SIM.map(([chave], i) => ({ id: `f-atv-${i}`, organizacao_id: ORG, area_id: idArea(i), chave: `atividade_${chave}`, nome_i18n: nome('Atividade'), ordem: -10, ativo: true, uso: 'atividade', rascunho: ESQ_ATIVIDADE,
          versao_publicada_id: `v-atv-${i}`, versao: { id: `v-atv-${i}`, numero: 1, esquema: chave === 'sso' ? ESQ_SSO : ESQ_ATIVIDADE }, versoes: [{ id: `v-atv-${i}` }] }))],
      formulario_versoes: [{ id: VERSAO_ENG, formulario_id: FORM_ENG, numero: 1, esquema: ESQUEMA, publicado_em: '2026-12-01T10:00:00Z', notas: 'Versão inicial padrão' },
        ...AREAS_SIM.map(([chave], i) => ({ id: `v-atv-${i}`, formulario_id: `f-atv-${i}`, numero: 1, esquema: chave === 'sso' ? ESQ_SSO : ESQ_ATIVIDADE, publicado_em: '2026-12-25T10:00:00Z' }))],
      empresas: [], trechos: [],
      estruturas: [{ id: TORRE, obra_id: OBRA, ordem: 1, numero: 'T-001', tipo: 'Ancoragem', latitude: null, longitude: null },
        { id: TORRE2, obra_id: OBRA, ordem: 2, numero: 'T-002', tipo: 'Suspensão', latitude: null, longitude: null }],
      atividades: [
        { id: ATIV_ESC, organizacao_id: ORG, area_id: AREA_ENG, chave: 'escavacao_fundacao', nome_i18n: { 'pt-BR': 'Escavação de fundações' }, unidade: 'torre', por_estrutura: true, ordem: 1, ativa: true },
        { id: ATIV_CABOS, organizacao_id: ORG, area_id: AREA_ENG, chave: 'lancamento_cabos', nome_i18n: { 'pt-BR': 'Lançamento de cabos' }, unidade: 'km', por_estrutura: false, ordem: 2, ativa: true },
      ],
      metas_producao: [{ id: 'm1', organizacao_id: ORG, obra_id: OBRA, atividade_id: ATIV_CABOS, quantidade_prevista: 100, inicio: null, termino: null }],
      producao: [], fluxos_area: [], modelos_relatorio: [], ocorrencias: [], ocorrencia_anexos: [], ocorrencia_eventos: [],
      perfis_acesso: [
        { id: PERFIL_ADMIN, organizacao_id: ORG, ativo: true, chave: 'admin_org', nome_i18n: nome('Administrador da organização'), sistema: true },
        { id: PERFIL_TEC, organizacao_id: ORG, ativo: true, chave: 'tecnico_campo', nome_i18n: nome('Técnico de campo'), sistema: true },
      ],
      solicitacoes_acesso: [{ id: SOL, organizacao_id: ORG, status: 'aguardando', mensagem: 'Sou técnico da TN13', motivo_decisao: null, criado_em: '2026-12-21T12:00:00Z', usuario: { nome: 'Joana Campo', email: 'joana@teste.local' } }],
      condicoes_dia: [], efetivo_dia: [],
      membros_organizacao: [], convites: [], rdos: [], rdo_areas: [], registros: [], anexos: [], transicoes: [], rdo_versoes: [],
      organizacoes: [{ id: ORG, nome: 'EDP Teste', nome_exibicao: 'EDP Teste', logo_path: null }],
    },
  };
}

/** Filtros PostgREST suficientes para o app: eq, in, is, gte. */
function filtrar(linhas: any[], params: URLSearchParams) {
  let out = linhas;
  for (const [col, expr] of params) {
    if (['select', 'order', 'limit', 'offset', 'on_conflict', 'columns'].includes(col)) continue;
    const [op, ...resto] = expr.split('.'); const val = resto.join('.');
    out = out.filter((r) => {
      const v = r[col];
      if (op === 'eq') return String(v) === val;
      if (op === 'in') return val.replace(/^\(|\)$/g, '').split(',').map((x) => x.replace(/"/g, '')).includes(String(v));
      if (op === 'is') return val === 'null' ? v === null || v === undefined : String(v) === val;
      if (op === 'gte') return String(v) >= val;
      if (op === 'lte') return String(v) <= val;
      if (op === 'lt') return String(v) < val;
      if (op === 'not') return val === 'is.null' ? v !== null && v !== undefined : true;
      return true;
    });
  }
  return out;
}

/** Simula o Supabase. Retorna as chamadas e o estado para conferência. */
export async function simularSupabase(page: Page, perfil: Perfil, opcoes: { senhaCorreta?: string; falharPrimeiroSalvar?: boolean; estado?: Estado } = {}) {
  const chamadas: { metodo: string; rota: string; corpo: any }[] = [];
  const est = opcoes.estado ?? estadoInicial();
  let falhar = Boolean(opcoes.falharPrimeiroSalvar);

  await page.route('https://supabase.teste.local/**', async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    const rota = url.pathname;
    let corpo: any = null;
    try { corpo = req.postDataJSON(); } catch { corpo = null; }
    chamadas.push({ metodo: req.method(), rota, corpo });
    const T = est.tabelas;

    // ---------------- Auth
    if (rota === '/auth/v1/token') {
      if (opcoes.senhaCorreta && corpo?.password !== opcoes.senhaCorreta) return json(route, { error: 'invalid_grant', error_description: 'Invalid login credentials' }, 400);
      return json(route, { access_token: jwtFalso(), token_type: 'bearer', expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600,
        refresh_token: 'refresh-falso', user: { id: USUARIO, email: 'carlos@teste.local', aud: 'authenticated', role: 'authenticated' } });
    }
    if (rota === '/auth/v1/logout') return route.fulfill({ status: 204 });

    // ---------------- Storage
    if (rota.startsWith('/storage/v1/object/sign/evidencias') && req.method() === 'GET') {
      return route.fulfill({ status: 200, contentType: 'image/jpeg', body: FOTO });
    }
    if (rota.startsWith('/storage/v1/object/sign/evidencias')) {
      return json(route, (corpo?.paths ?? []).map((p: string) => ({ path: p, signedURL: `/object/sign/evidencias/${p}?token=x`, signedUrl: `https://supabase.teste.local/arquivo/${p}`, error: null })));
    }
    if (rota.startsWith('/storage/v1/object/') && req.method() === 'GET') {
      const c = est.conteudo.get(rota.replace(/^\/storage\/v1\/object\/(authenticated\/)?evidencias\//, ''));
      return c ? route.fulfill({ status: 200, contentType: 'image/png', body: c }) : json(route, { message: 'não existe' }, 404);
    }
    if (rota.startsWith('/storage/v1/object/evidencias/')) {
      const bruto = req.postDataBuffer(); if (bruto) est.conteudo.set(rota.replace('/storage/v1/object/evidencias/', ''), bruto);
      est.arquivos.push(rota.replace('/storage/v1/object/evidencias/', ''));
      return json(route, { Key: rota });
    }
    if (rota.startsWith('/arquivo/')) return route.fulfill({ status: 200, contentType: 'image/jpeg', body: FOTO });

    // ---------------- RPC
    if (rota.startsWith('/rest/v1/rpc/')) {
      const fn = rota.replace('/rest/v1/rpc/', '');
      switch (fn) {
        case 'aceitar_convites': return json(route, 0);
        case 'registrar_acesso': return route.fulfill({ status: 204 });
        case 'meu_contexto': return json(route, contexto(perfil, T.organizacoes![0].logo_path));
        case 'solicitar_acesso':
          return corpo?.p_slug === 'nao-existe' ? json(route, { code: 'P0002', message: 'Código de organização não encontrado' }, 404) : json(route, SOL);
        case 'decidir_solicitacao': case 'cancelar_convite': case 'salvar_vinculos': case 'definir_status_membro': return route.fulfill({ status: 204 });
        case 'abrir_rdo': return json(route, abrirRdo(est, corpo.p_obra, corpo.p_data));
        case 'salvar_registro': {
          if (falhar) { falhar = false; return route.abort('internetdisconnected'); }
          if (est.ops.has(corpo.p_client_op)) return json(route, est.ops.get(corpo.p_client_op));
          const rdo = abrirRdo(est, corpo.p_obra, corpo.p_data);
          const ra = T.rdo_areas!.find((x) => x.rdo_id === rdo && x.area_id === corpo.p_area);
          const atual = T.registros!.find((x) => x.id === corpo.p_id);
          if (atual && atual.revisao !== corpo.p_revisao_base) return json(route, { situacao: 'conflito', id: atual.id, revisao: atual.revisao, dados: atual.dados, nucleo: atual.nucleo });
          if (atual) Object.assign(atual, { nucleo: corpo.p_nucleo ?? null, dados: corpo.p_dados, revisao: atual.revisao + 1 });
          else T.registros!.push({ id: corpo.p_id, rdo_id: rdo, rdo_area_id: ra.id, area_id: corpo.p_area, formulario_versao_id: corpo.p_formulario_versao,
            dados: corpo.p_dados, nucleo: corpo.p_nucleo ?? null, revisao: 1, autor_id: USUARIO, criado_em: new Date().toISOString(), atualizado_em: new Date().toISOString(), excluido_em: null });
          if (ra.status !== 'em_preenchimento') ra.status = 'em_preenchimento';
          const reg = T.registros!.find((x) => x.id === corpo.p_id);
          const res = { situacao: 'ok', id: reg.id, revisao: reg.revisao, rdo_id: rdo, rdo_area_id: ra.id };
          est.ops.set(corpo.p_client_op, res);
          return json(route, res);
        }
        case 'registrar_anexo':
          if (!T.anexos!.some((a) => a.id === corpo.p_id)) T.anexos!.push({ id: corpo.p_id, registro_id: corpo.p_registro, campo_chave: corpo.p_campo, storage_path: corpo.p_path, mime: corpo.p_mime, bytes: corpo.p_bytes, excluido_em: null });
          return route.fulfill({ status: 204 });
        case 'enviar_area': { const ra = T.rdo_areas!.find((x) => x.id === corpo.p_rdo_area); Object.assign(ra, { status: 'pendente_validacao', enviado_por: USUARIO, enviado_em: new Date().toISOString() }); return route.fulfill({ status: 204 }); }
        case 'aprovar_area': { const ra = T.rdo_areas!.find((x) => x.id === corpo.p_rdo_area); Object.assign(ra, { status: 'aprovado', aprovado_por: USUARIO, aprovado_em: new Date().toISOString() }); return route.fulfill({ status: 204 }); }
        case 'consolidar_rdo': { const r = T.rdos!.find((x) => x.id === corpo.p_rdo); Object.assign(r, { status: 'consolidado', versao_atual: r.versao_atual + 1, parcial: Boolean(corpo.p_justificativa), justificativa: corpo.p_justificativa }); return json(route, r.versao_atual); }
        case 'publicar_formulario': {
          const f = T.formularios!.find((x) => x.id === corpo.p_formulario);
          const v = { id: `v${T.formulario_versoes!.length + 1}`, formulario_id: f.id, numero: T.formulario_versoes!.filter((x) => x.formulario_id === f.id).length + 1, esquema: f.rascunho, publicado_em: new Date().toISOString(), notas: corpo.p_notas };
          T.formulario_versoes!.push(v); f.versao_publicada_id = v.id; f.versao = v;
          return json(route, v.id);
        }
        case 'participantes_rdo': return json(route, [{ id: USUARIO, nome: 'Carlos Teste' }]);
        case 'revisar_area': { const ra = T.rdo_areas!.find((x) => x.id === corpo.p_rdo_area); ra.status = 'revisado'; return route.fulfill({ status: 204 }); }
        case 'salvar_producao': {
          if (est.ops.has(corpo.p_client_op)) return json(route, est.ops.get(corpo.p_client_op));
          const at = T.atividades!.find((x) => x.id === corpo.p_atividade);
          if (at.por_estrutura && T.producao!.some((p) => p.atividade_id === at.id && p.estrutura_id === corpo.p_estrutura && p.id !== corpo.p_id && !p.excluido_em)) {
            return json(route, { code: '23505', message: 'A torre já tem esta atividade lançada' }, 409);
          }
          const rdo = abrirRdo(est, corpo.p_obra, corpo.p_data);
          const ra = T.rdo_areas!.find((x) => x.rdo_id === rdo && x.area_id === at.area_id);
          const linha = { id: corpo.p_id, obra_id: corpo.p_obra, rdo_id: rdo, rdo_area_id: ra.id, area_id: at.area_id, atividade_id: at.id, estrutura_id: corpo.p_estrutura,
            quantidade: corpo.p_quantidade ?? 1, observacao: corpo.p_observacao, autor_id: USUARIO, criado_em: new Date().toISOString(), excluido_em: null };
          const i = T.producao!.findIndex((x) => x.id === corpo.p_id);
          if (i >= 0) T.producao![i] = linha; else T.producao!.push(linha);
          if (ra.status === 'nao_iniciado') ra.status = 'em_preenchimento';
          const res = { situacao: 'ok', id: corpo.p_id, rdo_id: rdo, rdo_area_id: ra.id };
          est.ops.set(corpo.p_client_op, res);
          return json(route, res);
        }
        case 'torres_lancadas': return json(route, T.producao!.filter((p) => p.obra_id === corpo.p_obra && !p.excluido_em && p.estrutura_id)
          .map((p) => ({ atividade_id: p.atividade_id, estrutura_id: p.estrutura_id })));
        case 'excluir_registro': { const x = T.registros!.find((y) => y.id === corpo.p_id); if (x) x.excluido_em = new Date().toISOString(); return route.fulfill({ status: 204 }); }
        case 'devolver_area': { const ra = T.rdo_areas!.find((x) => x.id === corpo.p_rdo_area); Object.assign(ra, { status: 'devolvido', motivo_devolucao: corpo.p_motivo }); return route.fulfill({ status: 204 }); }
        case 'declarar_sem_ocorrencia': { const ra = T.rdo_areas!.find((x) => x.id === corpo.p_rdo_area); Object.assign(ra, { status: 'pendente_validacao', sem_ocorrencia: true, observacao: corpo.p_observacao }); return route.fulfill({ status: 204 }); }
        case 'salvar_dia': {
          const rid = abrirRdo(est, corpo.p_obra, corpo.p_data); const r = T.rdos!.find((x) => x.id === rid);
          const d = corpo.p_dados as Record<string, unknown>;
          if (Object.keys(d).some((k) => (r.dia_alteracoes[k] ?? 0) > corpo.p_base)) return json(route, { situacao: 'conflito', revisao: r.dia_revisao, dados: {} });
          for (const [k, v] of Object.entries(d)) {
            const [t, a, l] = k.split(':');
            if (t === 'sem_ocorrencia') { if (v) r.sem_ocorrencias[a!] = { por: USUARIO, em: '' }; else delete r.sem_ocorrencias[a!]; }
            else if (t === 'comentario') r.comentarios_blocos[a!] = { ...r.comentarios_blocos[a!], [l!]: v };
            else r[k] = v;
          }
          r.dia_revisao += 1;
          for (const k of Object.keys(d)) r.dia_alteracoes[k] = r.dia_revisao;
          return json(route, { situacao: 'ok', revisao: r.dia_revisao, dados: {} });
        }
        case 'salvar_efetivo_rdo': {
          const rid = abrirRdo(est, corpo.p_obra, corpo.p_data); const r = T.rdos!.find((x) => x.id === rid);
          if (corpo.p_base !== null && corpo.p_base < r.efetivo_revisao) return json(route, { situacao: 'conflito', revisao: r.efetivo_revisao });
          T.efetivo_dia!.filter((e) => e.obra_id === corpo.p_obra && e.data === corpo.p_data).forEach((e) => { e.excluido_em = 'x'; });
          (corpo.p_linhas as any[]).forEach((l, i) => T.efetivo_dia!.push({ ...l, id: `ef-${T.efetivo_dia!.length + 1}`, obra_id: corpo.p_obra, data: corpo.p_data, autor_id: USUARIO, ordem: i + 1, excluido_em: null }));
          r.efetivo_revisao += 1;
          return json(route, { situacao: 'ok', revisao: r.efetivo_revisao });
        }
        case 'salvar_condicoes': {
          const r = T.rdos!.find((x) => x.obra_id === corpo.p_obra && x.data === corpo.p_data);
          if (r && r.status !== 'em_preenchimento') return json(route, { code: '22023', message: 'O RDO deste dia já foi consolidado: peça a reabertura para alterar' }, 400);
          const atual = T.condicoes_dia!.find((c) => c.obra_id === corpo.p_obra && c.data === corpo.p_data && c.area_id === corpo.p_area && c.autor_id === USUARIO);
          const d = corpo.p_dados;
          const campos = { clima_manha: d.clima_manha || null, clima_tarde: d.clima_tarde || null, condicao: d.condicao || null, efetivo: d.efetivo ?? null, observacao: d.observacao || null };
          if (atual) Object.assign(atual, campos);
          else T.condicoes_dia!.push({ id: corpo.p_id, obra_id: corpo.p_obra, data: corpo.p_data, area_id: corpo.p_area, autor_id: USUARIO, excluido_em: null, criado_em: new Date().toISOString(), ...campos });
          return json(route, { situacao: 'ok', id: atual?.id ?? corpo.p_id });
        }
        case 'salvar_efetivo': {
          T.efetivo_dia!.filter((e) => e.obra_id === corpo.p_obra && e.data === corpo.p_data && e.autor_id === USUARIO && !e.excluido_em)
            .forEach((e) => { e.excluido_em = new Date().toISOString(); });
          (corpo.p_linhas as any[]).forEach((l, i) => T.efetivo_dia!.push({ id: `ef-${T.efetivo_dia!.length + 1}`, obra_id: corpo.p_obra, data: corpo.p_data, autor_id: USUARIO,
            categoria: l.categoria, empresa: String(l.empresa).toUpperCase(), descricao: String(l.descricao).toUpperCase(), quantidade: l.quantidade, ordem: i + 1, excluido_em: null }));
          return json(route, (corpo.p_linhas as any[]).length);
        }
        case 'salvar_comentarios_rdo': {
          const r = T.rdos!.find((x) => x.id === corpo.p_rdo);
          Object.assign(r, { comentario_contratada: corpo.p_contratada || null, comentario_contratante: corpo.p_contratante || null });
          return route.fulfill({ status: 204 });
        }
        case 'excluir_producao': { const p = T.producao!.find((x) => x.id === corpo.p_id); if (p) p.excluido_em = new Date().toISOString(); return route.fulfill({ status: 204 }); }
        case 'indicadores_producao': {
          const lanc = [...T.producao!.filter((p) => !p.excluido_em),
            ...T.registros!.filter((x) => !x.excluido_em && x.nucleo?.situacao === 'concluida' && x.nucleo.atividade_id).map((x) => ({ atividade_id: x.nucleo.atividade_id, rdo_id: x.rdo_id, quantidade: x.nucleo.estrutura_id ? 1 : x.nucleo.quantidade_executada ?? 0 }))];
          const atividades = T.atividades!.map((a) => {
            const tot = lanc.filter((p) => p.atividade_id === a.id).reduce((x, p) => x + Number(p.quantidade), 0);
            const meta = T.metas_producao!.find((m) => m.atividade_id === a.id);
            return { ...a, inicio: null, termino: null, previsto: meta?.quantidade_prevista ?? (a.por_estrutura ? T.estruturas!.length : null), previsto_ate_data: null, realizado_total: tot, realizado_periodo: tot, aprovado_total: 0 };
          });
          return json(route, { torres: T.estruturas!.length, atividades, serie: lanc.map((p) => ({ data: T.rdos!.find((r) => r.id === p.rdo_id)?.data, atividade_id: p.atividade_id, quantidade: Number(p.quantidade) })) });
        }
        case 'importar_estruturas': {
          let ins = 0, upd = 0;
          corpo.p_estruturas.forEach((x: any, i: number) => {
            const atual = T.estruturas!.find((e) => e.obra_id === corpo.p_obra && e.numero.toUpperCase() === x.numero.toUpperCase());
            if (atual) { Object.assign(atual, x, { ordem: i + 1 }); upd++; }
            else { T.estruturas!.push({ id: `e${T.estruturas!.length + 1}`, obra_id: corpo.p_obra, ordem: i + 1, excluido_em: null, ...x }); ins++; }
          });
          return json(route, { inseridas: ins, atualizadas: upd, total: ins + upd });
        }
        case 'pessoas_da_obra': case 'pessoas_da_ocorrencia': return json(route, [{ id: USUARIO, nome: 'Carlos Teste' }]);
        case 'comentar_ocorrencia':
          T.ocorrencia_eventos!.push({ id: T.ocorrencia_eventos!.length + 1, ocorrencia_id: corpo.p_id, tipo: 'comentario', texto: corpo.p_texto, ator_id: USUARIO, em: new Date().toISOString() });
          return route.fulfill({ status: 204 });
        case 'salvar_ocorrencia': {
          if (est.ops.has(corpo.p_client_op)) return json(route, est.ops.get(corpo.p_client_op));
          const atual = T.ocorrencias!.find((x) => x.id === corpo.p_id);
          if (atual && atual.revisao !== corpo.p_revisao_base) return json(route, { situacao: 'conflito', id: atual.id, revisao: atual.revisao, dados: atual });
          for (const a of corpo.p_anexos ?? []) {
            if (!est.arquivos.includes(a.path)) return json(route, { code: 'P0002', message: 'Arquivo ainda não foi enviado' }, 404);
            if (!T.ocorrencia_anexos!.some((x) => x.id === a.id)) T.ocorrencia_anexos!.push({ id: a.id, ocorrencia_id: corpo.p_id, fase: a.fase, storage_path: a.path, mime: a.mime, bytes: a.bytes, criado_em: new Date().toISOString(), excluido_em: null });
          }
          const novo = { ...(atual ?? { id: corpo.p_id, organizacao_id: ORG, obra_id: corpo.p_obra, rdo_id: null, revisao: 0, autor_id: USUARIO, criado_em: new Date().toISOString(), excluido_em: null }),
            ...corpo.p_dados, area_id: corpo.p_area, atualizado_em: new Date().toISOString() };
          if (novo.status === 'concluida' && atual?.status !== 'concluida'
              && !T.ocorrencia_anexos!.some((x) => x.ocorrencia_id === corpo.p_id && x.fase === 'conclusao')) {
            return json(route, { code: '22023', message: 'Inclua ao menos uma foto da conclusão' }, 400);
          }
          novo.revisao = (atual?.revisao ?? 0) + 1;
          if (atual) Object.assign(atual, novo); else T.ocorrencias!.push(novo);
          T.ocorrencia_eventos!.push({ id: T.ocorrencia_eventos!.length + 1, ocorrencia_id: corpo.p_id, tipo: atual ? 'status' : 'criada', de: atual?.status ?? null, para: novo.status, texto: null, ator_id: USUARIO, em: new Date().toISOString() });
          const res = { situacao: 'ok', id: novo.id, revisao: novo.revisao };
          est.ops.set(corpo.p_client_op, res);
          return json(route, res);
        }
        default: return json(route, { message: `rpc não simulada: ${fn}` }, 404);
      }
    }

    // ---------------- Tabelas
    if (rota.startsWith('/rest/v1/')) {
      const tabela = rota.replace('/rest/v1/', '');
      const linhas = T[tabela];
      if (!linhas) return json(route, { message: `tabela não simulada: ${tabela}` }, 404);
      const metodo = req.method();
      if (metodo === 'GET') {
        const r = filtrar(linhas, url.searchParams);
        if ((req.headers()['accept'] ?? '').includes('vnd.pgrst.object')) return r[0] ? json(route, r[0]) : json(route, { message: 'nenhuma linha' }, 406);
        return json(route, r);
      }
      if (metodo === 'PATCH') { const alvo = filtrar(linhas, url.searchParams); alvo.forEach((l) => Object.assign(l, corpo)); return url.searchParams.has('select') ? json(route, alvo) : route.fulfill({ status: 204 }); }
      if (metodo === 'POST') {
        const novos = (Array.isArray(corpo) ? corpo : [corpo]).map((x: any) => ({ id: `n${linhas.length + 1}`, ...x }));
        linhas.push(...novos);
        return (req.headers()['accept'] ?? '').includes('vnd.pgrst.object') ? json(route, novos[0], 201) : json(route, novos, 201);
      }
    }
    return json(route, { message: `rota não simulada: ${rota}` }, 404);
  });
  return Object.assign(chamadas, { estado: est });
}

export function abrirRdo(est: Estado, obra: string, data: string): string {
  const T = est.tabelas;
  let r = T.rdos!.find((x) => x.obra_id === obra && x.data === data);
  if (!r) {
    r = { id: `rdo-${data}`, organizacao_id: ORG, obra_id: obra, data, numero: T.rdos!.length + 1, status: 'em_preenchimento', parcial: false, justificativa: null, versao_atual: 0, consolidado_em: null, fechado_em: null,
      dia_revisao: 0, dia_alteracoes: {}, efetivo_revisao: 0, sem_ocorrencias: {}, comentarios_blocos: {} };
    T.rdos!.push(r);
    for (const a of T.areas!) T.rdo_areas!.push({ id: `ra-${a.chave}-${data}`, rdo_id: r.id, obra_id: obra, area_id: a.id, status: 'nao_iniciado', sem_ocorrencia: false, observacao: null, motivo_devolucao: null, enviado_em: null, aprovado_em: null });
  }
  return r.id;
}

/** Entra e espera o painel inicial (o app redireciona rotas abertas antes do login terminar). */
export async function entrarLogado(page: Page) {
  await entrar(page);
  await page.getByRole('heading', { name: /Olá/ }).waitFor();
}

export async function entrar(page: Page) {
  await page.goto('/');
  await page.getByLabel('E-mail').fill('carlos@teste.local');
  await page.getByLabel('Senha', { exact: true }).fill('obra2026segura');
  await page.getByRole('button', { name: 'Entrar' }).click();
}

export const dataHoje = hoje;
