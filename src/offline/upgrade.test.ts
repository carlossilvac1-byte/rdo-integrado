import 'fake-indexeddb/auto';
import Dexie from 'dexie';
import { expect, it } from 'vitest';

it('aparelho com a versão anterior: o que não tinha subido é aproveitado na v2.0', async () => {
  const velho = new Dexie('rdo-integrado');
  velho.version(4).stores({ registros: 'id, status, [obra_id+data], org', fotos: 'id, registro_id, status', cache: 'chave', producao: 'id, status, [obra_id+data], org',
    ocorrencias: 'id, status, obra_id, org', condicoes: 'id, status, [obra_id+data+area_id], org', efetivo: 'id, status, obra_id, org' });
  await velho.open();
  await velho.table('registros').put({ id: 'r1', org: 'o', obra_id: 'ob', data: '2026-12-24', status: 'pendente', dados: { a: 1 } });
  await velho.table('condicoes').bulkPut([
    { id: 'c1', org: 'o', obra_id: 'ob', data: '2026-12-24', area_id: 'x', status: 'pendente', dados: { clima_manha: 'bom', clima_tarde: '', condicao: 'praticavel', efetivo: 3, observacao: 'obs' } },
    { id: 'c2', org: 'o', obra_id: 'ob', data: '2026-12-23', area_id: 'x', status: 'sincronizado', dados: { clima_manha: 'chuva' } }]);
  velho.close();
  const { bancoLocal } = await import('./db');
  expect(await bancoLocal.dia.toArray()).toMatchObject([{ id: 'ob|2026-12-24', status: 'pendente', campos: { clima_manha: 'bom', condicao: 'praticavel', observacoes_gerais: 'obs' } }]);
  expect(await bancoLocal.registros.get('r1')).toMatchObject({ dados: { a: 1 } });
  expect(await bancoLocal.condicoes.count()).toBe(1);
});
