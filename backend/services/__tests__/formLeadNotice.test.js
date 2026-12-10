import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import {
  ARRIVALS,
  FORM_LEAD_NOTICE_TYPE,
  SALES_ROLE_WORDS,
  arrivalLabel,
  formLeadNotice,
  isFormArrival
} from '../formLeadNotice.js';
import { CHANNELS, PLATFORMS, leadOrigin } from '../leadOrigin.js';
import { NOTIFICATION_TYPES } from '../notificationAudience.js';

/**
 * El aviso de que llegó alguien por formulario.
 *
 * Lo que esto cierra: los tres caminos de formulario —el instantáneo de Meta,
 * el de TikTok y el evaluador de la web— daban de alta la ficha, la repartían y
 * ahí terminaban. Al contacto que escribe por WhatsApp el bot le avisa de todo,
 * así que se atiende en minutos; el de formulario, que es la mayoría de lo que
 * entra por anuncios, podía pasar la tarde sin que nadie lo llamara (109 de 450
 * leads sin una sola respuesta en el corte del 10/11/2026).
 *
 * Las reglas son puras a propósito: de ellas dependen las dos puntas del mismo
 * aviso (la campana del panel y el push al teléfono), y así se prueban sin
 * levantar nada.
 */

const metaFormLead = {
  id: 501,
  full_name: 'Rodrigo Medina',
  phone: '+51 982 768 859',
  field_of_study: 'Ingeniería de Sistemas',
  university: 'Universidad Nacional del Centro del Perú',
  assigned_user_name: 'Lucía',
  origin_platform: PLATFORMS.meta,
  meta_leadgen_id: '1234567890123456',
  meta_ad_id: '120210000000000001',
  meta_campaign_id: '120209999999999999',
  meta_ad_name: 'FORM | contrato | 25Oct',
  meta_campaign_name: 'Meta | Form | Octubre',
  source: 'Facebook Ads'
};

// ───────────────────────── Qué cuenta como llegada ──────────────────────────

test('un formulario de Meta, uno de TikTok y el evaluador son los tres una llegada', () => {
  /*
   * La pregunta se le hace al CANAL de `leadOrigin()` y no a una lista de
   * `source` propia: de dónde salió un lead se contesta en un solo sitio, y una
   * copia de esas reglas acá haría que el aviso dijera una plataforma y el
   * exportable de Campañas otra.
   */
  assert.equal(isFormArrival(metaFormLead), true);

  assert.equal(isFormArrival({
    id: 502,
    origin_platform: PLATFORMS.tiktok,
    tiktok_lead_id: '7400000000000000001',
    tiktok_ad_id: '1790000000000000001',
    source: 'TikTok Ads'
  }), true);

  // El evaluador público: su `source` es "Chatbot Web" y no tiene atribución.
  assert.equal(isFormArrival({ id: 503, source: 'Chatbot Web' }), true);
});

test('preguntar por el canal es lo que cubre solo el camino de formulario que se agregue mañana', () => {
  /*
   * La propiedad que de verdad importa: esta función no nombra a Meta, a TikTok
   * ni al evaluador. Cualquier alta cuyo origen caiga en `Formulario` avisa sin
   * que haya que tocar nada.
   */
  const origen = leadOrigin(metaFormLead);
  assert.equal(origen.channel, CHANNELS.form);
  assert.equal(
    fs.readFileSync(path.join(process.cwd(), 'backend', 'services', 'formLeadNotice.js'), 'utf8')
      .includes('CHANNELS.form'),
    true,
    'isFormArrival() tiene que seguir preguntando por el canal y no por la plataforma'
  );
});

test('una conversación de WhatsApp no es una llegada por formulario', () => {
  /*
   * Al contacto que escribe lo atiende Avan y el bot ya avisa de lo suyo
   * (mensaje sin responder, transferencia, reunión agendada). Sumarle este
   * aviso sería contar dos veces el mismo contacto.
   */
  assert.equal(isFormArrival({ id: 504, source: 'WhatsApp Directo' }), false);
  assert.equal(isFormArrival({
    id: 505,
    origin_platform: PLATFORMS.meta,
    ctwa_clid: 'ARAbc123',
    ctwa_ad_id: '120210000000000002',
    source: 'WhatsApp Directo'
  }), false);
});

test('el lead que una persona cargó a mano no avisa', () => {
  /*
   * `created_by` solo lo escribe `registerManualLead()`. Avisarle al equipo de
   * un lead que alguien del equipo acaba de tipear es ruido: ya lo sabe quien
   * lo cargó, y al que no lo sabe se lo cuenta el tablero.
   */
  assert.equal(isFormArrival({ ...metaFormLead, created_by: 7 }), false);
});

