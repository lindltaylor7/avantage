import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  LEAD_MESSAGES_SCHEMA_VERSION,
  MAX_TEXT_CHARS,
  ageFrom,
  directionLabel,
  messageText,
  messageTypeLabel,
  referralAdId,
  senderLabel,
  truncateText
} from '../leadMessageTrail.js';

/**
 * Las reglas con las que una conversación se vuelve legible en una hoja.
 *
 * Son pocas y cada una tapa una forma distinta de afirmar algo que no se sabe:
 * decir que contestó el bot cuando pudo ser un asesor desde su celular, decir
 * que un audio no decía nada cuando lo que pasó es que no se pudo transcribir,
 * publicar media conversación sin avisar que se recortó, o calcular una edad a
 * partir de una fecha que nadie cargó.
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

test('un saliente SIN autor no se atribuye al bot', () => {
  /*
   * `sent_by` nulo significa "no fue nadie del panel", y eso incluye el eco de
   * un asesor contestando desde la app de WhatsApp Business
   * (`recordOutboundEcho`). Escribir "Avan" ahí haría pasar por automática una
   * respuesta humana, que es justo la distinción de la que cuelga saber si al
   * lead lo atendió alguien. Es la misma convención que "Quién respondió
   * primero" en la hoja "Ruta de leads".
   */
  const quien = senderLabel({ direction: 'outbound', sentByName: null });
  assert.equal(quien, 'Avan o app de WhatsApp');
  assert.ok(!/^Avan$/.test(quien), 'no debe afirmar que contestó el bot');
});

test('una plantilla sin autor sí se puede nombrar: el tipo lo dice', () => {
  assert.equal(senderLabel({ direction: 'outbound', messageType: 'template' }), 'Plantilla');
  // Pero el autor manda: una plantilla que mandó una persona es de esa persona.
  assert.equal(
    senderLabel({ direction: 'outbound', messageType: 'template', sentByName: 'Edmi' }),
    'Edmi'
  );
});

test('la dirección dice quién es quién, no solo el sentido', () => {
  assert.equal(directionLabel('inbound'), 'Entrante (lead)');
  assert.equal(directionLabel('outbound'), 'Saliente');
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
  /*
   * La celda vacía se lee como un mensaje sin contenido y manda a buscar un
   * fallo que no existe: el mensaje llegó, lo que no se pudo es leerlo.
   */
  assert.equal(messageText({ messageType: 'audio', body: '[Audio]' }), 'audio sin transcribir');
  assert.equal(messageText({ messageType: 'audio', body: null }), 'audio sin transcribir');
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

test('el recorte se declara, con el largo original al lado', () => {
  /*
   * Excel no admite más de 32.767 caracteres en una celda —un texto más largo
   * deja el libro sin poder abrirse— y el bloque de respuestas de un
   * formulario los pasa. Lo que no se puede hacer es recortar en silencio: una
   * celda que termina a mitad de frase se lee como el mensaje completo.
   */
  const largo = 'a'.repeat(MAX_TEXT_CHARS + 500);
  const recortado = truncateText(largo);

  assert.ok(recortado.length < largo.length, 'debería recortar');
  assert.match(recortado, /recortado/, 'y debería decir que recortó');
  assert.match(recortado, new RegExp(String(largo.length)), 'nombrando el largo original');
});

test('lo que entra en el tope no se toca', () => {
  const texto = 'Hola, soy egresada de la UNCP y necesito asesoría';
  assert.equal(truncateText(texto), texto);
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

// ─────────────────────────── El anuncio de origen ───────────────────────────

test('el anuncio sale del source_id del referral, venga como objeto o como texto', () => {
  assert.equal(referralAdId('{"source_id":"120210000123456"}'), '120210000123456');
  assert.equal(referralAdId({ source_id: '120210000123456' }), '120210000123456');
});

test('el id del anuncio viaja como TEXTO', () => {
  /*
   * Son números de 15 a 17 dígitos: cualquier paso por `Number` les cambia los
   * últimos o los pasa a notación científica, y entonces el cruce contra el
   * Administrador de anuncios deja de cerrar.
   */
  const id = referralAdId({ source_id: 120210000123456789n.toString() });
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

// ──────────────────────────────── La edad ───────────────────────────────────

test('la edad se calcula de la fecha de nacimiento', () => {
  const hoy = new Date(2026, 11, 8); // 08/12/2026
  assert.equal(ageFrom('2000-06-15', hoy), 26);
});

test('el cumpleaños cuenta el mismo día, no al día siguiente', () => {
  // Dividir milisegundos se equivoca en este caso por los años bisiestos, que
  // es el único día en que el resultado cambia.
  assert.equal(ageFrom('2000-12-08', new Date(2026, 11, 8)), 26);
  assert.equal(ageFrom('2000-12-09', new Date(2026, 11, 8)), 25);
});

test('una fecha que no se puede leer no produce una edad', () => {
  /*
   * `leads.birth_date` es un varchar que escribió quien cargó la ficha.
   * Calcular una edad a partir de "no sé" es afirmar un dato que nadie dio, y
   * de la edad cuelga la segmentación del anuncio.
   */
  assert.equal(ageFrom(null), null);
  assert.equal(ageFrom(''), null);
  assert.equal(ageFrom('no sé'), null);
  assert.equal(ageFrom('15/06/2000'), null, 'solo se lee el formato ISO que guarda el CRM');
});

test('una edad imposible es una fecha mal cargada y no una persona', () => {
  assert.equal(ageFrom('1890-01-01', new Date(2026, 11, 8)), null);
  assert.equal(ageFrom('2025-01-01', new Date(2026, 11, 8)), null);
});

// ──────────────────────────────── El esquema ────────────────────────────────

test('el esquema tiene versión, y se publica', () => {
  assert.equal(typeof LEAD_MESSAGES_SCHEMA_VERSION, 'number');
  assert.ok(LEAD_MESSAGES_SCHEMA_VERSION >= 1);
});
