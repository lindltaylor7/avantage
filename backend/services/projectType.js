/**
 * De qué TIPO es un proyecto: `academico` o `empresarial`.
 *
 * El módulo de Proyectos nació alrededor de un solo negocio —la asesoría de
 * tesis— y eso está escrito en el esquema: `academic_level` y `field_of_study`
 * son `notNullable`, la plantilla de tareas se sugiere por la universidad del
 * lead y la tabla rotula una columna «Nivel / Carrera». Con eso, un proyecto
 * para una empresa solo se podía registrar inventándole un nivel académico y
 * una carrera, y entonces el dato más importante del proyecto —de qué negocio
 * es— quedaba escrito en ninguna parte y la tabla afirmaba que el cliente
 * estudia una carrera que nadie le preguntó.
 *
 * **Catálogo cerrado en el código y no una tabla de tipos.** Es la misma
 * decisión (y la misma razón) que `LOSS_REASONS` y que `THESIS_SITUATIONS`: de
 * esto cuelga qué campos se piden, qué se valida y cómo se lee la tabla, así
 * que no es un rótulo que cada quien pueda ampliar sobre la marcha —con una
 * lista editable, «empresarial», «empresa» y «corporativo» serían tres tipos
 * que no se pueden sumar—. Es la diferencia con las columnas del funnel, que sí
 * viven en una tabla porque ahí lo que el equipo crea son ETAPAS de su propio
 * trabajo. El día que haga falta un tercer tipo se agrega acá (y en el espejo
 * `src/projectType.js`, que el test compara) sin tocar el esquema; por eso la
 * columna es `varchar` y no un `enum` de MySQL, igual que
 * `scheduled_meetings.attendance` y `leads.loss_reason`.
 */

/** Los tipos, en el orden en que se ofrecen. */
export const PROJECT_TYPES = ['academico', 'empresarial'];

/**
 * El tipo con el que nace un proyecto cuando nadie eligió.
 *
 * Acá **sí** hay valor por defecto, al revés que `leads.qualified` o
 * `loss_reason`, donde el vacío es un estado con significado («nadie lo
 * registró»). La diferencia es que no hay nada que registrar: todo proyecto es
 * de un tipo desde que existe, y los que ya están en la base son todos
 * académicos —lo dicen sus propias columnas obligatorias de nivel y carrera—,
 * así que sellarlos como `academico` es leer el dato y no inventarlo. Un tercer
 * estado «sin tipo» solo serviría para que la tabla no supiera qué mostrar.
 */
export const DEFAULT_PROJECT_TYPE = 'academico';

/**
 * Cómo se llama cada tipo y qué significa.
 *
 * `label` es el nombre completo (el formulario, el aviso por correo, la ficha),
 * `short` el que entra en la píldora de la tabla, y `hint` el criterio escrito:
 * va a la vista en el formulario por la misma razón que el criterio de
 * calificación del lead y el de la calidad de la reunión —dos personas
 * clasificando con criterios distintos vuelven el campo tan inútil como no
 * tenerlo—.
 */
export const PROJECT_TYPE_META = {
  academico: {
    label: 'Académico',
    short: 'Académico',
    icon: '🎓',
    hint: 'Tesis, trabajo de suficiencia profesional o asesoría a una persona que estudia.'
  },
  empresarial: {
    label: 'Empresarial',
    short: 'Empresarial',
    icon: '🏢',
    hint: 'Servicio contratado por una empresa o institución: no hay nivel académico ni carrera.'
  }
};

/** Etiqueta de un tipo, o `null` si no es uno del catálogo. */
export function projectTypeLabel(value) {
  return PROJECT_TYPE_META[value]?.label || null;
}

/**
 * Normaliza lo que llega de la pantalla.
 *
 * Tres respuestas y no dos, con el mismo reparto que `normalizeLossReason()`:
 * `null` es «no vino el dato» —lo que deja a quien llama decidir entre el valor
 * por defecto (un alta) y no tocar nada (una edición parcial)— y `undefined` es
 * «vino algo que no es del catálogo», que es un error y tiene que contestarse
 * con un 400 en vez de caer en un tipo por defecto. Guardar como «académico» un
 * proyecto que vino mal escrito es afirmar un dato que nadie dijo, y es el peor
 * de los dos errores: la tabla, el aviso y los campos que se piden cuelgan de
 * esta palabra.
 */
export function normalizeProjectType(value) {
  if (value === null || value === undefined || value === '') return null;
  const key = String(value).trim().toLowerCase();
  return PROJECT_TYPES.includes(key) ? key : undefined; // undefined = no es del catálogo
}

/**
 * El tipo de un proyecto ya guardado, para LEERLO.
 *
 * Es la contraparte de `normalizeProjectType()` y nunca devuelve vacío: un
 * proyecto cuya columna quedó en NULL —una fila escrita por un camino que no
 * conoce el tipo— se lee como académico, que es lo que de hecho es todo lo que
 * había antes de la columna. Se pregunta acá y no con un `||` repetido en cada
 * pantalla por lo mismo que `is_locked` se deriva en un solo sitio: con una
 * copia por vista, el día que cambie el valor por defecto la mitad del panel
 * sigue diciendo el viejo.
 */
export function projectTypeOf(project) {
  return normalizeProjectType(project?.project_type) || DEFAULT_PROJECT_TYPE;
}

/**
 * ¿Un proyecto de este tipo tiene nivel académico y carrera?
 *
 * Solo el académico. Es la pregunta de la que cuelgan las dos puntas —qué
 * campos pide el formulario y qué campos exige la ruta— y por eso se contesta
 * en un solo sitio: lo que se ve y lo que se valida no pueden decir cosas
 * distintas, la misma regla que `delivery_blocked` en Entregables.
 */
export function requiresAcademicFields(type) {
  return projectTypeOf({ project_type: type }) === 'academico';
}

/**
 * Qué se guarda en las dos columnas académicas según el tipo.
 *
 * Para un proyecto empresarial van en NULL, y esa decisión la toma el
 * **servidor** y no la pantalla escondiendo campos: lo que no se filtra acá
 * entra igual por la API, y un proyecto de una empresa con «Posgrado
 * (Maestría)» guardado hace que la tabla le atribuya al cliente una carrera que
 * nadie le preguntó. Es la misma razón por la que el filtro de Entregables para
 * la vista de Proyectos vive en `forProjectView()` y no en el template.
 *
 * Cambiar un proyecto de académico a empresarial, entonces, le borra el nivel y
 * la carrera. Es deliberado: el formulario no muestra esos campos para el tipo
 * empresarial, así que elegirlo y guardar es decir que el proyecto no es
 * académico, y dejar los valores viejos colgados deja la fila contradiciéndose
 * sola.
 */
export function academicFieldsFor(type, { academicLevel, fieldOfStudy } = {}) {
  if (!requiresAcademicFields(type)) {
    return { academic_level: null, field_of_study: null };
  }
  const clean = (value) => {
    if (value === null || value === undefined) return null;
    return String(value).trim() || null;
  };
  return { academic_level: clean(academicLevel), field_of_study: clean(fieldOfStudy) };
}
