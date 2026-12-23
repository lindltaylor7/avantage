import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseNotBefore } from '../schedulingDates.js';
import { askedData, spentAsks, withoutQuestions } from '../askedQuestions.js';
import { busyPeriodsFromEvents, busyPeriodsFromMeetings, isWithinSchedule } from '../googleCalendarService.js';
import { BookingPoolService } from '../bookingPoolService.js';
import { WhatsappBotService, detectRedundantAsk, nextDataQuestion, shouldReopenClosedConversation } from '../whatsappBotService.js';
import { OllamaService, resolveWeekdayDate } from '../ollamaService.js';
import { describesThesisProgress, isExplicitRefusal } from '../leadSignals.js';
import { academicStatusFromReply, evaluateQualification } from '../leadQualification.js';
import { priceAnchor } from '../../copy/whatsappBotCopy.js';

/*
 * Los cinco hallazgos de diciembre de 2026 sobre el bot (ofrecía la reunión
 * antes de conocer a la persona, despedía a interesados, preguntaba el ciclo a
 * egresados, repetía preguntas y no respetaba la fecha) y la comprobación de
 * los horarios que ofrece.
 */

const MONDAY = '2026-12-21';

const limaIso = (offset) => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Lima' })
  .format(new Date(Date.now() + offset * 86400000));
const slotOn = (offset, time = '10:00', extra = {}) => {
  const date = limaIso(offset);
  const start = new Date(`${date}T${time}:00-05:00`);
  return {
    date, label: `${date} ${time}`, timeLabel: time,
    startTime: start.toISOString(), endTime: new Date(start.getTime() + 1800000).toISOString(), ...extra
  };
};

/* ------------------------------- fechas -------------------------------- */

test('un límite de fecha se entiende como "no antes de"', () => {
  const casos = {
    'después de Navidad': '2026-12-26',
    'mejor pasando navidad por favor': '2026-12-26',
    'después de año nuevo': '2027-01-02',
    'después de las fiestas': '2027-01-02',
    'después del 25': '2026-12-26',
    'después del 25 de diciembre': '2026-12-26',
    'a partir del 5 de enero': '2027-01-05',
    'la próxima semana': '2026-12-28',
    'el martes de la próxima semana': '2026-12-29',
    'la semana que viene en la tarde': '2026-12-28',
    'después del lunes': '2026-12-22',
    'a partir del jueves': '2026-12-24',
    'en enero': '2027-01-01',
    'el próximo mes': '2027-01-01',
    'en dos semanas': '2027-01-04'
  };
  for (const [texto, fecha] of Object.entries(casos)) assert.equal(parseNotBefore(texto, MONDAY), fecha, texto);
});

test('lo que no es un límite no se toma por uno', () => {
  for (const texto of [
    'después de las 5', 'después del trabajo', 'el jueves', 'mañana a las 3', 'el 23', '2',
    'sustento la próxima semana', 'tengo que entregar en enero', 'la próxima semana no puedo',
    'no puedo la próxima semana', 'la próxima semana te escribo', 'en diciembre', ''
  ]) assert.equal(parseNotBefore(texto, MONDAY), null, texto);
});

test('"después del lunes" ya no se resuelve como el lunes', () => {
  assert.equal(resolveWeekdayDate('después del lunes', MONDAY), null);
  assert.equal(resolveWeekdayDate('el lunes', MONDAY), MONDAY);
});

/* ------------------------------ el bot --------------------------------- */

