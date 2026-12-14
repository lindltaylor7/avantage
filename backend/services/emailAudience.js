import crypto from 'node:crypto';

/**
 * Las reglas puras del email marketing: qué correo sirve para mandarle algo,
 * quién es un destinatario y cómo se arma el enlace de baja.
 *
 * Está aparte del servicio —y sin tocar la base— porque de estas tres
 * preguntas cuelga a qué direcciones sale un envío masivo, que es lo único de
 * este módulo que no se puede deshacer: un correo mandado, mandado está.
 */

/**
 * Los marcadores con los que el alta automática rellena `leads.email`.
 *
 * `leads.email` es `notNullable`, así que el lead que entra por el bot, por un
 * formulario sin la pregunta del correo o por el evaluador nace con un
 * marcador en esa columna para cumplir la restricción. Esta misma lista vivía
 * escrita a mano dentro de `botMemory.js` —donde impide que el bot dé por
 * sabido un correo que nadie dio— y ahora vive acá, que es de donde la
 * importa: con una copia en cada sitio, el día que alguien agregue un marcador
 * nuevo el bot dejaría de sembrarlo y el envío masivo le seguiría escribiendo
 * igual.
 *
 * Acá pesa más que allá. Un correo inventado no "falla": el servidor de
 * destino lo rebota, y una tanda con rebotes es lo que hace que el dominio de
 * la empresa empiece a caer en spam — o sea que el daño no es no llegarle a
 * ese contacto, es dejar de llegarle a todos los demás.
 */
export const PLACEHOLDER_EMAIL_RE = /^(?:sin-correo|no-?reply|pendiente|prospecto)/i;

/** Lo que hay que escribir para que algo tenga forma de dirección. */
const EMAIL_SHAPE_RE = /^[^\s@,;]+@[^\s@,;.]+(?:\.[^\s@,;.]+)+$/;

/**
 * El correo escrito siempre de la misma forma, que es con lo que se compara.
 *
 * Se baja a minúsculas porque `Juan@Gmail.com` y `juan@gmail.com` son la misma
 * casilla y contarlas como dos destinatarios le manda el mismo correo dos
 * veces a la misma persona. No se tocan los puntos ni lo que va después de un
 * `+`: Gmail los ignora, pero la mayoría de los servidores no, y "normalizar"
 * de más junta casillas que de verdad son distintas.
 */
export function normalizeEmail(value) {
  return String(value ?? '').trim().toLowerCase();
}

/**
 * ¿A esta dirección se le puede mandar algo?
 *
 * Tiene que tener forma de correo y no ser uno de los marcadores del alta
 * automática. Se pregunta en un solo sitio porque la contestan las dos puntas
 * del módulo: la lista de destinatarios que se ofrece en pantalla y el envío,
 * que no puede confiar en que lo que le llegó pasó por esa lista.
 */
export function isRealEmail(value) {
  const email = normalizeEmail(value);
  if (!email || !EMAIL_SHAPE_RE.test(email)) return false;
  return !PLACEHOLDER_EMAIL_RE.test(email);
}

/**
 * Una persona es UN destinatario, aunque figure en varias fichas.
 *
 * El mismo correo está en la ficha del lead y en la cuenta del portal del
 * cliente que nació de ese lead, y hay gente con dos fichas de leads (los
 * gemelos que quedaron de antes del control de duplicados). Sin el
 * desduplicado, a esa persona le llegan dos o tres copias del mismo correo, y
 * recibir dos veces lo mismo es la forma más rápida de que alguien marque
 * spam — la misma decisión que `dedupeAttribution()` en Campañas, donde contar
 * dos veces al mismo contacto abarataba el costo por lead.
 *
 * Gana la primera aparición, así que el orden en que el llamador pasa las
 * fuentes es el que decide con qué nombre y desde qué ficha se lo nombra.
 */
export function dedupeRecipients(rows = []) {
  const vistos = new Map();
  for (const fila of rows) {
    const email = normalizeEmail(fila?.email);
    if (!isRealEmail(email)) continue;
    if (vistos.has(email)) continue;
    vistos.set(email, { ...fila, email });
  }
  return [...vistos.values()];
}

