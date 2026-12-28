import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { PERMISSION_GROUPS, OTHER_GROUP, groupPermissions, overridesFor } from '../../../src/permissionGroups.js';

const seed = fs.readFileSync(new URL('../../db/seeds/001_init_rbac.js', import.meta.url), 'utf8');
const seedKeys = [...seed.matchAll(/\{ key: '([^']+)'/g)].map((m) => m[1]);

test('los grupos de Perfiles son exactamente los permisos del sistema, sin repetir', () => {
  const grouped = PERMISSION_GROUPS.flatMap((g) => g.keys);
  assert.ok(seedKeys.length > 30);
  assert.deepEqual([...grouped].sort(), [...seedKeys].sort());
});

test('un permiso que no es de ningún grupo se ofrece igual', () => {
  const groups = groupPermissions([{ id: 1, key: 'projects.view' }, { id: 2, key: 'nuevo.modulo' }]);
  assert.deepEqual(groups.map((g) => [g.label, g.items.map((p) => p.id)]), [['Proyectos', [1]], [OTHER_GROUP, [2]]]);
});

test('de una persona viaja solo en qué se aparta de su rol', () => {
  const permissions = [{ id: 1, key: 'a' }, { id: 2, key: 'b' }, { id: 3, key: 'c' }];
  assert.deepEqual(overridesFor(permissions, [1, 2], [2, 3]), { a: false, c: true });
  assert.deepEqual(overridesFor(permissions, [1, 2], [2, 1]), {});
});
