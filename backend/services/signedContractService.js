import { db } from '../db/connection.js';
import { DNI_MATCH_KEY_SQL, PHONE_DIGITS_SQL, applyLeadVisibility } from './leadService.js';
import { buildStageResolver, loadFunnelStageIndex } from './funnelStageLabel.js';

/**
 * El contrato **ya firmado** por el cliente: el PDF, el Word o el enlace de
 * Drive que vuelve con la firma.
 *
 * Tiene tabla propia (`signed_contracts`, ver su migración) porque hay
 * contratos firmados que el sistema nunca emitió —se arman por fuera y vuelven
 * escaneados— y porque un lead puede tener más de uno (el contrato y su
 * adenda). Cuelga del LEAD y no del proyecto: se firma antes de que el proyecto
 * exista, y es justamente lo que habilita abrirlo.
 *
 * Tres decisiones que conviene no deshacer:
 *
 * 1. **Un archivo o un enlace, nunca los dos ni ninguno** (`validateSource`).
 *    Las dos formas conviven porque el equipo usa las dos: el escaneo que llega
 *    por WhatsApp se sube, y el que ya vive en la carpeta de Drive del cliente
 *    se enlaza —copiarlo sería tener dos originales y no saber cuál manda—.
 *    Aceptar ambos a la vez es crear ese problema a propósito; aceptar ninguno
 *    es guardar una fila que dice "hay contrato firmado" sin el contrato.
 *
 * 2. **Registrar el firmado marca el contrato emitido como `firmado`** cuando
 *    se lo ata (`contract_id`). No es editar el contrato —su contenido, sus
 *    cláusulas y sus importes quedan intactos—: es anotar un hecho que el
 *    documento recién subido ya prueba. Sin eso, el contrato quedaría en
 *    "borrador" en su pantalla con su copia firmada adjunta en la otra, que es
 *    exactamente el tipo de contradicción que después nadie sabe cuál creer.
 *    Quitar el documento **no** lo devuelve a borrador: se firmó igual, y
 *    borrar la copia no deshace la firma.
 *
 * 3. **El enlace se valida de verdad** (`normalizeExternalUrl`). Lo que se
 *    guarda termina siendo un `href` en la ficha, así que solo entran `http` y
 *    `https`: un `javascript:` pegado ahí se ejecutaría al hacer clic.
 */

/** Lo máximo que entra en la columna `external_url`. */
const MAX_URL = 1000;

/**
 * El enlace, normalizado, o `null` si no vino ninguno. Lanza si vino algo que
 * no es una dirección web.
 *
 * Solo `http`/`https`: ver la decisión 3 del encabezado. Se rechaza también lo
 * que no se puede parsear en vez de guardarlo "por las dudas" — un enlace roto
 * guardado se descubre el día que hace falta el contrato.
 */
export function normalizeExternalUrl(value) {
  const raw = String(value || '').trim();
  if (!raw) return null;
  if (raw.length > MAX_URL) {
    throw Object.assign(new Error('El enlace es demasiado largo.'), { status: 400 });
  }

  let url;
  try {
    url = new URL(raw);
  } catch {
    throw Object.assign(
      new Error('El enlace no parece una dirección válida. Pega la URL completa, empezando por https://'),
      { status: 400 }
    );
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw Object.assign(new Error('El enlace tiene que empezar por http:// o https://'), { status: 400 });
  }
  return url.toString();
}

/**
 * Comprueba que venga exactamente una de las dos formas. Es pura y exportada
 * porque es la regla del módulo y la pantalla la aplica antes de dejar guardar:
 * lo que se ve y lo que el servidor acepta no pueden decir cosas distintas.
 */
export function validateSource({ file = null, externalUrl = null } = {}) {
  if (file && externalUrl) {
    throw Object.assign(
      new Error('Sube el archivo o pega el enlace, no las dos cosas: si no, quedan dos originales y ninguno manda.'),
      { status: 400 }
    );
  }
  if (!file && !externalUrl) {
    throw Object.assign(
      new Error('Falta el documento: sube el PDF o el Word firmado, o pega el enlace de Drive.'),
      { status: 400 }
    );
  }
}