function makeBot({ upcoming = [], forDate = null, status = 'scheduling_time', answers = {}, pool = {}, ollama = {}, lastBot = null } = {}) {
  const bot = Object.create(WhatsappBotService.prototype);
  let saved = { wa_id: '51900000000', status, bot_enabled: true, answers: JSON.stringify(answers) };
  bot.sent = [];
  bot.logged = [];
  bot.logActivity = (entry) => { bot.logged.push(entry); };
  bot.send = async (waId, text) => { bot.sent.push(text); };
  bot.getSession = async () => saved;
  bot.updateSession = async (waId, patch) => { saved = { ...saved, ...patch }; };
  bot.session = () => saved;
  bot.answers = () => JSON.parse(saved.answers);
  bot.moveFunnelStage = async () => {};
  bot.leadService = { findByPhone: async () => null };
  bot.whatsappMessageService = { getThread: async () => (lastBot ? [{ direction: 'outbound', body: lastBot }] : []) };
  bot.handOffToAdvisor = async (waId, reason) => { bot.handedOff = reason; };
  bot.ollamaService = ollama;
  bot.bookingPool = {
    getUpcomingFreeSlots: async ({ limit }) => upcoming.slice(0, limit),
    getFreeSlotsNearTime: async (time, { limit }) => upcoming.slice(0, limit),
    getFreeSlotsForDate: async (date) => forDate ?? upcoming.filter((s) => s.date === date),
    rankFreeSlots: (slots) => slots,
    ...pool
  };
  return bot;
}

test('pedir una fecha fuera de la agenda no ofrece nada anterior y queda anotada', async () => {
  const bot = makeBot({ upcoming: [slotOn(1), slotOn(2)], answers: { __scheduling: { slots: [slotOn(1)] } } });
  await bot.handleSchedulingTurn('51900000000', bot.session(), 'en dos semanas');

  assert.equal(bot.sent.length, 1);
  assert.match(bot.sent[0], /te escribimos con los horarios/);
  assert.doesNotMatch(bot.sent[0], /10:00/);
  assert.equal(bot.session().status, 'completed');
  assert.equal(bot.answers().__resumeOn, limaIso(14));
  assert.equal(bot.answers().__closedReason, 'pospuesto');
});

test('un límite dentro de la agenda solo deja los horarios desde ese día', async () => {
  // Los de mañana llenan el tope de la lista: recortar antes de filtrar
  // dejaría la oferta vacía.
  const manana = Array.from({ length: 12 }, (_, i) => slotOn(1, `${String(8 + i).padStart(2, '0')}:00`));
  const bot = makeBot({ upcoming: [...manana, slotOn(2, '09:00'), slotOn(2, '11:00')], answers: { __notBefore: limaIso(2) } });
  const slots = await bot._upcomingSlots({ limit: 5, days: 3, waId: '51900000000' });
  assert.deepEqual(slots.map((s) => s.date), [limaIso(2), limaIso(2)]);
});

test('un día fuera de la agenda de dos días no devuelve horarios', async () => {
  const lejos = slotOn(6);
  const bot = makeBot({ forDate: [lejos] });
  assert.deepEqual(await bot._slotsForDate(lejos.date, { limit: 5 }), []);
  assert.equal((await makeBot({ forDate: [slotOn(2)] })._slotsForDate(limaIso(2), { limit: 5 })).length, 1);
});

test('un horario que ya pasó no se ofrece aunque venga en la consulta', async () => {
  const bot = makeBot({ upcoming: [slotOn(-1), slotOn(1)] });
  assert.deepEqual((await bot._upcomingSlots({ limit: 5, waId: 'x' })).map((s) => s.date), [limaIso(1)]);
});

test('no se pide confirmar un horario que se ocupó: se ofrecen otros', async () => {
  const bot = makeBot({
    upcoming: [slotOn(2, '16:00')],
    answers: { __scheduling: { slots: [slotOn(1)] } },
    pool: { filterStillFree: async () => [] }
  });
  await bot.bookSlot('51900000000', slotOn(1));
  assert.match(bot.sent[0], /Justo nos tomaron ese horario/);
  assert.ok(!bot.sent.some((texto) => /¿Confirmo/.test(texto)));
});

test('antes de repetir la lista se quitan los horarios que se ocuparon', async () => {
  const [a, b] = [slotOn(1, '10:00'), slotOn(1, '11:00')];
  const scheduling = { slots: [a, b] };
  const bot = makeBot({ pool: { filterStillFree: async (slots) => slots.filter((s) => s.startTime === b.startTime) } });
  await bot._refreshShownSlots('x', scheduling);
  assert.deepEqual(scheduling.slots.map((s) => s.timeLabel), ['11:00']);
});

