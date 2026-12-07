/**
 * De qué tipo es un proyecto, del lado de la pantalla.
 *
 * Es el espejo de `backend/services/projectType.js` —la misma lista, las mismas
 * etiquetas y el mismo criterio escrito— y existe porque el navegador no puede
 * importar del backend. Lo que lo mantiene honesto es
 * `backend/services/__tests__/projectType.test.js`, que compara los dos
 * archivos: sin esa prueba, agregar un tipo de un solo lado deja el formulario
 * ofreciendo algo que la ruta rechaza con 400, o al revés, un tipo guardado que
 * la tabla no sabe nombrar. Es el mismo arreglo (y la misma razón) que
 * `src/lossReason.js`, `src/leadRouting.js` y `src/salesFunnelStage.js`.
 *
 * El `tone` es solo de acá: es cómo se pinta la píldora de la tabla, no parte
 * del dominio. Cada tipo tiene su tinte para poder barrer con la vista una
 * lista larga, pero **la palabra va siempre escrita** —el oliva y el azul son
 * el mismo color con deuteranopía—, que es la regla que ya gobierna los motivos
 * de pérdida y las bandas de calidad de reunión.
 */

export const PROJECT_TYPES = ['academico', 'empresarial'];

export const DEFAULT_PROJECT_TYPE = 'academico';

export const PROJECT_TYPE_META = {
  academico: {
    label: 'Académico',
    short: 'Académico',
    icon: '🎓',
    tone: 'olive',
    hint: 'Tesis, trabajo de suficiencia profesional o asesoría a una persona que estudia.'
  },
  empresarial: {
    label: 'Empresarial',
    short: 'Empresarial',
    icon: '🏢',
    tone: 'blue',
    hint: 'Servicio contratado por una empresa o institución: no hay nivel académico ni carrera.'
  }
};

/** El tipo de un proyecto ya guardado: nunca vacío. Espejo de `projectTypeOf()`. */
export function projectTypeOf(project) {
  const key = String(project?.project_type || '').trim().toLowerCase();
  return PROJECT_TYPES.includes(key) ? key : DEFAULT_PROJECT_TYPE;
}

/** Etiqueta de un tipo, o `null` si no es uno del catálogo. */
export function projectTypeLabel(value) {
  return PROJECT_TYPE_META[value]?.label || null;
}

/**
 * ¿Este tipo pide nivel académico y carrera?
 *
 * El formulario esconde esos dos campos cuando la respuesta es no, y la ruta
 * los exige solo cuando es sí: la pregunta tiene que ser la misma en las dos
 * puntas, porque un campo obligatorio que no se ve es un formulario que no se
 * puede enviar.
 */
export function requiresAcademicFields(type) {
  return projectTypeOf({ project_type: type }) === 'academico';
}