/** Una columna DATE a "YYYY-MM-DD", sin que el paso a UTC le corra el día. */
export function isoDay(value) {
  if (!value) return null;
  if (!(value instanceof Date)) return String(value).slice(0, 10);
  return `${value.getFullYear()}-${String(value.getMonth() + 1).padStart(2, '0')}-${String(value.getDate()).padStart(2, '0')}`;
}

/** Un día de calendario tal como lo escribe un `<input type="date">`, o null. */
const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
const cleanDay = (value) => (DAY_RE.test(String(value || '')) ? String(value) : null);

/**
 * Cómo está guardado este documento. La pantalla necesita distinguirlo para
 * saber si ofrece "Descargar" o "Abrir en Drive", y se deriva en cada lectura
 * en vez de guardarse: es la misma razón por la que no se guarda el `is_locked`
 * de un hito — un dato que ya está en la fila, repetido, es un dato que puede
 * quedar diciendo otra cosa.
 */
export function sourceOf(row) {
  return row?.file_filename ? 'archivo' : 'enlace';
}

/** Cómo se llama el documento en pantalla cuando nadie le puso título. */
export function displayTitle(row) {
  const title = String(row?.title || '').trim();
  if (title) return title;
  return row?.file_original_name || 'Contrato firmado';
}

function present(row) {
  return {
    id: row.id,
    lead_id: row.lead_id,
    contract_id: row.contract_id,
    contract_title: row.contract_title || null,
    title: displayTitle(row),
    source: sourceOf(row),
    file_original_name: row.file_original_name,
    file_mime_type: row.file_mime_type,
    file_size: row.file_size,
    external_url: row.external_url,
    signed_at: isoDay(row.signed_at),
    notes: row.notes,
    uploaded_by_name: row.uploaded_by_name || null,
    created_at: row.created_at
  };
}

/*
 * =====================================================================
 * EL ARCHIVO: todos los contratos firmados, no los de un lead
 * =====================================================================
 *
 * Lo de arriba contesta "¿qué firmó ESTE cliente?", y se lee desde su ficha.
 * El módulo de Contratos Firmados (`/admin/contratos-firmados`) contesta la
 * otra mitad —"¿qué tenemos archivado?" y, sobre todo, "¿falta alguno?"—, que
 * hasta ahora se contestaba abriendo fichas de a una. Es el mismo recurso
 * visto desde otro puesto, así que **no tiene tabla propia**: es
 * `signed_contracts` mirada desde el trabajo de archivar, igual que Cobranzas
 * es `finance_income` mirada desde el trabajo de cobrar.
 *
 * Tres decisiones que conviene no deshacer:
 *
 * 1. **La visibilidad es la del funnel y no una propia.** Reusa
 *    `leadService.visibilityQueryFor()` + `applyLeadVisibility()`, igual que el
 *    Reporte de Leads y el de Setters: el archivo no puede ser una puerta de
 *    atrás a los contratos de los leads que alguien no ve en su tablero.
 *    `scope` viaja en la respuesta para que la pantalla lo explique en vez de
 *    parecer vacía por error.
 *
 * 2. **El archivo dice qué le FALTA.** Una lista de lo que hay no contesta la
 *    pregunta por la que se entra a un archivo. `pending` cuenta las ventas
 *    cerradas sin un solo documento guardado y las **nombra**: un número que
 *    no se puede abrir no se puede perseguir. "Venta cerrada" se pregunta por
 *    el **proyecto abierto** y no por la etapa, que es lo que mueven el bot y
 *    los automatismos — el mismo criterio con el que `isWonLead()` cuenta una
 *    venta en Campañas y con el que `updateLeadStatus()` protege un cierre.
 *
 * 3. **Un recorte se declara.** El rango de fechas se aplica sobre `signed_at`
 *    —la fecha de la FIRMA, que es por la que se busca, y no la del día en que
 *    alguien subió el archivo—, así que deja fuera a los documentos que nadie
 *    fechó. Eso se cuenta y se dice (`summary.sinFechaDeFirma`) en vez de que
 *    desaparezcan en silencio: es la regla de `bridgeContract.js`, "están
 *    todos" y "están todos los que miré" no se pueden escribir igual.
 */

/** Cuántos documentos por página. Es una pantalla de lectura, no un tablero. */
export const DEFAULT_PAGE_SIZE = 25;
export const MAX_PAGE_SIZE = 100;