test('quien pidió una fecha puede volver a escribir hasta una semana después de ella', () => {
  const now = Date.parse('2027-01-08T15:00:00Z');
  const base = { __closedReason: 'pospuesto', __closedAt: '2026-12-21T15:00:00Z' };
  assert.equal(shouldReopenClosedConversation({ answers: { ...base, __resumedOn: '2027-01-04' } }, 'hola, ya puedo', now), true);
  assert.equal(shouldReopenClosedConversation({ answers: base }, 'hola, ya puedo', now), false);
});

/* ---------------------------- la agenda real --------------------------- */

const timed = (start, end, extra = {}) => ({ start: { dateTime: start }, end: { dateTime: end }, ...extra });

test('qué evento de Google ocupa al asesor', () => {
  const a = '2026-12-22T10:00:00-05:00';
  const b = '2026-12-22T11:00:00-05:00';
  assert.equal(busyPeriodsFromEvents([timed(a, b)]).length, 1);
  assert.equal(busyPeriodsFromEvents([timed(a, b, { status: 'cancelled' })]).length, 0);
  assert.equal(busyPeriodsFromEvents([timed(a, b, { transparency: 'transparent' })]).length, 0);
  assert.equal(busyPeriodsFromEvents([timed(a, b, { attendees: [{ self: true, responseStatus: 'declined' }] })]).length, 0);
});

test('las vacaciones de día completo tapan el día entero en hora de Lima', () => {
  const [busy] = busyPeriodsFromEvents([{ start: { date: '2026-12-22' }, end: { date: '2026-12-23' } }]);
  assert.equal(new Date(busy.start).toISOString(), '2026-12-22T05:00:00.000Z');
  assert.equal(new Date(busy.end).toISOString(), '2026-12-23T05:00:00.000Z');
});

test('una reunión del panel ocupa aunque su evento no esté en ese calendario', () => {
  const row = { start_time: '2026-12-22T15:00:00Z', end_time: '2026-12-22T15:30:00Z' };
  assert.equal(busyPeriodsFromMeetings([{ ...row, calendar_event_id: null }], []).length, 1);
  assert.equal(busyPeriodsFromMeetings([{ ...row, calendar_event_id: 'otro' }], []).length, 1);
  // Con el evento a la vista manda Google, que sabe si se movió de hora.
  assert.equal(busyPeriodsFromMeetings([{ ...row, calendar_event_id: 'e1' }], [{ id: 'e1' }]).length, 0);
});

test('un horario ofrecido tiene que seguir en la semana del asesor', () => {
  const rows = [{ day_of_week: 1, start_time: '10:00:00' }]; // martes
  assert.equal(isWithinSchedule(rows, new Date('2026-12-22T10:00:00-05:00')), true);
  assert.equal(isWithinSchedule(rows, new Date('2026-12-22T10:30:00-05:00')), false);
  assert.equal(isWithinSchedule(rows, new Date('2026-12-23T10:00:00-05:00')), false);
});

test('filterStillFree deja el bloque a nombre de quien sigue libre', async () => {
  const pool = new BookingPoolService({
    googleCalendarService: { filterOpenSlots: async (userId, blocks) => (userId === 7 ? blocks : []) }
  });
  const compartido = slotOn(1, '10:00', { advisorUserId: 5, advisorCandidates: [5, 7] });
  const soloDelCinco = slotOn(1, '11:00', { advisorUserId: 5, advisorCandidates: [5] });
  const libres = await pool.filterStillFree([compartido, soloDelCinco]);
  assert.deepEqual(libres.map((s) => [s.timeLabel, s.advisorUserId]), [['10:00', 7]]);
});

test('si no se puede leer la agenda, el horario se da por bueno', async () => {
  const pool = new BookingPoolService({ googleCalendarService: { filterOpenSlots: async () => { throw new Error('red'); } } });
  assert.equal((await pool.filterStillFree([slotOn(1, '10:00', { advisorUserId: 5 })])).length, 1);
});

/* ------------------------------ apertura ------------------------------- */

test('mientras falte un dato, el precio cierra con la pregunta y no con la reunión', () => {
  const texto = priceAnchor('Ana', '30 min', '¿De qué carrera es tu tesis y en qué universidad estudias?');
  assert.match(texto, /el número exacto te lo da el asesor/);
  assert.match(texto, /¿de qué carrera/);
  assert.doesNotMatch(texto, /gratis|Coordinamos/i);
  assert.doesNotMatch(texto, /S\/|\d{3,}/);
});

