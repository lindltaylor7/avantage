import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import {
  MERGE_FIELDS,
  PLACEHOLDER_EMAIL_RE,
  dedupeRecipients,
  firstName,
  isRealEmail,
  normalizeEmail,
  renderMergeFields,
  unsubscribeToken,
  verifyUnsubscribeToken
} from '../emailAudience.js';
import {
  DEFAULT_TEMPLATE,
  EMAIL_TEMPLATES,
  buildMarketingEmail,
  normalizeActionUrl,
  normalizeTemplate
} from '../emailTemplate.js';
import { COMPANY } from '../quotationDocument.js';

/**
 * Email marketing: las reglas de las que cuelga un envío masivo.
 *
 * Se prueban acá y no en la pantalla porque son lo único del módulo que no se
 * puede deshacer: un correo mandado, mandado está. Las tres preguntas que
 * importan son a qué direcciones se le puede escribir, qué le llega escrito a
 * cada una, y que lo que la vista previa muestra sea lo mismo que sale.
 */

/* ───────────────────────── A qué correo se le escribe ───────────────────── */

test('el marcador del alta automática no es un correo al que mandar', () => {
  // `leads.email` es notNullable, así que el lead del bot, del evaluador o del
  // formulario sin la pregunta del correo nace con un marcador. Mandarle a esa
  // dirección no "falla": rebota, y los rebotes son lo que hace que el dominio
  // de la empresa empiece a caer en spam para TODOS los demás.
  assert.equal(isRealEmail('sin-correo@avantage.local'), false);
  assert.equal(isRealEmail('no-reply@avantage.pe'), false);
  assert.equal(isRealEmail('noreply@avantage.pe'), false);
  assert.equal(isRealEmail('pendiente-51987654321@avantage.pe'), false);
  assert.equal(isRealEmail('prospecto123@avantage.pe'), false);

  assert.equal(isRealEmail('rafael@gmail.com'), true);
  assert.equal(isRealEmail('  Rafael@Gmail.COM '), true);
});

test('lo que no tiene forma de dirección tampoco se manda', () => {
  // La ficha cargada a mano tiene el correo como texto libre, así que ahí entra
  // lo que sea: un teléfono, un "no tiene", un nombre.
  for (const valor of ['', null, undefined, 'no tiene', '987654321', 'juan@', '@gmail.com', 'juan@gmail']) {
    assert.equal(isRealEmail(valor), false, `debería rechazar ${JSON.stringify(valor)}`);
  }
  // Las comas y los punto y coma se rechazan: son separadores de destinatarios,
  // y uno colado en el campo mandaría el correo a una dirección de más.
  assert.equal(isRealEmail('juan@gmail.com,otro@gmail.com'), false);
});

test('la regla de los marcadores es la MISMA que usa la memoria del bot', () => {
  /*
   * `botMemory.js` tenía esta lista escrita a mano adentro y ahora la importa.
   * El test lo comprueba sobre el ARCHIVO porque el fallo sería silencioso: si
   * vuelve a escribirla, el día que alguien agregue un marcador nuevo el bot
   * dejaría de sembrarlo y la campaña le seguiría escribiendo igual — las dos
   * mitades dirían cosas distintas sin que nada falle.
   */
  const archivo = fs.readFileSync(
    path.join(import.meta.dirname, '..', 'botMemory.js'),
    'utf8'
  );
  assert.match(archivo, /isRealEmail/, 'botMemory tiene que preguntar por la regla compartida');
  assert.doesNotMatch(
    archivo,
    /sin-correo\|no-\?reply/,
    'la lista de marcadores volvió a escribirse dentro de botMemory.js'
  );
  // Y que la regla compartida siga cubriendo los cuatro marcadores.
  for (const marcador of ['sin-correo', 'no-reply', 'noreply', 'pendiente', 'prospecto']) {
    assert.match(`${marcador}@x.com`, PLACEHOLDER_EMAIL_RE, `${marcador} dejó de reconocerse`);
  }
});