test('sin lead no hay llegada', () => {
  assert.equal(isFormArrival(null), false);
  assert.equal(isFormArrival(undefined), false);
});

// ──────────────────────────── El texto del aviso ────────────────────────────

test('el aviso trae el celular, la carrera, el anuncio y el responsable', () => {
  const aviso = formLeadNotice(metaFormLead);

  assert.equal(aviso.type, FORM_LEAD_NOTICE_TYPE);
  assert.match(aviso.title, /Lead nuevo por formulario: Rodrigo Medina/);
  // Los cuatro datos con los que se decide a quién llamar y con qué guion.
  assert.match(aviso.body, /\+51 982 768 859/);
  assert.match(aviso.body, /Ingeniería de Sistemas/);
  assert.match(aviso.body, /Universidad Nacional del Centro del Perú/);
  assert.match(aviso.body, /Formulario de Meta/);
  assert.match(aviso.body, /FORM \| contrato \| 25Oct/);
  assert.match(aviso.body, /Responsable: Lucía/);
});

test('lo que falta se escribe con todas las letras y no se omite el renglón', () => {
  /*
   * Misma regla que el Asesor Operativo del aviso de pago: un renglón que solo
   * sale cuando hay dato hace creer que el aviso no trae el dato. Y acá el dato
   * que falta es justo el que hay que resolver — un lead de formulario sin
   * celular es el caso real que desaparecía del reporte.
   */
  const aviso = formLeadNotice({ id: 506, origin_platform: PLATFORMS.tiktok, tiktok_lead_id: '740', source: 'TikTok Ads' });

  assert.match(aviso.body, /Sin celular/);
  assert.match(aviso.body, /Sin carrera/);
  assert.match(aviso.body, /Sin universidad/);
  assert.match(aviso.body, /Responsable: Sin asignar/);
});

