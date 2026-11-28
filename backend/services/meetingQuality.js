/**
 * La CALIDAD de una reunión que ocurrió: Alta, Media o Baja.
 *
 * Es la mitad de arriba de lo que `attendance` empezó a medir el 01/11/2026.
 * Esa columna separó la cita **agendada** de la **asistida**, que era la fuga
 * grande; pero de las reuniones que sí ocurren, unas son con alguien que tiene
 * tema, fecha de sustentación y presupuesto y otras con alguien que entró a
 * preguntar. Las dos se contaban como una cita asistida, así que el anuncio
 * que trae curiosos se leía tan bien como el que trae clientes — y de esa
 * comparación cuelga dónde se pone el presupuesto.
 *
 * `null` es **"nadie la registró"** y no una cuarta banda, por la misma razón
 * que en `viabilityBand.js` y que el tercer estado de `leads.qualified`: una
 * banda por defecto haría el mismo daño con el signo cambiado — "baja" en una
 * reunión que nadie evaluó acusa al anuncio de traer gente mala cuando lo que
 * pasa es que no se la miró, y "media" en todas las filas no mide nada.
 *
 * El módulo va aparte de `viabilityBand.js` aunque las dos tengan la misma
 * forma, y es a propósito: son dos preguntas distintas sobre dos cosas
 * distintas —la viabilidad es del LEAD y la calcula el evaluador; la calidad
 * es de la REUNIÓN y la juzga quien estuvo en ella—, su "sin registrar" no
 * significa lo mismo (ahí es un lead que nadie evaluó, acá una reunión que
 * ocurrió y nadie calificó) y su denominador tampoco: las bandas de viabilidad
 * suman los leads y las de calidad suman las reuniones ASISTIDAS. Compartir el
 * módulo las ataría a cambiar juntas sin que ninguna razón lo pida.
 */

/** Las tres bandas, de mejor a peor, que es el orden en que se leen. */
export const MEETING_QUALITY_BANDS = ['alta', 'media', 'baja'];

/**
 * El conjunto que la API admite escribir, para validar la entrada.
 *
 * El `null` no está adentro a propósito, igual que en `ATTENDANCE_VALUES`: no
 * es un valor que se elija, es la ausencia de registro.
 */
export const MEETING_QUALITY_VALUES = new Set(MEETING_QUALITY_BANDS);

/** Cómo se nombra cada banda en pantalla y en las hojas del exportable. */
export const MEETING_QUALITY_LABELS = {
  alta: 'Alta',
  media: 'Media',
  baja: 'Baja'
};

/**
 * La banda de una reunión, normalizada a `'alta' | 'media' | 'baja'`, o `null`
 * si no está registrada o dice algo que no es ninguna de las tres.
 *
 * La columna la escribe solo la ruta del panel, de un conjunto cerrado, así
 * que acá casi nunca hay nada que normalizar — pero es un `VARCHAR` y lo que
 * entra por una migración, un arreglo a mano en la base o un valor que se
 * agregue y después se quite tiene que poder leerse sin ensuciar los conteos.
 * Lo que no es una de las tres se lee como "sin registrar", que es la verdad:
 * no se sabe.
 */
export function meetingQuality(value) {
  if (typeof value !== 'string') return null;
  const flat = value.trim().toLowerCase();
  if (!flat) return null;
  return MEETING_QUALITY_BANDS.includes(flat) ? flat : null;
}

/**
 * Cuenta las bandas de una lista de reuniones ya normalizadas.
 *
 * Devuelve siempre las cuatro claves y su suma es siempre el total de la
 * lista: es lo único que permite afirmar que ninguna reunión se contó dos
 * veces ni se quedó fuera, igual que los cajones de `reconciliationBuckets` y
 * que las bandas de viabilidad.
 *
 * Quien la llama tiene que pasarle solo las reuniones **asistidas**: la
 * calidad es un atributo de una reunión que ocurrió, y metiendo en el
 * denominador a las que nadie registró como asistidas, `sinRegistrar` sumaría
 * dos cosas distintas —"ocurrió y nadie la calificó" y "no sabemos si
 * ocurrió"— que se arreglan al revés.
 */
export function tallyMeetingQuality(bands) {
  const out = { alta: 0, media: 0, baja: 0, sinRegistrar: 0 };
  for (const band of bands) {
    if (MEETING_QUALITY_BANDS.includes(band)) out[band] += 1;
    else out.sinRegistrar += 1;
  }
  return out;
}