/* ───────────────────────────── Un destinatario ──────────────────────────── */

test('la misma persona es UN destinatario aunque esté en varias fichas', () => {
  // El correo está en la ficha del lead y en la cuenta del portal que nació de
  // ese lead, y hay gemelos de antes del control de duplicados. Sin el
  // desduplicado le llegan tres copias, que es la forma más rápida de que
  // alguien marque spam.
  const filas = dedupeRecipients([
    { email: 'rafael@gmail.com', name: 'Rafael Gonzales', source: 'lead', lead_id: 7 },
    { email: 'RAFAEL@gmail.com', name: 'Rafael G.', source: 'cliente', lead_id: null },
    { email: ' rafael@gmail.com ', name: 'R. Gonzales', source: 'lead', lead_id: 31 },
    { email: 'otra@gmail.com', name: 'Otra', source: 'lead', lead_id: 9 }
  ]);

  assert.equal(filas.length, 2);
  // Gana la primera aparición: el llamador pone primero la fuente que mejor lo
  // identifica (el lead, que trae además universidad y carrera).
  assert.equal(filas[0].lead_id, 7);
  assert.equal(filas[0].source, 'lead');
  // Y queda guardado en minúsculas, que es con lo que se compara contra la baja.
  assert.equal(filas[0].email, 'rafael@gmail.com');
});

test('el desduplicado saca los marcadores de la lista', () => {
  const filas = dedupeRecipients([
    { email: 'sin-correo@avantage.pe', name: 'Contacto de WhatsApp', source: 'lead', lead_id: 1 },
    { email: 'real@gmail.com', name: 'Real', source: 'lead', lead_id: 2 }
  ]);
  assert.deepEqual(filas.map((f) => f.email), ['real@gmail.com']);
});

test('normalizeEmail no toca los puntos ni el +', () => {
  // Gmail los ignora, la mayoría de los servidores no. "Normalizar" de más
  // junta casillas que de verdad son distintas y le escondería un destinatario
  // a quien armó la lista.
  assert.equal(normalizeEmail('J.P+taller@Outlook.com'), 'j.p+taller@outlook.com');
});

/* ──────────────────────────── Qué dice el correo ────────────────────────── */

test('el saludo usa el primer nombre y no el nombre de la base', () => {
  assert.equal(firstName('Rafael Anderson Gonzales Ureta'), 'Rafael');
  assert.equal(firstName('  María   José  '), 'María');
  // El marcador que el bot le pone al contacto sin nombre de perfil no
  // identifica a nadie: saludar "Hola Contacto" es peor que no saludar.
  assert.equal(firstName('Contacto de WhatsApp'), '');
  assert.equal(firstName(''), '');
  assert.equal(firstName(null), '');
});

