/**
 * Qué dato está pidiendo un mensaje del bot, y cuántas veces lo pidió ya.
 *
 * El bot repetía preguntas en 41 de 626 conversaciones. Había dos redes y a
 * las dos se les escapaba lo mismo: una reconocía pocas formas de preguntar
 * ("¿Qué estudias?" o "¿De qué trata tu tesis?" no eran ninguna) y la otra
 * solo comparaba contra el mensaje anterior, así que alcanzaba con una
 * respuesta en el medio para que la pregunta volviera.
 *
 * La cuenta sale del hilo real y no de un contador en la sesión: así entra
 * todo lo que el contacto leyó, lo haya mandado el LLM, un texto fijo o el
 * recordatorio de inactividad.
 *
 * Los patrones se miran SOLO dentro de las preguntas: "el costo depende de tu
 * carrera" nombra la carrera y no la está pidiendo.
 */

/** Veces que se pide un dato antes de seguir sin él (lo completa el asesor). */
export const MAX_ASKS_PER_DATUM = 2;

const DATUM_PATTERNS = {
  problem: /tema|(?:de|sobre)\s+que\s+(?:trata\w*|va|es|seria|sera|quieres|quisieras|te\s+gustaria)|que\s+(?:quieres|te\s+gustaria|quisieras)\s+investigar|idea\s+(?:para|de)\s+(?:tu|la)\s+(?:tesis|investigacion)/,
  field: /que\s+carrera|cual\s+(?:es|seria)\s+tu\s+carrera|(?:cuentas?|dices?|indicas?|confirmas?|pasas?|compartes?)\s+(?:cual\s+es\s+)?tu\s+carrera|que\s+(?:estudias|estudiaste|estas\s+estudiando)/,
  university: /que\s+universidad|cual\s+(?:es|seria)\s+tu\s+universidad|(?:tu\s+carrera\s+y|carrera\s+y\s+tu|(?:cuentas?|dices?|indicas?|confirmas?|pasas?|compartes?)\s+tu)\s+universidad|donde\s+(?:estudias|estudiaste)/,
  cycle: /que\s+ciclo|(?:estudiando|estudias|estudiante)\s+o\s+(?:ya\s+)?(?:egres|termin|eres)|eres\s+(?:estudiante|egresad|bachiller)|ya\s+(?:egresaste|terminaste\s+la\s+(?:carrera|universidad))/
};

function questionsIn(text) {
  const flat = String(text || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  // Con "¿" la pregunta está delimitada; sin él, es la frase que cierra en "?".
  return (flat.match(/¿[^?]*\?|[^.!?¿\n]*\?/g) || []).join(' ');
}

/** Los datos que pide este mensaje: subconjunto de problem/field/university/cycle. */
export function askedData(text) {
  const questions = questionsIn(text);
  if (!questions) return [];
  return Object.keys(DATUM_PATTERNS).filter((key) => DATUM_PATTERNS[key].test(questions));
}

/**
 * Los datos que ya se pidieron el máximo de veces en este hilo. Insistir una
 * tercera vez no consigue el dato y sí pierde al contacto.
 */
export function spentAsks(history = [], max = MAX_ASKS_PER_DATUM) {
  const counts = {};
  for (const message of history || []) {
    if (message.direction !== 'outbound') continue;
    for (const key of askedData(message.text)) counts[key] = (counts[key] || 0) + 1;
  }
  return Object.keys(counts).filter((key) => counts[key] >= max);
}

/** ¿Este dato ya no se pregunta? Porque se sabe, o porque se pidió de más. */
export function isSettled(answers = {}, key) {
  return !!answers[key] || (answers.__askSpent || []).includes(key);
}

/** El mensaje sin sus preguntas, para no perder lo que sí contestaba. */
export function withoutQuestions(text) {
  return String(text || '').replace(/¿[^?]*\?/g, '').replace(/[ \t]{2,}/g, ' ').trim();
}
