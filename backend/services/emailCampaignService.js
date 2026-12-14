import { db } from '../db/connection.js';
import { applyLeadVisibility } from './leadService.js';
import { loadWinningStatuses } from './salesFunnelStage.js';
import {
  dedupeRecipients,
  isRealEmail,
  normalizeEmail,
  verifyUnsubscribeToken
} from './emailAudience.js';
import {
  buildMarketingEmail,
  normalizeActionUrl,
  normalizeTemplate
} from './emailTemplate.js';

/**
 * Email marketing (`/admin/email-marketing`, permiso `marketing.email`).
 *
 * El panel sabía mandar correos de a uno —la cotización, el comprobante, la
 * invitación al portal, los avisos internos— pero no había forma de escribirle
 * a la base: una promoción, el aviso de un taller o el recordatorio de fin de
 * ciclo se mandaban copiando direcciones a mano desde la Base de Datos al
 * Gmail de alguien, que es como se termina mandando con las direcciones en
 * copia visible y sin forma de saber a quién le llegó.
 *
 * Dos reglas gobiernan todo el módulo y vienen del pedido original —"ver el
 * diseño que se va a enviar y seleccionar los correos registrados"—:
 *
 * (1) **El diseño se ve con los datos de un destinatario real.** La vista
 *     previa llama a la MISMA función que arma el correo que sale
 *     (`buildMarketingEmail()`), con los marcadores ya resueltos contra una
 *     persona de la lista. Una maqueta aparte, o una con `{{nombre}}` literal,
 *     no deja revisar lo único que hay que revisar antes de mandar doscientos
 *     correos: cómo queda el saludo del que no tiene nombre cargado.
 *
 * (2) **Los correos registrados son los de las fichas**, no una lista aparte:
 *     `leads.email` y `client_accounts.email`. Ver la cabecera de la migración.
 */

const CAMPAIGN_STATUS = { DRAFT: 'borrador', SENDING: 'enviando', SENT: 'enviado' };
const RECIPIENT_STATUS = { PENDING: 'pendiente', SENT: 'enviado', FAILED: 'fallido' };

/**
 * La pausa entre correo y correo.
 *
 * Esto corre en hosting compartido contra un SMTP con límite por minuto, y una
 * tanda disparada de golpe se corta a la mitad con el servidor rechazando por
 * ritmo — y entonces la campaña queda con cien enviados y cien "fallidos" que
 * no fallaron por nada del destinatario. Es el mismo cuidado que el antispam
 * del bot de WhatsApp, por la misma razón: el que pone el límite es el
 * proveedor y no nosotros.
 */
const SEND_GAP_MS = Number(process.env.EMAIL_MARKETING_GAP_MS || 1200);

/** Cuántos destinatarios se ofrecen en pantalla de una vez. */
const AUDIENCE_PAGE = 200;

