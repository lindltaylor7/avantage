/**
 * Las reglas puras del horario de asistencia: qué modalidades existen y qué
 * se acepta como bloque.
 *
 * Viven fuera del servicio para poder probarlas sin base de datos, y son el
 * ÚNICO sitio que decide qué es válido: la pantalla pinta una grilla, pero lo
 * que llega por la red puede ser cualquier cosa — y de esto depende que un
 * horario guardado se pueda volver a dibujar.
 */

/**
 * Las dos formas de asistir. El catálogo es **cerrado** y viaja a la pantalla
 * en la respuesta del GET (no copiado en la vista), por la misma razón que los
 * tipos de notificación: con una copia en cada lado, la modalidad que se
 * agregue mañana aparece en la base y no en el formulario.
 *
 * Es un catálogo y no texto libre porque de esto cuelga poder contar cuánto
 * trabaja el equipo desde la oficina: con un campo libre, "presencial",
 * "oficina" y "en sede" son tres cosas que no se pueden sumar. Es el mismo
 * criterio de `THESIS_SITUATIONS` y de los motivos de pérdida.
 */
export const MODALITIES = {
  presencial: 'Presencial',
  virtual: 'Virtual'
};

/** Las opciones tal como las necesita la pantalla para su leyenda. */
export const MODALITY_OPTIONS = Object.entries(MODALITIES).map(([key, label]) => ({ key, label }));

/** El día de la semana como lo guarda la tabla: 0 = lunes, 6 = domingo. */
const DAYS_IN_WEEK = 7;
/** El inicio de un bloque, "HH:MM" en punto o y media. */
const SLOT_RE = /^([01]\d|2[0-3]):(00|30)$/;

/**
 * La modalidad pedida, o `null` si no es una de las conocidas.
 *
 * Lo que no se reconoce vuelve nulo y el bloque se descarta, en vez de caer en
 * un valor por defecto: guardar como "presencial" algo que vino mal escrito
 * haría que el horario dijera que alguien está en la oficina un día que no lo
 * está, que es el peor de los dos errores posibles.
 */
export function normalizeModality(value) {
  const key = String(value || '').trim().toLowerCase();
  return Object.hasOwn(MODALITIES, key) ? key : null;
}

/**
 * Los bloques que se van a guardar, limpios: solo días de la semana de verdad,
 * solo inicios de media hora y solo modalidades conocidas.
 *
 * **Un bloque aparece una sola vez** (gana el primero): la clave de la tabla es
 * (persona, día, hora) porque un rato es presencial o virtual y no las dos
 * cosas, así que un lote con la misma media hora repetida con dos modalidades
 * reventaría el único. Se queda el primero y no el último para que el
 * resultado no dependa del orden en que la pantalla recorrió su grilla.
 */
export function cleanBlocks(blocks) {
  const vistos = new Set();
  const limpios = [];

  for (const bloque of blocks || []) {
    const day = Number(bloque?.dayOfWeek ?? bloque?.day_of_week);
    const startTime = String(bloque?.startTime ?? bloque?.start_time ?? '').slice(0, 5);
    const modality = normalizeModality(bloque?.modality);

    if (!Number.isInteger(day) || day < 0 || day >= DAYS_IN_WEEK) continue;
    if (!SLOT_RE.test(startTime)) continue;
    if (!modality) continue;

    const clave = `${day}-${startTime}`;
    if (vistos.has(clave)) continue;
    vistos.add(clave);
    limpios.push({ dayOfWeek: day, startTime, modality });
  }

  return limpios;
}

/**
 * Cuántos bloques de cada modalidad hay en la semana.
 *
 * Se cuentan BLOQUES y no horas: el bloque es la unidad en la que la persona
 * pinta y en la que se guarda, y pasar a horas acá obligaría a repetir el "/2"
 * cada vez que alguien quiera el dato crudo. Quien muestra horas divide, que
 * es lo que ya hace la tarjeta del banco de closers.
 */
export function countByModality(blocks) {
  const conteo = Object.fromEntries(Object.keys(MODALITIES).map((key) => [key, 0]));
  let total = 0;

  for (const bloque of blocks || []) {
    const modality = normalizeModality(bloque?.modality);
    if (!modality) continue;
    conteo[modality] += 1;
    total += 1;
  }

  return { ...conteo, total };
}
