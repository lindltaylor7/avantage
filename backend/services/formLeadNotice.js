import { CHANNELS, PLATFORMS, leadOrigin } from './leadOrigin.js';
import { firstRealName } from './contactName.js';

/**
 * El aviso de que llegó alguien por formulario.
 *
 * Es el único evento del embudo del que nadie se enteraba. Los tres caminos de
 * formulario —el instantáneo de Meta, el de TikTok y el evaluador público de la
 * web— dan de alta la ficha, la reparten y ahí termina: el lead queda esperando
 * en el tablero a que alguien entre a mirar. Al bot, en cambio, se le avisa de
 * todo (la reunión agendada, el mensaje sin responder, la transferencia), así
 * que el contacto que escribe por WhatsApp se atiende en minutos y el que llenó
 * un formulario —que es la MAYORÍA de lo que entra por anuncios— puede pasar la
 * tarde sin que nadie lo llame. Eso es lo que cuesta dinero: de los 450 leads
 * del corte del 10/11/2026, 109 no habían recibido una sola respuesta.
 *
 * Las reglas y el texto viven acá, puros y sin tocar la base, porque de ellos
 * dependen las dos puntas del mismo aviso (la campana del panel y el push al
 * teléfono) y porque así se pueden probar sin levantar nada: ver
 * `__tests__/formLeadNotice.test.js`. Lo que toca la base vive en
 * `formLeadNoticeService.js`.
 */

/**
 * El tipo con el que se asienta en `notifications`.
 *
 * Está registrado en `notificationAudience.js` para que se pueda repartir entre
 * perfiles desde `/admin/avisos → Quién recibe qué`, y la migración
 * `20261217000000_route_form_lead_notice_to_sales_roles.js` lo siembra a los
 * perfiles comerciales (Setter, Closer, Comercial): este aviso es para quien
 * trabaja leads y no tiene nada que decirle a Finanzas ni a quien lleva las
 * entregas.
 *
 * Es el único tipo que nace ya repartido, y puede hacerlo precisamente porque
 * nace con la función: nadie lo estaba recibiendo antes, así que acotarlo no le
 * quita un aviso a nadie — al revés de lo que pasaría con cualquiera de los
 * quince que ya existían, donde el valor por defecto tiene que seguir siendo
 * "para todos" para no dejar a medio equipo sin avisos al desplegar.
 */
export const FORM_LEAD_NOTICE_TYPE = 'form_lead_received';

/**
 * Las raíces de nombre de rol a las que va el aviso de fábrica.
 *
 * Son las mismas de `worksLeads()` en `src/data/leadRoles.js` —la regla que ya
 * decide a quién se le OFRECE un lead en los desplegables de asignación—, y
 * están acá y no importadas de ahí porque esto es el backend y aquello es la
 * pantalla. La migración las **repite congeladas** en su propio archivo, por la
 * misma razón por la que una migración no importa una lista de columnas: esta
 * lista crece, y una migración ya aplicada no puede cambiar de significado
 * porque alguien le agregó una palabra a una constante.
 *
 * Acá quedan para poder decir en un solo sitio a qué perfiles está pensado este
 * aviso, que es lo que explica la pantalla de reparto.
 */
export const SALES_ROLE_WORDS = ['setter', 'closer', 'comercial', 'ventas', 'vendedor'];

/** Cómo se nombra cada camino de llegada en el cuerpo del aviso. */
export const ARRIVALS = {
  metaForm: 'Formulario de Meta',
  tiktokForm: 'Formulario de TikTok',
  evaluator: 'Evaluador de tesis de la web'
};

/**
 * ¿El alta de este lead es la llegada de alguien por formulario?
 *
 * Se pregunta con `leadOrigin()` y no con una lista de `source` propia: de
 * dónde salió un lead se contesta en UN solo sitio, y una copia de esas reglas
 * acá haría que el aviso dijera una plataforma y el exportable de Campañas
 * otra — que es exactamente el fallo que `leadOrigin()` vino a cerrar.
 *
 * Preguntar por el CANAL (y no por la plataforma) es lo que hace que el camino
 * de formulario que se agregue mañana entre solo: hoy son Meta, TikTok y el
 * evaluador, y los tres caen en `Formulario` sin que esta función los nombre.
 *
 * Lo que **una persona cargó a mano queda fuera**: `created_by` solo lo escribe
 * `registerManualLead()`, y avisarle al equipo de un lead que alguien del
 * equipo acaba de tipear es ruido — ya lo sabe quien lo cargó, y al que no lo
 * sabe no se lo cuenta este aviso sino el tablero.
 */
export function isFormArrival(lead) {
  if (!lead) return false;
  if (lead.created_by) return false;
  return leadOrigin(lead).channel === CHANNELS.form;
}

