import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  TEAM_PAY_ROLE_LABELS,
  buildTeamPayRoster,
  normalizeTeamPayAmount,
  normalizeTeamPayNotes,
  teamPayRoleFor,
  teamPayTotals
} from '../projectTeamPay.js';

/**
 * Cuánto se le paga a cada persona que trabaja un proyecto.
 *
 * Lo que estas pruebas fijan son las tres decisiones de las que cuelga que la
 * tarjeta diga la verdad: el papel se DERIVA del equipo actual, un monto vacío
 * borra en vez de guardar un cero, y el total se suma en céntimos.
 */

test('el papel se deriva del equipo actual y el líder gana sobre colaborador', () => {
  const equipo = { leaderId: 7, collaboratorIds: [7, 9] };
  assert.equal(teamPayRoleFor(7, equipo), 'lider');
  assert.equal(teamPayRoleFor(9, equipo), 'colaborador');
  assert.equal(teamPayRoleFor(12, equipo), null);
});

test('sin equipo no hay papel, y un id que no es número tampoco', () => {
  assert.equal(teamPayRoleFor(3, {}), null);
  assert.equal(teamPayRoleFor(null, { leaderId: 3 }), null);
  assert.equal(teamPayRoleFor('abc', { leaderId: 3 }), null);
});

test('un monto vacío es borrar (null) y no un acuerdo de cero', () => {
  assert.equal(normalizeTeamPayAmount(''), null);
  assert.equal(normalizeTeamPayAmount(null), null);
  assert.equal(normalizeTeamPayAmount(undefined), null);
});

test('un cero escrito a mano, un negativo o un texto no son montos', () => {
  assert.equal(normalizeTeamPayAmount(0), undefined);
  assert.equal(normalizeTeamPayAmount('0'), undefined);
  assert.equal(normalizeTeamPayAmount(-500), undefined);
  assert.equal(normalizeTeamPayAmount('mil soles'), undefined);
});

test('el monto se redondea a dos decimales', () => {
  assert.equal(normalizeTeamPayAmount('1500'), 1500);
  assert.equal(normalizeTeamPayAmount(333.333), 333.33);
  assert.equal(normalizeTeamPayAmount(' 250.5 '), 250.5);
});

test('la nota vacía es ausencia de nota y se recorta a 500', () => {
  assert.equal(normalizeTeamPayNotes('   '), null);
  assert.equal(normalizeTeamPayNotes(null), null);
  assert.equal(normalizeTeamPayNotes('  40% del total  '), '40% del total');
  assert.equal(normalizeTeamPayNotes('x'.repeat(600)).length, 500);
});

test('la lista trae a TODO el equipo, tenga monto o no', () => {
  const members = buildTeamPayRoster({
    leader: { id: 1, name: 'Bryan' },
    collaborators: [{ id: 3, name: 'Zoe' }, { id: 2, name: 'Ana' }],
    rows: [{ user_id: 1, amount: '800.00', notes: null }]
  });

  assert.deepEqual(members.map((m) => m.name), ['Bryan', 'Ana', 'Zoe']);
  assert.deepEqual(members.map((m) => m.role), ['lider', 'colaborador', 'colaborador']);
  assert.equal(members[0].amount, 800);
  assert.equal(members[1].amount, null); // a quién le falta es la pregunta de la tarjeta
});

test('el líder que además figura como colaborador sale una sola vez', () => {
  const members = buildTeamPayRoster({
    leader: { id: 1, name: 'Bryan' },
    collaborators: [{ id: 1, name: 'Bryan' }, { id: 2, name: 'Ana' }],
    rows: []
  });
  assert.equal(members.length, 2);
  assert.equal(members[0].role, 'lider');
});

test('el acuerdo de quien ya salió del equipo no desaparece: sale al final y marcado', () => {
  const members = buildTeamPayRoster({
    leader: { id: 1, name: 'Bryan' },
    collaborators: [],
    rows: [{ user_id: 9, user_name: 'Lucía', amount: '300.00' }]
  });

  assert.equal(members.at(-1).name, 'Lucía');
  assert.equal(members.at(-1).role, 'externo');
  assert.equal(members.at(-1).role_label, TEAM_PAY_ROLE_LABELS.externo);
  assert.equal(members.at(-1).amount, 300);
});

test('el total suma en céntimos y no arrastra el error del flotante', () => {
  const totals = teamPayTotals([
    { role: 'lider', amount: 333.33 },
    { role: 'colaborador', amount: 333.33 },
    { role: 'colaborador', amount: 333.34 }
  ]);
  assert.equal(totals.total, 1000);
  assert.equal(totals.conMonto, 3);
  assert.equal(totals.sinAsignar, 0);
});

test('«sin asignar» cuenta a los del equipo, nunca a quien ya salió', () => {
  const totals = teamPayTotals([
    { role: 'lider', amount: 500 },
    { role: 'colaborador', amount: null },
    { role: 'externo', amount: 200 }
  ]);
  assert.equal(totals.total, 700);
  assert.equal(totals.sinAsignar, 1);
});
