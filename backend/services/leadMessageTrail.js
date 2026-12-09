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
 *
 * 2 (08/12/2026): la hoja pasó a llevar el número de mensaje dentro de la
 * conversación, el teléfono de la ficha, la etapa del lead y las notas
 * internas como filas, y «Dirección» dejó de decir "Entrante (lead)" para
 * decir "Entrante". Nada de eso es un campo nuevo: son columnas que ya existían
 * y ahora dicen otra cosa.
 */
export const LEAD_MESSAGES_SCHEMA_VERSION = 2;

/**
 * Piso opcional sobre la fecha de los mensajes.
 *
 * **Vacío por defecto, o sea sin piso**: el alcance que pidió la dirección el
 * 08/12/2026 es "todos los leads que están en «Ruta de leads», con TODO su
 * historial, desde el primer mensaje", y un piso por defecto dejaría cortada
 * por arriba justo la conversación de los leads viejos — que son los que se
 * están investigando. La variable queda para poder acotar una revisión puntual
 * en un entorno chico; cuando está puesta, el recorte se declara en los avisos
 * en vez de ocurrir en silencio (ver `bridgeContract.js`).
 */
export const MESSAGE_TRAIL_FLOOR = process.env.LEAD_MESSAGE_TRAIL_FROM || null;

/**
 * Tope de filas de una entrega, y de lo que se lee de la base.
 *
 * El libro se arma **entero en memoria** (ExcelJS no escribe en streaming) y
 * esto corre en hosting compartido, así que sin tope un rango largo no devuelve
 * una hoja grande sino un proceso muerto a mitad de la descarga — y un
 * exportable que a veces no sale es peor que uno que sale diciendo qué le
 * falta. Al ritmo medido (2.723 mensajes en un mes de 258 contactos), 120.000
 * filas son varios años de conversación.
 *
 * El tope se publica SIEMPRE en `limites` —no solo cuando se choca— porque un
 * límite que se descubre al chocarlo es un límite indocumentado, y cuando de
 * verdad recorta se dice con los dos números (ver `listCapNotice`).
 */
export const MAX_MESSAGE_ROWS = 120000;

/**
 * Hasta cuántas filas de mensajes entran en el MISMO libro del exportable.
 *
 * Pasado esto la hoja sale en un archivo aparte (`mensajes-AAAA-MM-DD.xlsx`,
 * con el mismo corte), que es lo que pidió la dirección para que el archivo de
 * campañas no pase de 20 MB. El corte es por filas y no por bytes a propósito:
 * el tamaño del .xlsx solo se conoce después de comprimirlo, o sea después de
 * haber armado en memoria justo lo que se quería evitar.
 */
export const MESSAGES_IN_BOOK_LIMIT = 50000;

/**
 * Tope de caracteres de una celda de Excel. Es de Excel, no nuestro.
 *
 * Un texto más largo no se recorta: se **parte** en varias filas con el mismo
 * número de mensaje (ver `splitForCells`). Recortar era lo que hacía esta hoja
 * hasta el 08/12/2026 y la dirección pidió lo contrario — con razón: lo que se
 * viene a leer es lo que dijo la persona, y media frase no sirve.
 */
export const MAX_CELL_CHARS = 32767;

/** Lo que se reserva para el marcador de continuación al partir una celda. */
const CONT_MARK = ' (cont.)';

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

/** El tipo de una fila que no es un mensaje sino un apunte del equipo. */
export const INTERNAL_NOTE_TYPE = 'Nota interna';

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
 * `sent_by` nulo es "no fue nadie del panel", y eso incluye dos cosas: a Avan
 * —que es el caso normal— y el eco de un asesor contestando desde la app de
 * WhatsApp Business (`recordOutboundEcho`). Desde el 08/12/2026 se pueden
 * distinguir: el eco se guarda con `outbound_via = 'whatsapp_app'`, así que
 * esta función dice "Avan" solo cuando de verdad fue Avan.
 *
 * Los mensajes anteriores a esa columna no tienen con qué distinguirse y se
 * escriben como "Avan": es lo que pidió la dirección y es lo más probable, pero
 * queda dicho en la hoja de lectura — afirmarlo sin decirlo haría pasar por
 * automática alguna respuesta humana vieja.
 *
 * `Sistema` queda para una fila que no la mandó ni una persona ni Avan. Hoy no
 * se produce ninguna: todo saliente automático lo manda Avan.
 */
export function senderLabel({
  direction,
  sentByName = null,
  messageType = null,
  outboundVia = null
} = {}) {
  if (direction === 'internal') return sentByName || 'Equipo';
  if (direction !== 'outbound') return 'Lead';
  if (sentByName) return sentByName;
  if (outboundVia === 'whatsapp_app') return 'App de WhatsApp Business';
  if (outboundVia === 'system') return 'Sistema';
  if (messageType === 'template') return 'Plantilla';
  return 'Avan';
}

/**
 * Entrante, saliente o interno.
 *
 * `Interno` es la tercera y no está en el pedido porque ahí la columna tenía
 * dos valores: una nota del equipo **no es un saliente**. El lead nunca la vio,
 * y escribirla como saliente haría leer como "se le dijo esto al cliente" algo
 * que nadie le dijo — que en una hoja con la que se escriben guiones es el peor
 * error posible.
 */
export function directionLabel(direction) {
  if (direction === 'internal') return 'Interno';
  return direction === 'outbound' ? 'Saliente' : 'Entrante';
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
 * Los emojis viajan tal cual: son parte de lo que dijo la persona.
 */
export function messageText({ messageType = null, body = null, mediaFilename = null } = {}) {
  const text = body == null ? '' : String(body);

  if (messageType === 'audio' && (!text || text === AUDIO_PLACEHOLDER)) {
    return '[audio sin transcribir]';
  }
  if (!text) {
    return mediaFilename ? `sin texto (archivo: ${mediaFilename})` : 'sin texto';
  }
  if (MEDIA_PLACEHOLDERS.has(text) && mediaFilename) {
    return `${text} (archivo: ${mediaFilename})`;
  }
  return text;
}

/**
 * Parte un texto en los trozos que caben en una celda de Excel.
 *
 * **Nada se recorta.** Cada trozo menos el último lleva " (cont.)" al final,
 * y el servicio los publica como filas con el MISMO número de mensaje: así se
 * ve que son el mismo mensaje partido y no dos mensajes. Devuelve siempre al
 * menos un trozo, para que un texto vacío no haga desaparecer la fila.
 */
export function splitForCells(text, limit = MAX_CELL_CHARS) {
  const value = String(text ?? '');
  const corte = limit - CONT_MARK.length;
  if (value.length <= limit) return [value];

  const trozos = [];
  for (let i = 0; i < value.length; i += corte) {
    trozos.push(value.slice(i, i + corte));
  }
  return trozos.map((trozo, i) => (i < trozos.length - 1 ? `${trozo}${CONT_MARK}` : trozo));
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
 * enlaza el anuncio (ver `META_FORM_SPEC`) y el mismo que publica la columna
 * «ID de origen» de «Ruta de leads».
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
