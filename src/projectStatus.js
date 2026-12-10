/**
 * Los estados de un proyecto: el orden en que van, cómo se llaman en CSS y qué
 * significa cada uno.
 *
 * Estaba escrito **dos veces** —la lista en `ProjectsView.vue` y el mapa a
 * clases en esa vista y otra vez en `ProjectDetailView.vue`, junto con una
 * copia completa de la paleta en el `<style scoped>` de cada una—, así que
 * corregir un color en la tabla dejaba la ficha del proyecto diciendo otra
 * cosa, y agregar un estado obligaba a tocar cuatro sitios sin que nada
 * fallara si se olvidaba uno.
 *
 * El **orden** no es alfabético ni casual: es el camino que recorre un
 * proyecto, y de él depende el orden de los grupos del tablero. Los dos
 * desenlaces van al final porque son donde el proyecto se detiene.
 *
 * Es un catálogo **cerrado en el código** y no una tabla, igual que
 * `projectType.js` y al revés que las columnas del funnel: de esta palabra
 * cuelgan el color, la agrupación del tablero y lo que acepta la ruta, y con
 * una lista editable «Entregado», «Entrega» y «Finalizado» serían tres estados
 * que no se pueden sumar.
 */

/** Los seis estados, en el orden en que avanza un proyecto. */
export const PROJECT_STATUSES = [
  'Creado',
  'Activo',
  'Iniciado',
  'En Desarrollo',
  'Entregado',
  'Cancelado'
];

/**
 * El sufijo de la clase CSS de cada estado (`status-creado`, `status-en-desarrollo`).
 *
 * Se escribe y no se deriva del nombre con un `replace`: la clase viaja al HTML
 * y a la hoja de estilos, así que un acento o un espacio mal normalizado
 * produciría una clase que no existe — y una píldora sin color no falla, solo
 * se ve gris, que es el fallo que nadie reporta.
 */
const KEYS = {
  'Creado': 'creado',
  'Activo': 'activo',
  'Iniciado': 'iniciado',
  'En Desarrollo': 'en-desarrollo',
  'Entregado': 'entregado',
  'Cancelado': 'cancelado'
};

/**
 * Qué significa cada estado, para el `title` de la píldora.
 *
 * Va escrito y a la vista por la misma razón que el criterio de calificación de
 * un lead: seis estados que cada quien interpreta a su manera son seis estados
 * que no se pueden contar. «Creado» y «Activo» son justo los dos que se usan al
 * revés si nadie los define.
 */
const HINTS = {
  'Creado': 'Nació el proyecto y todavía no se empezó a trabajar.',
  'Activo': 'El proyecto está en marcha: hay equipo asignado y trabajo en curso.',
  'Iniciado': 'Ya arrancó el trabajo de fondo con el cliente.',
  'En Desarrollo': 'En plena ejecución: la mayor parte del trabajo ocurre acá.',
  'Entregado': 'El trabajo salió y el proyecto se dio por terminado.',
  'Cancelado': 'El proyecto no sigue. No se trabaja ni se le entrega nada.'
};

/** El sufijo de clase de un estado. Lo que no está en el catálogo cae en «Creado». */
export function projectStatusKey(status) {
  return KEYS[status] || KEYS.Creado;
}

/** La clase completa de la píldora, que es como se usa en las dos vistas. */
export function projectStatusClass(status) {
  return `status-${projectStatusKey(status)}`;
}

/** Qué significa este estado. Vacío si no es del catálogo: no se inventa. */
export function projectStatusHint(status) {
  return HINTS[status] || '';
}

/**
 * El lugar de un estado en el camino, para ordenar los grupos del tablero.
 *
 * Lo que no es del catálogo va al **final** y no al principio: un estado que no
 * se reconoce es un dato raro, y ponerlo arriba le daría el primer lugar de la
 * pantalla a lo que menos se entiende. Devuelve un número y no `null` para que
 * el `sort` no dependa de cómo trate su comparador a los huecos.
 */
export function projectStatusOrder(status) {
  const index = PROJECT_STATUSES.indexOf(status);
  return index === -1 ? PROJECT_STATUSES.length : index;
}
