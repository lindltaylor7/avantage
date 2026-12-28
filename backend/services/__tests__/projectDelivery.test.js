import { test } from 'node:test';
import assert from 'node:assert/strict';
import { projectProgress } from '../projectProgress.js';
import { projectProgress as mirror } from '../../../src/projectProgress.js';
import { buildProjectTimeline } from '../projectTimeline.js';
import { LABEL_WIDTH, layoutTimeline } from '../../../src/projectTimelineLayout.js';

const task = (status, deliverable_id = null) => ({ status, deliverable_id });
const item = (id, status) => ({ id, status });

test('el avance cuenta tareas y entregas, y el espejo dice lo mismo', () => {
  const cases = [
    [[], [], 0],
    [[task('completado'), task('pendiente')], [], 50],
    // Todo entregado y sin tareas marcaba 0 %.
    [[], [item(1, 'entregado'), item(2, 'entregado')], 100],
    [[], [item(1, 'entregado'), item(2, 'pendiente')], 50],
    // Lo ya entregado arrastra sus tareas aunque nadie las haya marcado.
    [[task('pendiente', 1), task('pendiente', 1)], [item(1, 'entregado')], 100],
    // Un entregable con tareas no suma además como unidad propia.
    [[task('completado', 1), task('pendiente', 1)], [item(1, 'pendiente')], 50]
  ];
  for (const [tasks, deliverables, expected] of cases) {
    assert.equal(projectProgress(tasks, deliverables), expected);
    assert.equal(mirror(tasks, deliverables), expected);
  }
});

const today = '2026-12-28';
const build = (extra) => buildProjectTimeline({
  project: { created_at: '2026-10-01T15:00:00Z', deadline: null, status: 'Activo' }, today, ...extra
});
const byId = (timeline, id) => timeline.events.find((event) => event.id === id);

test('la línea de tiempo cruza cobros y entregas sin llevar importes', () => {
  const timeline = build({
    payments: [
      { id: 1, estado: 'verificado', due_date: '2026-10-05', monto: 750 },
      { id: 2, estado: 'pagado', due_date: '2026-12-20', monto: 750 },
      { id: 3, estado: 'pendiente', due_date: '2026-12-20', monto: 750 },
      { id: 4, estado: 'pendiente', due_date: '2027-02-01', monto: 750 }
    ],
    deliverables: [
      { id: 1, title: 'Plan', status: 'entregado', due_date: '2026-10-20', delivered_at: '2026-10-25' },
      { id: 2, title: 'Capítulo I', status: 'pendiente', due_date: '2026-12-10' }
    ]
  });
  assert.deepEqual([1, 2, 3, 4].map((id) => byId(timeline, `payment-${id}`).tone), ['done', 'review', 'late', 'planned']);
  assert.equal(byId(timeline, 'payment-3').detail, 'No pagó');
  assert.equal(byId(timeline, 'payment-4').detail, 'Por vencer');
  assert.equal(byId(timeline, 'payment-2').label, 'Cuota 2 de 4');
  assert.equal(byId(timeline, 'deliverable-1').date, '2026-10-25');
  assert.equal(byId(timeline, 'deliverable-1').detail, 'Entregado fuera de fecha');
  assert.equal(byId(timeline, 'deliverable-2').tone, 'late');
  assert.doesNotMatch(JSON.stringify(timeline), /750|monto/);
});

test('lo que no tiene fecha se informa aparte en vez de desaparecer', () => {
  const timeline = build({ deliverables: [{ id: 9, title: 'Informe', status: 'pendiente', due_date: null }] });
  assert.deepEqual(timeline.undated.map((event) => event.label), ['Informe']);
});

test('un avance publicado de noche cae en su día de Lima', () => {
  const timeline = build({ updates: [{ id: 1, content: 'Hola', created_at: '2026-11-02T03:30:00Z' }] });
  assert.equal(byId(timeline, 'update-1').date, '2026-11-01');
});

test('dos eventos del mismo carril nunca se pisan', () => {
  const events = ['2026-12-01', '2026-12-02', '2026-12-02', '2027-03-01']
    .map((date, id) => ({ id, date, lane: 'entregables', label: 'x' }));
  const { lanes, width } = layoutTimeline(events, today);
  const { items } = lanes[0];
  for (const a of items) {
    assert.ok(a.left >= LABEL_WIDTH / 2 && a.left <= width - LABEL_WIDTH / 2);
    for (const b of items) {
      if (a !== b && a.row === b.row) assert.ok(Math.abs(a.left - b.left) >= LABEL_WIDTH);
    }
  }
});
