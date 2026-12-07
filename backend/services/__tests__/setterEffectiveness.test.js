import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  EFFECTIVENESS_COMPONENTS,
  FAST_RESPONSE_MIN,
  leadOutcomes,
  scoreEffectiveness
} from '../setterEffectiveness.js';
import { leadFacts } from '../setterReportService.js';

/**
 * Efectividad de setters: el puntaje se arma con los veredictos de cada lead,
 * y la trazabilidad muestra esos mismos veredictos.
 */

const NOW = new Date('2026-12-07T12:00:00Z');

const entry = ({ lead = {}, verdict = {}, movedAt = null } = {}) => ({
  lead: { id: 1, status: 'conversacion_abierta', created_at: '2026-12-01T10:00:00Z', qualified: null, ...lead },
  verdict: { won: false, lost: false, graduated: false, meeting: null, ...verdict },
  movedAt
});

const facts = (e) => leadFacts(entry(e), { now: NOW });

test('los pesos suman 100 y cada componente dice de dónde sale', () => {
  assert.equal(EFFECTIVENESS_COMPONENTS.reduce((n, c) => n + c.weight, 0), 100);
  for (const c of EFFECTIVENESS_COMPONENTS) {
    assert.ok(c.source && c.formula && c.question, c.key);
  }
});

test('el cierre no es parte del puntaje: es trabajo del closer', () => {
  const keys = EFFECTIVENESS_COMPONENTS.map((c) => c.key);
  assert.ok(!keys.includes('won'));
  // Ganar no cambia ningún veredicto salvo que el lead deja de estar abierto.
  const abierto = leadOutcomes(facts({ lead: { first_response_at: '2026-12-01T10:05:00Z' } }));
  const ganado = leadOutcomes(facts({
    lead: { first_response_at: '2026-12-01T10:05:00Z' },
    verdict: { won: true }
  }));
  for (const key of ['contact', 'speed', 'qualification', 'meeting', 'attendance']) {
    assert.equal(abierto[key].result, ganado[key].result, key);
  }
  assert.equal(ganado.freshness.result, 'excluded');
});

test('la rapidez solo mira a los contestados, con el borde de 15 minutos incluido', () => {
  assert.equal(leadOutcomes(facts({})).speed.result, 'excluded');
  const justo = new Date(Date.parse('2026-12-01T10:00:00Z') + FAST_RESPONSE_MIN * 60000).toISOString();
  assert.equal(leadOutcomes(facts({ lead: { first_response_at: justo } })).speed.result, 'hit');
  assert.equal(leadOutcomes(facts({ lead: { first_response_at: '2026-12-01T11:00:00Z' } })).speed.result, 'miss');
});

test('una asistencia sin registrar se excluye, no se cuenta como ausencia', () => {
  const sinRegistro = facts({ verdict: { meeting: { active: 1, attended: 0, attendanceUnknown: 1, cancelled: 0 } } });
  assert.equal(leadOutcomes(sinRegistro).attendance.result, 'excluded');
  const ausente = facts({ verdict: { meeting: { active: 1, attended: 0, attendanceUnknown: 0, cancelled: 0 } } });
  assert.equal(leadOutcomes(ausente).attendance.result, 'miss');
  const fue = facts({ verdict: { meeting: { active: 1, attended: 1, attendanceUnknown: 0, cancelled: 0 } } });
  assert.equal(leadOutcomes(fue).attendance.result, 'hit');
  // Una reunión cancelada no es reunión conseguida.
  const cancelada = facts({ verdict: { meeting: { active: 0, attended: 0, attendanceUnknown: 0, cancelled: 1 } } });
  assert.equal(leadOutcomes(cancelada).meeting.result, 'miss');
});

test('calificar No cuenta como trabajo hecho; el vacío no', () => {
  assert.equal(leadOutcomes(facts({ lead: { qualified: 0 } })).qualification.result, 'hit');
  assert.equal(leadOutcomes(facts({ lead: { qualified: 1 } })).qualification.result, 'hit');
  assert.equal(leadOutcomes(facts({})).qualification.result, 'miss');
});

test('la cartera dormida usa el mismo umbral que el reporte', () => {
  const quieto = facts({ movedAt: '2026-11-20T12:00:00Z' });
  assert.equal(leadOutcomes(quieto).freshness.result, 'miss');
  const reciente = facts({ movedAt: '2026-12-05T12:00:00Z' });
  assert.equal(leadOutcomes(reciente).freshness.result, 'hit');
});

test('el puntaje es la suma de los puntos de cada componente, y los numeradores son los veredictos', () => {
  const lista = [
    facts({ lead: { first_response_at: '2026-12-01T10:02:00Z', qualified: 1 },
      verdict: { meeting: { active: 1, attended: 1, attendanceUnknown: 0, cancelled: 0 } },
      movedAt: '2026-12-06T00:00:00Z' }),
    facts({ movedAt: '2026-11-01T00:00:00Z' })
  ];
  const r = scoreEffectiveness(lista);
  const suma = r.components.reduce((n, c) => n + (c.points || 0), 0);
  assert.ok(Math.abs(suma - r.score) < 0.2);

  for (const c of r.components) {
    const hits = lista.filter((f) => leadOutcomes(f)[c.key].result === 'hit').length;
    assert.equal(c.numerator, hits, c.key);
  }
  assert.equal(r.lowSample, true);
});

test('un componente sin denominador no participa y su peso se reparte', () => {
  // Nadie tuvo reunión: Asistencia no tiene con qué medirse.
  const r = scoreEffectiveness([facts({ lead: { first_response_at: '2026-12-01T10:02:00Z', qualified: 1 }, movedAt: '2026-12-06T00:00:00Z' })]);
  const asistencia = r.components.find((c) => c.key === 'attendance');
  assert.equal(asistencia.denominator, 0);
  assert.equal(asistencia.points, null);
  assert.equal(r.weightCovered, 80);
  // Contacto, rapidez, calificación y cartera al 100%, reunión al 0%: 55/80.
  assert.equal(r.score, 68.8);
});

test('sin leads no hay puntaje', () => {
  const r = scoreEffectiveness([]);
  assert.equal(r.score, null);
  assert.equal(r.weightCovered, 0);
});