test('el formulario sin carrera ni universidad las pregunta antes de ofrecer la reunión', async () => {
  const bot = makeBot({ status: 'active' });
  bot._qualificationGate = async () => false;
  await bot.startWarmup('x', { stage: 'proyecto' }, {});
  assert.equal(bot.sent[0], '¿De qué carrera es tu tesis y en qué universidad estudias?');
  assert.equal(bot.session().status, 'active');

  await bot.startWarmup('x', { field: 'Derecho' }, {});
  assert.equal(bot.sent[1], '¿En qué universidad estudias?');

  await bot.startWarmup('x', { field: 'Derecho', university: 'UNMSM' }, {});
  assert.match(bot.sent[2], /¿La coordinamos\?/);
});

/* ----------------------------- despedidas ------------------------------ */

test('contar el avance o pedir que lo hagan no es despedirse', () => {
  for (const texto of ['ya avancé', 'no, ya avancé', 'me enviaron las observaciones', 'ya tengo avanzado', 'me falta el marco teórico', 'quiero que lo realicen']) {
    assert.equal(describesThesisProgress(texto), true, texto);
  }
  for (const texto of ['ya avancé con otro asesor', 'no me interesa', 'ya avancé por mi cuenta', 'no gracias']) {
    assert.equal(describesThesisProgress(texto), false, texto);
  }
});

test('solo un rechazo con todas las letras es explícito', () => {
  for (const texto of ['no me interesa', 'no gracias', 'buscaré en otro lado gracias igual', 'ya le comenté que no', 'ya conseguí a alguien', 'déjalo así']) {
    assert.equal(isExplicitRefusal(texto), true, texto);
  }
  for (const texto of ['no', 'no sé', 'no tengo tiempo ahora', 'ya tengo eso', 'no puedo a esa hora']) {
    assert.equal(isExplicitRefusal(texto), false, texto);
  }
});

const rechazo = { detectRefusal: async (text, { stepQuestion }) => { rechazo.visto = stepQuestion; return { refusing: true, kind: 'not_interested', source: 'llm' }; } };

test('en la duda se pregunta una vez antes de despedirse, y el "no" cierra', async () => {
  const bot = makeBot({ status: 'active', ollama: rechazo, lastBot: '¿Ya tienes un tema?' });
  assert.equal(await bot._closedAfterRefusal('x', 'no tengo nada de eso'), true);
  assert.equal(rechazo.visto, '¿Ya tienes un tema?', 'el LLM tiene que saber qué se le preguntó');
  assert.match(bot.sent[0], /¿Quieres que te ayudemos/);
  assert.equal(bot.session().status, 'active');

  assert.equal(await bot._closedAfterRefusal('x', 'no'), true);
  assert.match(bot.sent[1], /No te escribo más/);
  assert.equal(bot.session().status, 'completed');
});

test('un rechazo explícito cierra sin preguntar', async () => {
  const bot = makeBot({ status: 'active', ollama: rechazo });
  await bot._closedAfterRefusal('x', 'buscaré en otro lado');
  assert.match(bot.sent[0], /No te escribo más/);
});

test('un "sí" a la pregunta no reserva el horario que quedó pendiente', async () => {
  const bot = makeBot({
    status: 'scheduling_confirm', ollama: rechazo,
    answers: { __scheduling: { awaitingConfirm: slotOn(1), slots: [slotOn(1)] } }
  });
  await bot._closedAfterRefusal('x', 'no estoy seguro de eso');
  assert.equal(bot.session().status, 'scheduling_time');
  assert.equal(bot.answers().__scheduling.awaitingConfirm, undefined);
});

test('"después de Navidad" leído como aplazamiento se anota en vez de despedirlo', async () => {
  const bot = makeBot({ status: 'active' });
  await bot.closeAsPostponed('x', 'mejor en dos semanas');
  assert.equal(bot.answers().__resumeOn, limaIso(14));
  assert.doesNotMatch(bot.sent[0], /No te escribo más/);
});

