/**
 * Los tres datos de la ficha que el CRM **no tiene en ninguna columna** y que
 * marketing necesita para corregir la segmentación: el año de egreso, si tiene
 * bachiller y la edad.
 *
 * El 08/12/2026 la dirección los pidió como columnas del exportable. Dos de los
 * tres no existen en el esquema: `leads` guarda `academic_status` (Estudiante,
 * Egresado, Bachiller, Titulado, Magíster) y `academic_cycle`, pero no el AÑO
 * en que alguien egresó; y la edad solo está si alguien cargó `birth_date`, que
 * en los leads de anuncio casi nunca pasa. Ni el formulario de Meta, ni el de
 * TikTok, ni Avan los preguntan.
 *
 * Donde sí están es en **lo que la persona escribió**: "egresé el 2009",
 * "tengo 34 años". Así que esto los lee de ahí, y la regla de oro es que
 * **leer no es inferir**:
 *
 *  - Se exige la PALABRA al lado del número. Un 2009 suelto en un mensaje no
 *    es un año de egreso; "egresé el 2009" sí. Sin eso, el primer número de
 *    cuatro cifras de cualquier conversación —un monto, un código de alumno,
 *    el año de la convocatoria— se publicaría como año de egreso, y de estas
 *    columnas cuelga apagar un anuncio.
 *  - Se lee SOLO lo que escribió el lead o anotó el equipo. Lo que dice Avan
 *    no cuenta: el bot repite el dato de vuelta ("perfecto, egresaste el
 *    2009") y tomarlo de ahí convertiría en dato propio lo que el modelo pudo
 *    haber entendido mal.
 *  - Lo que no se puede leer devuelve `null`, que la hoja escribe "sin dato".
 *    Un valor inventado es peor que un hueco: el hueco se va a buscar.
 *
 * Y se publica **de dónde salió cada uno** (`fuente`), porque un dato leído de
 * una frase no vale lo mismo que uno cargado en un campo: sin eso la hoja
 * afirma una edad sin dejar comprobar cómo se llegó a ella, que es la misma
 * regla que «Fuente de atribución» (ver `attributionEvidence.js`).
 *
 * Todo es puro (sin DB ni red) para poder probarlo directo.
 */

/** El año más viejo que se acepta como año de egreso. */
const MIN_YEAR = 1950;

/**
 * Las palabras que convierten un número de cuatro cifras en un año de egreso.
 *
 * `egres` cubre "egresé", "egresado", "egresada", "egresamos"; `termine`/
 * `acabe` y `culmin` son cómo lo dice la mitad de la gente ("terminé la
 * carrera el 2015"). `me gradue` entra también, aunque graduarse y egresar no
 * son lo mismo en el papel: en la conversación se usan como sinónimos, y para
 * lo que esta columna decide —cuántos años pasaron— dan la misma respuesta.
 *
 * `bachiller` y `titul` quedan FUERA a propósito: un "me titulé el 2018" habla
 * del grado y no del egreso, y son años distintos. Ese dato va en la columna
 * de bachiller.
 */
const GRADUATION_WORDS = /egres|me\s+gradu|termin[eé]|acab[eé]|culmin/;

/**
 * Cuánto texto puede haber entre la palabra y el año.
 *
 * 40 caracteres: "egresé de la universidad hace tiempo, en el 2009" entra y
 * dos frases distintas no. Sin tope, un mensaje largo que menciona el egreso al
 * principio y un año cualquiera al final los emparejaría.
 */
const MAX_GAP = 40;

/** Normaliza para buscar: sin tildes, en minúsculas, espacios colapsados. */
function flatten(value) {
  return String(value || '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ');
}

/**
 * El año de egreso que diga este texto, o `null`.
 *
 * Devuelve el PRIMERO que encuentre y no el más reciente: la gente cuenta su
 * historia en orden, así que el primer egreso mencionado es el que está
 * contando. Y se exige que el año sea posible: entre 1950 y el año en curso —
 * "egreso el 2027" es un plan, no un egreso, y publicarlo como pasado haría
 * figurar como egresado a quien todavía estudia.
 */
export function graduationYearFromText(text, { year = new Date().getFullYear() } = {}) {
  const clean = flatten(text);
  if (!clean) return null;

  const palabra = new RegExp(GRADUATION_WORDS.source, 'g');
  let match;
  while ((match = palabra.exec(clean)) !== null) {
    const ventana = clean.slice(match.index, match.index + MAX_GAP + match[0].length);
    /*
     * Se exige que el año NO venga pegado a más dígitos: `\b` no alcanza
     * porque "70200912" tiene un "2009" adentro con frontera de palabra a los
     * dos lados del número completo, y un DNI no es un año.
     */
    const anio = ventana.match(/(?<!\d)(19\d{2}|20\d{2})(?!\d)/);
    if (!anio) continue;

    const valor = Number(anio[1]);
    if (valor >= MIN_YEAR && valor <= year) return valor;
  }
  return null;
}

