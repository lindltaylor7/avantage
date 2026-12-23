/**
 * Ficha académica del lead con valores cerrados + filtro de calificación.
 *
 * El LLM extrae lo que el contacto dice en lenguaje libre ("estoy en sexto",
 * "ya egresé", "me observaron el capítulo 2"); aquí se reduce a un catálogo
 * cerrado, para que el CRM no se llene de variantes del mismo dato y el
 * filtro de abajo decida con reglas fijas y no a criterio del modelo.
 *
 * Todo es puro (sin DB ni red) para poder probarlo directo.
 */

/** Grado de instrucción ACTUAL del contacto (qué es hoy, no qué busca). */
export const ACADEMIC_STATUSES = ['Estudiante', 'Egresado', 'Bachiller', 'Titulado', 'Magíster'];

/**
 * Situación de la tesis. Es el mismo catálogo del selector "Situación / tipo
 * de tesis" de la Base de Datos de leads (DatabaseView.vue), para que lo que
 * guarda el bot se vea y se edite ahí sin valores huérfanos.
 */
export const THESIS_SITUATIONS = [
  'Tesis sin avance',
  'Proyecto / Plan de Tesis',
  'Borrador de Tesis (Capítulos 1-3)',
  'Tesis Completa / En Revisión',
  'Levantamiento de Observaciones',
  'Asesoría Estadística / Resultados',
  'Artículo Científico',
  'Preparación para Sustentación'
];

// Pregrado: se atiende desde 8.º ciclo, cuando la mayoría de universidades
// habilita el curso de tesis.
export const MIN_ELIGIBLE_CYCLE = 8;

const INSTITUTE_RE = /\binstitut|\biestp?\b|\btecnol[oó]gico\b|\bpedag[oó]gico\b|\bsenati\b|\bsencico\b/i;
const UNIVERSITY_RE = /\buniversidad\b|\buniversity\b/i;

// En institutos solo se atienden carreras administrativas y de educación.
const INSTITUTE_ELIGIBLE_FIELD_RE = /administ|negocio|gesti[oó]n|contab|finanz|marketing|mercadotecnia|comerci|educaci|pedagog|docen|profesor|inicial|primaria|secundaria/i;

