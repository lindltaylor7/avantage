/**
 * La conversación completa de un lead, lista para publicarse en una hoja.
 *
 * Marketing podía ver POR DÓNDE entró cada lead (la hoja "Ruta de leads") y no
 * QUÉ escribió. La ruta publicaba una sola marca de tiempo —"Primer mensaje"—
 * así que de la conversación entera lo único que llegaba era su fecha, y las
 * preguntas que de verdad se hacen ("¿qué universidad nombra?", "¿en qué año
 * egresó?", "¿qué palabras usa el que llega a cita?") se contestaban abriendo
 * fichas de una en una. En el corte del 07/12/2026 eran 1003 leads en «No
 * califica / Sin resp.»: de a una ficha, eso no se revisa.
 *
 * Este módulo es **puro** —recibe filas y devuelve texto— y lo que decide son
 * las traducciones de las que cuelga que la hoja se pueda leer sin conocer el
 * esquema. La consulta vive en `leadMessageTrailService.js`.
 */

/**
 * Versión del esquema de la hoja/puente de mensajes.
 *
 * Se sube a mano cuando cambia el SIGNIFICADO de una columna, no cuando se
 * agrega una, igual que `LEAD_TRAIL_SCHEMA_VERSION` y que los esquemas de
 * `bridgeContract.js`: un campo nuevo no rompe a nadie, uno que empieza a
 * contar otra cosa sí.
 */
export const LEAD_MESSAGES_SCHEMA_VERSION = 1;

/**
 * Desde cuándo se publican mensajes.
 *
 * Es el alcance que pidió la dirección el 07/12/2026 y es un PISO sobre la
 * fecha del MENSAJE, no sobre el alta del lead: así la conversación de un lead
 * nuevo sale entera desde su primer «hola», y de uno viejo sale el tramo que
 * cae dentro del piso — con el aviso de que hay mensajes anteriores que no se
 * publicaron. Un recorte sin aviso es el fallo que este repositorio ya arregló
 * tres veces (ver `bridgeContract.js`): "están todos" y "están todos los que
 * miré" se escriben igual en la pantalla, y de esa diferencia cuelga leer una
 * conversación entera o la mitad creyendo que es entera.
 */
export const MESSAGE_TRAIL_FLOOR = process.env.LEAD_MESSAGE_TRAIL_FROM || '2026-11-07';

/**
 * Tope de filas de una entrega, y de lo que se lee de la base.
 *
 * Una conversación son decenas de mensajes, así que esto crece mucho más
 * rápido que el funnel: 2.723 mensajes en un mes de 258 contactos, y el
 * alcance pedido son todos los leads desde noviembre.
 *
 * 30.000 y no «todo»: el libro se arma **entero en memoria** (ExcelJS no
 * escribe en streaming) y esto corre en hosting compartido, así que sin tope un
 * rango largo no devuelve una hoja grande sino un proceso muerto a mitad de la
 * descarga — y un exportable que a veces no sale es peor que uno que sale
 * diciendo qué le falta. Al ritmo medido, 30.000 filas son casi un año de
 * conversación.
 *
 * El tope se publica SIEMPRE en `limites` —no solo cuando se choca— porque un
 * límite que se descubre al chocarlo es un límite indocumentado, y cuando de
 * verdad recorta se dice con los dos números (ver `listCapNotice`).
 */
export const MAX_MESSAGE_ROWS = 30000;

/**
 * Tope de caracteres de la celda de texto.
 *
 * Excel no admite más de 32.767 en una celda, pero el tope real es de lectura:
 * un mensaje de este funnel son dos líneas, y lo que llega acá con 4.000
 * caracteres es el bloque de respuestas de un formulario o un documento
 * pegado. Se recorta DICIÉNDOLO, con el largo original al lado: una celda que
 * termina a mitad de frase sin avisar se lee como el mensaje completo.
 */
export const MAX_TEXT_CHARS = 4000;

/** El canal por el que llegó el mensaje, como se escribe en la hoja. */
export const CHANNEL_LABELS = {
  whatsapp: 'WhatsApp',
  messenger: 'Messenger',
  instagram: 'Instagram'
};

/**
 * El tipo de mensaje, en castellano.
 *
 * El `message_type` que se guarda es el de Meta/YCloud (`text`, `audio`,
 * `document`…). Lo que no esté en esta lista se escribe COMO VINO en vez de
 * caer en un "otro": la lista de tipos la amplía el proveedor sin avisarle al
 * CRM, y un tipo nuevo tiene que poder verse en la hoja.
 */
export const MESSAGE_TYPE_LABELS = {
  text: 'Texto',
  audio: 'Audio',
  image: 'Imagen',
  video: 'Video',
  document: 'Documento',
  sticker: 'Sticker',
  location: 'Ubicación',
  contacts: 'Contacto',
  button: 'Botón',
  interactive: 'Botón',
  template: 'Plantilla',
  reaction: 'Reacción',
  unsupported: 'No soportado'
};

/** El placeholder que queda cuando un audio no se pudo transcribir. */
const AUDIO_PLACEHOLDER = '[Audio]';

/**
 * Los placeholders que escribe `extractBody()` cuando el mensaje no es texto.
 *
 * Se reconocen para poder nombrar el archivo al lado en vez de publicar un
 * corchete suelto, que marketing leería como el contenido del mensaje.
 */
