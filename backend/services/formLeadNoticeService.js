import { isLeadInSalesFunnel } from './salesFunnelStage.js';
import { formLeadNotice, isFormArrival } from './formLeadNotice.js';

/**
 * El aviso al equipo comercial cuando llega alguien por formulario.
 *
 * Las reglas y el texto son de `formLeadNotice.js` (puros, con test). Acá vive
 * lo que necesita la base —a qué tablero apunta el enlace— y, sobre todo, la
 * garantía de que esto **no puede tumbar un alta**: un lead que no se guardó se
 * perdió, y un aviso que no salió se arregla mirando el tablero. Es el mismo
 * reparto que hay entre `projectNoticeService` y `projectService`.
 *
 * El aviso nace "para todos" (`user_id` en NULL) y se acota por perfil con
 * `notification_routing`, que la migración siembra a Setter, Closer y
 * Comercial. **No va dirigido al responsable que el reparto acaba de asignarle**
 * aunque sería más preciso, y es una decisión del equipo: lo que se pidió es
 * que los setters y los closers se enteren de que entró un lead, no solo el
 * dueño. El precio está medido y hay que tenerlo a la vista — son varios leads
 * al día sonando en todos los teléfonos, que es exactamente cómo la campana
 * llegó a 645 sin leer; el día que moleste, el arreglo es la pantalla de
 * reparto (acotarlo a menos perfiles) y no tocar este servicio.
 */
export class FormLeadNoticeService {
  constructor({ notificationService } = {}) {
    this.notificationService = notificationService || null;
  }

  /**
   * El enlace a la ficha, en el tablero donde el lead de verdad está.
   *
   * Un lead de formulario nace sin graduar, así que casi siempre es el Setter
   * Funnel; el que ya tenía ficha puede estar en cualquiera de los dos, y
   * mandar a todos al tablero del setter haría que el aviso de una venta en
   * curso abriera un tablero donde esa tarjeta no está. La pregunta se le hace
   * a `isLeadInSalesFunnel()` —el sello primero— y no al texto del status, por
   * la misma razón que el resto del sistema: las columnas las crea el equipo y
   * sus claves se generan solas.
   *
   * El parámetro `?lead=` es la orden de una vez que los dos tableros ya saben
   * consumir (`consumeLeadParam()` en `src/leadDeepLink.js`), así que el aviso
   * abre la ficha y no solo el tablero.
   *
   * Un closer sin `setter.view` va a caer en el Dashboard: es el mismo agujero
   * que la pantalla de reparto ya avisa ("los leads automáticos nacen en el
   * Setter Funnel, y el rol Closer tal como viene no lo ve"), y se arregla
   * dándole el permiso. El enlace apunta a donde la tarjeta está, que es lo
   * único honesto que puede hacer.
   */
  async #linkFor(lead) {
    /*
     * Si la pregunta falla —`isLeadInSalesFunnel()` consulta las columnas del
     * funnel— el aviso sale igual, apuntando al Setter Funnel: un lead de
     * formulario nace sin graduar, así que ese es el destino correcto para casi
     * todos. Perder el aviso entero por no poder resolver a cuál de los dos
     * tableros apunta el enlace sería tirar el dato por el adorno.
     */
    let enVentas = false;
    try {
      enVentas = await isLeadInSalesFunnel(lead);
    } catch (error) {
      console.warn('⚠️ [Lead por formulario] No se pudo resolver el tablero del lead '
        + `#${lead.id} (${error.message}); el aviso apunta al Setter Funnel.`);
    }

    return `${enVentas ? '/admin/leads' : '/admin/setter-funnel'}?lead=${lead.id}`;
  }

  /**
   * Avisa de la llegada. No espera a nadie y nunca lanza.
   *
   * `returning` lo pone el camino que recibió el formulario, que es el único
   * que sabe si abrió una ficha nueva o colgó el envío de una que ya existía.
   * `via` es cómo se llegó AHORA (`ARRIVALS` en `formLeadNotice.js`) y solo
   * hace falta para ese segundo caso, donde el origen de la ficha habla de la
   * primera vez que esa persona apareció y no del formulario que acaba de
   * llenar.
   *
   * El alta nueva se filtra con `isFormArrival()` —así el camino de formulario
   * que se agregue mañana queda cubierto sin tocar nada—, y el reingreso no:
   * ahí el llamador ya afirmó que esto es la llegada de un formulario, y
   * preguntárselo a la ficha daría "WhatsApp" para el contacto que entró por
   * ahí hace tres meses y hoy llenó el formulario de TikTok.
   */
  async notifyArrival(lead, { returning = false, via = null } = {}) {
    if (!this.notificationService || !lead) return;
    if (!returning && !isFormArrival(lead)) return;

    try {
      const notice = formLeadNotice(lead, { returning, via });
      if (!notice) return;
      await this.notificationService.create({ ...notice, link: await this.#linkFor(lead) });
    } catch (error) {
      console.error(
        `⚠️ [Lead por formulario] No se pudo avisar de la llegada del lead #${lead.id}: ${error.message}`
      );
    }
  }
}
