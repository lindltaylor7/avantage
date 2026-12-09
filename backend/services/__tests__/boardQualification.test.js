import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import {
  BOARD_DISCARD_STATUSES,
  BOARD_PENDING_STATUSES,
  boardQualificationRate,
  boardQualified
} from '../boardQualification.js';
import {
  BOARD_DISCARD_STATUSES as ESPEJO_DESCARTE,
  BOARD_PENDING_STATUSES as ESPEJO_PENDIENTES,
  boardQualificationRate as espejoRate,
  boardQualified as espejoQualified
} from '../../../src/boardQualification.js';

/**
 * «Calificado» del tablero: la regla que estaba escrita a mano dentro de
 * `SetterFunnelView.vue`.
 *
 * El fallo que esto cierra: el tablero mostraba «7% de calificación» (derivado
 * de la etapa) y el exportable publicaba una columna llamada «Calificado» con
 * la OTRA calificación —la marca que pone una persona, vacía en casi todos los
 * leads—, así que la hoja decía «Sin calificar» en las 596 filas mientras la
 * pantalla decía 7%. Dos preguntas distintas con el mismo nombre.
 */

test('un lead que salió de la bandeja y no se descartó, califica', () => {
  assert.equal(boardQualified('calificando'), true);
  assert.equal(boardQualified('cita_agendada'), true);
  assert.equal(boardQualified('en_negociacion'), true);
  assert.equal(boardQualified('ganado'), true);
  // Y una columna que el equipo creó a mano: su clave la genera el servidor,
  // así que la regla no puede ser una lista de lo que califica.
  assert.equal(boardQualified('col_mtc2nwec_fij'), true);
});

test('la bandeja y la conversación abierta no califican todavía', () => {
  for (const status of ['nuevo', 'inbox', 'abierto', 'conversacion_abierta']) {
    assert.equal(boardQualified(status), false, status);
  }
});

test('el descarte y la pérdida no califican', () => {
  assert.equal(boardQualified('descartado'), false);
  assert.equal(boardQualified('perdido'), false);
});

test('sin status el resultado es null y no false', () => {
  /*
   * Un lead sin etapa no es un lead descalificado: es un dato que falta.
   * Devolver `false` lo contaría como "no califica" en el denominador, que es
   * mejorar o empeorar una cifra por no saber.
   */
  assert.equal(boardQualified(null), null);
  assert.equal(boardQualified(''), null);
  assert.equal(boardQualified(undefined), null);
});

test('el porcentaje se cuenta sobre TODOS los leads recibidos', () => {
  // 2 de 10 califican: los pendientes están en el denominador, que es lo que
  // permite leer la cifra como "de todo lo que entró, esto califica".
  const statuses = [
    'cita_agendada', 'ganado',
    'nuevo', 'conversacion_abierta', 'conversacion_abierta',
    'descartado', 'descartado', 'descartado', 'perdido', 'nuevo'
  ];
  assert.equal(boardQualificationRate(statuses), 20);
  assert.equal(boardQualificationRate([]), 0);
});

test('un lead sin status cuenta en el total y no en los calificados', () => {
  // Sacarlo del total mejoraría el porcentaje por no saber.
  assert.equal(boardQualificationRate(['ganado', null]), 50);
});

// ──────────────────────────── El espejo del frontend ────────────────────────

test('el espejo del frontend dice exactamente lo mismo', () => {
  /*
   * Son dos archivos porque el navegador no puede importar del backend, y es
   * justo la clase de duplicado que produjo este fallo. El test los compara
   * caso por caso: el día que alguien agregue una etapa de bandeja a uno y no
   * al otro, el tablero y el exportable vuelven a decir números distintos sin
   * que nada falle a la vista.
   */
  assert.deepEqual(ESPEJO_PENDIENTES, BOARD_PENDING_STATUSES);
  assert.deepEqual(ESPEJO_DESCARTE, BOARD_DISCARD_STATUSES);

  const casos = [
    'nuevo', 'inbox', 'abierto', 'conversacion_abierta', 'calificando', 'congelado',
    'transferido_closer', 'cita_agendada', 'en_negociacion', 'ganado', 'perdido',
    'descartado', 'col_mtc2nwec_fij', '', null, undefined
  ];
  for (const caso of casos) {
    assert.equal(espejoQualified(caso), boardQualified(caso), `espejo para ${caso}`);
  }
  assert.equal(espejoRate(['ganado', 'nuevo', 'descartado']), boardQualificationRate(['ganado', 'nuevo', 'descartado']));
});

test('el tablero usa el módulo y no su propia lista de estados', () => {
  /*
   * La regla vivía como cuatro claves en un `filter` dentro de la vista. Si
   * alguien vuelve a escribirla ahí, el módulo deja de ser la única fuente y el
   * número del tablero se separa del de la hoja otra vez — que es el fallo que
   * marketing reportó. Se comprueba sobre el archivo porque no hay forma de
   * comprobarlo desde el runtime del backend.
   */
  const vista = fs.readFileSync(
    path.join(process.cwd(), 'src', 'views', 'SetterFunnelView.vue'),
    'utf8'
  );
  assert.match(vista, /boardQualificationRate/, 'la vista debería usar el módulo compartido');
  assert.doesNotMatch(
    vista,
    /status\s*!==\s*'conversacion_abierta'/,
    'la lista de estados no debería estar escrita a mano en la vista'
  );
});
