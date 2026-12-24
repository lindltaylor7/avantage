import { test } from 'node:test';
import assert from 'node:assert/strict';

import { blockedMessage, isWithinSchedule, limaClock, normalizeDays } from '../accessSchedule.js';

const OFICINA = [...Array(5).fill({ from: '08:00', to: '18:00' }), null, null];
// 2026-12-24 es jueves; Lima es UTC-5.
const lima = (iso) => new Date(`${iso}:00-05:00`);

test('el día y la hora son los de Lima y no los del servidor', () => {
  assert.deepEqual(limaClock(new Date('2026-12-25T01:30:00Z')), { day: 3, time: '20:30' });
});

test('entra desde la hora de inicio y hasta antes de la de fin', () => {
  assert.equal(isWithinSchedule(OFICINA, lima('2026-12-24T07:59')), false);
  assert.equal(isWithinSchedule(OFICINA, lima('2026-12-24T08:00')), true);
  assert.equal(isWithinSchedule(OFICINA, lima('2026-12-24T17:59')), true);
  assert.equal(isWithinSchedule(OFICINA, lima('2026-12-24T18:00')), false);
});

test('un día sin marcar no entra, y sin horario no hay límite', () => {
  assert.equal(isWithinSchedule(OFICINA, lima('2026-12-26T10:00')), false);
  assert.equal(isWithinSchedule(null, lima('2026-12-26T03:00')), true);
});

test('hasta las 23:59 es hasta el final del día', () => {
  const dias = Array(7).fill({ from: '00:00', to: '23:59' });
  assert.equal(isWithinSchedule(dias, lima('2026-12-24T23:59')), true);
});

test('no se guarda un horario que no se puede cumplir', () => {
  assert.throws(() => normalizeDays(Array(7).fill(null)), /al menos un día/);
  assert.throws(() => normalizeDays([{ from: '18:00', to: '08:00' }, ...Array(6).fill(null)]), /lunes/);
  assert.throws(() => normalizeDays([{ from: '8:00', to: '18:00' }, ...Array(6).fill(null)]), /lunes/);
  assert.throws(() => normalizeDays([]), /siete días/);
});

test('el mensaje dice a qué hora sí', () => {
  assert.match(blockedMessage(OFICINA, lima('2026-12-24T20:00')), /08:00 a 18:00/);
  assert.match(blockedMessage(OFICINA, lima('2026-12-26T10:00')), /hoy no tienes/);
});
