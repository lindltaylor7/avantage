/**
 * «Calificado» tal como lo cuenta el tablero, del lado de la pantalla.
 *
 * Es el espejo de `backend/services/boardQualification.js` —las mismas dos
 * listas y la misma aritmética— y existe porque el navegador no puede importar
 * del backend. Lo que lo mantiene honesto es
 * `backend/services/__tests__/boardQualification.test.js`, que compara los dos
 * archivos.
 *
 * La regla vivía escrita a mano acá, dentro de `SetterFunnelView.vue`: cuatro
 * claves en un `filter`, así que ninguna otra pantalla podía decir el mismo
 * número. El exportable de Campañas publicaba la OTRA calificación —la marca
 * que pone una persona, vacía en casi todos los leads— con el mismo nombre de
 * columna, y de ahí salía que el tablero dijera 7% y la hoja «Sin calificar»
 * en las 596 filas.
 */

/** Sigue en la bandeja o Avan lo está calificando: todavía no hay juicio. */
export const BOARD_PENDING_STATUSES = ['nuevo', 'inbox', 'abierto', 'conversacion_abierta'];

/** Se descartó o se perdió: hay juicio y es negativo. */
export const BOARD_DISCARD_STATUSES = ['descartado', 'perdido'];

/**
 * ¿El tablero cuenta a este lead como calificado?
 *
 * `null` —y no `false`— sin status: un lead sin etapa no es un lead
 * descalificado, es un dato que falta.
 */
export function boardQualified(status) {
  if (!status) return null;
  const key = String(status).trim();
  if (BOARD_PENDING_STATUSES.includes(key)) return false;
  if (BOARD_DISCARD_STATUSES.includes(key)) return false;
  return true;
}

/**
 * El porcentaje que muestra la cabecera. El denominador son TODOS los leads
 * recibidos: es lo que permite leerlo como "de todo lo que entró, esto
 * califica".
 */
export function boardQualificationRate(statuses = []) {
  if (!statuses.length) return 0;
  const calificados = statuses.filter((s) => boardQualified(s) === true).length;
  return Math.round((calificados / statuses.length) * 100);
}
