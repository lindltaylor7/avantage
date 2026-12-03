/**
 * La traducción entre lo que viaja por la red y lo que pinta la grilla.
 *
 * El servidor habla de **bloques** (`{ day_of_week, start_time, modality }`,
 * que es como están las filas en `work_schedule`) y la grilla de **casillas**
 * (`{ "<día>-<hh:mm>": "presencial" }`, que es como se pintan y se borran de a
 * una). Las dos pantallas que editan un horario —«Mi Horario» y «Horarios del
 * equipo»— hacen la misma conversión en las dos direcciones, así que vive acá
 * y no copiada en cada una: con dos copias, la que se arregle deja a la otra
 * guardando otra cosa.
 *
 * La clave de una casilla es `"<día>-<hh:mm>"` y el día va primero a propósito:
 * la hora lleva dos puntos y no guiones, así que el PRIMER guion siempre
 * separa las dos mitades, pase lo que pase con el formato de la hora.
 */

/** `"<día>-<hh:mm>"`, la clave con la que la grilla identifica una casilla. */
export function cellKey(day, startTime) {
  return `${day}-${String(startTime).slice(0, 5)}`;
}

/** Lo que devuelve el servidor, listo para pintar. */
export function blocksToCells(blocks) {
  const cells = {};
  for (const block of blocks || []) {
    cells[cellKey(block.day_of_week, block.start_time)] = block.modality;
  }
  return cells;
}

/** Lo pintado, listo para mandar al servidor. */
export function cellsToBlocks(cells) {
  return Object.entries(cells || {}).map(([clave, modality]) => {
    const corte = clave.indexOf('-');
    return {
      dayOfWeek: Number(clave.slice(0, corte)),
      startTime: clave.slice(corte + 1),
      modality
    };
  });
}

/**
 * Una foto del horario con la que comparar si hay cambios sin guardar.
 *
 * Ordenada, porque de un objeto no se puede confiar en el orden de las claves:
 * pintar y despintar la misma casilla tiene que volver a decir "guardado" en
 * vez de dejar el botón encendido para siempre.
 */
export function snapshotOf(cells) {
  return Object.entries(cells || {})
    .map(([clave, modality]) => `${clave}:${modality}`)
    .sort()
    .join(',');
}