/**
 * Cuántas ventas sin contrato archivado se nombran. El conteo va completo; lo
 * que se recorta es la lista, y el recorte viaja dicho (`truncated`) por la
 * misma razón que el resto: una lista corta y un trabajo terminado no se
 * pueden ver igual.
 */
export const PENDING_LIMIT = 100;

/** Las dos formas en que un documento está guardado (ver `sourceOf()`). */
const SOURCES = new Set(['archivo', 'enlace']);
/** Si el documento está atado a un contrato emitido por el sistema, o no. */
const TIES = new Set(['atado', 'suelto']);

/**
 * Deja los parámetros de la URL en algo con lo que se pueda consultar.
 *
 * Es pura y exportada porque es el contrato de la pantalla con el archivo: lo
 * normalizado vuelve en la respuesta (`filters`), así que lo que se ve aplicado
 * es exactamente lo que se aplicó. Lo que no es uno de los códigos posibles
 * vuelve como "sin filtro" en vez de llegar a la consulta como texto suelto.
 */
export function normalizeArchiveFilters(query = {}) {
  const day = (value) => (DAY_RE.test(String(value || '')) ? String(value) : null);
  const page = Math.max(1, Number.parseInt(query.page, 10) || 1);
  const pageSize = Math.min(
    MAX_PAGE_SIZE,
    Math.max(1, Number.parseInt(query.pageSize, 10) || DEFAULT_PAGE_SIZE)
  );

  let from = day(query.from);
  let to = day(query.to);
  // Un rango al revés no devuelve nada y eso se lee como "la pantalla está
  // rota": si las fechas vinieron invertidas, se usan como rango igual.
  if (from && to && from > to) [from, to] = [to, from];

  const source = String(query.source || '');
  const tie = String(query.tie || '');

  return {
    search: String(query.search || '').trim().slice(0, 120),
    source: SOURCES.has(source) ? source : null,
    tie: TIES.has(tie) ? tie : null,
    from,
    to,
    page,
    pageSize
  };
}

/**
 * El filtro de texto del archivo.
 *
 * Una consulta de **puros dígitos** mira solo el teléfono, el documento de
 * identidad y el id del lead, y los dos primeros **sin separadores**: es la
 * misma regla del Reporte de Leads y de los dos tableros, y viene del mismo
 * caso real — el mismo número está escrito distinto según la puerta por la que
 * entró el lead ("51982768859" por el bot, "+51 982 768 859" por el formulario
 * de Meta), así que un LIKE sobre la columna cruda no lo encuentra porque los
 * espacios caen justo en medio de lo que se buscó.
 *
 * Lo demás se busca por el nombre del cliente y por cómo se llama el documento
 * —su título, el nombre del archivo que se subió y la nota—, que es lo que
 * alguien recuerda de un contrato que está buscando.
 */
export function applyArchiveSearch(query, search) {
  const texto = String(search || '').trim();
  if (!texto) return query;

  const digits = texto.replace(/\D/g, '');
  const soloNumeros = digits.length > 0 && digits === texto.replace(/\s/g, '');

  if (soloNumeros) {
    return query.where(function () {
      this.whereRaw(`${PHONE_DIGITS_SQL} LIKE ?`, [`%${digits}%`])
        .orWhereRaw(`${DNI_MATCH_KEY_SQL} LIKE ?`, [`%${digits}%`])
        // El id es cómo se nombra un lead entre pantallas ("el #412").
        .orWhere('leads.id', Number(digits));
    });
  }

  const like = `%${texto}%`;
  return query.where(function () {
    this.where('leads.full_name', 'like', like)
      .orWhere('sc.title', 'like', like)
      .orWhere('sc.file_original_name', 'like', like)
      .orWhere('sc.notes', 'like', like);
  });
}

/**
 * Dónde se descarga el archivo de un documento, o `null` si está guardado como
 * enlace.
 *
 * La arma el servidor y no la pantalla por lo mismo que `src/leadDeepLink.js`
 * arma el enlace al tablero: la ruta cuelga del LEAD —para que el id del lead
 * viaje en la URL y se pueda comprobar que el documento sea de ESE lead— y esa
 * forma la conoce este módulo. Escrita a mano en la vista, el día que la ruta
 * cambie el botón sigue existiendo y simplemente deja de bajar nada, que es un
 * fallo que nadie reporta.
 */
