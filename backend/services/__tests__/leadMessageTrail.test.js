import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  INTERNAL_NOTE_TYPE,
  LEAD_MESSAGES_SCHEMA_VERSION,
  MAX_CELL_CHARS,
  directionLabel,
  messageText,
  messageTypeLabel,
  referralAdId,
  senderLabel,
  splitForCells
} from '../leadMessageTrail.js';

/**
 * Las reglas con las que una conversación se vuelve legible en una hoja.
 *
 * Son pocas y cada una tapa una forma distinta de afirmar algo que no se sabe:
 * decir que contestó el bot cuando fue un asesor desde su celular, decir que un
 * audio no decía nada cuando lo que pasó es que no se pudo transcribir, leer
 * una nota del equipo como algo que se le dijo al cliente, o publicar media
 * frase sin avisar que se cortó.
 */

// ──────────────────────────── Quién lo envió ────────────────────────────────

test('un entrante es siempre del lead', () => {
  assert.equal(senderLabel({ direction: 'inbound' }), 'Lead');
  // El tipo no cambia quién habló: un audio del contacto sigue siendo del
  // contacto.
  assert.equal(senderLabel({ direction: 'inbound', messageType: 'audio' }), 'Lead');
});

test('un saliente con autor se nombra por su autor', () => {
  assert.equal(senderLabel({ direction: 'outbound', sentByName: 'Mishel' }), 'Mishel');
});

test('un saliente sin autor es Avan, y el eco del celular se distingue', () => {
  /*
   * `sent_by` nulo significa "no fue nadie del panel", y eso incluía dos cosas
   * que no se podían separar: Avan y el eco de un asesor contestando desde la
   * app de WhatsApp Business. Desde el 08/12/2026 el eco se guarda con
   * `outbound_via = 'whatsapp_app'`, así que "Avan" ya no es una suposición.
   */
  assert.equal(senderLabel({ direction: 'outbound', sentByName: null }), 'Avan');
  assert.equal(
    senderLabel({ direction: 'outbound', sentByName: null, outboundVia: 'whatsapp_app' }),
    'App de WhatsApp Business'
  );
  // Y el autor manda sobre el camino: si se sabe quién fue, se dice.
  assert.equal(
    senderLabel({ direction: 'outbound', sentByName: 'Kevin', outboundVia: 'whatsapp_app' }),
    'Kevin'
  );
});

test('una plantilla sin autor se puede nombrar: el tipo lo dice', () => {
  assert.equal(senderLabel({ direction: 'outbound', messageType: 'template' }), 'Plantilla');
});

test('una nota interna la firma quien la escribió', () => {
  assert.equal(senderLabel({ direction: 'internal', sentByName: 'Edmi' }), 'Edmi');
  // La bitácora guarda el nombre a propósito, pero una nota vieja puede no
  // tenerlo: se dice "Equipo" en vez de inventar una persona.
  assert.equal(senderLabel({ direction: 'internal', sentByName: null }), 'Equipo');
});

// ───────────────────────────── La dirección ─────────────────────────────────

test('hay tres direcciones y la tercera no es un saliente', () => {
  /*
   * Una nota del equipo no es un saliente: el lead nunca la vio, y leerla como
   * algo que se le dijo al cliente es el peor error posible en una hoja con la
   * que se escriben guiones.
   */
  assert.equal(directionLabel('inbound'), 'Entrante');
  assert.equal(directionLabel('outbound'), 'Saliente');
  assert.equal(directionLabel('internal'), 'Interno');
});

// ──────────────────────────────── El texto ──────────────────────────────────

test('un audio transcrito publica su transcripción', () => {
  // Whisper reemplaza el placeholder en `body` (ver `resolveMessageBody`), así
  // que acá no hay nada especial que hacer: el texto ES la transcripción.
  assert.equal(
    messageText({ messageType: 'audio', body: 'Hola, quería consultar por la tesis' }),
    'Hola, quería consultar por la tesis'
  );
});

test('un audio que no se pudo transcribir lo dice, y no queda en blanco', () => {
  assert.equal(messageText({ messageType: 'audio', body: '[Audio]' }), '[audio sin transcribir]');
  assert.equal(messageText({ messageType: 'audio', body: null }), '[audio sin transcribir]');
});

test('los emojis viajan tal cual: son parte de lo que dijo la persona', () => {
  assert.equal(messageText({ messageType: 'text', body: 'Gracias 😊🙏' }), 'Gracias 😊🙏');
});

test('un adjunto nombra su archivo en vez de publicar un corchete suelto', () => {
  assert.equal(
    messageText({ messageType: 'document', body: '[Documento]', mediaFilename: 'plan-tesis.pdf' }),
    '[Documento] (archivo: plan-tesis.pdf)'
  );
  // Y el pie de foto del propio contacto manda sobre el placeholder.
  assert.equal(
    messageText({ messageType: 'image', body: 'Mira las observaciones', mediaFilename: 'obs.jpg' }),
    'Mira las observaciones'
  );
});