const MEDIA_PLACEHOLDERS = new Set([
  '[Audio]', '[Imagen]', '[Video]', '[Documento]', '[Sticker]', '[Adjunto]'
]);

export function messageTypeLabel(type) {
  if (!type) return 'sin dato';
  return MESSAGE_TYPE_LABELS[type] || String(type);
}

/**
 * Quién escribió el mensaje.
 *
 * La regla que importa es la del saliente SIN autor, y es la misma que ya
 * gobierna "Quién respondió primero" en la ruta de leads: `sent_by` nulo **no
 * es "el bot"**. Puede ser Avan o el eco de un asesor contestando desde la app
 * de WhatsApp Business (ver `recordOutboundEcho`), y afirmar lo primero haría
 * pasar por automática una respuesta humana — que es justo la distinción de la
 * que cuelga saber si al lead lo atendió alguien.
 *
 * Una plantilla sin autor sí se puede nombrar: el tipo de mensaje lo dice.
 */
export function senderLabel({ direction, sentByName = null, messageType = null } = {}) {
  if (direction !== 'outbound') return 'Lead';
  if (sentByName) return sentByName;
  if (messageType === 'template') return 'Plantilla';
  return 'Avan o app de WhatsApp';
}

/** Entrante o saliente, con quién es quién escrito al lado. */
export function directionLabel(direction) {
  return direction === 'outbound' ? 'Saliente' : 'Entrante (lead)';
}

/**
 * El texto que se publica de un mensaje.
 *
 * El **audio** se guarda ya transcrito —Whisper reemplaza el placeholder en
 * `body`, ver `resolveMessageBody()`—, así que un audio cuyo body sigue siendo
 * el placeholder es un audio que NO se pudo transcribir, y eso se escribe con
 * todas las letras: la celda vacía se lee como un mensaje sin contenido y
 * manda a buscar un fallo que no existe. Los demás placeholders de adjunto se
 * dicen igual, nombrando el archivo cuando se cacheó, porque "mandó un
 * documento" es un hecho de la conversación y no un hueco.
 *
 * Y el recorte se declara (ver `MAX_TEXT_CHARS`).
 */
export function messageText({ messageType = null, body = null, mediaFilename = null } = {}) {
  const text = body == null ? '' : String(body);

  if (messageType === 'audio' && (!text || text === AUDIO_PLACEHOLDER)) {
    return 'audio sin transcribir';
  }
  if (!text) {
    return mediaFilename ? `sin texto (archivo: ${mediaFilename})` : 'sin texto';
  }
  if (MEDIA_PLACEHOLDERS.has(text) && mediaFilename) {
    return `${text} (archivo: ${mediaFilename})`;
  }
  return truncateText(text);
}

/** Recorta diciendo que recortó y cuánto medía el original. */
export function truncateText(text) {
  const value = String(text ?? '');
  if (value.length <= MAX_TEXT_CHARS) return value;
  return `${value.slice(0, MAX_TEXT_CHARS)}… [recortado: el mensaje completo tiene ${value.length} caracteres]`;
}

/**
 * El id del anuncio que abrió la conversación, leído del `referral`.
 *
 * El referral llega SOLO en el primer mensaje de un Click-to-WhatsApp, así que
 * el servicio lo resuelve una vez por contacto y lo repite en cada fila: es un
 * dato de la conversación y no del mensaje, y pedirle a quien lee la hoja que
 * lo arrastre desde la primera fila es pedirle que reconstruya a mano lo que el
 * CRM ya sabe.
 *
 * `source_id` y no `source_url`: es el valor que se compara dígito por dígito
 * contra el Administrador de anuncios, el mismo con el que `campaign_ads`
 * enlaza el anuncio (ver `META_FORM_SPEC`).
 */
export function referralAdId(referral) {
  if (!referral) return null;
  let ref = referral;
  if (typeof ref === 'string') {
    try { ref = JSON.parse(ref); } catch { return null; }
  }
  const id = ref?.source_id ?? ref?.sourceId ?? null;
  return id == null || id === '' ? null : String(id);
}

/**
 * La edad de un lead a partir de su fecha de nacimiento.
 *
 * `leads.birth_date` es un **varchar** —lo escribió quien cargó la ficha— así
 * que lo que no se pueda leer como fecha devuelve `null` y la hoja escribe
 * "sin dato": calcular una edad a partir de "no sé" es afirmar un dato que
 * nadie dio, y de la edad cuelga la segmentación del anuncio.
 *
 * Se compara por año, mes y día en lugar de dividir milisegundos: los años
 * bisiestos hacen que la división se equivoque en el cumpleaños, que es el
 * único día en que el resultado cambia.
 */
export function ageFrom(birthDate, today = new Date()) {
  if (!birthDate) return null;
  const [y, m, d] = String(birthDate).slice(0, 10).split('-').map(Number);
  if (!y || !m || !d || m > 12 || d > 31) return null;

  let age = today.getFullYear() - y;
  const cumplioYa = today.getMonth() + 1 > m || (today.getMonth() + 1 === m && today.getDate() >= d);
  if (!cumplioYa) age -= 1;
  // Una edad fuera de lo posible es una fecha mal cargada, no una persona.
  return age >= 10 && age <= 100 ? age : null;
}