function flatten(value) {
  return String(value || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').trim();
}

// "Terminé la carrera", "ya acabé la universidad".
const FINISHED_STUDIES_RE = /\b(?:termine|acabe|culmine|finalice)\s+(?:toda\s+)?(?:la\s+|mi\s+|mis\s+|los\s+)?(?:carrera|universidad|u\b|estudios|pregrado|ciclos|facultad)/;
// "Ya terminé" a secas: solo significa eso si se le preguntó por sus estudios.
const FINISHED_BARE_RE = /\b(?:ya\s+)?(?:termine|acabe|culmine|finalice)\b(?!\s+(?:la|mi|el|de)?\s*(?:tesis|plan|proyecto|capitulo|tema|trabajo))/;
const NOT_YET_RE = /\b(?:aun|todavia)\s+no\b|\bno\s+(?:soy|he|termine|acabe|culmine|egrese)\b|\b(?:por|casi|antes\s+de|cuando)\s+(?:egres|termin|acab|culmin)/;

/**
 * El grado que el contacto declaró en SU mensaje, o null.
 *
 * De 26 veces que se preguntó "¿en qué ciclo estás?", al menos 12 contestaron
 * "ya terminé" o "soy bachiller". Se lee con reglas además de lo que extraiga
 * el LLM porque de esto depende no volver a preguntarlo. `answeringStudies`:
 * se le acababa de preguntar si sigue estudiando, y ahí "ya terminé" alcanza.
 */
export function academicStatusFromReply(message, { answeringStudies = false } = {}) {
  const text = flatten(message);
  if (!text || text.length > 200 || NOT_YET_RE.test(text)) return null;
  if (/\b(?:soy|ya\s+soy|estoy\s+como)\s+(?:ya\s+)?(?:magist|titulad|licenciad|bachiller|egresad)/.test(text)) return normalizeAcademicStatus(text);
  if (/\begrese\b/.test(text) || FINISHED_STUDIES_RE.test(text)) return 'Egresado';
  if (!answeringStudies) return null;
  if (/magist|titulad|licenciad|bachiller|egresad/.test(text)) return normalizeAcademicStatus(text);
  return FINISHED_BARE_RE.test(text) ? 'Egresado' : null;
}

// Quien ya tiene capítulos, observaciones o la tesis completa pasó por el
// ciclo que habilita la tesis: preguntárselo es un paso de más.
const ADVANCED_SITUATIONS = new Set([
  'Borrador de Tesis (Capítulos 1-3)',
  'Tesis Completa / En Revisión',
  'Levantamiento de Observaciones',
  'Asesoría Estadística / Resultados',
  'Preparación para Sustentación'
]);

export function hasAdvancedThesis({ thesisSituation = null, stage = null, need = null } = {}) {
  return ADVANCED_SITUATIONS.has(thesisSituation) || stage === 'capitulos' || stage === 'final' || need === 'correcciones';
}

/** "egresada" → "Egresado"; lo que no calce con el catálogo → null. */
export function normalizeAcademicStatus(value) {
  const text = flatten(value);
  if (!text) return null;
  if (/magist|maestr/.test(text)) return 'Magíster';
  if (/titulad|licenciad/.test(text)) return 'Titulado';
  if (/bachiller/.test(text)) return 'Bachiller';
  if (/egresad|\begrese\b/.test(text) || FINISHED_STUDIES_RE.test(text)) return 'Egresado';
  if (/estudiante|estudio|cursando|ciclo/.test(text)) return 'Estudiante';
  return null;
}

/** Acepta solo un valor exacto del catálogo (sin distinguir tildes/mayúsculas). */
export function normalizeThesisSituation(value) {
  const text = flatten(value);
  if (!text) return null;
  return THESIS_SITUATIONS.find((option) => flatten(option) === text) || null;
}

/** 8, "8", "8vo" → 8. Fuera de 1–14 (no es un ciclo real) → null. */
export function normalizeCycle(value) {
  const match = String(value ?? '').match(/\d{1,2}/);
  const cycle = match ? Number(match[0]) : NaN;
  return cycle >= 1 && cycle <= 14 ? cycle : null;
}

/** ¿La institución que nombró es un instituto (no universidad)? */
export function isInstitute(institution) {
  const text = String(institution || '');
  return INSTITUTE_RE.test(text) && !UNIVERSITY_RE.test(text);
}

/**
 * Decide si el lead puede pasar a agendar. Devuelve:
 *   { status: 'qualified' }
 *   { status: 'missing', ask: 'cycle' | 'field' } — falta el dato que decide
 *   { status: 'rejected', reason: 'low_cycle' | 'institute_field' }
 *
 * Posgrado (maestría/doctorado) no pasa por el filtro de ciclo: el ciclo es
 * de pregrado.
 */
export function evaluateQualification({ academicStatus, cycle, university, field, level, thesisSituation, stage, need }) {
  if (isInstitute(university)) {
    if (!field) return { status: 'missing', ask: 'field' };
    if (!INSTITUTE_ELIGIBLE_FIELD_RE.test(flatten(field))) return { status: 'rejected', reason: 'institute_field' };
  }

  const isPostgrad = /posgrado|maestr|doctor/i.test(String(level || ''));
  if (academicStatus === 'Estudiante' && !isPostgrad) {
    if (cycle == null) {
      return hasAdvancedThesis({ thesisSituation, stage, need })
        ? { status: 'qualified' }
        : { status: 'missing', ask: 'cycle' };
    }
    if (cycle < MIN_ELIGIBLE_CYCLE) return { status: 'rejected', reason: 'low_cycle' };
  }

  return { status: 'qualified' };
}
