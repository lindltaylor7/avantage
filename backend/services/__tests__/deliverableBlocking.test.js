import { test } from 'node:test';
import assert from 'node:assert/strict';
import { taskProgress } from '../deliverableService.js';
import { blocksDelivery, clientPaymentTag, deliveryBlockReason } from '../deliveryGate.js';

/**
 * Cuándo se puede entregar. La regla vive en el backend y no solo en el botón:
 * una pestaña vieja o una llamada directa a la API se la saltarían.
 *
 * Hasta el 28/12/2026 alcanzaba con que la cuota estuviera `pagado`; el equipo
 * definió que no se envía nada hasta que Finanzas lo verifique.
 */
const sale = { fromSale: true, incomeId: 7, code: 'ING-7', cuota: '2da' };

test('solo un pago verificado por Finanzas deja entregar', () => {
  assert.equal(blocksDelivery('verificado'), false);
  assert.equal(blocksDelivery('pagado'), true);
  assert.equal(blocksDelivery('pendiente'), true);
  assert.equal(blocksDelivery(undefined), true);
  assert.equal(deliveryBlockReason({ ...sale, estado: 'verificado' }), null);
});

test('el motivo distingue al que no pagó del que espera a Finanzas', () => {
  assert.match(deliveryBlockReason({ ...sale, estado: 'pendiente' }), /no está pagada/);
  assert.match(deliveryBlockReason({ ...sale, estado: 'pagado' }), /Finanzas todavía no la verifica/);
});

test('sin cuota atada: un proyecto de cliente se frena, uno libre no', () => {
  // Los importados del contrato llegan sin cuota, y así salían gratis.
  assert.match(deliveryBlockReason({ fromSale: true, incomeId: null }), /con qué cuota/);
  assert.equal(deliveryBlockReason({ fromSale: false, incomeId: null }), null);
});

test('a Proyectos le llega si el cliente pagó, en una palabra', () => {
  assert.equal(clientPaymentTag({ ...sale, estado: 'verificado' }), 'pagado');
  assert.equal(clientPaymentTag({ ...sale, estado: 'pagado' }), 'en_revision');
  assert.equal(clientPaymentTag({ ...sale, estado: 'pendiente' }), 'no_pagado');
  assert.equal(clientPaymentTag({ fromSale: true, incomeId: null }), 'sin_cuota');
  assert.equal(clientPaymentTag({ fromSale: false, incomeId: null }), null);
});

/**
 * Un entregable es además el paquete de trabajo que hay que terminar para poder
 * entregarlo: sus tareas (`tasks.deliverable_id`) le dan avance propio dentro
 * de la ficha del proyecto.
 */
test('el avance de un entregable sale de sus tareas', () => {
  assert.equal(taskProgress(0, 4), 0);
  assert.equal(taskProgress(1, 4), 25);
  assert.equal(taskProgress(3, 4), 75);
  assert.equal(taskProgress(4, 4), 100);
});

test('un entregable sin tareas no tiene avance, que no es lo mismo que 0 %', () => {
  // Pintarle una barra en cero haría ver como atrasado un plan que recién se
  // está armando. La pantalla dice "Sin tareas todavía".
  assert.equal(taskProgress(0, 0), null);
  assert.equal(taskProgress(0, undefined), null);
});
