import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  BANK_BLOCKERS,
  advisorBankStatus,
  bookingAdvisorFor,
  mergeSlotBank,
  otherAdvisorsFor,
  pickAdvisorForSlot
} from '../bookingPool.js';

/**
 * El banco de horas libres de los closers, probado sin base de datos y sin
 * Google.
 *
 * Lo que se verifica acá es lo que no se puede ver leyendo una conversación:
 * que la misma hora no se ofrezca dos veces, que el reparto por carga sea
 * determinista y que un closer al que le falta algo no aporte horas en
 * silencio.
 */

const slot = (startTime, extra = {}) => ({
  startTime,
  endTime: startTime,
  label: `bloque ${startTime}`,
  date: startTime.slice(0, 10),
  ...extra
});

/* ─────────────────── Quién puede recibir una reunión ──────────────────────── */

test('un closer aporta horas solo con el banco, Google y su horario', () => {
  const ok = advisorBankStatus({ enabled: true, googleConnected: true, availabilityBlocks: 12 });
  assert.equal(ok.bookable, true);
  assert.equal(ok.blocked_reason, null);
});

test('sin Google conectado no aporta horas, y el motivo lo dice', () => {
  // Es el caso del closer que entra mañana: alguien lo marca en el banco y
  // hasta que él conecte su cuenta no hay dónde crearle el evento.
  const estado = advisorBankStatus({ enabled: true, googleConnected: false, availabilityBlocks: 12 });
  assert.equal(estado.bookable, false);
  assert.equal(estado.blocked_reason, 'sin_google');
  assert.equal(estado.blocked_label, BANK_BLOCKERS.sin_google);
});

test('con Google pero sin horario pintado tampoco: no hay bloque que cruzar', () => {
  const estado = advisorBankStatus({ enabled: true, googleConnected: true, availabilityBlocks: 0 });
  assert.equal(estado.bookable, false);
  assert.equal(estado.blocked_reason, 'sin_horario');
});

test('fuera del banco no recibe reuniones aunque lo tenga todo', () => {
  // El orden importa: estar fuera del banco es la razón que manda, y decirle
  // "no pintó su horario" a quien nadie marcó manda a pedirle algo que no
  // arregla nada.
  const estado = advisorBankStatus({ enabled: false, googleConnected: true, availabilityBlocks: 20 });
  assert.equal(estado.blocked_reason, 'apagado');
});

test('el valor por defecto es "no aporta": lo que no se sabe no se supone', () => {
  assert.equal(advisorBankStatus().bookable, false);
});

/* ────────────────────── De quién es cada hora libre ───────────────────────── */

test('con un solo closer libre, la hora es suya', () => {
  assert.equal(pickAdvisorForSlot([7]), 7);
});

test('la hora se la queda el closer con menos reuniones', () => {
  // El reparto por carga es lo que hace que el closer nuevo reciba trabajo:
  // con un orden fijo no recibiría nada hasta que el primero se llene.
  const elegido = pickAdvisorForSlot([7, 9], {
    loadByAdvisor: new Map([[7, 3], [9, 1]]),
    order: [7, 9]
  });
  assert.equal(elegido, 9);
});

test('empatados en carga, decide el orden del banco', () => {
  const elegido = pickAdvisorForSlot([9, 7], {
    loadByAdvisor: new Map([[7, 2], [9, 2]]),
    order: [7, 9]
  });
  assert.equal(elegido, 7);
});

test('sin nada que los distinga, la elección es estable', () => {
  // No es un criterio de negocio: sin un desempate fijo, dos lecturas seguidas
  // de la misma agenda podrían atribuir la misma hora a personas distintas, y
  // entonces el bloque que el lead ve en pantalla no es el que se le reserva.
  const dos = () => pickAdvisorForSlot([9, 7], { loadByAdvisor: new Map() });
  assert.equal(dos(), dos());
  assert.equal(dos(), 7);
});

test('el closer que ya venía atendiendo al contacto le gana a la carga', () => {
  // Una reunión que se mueve no cambia de persona: el que ya habló con el lead
  // es el que tiene el contexto.
  const elegido = pickAdvisorForSlot([7, 9], {
    loadByAdvisor: new Map([[7, 8], [9, 0]]),
    preferredAdvisorId: 7,
    order: [7, 9]
  });
  assert.equal(elegido, 7);
});

test('el closer preferido que NO tiene esa hora libre no se fuerza', () => {
  // Preferirlo igual sería agendar encima de algo que ya tiene.
  const elegido = pickAdvisorForSlot([9], { preferredAdvisorId: 7 });
  assert.equal(elegido, 9);
});

test('sin ningún closer libre no hay a quién atribuirle la hora', () => {
  assert.equal(pickAdvisorForSlot([]), null);
});