const MAX_NAME = 160;
const MAX_SUBJECT = 255;
const MAX_BODY = 20000;

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export class EmailCampaignService {
  constructor({ emailService, leadService } = {}) {
    this.emailService = emailService;
    this.leadService = leadService;
    /*
     * Las campañas que se están mandando AHORA, en memoria. Es solo para que
     * dos clics en «Enviar» no arranquen dos tandas en el mismo proceso: lo que
     * de verdad lo impide es el estado `enviando` en la base, que sobrevive a
     * un reinicio. Acá no se guarda nada más — el avance se lee de las filas de
     * destinatarios, que es lo que la pantalla consulta.
     */
    this.running = new Set();
  }

  /* ───────────────────────────── Destinatarios ───────────────────────────── */

  /**
   * Los correos registrados que esta persona puede elegir.
   *
   * **La visibilidad es la del funnel y no una propia**: reusa
   * `visibilityQueryFor()` + `applyLeadVisibility()`, los mismos que el Reporte
   * de Leads y el archivo de contratos firmados. Sin eso, la pantalla sería una
   * puerta de atrás a los leads que alguien no ve en su tablero — y acá
   * devolvería además su correo y su teléfono, que es más de lo que el tablero
   * muestra. `scope` viaja en la respuesta para que la pantalla lo explique en
   * vez de parecer vacía por error.
   *
   * Las **cuentas del portal** no se filtran por visibilidad y es a propósito:
   * son clientes con un proyecto en marcha, no leads en disputa, y la cuenta no
   * tiene por dónde colgarse del responsable comercial. Van en su propia lista
   * para que se vea de dónde sale cada dirección.
   */
  async audience(user, { search = '', group = 'todos', page = 1 } = {}) {
    const { scope, viewerId, setterFunnelStatuses } = await this.leadService.visibilityQueryFor(user);

    const texto = String(search || '').trim();
    const grupo = ['todos', 'leads', 'clientes', 'ganados'].includes(group) ? group : 'todos';

    const bajas = new Set(await db('email_optouts').pluck('email'));

    /*
     * Los leads. Se piden los campos de los marcadores (`universidad`,
     * `carrera`) junto con el correo: sin ellos, la vista previa de un
     * destinatario tendría que ir a buscarlos de a uno.
     */
    let consultaLeads = db('leads')
      .select(
        'leads.id', 'leads.full_name', 'leads.email', 'leads.university',
        'leads.field_of_study', 'leads.status', 'leads.created_at'
      );
    consultaLeads = applyLeadVisibility(consultaLeads, { viewerId, setterFunnelStatuses });

    if (texto) {
      consultaLeads = consultaLeads.where(function () {
        this.where('leads.full_name', 'like', `%${texto}%`)
          .orWhere('leads.email', 'like', `%${texto}%`)
          .orWhere('leads.university', 'like', `%${texto}%`);
      });
    }

    if (grupo === 'ganados') {
      // "Venta cerrada" se pregunta donde ya está contestado: la etapa ganadora
      // la crea el equipo y su clave se genera sola (`col_mtc2nwec_fij`), así
      // que comparar contra la constante dejaría fuera a los leads de una
      // columna recreada — el mismo fallo que arregló `buildWinningStatuses()`.
      const ganadoras = await loadWinningStatuses();
      consultaLeads = consultaLeads.whereIn('leads.status', [...ganadoras]);
    }

    const leads = grupo === 'clientes' ? [] : await consultaLeads.orderBy('leads.created_at', 'desc');

    /* Las cuentas del portal del cliente. */
    let clientes = [];
    if (grupo === 'todos' || grupo === 'clientes') {
      let consultaClientes = db('client_accounts').select('id', 'name', 'email', 'created_at');
      if (texto) {
        consultaClientes = consultaClientes.where(function () {
          this.where('name', 'like', `%${texto}%`).orWhere('email', 'like', `%${texto}%`);
        });
      }
      clientes = await consultaClientes.orderBy('created_at', 'desc');
    }

    /*
     * El orden en que se juntan decide con qué nombre queda cada persona: gana
     * la primera aparición (`dedupeRecipients()`). Primero el lead, porque su
     * ficha trae además la universidad y la carrera, que es lo que los
     * marcadores necesitan — la cuenta del portal solo tiene nombre y correo.
     */
    const todos = dedupeRecipients([
      ...leads.map((fila) => ({
        email: fila.email,
        name: fila.full_name,
        university: fila.university,
        field_of_study: fila.field_of_study,
        source: 'lead',
        lead_id: fila.id,
        status: fila.status
      })),
      ...clientes.map((fila) => ({
        email: fila.email,
        name: fila.name,
        university: null,
        field_of_study: null,
        source: 'cliente',
        lead_id: null,
        status: null
      }))
    ]);

    /*
     * Quien se dio de baja **sigue apareciendo en la lista, marcado y sin
     * poder elegirse**, en vez de desaparecer. Escondido, quien arma la
     * campaña busca a un cliente que sabe que está registrado, no lo encuentra
     * y lo carga a mano por otro lado — que es exactamente la baja
     * incumplida. Es la misma decisión que "quien tiene monto y ya no está en
     * el equipo no desaparece" en los pagos al proyecto.
     */
    const marcados = todos.map((fila) => ({
      ...fila,
      opted_out: bajas.has(fila.email)
    }));

    const pagina = Math.max(1, Number(page) || 1);
    const desde = (pagina - 1) * AUDIENCE_PAGE;

    return {
      scope,
      total: marcados.length,
      // Lo elegible es lo que se puede mandar: es el número con el que se
      // decide, y restarlo en la pantalla obligaría a contar las bajas a mano.
      selectable: marcados.filter((fila) => !fila.opted_out).length,
      optedOut: marcados.filter((fila) => fila.opted_out).length,
      page: pagina,
      pageSize: AUDIENCE_PAGE,
      recipients: marcados.slice(desde, desde + AUDIENCE_PAGE)
    };
  }

  /* ─────────────────────────────── Campañas ─────────────────────────────── */

  /** Lo que la pantalla valida y guarda de una campaña. */
  static #cleanPayload(data = {}) {
    const name = String(data.name ?? '').trim();
    if (!name) throw new Error('La campaña necesita un nombre para encontrarla después.');
    if (name.length > MAX_NAME) throw new Error(`El nombre no puede pasar de ${MAX_NAME} caracteres.`);

    const subject = String(data.subject ?? '').trim();
    if (!subject) throw new Error('El correo necesita un asunto.');
    if (subject.length > MAX_SUBJECT) throw new Error(`El asunto no puede pasar de ${MAX_SUBJECT} caracteres.`);

    const body = String(data.body ?? '').trim();
    if (!body) throw new Error('El correo necesita un mensaje.');
    if (body.length > MAX_BODY) throw new Error('El mensaje es demasiado largo para un correo.');

    /*
     * Un enlace que no se puede poner en un `href` se **rechaza** y no se
     * guarda vacío por las calladas: el botón es el llamado a la acción de la
     * campaña, y una pantalla que acepta el enlace y lo descarta deja a alguien
     * mandando un correo sin botón convencido de que lo tiene. Es el mismo
     * reparto que `normalizeProjectType()` — lo que no es del catálogo se
     * rechaza en vez de caer en el valor por defecto.
     */
    const actionUrlCrudo = String(data.action_url ?? '').trim();
    const action_url = normalizeActionUrl(actionUrlCrudo);
    if (actionUrlCrudo && !action_url) {
      throw new Error('El enlace del botón tiene que empezar con http:// o https://.');
    }

    return {
      name,
      subject,
      preheader: String(data.preheader ?? '').trim().slice(0, 255) || null,
      heading: String(data.heading ?? '').trim().slice(0, 255) || null,
      body,
      template: normalizeTemplate(data.template),
      action_url: action_url || null,
      action_label: String(data.action_label ?? '').trim().slice(0, 80) || null
    };
  }

  /** Las campañas, con el avance de cada una. */
  async list({ limit = 50 } = {}) {
    const campañas = await db('email_campaigns')
      .leftJoin('users as autor', 'autor.id', 'email_campaigns.created_by')
      .select('email_campaigns.*', 'autor.name as created_by_name')
      .orderBy('email_campaigns.created_at', 'desc')
      .limit(limit);

    if (campañas.length === 0) return [];

    /*
     * El avance de todas en UNA consulta agrupada y no una por campaña, igual
     * que el equipo de la tabla de Proyectos: con una lista de cincuenta, una
     * consulta por fila son cincuenta viajes para dibujar una columna.
     */
    const conteos = await db('email_campaign_recipients')
      .whereIn('campaign_id', campañas.map((c) => c.id))
      .select('campaign_id', 'status')
      .count('id as n')
      .groupBy('campaign_id', 'status');

    return campañas.map((campaña) => {
      const propios = conteos.filter((c) => c.campaign_id === campaña.id);
      const porEstado = (estado) => Number(propios.find((c) => c.status === estado)?.n ?? 0);
      return {
        ...campaña,
        recipients: propios.reduce((suma, c) => suma + Number(c.n), 0),
        sent: porEstado(RECIPIENT_STATUS.SENT),
        failed: porEstado(RECIPIENT_STATUS.FAILED),
        pending: porEstado(RECIPIENT_STATUS.PENDING)
      };
    });
  }

  /** Una campaña con sus destinatarios. */
  async get(id) {
    const campaña = await db('email_campaigns')
      .leftJoin('users as autor', 'autor.id', 'email_campaigns.created_by')
      .leftJoin('users as emisor', 'emisor.id', 'email_campaigns.sent_by')
      .where('email_campaigns.id', id)
      .select(
        'email_campaigns.*',
        'autor.name as created_by_name',
        'emisor.name as sent_by_name'
      )
      .first();
    if (!campaña) return null;

    const destinatarios = await db('email_campaign_recipients')
      .where({ campaign_id: id })
      .select('id', 'email', 'name', 'source', 'lead_id', 'status', 'error', 'sent_at')
      .orderBy('id', 'asc');

    return { ...campaña, recipients: destinatarios };
  }

  async create(data, userId) {
    const limpio = EmailCampaignService.#cleanPayload(data);
    const [id] = await db('email_campaigns').insert({ ...limpio, created_by: userId });
    return this.get(id);
  }

  /**
   * Corregir una campaña.
   *
   * **Una campaña ya enviada no se edita** (409): lo que dice esa fila es lo
   * que la gente recibió, y reescribirla deja el panel contando una campaña que
   * nadie leyó. Es la misma razón por la que un contrato emitido no se
   * reescribe al reprogramar una entrega.
   */
  async update(id, data) {
    const campaña = await db('email_campaigns').where({ id }).first();
    if (!campaña) throw new Error('No se encontró la campaña.');
    if (campaña.status !== CAMPAIGN_STATUS.DRAFT) {
      const error = new Error('Esta campaña ya se envió: lo que dice es lo que la gente recibió.');
      error.code = 'CAMPAIGN_NOT_DRAFT';
      throw error;
    }
    const limpio = EmailCampaignService.#cleanPayload(data);
    await db('email_campaigns').where({ id }).update({ ...limpio, updated_at: db.fn.now() });
    return this.get(id);
  }

  /**
   * Borrar una campaña.
   *
   * La enviada **no se borra**: es el único registro de que a esas doscientas
   * personas se les escribió, y de él cuelga poder explicar por qué alguien
   * recibió algo. El borrador sí, que todavía no es nada.
   */
  async remove(id) {
    const campaña = await db('email_campaigns').where({ id }).first();
    if (!campaña) throw new Error('No se encontró la campaña.');
    if (campaña.status !== CAMPAIGN_STATUS.DRAFT) {
      const error = new Error('Una campaña ya enviada no se borra: es el registro de a quién se le escribió.');
      error.code = 'CAMPAIGN_NOT_DRAFT';
      throw error;
    }
    await db('email_campaigns').where({ id }).del();
    return { success: true };
  }

  /**
   * Fija la lista de destinatarios de la campaña.
   *
   * Es **foto completa** y no un diff, igual que la disponibilidad del asesor y
   * el banco de closers: la lista se arma marcando y desmarcando gente, y un
   * diff dejaría la puerta abierta a que un destinatario quitado sobreviva
   * porque la pantalla se olvidó de mandarlo — y ese sobreviviente recibe un
   * correo que alguien decidió no mandarle.
   *
   * Lo que llega se vuelve a filtrar acá: el correo de marcador y el dado de
   * baja no entran aunque la pantalla los haya mandado. Lo que no se ofrece
   * entra igual por la API, misma regla que `forProjectView()` en Entregables.
   */
  async setRecipients(id, emails = []) {
    const campaña = await db('email_campaigns').where({ id }).first();
    if (!campaña) throw new Error('No se encontró la campaña.');
    if (campaña.status !== CAMPAIGN_STATUS.DRAFT) {
      const error = new Error('Esta campaña ya se envió: su lista de destinatarios es lo que pasó.');
      error.code = 'CAMPAIGN_NOT_DRAFT';
      throw error;
    }

    const pedidos = [...new Set(emails.map(normalizeEmail).filter(isRealEmail))];
    if (pedidos.length === 0) {
      await db('email_campaign_recipients').where({ campaign_id: id }).del();
      return { recipients: 0, skipped: { optedOut: 0, unknown: 0 } };
    }

    const bajas = new Set(
      await db('email_optouts').whereIn('email', pedidos).pluck('email')
    );

    /*
     * El nombre y los datos de los marcadores salen de la ficha, buscada por
     * correo. Se busca **sin** el filtro de visibilidad y es correcto: lo que
     * ese filtro decide es a quién se le puede ESCRIBIR —y eso ya lo decidió la
     * pantalla de la que salieron estos correos—, mientras que acá lo único que
     * se hace es averiguar cómo se llama una dirección que ya está elegida. Con
     * el filtro puesto, el correo elegido desde la lista de clientes del portal
     * entraría sin nombre y el saludo saldría vacío.
     */
    const [fichasLead, fichasCliente] = await Promise.all([
      db('leads').whereIn(db.raw('LOWER(email)'), pedidos)
        .select('id', 'full_name', 'email', 'university', 'field_of_study')
        .orderBy('id', 'asc'),
      db('client_accounts').whereIn(db.raw('LOWER(email)'), pedidos)
        .select('id', 'name', 'email')
    ]);

    const porCorreo = new Map();
    // El lead primero: trae universidad y carrera, que la cuenta del portal no
    // tiene. Entre dos fichas del mismo correo gana la de id más bajo —acá no
    // se decide cuál es "el lead de verdad" (eso es `esMejorLead()`, que
    // necesita el status y las etapas ganadoras), solo de dónde sacar el
    // nombre para un saludo.
    for (const fila of fichasLead) {
      const clave = normalizeEmail(fila.email);
      if (!porCorreo.has(clave)) {
        porCorreo.set(clave, {
          name: fila.full_name,
          source: 'lead',
          lead_id: fila.id,
          university: fila.university,
          field_of_study: fila.field_of_study
        });
      }
    }
    for (const fila of fichasCliente) {
      const clave = normalizeEmail(fila.email);
      if (!porCorreo.has(clave)) {
        porCorreo.set(clave, { name: fila.name, source: 'cliente', lead_id: null });
      }
    }

    let deBaja = 0;
    let sinFicha = 0;
    const filas = [];
    for (const email of pedidos) {
      if (bajas.has(email)) { deBaja += 1; continue; }
      const ficha = porCorreo.get(email);
      /*
       * Un correo que no es de ninguna ficha **no se guarda**. "Los correos
       * registrados" son los de las fichas: una dirección que no está en
       * ninguna llegó por un camino que esta pantalla no ofrece, y mandarle
       * algo sería escribirle a alguien de quien el panel no sabe nada — ni
       * cómo se llama, ni si pidió que no le escriban. Se informa como
       * salteado, no se traga en silencio.
       */
      if (!ficha) { sinFicha += 1; continue; }
      filas.push({
        campaign_id: id,
        email,
        name: ficha.name || null,
        source: ficha.source,
        lead_id: ficha.lead_id
      });
    }

    /*
     * Se borra y se vuelve a escribir en una transacción: a mitad de camino la
     * campaña quedaría con media lista, y el que apriete «Enviar» en ese
     * instante le escribe a la mitad de la gente sin enterarse.
     */
    await db.transaction(async (trx) => {
      await trx('email_campaign_recipients').where({ campaign_id: id }).del();
      if (filas.length > 0) await trx('email_campaign_recipients').insert(filas);
    });

    return { recipients: filas.length, skipped: { optedOut: deBaja, unknown: sinFicha } };
  }

  /* ──────────────────────────── Vista previa ──────────────────────────── */

  /**
   * El correo tal como le va a llegar a UNA persona.
   *
   * Es lo que la pantalla dibuja en el iframe, y sale de `buildMarketingEmail()`
   * — la misma función del envío. Si no se pasa un destinatario se usa el
   * primero de la lista de la campaña; sin lista, uno de ejemplo **marcado como
   * tal**: una vista previa con datos inventados que no se anuncia hace creer
   * que los marcadores ya se resolvieron bien contra la base.
   */
  async preview(id, { email = null } = {}) {
    const campaña = await this.get(id);
    if (!campaña) throw new Error('No se encontró la campaña.');

    let destinatario = null;
    let esEjemplo = false;

    if (email) {
      destinatario = campaña.recipients.find((r) => r.email === normalizeEmail(email)) || null;
    }
    if (!destinatario) destinatario = campaña.recipients[0] || null;

    if (destinatario) {
      // La universidad y la carrera no se copian a la fila del destinatario
      // (ahí vive lo que hace falta para mandar), así que para la vista previa
      // se leen de la ficha: es lo que permite ver resuelto `{{universidad}}`.
      if (destinatario.lead_id) {
        const ficha = await db('leads')
          .where({ id: destinatario.lead_id })
          .select('university', 'field_of_study')
          .first();
        destinatario = { ...destinatario, ...(ficha || {}) };
      }
    } else {
      esEjemplo = true;
      destinatario = {
        email: 'ejemplo@correo.com',
        name: 'Nombre Apellido',
        university: 'Universidad de ejemplo',
        field_of_study: 'Carrera de ejemplo'
      };
    }

    const correo = buildMarketingEmail(campaña, destinatario);
    return {
      ...correo,
      sample: esEjemplo,
      recipient: { email: destinatario.email, name: destinatario.name || null }
    };
  }

  /* ─────────────────────────────── Envío ─────────────────────────────── */

  /**
   * Manda una prueba, solo a quien la pide.
   *
   * Va a la dirección de la sesión y **no deja fila de destinatario ni marca la
   * campaña**: es para comprobar la cadena completa —cómo se ve de verdad en
   * Gmail, en Outlook y en el teléfono, que es lo que un iframe no puede
   * contestar— sin gastar el único envío que la campaña tiene. Mismo patrón y
   * mismas razones que los botones de correo de prueba de Entregables y de
   * Proyectos, y que `POST /api/push/test`.
   */
  async sendTest(id, user) {
    const campaña = await this.get(id);
    if (!campaña) throw new Error('No se encontró la campaña.');

    const destino = normalizeEmail(user?.email);
    if (!isRealEmail(destino)) {
      throw new Error('Tu cuenta no tiene un correo al que mandar la prueba.');
    }

    // La prueba se arma contra el PRIMER destinatario de verdad, si lo hay: es
    // la única forma de ver cómo quedaron los marcadores con datos reales. El
    // correo se manda a quien aprieta, pero dice lo que diría el de esa persona.
    const modelo = campaña.recipients[0] || { email: destino, name: user?.name };
    const correo = buildMarketingEmail(campaña, modelo);

    const resultado = await this.emailService.sendMarketingEmail(destino, {
      subject: `[PRUEBA] ${correo.subject}`,
      html: correo.html,
      text: correo.text,
      // Una prueba no lleva cabecera de baja: no es un correo comercial a un
      // cliente, y con ella un clic distraído daría de baja al propio equipo.
      unsubscribeUrl: null
    });
    if (!resultado.success) throw new Error(resultado.error || 'No se pudo mandar la prueba.');
    return { success: true, recipient: destino, basedOn: modelo.email || null };
  }

  /**
   * Manda la campaña.
   *
   * Contesta **antes** de terminar y la tanda sigue de fondo: trescientos
   * correos con la pausa del antispam son varios minutos, y una pantalla
   * esperando esa respuesta se corta sola por tiempo de espera — dejando a
   * quien apretó sin saber si salió algo. El avance se consulta con `get()`,
   * que lee las filas de destinatarios: el estado está en la base y no en la
   * memoria de este proceso, así que un reinicio a mitad de tanda deja dicho
   * hasta dónde llegó en vez de perderlo.
   *
   * **No se puede mandar dos veces.** El estado pasa a `enviando` dentro de una
   * transacción con `forUpdate`, que es lo que hace que dos clics simultáneos
   * —o dos procesos— no arranquen dos tandas: sin eso, la segunda encontraría
   * la campaña todavía en `borrador` y le escribiría a todos otra vez. Es el
   * mismo cuidado que `pickAssignee()` con el reparto de leads.
   */
  async send(id, userId) {
    const pendientes = await db.transaction(async (trx) => {
      const campaña = await trx('email_campaigns').where({ id }).forUpdate().first();
      if (!campaña) throw new Error('No se encontró la campaña.');
      if (campaña.status === CAMPAIGN_STATUS.SENDING) {
        const error = new Error('Esta campaña se está enviando ahora mismo.');
        error.code = 'CAMPAIGN_SENDING';
        throw error;
      }
      if (campaña.status === CAMPAIGN_STATUS.SENT) {
        /*
         * Ya enviada: solo se reintentan los que FALLARON. Volver a mandarle a
         * los que sí recibieron es el duplicado que el único de la tabla evita
         * al armar la lista, entrando por la otra puerta.
         */
        const fallidos = await trx('email_campaign_recipients')
          .where({ campaign_id: id, status: RECIPIENT_STATUS.FAILED })
          .count('id as n').first();
        if (Number(fallidos?.n ?? 0) === 0) {
          const error = new Error('Esta campaña ya se envió. Para mandar otra cosa, creá una campaña nueva.');
          error.code = 'CAMPAIGN_ALREADY_SENT';
          throw error;
        }
      }

      const cuantos = await trx('email_campaign_recipients')
        .where({ campaign_id: id })
        .whereIn('status', [RECIPIENT_STATUS.PENDING, RECIPIENT_STATUS.FAILED])
        .count('id as n').first();
      const total = Number(cuantos?.n ?? 0);
      if (total === 0) {
        const error = new Error('La campaña no tiene a quién mandarle. Elegí los correos primero.');
        error.code = 'CAMPAIGN_EMPTY';
        throw error;
      }

      await trx('email_campaigns').where({ id }).update({
        status: CAMPAIGN_STATUS.SENDING,
        sent_by: userId,
        updated_at: trx.fn.now()
      });
      return total;
    });

    // De fondo, y sin esperarla: la ruta ya tiene lo que la pantalla necesita.
    void this.#runSend(id).catch((error) => {
      console.error(`❌ La tanda de la campaña ${id} se cortó:`, error);
    });

    return { started: true, pending: pendientes };
  }

  /** La tanda: un correo por destinatario, con su pausa. */
  async #runSend(campaignId) {
    if (this.running.has(campaignId)) return;
    this.running.add(campaignId);
    try {
      const campaña = await db('email_campaigns').where({ id: campaignId }).first();
      if (!campaña) return;

      const destinatarios = await db('email_campaign_recipients')
        .where({ campaign_id: campaignId })
        .whereIn('status', [RECIPIENT_STATUS.PENDING, RECIPIENT_STATUS.FAILED])
        .select('id', 'email', 'name', 'lead_id')
        .orderBy('id', 'asc');

      /*
       * Las bajas se vuelven a consultar ACÁ y no solo al armar la lista: entre
       * que se eligieron los destinatarios y que alguien apretó enviar pueden
       * haber pasado días, y una baja que llegó en el medio es justamente la
       * que no hay que pisar. Es la misma razón por la que la reserva de un
       * bloque se comprueba contra la agenda real al confirmar y no se confía
       * en la lista que se ofreció.
       */
      const bajas = new Set(
        destinatarios.length > 0
          ? await db('email_optouts').whereIn('email', destinatarios.map((r) => r.email)).pluck('email')
          : []
      );

      // La universidad y la carrera de los marcadores, en UNA consulta para
      // toda la tanda y no una por correo.
      const leadIds = destinatarios.map((r) => r.lead_id).filter(Boolean);
      const fichas = leadIds.length > 0
        ? await db('leads').whereIn('id', leadIds).select('id', 'university', 'field_of_study')
        : [];
      const porLead = new Map(fichas.map((f) => [f.id, f]));

      for (const fila of destinatarios) {
        if (bajas.has(fila.email)) {
          await db('email_campaign_recipients').where({ id: fila.id }).update({
            status: RECIPIENT_STATUS.FAILED,
            error: 'Se dio de baja antes de que saliera la campaña.'
          });
          continue;
        }

        const ficha = fila.lead_id ? porLead.get(fila.lead_id) : null;
        const correo = buildMarketingEmail(campaña, { ...fila, ...(ficha || {}) });

        let resultado;
        try {
          resultado = await this.emailService.sendMarketingEmail(fila.email, {
            subject: correo.subject,
            html: correo.html,
            text: correo.text,
            unsubscribeUrl: correo.unsubscribeUrl
          });
        } catch (error) {
          resultado = { success: false, error: error.message };
        }

        await db('email_campaign_recipients').where({ id: fila.id }).update({
          status: resultado.success ? RECIPIENT_STATUS.SENT : RECIPIENT_STATUS.FAILED,
          // El fallo de ANTES se borra al reintentar y el nuevo se escribe tal
          // cual: un error viejo al lado de un envío que salió bien es una fila
          // que se contradice sola.
          error: resultado.success ? null : String(resultado.error || 'Error desconocido').slice(0, 500),
          sent_at: resultado.success ? db.fn.now() : null
        });

        if (SEND_GAP_MS > 0) await sleep(SEND_GAP_MS);
      }

      /*
       * La campaña queda `enviado` aunque haya fallidos: la tanda terminó, que
       * es lo que ese estado dice. Dejarla en `enviando` por un rebote la
       * mostraría para siempre como si estuviera corriendo, y los fallidos ya
       * se cuentan aparte y se reintentan con el mismo botón.
       */
      await db('email_campaigns').where({ id: campaignId }).update({
        status: CAMPAIGN_STATUS.SENT,
        sent_at: db.fn.now(),
        updated_at: db.fn.now()
      });
    } finally {
      this.running.delete(campaignId);
    }
  }

  /* ──────────────────────────────── Bajas ──────────────────────────────── */

  /**
   * Da de baja un correo. Es lo que llama el enlace del pie de cada correo.
   *
   * La firma se comprueba acá y no en la ruta porque de ella depende que nadie
   * pueda dar de baja direcciones ajenas recorriendo una lista (ver
   * `unsubscribeToken()`). Es **idempotente**: darse de baja dos veces es la
   * misma baja, y un error en la segunda vuelta le diría a alguien que su baja
   * no se registró cuando sí.
   */
  async unsubscribe({ email, token, campaignId = null }) {
    const direccion = normalizeEmail(email);
    if (!isRealEmail(direccion)) return { success: false, reason: 'invalid' };
    if (!verifyUnsubscribeToken(direccion, token)) return { success: false, reason: 'invalid' };

    const existe = await db('email_optouts').where({ email: direccion }).first();
    if (existe) return { success: true, already: true, email: direccion };

    await db('email_optouts').insert({
      email: direccion,
      campaign_id: campaignId ? Number(campaignId) : null
    });
    return { success: true, already: false, email: direccion };
  }

  /** Las bajas, para que la pantalla pueda decir cuántas hay y de qué campaña. */
  async optOuts({ limit = 200 } = {}) {
    return db('email_optouts')
      .leftJoin('email_campaigns', 'email_campaigns.id', 'email_optouts.campaign_id')
      .select('email_optouts.email', 'email_optouts.created_at', 'email_campaigns.name as campaign_name')
      .orderBy('email_optouts.created_at', 'desc')
      .limit(limit);
  }
}

export { CAMPAIGN_STATUS, RECIPIENT_STATUS };
