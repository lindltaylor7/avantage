import { test } from 'node:test';
import assert from 'node:assert/strict';

import { requireAuth, signToken, signClientToken } from '../../middleware/auth.js';
import { sessionService } from '../sessionService.js';

const ANA = { id: 1, name: 'Ana', email: 'ana@x.pe', role: 'Closer', permissions: [] };

async function pedir(token, version) {
  sessionService.currentVersion = typeof version === 'function' ? version : async () => version;
  const req = { headers: { authorization: `Bearer ${token}` } };
  const out = { status: 200, next: false, req };
  const res = { status(s) { out.status = s; return res; }, json(b) { out.body = b; return res; } };
  await requireAuth(req, res, () => { out.next = true; });
  return out;
}

test('una sesión anterior al corte deja de valer y una posterior vale', async () => {
  assert.equal((await pedir(signToken(ANA, 3), 3)).next, true);
  const cortada = await pedir(signToken(ANA, 3), 4);
  assert.equal(cortada.next, false);
  assert.equal(cortada.status, 401);
});

test('un token anterior a esta función vale hasta el primer corte', async () => {
  const viejo = signToken(ANA);
  assert.equal((await pedir(viejo, 0)).next, true);
  assert.equal((await pedir(viejo, 1)).status, 401);
});

test('la sesión del portal de clientes no abre el panel interno', async () => {
  const r = await pedir(signClientToken({ id: 1, email: 'c@x.pe', name: 'Cliente' }), 0);
  assert.equal(r.next, false);
  assert.equal(r.status, 401);
});

test('no poder leer la versión contesta 503 y no 401: un 401 borra la sesión del navegador', async () => {
  const r = await pedir(signToken(ANA, 1), async () => { throw new Error('sin base'); });
  assert.equal(r.next, false);
  assert.equal(r.status, 503);
});
