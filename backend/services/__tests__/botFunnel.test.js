import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  changesFromActivity, changesFromSession, furthestStep, llmHealth, milestoneTypes,
  priceSplit, summariseFunnel, todoListFor, windowOpen
} from '../botFunnel.js';

const at = new Date();
const conv = (...columns) => Object.fromEntries(['started_at', ...columns].map((c) => [c, at]));

test('los hitos se cuelgan de eventos que el bot de verdad anota', () => {
  // La clasificación los nombra por su cadena: un tipo renombrado dejaría su
  // paso del embudo en cero sin que nada falle.
  const source = fs.readFileSync(path.join(process.cwd(), 'backend/services/whatsappBotService.js'), 'utf8');
  for (const type of milestoneTypes()) assert.ok(source.includes(`type: '${type}'`), `el bot ya no anota "${type}"`);
});

test('el paso más lejano manda aunque falte uno del medio', () => {
  assert.equal(furthestStep(conv()), 0);
  assert.equal(furthestStep(conv('booked_at')), 5);
});

test('el embudo nunca se ensancha y nadie se cuenta dos veces', () => {
  const funnel = summariseFunnel([
    conv(), conv('replied_at'), conv('offered_at'),
    { ...conv('offered_at'), handed_off_at: at },
    { ...conv('replied_at'), closed_at: at },
    { ...conv('booked_at'), handed_off_at: at }
  ]);
  const reached = funnel.steps.map((s) => s.reached);
  assert.deepEqual(reached, [6, 5, 3, 3, 1, 1]);
  const parked = funnel.steps.reduce((n, s) => n + s.stopped + s.handedOff + s.closed, 0);
  assert.equal(parked + funnel.booked, funnel.total);
  assert.deepEqual(funnel.biggestDrop, { from: 'respondio', to: 'perfil', lost: 2 });
});

test('sin conversaciones no hay tasas inventadas', () => {
  const funnel = summariseFunnel([]);
  assert.equal(funnel.bookingRate, null);
  assert.equal(funnel.biggestDrop, null);
  assert.equal(llmHealth([]).fallbackRate, null);
});

test('un horario propuesto por el recordatorio se vio, no se eligió', () => {
  assert.deepEqual(changesFromActivity({ type: 'inactivity_nudge_slot_offer' }), { stamp: ['offered_at'] });
  assert.equal(changesFromSession({ status: 'scheduling_confirm' }), null);
  assert.deepEqual(changesFromSession({ status: 'scheduling_time' }), { stamp: ['offered_at'] });
});

test('la carrera sola no completa el perfil', () => {
  assert.equal(changesFromSession({ answers: '{"field":"Derecho"}' }), null);
  assert.deepEqual(changesFromSession({ answers: '{"field":"Derecho","university":"UNCP"}' }), { stamp: ['profiled_at'] });
  assert.equal(changesFromSession({ answers: 'no es json' }), null);
});

test('el guion fijo se cuenta aparte de la IA', () => {
  assert.deepEqual(changesFromActivity({ type: 'llm_response', source: 'fallback' }), { bump: 'fallback_turns' });
  assert.deepEqual(changesFromActivity({ type: 'llm_response', source: 'llm' }), { bump: 'llm_turns' });
  assert.equal(llmHealth([{ llm_turns: 3, fallback_turns: 1 }]).fallbackRate, 25);
});

test('el precio compara a los que preguntaron contra el resto', () => {
  const split = priceSplit([conv('price_asked_at', 'booked_at'), conv('price_asked_at'), conv()]);
  assert.equal(split.asked.rate, 50);
  assert.equal(split.rest.rate, 0);
});

test('cada contacto cae en una sola lista, la más urgente', () => {
  assert.equal(todoListFor({ unanswered: true, waitingAdvisor: true, sawSlots: true }), 'sin_respuesta');
  assert.equal(todoListFor({ waitingAdvisor: true, sawSlots: true }), 'espera_asesor');
  assert.equal(todoListFor({ sawSlots: true, askedPrice: true }), 'vio_horarios');
  assert.equal(todoListFor({ sawSlots: true, hasMeeting: true }), null);
  assert.equal(todoListFor({ askedPrice: true, discarded: true }), null);
  assert.equal(todoListFor({ unanswered: true, hasMeeting: true }), 'sin_respuesta');
});

test('la ventana de 24 h se cuenta desde el último mensaje del contacto', () => {
  const now = Date.now();
  assert.equal(windowOpen(new Date(now - 23 * 3600e3), now), true);
  assert.equal(windowOpen(new Date(now - 25 * 3600e3), now), false);
  assert.equal(windowOpen(null, now), false);
});