/**
 * Cómo se llegó, deducido del origen de la ficha.
 *
 * Solo sirve para el lead que ACABA de nacer, donde el origen de la ficha y la
 * llegada son lo mismo. Para quien ya tenía ficha no se usa: ahí el sello dice
 * de dónde salió esa persona la primera vez —que puede ser WhatsApp— y lo que
 * el aviso tiene que nombrar es el formulario que llenó AHORA, que lo sabe el
 * camino que lo recibió y viaja en `via`.
 */
export function arrivalLabel(origin) {
  if (origin?.platform === PLATFORMS.meta) return ARRIVALS.metaForm;
  if (origin?.platform === PLATFORMS.tiktok) return ARRIVALS.tiktokForm;
  if (origin?.platform === PLATFORMS.organico) return ARRIVALS.evaluator;
  return 'Formulario';
}

const limpio = (value) => {
  const out = String(value ?? '').trim();
  return out || null;
};

/** El anuncio del que salió, lo más corto que sigue identificándolo. */
function adLine(origin) {
  const partes = [origin?.campaignName, origin?.adName].map(limpio).filter(Boolean);
  if (partes.length) return partes.join(' · ');
  /*
   * Vino de un anuncio y el nombre no está: eso es "sin dato" y no "no
   * corresponde", la misma convención de redacción que la hoja «Ruta de
   * leads» del exportable de Campañas.
   */
  if (limpio(origin?.adId) || limpio(origin?.campaignId)) return 'sin dato';
  return null;
}

/**
 * El aviso, listo para `notificationService.create()`.
 *
 * `returning` es que la persona YA tenía ficha: los tres caminos de alta
 * cuelgan el formulario nuevo de la ficha existente cuando coincide el teléfono
 * (una persona es un lead, no uno por cada formulario que llena), y hasta ahora
 * eso no avisaba a nadie. Que alguien vuelva a llenar el formulario es la señal
 * de interés más fuerte que se puede dejar sin atender, así que el aviso sale
 * igual — **diciendo con todas las letras que la ficha ya estaba**, porque
 * tratarlo como un lead nuevo manda a cargar datos que ya están y a llamar
 * ignorando todo lo que esa ficha ya cuenta.
 *
 * El cuerpo escribe SIEMPRE sus renglones, con "Sin celular" o "Sin asignar"
 * cuando falta: un renglón que solo sale cuando hay dato hace creer que el
 * aviso no trae el dato, y acá el dato que falta es justo el que hay que
 * resolver (misma regla que el Asesor Operativo del aviso de pago). El renglón
 * del anuncio es la excepción: un lead del evaluador no vino de ninguno, y ahí
 * "sin dato" afirmaría que falta algo que no existe.
 */
export function formLeadNotice(lead, { returning = false, via = null } = {}) {
  if (!lead) return null;

  const origin = leadOrigin(lead);
  const llegada = limpio(via) || arrivalLabel(origin);
  const quien = firstRealName(lead.full_name) || limpio(lead.phone) || `Lead #${lead.id}`;

  const renglones = [
    `📱 ${limpio(lead.phone) || 'Sin celular'}`,
    `🎓 ${limpio(lead.field_of_study) || 'Sin carrera'} — ${limpio(lead.university) || 'Sin universidad'}`,
    // El renglón NO repite la plataforma: ya está dentro de la etiqueta
    // ("Formulario de Meta"), y "Formulario de TikTok · Orgánico" —el sello de
    // una ficha que entró por otro lado hace meses— se lee como una
    // contradicción en vez de como dos datos.
    `📣 ${llegada}`
  ];

  const anuncio = adLine(origin);
  if (anuncio) {
    /*
     * En un reingreso el anuncio sale del SELLO de la ficha —de dónde salió esa
     * persona la primera vez— y no del formulario que acaba de llenar, que
     * puede ser de la otra plataforma. Por eso se nombra distinto: "Anuncio:"
     * al lado de "Formulario de TikTok" afirmaría que ese envío vino de un
     * anuncio de Meta, y de estos números cuelga el presupuesto.
     */
    renglones.push(`🧾 ${returning ? 'Anuncio de su ficha' : 'Anuncio'}: ${anuncio}`);
  }

  renglones.push(
    `👤 Responsable: ${limpio(lead.assigned_user_name) || limpio(lead.assigned_to) || 'Sin asignar'}`
  );

  if (returning) {
    renglones.push(
      `🔁 Ya tenía ficha en el CRM (#${lead.id}): el formulario se colgó de ella, no se creó una nueva.`
    );
  }

  return {
    type: FORM_LEAD_NOTICE_TYPE,
    title: returning
      ? `📝 Volvió a llenar el formulario: ${quien}`
      : `📝 Lead nuevo por formulario: ${quien}`,
    body: renglones.join('\n')
  };
}
