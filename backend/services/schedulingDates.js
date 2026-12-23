/**
 * "No antes de": lo que dice un contacto cuando no elige un día sino que pone
 * un límite ("después de Navidad", "a partir del lunes", "la próxima semana").
 *
 * Es otra cosa que nombrar un día, y por eso va aparte de
 * `parseSchedulingDate`: de "después del lunes" aquel método devolvía el lunes
 * mismo, y de "después de Navidad" no devolvía nada, así que el bot ofrecía
 * los próximos horarios — a quien pidió después de Navidad le propuso el 23 de
 * diciembre. Se resuelve con reglas y no con el LLM porque es aritmética de
 * calendario, y ahí el modelo se equivoca.
 *
 * Puro (sin base ni red): el "hoy" llega como "YYYY-MM-DD" de Lima.
 */

const WEEKDAYS = ['domingo', 'lunes', 'martes', 'miercoles', 'jueves', 'viernes', 'sabado'];
const MONTHS = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
const NUMBER_WORDS = { un: 1, una: 1, dos: 2, tres: 3, cuatro: 4, cinco: 5, seis: 6, siete: 7, ocho: 8, diez: 10, quince: 15 };

const WEEKDAY = `(${WEEKDAYS.join('|')})`;
const MONTH = `(${MONTHS.join('|')}|setiembre)`;
const AFTER = '(?:despues\\s+del?|pasad[oa]s?|pasando|luego\\s+del?)';
const FROM = '(?:a\\s+partir\\s+del?|desde|recien)';
const ARTICLE = '(?:\\s+(?:el|la|las|los))?(?:\\s+(?:dia|mes|fiestas?)(?:\\s+de)?)?';

function flatten(text) {
  return String(text || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\s+/g, ' ').trim();
}

function toIso(y, monthIndex, d) {
  return new Date(Date.UTC(y, monthIndex, d)).toISOString().slice(0, 10);
}

export function addDays(iso, days) {
  const [y, m, d] = iso.split('-').map(Number);
  return toIso(y, m - 1, d + days);
}

function weekdayOf(iso) {
  return new Date(`${iso}T00:00:00Z`).getUTCDay();
}

/** El próximo día/mes desde hoy (hoy incluido); el año se deduce. */
function nextMonthDay(todayIso, monthIndex, day) {
  const year = Number(todayIso.slice(0, 4));
  const thisYear = toIso(year, monthIndex, day);
  return thisYear >= todayIso ? thisYear : toIso(year + 1, monthIndex, day);
}

/** El próximo día del mes ("el 25"), en este mes o en el siguiente. */
function nextDayOfMonth(todayIso, day) {
  const [y, m] = todayIso.split('-').map(Number);
  const thisMonth = toIso(y, m - 1, day);
  return thisMonth >= todayIso ? thisMonth : toIso(y, m, day);
}

function monthIndexOf(name) {
  return name === 'setiembre' ? 8 : MONTHS.indexOf(name);
}

// Habla de SU plazo y no de cuándo puede reunirse: "sustento la próxima
// semana" es una urgencia, y leerlo como "no antes de" postergaría justo al
// lead que tiene fecha encima.
const OWN_DEADLINE_RE = /\b(sustent\w*|entreg\w*|present(?:o|ar|arlo|arla|acion)|expon\w*|exposicion|jurados?|plazos?|venc\w*|urgent\w*|antes\s+del?|hasta\s+(?:el|la|fin))\b/;

// Avisa que es ELLA quien va a escribir: es una despedida, no un horario. De
// eso ya se ocupa el camino del aplazamiento.
const SELF_DEFER_RE = /\b(?:(?:te|le|les)\s+(?:escrib|avis|llam|confirm|habl|comunic)\w*|(?:yo\s+)?me\s+comunico)\b/;

// Descarta ese momento en vez de pedirlo: "la próxima semana no puedo".
const CANNOT_BEFORE_RE = /\bno\s+(?:puedo|podre|estoy|estare|tengo\s+tiempo)(?:\s+\w+){0,2}\s*$/;
const CANNOT_AFTER_RE = /^\s*,?\s*(?:ya\s+)?no\b/;

