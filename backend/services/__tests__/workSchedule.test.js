import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  MODALITIES,
  MODALITY_OPTIONS,
  cleanBlocks,
  countByModality,
  normalizeModality
} from '../workSchedule.js';

/**
 * El horario de asistencia: qué se acepta como bloque, probado sin base de
 * datos. De estas reglas depende que un horario guardado se pueda volver a
 * dibujar en la grilla.
 */

test('la modalidad es un catálogo cerrado y lo que no está no se adivina', () => {
  assert.equal(normalizeModality('presencial'), 'presencial');
  assert.equal(normalizeModality('  VIRTUAL '), 'virtual');
  /*
   * Lo que no se reconoce vuelve nulo en vez de caer en un valor por defecto:
   * guardar como "presencial" algo que vino mal escrito diría que alguien está
   * en la oficina un día que no lo está, que es el peor de los dos errores.
   */
  assert.equal(normalizeModality('oficina'), null);
  assert.equal(normalizeModality(''), null);
  assert.equal(normalizeModality(undefined), null);
  // Un valor que no es una clave propia tampoco entra por el prototipo.
  assert.equal(normalizeModality('toString'), null);
});

test('las opciones que viajan a la pantalla son el mismo catálogo', () => {
  // La leyenda de la grilla sale de acá, no de una copia en la vista.
  assert.deepEqual(
    MODALITY_OPTIONS.map((option) => option.key),
    Object.keys(MODALITIES)
  );
  assert.ok(MODALITY_OPTIONS.every((option) => option.label === MODALITIES[option.key]));
});

test('solo entran días de la semana, inicios de media hora y modalidades conocidas', () => {
  const limpios = cleanBlocks([
    { dayOfWeek: 0, startTime: '09:00', modality: 'presencial' },
    { dayOfWeek: 6, startTime: '20:30', modality: 'virtual' },
    { dayOfWeek: 7, startTime: '09:00', modality: 'presencial' },   // no existe el día 7
    { dayOfWeek: -1, startTime: '09:00', modality: 'virtual' },     // ni el -1
    { dayOfWeek: 2, startTime: '09:15', modality: 'presencial' },   // los bloques son de media hora
    { dayOfWeek: 2, startTime: '25:00', modality: 'presencial' },   // no es una hora
    { dayOfWeek: 3, startTime: '10:00', modality: 'oficina' }       // modalidad desconocida
  ]);

  assert.deepEqual(limpios, [
    { dayOfWeek: 0, startTime: '09:00', modality: 'presencial' },
    { dayOfWeek: 6, startTime: '20:30', modality: 'virtual' }
  ]);
});

test('un bloque no puede ser presencial y virtual a la vez: gana el primero', () => {
  /*
   * La clave de la tabla es (persona, día, hora) porque un rato es una cosa o
   * la otra. Sin desduplicar, el lote reventaría el único; y se queda el
   * PRIMERO para que el resultado no dependa del orden en que la pantalla
   * recorrió su grilla.
   */
  const limpios = cleanBlocks([
    { dayOfWeek: 1, startTime: '11:00', modality: 'presencial' },
    { dayOfWeek: 1, startTime: '11:00', modality: 'virtual' }
  ]);
  assert.equal(limpios.length, 1);
  assert.equal(limpios[0].modality, 'presencial');
});

test('el horario llega también con los nombres de columna de la base', () => {
  // La pantalla manda `dayOfWeek`/`startTime`; un reenvío de lo que devolvió
  // el GET viene con `day_of_week`/`start_time` y tiene que valer igual.
  assert.deepEqual(
    cleanBlocks([{ day_of_week: 4, start_time: '08:30', modality: 'virtual' }]),
    [{ dayOfWeek: 4, startTime: '08:30', modality: 'virtual' }]
  );
});

test('sin bloques no se rompe nada', () => {
  assert.deepEqual(cleanBlocks(), []);
  assert.deepEqual(cleanBlocks(null), []);
  assert.deepEqual(countByModality(), { presencial: 0, virtual: 0, total: 0 });
});

test('se cuentan bloques de media hora, no horas', () => {
  /*
   * El bloque es la unidad en la que se pinta y en la que se guarda; quien
   * quiera horas divide entre dos, que es lo que ya hace la tarjeta del banco
   * de closers. Convertir acá obligaría a deshacerlo para el dato crudo.
   */
  const conteo = countByModality([
    { modality: 'presencial' },
    { modality: 'presencial' },
    { modality: 'virtual' },
    { modality: 'inventada' }
  ]);
  assert.deepEqual(conteo, { presencial: 2, virtual: 1, total: 3 });
});
