/**
 * «Calificado» tal como lo cuenta el tablero: el lead salió de la bandeja y
 * nadie lo descartó.
 *
 * Hay DOS preguntas distintas con el mismo nombre en este sistema y conviene
 * no volver a mezclarlas:
 *
 *  1. **La marca de una persona** (`leads.qualified`, tres estados, ver
 *     `leadQualification`): alguien miró el contacto y dijo si sirve. El vacío
 *     es "nadie lo revisó" y es casi todo, porque es trabajo manual.
 *  2. **El avance en el tablero** (esto): se deriva de `leads.status`. Es lo
 *     que muestra el «% de calificación» de la cabecera del Setter Funnel, y
 *     por eso el equipo lo lee como "el 7% de los leads califica".
 *
 * La segunda vivía escrita a mano dentro de `SetterFunnelView.vue` —cuatro
 * claves en un `filter`— así que ninguna otra pantalla podía decir el mismo
 * número: el exportable publicaba la primera y el tablero la segunda, y las
 * dos columnas se llamaban igual. Esto es esa regla, en un solo sitio, con su
 * espejo en `src/boardQualification.js` y un test que los compara.
 *
 * Es puro: recibe un status y devuelve un booleano.
 */

/**
 * El lead sigue sin revisarse: está en la bandeja de entrada o Avan lo está
 * calificando todavía.
 *
 * `nuevo`, `inbox` y `abierto` son las etapas de bandeja —las mismas que
 * `INBOX_STATUSES` en `salesFunnelStage.js`— y `conversacion_abierta` es la
 * etapa en la que el bot conversa antes de saber nada del contacto. Las cuatro
 * significan lo mismo para esta cuenta: todavía no hay un juicio.
 *
 * Se escriben acá y no se importan de `salesFunnelStage.js` a propósito: ese
 * módulo contesta "¿de qué tablero es este lead?" y tiene su propio espejo
 * parcial en `src/`, así que importar media lista de allá y media de acá es
 * como se llega a que el tablero y el reporte cuenten distinto — que es
 * exactamente lo que esto viene a cerrar. El test compara los dos espejos.
 */
export const BOARD_PENDING_STATUSES = ['nuevo', 'inbox', 'abierto', 'conversacion_abierta'];

/**
 * El lead se descartó o se perdió: hay un juicio y es negativo.
 *
 * Son los dos desenlaces de pérdida, uno por tablero (`descartado` en el
 * Setter Funnel, `perdido` en el de Ventas), los mismos que `LOST_STATUSES`.
 */
export const BOARD_DISCARD_STATUSES = ['descartado', 'perdido'];

/**
 * ¿El tablero cuenta a este lead como calificado?
 *
 * `null` —y no `false`— cuando no hay status: un lead sin etapa no es un lead
 * descalificado, es un dato que falta, y devolver `false` lo contaría como
 * "no califica" en el denominador. Es la misma distinción de tres estados que
 * `leads.qualified`, aplicada al único punto donde acá puede faltar algo.
 */
export function boardQualified(status) {
  if (!status) return null;
  const key = String(status).trim();
  if (BOARD_PENDING_STATUSES.includes(key)) return false;
  if (BOARD_DISCARD_STATUSES.includes(key)) return false;
  return true;
}

/**
 * El porcentaje de calificación de un conjunto de leads, redondeado como lo
 * redondea la cabecera del tablero.
 *
 * El denominador son TODOS los leads recibidos —los pendientes incluidos—
 * porque es lo que hace que la cifra se pueda leer como "de todo lo que entró,
 * esto califica". Un lead sin status cuenta en el denominador y no en el
 * numerador: no se sabe si califica, y sacarlo del total mejoraría el
 * porcentaje por no saber.
 */
export function boardQualificationRate(statuses = []) {
  if (!statuses.length) return 0;
  const calificados = statuses.filter((s) => boardQualified(s) === true).length;
  return Math.round((calificados / statuses.length) * 100);
}