/**
 * El primer nombre, que es con lo que se saluda.
 *
 * "Hola Rafael Anderson Gonzales Ureta" no lo escribe nadie, y es exactamente
 * como se ve un correo salido de una base de datos. Lo que no tiene nombre
 * usable —la ficha que el bot abrió como "Contacto de WhatsApp", que no
 * identifica a nadie (ver `contactName.js`)— cae al saludo sin nombre, que es
 * mejor que saludar a alguien por un marcador interno.
 */
export function firstName(value) {
  const limpio = String(value ?? '').trim().replace(/\s+/g, ' ');
  if (!limpio || /^contacto de whatsapp$/i.test(limpio)) return '';
  return limpio.split(' ')[0];
}

/**
 * Los campos que se pueden escribir entre llaves en el cuerpo del correo.
 *
 * Es un catálogo cerrado y no "cualquier columna del lead", por la misma razón
 * que `LOSS_REASONS` o que los nombres de evento de la CAPI de mensajería: de
 * estos marcadores depende lo que le llega escrito a un cliente, y con un
 * campo libre se termina mandando `{{assigned_user_id}}` en el saludo. Lo que
 * no está en esta lista se deja **tal cual** en el texto, para que quien
 * escribió una llave por error lo vea en la vista previa en vez de recibir un
 * hueco silencioso.
 */
export const MERGE_FIELDS = [
  { key: 'nombre', label: 'Nombre de pila' },
  { key: 'nombre_completo', label: 'Nombre completo' },
  { key: 'correo', label: 'Su correo' },
  { key: 'universidad', label: 'Universidad' },
  { key: 'carrera', label: 'Carrera' }
];

/**
 * Reemplaza los marcadores con los datos de ESE destinatario.
 *
 * Un marcador cuyo dato falta se reemplaza por **nada** y nunca por la llave:
 * "Hola {{nombre}}," en un correo de verdad es peor que "Hola," a secas, y es
 * justo lo que le pasa al lead al que nadie le cargó el nombre — que es la
 * mayoría de los que entran por WhatsApp.
 */
export function renderMergeFields(text, recipient = {}) {
  const valores = {
    nombre: firstName(recipient.name),
    nombre_completo: String(recipient.name ?? '').trim(),
    correo: normalizeEmail(recipient.email),
    universidad: String(recipient.university ?? '').trim(),
    carrera: String(recipient.field_of_study ?? '').trim()
  };
  const claves = new Set(MERGE_FIELDS.map((campo) => campo.key));

  return String(text ?? '').replace(/\{\{\s*([a-zA-Z_]+)\s*\}\}/g, (crudo, clave) => {
    const nombre = String(clave).toLowerCase();
    if (!claves.has(nombre)) return crudo;
    return valores[nombre] || '';
  });
}

/**
 * La firma del enlace de baja.
 *
 * Va firmado y no con el correo pelado en la URL porque sin firma cualquiera
 * puede dar de baja a cualquier dirección escribiéndola en la barra —y de a
 * miles, recorriendo una lista—, y una baja no se puede deshacer desde el
 * panel sin preguntarle antes a la persona. Es la misma razón por la que el
 * `target` del callback de OAuth viaja firmado dentro del `state` en vez de
 * suelto en la URL.
 *
 * El secreto es el del panel (`JWT_SECRET`): rotarlo invalida los enlaces de
 * los correos ya enviados, que es el precio aceptable de no tener un segundo
 * secreto que nadie se acuerda de configurar.
 */
export function unsubscribeToken(email, secret = process.env.JWT_SECRET || 'dev-secret-change-me') {
  return crypto.createHmac('sha256', secret).update(normalizeEmail(email)).digest('hex').slice(0, 32);
}

/** ¿La firma corresponde a este correo? Comparación en tiempo constante. */
export function verifyUnsubscribeToken(email, token, secret) {
  const esperado = unsubscribeToken(email, secret);
  const recibido = String(token ?? '');
  if (recibido.length !== esperado.length) return false;
  return crypto.timingSafeEqual(Buffer.from(esperado), Buffer.from(recibido));
}