export function fileUrlFor(row) {
  if (!row?.file_filename) return null;
  return `/api/leads/${row.lead_id}/signed-contracts/${row.id}/file`;
}

/**
 * Una fila del archivo: el documento, más de quién es y en qué etapa está ese
 * cliente.
 *
 * La etapa sale de `buildStageResolver()` —el mismo que usan la bandeja de
 * WhatsApp y el Reporte de Leads— y no de una traducción propia: de ella
 * cuelga a qué tablero manda el enlace de la fila, y una copia diría el
 * tablero equivocado en cuanto alguien renombre una columna.
 */
export function archiveRow(row, stageOf = () => null) {
  return {
    ...present(row),
    contract_status: row.contract_status || null,
    file_url: fileUrlFor(row),
    lead: {
      id: row.lead_id,
      name: row.lead_name || `Lead #${row.lead_id}`,
      phone: row.lead_phone || null,
      assigned_to: row.lead_assigned_name || row.lead_assigned_to || null,
      stage: stageOf({ status: row.lead_status, sales_funnel_at: row.lead_sales_funnel_at })
    }
  };
}

export class SignedContractService {
  /**
   * Recibe `leadService` por constructor —y no lo importa— porque de él sale
   * la visibilidad del archivo (`visibilityQueryFor()`), que es la MISMA del
   * funnel: cada quien ve los contratos de sus leads. Es el mismo patrón del
   * Reporte de Leads y del de Setters.
   */
  constructor({ leadService = null } = {}) {
    this.leads = leadService;
  }