/**
 * La edad que diga este texto, o `null`.
 *
 * Se exige la palabra "años" (o "anios"/"anos" sin tilde) pegada al número:
 * "tengo 34 años". Un número suelto no es una edad — en estas conversaciones
 * los números son ciclos, precios y años de egreso—. El rango posible es 15 a
 * 90: debajo de 15 nadie contrata una tesis y arriba de 90 es un dedazo.
 *
 * "hace 3 años que egresé" **no** es una edad y por eso se exige que el número
 * no venga detrás de "hace": es el caso que más aparece junto a la palabra.
 */
export function ageFromText(text) {
  const clean = flatten(text);
  if (!clean) return null;

  const re = /(?<!hace\s)(?<!\d)(\d{2})(?!\d)\s*(?:anos|anios|años)\b/g;
  let match;
  while ((match = re.exec(clean)) !== null) {
    const valor = Number(match[1]);
    if (valor >= 15 && valor <= 90) return valor;
  }
  return null;
}

/**
 * ¿Tiene el grado de bachiller?
 *
 * Se deriva de `academic_status`, que SÍ es una columna y es un catálogo
 * cerrado (ver `leadQualification.js`), así que acá no se lee texto libre: el
 * bachiller, el titulado y el magíster lo tienen por definición —no se puede
 * ser titulado sin ser bachiller— y el estudiante y el egresado no lo tienen
 * todavía, que es justo lo que significa "egresado" en el Perú: terminó los
 * cursos y le falta el grado.
 *
 * `null` cuando nadie cargó el grado de instrucción. No es "no": la mayoría de
 * los leads de anuncio no lo tienen cargado, y un "No" por defecto diría que
 * ningún lead tiene bachiller — el mismo daño con el signo cambiado que hacía
 * `qualified` cuando se derivaba de la etapa.
 */
const WITH_BACHELOR = new Set(['Bachiller', 'Titulado', 'Magíster']);
const WITHOUT_BACHELOR = new Set(['Estudiante', 'Egresado']);

export function hasBachelor(academicStatus) {
  if (!academicStatus) return null;
  if (WITH_BACHELOR.has(academicStatus)) return true;
  if (WITHOUT_BACHELOR.has(academicStatus)) return false;
  // Un valor que no es del catálogo no se interpreta: se declara desconocido.
  return null;
}

/**
 * Los tres datos de un lead, con la fuente de cada uno.
 *
 * El orden de las fuentes es por **confianza** y no por conveniencia: primero
 * el campo cargado (`ficha`), después lo que anotó el equipo (`notas`) y al
 * final lo que escribió la persona (`mensajes`). Un campo lo llenó alguien a
 * propósito; una frase hay que interpretarla, y aunque acá se interprete con
 * la mano muy corta, sigue siendo una lectura.
 *
 * `ownText` son las palabras del LEAD —sus mensajes entrantes— y nunca las de
 * Avan: el bot repite el dato de vuelta, y leerlo de ahí convertiría en dato
 * propio lo que el modelo pudo haber entendido mal.
 */
export function leadProfileFacts({
  academicStatus = null,
  birthDate = null,
  notes = null,
  ownText = null,
  today = new Date()
} = {}) {
  const year = today.getFullYear();

  const anioNotas = graduationYearFromText(notes, { year });
  const anioMensajes = graduationYearFromText(ownText, { year });
  const edadFicha = ageFromBirthDate(birthDate, today);
  const edadNotas = ageFromText(notes);
  const edadMensajes = ageFromText(ownText);

  return {
    graduationYear: anioNotas ?? anioMensajes ?? null,
    graduationYearSource: anioNotas ? 'notas' : (anioMensajes ? 'mensajes' : null),
    age: edadFicha ?? edadNotas ?? edadMensajes ?? null,
    ageSource: edadFicha ? 'ficha' : (edadNotas ? 'notas' : (edadMensajes ? 'mensajes' : null)),
    hasBachelor: hasBachelor(academicStatus)
  };
}

/**
 * La edad a partir de la fecha de nacimiento de la ficha.
 *
 * `leads.birth_date` es un **varchar** —lo escribió quien cargó la ficha— así
 * que lo que no se pueda leer como fecha ISO devuelve `null`: calcular una edad
 * a partir de "no sé" es afirmar un dato que nadie dio.
 *
 * Se compara por año, mes y día en lugar de dividir milisegundos: los años
 * bisiestos hacen que la división se equivoque en el cumpleaños, que es el
 * único día en que el resultado cambia.
 */
export function ageFromBirthDate(birthDate, today = new Date()) {
  if (!birthDate) return null;
  const [y, m, d] = String(birthDate).slice(0, 10).split('-').map(Number);
  if (!y || !m || !d || m > 12 || d > 31) return null;

  let age = today.getFullYear() - y;
  const cumplioYa = today.getMonth() + 1 > m || (today.getMonth() + 1 === m && today.getDate() >= d);
  if (!cumplioYa) age -= 1;
  // Una edad fuera de lo posible es una fecha mal cargada, no una persona.
  return age >= 10 && age <= 100 ? age : null;
}
