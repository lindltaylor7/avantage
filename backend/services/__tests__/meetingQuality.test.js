import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  MEETING_QUALITY_BANDS,
  MEETING_QUALITY_LABELS,
  MEETING_QUALITY_VALUES,
  meetingQuality,
  tallyMeetingQuality
} from '../meetingQuality.js';
import { ScheduledMeetingService } from '../scheduledMeetingService.js';

/**
 * Una cita **asistida** no es una cita **buena**.
 *
 * El 01/11/2026 `attendance` separó la cita agendada de la que de verdad
 * ocurrió, que era la fuga grande: un anuncio que trae gente que agenda y no
 * aparece se leía igual que uno que trae gente que se presenta. Quedaba la
 * mitad de arriba — de las reuniones que sí ocurren, unas son con alguien que
 * tiene tema, plazo y presupuesto y otras con alguien que entró a preguntar, y
 * contadas juntas el anuncio que trae curiosos se lee tan bien como el que
 * trae clientes.
 *
 * Lo que fijan estas pruebas son las dos cosas de las que depende que el dato
 * sirva: el **cuarto estado** —"nadie la calificó" no es "salió mala"— y que
 * las bandas se cuenten sobre las reuniones que OCURRIERON, que es lo que
 * permite comprobar una fila del reporte sumando lo que hay en ella.
 */

// ───────────────────────── Las tres bandas y la cuarta ──────────────────────

test('la calidad tiene tres bandas escritas y un cuarto estado que es el vacío', () => {
  assert.deepEqual(MEETING_QUALITY_BANDS, ['alta', 'media', 'baja']);
  assert.deepEqual([...MEETING_QUALITY_VALUES].sort(), ['alta', 'baja', 'media']);
  // El null no está en el conjunto a propósito, igual que en
  // `ATTENDANCE_VALUES`: no es un valor que se elija, es la ausencia de
  // registro.
  assert.equal(MEETING_QUALITY_VALUES.has(null), false);
  // Cada banda tiene su nombre en pantalla: la píldora SIEMPRE lleva la banda
  // escrita, porque el ámbar y el rojo son el mismo color con deuteranopía.
  for (const banda of MEETING_QUALITY_BANDS) {
    assert.ok(MEETING_QUALITY_LABELS[banda], `la banda ${banda} no tiene etiqueta`);
  }
});

test('la banda se reconoce aunque venga con mayúsculas o espacios', () => {
  assert.equal(meetingQuality('alta'), 'alta');
  assert.equal(meetingQuality('Alta'), 'alta');
  assert.equal(meetingQuality('  MEDIA  '), 'media');
  assert.equal(meetingQuality('Baja'), 'baja');
});

test('lo que no es una de las tres se lee como sin registrar, no como baja', () => {
  /*
   * Contarlo como "baja" acusaría al anuncio de traer gente mala cuando lo que
   * pasa es que la reunión no se calificó — el mismo error con el signo
   * cambiado que cuando `leads.qualified` se derivaba de la etapa y decía "Sí"
   * en 403 de 403 leads.
   */
  for (const valor of [null, undefined, '', '   ', 0, 3, {}, 'excelente', 'altísima']) {
    assert.equal(meetingQuality(valor), null, String(valor));
  }
});

// ──────────────── El conteo cuadra, y su denominador son las citas ──────────

test('las tres bandas y el sin registrar suman las reuniones contadas', () => {
  const reuniones = ['Alta', 'alta', 'media', null, 'Baja', 'excelente'];
  const tally = tallyMeetingQuality(reuniones.map(meetingQuality));
  const total = [...MEETING_QUALITY_BANDS, 'sinRegistrar'].reduce((acc, k) => acc + tally[k], 0);

  // Es lo único que permite afirmar que ninguna reunión se contó dos veces ni
  // se quedó fuera, igual que los cajones de `reconciliationBuckets`.
  assert.equal(total, reuniones.length);
  assert.deepEqual(tally, { alta: 2, media: 1, baja: 1, sinRegistrar: 2 });
});

test('una lista vacía no inventa bandas en cero sobre reuniones que no existen', () => {
  assert.deepEqual(tallyMeetingQuality([]), { alta: 0, media: 0, baja: 0, sinRegistrar: 0 });
});

// ───────── La calidad es de una reunión que ocurrió, y eso se aplica ────────

test('una banda que no existe se rechaza antes de tocar la base', async () => {
  const service = new ScheduledMeetingService();

  for (const invalido of ['excelente', 'ALTISIMA', 'buena', 5]) {
    await assert.rejects(
      () => service.setQuality(1, invalido),
      (error) => {
        assert.equal(error.code, 'INVALID_MEETING_QUALITY');
        return true;
      },
      String(invalido)
    );
  }
});

/*
 * Lo que NO se prueba acá, a propósito: que vaciar la calidad quede permitido
 * y que una reunión sin asistencia registrada se rechace con
 * `QUALITY_WITHOUT_ATTENDANCE`. Las dos necesitan la fila de la reunión, o sea
 * MySQL, y una prueba que abre una conexión para comprobar una regla tarda
 * medio minuto en fallar por el timeout de la base. La validación del VALOR se
 * movió delante de la consulta justamente para poder fijarla acá.
 */
