import { test } from 'node:test';
import assert from 'node:assert/strict';
import { WORK_STATUSES, isWorkDone, isWorkStatus } from '../workStatus.js';
import * as pantalla from '../../../src/workStatus.js';
import { settlementState, shapePay, sumCosts, withoutPay } from '../workPay.js';
import { projectProgress } from '../projectProgress.js';

test('los estados del trabajo son los cuatro de Proyectos y la pantalla dice lo mismo', () => {
  assert.deepEqual(WORK_STATUSES.map((s) => s.label), ['Por hacer', 'Haciendo', 'Hecho', 'Revisado']);
  assert.deepEqual(pantalla.WORK_STATUSES, WORK_STATUSES);
  for (const status of [...WORK_STATUSES.map((s) => s.key), 'liquidado', '', null]) {
    assert.equal(pantalla.isWorkDone(status), isWorkDone(status));
    assert.equal(pantalla.isWorkStatus(status), isWorkStatus(status));
  }
  assert.equal(isWorkStatus('liquidado'), false);
});

test('lo revisado sigue contando como hecho en el avance', () => {
  assert.equal(projectProgress([{ status: 'revisado' }, { status: 'pendiente' }], []), 50);
});

test('sin costos no hay nada que liquidar, y un costo en cero no es lo mismo que ninguno', () => {
  assert.equal(settlementState({ assignee_cost: null, reviewer_cost: null }), null);
  assert.equal(settlementState({}), null);
});

test('la liquidación mira solo a quienes cobran', () => {
  const hoy = new Date();
  assert.equal(settlementState({ assignee_cost: '50.00', reviewer_cost: null }), 'no_liquidado');
  assert.equal(settlementState({ assignee_cost: '50.00', assignee_settled_at: hoy, reviewer_cost: null }), 'liquidado');
  assert.equal(settlementState({ assignee_cost: '50.00', assignee_settled_at: hoy, reviewer_cost: '20.00' }), 'parcial');
  assert.equal(
    settlementState({ assignee_cost: '50.00', assignee_settled_at: hoy, reviewer_cost: '20.00', reviewer_settled_at: hoy }),
    'liquidado'
  );
});

test('la fila sin permiso no lleva ninguna columna de dinero', () => {
  const row = {
    id: 1, title: 'x', assignee_user_id: 2, reviewer_user_id: 3,
    assignee_cost: '1', assignee_settled_at: null, assignee_settled_by: 1,
    reviewer_cost: '1', reviewer_settled_at: null, reviewer_settled_by: 1
  };
  assert.deepEqual(withoutPay(row), { id: 1, title: 'x', assignee_user_id: 2, reviewer_user_id: 3 });
  assert.equal(shapePay(row).assignee_cost, 1);
});

test('la suma va en céntimos', () => {
  assert.equal(sumCosts([333.33, 333.33, 333.34]), 1000);
  assert.equal(sumCosts([0.1, 0.2]), 0.3);
});
