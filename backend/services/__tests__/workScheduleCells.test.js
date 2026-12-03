import { test } from 'node:test';
import assert from 'node:assert/strict';
import { blocksToCells, cellKey, cellsToBlocks, snapshotOf } from '../../../src/workScheduleCells.js';
import { cleanBlocks } from '../workSchedule.js';

/**
 * La traducción entre los bloques que viajan por la red y las casillas que
 * pinta la grilla. Las dos pantallas que editan un horario la hacen en las dos
 * direcciones, así que lo que importa es que la ida y la vuelta digan lo mismo.
 */

test('ida y vuelta devuelven el mismo horario', () => {
  const blocks = [
    { day_of_week: 0, start_time: '09:00', modality: 'presencial' },
    { day_of_week: 0, start_time: '09:30', modality: 'presencial' },
    { day_of_week: 2, start_time: '15:00', modality: 'virtual' },
    { day_of_week: 6, start_time: '20:30', modality: 'virtual' }
  ];

  const cells = blocksToCells(blocks);
  assert.equal(Object.keys(cells).length, 4);
  assert.equal(cells['0-09:00'], 'presencial');
  assert.equal(cells['6-20:30'], 'virtual');

  // Lo que vuelve al servidor pasa por su misma validación y no pierde nada.
  const vuelta = cleanBlocks(cellsToBlocks(cells));
  assert.equal(vuelta.length, 4);
  assert.deepEqual(
    [...vuelta].sort((a, b) => a.dayOfWeek - b.dayOfWeek || a.startTime.localeCompare(b.startTime)),
    [
      { dayOfWeek: 0, startTime: '09:00', modality: 'presencial' },
      { dayOfWeek: 0, startTime: '09:30', modality: 'presencial' },
      { dayOfWeek: 2, startTime: '15:00', modality: 'virtual' },
      { dayOfWeek: 6, startTime: '20:30', modality: 'virtual' }
    ]
  );
});

test('la hora lleva dos puntos, así que el primer guion siempre parte bien la clave', () => {
  /*
   * La clave es "<día>-<hh:mm>" con el día ADELANTE a propósito: partir por el
   * primer guion funciona pase lo que pase con el formato de la hora. Al revés
   * ("09:00-0") habría que partir por el último, que es la clase de detalle
   * que se rompe el día que alguien escriba un día con dos dígitos.
   */
  assert.equal(cellKey(3, '14:30'), '3-14:30');
  assert.deepEqual(
    cellsToBlocks({ '3-14:30': 'virtual' }),
    [{ dayOfWeek: 3, startTime: '14:30', modality: 'virtual' }]
  );
});

test('el servidor manda la hora con segundos y la grilla la recorta igual', () => {
  // `start_time` es CHAR(5) hoy, pero una columna TIME devolvería "09:00:00":
  // la casilla tiene que caer igual en 09:00 o el horario se dibujaría vacío.
  assert.deepEqual(
    blocksToCells([{ day_of_week: 1, start_time: '09:00:00', modality: 'presencial' }]),
    { '1-09:00': 'presencial' }
  );
});

test('la foto para detectar cambios no depende del orden', () => {
  /*
   * De un objeto no se puede confiar en el orden de las claves: pintar y
   * despintar la misma casilla tiene que volver a decir "guardado" en vez de
   * dejar el botón encendido para siempre.
   */
  const a = { '0-09:00': 'presencial', '2-15:00': 'virtual' };
  const b = { '2-15:00': 'virtual', '0-09:00': 'presencial' };
  assert.equal(snapshotOf(a), snapshotOf(b));

  // Cambiar la modalidad de una casilla SÍ es un cambio.
  assert.notEqual(snapshotOf(a), snapshotOf({ ...a, '2-15:00': 'presencial' }));
  assert.equal(snapshotOf({}), '');
});

test('sin nada no se rompe nada', () => {
  assert.deepEqual(blocksToCells(), {});
  assert.deepEqual(blocksToCells(null), {});
  assert.deepEqual(cellsToBlocks(), []);
  assert.deepEqual(cellsToBlocks(null), []);
  assert.equal(snapshotOf(null), '');
});