test('sin nombre el aviso se titula con el celular, y sin celular con el id', () => {
  // Un número identifica a alguien; una fila que dice "Sin nombre" no.
  assert.match(formLeadNotice({ ...metaFormLead, full_name: null }).title, /\+51 982 768 859/);
  assert.match(formLeadNotice({ ...metaFormLead, full_name: null, phone: null }).title, /Lead #501/);
});

test('el marcador de WhatsApp no cuenta como nombre', () => {
  /*
   * `findOrCreateFromWhatsApp()` abre la ficha con "Contacto de WhatsApp"
   * cuando no hay nombre de perfil. Sacarlo al título llenaría la campana de
   * avisos idénticos que no identifican a nadie, mientras que el número sí.
   */
  const aviso = formLeadNotice({ ...metaFormLead, full_name: 'Contacto de WhatsApp' });
  assert.match(aviso.title, /\+51 982 768 859/);
});

test('"sin dato" es el anuncio que falta, y nada es el que no corresponde', () => {
  /*
   * La convención de redacción de la hoja «Ruta de leads»: `sin dato` es "esto
   * vino de un anuncio y el dato falta" y la ausencia del renglón es "acá no
   * hay nada que poner". Un lead del evaluador no vino de ningún anuncio, y
   * escribirle "sin dato" afirmaría que falta algo que no existe.
   */
  const sinNombreDeAnuncio = formLeadNotice({
    ...metaFormLead,
    meta_ad_name: null,
    meta_campaign_name: null
  });
  assert.match(sinNombreDeAnuncio.body, /Anuncio: sin dato/);

  const delEvaluador = formLeadNotice({ id: 507, source: 'Chatbot Web', phone: '987654321' });
  assert.equal(/Anuncio/.test(delEvaluador.body), false);
});

test('en un reingreso el anuncio se nombra como el de SU ficha y no como el del envío', () => {
  /*
   * El anuncio sale del sello —de dónde salió esa persona la primera vez— y el
   * formulario que acaba de llenar puede ser de la otra plataforma. "Anuncio:"
   * a secas al lado de "Formulario de TikTok" afirmaría que ese envío vino de
   * un anuncio de Meta, y de estos números cuelga el presupuesto.
   */
  const aviso = formLeadNotice(metaFormLead, { returning: true, via: ARRIVALS.tiktokForm });
  assert.match(aviso.body, /Anuncio de su ficha: /);
});

test('el renglón del canal no repite la plataforma', () => {
  // "Formulario de TikTok · Orgánico" se lee como una contradicción, no como
  // dos datos: la plataforma ya está dentro de la etiqueta.
  const aviso = formLeadNotice(metaFormLead);
  assert.match(aviso.body, /📣 Formulario de Meta\n/);
});

// ──────────────────────────── El que ya tenía ficha ─────────────────────────

test('el reingreso avisa y dice que la ficha ya estaba', () => {
  /*
   * Los tres caminos cuelgan el formulario nuevo de la ficha existente cuando
   * coincide el teléfono (una persona es un lead). Que alguien vuelva a llenar
   * el formulario es la señal de interés más fuerte que se puede dejar sin
   * atender, así que el aviso sale igual — diciéndolo, porque tratarlo como un
   * lead nuevo manda a cargar datos que ya están.
   */
  const aviso = formLeadNotice(metaFormLead, { returning: true, via: ARRIVALS.tiktokForm });

  assert.match(aviso.title, /Volvió a llenar el formulario: Rodrigo Medina/);
  assert.match(aviso.body, /Ya tenía ficha en el CRM \(#501\)/);
});

test('el reingreso nombra el formulario que llenó AHORA y no el origen de la ficha', () => {
  /*
   * Esta es la razón de que `via` exista. El sello de origen dice de dónde
   * salió esa persona la PRIMERA vez —puede ser WhatsApp de hace tres meses— y
   * lo que el aviso tiene que nombrar es lo que acaba de llenar.
   */
  const porWhatsApp = {
    id: 508,
    full_name: 'Dany Quispe',
    phone: '987654321',
    origin_platform: PLATFORMS.organico,
    source: 'WhatsApp Directo'
  };

  const aviso = formLeadNotice(porWhatsApp, { returning: true, via: ARRIVALS.tiktokForm });
  assert.match(aviso.body, /Formulario de TikTok/);
  // Y sin `via` diría el origen de la ficha, que es justo lo que no sirve acá.
  assert.equal(arrivalLabel(leadOrigin(porWhatsApp)), ARRIVALS.evaluator);
});

test('sin lead no hay aviso', () => {
  assert.equal(formLeadNotice(null), null);
});

// ─────────────────────── El tipo y su reparto por perfiles ──────────────────

test('el tipo está en el catálogo de avisos para poder repartirlo', () => {
  /*
   * Sin esto el aviso existe y no se puede acotar: el catálogo es lo que la
   * pantalla `/admin/avisos → Quién recibe qué` dibuja, y vive en el backend
   * justamente para que el tipo nuevo aparezca en el formulario y no solo en la
   * base.
   */
  const entrada = NOTIFICATION_TYPES.find((t) => t.type === FORM_LEAD_NOTICE_TYPE);
  assert.ok(entrada, 'el aviso de formulario no está en NOTIFICATION_TYPES');
  assert.ok(entrada.label && entrada.group && entrada.description);
});

test('la migración no siembra un reparto sin público', () => {
  /*
   * El agujero por la otra puerta: `audienceUserIds()` devuelve una lista
   * VACÍA cuando el tipo está repartido entre perfiles que no tienen una sola
   * cuenta —que es "no le toca a nadie", distinto de `null`— así que el aviso
   * se crearía, no saldría a ningún teléfono y la campana se lo esconderÍa a
   * todos, incluido quien podría arreglarlo. Pasa de verdad: en un entorno
   * recién sembrado la única cuenta es el Administrador, que deliberadamente NO
   * es un perfil comercial.
   */
  const archivo = path.join(
    process.cwd(), 'backend', 'db', 'migrations',
    '20261217000000_route_form_lead_notice_to_sales_roles.js'
  );
  const source = fs.readFileSync(archivo, 'utf8');

  assert.match(source, /knex\('users'\)/, 'la migración no comprueba que esos perfiles tengan cuentas');
  // Las dos salidas sin sembrar: ningún rol comercial, y ninguno con cuentas.
  assert.equal((source.match(/console\.warn\(/g) || []).length, 2);
});

test('la migración congela las raíces de rol en vez de importarlas', () => {
  /*
   * La regla de las migraciones: una puede importar una función pura, pero lo
   * que es una FOTO de cómo estaban las cosas ese día se congela en su propio
   * archivo. `SALES_ROLE_WORDS` puede crecer, y una migración ya aplicada no
   * puede cambiar de significado porque alguien le agregó una palabra meses
   * después. El test comprueba las dos mitades: que la lista esté escrita allá,
   * y que hoy diga lo mismo que acá — el día que se separen, es porque alguien
   * amplió la de acá, que es exactamente lo que se quiere permitir.
   */
  const archivo = path.join(
    process.cwd(), 'backend', 'db', 'migrations',
    '20261217000000_route_form_lead_notice_to_sales_roles.js'
  );
  const source = fs.readFileSync(archivo, 'utf8');

  assert.equal(/from '.*formLeadNotice/.test(source), false, 'la migración no debe importar el módulo');
  for (const raiz of SALES_ROLE_WORDS) {
    assert.match(source, new RegExp(`'${raiz}'`), `la migración no congela la raíz "${raiz}"`);
  }
  assert.match(source, new RegExp(`'${FORM_LEAD_NOTICE_TYPE}'`));
});