test('un marcador sin dato se reemplaza por nada, nunca por la llave', () => {
  // "Hola {{nombre}}," en un correo de verdad es peor que "Hola," a secas, y es
  // justo lo que le pasa al lead al que nadie le cargó el nombre.
  const texto = renderMergeFields('Hola {{nombre}}, ¿cómo va la tesis en {{universidad}}?', {
    email: 'x@y.com',
    name: '',
    university: ''
  });
  assert.equal(texto, 'Hola , ¿cómo va la tesis en ?');
  assert.doesNotMatch(texto, /\{\{/);
});

test('una llave que no es del catálogo se deja tal cual', () => {
  /*
   * Se deja a propósito: quien escribió `{{telefono}}` por error tiene que
   * verlo en la VISTA PREVIA. Reemplazándolo por vacío, el correo sale con un
   * hueco silencioso y nadie se entera de que ese dato nunca viajó.
   */
  const texto = renderMergeFields('Tu número es {{telefono}}', { email: 'x@y.com' });
  assert.equal(texto, 'Tu número es {{telefono}}');
});

test('los marcadores del catálogo se resuelven todos', () => {
  const persona = {
    email: 'Rafael@Gmail.com',
    name: 'Rafael Gonzales',
    university: 'UNCP',
    field_of_study: 'Ingeniería de Sistemas'
  };
  for (const campo of MERGE_FIELDS) {
    const salida = renderMergeFields(`<<{{${campo.key}}}>>`, persona);
    assert.doesNotMatch(salida, /\{\{/, `{{${campo.key}}} no se resolvió`);
    assert.notEqual(salida, '<<>>', `{{${campo.key}}} se resolvió vacío con la ficha completa`);
  }
  assert.equal(renderMergeFields('{{correo}}', persona), 'rafael@gmail.com');
  assert.equal(renderMergeFields('{{nombre}}', persona), 'Rafael');
});

/* ─────────────────────────────── La baja ────────────────────────────────── */

test('el enlace de baja va firmado y la firma no se puede inventar', () => {
  // Sin firma, cualquiera da de baja cualquier dirección escribiéndola en la
  // barra —y de a miles, recorriendo una lista—, y una baja no se deshace desde
  // el panel sin preguntarle antes a la persona.
  const token = unsubscribeToken('rafael@gmail.com', 'secreto');
  assert.equal(verifyUnsubscribeToken('rafael@gmail.com', token, 'secreto'), true);
  // La firma de un correo no sirve para otro.
  assert.equal(verifyUnsubscribeToken('otro@gmail.com', token, 'secreto'), false);
  assert.equal(verifyUnsubscribeToken('rafael@gmail.com', 'no-es-una-firma', 'secreto'), false);
  assert.equal(verifyUnsubscribeToken('rafael@gmail.com', '', 'secreto'), false);
  assert.equal(verifyUnsubscribeToken('rafael@gmail.com', null, 'secreto'), false);
});

test('la firma no depende de cómo se escribió el correo', () => {
  // El correo viaja en la URL y el usuario puede llegar con otra caja: la baja
  // tiene que valer igual, o el enlace del pie no funcionaría para medio mundo.
  const token = unsubscribeToken('Rafael@Gmail.com', 'secreto');
  assert.equal(verifyUnsubscribeToken('rafael@gmail.com', token, 'secreto'), true);
});

/* ──────────────────────────── El diseño que sale ────────────────────────── */

const CAMPAÑA = {
  name: 'Promo diciembre',
  subject: 'Hola {{nombre}}, terminá tu tesis este verano',
  preheader: 'Asesoría con fecha de sustentación',
  heading: 'Terminá tu tesis este verano',
  body: 'Hola {{nombre}},\n\nTe escribimos de Avantage.\n\nSaludos.',
  template: 'anuncio',
  action_url: 'https://avantagegroup.pe/asesoria',
  action_label: 'Quiero saber más'
};

const PERSONA = {
  email: 'rafael@gmail.com',
  name: 'Rafael Gonzales',
  university: 'UNCP',
  field_of_study: 'Ingeniería'
};

test('el asunto y el cuerpo salen con los marcadores ya resueltos', () => {
  const correo = buildMarketingEmail(CAMPAÑA, PERSONA, { baseUrl: 'https://panel.test' });
  assert.equal(correo.subject, 'Hola Rafael, terminá tu tesis este verano');
  assert.match(correo.html, /Hola Rafael,/);
  assert.doesNotMatch(correo.html, /\{\{/, 'quedó un marcador sin resolver en el HTML');
  assert.doesNotMatch(correo.text, /\{\{/, 'quedó un marcador sin resolver en el texto plano');
});

test('todo correo lleva su enlace de baja, firmado', () => {
  // Sin baja, quien no quiere recibir más no tiene otra salida que marcar spam,
  // y eso le cuesta la entrega al resto de la lista.
  const correo = buildMarketingEmail(CAMPAÑA, PERSONA, { baseUrl: 'https://panel.test' });
  assert.match(correo.html, /Darme de baja/);
  assert.ok(correo.unsubscribeUrl.startsWith('https://panel.test/api/email-marketing/baja'));
  assert.match(correo.unsubscribeUrl, /e=rafael%40gmail\.com/);
  // El enlace del pie y el del encabezado `List-Unsubscribe` son el MISMO: con
  // dos caminos de baja, una puerta podría dar de baja y la otra no.
  assert.match(correo.text, /Para dejar de recibir estos correos: https:\/\/panel\.test/);
  const token = new URL(correo.unsubscribeUrl).searchParams.get('t');
  assert.equal(verifyUnsubscribeToken('rafael@gmail.com', token), true);
});

test('el pie firma con el nombre de la marca y el RUC', () => {
  /*
   * Costó un fallo de verdad: el pie decía `undefined · RUC 20615846971` porque
   * esto leía `COMPANY.name`, que no existe —los campos son `brandName` y
   * `legalName`—. No rompe nada y no falla ninguna prueba de sintaxis: sale un
   * correo firmado por «undefined» a toda la base.
   *
   * Va el **nombre de la marca** y no la razón social: es el nombre con el que
   * el cliente conoce a la empresa, y «Avantage Group S.A.C.» es del contrato.
   * El RUC va al lado porque es con lo que se comprueba que la empresa existe,
   * la misma razón por la que está en el encabezado de la cotización.
   */
  const correo = buildMarketingEmail(CAMPAÑA, PERSONA);
  for (const salida of [correo.html, correo.text]) {
    assert.ok(salida.includes(COMPANY.brandName), 'falta el nombre de la marca en el pie');
    assert.ok(salida.includes(COMPANY.ruc), 'falta el RUC en el pie');
    // El fallo real se veía así: «undefined · RUC 20615846971».
    assert.doesNotMatch(salida, /undefined/);
  }
});

test('el cuerpo se escribe en texto y se dibuja en párrafos', () => {
  const correo = buildMarketingEmail(CAMPAÑA, PERSONA);
  // Tres bloques separados por línea en blanco son tres párrafos: lo que la
  // gente de verdad usa al escribir.
  assert.equal((correo.html.match(/<p style="margin:0 0 16px/g) || []).length, 3);
});

test('lo que se escribe no puede inyectar HTML en el correo', () => {
  // El cuerpo es texto y se escapa: si no, un `<` pegado desde Word —o algo
  // peor— sale como marcado y rompe la maqueta en la bandeja de todos.
  const correo = buildMarketingEmail(
    { ...CAMPAÑA, heading: '<script>x</script>', body: 'Precio < 500 & más' },
    PERSONA
  );
  assert.doesNotMatch(correo.html, /<script>/);
  assert.match(correo.html, /&lt;script&gt;/);
  assert.match(correo.html, /Precio &lt; 500 &amp; más/);
});

test('el botón solo se dibuja con un enlace que se pueda poner en un href', () => {
  // Lo guardado termina siendo un `href`: un `javascript:` pegado ahí se
  // ejecuta al hacer clic.
  assert.equal(normalizeActionUrl('javascript:alert(1)'), '');
  assert.equal(normalizeActionUrl('no es una url'), '');
  assert.equal(normalizeActionUrl(''), '');
  // Y sí se admite una dirección de afuera, al revés que el enlace de un aviso
  // al equipo: un correo de marketing lleva al sitio o a un WhatsApp.
  assert.equal(normalizeActionUrl('https://wa.me/51987654321'), 'https://wa.me/51987654321');

  const sinBoton = buildMarketingEmail({ ...CAMPAÑA, action_url: 'javascript:alert(1)' }, PERSONA);
  assert.doesNotMatch(sinBoton.html, /javascript:/);
  assert.doesNotMatch(sinBoton.html, /Quiero saber más/);
});

test('el correo se maqueta con tablas y estilos en línea', () => {
  /*
   * Outlook de escritorio dibuja con el motor de Word, que ignora `flex`,
   * `grid` y las hojas de estilo externas. Un correo maquetado con `<div>` y
   * clases llega apilado y sin color a una parte del público — y acá el público
   * es la base entera, no una pantalla que se puede ir a mirar.
   */
  const correo = buildMarketingEmail(CAMPAÑA, PERSONA);
  assert.match(correo.html, /<table role="presentation"/);
  assert.doesNotMatch(correo.html, /<link[^>]+stylesheet/);
  assert.doesNotMatch(correo.html, /display:\s*flex/);
  // El botón es una tabla y no un `<a>` con relleno: Outlook ignora el padding
  // de un enlace y el llamado a la acción llegaría como texto subrayado.
  assert.match(correo.html, /bgcolor="#2F7D5A"/);
});

test('la plantilla «carta» no dibuja el título grande', () => {
  const carta = buildMarketingEmail({ ...CAMPAÑA, template: 'carta' }, PERSONA);
  assert.doesNotMatch(carta.html, /<h1/);
  const anuncio = buildMarketingEmail(CAMPAÑA, PERSONA);
  assert.match(anuncio.html, /<h1/);
});

test('una plantilla que no es del catálogo cae en la de por defecto', () => {
  // Al revés que el tipo de proyecto, que se rechaza: acá no se afirma ningún
  // dato del negocio, y una campaña que no se puede dibujar es una campaña que
  // no se puede ni revisar en pantalla.
  assert.equal(normalizeTemplate('inventada'), DEFAULT_TEMPLATE);
  assert.equal(normalizeTemplate(''), DEFAULT_TEMPLATE);
  assert.equal(normalizeTemplate(null), DEFAULT_TEMPLATE);
  assert.ok(EMAIL_TEMPLATES.some((t) => t.key === DEFAULT_TEMPLATE));
  for (const plantilla of EMAIL_TEMPLATES) {
    assert.equal(normalizeTemplate(plantilla.key), plantilla.key);
    assert.equal(normalizeTemplate(plantilla.key.toUpperCase()), plantilla.key);
  }
});

test('el preheader va oculto en el cuerpo, que es el único sitio donde se puede escribir', () => {
  const correo = buildMarketingEmail(CAMPAÑA, PERSONA);
  assert.match(correo.html, /display:none[^"]*mso-hide:all/);
  assert.match(correo.html, /Asesoría con fecha de sustentación/);
});

test('el correo siempre trae su versión en texto plano', () => {
  // Hay clientes que no dibujan HTML, y los filtros de spam puntúan peor al que
  // viene solo en HTML — en un envío masivo, la diferencia entre la bandeja y
  // el correo no deseado.
  const correo = buildMarketingEmail(CAMPAÑA, PERSONA);
  assert.ok(correo.text.trim().length > 0);
  assert.doesNotMatch(correo.text, /<(table|div|p)\b/);
  // El enlace del botón va escrito: en el texto plano no hay dónde hacer clic.
  assert.match(correo.text, /Quiero saber más: https:\/\/avantagegroup\.pe\/asesoria/);
});

test('la vista previa y el envío salen de la misma función', () => {
  /*
   * Es la regla que sostiene el pedido original ("ver el diseño que se va a
   * enviar"): con dos caminos —uno que dibuja la maqueta y otro que arma el
   * correo—, lo que se aprueba en pantalla no es lo que llega. El test lo
   * comprueba sobre el ARCHIVO del servicio, porque el fallo sería silencioso.
   */
  const servicio = fs.readFileSync(
    path.join(import.meta.dirname, '..', 'emailCampaignService.js'),
    'utf8'
  );
  const llamadas = (servicio.match(/buildMarketingEmail\(/g) || []).length;
  assert.ok(llamadas >= 3, 'la vista previa, la prueba y el envío tienen que armar el correo con buildMarketingEmail');
  assert.doesNotMatch(servicio, /<!doctype html>/i, 'el servicio está armando HTML por su cuenta');
  assert.doesNotMatch(servicio, /<table role=/, 'el servicio está armando la maqueta por su cuenta');
});