  /** La consulta base, con el nombre de quien subió y el del contrato atado. */
  #query() {
    return db('signed_contracts as sc')
      .leftJoin('users as u', 'u.id', 'sc.uploaded_by')
      .leftJoin('contracts as c', 'c.id', 'sc.contract_id')
      .select('sc.*', 'u.name as uploaded_by_name', 'c.title as contract_title');
  }

  /** Los contratos firmados de un lead, del más nuevo al más viejo. */
  async listByLead(leadId) {
    const rows = await this.#query().where('sc.lead_id', leadId).orderBy('sc.created_at', 'desc');
    return rows.map(present);
  }

  /**
   * Los contratos EMITIDOS de un lead, para poder atar el firmado al que
   * corresponde.
   *
   * Viaja deliberadamente corto —id, título, estado y fecha— y **sin importes**:
   * esto se lee desde la ficha del lead, que es `leads.view`, y el dinero del
   * contrato es de quien tiene el permiso del dinero. Es la misma regla de
   * "en Proyectos no se muestran importes".
   */
  async listContractOptions(leadId) {
    const rows = await db('contracts')
      .where({ lead_id: leadId })
      .orderBy('created_at', 'desc')
      .select('id', 'title', 'status', 'contract_date');
    return rows.map((row) => ({
      id: row.id,
      title: row.title,
      status: row.status,
      contract_date: isoDay(row.contract_date)
    }));
  }

  /** El documento con ese id, o nada. */
  async getById(id) {
    const row = await db('signed_contracts').where({ id }).first();
    return row || null;
  }

  /**
   * Registra un contrato firmado.
   *
   * `contractId` solo se acepta si ese contrato es de ESTE lead: si no, atar el
   * documento del cliente A al contrato del cliente B sería un formulario
   * manipulado de distancia, y además marcaría como firmado un contrato ajeno.
   */
  async create(leadId, {
    title = null,
    contractId = null,
    externalUrl = null,
    signedAt = null,
    notes = null,
    file = null,
    uploadedBy = null
  } = {}) {
    const url = normalizeExternalUrl(externalUrl);
    validateSource({ file, externalUrl: url });

    let contrato = null;
    if (contractId) {
      contrato = await db('contracts').where({ id: contractId }).first();
      if (!contrato || Number(contrato.lead_id) !== Number(leadId)) {
        throw Object.assign(
          new Error('Ese contrato no es de este lead.'),
          { status: 400 }
        );
      }
    }

    const [id] = await db('signed_contracts').insert({
      lead_id: leadId,
      contract_id: contrato ? contrato.id : null,
      title: String(title || '').trim().slice(0, 200) || null,
      file_filename: file?.filename || null,
      file_original_name: file?.originalname || null,
      file_mime_type: file?.mimetype || null,
      file_size: file?.size || null,
      external_url: url,
      signed_at: cleanDay(signedAt),
      notes: String(notes || '').trim().slice(0, 500) || null,
      uploaded_by: uploadedBy
    });

    // Ver la decisión 2 del encabezado: el contrato emitido queda `firmado`.
    if (contrato && contrato.status !== 'firmado') {
      await db('contracts').where({ id: contrato.id }).update({ status: 'firmado' });
    }

    return present(await this.#query().where('sc.id', id).first());
  }

  /**
   * Borra el registro y devuelve la fila que borró, para que la ruta pueda
   * quitar también el archivo del disco. El contrato emitido NO vuelve a
   * borrador (ver la decisión 2).
   */
  async remove(id) {
    const row = await this.getById(id);
    if (!row) return null;
    await db('signed_contracts').where({ id }).del();
    return row;
  }

  /*
   * ===================================================================
   * EL ARCHIVO (módulo de Contratos Firmados) — ver el encabezado
   * ===================================================================
   */

  /**
   * Los documentos que el filtro elige, sin selects ni orden: es la MISMA
   * consulta que cuenta el total, la que trae la página y la que resume, así
   * que las tres no pueden terminar mirando conjuntos distintos.
   *
   * `ignoreDates` existe para una sola pregunta —cuántos documentos deja fuera
   * el rango de fechas por no tener fecha de firma— y se contesta sobre este
   * mismo conjunto en vez de con una consulta aparte, que es como se llega a
   * que dos cifras de la misma pantalla cuenten universos distintos.
   */
  #matching(filters, visibility, { ignoreDates = false } = {}) {
    const query = applyLeadVisibility(
      // INNER y no LEFT: `lead_id` es NOT NULL y está en CASCADE, así que un
      // documento sin lead no existe. Con LEFT, además, la visibilidad no
      // podría acotar nada.
      db('signed_contracts as sc').innerJoin('leads', 'leads.id', 'sc.lead_id'),
      visibility
    );

    if (filters.source === 'archivo') query.whereNotNull('sc.file_filename');
    if (filters.source === 'enlace') query.whereNull('sc.file_filename');
    if (filters.tie === 'atado') query.whereNotNull('sc.contract_id');
    if (filters.tie === 'suelto') query.whereNull('sc.contract_id');

    if (!ignoreDates) {
      if (filters.from) query.where('sc.signed_at', '>=', filters.from);
      if (filters.to) query.where('sc.signed_at', '<=', filters.to);
    }

    if (filters.search) applyArchiveSearch(query, filters.search);

    return query;
  }

  /**
   * Las ventas cerradas sin un solo contrato firmado archivado.
   *
   * "Venta cerrada" es el **proyecto abierto** y no la etapa: la etapa la
   * mueven el bot, los automatismos y cualquiera que arrastre una tarjeta,
   * mientras que el proyecto solo nace al ganar. Es el mismo criterio con el
   * que `isWonLead()` cuenta una venta en Campañas.
   *
   * Se agrupa por lead porque un cliente puede tener más de un proyecto y la
   * pregunta es por el cliente, no por el proyecto: sin el `groupBy` la misma
   * venta aparecería dos veces y el conteo diría que falta el doble.
   */
  #pendingQuery(visibility) {
    return applyLeadVisibility(
      db('leads').innerJoin('projects as p', 'p.lead_id', 'leads.id'),
      visibility
    ).whereNotExists(function () {
      this.select(db.raw('1')).from('signed_contracts as sc').whereRaw('sc.lead_id = leads.id');
    });
  }

  async #pending(visibility) {
    const [{ total = 0 } = {}] = await this.#pendingQuery(visibility)
      .countDistinct({ total: 'leads.id' });

    const rows = await this.#pendingQuery(visibility)
      .select('leads.id', 'leads.full_name', 'leads.status', 'leads.sales_funnel_at')
      // El cierre es el alta del proyecto; con varios, el primero es cuándo
      // este cliente se volvió una venta que debería tener contrato.
      .min({ closed_at: 'p.created_at' })
      .groupBy('leads.id', 'leads.full_name', 'leads.status', 'leads.sales_funnel_at')
      .orderBy('closed_at', 'desc')
      .limit(PENDING_LIMIT);

    return { total: Number(total) || 0, rows };
  }

  /**
   * Una página del archivo: los documentos, el resumen de lo filtrado y las
   * ventas a las que les falta su contrato.
   *
   * Va todo en la misma respuesta porque es una sola pantalla: pedirlo aparte
   * serían tres llamadas para dibujarla, y la mitad de las cifras podría
   * quedar mirando un conjunto distinto del que se está listando.
   */
  async archive(user, query = {}) {
    const filters = normalizeArchiveFilters(query);
    const visibility = await this.leads.visibilityQueryFor(user);

    const index = await loadFunnelStageIndex();
    const stageOf = buildStageResolver(index);

    const [resumen = {}] = await this.#matching(filters, visibility).select(
      db.raw('COUNT(*) as total'),
      db.raw('SUM(CASE WHEN sc.file_filename IS NOT NULL THEN 1 ELSE 0 END) as archivos'),
      db.raw('SUM(CASE WHEN sc.contract_id IS NOT NULL THEN 1 ELSE 0 END) as atados'),
      db.raw('COUNT(DISTINCT sc.lead_id) as clientes')
    );

    const total = Number(resumen.total) || 0;
    const archivos = Number(resumen.archivos) || 0;
    const atados = Number(resumen.atados) || 0;

    /*
     * Cuántos documentos esconde el rango de fechas por no tener fecha de
     * firma. Solo se pregunta cuando hay rango: sin él no hay nada escondido,
     * y es una consulta que no tiene por qué pagar quien no filtra.
     */
    let sinFechaDeFirma = 0;
    if (filters.from || filters.to) {
      const [{ fuera = 0 } = {}] = await this.#matching(filters, visibility, { ignoreDates: true })
        .whereNull('sc.signed_at')
        .count({ fuera: 'sc.id' });
      sinFechaDeFirma = Number(fuera) || 0;
    }

    const rows = await this.#matching(filters, visibility)
      .leftJoin('users as u', 'u.id', 'sc.uploaded_by')
      .leftJoin('contracts as c', 'c.id', 'sc.contract_id')
      .leftJoin('users as asesor', 'asesor.id', 'leads.assigned_user_id')
      .select(
        'sc.*',
        'u.name as uploaded_by_name',
        'c.title as contract_title',
        'c.status as contract_status',
        'leads.full_name as lead_name',
        'leads.phone as lead_phone',
        'leads.status as lead_status',
        'leads.sales_funnel_at as lead_sales_funnel_at',
        'leads.assigned_to as lead_assigned_to',
        'asesor.name as lead_assigned_name'
      )
      /*
       * Por fecha de firma y, dentro del mismo día, por el orden en que se
       * subieron. `signed_at` es nulo en los que nadie fechó: van al final y
       * no al principio (en MySQL un NULL ordena primero), porque arriba están
       * los documentos de los que SÍ se sabe cuándo se firmaron.
       */
      .orderByRaw('sc.signed_at IS NULL ASC')
      .orderBy('sc.signed_at', 'desc')
      .orderBy('sc.created_at', 'desc')
      .limit(filters.pageSize)
      .offset((filters.page - 1) * filters.pageSize);

    const pending = await this.#pending(visibility);

    return {
      documents: rows.map((row) => archiveRow(row, stageOf)),
      total,
      page: filters.page,
      pageSize: filters.pageSize,
      filters,
      scope: visibility.scope,
      summary: {
        total,
        archivos,
        enlaces: total - archivos,
        atados,
        sueltos: total - atados,
        clientes: Number(resumen.clientes) || 0,
        sinFechaDeFirma
      },
      pending: {
        total: pending.total,
        truncated: pending.total > pending.rows.length,
        limit: PENDING_LIMIT,
        leads: pending.rows.map((row) => ({
          id: row.id,
          name: row.full_name || `Lead #${row.id}`,
          closed_at: row.closed_at,
          stage: stageOf({ status: row.status, sales_funnel_at: row.sales_funnel_at })
        }))
      }
    };
  }
}