/* -------------------------------- ciclo -------------------------------- */

test('quien dice que ya terminó es egresado', () => {
  assert.equal(academicStatusFromReply('soy bachiller'), 'Bachiller');
  assert.equal(academicStatusFromReply('ya terminé la carrera'), 'Egresado');
  assert.equal(academicStatusFromReply('egresé el año pasado'), 'Egresado');
  assert.equal(academicStatusFromReply('ya terminé', { answeringStudies: true }), 'Egresado');
  // A secas y sin haberle preguntado, puede hablar de cualquier cosa.
  assert.equal(academicStatusFromReply('ya terminé'), null);
  assert.equal(academicStatusFromReply('ya terminé la tesis', { answeringStudies: true }), null);
  assert.equal(academicStatusFromReply('todavía no egresé'), null);
  assert.equal(academicStatusFromReply('estoy por terminar la carrera', { answeringStudies: true }), null);
});

test('no se pregunta el ciclo a quien ya tiene capítulos u observaciones', () => {
  assert.equal(evaluateQualification({ academicStatus: 'Estudiante', thesisSituation: 'Levantamiento de Observaciones' }).status, 'qualified');
  assert.equal(evaluateQualification({ academicStatus: 'Estudiante', stage: 'capitulos' }).status, 'qualified');
  assert.equal(evaluateQualification({ academicStatus: 'Estudiante', stage: 'sin_tema' }).status, 'missing');
  // Un ciclo declarado sigue mandando.
  assert.equal(evaluateQualification({ academicStatus: 'Estudiante', cycle: 5, stage: 'capitulos' }).status, 'rejected');
});

/* ----------------------------- repeticiones ---------------------------- */

test('se reconoce qué dato pide un mensaje, solo dentro de la pregunta', () => {
  assert.deepEqual(askedData('¿Qué estudias?'), ['field']);
  assert.deepEqual(askedData('¿De qué trata tu tesis?'), ['problem']);
  assert.deepEqual(askedData('¿Sobre qué sería tu investigación?'), ['problem']);
  assert.deepEqual(askedData('¿Me cuentas tu carrera y universidad?'), ['field', 'university']);
  assert.deepEqual(askedData('¿De qué carrera es tu tesis y en qué universidad estudias?'), ['field', 'university']);
  assert.deepEqual(askedData('El costo depende de tu carrera. ¿Coordinamos?'), []);
});

test('un dato se pide como máximo dos veces', () => {
  const out = (text) => ({ direction: 'outbound', text });
  const hilo = [out('¿Qué estudias?'), { direction: 'inbound', text: 'hola' }, out('¿De qué carrera es tu tesis?')];
  assert.deepEqual(spentAsks(hilo.slice(0, 2)), []);
  assert.deepEqual(spentAsks(hilo), ['field']);
  assert.match(nextDataQuestion({ __askSpent: ['field'] }), /universidad/);
  assert.equal(nextDataQuestion({ __askSpent: ['field', 'university', 'problem'] }), null);
});

test('una pregunta por algo ya sabido se detecta aunque cambie de forma', () => {
  const todo = { field: 'Derecho', university: 'UNMSM', problem: 'algo', academicStatus: 'Bachiller' };
  for (const texto of ['¿Qué estudias?', '¿De qué trata tu tesis?', '¿Me cuentas tu carrera y universidad?', '¿En qué ciclo estás?']) {
    assert.ok(detectRedundantAsk(texto, todo), texto);
  }
  assert.equal(detectRedundantAsk('¿Me cuentas tu carrera y universidad?', { field: 'Derecho' }), null);
  assert.equal(withoutQuestions('Sí, trabajamos con contrato. ¿Qué estudias?'), 'Sí, trabajamos con contrato.');
});

test('sin LLM, parseSchedulingDate tampoco inventa el día de un límite', async () => {
  const servicio = Object.create(OllamaService.prototype);
  servicio.hasLLM = () => true;
  servicio._generateJSON = async () => ({ date: '2026-12-25', preferredTime: null, declined: false });
  assert.equal((await servicio.parseSchedulingDate('después del 25', MONDAY)).date, null);
});
