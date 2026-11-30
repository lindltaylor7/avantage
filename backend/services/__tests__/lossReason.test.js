import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  LOSS_REASONS,
  LOSS_REASON_META,
  acceptsLossReason,
  lossReasonLabel,
  normalizeLossReason,
  tallyLossReasons
} from '../lossReason.js';
import { LOST_STATUSES } from '../salesFunnelStage.js';
import { lossStage } from '../lossStage.js';
import * as pantalla from '../../../src/lossReason.js';

/**
 * Por qué se perdió un lead: el catálogo cerrado, sus reglas, y que el espejo
 * de la pantalla diga exactamente lo mismo que el servidor.
 */

test('son los cuatro motivos acordados, en orden', () => {
  assert.deepEqual(LOSS_REASONS, [
    'precio_elevado',
    'clic_por_error',
    'largo_plazo',
    'no_interesado_ahora'
  ]);
});

test('cada motivo tiene nombre largo y nombre corto', () => {
  // El corto es el que entra en la tarjeta (52 px de alto, compartiendo renglón
  // con la fecha); el largo es el de la ficha y los reportes.
  for (const key of LOSS_REASONS) {
    const meta = LOSS_REASON_META[key];
    assert.ok(meta.label, `${key} sin etiqueta`);
    assert.ok(meta.short, `${key} sin nombre corto`);
    assert.ok(meta.short.length <= meta.label.length, `${key}: el corto no es más corto`);
    assert.ok(meta.hint, `${key} sin criterio escrito`);
  }
});

/* ───────────────────── El espejo de la pantalla ───────────────────────────── */

test('la pantalla ofrece exactamente los motivos que el servidor acepta', () => {
  /*
   * Sin esta comprobación, agregar un motivo de un solo lado deja la pantalla
   * ofreciendo algo que la ruta rechaza con 422, o un motivo guardado que la
   * tarjeta no sabe nombrar. Es la misma prueba (y la misma razón) que la del
   * reparto de leads contra su espejo.
   */
  assert.deepEqual(pantalla.LOSS_REASONS, LOSS_REASONS);
  for (const key of LOSS_REASONS) {
    assert.equal(pantalla.LOSS_REASON_META[key].label, LOSS_REASON_META[key].label, `${key}: etiqueta distinta`);
    assert.equal(pantalla.LOSS_REASON_META[key].short, LOSS_REASON_META[key].short, `${key}: nombre corto distinto`);
    assert.equal(pantalla.LOSS_REASON_META[key].icon, LOSS_REASON_META[key].icon, `${key}: icono distinto`);
  }
});

test('las dos puntas preguntan lo mismo por la etapa de pérdida', () => {
  // La tarjeta decide con esto si ofrece el motivo; el servidor, si lo acepta.
  // Si se separan, el botón ofrece algo que la ruta contesta con 409.
  assert.deepEqual(pantalla.LOST_STATUSES.slice().sort(), [...LOST_STATUSES].sort());
  for (const status of LOST_STATUSES) {
    assert.equal(pantalla.acceptsLossReason(status), true, status);
  }
  assert.equal(pantalla.acceptsLossReason('calificando'), false);
});

/* ─────────────────────────── Qué se acepta ───────────────────────────────── */

test('un motivo del catálogo se guarda tal cual', () => {
  assert.equal(normalizeLossReason('precio_elevado'), 'precio_elevado');
  assert.equal(normalizeLossReason(' largo_plazo '), 'largo_plazo');
});

test('vacío es un VALOR: "nadie registró por qué"', () => {
  // No es "falta el dato": separa al lead que nadie revisó del que alguien
  // revisó y explicó, igual que los tres estados de `qualified`.
  assert.equal(normalizeLossReason(null), null);
  assert.equal(normalizeLossReason(''), null);
  assert.equal(normalizeLossReason(undefined), null);
});

test('lo que no es del catálogo se rechaza, no se aproxima', () => {
  // Un motivo inventado es texto libre por la puerta de atrás, y con eso el
  // mismo motivo se escribe de cinco maneras y no se puede sumar ninguna.
  assert.equal(normalizeLossReason('muy caro'), undefined);
  assert.equal(normalizeLossReason('PRECIO_ELEVADO'), undefined);
});

test('el motivo solo vale sobre un lead perdido', () => {
  assert.equal(acceptsLossReason('perdido'), true, 'Perdido, del Funnel de Ventas');
  assert.equal(acceptsLossReason('descartado'), true, 'No Califica / Sin Resp., del setter');
  assert.equal(acceptsLossReason('calificando'), false);
  assert.equal(acceptsLossReason('ganado'), false);
});

test('los dos tableros admiten los MISMOS motivos', () => {
  /*
   * El motivo es por qué se fue, no dónde estaba: un "precio elevado" en el
   * setter es alguien que preguntó cuánto cuesta y se fue, y en ventas una
   * propuesta que no cerró. Que el catálogo dependiera del tablero haría
   * imposible sumar los dos.
   */
  for (const status of ['perdido', 'descartado']) {
    for (const key of LOSS_REASONS) {
      assert.equal(acceptsLossReason(status) && LOSS_REASONS.includes(key), true);
    }
  }
});

/* ──────────────────── Cruzado con el PASO de la pérdida ──────────────────── */

test('el motivo no dice el paso ni el paso dice el motivo', () => {
  // `lossStage.js` contesta DÓNDE se perdió y este módulo POR QUÉ: son dos
  // preguntas y se cuentan cruzadas.
  assert.equal(lossStage({ status: 'perdido' }), 'perdido_ventas');
  assert.equal(lossStage({ status: 'descartado', responded: true }), 'descartado_tras_contacto');
  assert.equal(lossReasonLabel('precio_elevado'), 'Precio elevado');
  assert.equal(lossReasonLabel('descartado_tras_contacto'), null, 'un paso no es un motivo');
});

/* ──────────────────────────── El recuento ────────────────────────────────── */

test('la suma de los cuatro motivos y los sin motivo es el total', () => {
  // Es la propiedad que permite comprobar el desglose contra el contador de
  // perdidos que ya se publicaba.
  const reasons = ['precio_elevado', 'precio_elevado', 'largo_plazo', null, null, 'clic_por_error'];
  const tally = tallyLossReasons(reasons);
  assert.equal(tally.precio_elevado, 2);
  assert.equal(tally.largo_plazo, 1);
  assert.equal(tally.clic_por_error, 1);
  assert.equal(tally.no_interesado_ahora, 0);
  assert.equal(tally.sin_motivo, 2);
  assert.equal(Object.values(tally).reduce((a, b) => a + b, 0), reasons.length);
});

test('"sin motivo" se publica siempre, aunque sea cero', () => {
  // Una tasa de motivos que no dice cuántos faltan se lee como completa.
  const tally = tallyLossReasons(['precio_elevado']);
  assert.equal(tally.sin_motivo, 0);
  assert.ok('sin_motivo' in tally);
});

test('un motivo que ya no existe no se cuenta como suyo sino como sin motivo', () => {
  // Pasa si alguien quita un motivo del catálogo con filas ya guardadas: la
  // suma tiene que seguir cerrando.
  const tally = tallyLossReasons(['motivo_viejo', 'precio_elevado']);
  assert.equal(tally.sin_motivo, 1);
  assert.equal(Object.values(tally).reduce((a, b) => a + b, 0), 2);
});