/* ──────────────────────── La lista que ve el lead ─────────────────────────── */

test('la misma hora libre para dos closers se ofrece UNA vez', () => {
  // El lead ve horas, no personas: dos "10:00 a.m." en una lista numerada no
  // son dos opciones, son un error de la lista.
  const banco = mergeSlotBank([
    { advisorUserId: 7, slots: [slot('2026-12-02T15:00:00.000Z')] },
    { advisorUserId: 9, slots: [slot('2026-12-02T15:00:00.000Z')] }
  ], { loadByAdvisor: new Map([[7, 1], [9, 0]]), order: [7, 9] });

  assert.equal(banco.length, 1);
  assert.equal(banco[0].advisorUserId, 9, 'se la queda el que menos reuniones tiene');
  assert.deepEqual(banco[0].advisorCandidates, [7, 9], 'los dos quedan anotados como suplentes');
});

test('las horas de los dos se suman y salen en orden cronológico', () => {
  const banco = mergeSlotBank([
    { advisorUserId: 7, slots: [slot('2026-12-02T20:00:00.000Z')] },
    { advisorUserId: 9, slots: [slot('2026-12-02T15:00:00.000Z'), slot('2026-12-02T16:00:00.000Z')] }
  ]);

  assert.deepEqual(banco.map((b) => b.startTime), [
    '2026-12-02T15:00:00.000Z',
    '2026-12-02T16:00:00.000Z',
    '2026-12-02T20:00:00.000Z'
  ]);
  assert.deepEqual(banco.map((b) => b.advisorUserId), [9, 9, 7]);
});

test('el bloque conserva lo que traía: etiqueta, fecha y fin', () => {
  // De esos campos cuelga todo el agendamiento (la lista numerada, el footer,
  // la confirmación): el banco agrega el closer, no reemplaza el bloque.
  const [bloque] = mergeSlotBank([{ advisorUserId: 7, slots: [slot('2026-12-02T15:00:00.000Z')] }]);
  assert.equal(bloque.label, 'bloque 2026-12-02T15:00:00.000Z');
  assert.equal(bloque.date, '2026-12-02');
  assert.equal(bloque.endTime, '2026-12-02T15:00:00.000Z');
});

test('un banco sin aportes no inventa horarios', () => {
  assert.deepEqual(mergeSlotBank([]), []);
  assert.deepEqual(mergeSlotBank([{ advisorUserId: 7, slots: [] }]), []);
});

test('la carga no se mueve mientras se reparte la lista', () => {
  /*
   * Los cuatro bloques que se ofrecen los tiene libres el mismo par de
   * closers; de los cuatro se reserva UNO. Si la carga se fuera incrementando
   * al repartir, los bloques se alternarían por una carga que no existe — y la
   * atribución se recalcula entera en la lectura siguiente contra la real.
   */
  const horas = ['15:00', '15:30', '16:00', '16:30'].map((h) => slot(`2026-12-02T${h}:00.000Z`));
  const banco = mergeSlotBank([
    { advisorUserId: 7, slots: horas },
    { advisorUserId: 9, slots: horas }
  ], { loadByAdvisor: new Map([[7, 2], [9, 0]]), order: [7, 9] });

  assert.deepEqual(banco.map((b) => b.advisorUserId), [9, 9, 9, 9]);
});

/* ─────────────────────────── La reserva ──────────────────────────────────── */

test('la reunión se crea en el calendario que el bloque dice', () => {
  assert.equal(bookingAdvisorFor({ advisorUserId: 9 }, 1), 9);
});

test('un bloque sin closer cae al asesor de siempre', () => {
  // Es el caso de las conversaciones que estaban a medio agendar en el
  // despliegue: sus bloques se guardaron en la sesión sin closer, y sin este
  // respaldo cada una se habría caído al confirmar.
  assert.equal(bookingAdvisorFor({ label: 'Mar, 2 dic, 10:00 a. m.' }, 1), 1);
  assert.equal(bookingAdvisorFor(undefined, 1), 1);
});

test('sin bloque y sin respaldo no se agenda a ciegas', () => {
  assert.equal(bookingAdvisorFor({}, null), null);
  assert.equal(bookingAdvisorFor({ advisorUserId: 0 }, 0), null);
});

test('los suplentes de una hora son los demás closers que la tenían libre', () => {
  // Es lo que permite que el lead se quede con SU hora cuando el closer al que
  // se le atribuyó se ocupó entre que se ofreció y que la aceptó.
  const bloque = { advisorCandidates: [7, 9, 4] };
  assert.deepEqual(otherAdvisorsFor(bloque, 9), [7, 4]);
  assert.deepEqual(otherAdvisorsFor({ advisorCandidates: [9] }, 9), []);
  assert.deepEqual(otherAdvisorsFor({}, 9), []);
});