/** Cada regla: [expresión, (match, hoy) => fecha desde la que puede]. */
const RULES = [
  [new RegExp(`${AFTER}${ARTICLE}\\s+navidad\\b|\\bnavidad\\s+pasad\\w*`), (m, today) => nextMonthDay(today, 11, 26)],
  [new RegExp(`${AFTER}${ARTICLE}\\s+ano\\s+nuevo\\b|${AFTER}\\s+(?:las\\s+)?fiestas\\b(?!\\s+patrias)|(?:el|para\\s+el|en\\s+el)\\s+(?:proximo|otro|siguiente)\\s+ano\\b|\\bel\\s+ano\\s+que\\s+viene\\b`), (m, today) => nextMonthDay(today, 0, 2)],
  [new RegExp(`${AFTER}\\s+(?:las\\s+)?fiestas\\s+patrias\\b`), (m, today) => nextMonthDay(today, 6, 30)],
  // Con día y mes: "después del 25 de diciembre", "a partir del 5 de enero".
  [new RegExp(`${AFTER}${ARTICLE}\\s+(\\d{1,2})\\s+de\\s+${MONTH}`), (m, today) => addDays(nextMonthDay(today, monthIndexOf(m[2]), Number(m[1])), 1)],
  [new RegExp(`${FROM}${ARTICLE}\\s+(\\d{1,2})\\s+de\\s+${MONTH}`), (m, today) => nextMonthDay(today, monthIndexOf(m[2]), Number(m[1]))],
  // Solo el número. "Después de las 5" es una hora: por eso se exige "del".
  [/(?:despues|luego)\s+del\s+(?:dia\s+)?(\d{1,2})\b(?!\s*(?::|am\b|pm\b|a\.|p\.))/, (m, today) => (Number(m[1]) <= 31 ? addDays(nextDayOfMonth(today, Number(m[1])), 1) : null)],
  [/a\s+partir\s+del\s+(?:dia\s+)?(\d{1,2})\b(?!\s*(?::|am\b|pm\b|a\.|p\.))/, (m, today) => (Number(m[1]) <= 31 ? nextDayOfMonth(today, Number(m[1])) : null)],
  // La semana que viene, con o sin día: "el martes de la próxima semana".
  [/\b(?:la\s+)?(?:proxima|siguiente|otra)\s+semana\b|\bla\s+semana\s+(?:que\s+viene|proxima|siguiente|entrante)\b/, (m, today, flat) => {
    const monday = addDays(today, ((8 - weekdayOf(today)) % 7) || 7);
    const named = flat.match(new RegExp(`\\b${WEEKDAY}\\b`));
    return named ? addDays(monday, (WEEKDAYS.indexOf(named[1]) + 6) % 7) : monday;
  }],
  [new RegExp(`${AFTER}${ARTICLE}\\s+(?:proximo\\s+)?${WEEKDAY}\\b`), (m, today) => addDays(today, ((WEEKDAYS.indexOf(m[1]) - weekdayOf(today) + 7) % 7) + 1)],
  [new RegExp(`${FROM}${ARTICLE}\\s+(?:proximo\\s+)?${WEEKDAY}\\b`), (m, today) => addDays(today, (WEEKDAYS.indexOf(m[1]) - weekdayOf(today) + 7) % 7)],
  [/\b(?:el|para\s+el|en\s+el)\s+(?:proximo|otro|siguiente)\s+mes\b|\bel\s+mes\s+que\s+viene\b/, (m, today) => {
    const [y, month] = today.split('-').map(Number);
    return toIso(y, month, 1);
  }],
  [/\b(?:en|dentro\s+de)\s+(\d{1,2}|un|una|dos|tres|cuatro|cinco|seis|siete|ocho|diez|quince)\s+(dias?|semanas?)\b/, (m, today) => {
    const n = Number(m[1]) || NUMBER_WORDS[m[1]];
    return addDays(today, m[2].startsWith('semana') ? n * 7 : n);
  }],
  // Un mes entero: "en enero", "para febrero". El mes en curso no es un límite.
  [new RegExp(`\\b(?:en|para|desde|recien\\s+en|a\\s+partir\\s+de)\\s+(?:el\\s+mes\\s+de\\s+)?${MONTH}\\b`), (m, today) => {
    const index = monthIndexOf(m[1]);
    return index === Number(today.slice(5, 7)) - 1 ? null : nextMonthDay(today, index, 1);
  }]
];

/**
 * Desde qué día puede el contacto ("YYYY-MM-DD"), o null si no puso un límite.
 *
 * Ante la duda devuelve null: el camino normal ofrece los próximos horarios,
 * que es lo que se hacía siempre.
 */
export function parseNotBefore(text, todayIso) {
  const flat = flatten(text);
  if (!flat || flat.length > 240) return null;
  if (OWN_DEADLINE_RE.test(flat) || SELF_DEFER_RE.test(flat)) return null;

  for (const [re, resolve] of RULES) {
    const match = flat.match(re);
    if (!match) continue;
    if (CANNOT_BEFORE_RE.test(flat.slice(0, match.index))) return null;
    if (CANNOT_AFTER_RE.test(flat.slice(match.index + match[0].length))) return null;
    const date = resolve(match, todayIso, flat);
    return date && date > todayIso ? date : null;
  }
  return null;
}

/** ¿Este bloque respeta el "no antes de" que puso el contacto? */
export function respectsNotBefore(slot, notBefore) {
  return !notBefore || !slot?.date || slot.date >= notBefore;
}