test('un mensaje sin texto lo dice con todas las letras', () => {
  assert.equal(messageText({ messageType: 'sticker', body: '' }), 'sin texto');
  assert.equal(
    messageText({ messageType: 'image', body: '', mediaFilename: 'foto.jpg' }),
    'sin texto (archivo: foto.jpg)'
  );
});

test('el texto NO se recorta: se parte en trozos con su marca', () => {
  /*
   * Recortar era lo que hacía esta hoja y la dirección pidió lo contrario, con
   * razón: lo que se viene a leer es lo que dijo la persona, y media frase no
   * sirve. Excel no admite más de 32.767 caracteres en una celda —un texto más
   * largo deja el libro sin poder abrirse— así que se parte, y el servicio
   * publica los trozos como filas con el MISMO número de mensaje.
   */
  const largo = 'a'.repeat(MAX_CELL_CHARS + 500);
  const trozos = splitForCells(largo);

  assert.ok(trozos.length > 1, 'debería partirse');
  for (const trozo of trozos) {
    assert.ok(trozo.length <= MAX_CELL_CHARS, 'cada trozo tiene que entrar en una celda');
  }
  // Todos menos el último dicen que siguen.
  for (const trozo of trozos.slice(0, -1)) assert.match(trozo, /\(cont\.\)$/);
  assert.doesNotMatch(trozos.at(-1), /\(cont\.\)$/);

  // Y nada se pierde: lo publicado, sin las marcas, es el texto original.
  const reconstruido = trozos.map((t) => t.replace(/ \(cont\.\)$/, '')).join('');
  assert.equal(reconstruido, largo);
});

test('lo que entra en una celda no se toca', () => {
  const texto = 'Hola, soy egresada de la UNCP y necesito asesoría';
  assert.deepEqual(splitForCells(texto), [texto]);
  // Un texto vacío sigue devolviendo un trozo: si no, la fila desaparecería.
  assert.deepEqual(splitForCells(''), ['']);
});

// ───────────────────────────────── El tipo ──────────────────────────────────

test('el tipo se traduce, y lo que no está en la lista se escribe como vino', () => {
  assert.equal(messageTypeLabel('text'), 'Texto');
  assert.equal(messageTypeLabel('audio'), 'Audio');
  /*
   * La lista de tipos la amplía el proveedor sin avisarle al CRM. Un tipo
   * nuevo tiene que poder VERSE en la hoja: colapsarlo en "otro" esconde
   * justamente lo que habría que ir a mirar.
   */
  assert.equal(messageTypeLabel('order'), 'order');
  assert.equal(messageTypeLabel(null), 'sin dato');
});

test('la nota interna tiene su propio tipo', () => {
  assert.equal(INTERNAL_NOTE_TYPE, 'Nota interna');
});

// ─────────────────────────── El anuncio de origen ───────────────────────────

test('el anuncio sale del source_id del referral, venga como objeto o como texto', () => {
  assert.equal(referralAdId('{"source_id":"52612751062205"}'), '52612751062205');
  assert.equal(referralAdId({ source_id: '52612751062205' }), '52612751062205');
});

test('el id del anuncio viaja como TEXTO', () => {
  /*
   * Son números de 15 a 17 dígitos: cualquier paso por `Number` les cambia los
   * últimos o los pasa a notación científica, y entonces el cruce contra el
   * Administrador de anuncios deja de cerrar.
   */
  const id = referralAdId({ source_id: '120210000123456789' });
  assert.equal(typeof id, 'string');
  assert.equal(id, '120210000123456789');
});

test('sin referral —o con un referral ilegible— no se inventa un anuncio', () => {
  assert.equal(referralAdId(null), null);
  assert.equal(referralAdId(''), null);
  assert.equal(referralAdId('no es json'), null);
  // Un referral que existe y no trae `source_id` tampoco: lo que no se sabe no
  // se rellena por descarte, que es lo que acreditó ventas a la plataforma
  // equivocada (ver `attributionEvidence.js`).
  assert.equal(referralAdId({ source_url: 'https://fb.me/x' }), null);
});

// ──────────────────────────────── El esquema ────────────────────────────────

test('el esquema subió de versión porque columnas cambiaron de significado', () => {
  /*
   * «Dirección» dejó de decir "Entrante (lead)" para decir "Entrante", y la
   * hoja pasó a llevar el número de mensaje, el teléfono de la ficha y la
   * etapa del lead. Un campo nuevo no haría subir la versión; una columna que
   * empieza a decir otra cosa, sí.
   */
  assert.equal(LEAD_MESSAGES_SCHEMA_VERSION, 2);
});
