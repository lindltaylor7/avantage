import ExcelJS from 'exceljs';
import { levelLabel } from './smartPlusLevel.js';
import { LOSS_STAGE_LABELS } from './lossStage.js';
import { lossReasonLabel } from './lossReason.js';
import { MEETING_QUALITY_LABELS } from './meetingQuality.js';
import {
  LEAD_MESSAGES_SCHEMA_VERSION,
  MESSAGES_IN_BOOK_LIMIT,
  MAX_CELL_CHARS,
  MESSAGE_TRAIL_FLOOR,
  splitForCells
} from './leadMessageTrail.js';

/**
 * Exporta el rendimiento de campañas a un libro de Excel (.xlsx) con una hoja
 * por nivel de la jerarquía de Meta, del detalle al agregado:
 *
 *   - "Atribución anuncio → venta" : la hoja con la que se abre el libro. Una
 *                   fila por combinación campaña > conjunto > anuncio, que
 *                   cruza lo que costó ese anuncio en Meta con lo que pasó
 *                   después en el CRM (leads, en qué etapa están, ventas
 *                   cerradas y dinero cobrado), ordenada de mayor a menor
 *                   ingreso para que los anuncios ganadores queden arriba y
 *                   los que sólo queman presupuesto, abajo.
 *
 *   - "Ruta de leads" : una fila por lead —atribuido o no—, con por dónde
 *                   entró (plataforma, canal, campaña, conjunto, anuncio,
 *                   titular y los ids de cada nivel), cuánto tardó Avan en
 *                   responderle, si se calificó o agendó, y en qué columna del
 *                   Kanban está hoy. Es el detalle que hay detrás de los
 *                   conteos de la hoja de atribución: ahí se ve que un anuncio
 *                   trajo 7 leads, y acá quiénes son y dónde quedaron. Es
 *                   además la hoja que marketing importa a su planilla, así
 *                   que sus encabezados son un contrato: el importador busca
 *                   las columnas por su nombre y renombrar una la deja fuera
 *                   del reporte sin que nada falle a la vista.
 *
 *   - "Anuncios"  : una fila por anuncio con **las mismas columnas y en el
 *                   mismo orden** que exporta el Administrador de anuncios de
 *                   Meta, para que el archivo se pueda comparar o pegar sobre
 *                   un informe descargado de ahí. Al final se añaden la
 *                   campaña y el conjunto, que Meta no incluye en ese informe
 *                   pero hacen falta al juntar varias campañas en una hoja.
 *   - "Conjuntos de anuncios" : una fila por conjunto, con el presupuesto y el
 *                   objetivo de optimización —que viven en este nivel, no en
 *                   el anuncio— y las mismas métricas del informe.
 *   - "Campañas"  : una fila por campaña, con esas mismas métricas agregadas
 *                   más el funnel real del CRM (conversaciones atribuidas,
 *                   citas, ganados, costos por etapa y ROAS).
 *
 * Los objetos sin entrega salen igual, con las métricas vacías: es lo que hace
 * el propio informe de Meta, y esconderlos daría a entender que no existen.
 *
 * Los datos salen de `campaignService.getPerformance()`, así que la hoja
 * refleja exactamente lo que muestra la vista de Campañas para el mismo rango.
 */

/** Redacción que usa el propio informe de Meta en español para la entrega. */
const DELIVERY_LABELS = {
  ACTIVE: 'activo',
  PAUSED: 'en pausa',
  ADSET_PAUSED: 'conjunto de anuncios en pausa',
  CAMPAIGN_PAUSED: 'campaña en pausa',
  PENDING_REVIEW: 'en revisión',
  IN_PROCESS: 'en proceso',
  PENDING_BILLING_INFO: 'falta información de pago',
  DISAPPROVED: 'rechazado',
  WITH_ISSUES: 'con problemas',
  ARCHIVED: 'archivado',
  DELETED: 'eliminado',
  COMPLETED: 'finalizado'
};

/** Ídem para las tres clasificaciones comparativas. */
const RANKING_LABELS = {
  above_average: 'Por encima del promedio',
  average: 'Promedio',
  below_average_35: 'Por debajo del promedio (35% inferior de los anuncios)',
  below_average_20: 'Por debajo del promedio (20% inferior de los anuncios)',
  below_average_10: 'Por debajo del promedio (10% inferior de los anuncios)',
  unknown: '-'
};

const STATUS_LABELS = { activa: 'Activa', pausada: 'Pausada', finalizada: 'Finalizada' };

const MONEY_FMT = '#,##0.00';
const INT_FMT = '#,##0';
const DEC_FMT = '#,##0.00';
const DATE_FMT = 'dd/mm/yyyy';
const DATETIME_FMT = 'dd/mm/yyyy hh:mm';
/*
 * Con segundos, para la hoja de mensajes. En una conversación con el bot hay
 * varios mensajes en el mismo minuto —el buffer agrupa burbujas— así que sin
 * los segundos el orden de la hoja no se puede comprobar contra el CRM.
 */
const DATETIME_SEC_FMT = 'dd/mm/yyyy hh:mm:ss';
/*
 * Formato de TEXTO para las columnas de identificadores. Los ids de Meta y de
 * TikTok tienen 15 a 17 dígitos: leídos como número, Excel les cambia los
 * últimos dígitos y los muestra en notación científica ("1,20223e+16"), y el
 * cruce contra el Administrador de anuncios deja de cerrar. El valor ya viaja
 * como cadena; esto evita además que el propio Excel lo reinterprete si
 * alguien pega la columna en otra hoja.
 */
const TEXT_FMT = '@';

/*
 * Versión del esquema de la hoja "Ruta de leads".
 *
 * Va como COLUMNA y no solo en una celda al margen: esta hoja es un contrato
 * con marketing y su importador busca las columnas por el nombre del
 * encabezado, así que una fila copiada a otra herramienta tiene que poder
 * decir sola con qué esquema se generó. Sin eso, el día que una columna cambie
 * de significado no hay forma de saber si un archivo viejo se puede comparar
 * con uno nuevo.
 *
 *  1 = hasta el 31/10/2026. El origen se deducía en cada lectura del orden en
 *      que estaban escritas las columnas de atribución, y no se publicaba con
 *      qué evidencia se lo supo.
 *  2 = desde el 01/11/2026. El origen es un sello (`leads.origin_platform`) y
 *      la hoja publica la fuente de la atribución, su confianza, la fecha de
 *      conciliación y la plataforma secundaria. "Cobrado" distingue el cero
 *      del desconocido.
 *  3 = desde el 12/11/2026, tras la auditoría comercial del corte del
 *      10/11/2026. Cuatro columnas cambiaron de significado o dejaron de
 *      mentir por omisión, y por eso sube la versión en vez de sumar campos:
 *        · "Cotizado" se llena para CUALQUIER lead con cotización y no solo
 *          para los ganados (antes, las 63 oportunidades abiertas salían en
 *          cero y el pipeline era invisible);
 *        · lo registrado se parte en "de venta ganada" y "cuota pactada sin
 *          cerrar" —el total sigue estando— porque una sola cifra de
 *          S/ 40.600 se leía como facturación cerrada cuando S/ 25.800 eran
 *          acuerdos sin un solo cobro;
 *        · "Calificado" y "Cita asistida" escriben su tercer estado con
 *          todas las letras ("Sin calificar", "Sin registrar") en vez de
 *          dejar la celda vacía, que es lo que el importador de marketing
 *          leyó como "No" en 450 de 450 filas;
 *        · la primera respuesta sale de la ficha del lead y se publica
 *          además quién contestó y el tiempo de la respuesta humana.
 *
 *   4 — 08/12/2026. **"Calificado" cambió de significado**: decía la marca que
 *        pone una persona (`leads.qualified`), vacía en casi todos los leads,
 *        así que la hoja salía con "Sin calificar" en las 596 filas del corte
 *        mientras la cabecera del Setter Funnel decía 7% — dos preguntas
 *        distintas con el mismo nombre. Ahora dice lo que cuenta el tablero
 *        (`boardQualified()`: el lead salió de la bandeja y nadie lo
 *        descartó), que es con lo que marketing compara contra la pantalla, y
 *        la marca de la persona se publica aparte en "Calificado por una
 *        persona". Las series anteriores a esta fecha NO son comparables en
 *        esa columna, que es exactamente para lo que existe esta versión.
 *        Todo lo demás de esta vuelta son columnas que se agregan y no
 *        hubiera hecho subir el número.
 */
export const LEAD_TRAIL_SCHEMA_VERSION = 4;

/** Cómo se nombra en la hoja cada método de emparejamiento. */
const ATTRIBUTION_METHOD_LABELS = {
  platform_lead_id: 'ID del lead en la plataforma',
  note_marker: 'Marcador en las notas',
  webhook: 'Recepción del webhook',
  phone_match: 'Coincidencia de teléfono',
  manual: 'Cargado a mano'
};

/**
 * Convierte el `YYYY-MM-DD` de Meta a una fecha local. `new Date('2026-09-17')`
 * la interpretaría como UTC y en Perú (UTC-5) retrocedería un día.
 */
function toLocalDate(value) {
  if (!value) return null;
  const [y, m, d] = String(value).slice(0, 10).split('-').map(Number);
  if (!y || !m || !d) return null;
  return new Date(y, m - 1, d);
}

/**
 * Igual que `toLocalDate` pero conservando la hora, para las marcas de tiempo
 * de la ruta de leads (cuándo escribió, cuándo es la cita).
 *
 * Las partes se leen en horario de Lima y con ellas se construye una fecha
 * local: así la celda queda como fecha de verdad —ordenable y filtrable en
 * Excel— y no como texto, y muestra la misma hora que el panel.
 */
function toLocalDateTime(value) {
  if (!value) return null;
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Lima',
    year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', hourCycle: 'h23'
  }).formatToParts(date).reduce((acc, p) => { acc[p.type] = p.value; return acc; }, {});
  return new Date(
    Number(parts.year), Number(parts.month) - 1, Number(parts.day),
    Number(parts.hour), Number(parts.minute)
  );
}

/**
 * Igual que `toLocalDateTime` pero conservando los SEGUNDOS.
 *
 * Hace falta para la hoja de mensajes y no en el resto del libro: ahí cada fila
 * es un mensaje y hay varios por minuto (el buffer del bot agrupa burbujas),
 * así que una marca truncada al minuto deja filas que no se pueden ordenar ni
 * comprobar contra el CRM. Son dos funciones y no una con un parámetro porque
 * el resto del libro tiene que seguir mostrando lo que mostraba.
 */
function toLocalDateTimeSec(value) {
  if (!value) return null;
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Lima',
    year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23'
  }).formatToParts(date).reduce((acc, p) => { acc[p.type] = p.value; return acc; }, {});
  return new Date(
    Number(parts.year), Number(parts.month) - 1, Number(parts.day),
    Number(parts.hour), Number(parts.minute), Number(parts.second)
  );
}

/** Ídem para la entrega ("Entrega de anuncios" en el informe). */
function deliveryLabel(value) {
  if (!value) return '-';
  return DELIVERY_LABELS[value] || String(value).toLowerCase().replace(/_/g, ' ');
}

function budgetTypeLabel(value) {
  if (value === 'diario') return 'Presupuesto diario';
  if (value === 'total') return 'Presupuesto total';
  return '-';
}

function rankingLabel(value) {
  if (!value) return '-';
  return RANKING_LABELS[value] || value;
}

/**
 * Columnas del informe de anuncios de Meta, en su orden exacto. La moneda va
 * en la cabecera igual que en el informe original (`Importe gastado (PEN)`).
 */
function adColumns(currency) {
  return [
    { header: 'Inicio del informe', key: 'reportStart', width: 17, fmt: DATE_FMT },
    { header: 'Fin del informe', key: 'reportStop', width: 17, fmt: DATE_FMT },
    { header: 'Nombre del anuncio', key: 'adName', width: 44 },
    { header: 'Entrega de anuncios', key: 'delivery', width: 20 },
    { header: 'Configuración de atribución', key: 'attributionSetting', width: 24 },
    { header: 'Resultados', key: 'results', width: 12, fmt: INT_FMT },
    { header: 'Indicador de resultado', key: 'resultIndicator', width: 34 },
    { header: 'Alcance', key: 'reach', width: 12, fmt: INT_FMT },
    { header: 'Frecuencia', key: 'frequency', width: 12, fmt: DEC_FMT },
    { header: 'Coste por resultados', key: 'costPerResult', width: 19, fmt: MONEY_FMT },
    { header: 'Presupuesto del conjunto de anuncios', key: 'adsetBudget', width: 32, fmt: MONEY_FMT },
    { header: 'Tipo de presupuesto del conjunto de anuncios', key: 'adsetBudgetType', width: 36 },
    { header: `Importe gastado (${currency})`, key: 'spend', width: 20, fmt: MONEY_FMT },
    { header: 'Fin', key: 'endTime', width: 14, fmt: DATE_FMT },
    { header: 'Clasificación por calidad', key: 'qualityRanking', width: 34 },
    { header: 'Clasificación por tasas de interacción', key: 'engagementRanking', width: 36 },
    { header: 'Clasificación por tasa de conversión', key: 'conversionRanking', width: 36 },
    { header: 'Impresiones', key: 'impressions', width: 13, fmt: INT_FMT },
    { header: `CPM (coste por 1000 impresiones) (${currency})`, key: 'cpm', width: 32, fmt: MONEY_FMT },
    { header: 'Clics en el enlace', key: 'linkClicks', width: 17, fmt: INT_FMT },
    { header: 'shop_clicks', key: 'shopClicks', width: 13, fmt: INT_FMT },
    { header: `CPC (Coste por clic en el enlace) (${currency})`, key: 'costPerLinkClick', width: 32, fmt: MONEY_FMT },
    { header: 'CTR (tasa de clics en el enlace)', key: 'linkCtr', width: 27, fmt: DEC_FMT },
    { header: 'Clics (todos)', key: 'clicks', width: 13, fmt: INT_FMT },
    { header: 'CTR (todos)', key: 'ctr', width: 13, fmt: DEC_FMT },
    { header: `CPC (todos) (${currency})`, key: 'cpc', width: 18, fmt: MONEY_FMT },
    { header: 'Visitas a la página de destino', key: 'landingPageViews', width: 25, fmt: INT_FMT },
    { header: `Coste por visita a la página de destino (${currency})`, key: 'costPerLandingPageView', width: 36, fmt: MONEY_FMT },
    // Meta sólo rellena estas dos cuando la campaña cambió de objetivo a mitad
    // de vuelo, y no las expone por la Marketing API: la columna se mantiene
    // para que el orden calce con el informe original, pero va vacía.
    { header: 'Resultados (iniciales)', key: 'initialResults', width: 19 },
    { header: 'Indicador de resultados (inicial)', key: 'initialResultIndicator', width: 29 },
    // Añadidas al final para no alterar el orden del informe de Meta.
    { header: 'Campaña', key: 'campaignName', width: 34 },
    { header: 'Conjunto de anuncios', key: 'adsetName', width: 32 }
  ];
}

/**
 * Columnas del informe a nivel de conjunto de anuncios. Mismo orden que el de
 * anuncios menos las tres clasificaciones comparativas (sólo existen por
 * anuncio) y más el objetivo de optimización, que es lo que de verdad decide
 * la entrega del conjunto.
 */
function adsetColumns(currency) {
  return [
    { header: 'Inicio del informe', key: 'reportStart', width: 17, fmt: DATE_FMT },
    { header: 'Fin del informe', key: 'reportStop', width: 17, fmt: DATE_FMT },
    { header: 'Nombre del conjunto de anuncios', key: 'adsetName', width: 40 },
    { header: 'Entrega de anuncios', key: 'delivery', width: 20 },
    { header: 'Configuración de atribución', key: 'attributionSetting', width: 24 },
    { header: 'Resultados', key: 'results', width: 12, fmt: INT_FMT },
    { header: 'Indicador de resultado', key: 'resultIndicator', width: 34 },
    { header: 'Alcance', key: 'reach', width: 12, fmt: INT_FMT },
    { header: 'Frecuencia', key: 'frequency', width: 12, fmt: DEC_FMT },
    { header: 'Coste por resultados', key: 'costPerResult', width: 19, fmt: MONEY_FMT },
    { header: 'Presupuesto del conjunto de anuncios', key: 'budget', width: 32, fmt: MONEY_FMT },
    { header: 'Tipo de presupuesto del conjunto de anuncios', key: 'budgetType', width: 36 },
    { header: `Importe gastado (${currency})`, key: 'spend', width: 20, fmt: MONEY_FMT },
    { header: 'Inicio', key: 'startTime', width: 14, fmt: DATE_FMT },
    { header: 'Fin', key: 'endTime', width: 14, fmt: DATE_FMT },
    { header: 'Objetivo de optimización', key: 'optimizationGoal', width: 26 },
    { header: 'Impresiones', key: 'impressions', width: 13, fmt: INT_FMT },
    { header: `CPM (coste por 1000 impresiones) (${currency})`, key: 'cpm', width: 32, fmt: MONEY_FMT },
    { header: 'Clics en el enlace', key: 'linkClicks', width: 17, fmt: INT_FMT },
    { header: 'shop_clicks', key: 'shopClicks', width: 13, fmt: INT_FMT },
    { header: `CPC (Coste por clic en el enlace) (${currency})`, key: 'costPerLinkClick', width: 32, fmt: MONEY_FMT },
    { header: 'CTR (tasa de clics en el enlace)', key: 'linkCtr', width: 27, fmt: DEC_FMT },
    { header: 'Clics (todos)', key: 'clicks', width: 13, fmt: INT_FMT },
    { header: 'CTR (todos)', key: 'ctr', width: 13, fmt: DEC_FMT },
    { header: `CPC (todos) (${currency})`, key: 'cpc', width: 18, fmt: MONEY_FMT },
    { header: 'Visitas a la página de destino', key: 'landingPageViews', width: 25, fmt: INT_FMT },
    { header: `Coste por visita a la página de destino (${currency})`, key: 'costPerLandingPageView', width: 36, fmt: MONEY_FMT },
    { header: 'Anuncios del conjunto', key: 'adCount', width: 20, fmt: INT_FMT },
    { header: 'Campaña', key: 'campaignName', width: 34 }
  ];
}

/**
 * Columnas de la hoja de atribución, en tres bloques: de dónde vino el lead,
 * qué costó traerlo y qué pasó con él dentro del CRM.
 */
function adAttributionColumns(currency) {
  return [
    // ── Bloque A: identificación y origen ──
    { header: 'Campaña', key: 'campaignName', width: 34 },
    /*
     * La plataforma, que faltaba en esta hoja. Los nombres de anuncio se
     * repiten entre conjuntos y entre plataformas —el mismo "WA | BF | ... |
     * 23Nov" vive en Prospección y en Remarketing—, así que una fila
     * identificada solo por su nombre no se puede enlazar con nada: `platform`
     * ya entraba en la clave de agrupación y simplemente no se publicaba.
     */
    { header: 'Plataforma', key: 'platform', width: 13 },
    /*
     * Los ids, como TEXTO. Tienen 15 a 17 dígitos y sin el formato de texto
     * Excel los muestra en notación científica y les cambia los últimos
     * dígitos al abrir el archivo, que es exactamente lo que impide
     * compararlos contra el Administrador de anuncios. Es la misma regla que
     * ya aplicaba la hoja "Ruta de leads" y que acá faltaba.
     */
    { header: 'ID del conjunto de anuncios', key: 'adsetId', width: 22, fmt: TEXT_FMT },
    { header: 'Conjunto de anuncios', key: 'adsetName', width: 36 },
    { header: 'ID del anuncio', key: 'adId', width: 20, fmt: TEXT_FMT },
    { header: 'Anuncio', key: 'adName', width: 44 },
    /*
     * El "ID de origen": el identificador con el que llegó el lead, pelado y
     * sin el prefijo interno `tt:` (ver `bareSourceId`). Es el campo que se
     * compara dígito por dígito contra la plataforma, y puede no ser el id del
     * anuncio —el referral de WhatsApp manda a veces el de la publicación—,
     * así que va al lado y no en su lugar.
     */
    { header: 'ID de origen', key: 'adSourceId', width: 20, fmt: TEXT_FMT },
    // ── Bloque B: inversión y conversión inicial ──
    { header: `Inversión (${currency})`, key: 'spend', width: 17, fmt: MONEY_FMT },
    { header: 'Impresiones', key: 'impressions', width: 13, fmt: INT_FMT },
    { header: 'Clics en el enlace', key: 'linkClicks', width: 17, fmt: INT_FMT },
    { header: 'CTR del enlace (%)', key: 'linkCtr', width: 18, fmt: DEC_FMT },
    { header: 'Leads generados', key: 'leads', width: 16, fmt: INT_FMT },
    { header: `Costo por lead (${currency})`, key: 'costPerLead', width: 22, fmt: MONEY_FMT },
    /*
     * A cuántos de esos leads no les contestó nadie. Va pegado al costo por
     * lead a propósito: un anuncio con el CPL más bajo del libro y un cuarto
     * de sus leads sin una sola respuesta no tiene un problema de anuncio, y
     * leyendo solo el CPL se escala justo lo que hay que atender primero.
     */
    { header: 'Leads sin respuesta', key: 'noFirstResponse', width: 20, fmt: INT_FMT },
    // ── Bloque C: calidad y ventas según el CRM ──
    // Los cinco desenlaces, separados. Agendada y asistida eran una sola
    // columna, así que el anuncio que trae gente que agenda y no aparece se
    // leía igual que el que trae gente que se presenta — y es la diferencia
    // entre un público bueno y uno que hay que dejar de comprar.
    { header: 'Citas agendadas', key: 'appointments', width: 16, fmt: INT_FMT },
    { header: 'Citas asistidas', key: 'attended', width: 16, fmt: INT_FMT },
    { header: 'Leads en cotización', key: 'quotation', width: 19, fmt: INT_FMT },
    { header: 'Leads en seguimiento', key: 'followUp', width: 20, fmt: INT_FMT },
    { header: 'Leads descartados', key: 'discarded', width: 18, fmt: INT_FMT },
    { header: 'Ventas cerradas', key: 'won', width: 16, fmt: INT_FMT },
    // Cerrada no es cobrada: "cobrado" es lo verificado en Finanzas, que es el
    // hecho más difícil de discutir del funnel.
    { header: 'Leads cobrados', key: 'collected', width: 16, fmt: INT_FMT },
    /*
     * Las CUATRO cifras de dinero del anuncio, separadas. Antes eran dos
     * —cobrado y "registrado"— y la segunda mezclaba ventas ganadas con
     * acuerdos sin cerrar, así que un anuncio con S/ 9.700 "registrados" y
     * cero ventas se leía como un anuncio que vendió. El valor cotizado es el
     * pipeline abierto, que hasta ahora no figuraba en ninguna hoja.
     */
    { header: 'Leads con cotización', key: 'quoted', width: 20, fmt: INT_FMT },
    { header: `Valor cotizado (${currency})`, key: 'quotedValue', width: 22, fmt: MONEY_FMT },
    { header: `Registrado de ventas ganadas (${currency})`, key: 'wonRevenue', width: 30, fmt: MONEY_FMT },
    { header: `Cuota pactada sin cerrar (${currency})`, key: 'pactedRevenue', width: 28, fmt: MONEY_FMT },
    { header: `Ingreso cobrado (${currency})`, key: 'revenue', width: 23, fmt: MONEY_FMT },
    { header: `Ingreso registrado, incl. cuotas por cobrar (${currency})`, key: 'billedRevenue', width: 33, fmt: MONEY_FMT },
    /*
     * Sobre lo COBRADO y verificado. Con el valor cotizado ahora completo, un
     * ROAS calculado sobre cotizaciones le daría el mejor retorno del libro al
     * anuncio que solo genera propuestas que nunca cierran.
     */
    { header: 'ROAS real (CRM, sobre cobrado)', key: 'roas', width: 26, fmt: DEC_FMT },
    /*
     * Cuántos de estos contactos no tienen ficha en el CRM: su dinero no es
     * cero, es desconocido. Sin el conteo, las columnas de plata de esta fila
     * se leen como completas cuando pueden no estarlo.
     */
    { header: 'Contactos sin ficha en el CRM', key: 'sinFicha', width: 26, fmt: INT_FMT },
    /*
     * Leads cuya PIEZA creativa no se conoce (Smart+ reporta el gasto al
     * anuncio padre). Dice que el costo de esta fila es del padre y no de una
     * creatividad concreta, en vez de dejar creer que mide un video.
     */
    { header: 'Leads con pieza desconocida', key: 'piezaDesconocida', width: 26, fmt: INT_FMT },
    /*
     * ── Columnas agregadas el 26/11/2026, al final y sin tocar las de arriba ──
     *
     * Van al final a propósito: el importador de marketing busca las columnas
     * por el nombre del encabezado, así que agregar en medio no rompe nada,
     * pero renombrar o reordenar lo que ya lee sí — y una columna que deja de
     * llegar se lee como un cero.
     *
     * Las tres mitades de "Leads descartados", que sumaba dos cosas que se
     * arreglan al revés: el contacto que nunca llegó a ser una oportunidad y
     * el cliente real que no compró. La suma de las tres es la columna de
     * arriba, así que se puede comprobar en la misma fila. Ver `lossStage.js`.
     */
    { header: 'Descartados sin respuesta', key: 'discardedNoResponse', width: 24, fmt: INT_FMT },
    { header: 'Descartados tras contacto', key: 'discardedAfterContact', width: 24, fmt: INT_FMT },
    { header: 'Perdidos en ventas', key: 'lostInSales', width: 19, fmt: INT_FMT },
    /*
     * La banda de viabilidad por anuncio. Se publicaba solo promediada, y un
     * promedio no distingue diez leads mediocres de cinco altos y cinco bajos
     * — que es la diferencia que decide si el anuncio se escala. "Sin
     * viabilidad registrada" va publicado y no omitido: las tres bandas en
     * cero pueden ser un anuncio malo o leads que nadie evaluó.
     */
    { header: 'Viabilidad alta', key: 'viabilityHigh', width: 16, fmt: INT_FMT },
    { header: 'Viabilidad media', key: 'viabilityMid', width: 17, fmt: INT_FMT },
    { header: 'Viabilidad baja', key: 'viabilityLow', width: 16, fmt: INT_FMT },
    { header: 'Sin viabilidad registrada', key: 'viabilityUnset', width: 24, fmt: INT_FMT },
    /*
     * ── Columnas agregadas el 28/11/2026, al final y sin tocar las de arriba ──
     *
     * La CALIDAD de las reuniones que ocurrieron. "Citas asistidas" separó la
     * cita agendada de la que de verdad pasó, que era la fuga grande; esto
     * separa, entre las que pasaron, la reunión con alguien que tiene tema,
     * plazo y presupuesto de la reunión con alguien que entró a preguntar.
     * Contadas juntas, el anuncio (o el video) que trae curiosos se lee tan
     * bien como el que trae clientes, y es la comparación con la que se decide
     * qué se escala.
     *
     * Las cuatro suman "Citas asistidas" y NO "Leads generados", al revés que
     * las bandas de viabilidad: la calidad es de una reunión que ocurrió, no
     * del lead. "Sin calidad registrada" va publicado y no omitido, por lo
     * mismo que "Sin viabilidad registrada": las tres bandas en cero pueden ser
     * un anuncio que trae curiosos o reuniones que nadie calificó.
     *
     * Y el costo por reunión de calidad alta, que es el número con el que se
     * compara un anuncio contra otro. Es un TECHO mientras queden reuniones sin
     * calificar: se divide el gasto entre las altas conocidas, así que una fila
     * con muchas sin registrar lo muestra más caro de lo que es.
     */
    { header: 'Reuniones de calidad alta', key: 'meetingQualityHigh', width: 25, fmt: INT_FMT },
    { header: 'Reuniones de calidad media', key: 'meetingQualityMid', width: 26, fmt: INT_FMT },
    { header: 'Reuniones de calidad baja', key: 'meetingQualityLow', width: 25, fmt: INT_FMT },
    { header: 'Sin calidad registrada', key: 'meetingQualityUnset', width: 23, fmt: INT_FMT },
    { header: `Costo por reunión de calidad alta (${currency})`, key: 'costPerHighQualityMeeting', width: 32, fmt: MONEY_FMT }
  ];
}

function leadTrailColumns(currency) {
  return [
    // ── Quién es ──
    { header: 'Lead', key: 'name', width: 28 },
    { header: 'Teléfono', key: 'phone', width: 16, fmt: TEXT_FMT },
    { header: 'Correo', key: 'email', width: 26 },
    { header: 'Carrera', key: 'career', width: 28 },
    // ── Por dónde llegó ──
    // Por cuál de los dos caminos entró: el formulario instantáneo o el clic
    // en el anuncio que abre WhatsApp. De eso depende qué columnas de esta
    // hoja tienen sentido para esa fila (un formulario no tiene titular del
    // anuncio ni tiempo de primera respuesta de Avan).
    { header: 'Cómo llegó', key: 'origin', width: 14 },
    { header: 'Canal', key: 'channel', width: 16 },
    { header: 'Plataforma', key: 'platform', width: 13 },
    // Facebook o Instagram dentro de Meta: la plataforma es "Meta" en los dos
    // casos, y esto es la red donde la persona vio el anuncio.
    { header: 'Red del anuncio', key: 'network', width: 16 },
    { header: 'Campaña', key: 'campaignName', width: 32 },
    { header: 'ID de campaña', key: 'campaignId', width: 20, fmt: TEXT_FMT },
    { header: 'Conjunto de anuncios', key: 'adsetName', width: 32 },
    { header: 'ID de conjunto', key: 'adsetId', width: 20, fmt: TEXT_FMT },
    { header: 'Anuncio', key: 'adName', width: 38 },
    // El campo con el que se enlaza todo: el id del anuncio, pelado y como
    // texto (ver `bareSourceId` y `TEXT_FMT`).
    { header: 'ID de origen', key: 'adSourceId', width: 20, fmt: TEXT_FMT },
    { header: 'Titular del anuncio', key: 'adHeadline', width: 38 },
    /*
     * La jerarquía de Smart+. Tres ids distintos y no uno: el ANUNCIO compra el
     * presupuesto, la PIEZA es la combinación que armó TikTok y el VIDEO es el
     * archivo subido — un mismo video vive en varias piezas. El nivel dice qué
     * se puede afirmar: con "Anuncio padre (pieza desconocida)", el costo de esa
     * fila es del padre y no de una creatividad concreta.
     */
    { header: 'Nivel de atribución', key: 'attributionLevel', width: 30 },
    { header: 'ID del anuncio padre', key: 'parentAdId', width: 22, fmt: TEXT_FMT },
    { header: 'ID de la pieza creativa', key: 'creativeId', width: 24, fmt: TEXT_FMT },
    { header: 'ID del video', key: 'videoId', width: 22, fmt: TEXT_FMT },
    { header: 'Video', key: 'videoName', width: 32 },
    { header: 'Pieza vigente desde', key: 'creativeValidFrom', width: 20, fmt: DATE_FMT },
    { header: 'Pieza vigente hasta', key: 'creativeValidTo', width: 20, fmt: DATE_FMT },
    { header: 'ID del lead en la plataforma', key: 'platformLeadId', width: 30, fmt: TEXT_FMT },
    // Con qué evidencia se supo todo lo anterior. Sin estas tres la hoja
    // afirma una plataforma y no deja comprobar cómo se llegó a ella.
    { header: 'Fuente de atribución', key: 'attributionMethod', width: 26 },
    { header: 'Confianza de atribución', key: 'attributionConfidence', width: 22 },
    { header: 'Conciliado', key: 'attributionReconciledAt', width: 18, fmt: DATETIME_FMT },
    // La ficha con atribución de más de una plataforma: el origen es el
    // sellado y acá sale lo que llegó después. Es la lista de lo que hay que
    // revisar, y escondida no se revisa.
    { header: 'Plataforma secundaria', key: 'secondaryPlatforms', width: 22 },
    { header: 'Versión del esquema', key: 'schemaVersion', width: 19, fmt: INT_FMT },
    // ── Qué pasó después ──
    // Cuándo entró el lead EN LA PLATAFORMA (`created_time`), que no es
    // cuándo se dio de alta acá: un lead que la conciliación rescató tres
    // días después pertenece al día en que la persona llenó el formulario.
    { header: 'Fecha de ingreso', key: 'enteredAt', width: 18, fmt: DATETIME_FMT },
    { header: 'Primer mensaje', key: 'firstMessageAt', width: 18, fmt: DATETIME_FMT },
    /*
     * La PRIMERA respuesta, venga de donde venga: un mensaje de WhatsApp (lo
     * mande Avan o una persona) o la primera nota de la ficha, que es el único
     * registro que deja una llamada. El encabezado conserva su nombre porque
     * es un contrato con el importador de marketing, pero la cifra ya no sale
     * del primer saliente de la conversación: así deja de quedar vacía para el
     * lead de formulario que nunca escribió por WhatsApp (109 de 450 en el
     * corte del 10/11/2026).
     */
    { header: 'Respuesta de Avan (min)', key: 'firstResponseMinutes', width: 22, fmt: DEC_FMT },
    /*
     * Las dos columnas que convierten esa cifra en algo accionable. "20
     * segundos" puede ser el acuse automático de Avan o un setter escribiendo
     * al instante, y se corrigen distinto: una es una métrica de robot y la
     * otra, de equipo.
     */
    { header: 'Quién respondió primero', key: 'firstResponseBy', width: 24 },
    { header: 'Respuesta humana (min)', key: 'humanFirstResponseMinutes', width: 22, fmt: DEC_FMT },
    // Separa el chat vacío de la pérdida real: Meta cuenta como conversación
    // iniciada cualquier clic que abre el chat.
    { header: 'Solo saludó', key: 'onlyGreeted', width: 12 },
    { header: 'Calificado', key: 'qualified', width: 12 },
    { header: 'Viabilidad', key: 'viability', width: 12, fmt: INT_FMT },
    /*
     * La BANDA, al lado del puntaje. Son dos columnas distintas de la ficha
     * —`overall_viability_score` es el número y `viability_level` el texto— y
     * la banda es la que el equipo usa para filtrar su tablero, así que es la
     * que hay que poder contar. "Sin registrar" se escribe con todas las
     * letras, como "Calificado": la celda vacía la lee el importador como una
     * viabilidad baja, que es el error con el signo cambiado.
     */
    { header: 'Nivel de viabilidad', key: 'viabilityBand', width: 19 },
    { header: 'Cita agendada', key: 'meetingAt', width: 18, fmt: DATETIME_FMT },
    /*
     * El lead está en la etapa "cita agendada" y no hay ninguna reunión con
     * fecha y hora detrás. Es lo que explica la diferencia entre las 43 citas
     * que contaba el resumen y las 36 que tenían fecha en el corte del
     * 10/11/2026: sin esta columna, la resta parece un error del reporte.
     */
    { header: 'Cita sin reunión registrada', key: 'appointmentWithoutMeeting', width: 24 },
    // Tres estados: "Sí", "No" y "Sin registrar" (nadie lo anotó todavía),
    // igual que "Calificado". Un "No" por defecto mostraría como ausencias
    // todas las reuniones viejas, que son casi todas.
    { header: 'Cita asistida', key: 'meetingAttendance', width: 14 },
    /*
     * La CALIDAD de esa reunión, con sus tres bandas y el cuarto estado
     * escrito con todas las letras ("Sin calificar"), igual que "Calificado" y
     * "Cita asistida": en una hoja que viaja a otra herramienta, la celda
     * vacía es una invitación a que el importador la rellene con lo que le
     * parezca — así 450 leads terminaron marcados como descalificados.
     *
     * Y "-" cuando la reunión no ocurrió: no hay nada que calificar, que es
     * distinto de una reunión que ocurrió y nadie calificó. Es la misma
     * convención de las demás columnas de la hoja.
     *
     * Va por lead, además de agregada en la hoja por anuncio, porque es lo que
     * permite cruzarla contra el VIDEO: en Smart+ un mismo anuncio rota varias
     * piezas, así que "qué video trae reuniones buenas" se contesta en esta
     * hoja —que publica "ID del video" y "Video"— y no en la agregada por
     * anuncio, donde un anuncio padre mezcla todas sus piezas.
     */
    { header: 'Calidad de la reunión', key: 'meetingQuality', width: 21 },
    // ── Dónde está hoy ──
    { header: 'Columna del funnel', key: 'funnelColumn', width: 24 },
    { header: 'Etapa comercial', key: 'commercialStage', width: 22 },
    /*
     * En qué PASO se perdió, para los que se perdieron. Es lo que deja cuadrar
     * las tres columnas de descarte de las hojas agregadas contra las filas de
     * esta: el número de arriba y los leads que lo forman tienen que poder ser
     * los mismos. No dice POR QUÉ —ese dato no existe en ninguna columna
     * todavía— y "Descartado tras contacto" afirma solo que una persona lo
     * revisó y lo descartó. Ver `lossStage.js`.
     */
    { header: 'Desenlace de la pérdida', key: 'lossStage', width: 24 },
    /*
     * Y POR QUÉ se perdió. Es la otra mitad de la columna de arriba —aquella
     * dice en qué PASO y esta por qué— y desde el 30/11/2026 sí es un dato: lo
     * marca una persona desde la tarjeta del tablero, de un catálogo cerrado de
     * cuatro motivos (`lossReason.js`). Cerrado a propósito: con texto libre, el
     * mismo motivo se escribe de cinco maneras y no se puede sumar por anuncio,
     * que es justo para lo que marketing lo pide.
     *
     * Tres estados, como el resto de la hoja: el motivo, "Sin registrar"
     * escrito con todas las letras cuando el lead se perdió y nadie lo anotó, y
     * `-` cuando el lead no se perdió y no hay nada que explicar.
     */
    { header: 'Motivo de la pérdida', key: 'lossReason', width: 22 },
    { header: 'Fecha de cierre', key: 'closedAt', width: 18, fmt: DATE_FMT },
    // ── Dinero ──
    /*
     * Lo cotizado a ESTE lead, lo haya ganado o no. Antes solo se llenaba
     * para los ganados, así que las 63 oportunidades abiertas del corte del
     * 10/11/2026 salían todas en cero y el valor del pipeline no se podía
     * consultar en ninguna parte.
     */
    { header: `Cotizado (${currency})`, key: 'quotedValue', width: 18, fmt: MONEY_FMT },
    { header: `Cobrado (${currency})`, key: 'paidRevenue', width: 17, fmt: MONEY_FMT },
    /*
     * Las dos mitades de lo registrado en Finanzas, y después el total. Una
     * venta ganada y un acuerdo que todavía no se cerró son dinero con
     * probabilidades muy distintas, y sumados en una sola celda se leían como
     * facturación: S/ 40.600 que eran S/ 14.800 ganados y S/ 25.800 pactados
     * sin un solo cobro.
     */
    { header: `Registrado de venta ganada (${currency})`, key: 'wonRevenue', width: 28, fmt: MONEY_FMT },
    { header: `Cuota pactada sin cerrar (${currency})`, key: 'pactedRevenue', width: 26, fmt: MONEY_FMT },
    { header: `Registrado, incl. por cobrar (${currency})`, key: 'billedRevenue', width: 30, fmt: MONEY_FMT },
    /*
     * ── Quién es, en detalle ──
     *
     * Las columnas que pidió la dirección el 07/12/2026 para poder cruzar el
     * anuncio contra la persona que trajo: qué anuncios traen egresados de
     * hace años —a los que no se puede atender— y con qué palabras llegan los
     * que sí terminan en cita.
     *
     * Van AL FINAL y `LEAD_TRAIL_SCHEMA_VERSION` **no sube**: son campos que
     * se agregan, no campos que cambian de significado, que es la regla que
     * gobierna esa versión. Al final incluso el id, que es la columna que más
     * se va a usar: el importador de marketing busca por el nombre del
     * encabezado, pero no hay forma de comprobar desde acá que no haya además
     * un lector posicional, y correr 40 columnas para ganar comodidad de
     * lectura es un riesgo que no hace falta correr.
     */
    /*
     * El id de la ficha. Es la ÚNICA columna por la que esta hoja y la de
     * "Mensajes" se pueden cruzar, y hasta ahora `#buildLeadTrail()` lo
     * calculaba y la hoja no lo escribía — el mismo fallo silencioso que
     * tenían "Citas agendadas" y "Leads cobrados": el dato estaba y la celda
     * no. Como texto para que Excel no lo trate como una medida que se puede
     * sumar.
     */
    { header: 'ID del lead', key: 'leadId', width: 12, fmt: TEXT_FMT },
    { header: 'Universidad', key: 'university', width: 32 },
    /*
     * El AÑO de egreso y la EDAD no son columnas del CRM: ni el formulario de
     * Meta ni el de TikTok los preguntan, Avan tampoco, y `academic_status`
     * dice "Egresado" sin decir desde cuándo. Se leen de lo que la persona
     * escribió —"egresé el 2009", "tengo 34 años"— con la mano muy corta:
     * se exige la palabra al lado del número y nunca se infiere (ver
     * `leadProfileFacts.js`). Lo que no se puede leer dice "sin dato", y la
     * hoja de lectura explica de dónde salió cada uno.
     *
     * «Tiene bachiller» sí se deriva de un dato cargado y cerrado
     * (`academic_status`): el bachiller, el titulado y el magíster lo tienen
     * por definición y el estudiante y el egresado no — que es justo lo que
     * significa "egresado" en el Perú.
     */
    { header: 'Año de egreso', key: 'graduationYear', width: 15 },
    { header: 'Tiene bachiller', key: 'hasBachelor', width: 16 },
    { header: 'Edad', key: 'age', width: 9 },
    /*
     * El grado de instrucción ACTUAL (`academic_status`: Estudiante, Egresado,
     * Bachiller, Titulado, Magíster) y, aparte, el nivel del trabajo que busca
     * (`academic_level`: pregrado, maestría…). Son dos columnas y no una
     * porque son dos preguntas: qué ES hoy y qué NECESITA. Es la primera la
     * que contesta "este anuncio trae egresados".
     */
    { header: 'Grado de instrucción', key: 'academicStatus', width: 21 },
    { header: 'Ciclo', key: 'academicCycle', width: 9, fmt: INT_FMT },
    { header: 'Nivel del trabajo', key: 'academicLevel', width: 18 },
    /*
     * Los dos textos libres, en dos columnas. `additional_notes` lo escribe el
     * prospecto en el evaluador, el formulario del anuncio (ahí van las
     * respuestas que no calzaron en ningún campo, ver `extractMetaLeadForm`) o
     * quien carga el lead a mano; la bitácora (`lead_notes`) son los apuntes
     * internos de la setter. Mezclarlos en una celda haría imposible saber si
     * una frase la dijo el contacto o la escribió el equipo, que es la
     * diferencia de la que cuelga poder citarla en un guion.
     */
    { header: 'Notas de la ficha', key: 'additionalNotes', width: 60 },
    { header: 'Notas de la setter', key: 'setterNotes', width: 60 },
    /*
     * Cuántos mensajes escribió el lead. Es con lo que se decide si vale la
     * pena abrir su conversación en la hoja «Mensajes»: un lead con un solo
     * entrante es alguien que saludó y se fue, y en una hoja de 596 filas eso
     * ahorra la mitad de las lecturas.
     */
    { header: 'N.º de mensajes del lead', key: 'inboundMessages', width: 24, fmt: INT_FMT },
    /*
     * La marca que pone una PERSONA, en su propia columna.
     *
     * «Calificado» (más arriba) pasó a decir lo que cuenta el tablero —el lead
     * salió de la bandeja y nadie lo descartó—, porque es el dato con el que
     * marketing compara contra la pantalla. Esta es la otra: el juicio de
     * alguien sobre si el contacto sirve, con sus tres estados. Se publica
     * aparte y no se perdió: es la que mide si el equipo está haciendo ese
     * trabajo, y su vacío es información.
     */
    { header: 'Calificado por una persona', key: 'setterQualified', width: 26 },
    /*
     * ── Verificación de los eventos que el CRM le manda a Meta ──
     *
     * Las tres columnas con las que marketing comprueba la integración lead por
     * lead, sin pedirle a nadie una tabla agregada: con el agregado se sabe que
     * algo falla, con la fila se sabe de qué lead y con qué mensaje de error.
     *
     * El click id va primero porque es la condición de todo lo demás: sin él
     * Meta no sabe de qué anuncio salió la cita y no hay conjunto de datos ni
     * configuración que lo arregle.
     */
    { header: 'Tiene ctwa_clid', key: 'hasCtwaClid', width: 16 },
    { header: 'Eventos enviados a Meta', key: 'metaEvents', width: 42 },
    { header: 'Estado del último envío', key: 'metaLastState', width: 46 }
  ];
}

/**
 * Las columnas de la hoja "Notas de seguimiento", una fila por nota.
 *
 * El id y el teléfono se llaman igual que en "Ruta de leads", que es por donde
 * se cruzan las dos.
 */
function followUpNoteColumns() {
  return [
    { header: 'ID del lead', key: 'leadId', width: 12, fmt: TEXT_FMT },
    { header: 'Lead', key: 'name', width: 30 },
    { header: 'Teléfono', key: 'phone', width: 18, fmt: TEXT_FMT },
    { header: 'Fecha y hora', key: 'at', width: 18, fmt: DATETIME_FMT },
    { header: 'Autor', key: 'author', width: 22 },
    { header: 'Nota', key: 'text', width: 80 },
    { header: 'Columna del funnel', key: 'funnelColumn', width: 24 },
    { header: 'Plataforma', key: 'platform', width: 14 },
    { header: 'Campaña', key: 'campaignName', width: 38 },
    { header: 'Anuncio', key: 'adName', width: 38 }
  ];
}

/**
 * Las columnas de la hoja "Mensajes", una fila por mensaje.
 *
 * El orden es el que pidió la dirección y es el de una conversación leída de
 * corrido: de quién es, cuándo, en qué sentido, quién habló, qué tipo de
 * mensaje era y qué decía. El anuncio va al final porque es un dato de la
 * conversación —se repite en todas sus filas— y no del mensaje.
 */
function leadMessageColumns() {
  return [
    // El mismo id que publica "Ruta de leads": es la única columna por la que
    // las dos hojas se pueden cruzar, y por eso esa hoja también lo publica
    // ahora (antes lo calculaba y no lo escribía).
    { header: 'ID del lead', key: 'leadId', width: 12, fmt: TEXT_FMT },
    // El teléfono de la FICHA, el mismo que publica "Ruta de leads": así las
    // dos hojas se pueden cruzar también por ahí. Como texto, porque un
    // "+51987654321" leído como número pierde el signo y los ceros.
    { header: 'Teléfono', key: 'phone', width: 18, fmt: TEXT_FMT },
    // El mismo "ID de origen" de "Ruta de leads", con el mismo nombre: es el
    // valor que se compara dígito por dígito contra el Administrador de
    // anuncios, y dos nombres para el mismo dato es como se llega a que nadie
    // los cruce.
    { header: 'ID de origen', key: 'adSourceId', width: 22, fmt: TEXT_FMT },
    /*
     * El número del mensaje dentro de la conversación de ese lead. Es lo que
     * permite leer la hoja de corrido y, sobre todo, lo que identifica un
     * mensaje partido en varias filas: un texto que no cabe en una celda de
     * Excel se parte **conservando su número**.
     */
    { header: 'N.º de mensaje', key: 'seq', width: 15, fmt: INT_FMT },
    // Con segundos: en una conversación con el bot hay varios mensajes en el
    // mismo minuto, y sin los segundos el orden de la hoja no se puede
    // comprobar contra el CRM.
    { header: 'Fecha y hora', key: 'at', width: 21, fmt: DATETIME_SEC_FMT },
    { header: 'Dirección', key: 'direction', width: 12 },
    /*
     * Nunca dice "el bot" por descarte: un saliente sin autor es Avan, y el
     * eco de un asesor escribiendo desde la app de WhatsApp Business se
     * distingue por `outbound_via` desde el 08/12/2026 (ver `senderLabel`).
     */
    { header: 'Quién lo envió', key: 'sender', width: 24 },
    { header: 'Tipo', key: 'type', width: 14 },
    { header: 'Texto', key: 'text', width: 90 },
    { header: 'Canal', key: 'channel', width: 20 },
    // La etapa en la que está el lead AL EXPORTAR, no la que tenía cuando
    // escribió: se repite igual en todas sus filas, y es lo que permite leer
    // solo las conversaciones de los descartados sin volver a la otra hoja.
    { header: 'Etapa del lead al exportar', key: 'stage', width: 26 }
  ];
}

/*
 * La plataforma de un lead la resuelve `leadOrigin()` y ya viene escrita como
 * la lee marketing ("Meta", "TikTok", "Orgánico", "Referido", "Otro"). Si
 * llegara vacía se escribe "Otro" y no "Meta": el valor por defecto "Meta" es
 * justo lo que hacía figurar los leads de TikTok como si fueran de Meta.
 */
const PLATFORM_FALLBACK = 'Otro';

/**
 * Un identificador, como texto y sin que nada lo convierta a número en el
 * camino. Los ids de anuncio tienen 15 a 17 dígitos y `Number` les cambia los
 * últimos; la celda lleva además formato de texto (ver `TEXT_FMT`).
 */
/**
 * Los leads que la hoja "Ruta de leads" muestra con el filtro de pantalla
 * aplicado.
 *
 * Vive afuera y en un solo sitio porque lo usan DOS hojas —la ruta y la de
 * mensajes— y tienen que mirar exactamente el mismo conjunto: con una copia en
 * cada una, un filtro de campañas dejaría en la hoja de mensajes conversaciones
 * de leads que la otra hoja no lista, y no habría forma de cruzarlas. Es la
 * misma razón por la que el borrado de una columna del funnel filtra sobre lo
 * que el tablero DIBUJA y no sobre la lista cruda.
 *
 * Se compara por el id interno de la campaña y no por su nombre, porque dos
 * campañas pueden llamarse igual. Los leads sin campaña se conservan: no
 * pertenecen a ninguna, así que ningún filtro por campaña debería hacerlos
 * desaparecer.
 */
function visibleTrail(leadTrail, campaigns, campaignIds) {
  if (!campaignIds || !campaignIds.length) return leadTrail;
  const wanted = new Set(campaigns.map((c) => Number(c.id)));
  return leadTrail.filter((r) => !r.crmCampaignId || wanted.has(Number(r.crmCampaignId)));
}

/**
 * El texto libre de la ficha, listo para una celda.
 *
 * Se recorta con el mismo tope y el mismo aviso que el texto de un mensaje
 * (`truncateText`): el bloque de respuestas de un formulario de anuncio puede
 * traer miles de caracteres y Excel no admite más de 32.767 en una celda —un
 * texto más largo haría que el libro no se pueda abrir, que es peor que
 * recortarlo—. Los saltos de línea se conservan: ahí están separadas las
 * respuestas una por una.
 */
function asNoteText(value) {
  const text = String(value ?? '').trim();
  if (!text) return null;
  /*
   * Si no cabe en una celda se parte y se publica el primer trozo con su
   * marca de continuación: a diferencia de un mensaje —que la hoja «Mensajes»
   * reparte en varias filas con el mismo número—, acá la fila es el LEAD y no
   * se puede duplicar sin descuadrar el conteo de leads de la hoja. El aviso
   * va en la celda, así que nadie lee media nota creyendo que es toda.
   */
  if (text.length <= MAX_CELL_CHARS) return text;

  const aviso = ` [la nota completa tiene ${text.length} caracteres y se puede leer en la ficha del lead]`;
  return `${text.slice(0, MAX_CELL_CHARS - aviso.length)}${aviso}`;
}

/**
 * Los eventos que se le mandaron a Meta por este lead, como los pidió la
 * dirección: «QualifiedLead 07/12 · LeadSubmitted 08/12».
 *
 * Solo los ENVIADOS: la lista contesta "qué llegó". Lo que falló va en la otra
 * columna con su motivo, porque mezclarlos haría leer como enviado un evento
 * que Meta rechazó.
 */
function metaEventsText(events) {
  if (!Array.isArray(events) || !events.length) return null;
  return events
    .map((e) => {
      const fecha = toLocalDateTime(e.at);
      const cuando = fecha
        ? `${String(fecha.getDate()).padStart(2, '0')}/${String(fecha.getMonth() + 1).padStart(2, '0')}`
        : 'sin fecha';
      return `${e.eventName} ${cuando}`;
    })
    .join(' · ');
}

/**
 * Cómo salió el ÚLTIMO intento: `Aceptado`, `Rechazado: <mensaje>` o
 * `No enviado`.
 *
 * El mensaje de Meta viaja tal cual y no traducido: es lo único que dice qué
 * hay que corregir, y una traducción nuestra lo volvería imposible de buscar en
 * su documentación. Un `omitido` no es un rechazo —el lead no tenía atribución
 * de Meta, o la etapa no se reporta— así que se nombra distinto: tratarlo como
 * error mandaría a arreglar algo que está bien.
 */
function metaLastStateText(ultimo) {
  if (!ultimo) return 'No enviado';
  if (ultimo.state === 'enviado') return 'Aceptado';
  if (ultimo.state === 'error') return `Rechazado: ${ultimo.reason || 'sin mensaje de Meta'}`;
  return `No enviado (${ultimo.reason || 'sin motivo registrado'})`;
}

/**
 * La bitácora de la setter de un lead, en una sola celda.
 *
 * Van todas y en orden cronológico, cada una con su fecha y su autor: una
 * bitácora de la que solo se ve el último apunte no dice cómo se llegó ahí. El
 * autor sale de `author_name` —la copia que la tabla guarda a propósito— y no
 * de un join contra `users`, para que la nota siga diciendo quién la escribió
 * aunque esa cuenta ya no exista.
 */
function setterNotesText(notes) {
  if (!Array.isArray(notes) || !notes.length) return null;
  const texto = notes
    .map((n) => {
      const fecha = toLocalDateTime(n.created_at);
      const cuando = fecha
        ? `${String(fecha.getDate()).padStart(2, '0')}/${String(fecha.getMonth() + 1).padStart(2, '0')}/${fecha.getFullYear()}`
        : 'sin fecha';
      return `[${cuando} · ${n.author_name || 'autor no registrado'}] ${String(n.body || '').trim()}`;
    })
    .join('\n');
  return asNoteText(texto);
}

function asText(value) {
  if (value === null || value === undefined) return null;
  const out = String(value).trim();
  return out ? out : null;
}

const round2 = (n) => Math.round(n * 100) / 100;

/**
 * Una fila de la hoja de atribución. `ad` son las métricas de Meta (null si el
 * anuncio ya no figura en la sincronización) y `crm` el funnel atribuido a ese
 * anuncio (null si el anuncio no trajo ni un lead, que es justo el caso que
 * interesa ver para cortar presupuesto).
 */
function adAttributionRow(campaign, ad, crm) {
  const spend = ad?.spend ?? null;
  const leads = crm?.leads || 0;
  const revenue = crm?.paidRevenue || 0;

  return {
    campaignName: campaign.name,
    /*
     * Sin leads atribuidos no se sabe de qué plataforma es la fila: las
     * métricas (`ad`) salen de la sincronización de Meta y por eso ahí se
     * puede afirmar "Meta", pero un anuncio que no trajo a nadie y del que
     * solo hay gasto no tiene de dónde sacarlo. "Sin dato" y no "Meta": el
     * valor por defecto de una plataforma es justo lo que hacía figurar los
     * leads de TikTok como si fueran de Meta.
     */
    platform: crm?.platform || (ad ? 'Meta' : 'sin dato'),
    adsetId: asText(ad?.adsetId || crm?.adsetId) || '-',
    adsetName: ad?.adsetName || crm?.adsetName || '-',
    // Sin anuncio en las métricas se cae al `source_id` del referral: es el
    // identificador con el que llegó el lead y el que permite rastrearlo.
    adId: asText(ad?.adId || crm?.adId || crm?.adSourceId) || '-',
    adName: ad?.adName || crm?.adName || crm?.headline || '-',
    /*
     * El id de origen va aparte del id del anuncio porque no siempre son el
     * mismo: el referral de WhatsApp manda a veces el id de la publicación.
     * `-` es "no corresponde" —una fila de gasto sin un solo lead no tiene
     * origen que publicar— y no un dato faltante.
     */
    adSourceId: asText(crm?.adSourceId) || '-',
    spend,
    impressions: ad?.impressions ?? null,
    linkClicks: ad?.linkClicks ?? null,
    linkCtr: ad?.linkCtr ?? null,
    leads,
    costPerLead: spend > 0 && leads > 0 ? round2(spend / leads) : null,
    noFirstResponse: crm?.noFirstResponse || 0,
    /*
     * Estas TRES estaban DECLARADAS como columnas y nunca se llenaban: la
     * hoja salía con "Citas agendadas", "Citas asistidas" y "Leads cobrados"
     * en blanco en todas las filas, que es peor que no tenerlas — una columna
     * vacía se lee como un cero, y con ella en cero ningún anuncio parecía
     * traer una sola cita. El conteo lo calcula `#breakdownByAd()`; acá solo
     * faltaba copiarlo.
     */
    appointments: crm?.appointments || 0,
    attended: crm?.attended || 0,
    collected: crm?.collected || 0,
    quotation: crm?.quotation || 0,
    followUp: crm?.followUp || 0,
    discarded: crm?.discarded || 0,
    // Las tres mitades del descarte y las cuatro bandas de viabilidad. El
    // conteo lo calcula `#breakdownByAd()`; acá solo se copia — es el mismo
    // olvido que dejó "Citas agendadas" en blanco en todas las filas.
    discardedNoResponse: crm?.discardedNoResponse || 0,
    discardedAfterContact: crm?.discardedAfterContact || 0,
    lostInSales: crm?.lostInSales || 0,
    viabilityHigh: crm?.viabilityHigh || 0,
    viabilityMid: crm?.viabilityMid || 0,
    viabilityLow: crm?.viabilityLow || 0,
    viabilityUnset: crm?.viabilityUnset || 0,
    /*
     * Las cuatro bandas de calidad de las reuniones que ocurrieron. Se COPIAN
     * acá, que es el paso que se olvidó con "Citas agendadas" y las dejó en
     * blanco en todas las filas del libro que se reporta: una columna
     * declarada y sin escribir se lee como un cero.
     */
    meetingQualityHigh: crm?.meetingQualityHigh || 0,
    meetingQualityMid: crm?.meetingQualityMid || 0,
    meetingQualityLow: crm?.meetingQualityLow || 0,
    meetingQualityUnset: crm?.meetingQualityUnset || 0,
    /*
     * El costo por reunión de calidad alta, con el gasto de ESTE anuncio. Es
     * un techo mientras queden reuniones sin calificar, y por eso la columna
     * de al lado las cuenta. Vacío y no cero cuando no hay gasto o no hay
     * ninguna alta: un 0 se leería como "cuesta nada".
     */
    costPerHighQualityMeeting: spend > 0 && (crm?.meetingQualityHigh || 0) > 0
      ? round2(spend / crm.meetingQualityHigh)
      : null,
    won: crm?.won || 0,
    quoted: crm?.quoted || 0,
    quotedValue: crm?.quotedValue || 0,
    wonRevenue: crm?.wonRevenue || 0,
    pactedRevenue: crm?.pactedRevenue || 0,
    revenue,
    billedRevenue: crm?.billedRevenue || 0,
    roas: spend > 0 && revenue > 0 ? round2(revenue / spend) : null,
    sinFicha: crm?.sinFicha || 0,
    piezaDesconocida: crm?.piezaDesconocida || 0
  };
}

/**
 * Ranking de efectividad: primero lo que cerró más dinero, y a igualdad se va
 * bajando por el funnel (ventas, cotizaciones, leads). El último criterio es
 * el gasto en orden descendente, así que entre los anuncios que no produjeron
 * nada sale arriba el que más presupuesto se comió — el primero que conviene
 * apagar.
 */
function byEffectiveness(a, b) {
  return (b.revenue - a.revenue)
    || (b.won - a.won)
    || (b.quotation - a.quotation)
    || (b.leads - a.leads)
    || ((b.spend || 0) - (a.spend || 0));
}

function campaignColumns(currency) {
  return [
    { header: 'Campaña', key: 'name', width: 34 },
    { header: 'Estado', key: 'status', width: 13 },
    { header: 'Plataforma', key: 'platform', width: 13 },
    { header: 'Objetivo', key: 'objective', width: 24 },
    { header: 'Origen', key: 'source', width: 11 },
    { header: 'Inicio', key: 'startDate', width: 13, fmt: DATE_FMT },
    { header: 'Fin', key: 'endDate', width: 13, fmt: DATE_FMT },
    { header: 'Inicio del informe', key: 'reportStart', width: 17, fmt: DATE_FMT },
    { header: 'Fin del informe', key: 'reportStop', width: 17, fmt: DATE_FMT },
    { header: 'Configuración de atribución', key: 'attributionSetting', width: 24 },
    { header: 'Resultados', key: 'metaResults', width: 12, fmt: INT_FMT },
    { header: 'Indicador de resultado', key: 'metaResultIndicator', width: 34 },
    { header: 'Coste por resultados', key: 'metaCostPerResult', width: 19, fmt: MONEY_FMT },
    { header: 'Alcance', key: 'reach', width: 12, fmt: INT_FMT },
    { header: 'Frecuencia', key: 'frequency', width: 12, fmt: DEC_FMT },
    { header: `Importe gastado (${currency})`, key: 'spend', width: 20, fmt: MONEY_FMT },
    { header: 'Impresiones', key: 'impressions', width: 13, fmt: INT_FMT },
    { header: `CPM (${currency})`, key: 'cpm', width: 14, fmt: MONEY_FMT },
    { header: 'Clics en el enlace', key: 'linkClicks', width: 17, fmt: INT_FMT },
    { header: 'shop_clicks', key: 'shopClicks', width: 13, fmt: INT_FMT },
    { header: `CPC del enlace (${currency})`, key: 'costPerLinkClick', width: 22, fmt: MONEY_FMT },
    { header: 'CTR del enlace', key: 'linkCtr', width: 15, fmt: DEC_FMT },
    { header: 'Clics (todos)', key: 'clicks', width: 13, fmt: INT_FMT },
    { header: 'CTR (todos)', key: 'ctr', width: 13, fmt: DEC_FMT },
    { header: `CPC (todos) (${currency})`, key: 'cpc', width: 18, fmt: MONEY_FMT },
    { header: 'Visitas a la página de destino', key: 'landingPageViews', width: 25, fmt: INT_FMT },
    { header: `Coste por visita (${currency})`, key: 'costPerLandingPageView', width: 24, fmt: MONEY_FMT },
    { header: 'Conversaciones (Meta)', key: 'metaMessagingStarted', width: 20, fmt: INT_FMT },
    // ── Funnel real del CRM ──
    { header: 'Conversaciones atribuidas (CRM)', key: 'conversations', width: 27, fmt: INT_FMT },
    /*
     * El tercer nivel de WhatsApp, que faltaba. "Conversaciones (Meta)" es el
     * evento atribuido —cualquier clic que abre el chat—, "Conversaciones
     * atribuidas (CRM)" es la que el CRM reconoce, y esta es la que trajo a una
     * persona que NO estaba. Sin ella el costo por conversación se lee como
     * costo por persona nueva, y un anuncio de retargeting —que por definición
     * le habla a quien ya está en la base— parece tan eficiente como uno que
     * trae gente nueva.
     */
    { header: 'Personas nuevas (CRM)', key: 'newOpportunities', width: 22, fmt: INT_FMT },
    { header: 'Respondidos', key: 'responded', width: 13, fmt: INT_FMT },
    // La otra mitad de "Respondidos", escrita: a cuántos no les contestó
    // nadie. Restarla de las conversaciones obliga a saber que el reporte
    // cuenta los dos universos, y quien no lo sabe lee el funnel atendido.
    { header: 'Sin respuesta', key: 'noFirstResponse', width: 15, fmt: INT_FMT },
    { header: 'Calificados (Avan)', key: 'qualified', width: 18, fmt: INT_FMT },
    /*
     * La calificación COMERCIAL, en sus tres estados. Es otra cosa que la
     * anterior: aquella es el informe de viabilidad que arma Avan y esta es el
     * juicio de una persona sobre si el contacto sirve. Los tres se publican
     * porque un cero en "Sí" puede ser un público malo o un equipo que no está
     * registrando el dato, y se arreglan al revés.
     */
    { header: 'Calificados por el setter', key: 'setterQualified', width: 23, fmt: INT_FMT },
    { header: 'Descalificados por el setter', key: 'setterDisqualified', width: 25, fmt: INT_FMT },
    { header: 'Sin calificar', key: 'setterUnreviewed', width: 15, fmt: INT_FMT },
    { header: 'Citas agendadas', key: 'appointments', width: 16, fmt: INT_FMT },
    // Agendada no es asistida, y la brecha entre las dos es la calidad del
    // público: un anuncio que trae gente que agenda y no aparece se leía
    // igual que uno que trae gente que se presenta.
    { header: 'Citas asistidas', key: 'attended', width: 16, fmt: INT_FMT },
    // Citas que no se pueden ir a buscar en ninguna agenda: la etapa dice
    // "cita agendada" y no hay reunión con fecha y hora.
    { header: 'Citas sin reunión registrada', key: 'appointmentsWithoutMeeting', width: 26, fmt: INT_FMT },
    { header: 'Ganados', key: 'won', width: 11, fmt: INT_FMT },
    { header: 'Perdidos', key: 'lost', width: 11, fmt: INT_FMT },
    { header: 'Tasa de calificación (%)', key: 'qualificationRate', width: 21, fmt: DEC_FMT },
    { header: 'Conversación → cita (%)', key: 'conversationToAppointmentRate', width: 22, fmt: DEC_FMT },
    { header: 'Asistencia a citas (%)', key: 'attendanceRate', width: 20, fmt: DEC_FMT },
    { header: 'Cita agendada → ganado (%)', key: 'appointmentToWonRate', width: 25, fmt: DEC_FMT },
    // El cierre medido sobre las reuniones que de verdad ocurrieron. Va al
    // lado del anterior, no en su lugar: la diferencia es el dato.
    { header: 'Cita asistida → ganado (%)', key: 'attendedToWonRate', width: 25, fmt: DEC_FMT },
    { header: 'Viabilidad promedio (%)', key: 'avgViability', width: 21, fmt: DEC_FMT },
    { header: '1ª respuesta, mediana (min)', key: 'medianFirstResponseMin', width: 25, fmt: DEC_FMT },
    /*
     * El P90 y la mediana humana, al lado de la mediana. Sola, la mediana
     * decía 20 segundos en un corte donde 51 leads esperaron más de una hora:
     * una medida de centro no dice nada de la cola, y la cola es lo que se
     * arregla.
     */
    { header: '1ª respuesta, P90 (min)', key: 'p90FirstResponseMin', width: 22, fmt: DEC_FMT },
    { header: 'Respuesta humana, mediana (min)', key: 'medianHumanResponseMin', width: 28, fmt: DEC_FMT },
    { header: `Costo por conversación (${currency})`, key: 'costPerConversation', width: 28, fmt: MONEY_FMT },
    { header: `Costo por cita agendada (${currency})`, key: 'costPerAppointment', width: 26, fmt: MONEY_FMT },
    { header: `Costo por cita asistida (${currency})`, key: 'costPerAttended', width: 26, fmt: MONEY_FMT },
    { header: `Costo por ganado (${currency})`, key: 'costPerWon', width: 23, fmt: MONEY_FMT },
    // Las cuatro cifras de dinero separadas: cotizado (pipeline), ganado,
    // pactado sin cerrar y cobrado. Ver `adAttributionColumns`.
    { header: 'Leads con cotización', key: 'quotedLeads', width: 20, fmt: INT_FMT },
    { header: `Valor cotizado (${currency})`, key: 'quotedValue', width: 22, fmt: MONEY_FMT },
    { header: `Registrado de ventas ganadas (${currency})`, key: 'wonRevenue', width: 30, fmt: MONEY_FMT },
    { header: `Cuota pactada sin cerrar (${currency})`, key: 'pactedRevenue', width: 28, fmt: MONEY_FMT },
    { header: `Cobrado y verificado (${currency})`, key: 'collectedRevenue', width: 26, fmt: MONEY_FMT },
    { header: 'ROAS (sobre cobrado)', key: 'roas', width: 20, fmt: DEC_FMT },
    // El retorno sobre lo cotizado, nombrado por lo que es. No es ROAS: lo
    // cotizado es una propuesta, no dinero que entró.
    { header: 'Cotizado / gasto', key: 'quotedToSpend', width: 17, fmt: DEC_FMT },
    { header: 'Última sincronización con Meta', key: 'lastSyncedAt', width: 26 },
    /*
     * ── Columnas agregadas el 26/11/2026, al final ──
     * Las tres mitades de "Perdidos" y las cuatro bandas de viabilidad, con la
     * misma definición que en la hoja por anuncio. Acá la suma de las tres
     * mitades es exactamente "Perdidos": en esta hoja la pérdida se cuenta por
     * estado y no por el cajón de prioridad del reporte por anuncio.
     */
    { header: 'Descartados sin respuesta', key: 'discardedNoResponse', width: 24, fmt: INT_FMT },
    { header: 'Descartados tras contacto', key: 'discardedAfterContact', width: 24, fmt: INT_FMT },
    { header: 'Perdidos en ventas', key: 'lostInSales', width: 19, fmt: INT_FMT },
    { header: 'Viabilidad alta', key: 'viabilityHigh', width: 16, fmt: INT_FMT },
    { header: 'Viabilidad media', key: 'viabilityMid', width: 17, fmt: INT_FMT },
    { header: 'Viabilidad baja', key: 'viabilityLow', width: 16, fmt: INT_FMT },
    { header: 'Sin viabilidad registrada', key: 'viabilityUnset', width: 24, fmt: INT_FMT },
    /*
     * ── Columnas agregadas el 28/11/2026, al final ──
     * La calidad de las reuniones que ocurrieron, con la misma definición que
     * en la hoja por anuncio: las cuatro suman "Citas asistidas" y no los
     * leads, porque la calidad es de una reunión que pasó. Y el costo por
     * reunión de calidad alta, que es un techo mientras queden sin calificar.
     */
    { header: 'Reuniones de calidad alta', key: 'meetingQualityHigh', width: 25, fmt: INT_FMT },
    { header: 'Reuniones de calidad media', key: 'meetingQualityMid', width: 26, fmt: INT_FMT },
    { header: 'Reuniones de calidad baja', key: 'meetingQualityLow', width: 25, fmt: INT_FMT },
    { header: 'Sin calidad registrada', key: 'meetingQualityUnset', width: 23, fmt: INT_FMT },
    { header: `Costo por reunión de calidad alta (${currency})`, key: 'costPerHighQualityMeeting', width: 32, fmt: MONEY_FMT }
  ];
}

/** Cabecera en negrita sobre fondo suave, con filtro y paneles congelados. */
function styleSheet(sheet, columns, freezeColumns) {
  sheet.columns = columns.map(({ header, key, width }) => ({ header, key, width }));

  const head = sheet.getRow(1);
  head.font = { bold: true, size: 10 };
  head.alignment = { vertical: 'middle', wrapText: true };
  head.height = 32;
  head.eachCell((cell) => {
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFEDF0E0' } };
    cell.border = { bottom: { style: 'thin', color: { argb: 'FFC4C9AE' } } };
  });

  columns.forEach((col, i) => {
    if (col.fmt) sheet.getColumn(i + 1).numFmt = col.fmt;
  });

  sheet.views = [{ state: 'frozen', xSplit: freezeColumns, ySplit: 1 }];
  sheet.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: columns.length } };
}

export class CampaignExportService {
  /**
   * `leadMessageTrailService` es **opcional**: sin él el libro sale igual, sin
   * la hoja de mensajes. Es lo que permite que el servicio se construya en una
   * prueba con solo el de campañas, y lo que hace que el día que ese servicio
   * falle al cargar el exportable siga saliendo — las cifras de inversión y de
   * venta son lo que este libro tiene que entregar sí o sí, y la conversación
   * es una capa encima (la misma regla que los eventos de Google en el
   * calendario de Entregables).
   */
  constructor({ campaignService, leadMessageTrailService = null, messagesInBookLimit = MESSAGES_IN_BOOK_LIMIT }) {
    this.campaignService = campaignService;
    this.leadMessageTrailService = leadMessageTrailService;
    /*
     * El tope de filas de mensajes que entran en este libro, inyectable.
     *
     * No es una opción para producción —ahí vale la constante— sino lo que
     * permite probar el corte sin armar un libro de 50.001 filas: esa prueba
     * tardaba más y cargaba más memoria que todo el resto de la suite junta, y
     * un test caro es un test que alguien termina salteando.
     */
    this.messagesInBookLimit = messagesInBookLimit;
  }

  /**
   * Arma el libro para el rango pedido. `campaignIds` limita la exportación a
   * las campañas que el usuario tenga filtradas en pantalla; si va vacío se
   * exportan todas.
   *
   * `includeMessages` decide si va la hoja "Mensajes". Lo manda la ruta a
   * partir del permiso `campaigns.messages` y no se decide acá: son
   * conversaciones privadas de clientes, así que quién puede leerlas es una
   * pregunta de la ruta y no del armador del libro. Cuando va en false la hoja
   * no se omite en silencio — la hoja "Cómo leer este libro" lo dice.
   */
  async buildWorkbook({
    from = null,
    to = null,
    campaignIds = null,
    includeMessages = false,
    onlyMessages = false
  } = {}) {
    const report = await this.campaignService.getPerformance({ from, to, includeLeadTrail: true });

    let campaigns = report.campaigns;
    if (campaignIds && campaignIds.length) {
      const wanted = new Set(campaignIds.map(Number));
      campaigns = campaigns.filter((c) => wanted.has(Number(c.id)));
    }

    const currency = campaigns.find((c) => c.currency)?.currency || 'PEN';

    const workbook = new ExcelJS.Workbook();
    workbook.creator = 'Panel Tesis Perú';
    workbook.created = new Date();

    /*
     * Los mensajes se piden ANTES de escribir la hoja de lectura, para que esa
     * hoja pueda publicar el resumen y los avisos de la entrega: cuántos
     * mensajes salieron, cuántas conversaciones no se pudieron enlazar con
     * ninguna ficha y si el piso del alcance recortó algo. Un recorte que solo
     * se nota contando filas no se nota.
     */
    const mensajes = includeMessages
      ? await this.#loadMessages(report.leadTrail || [], campaigns, campaignIds)
      : null;

    /*
     * ¿Los mensajes entran en este libro o van en un archivo aparte?
     *
     * El libro se arma ENTERO en memoria (ExcelJS no escribe en streaming) y
     * esto corre en hosting compartido, así que un historial largo no daría un
     * archivo grande sino un proceso muerto a mitad de la descarga. Pasado el
     * tope salen en `mensajes-AAAA-MM-DD.xlsx`, con el mismo corte, que es lo
     * que pidió la dirección para que el de campañas no pase de 20 MB.
     *
     * El corte es por FILAS y no por bytes a propósito: el tamaño del .xlsx
     * solo se conoce después de comprimirlo, o sea después de haber armado en
     * memoria justo lo que se quería evitar.
     */
    const aparte = onlyMessages
      || (!!mensajes && !mensajes.error && (mensajes.rows?.length || 0) > this.messagesInBookLimit);

    /*
     * `onlyMessages` devuelve SOLO el archivo de mensajes. Es el mismo camino y
     * el mismo corte —se vuelve a leer el mismo reporte— y no un segundo
     * generador: con dos, el archivo de mensajes podría hablar de un conjunto
     * de leads distinto al del libro de campañas y las dos mitades dejarían de
     * explicarse entre sí.
     */
    if (onlyMessages) {
      const stampSolo = new Date().toISOString().slice(0, 10);
      const libro = new ExcelJS.Workbook();
      libro.creator = workbook.creator;
      libro.created = workbook.created;
      this.#addReadMeSheet(libro, report, campaigns, { from, to }, currency, mensajes, true, campaignIds);
      this.#addMessagesSheet(libro, mensajes || { rows: [] });
      return { workbook: libro, filename: `mensajes-${stampSolo}.xlsx`, messagesFile: null };
    }

    this.#addReadMeSheet(workbook, report, campaigns, { from, to }, currency, mensajes, aparte, campaignIds);
    this.#addAdAttributionSheet(workbook, campaigns, currency);
    this.#addLeadTrailSheet(workbook, report.leadTrail || [], campaigns, campaignIds, currency);
    this.#addFollowUpNotesSheet(workbook, report.leadTrail || [], campaigns, campaignIds);
    if (mensajes && !aparte) this.#addMessagesSheet(workbook, mensajes);
    this.#addAdsSheet(workbook, campaigns, currency);
    this.#addAdsetsSheet(workbook, campaigns, currency);
    this.#addCampaignsSheet(workbook, campaigns, currency);

    const stamp = new Date().toISOString().slice(0, 10);

    /*
     * El segundo archivo, con el MISMO corte y la MISMA fecha: son dos mitades
     * de un solo reporte, y si cada uno se generara en su momento las cifras de
     * uno no explicarían las filas del otro.
     */
    let messagesFile = null;
    if (aparte) {
      const libroDeMensajes = new ExcelJS.Workbook();
      libroDeMensajes.creator = workbook.creator;
      libroDeMensajes.created = workbook.created;
      this.#addMessagesSheet(libroDeMensajes, mensajes);
      messagesFile = { workbook: libroDeMensajes, filename: `mensajes-${stamp}.xlsx` };
    }

    return { workbook, filename: `campanas-meta-ads-${stamp}.xlsx`, messagesFile };
  }

  /**
   * Hoja "Cómo leer este libro": qué universo cuenta cada cifra y hasta
   * cuándo llegan los datos de cada lado.
   *
   * Va PRIMERA y es parte del reporte, no un anexo. Las cifras de este libro
   * se comparan a diario contra el Administrador de anuncios y contra una
   * planilla de marketing, y las tres fuentes cuentan cosas distintas con los
   * mismos nombres: el campo "conversiones" de Meta no cuenta envíos de
   * formulario sino el evento de conversión configurado en la campaña, y el
   * CRM cuenta fichas. Exigir que los números coincidan manda a buscar leads
   * que nunca existieron, y la auditoría del corte del 10/11/2026 perdió una
   * mañana en esa resta.
   *
   * Las dos marcas de tiempo también van acá y no en una celda al margen: el
   * gasto se sincroniza desde Meta y lo comercial sale del CRM, así que un
   * cero de ventas en los últimos días puede ser que no se vendió o que la
   * sincronización es anterior. Sin la fecha de cada lado, las dos se leen
   * igual.
   */
  #addReadMeSheet(workbook, report, campaigns, range, currency, mensajes = null, mensajesAparte = false, campaignIds = null) {
    const sheet = workbook.addWorksheet('Cómo leer este libro');
    styleSheet(sheet, [
      { header: 'Tema', key: 'tema', width: 34 },
      { header: 'Qué dice', key: 'detalle', width: 118 }
    ], 1);

    const fecha = (v) => (v ? new Date(v).toLocaleString('es-PE') : 'sin dato');
    const dia = (v) => (v ? String(v).slice(0, 10) : 'sin límite');
    const sync = campaigns.map((c) => c.lastSyncedAt).filter(Boolean).sort().pop()
      || report.meta?.lastSyncedAt
      || null;

    const filas = [
      ['Generado', fecha(report.generatedAt || new Date())],
      ['Rango del informe', `Del ${dia(range.from)} al ${dia(range.to)} (hora de Lima).`],
      ['Corte de los datos del CRM',
        `${fecha(report.generatedAt || new Date())} — se leen al generar el archivo, así que no hay desfase con el resto del libro.`],
      ['Última sincronización con Meta',
        sync
          ? `${fecha(sync)} — el gasto y las métricas de anuncios son de ese momento. Un cero de leads o de ventas posterior a esta fecha NO es una ausencia de resultados: es que todavía no se sincronizó.`
          : 'Sin sincronizar. El gasto que aparezca sale de la carga manual de la campaña, no de Meta.'],
      ['Moneda', `${currency}. Ninguna cifra lleva IGV aparte.`],
      ['Versión del esquema de "Ruta de leads"',
        `${LEAD_TRAIL_SCHEMA_VERSION}. La hoja publica esta misma versión en cada fila, para que una fila copiada a otra herramienta pueda decir sola con qué esquema se generó.`],

      ['— Comparabilidad —', ''],
      ['Contra el Administrador de anuncios',
        'Se compara contra el reporte de CLIENTES POTENCIALES del formulario, no contra la columna "conversiones" de la campaña: esa cuenta el evento de conversión configurado (un clic, un mensaje iniciado, una compra) y no los envíos de formulario.'],
      ['"Conversaciones (Meta)" vs "Conversaciones atribuidas (CRM)" vs "Personas nuevas (CRM)"',
        'Son tres niveles y el primero siempre es el más grande: Meta cuenta cualquier clic que abre el chat, el CRM cuenta la conversación entrante que reconoce, y "personas nuevas" son las que no estaban en la base. La brecha entre los tres se explica, no se discute.'],
      ['Leads sin ficha en el CRM',
        'Un contacto que escribió desde un anuncio y que nadie registró no tiene dinero que consultar. Su plata no es cero, es desconocida, y por eso se cuenta aparte ("Contactos sin ficha en el CRM") en vez de sumar un cero que haría parecer completo un total que no lo está.'],

      ['— Las cuatro cifras de dinero, que no son la misma —', ''],
      [`Valor cotizado (${currency})`,
        'Lo que se PROPUSO: el pipeline abierto. Incluye leads que no se ganaron, que es para lo que sirve. No es dinero que entró.'],
      [`Registrado de ventas ganadas (${currency})`,
        'Lo asentado en Finanzas para leads que YA se ganaron, cobrado y por cobrar. Es lo más parecido a "contratos cerrados".'],
      [`Cuota pactada sin cerrar (${currency})`,
        'Lo asentado en Finanzas para leads que todavía NO se ganaron: un acuerdo que puede no concretarse. Sumado a lo anterior se lee como facturación, y no lo es.'],
      [`Cobrado y verificado (${currency})`,
        'El dinero que entró y que Finanzas verificó. De los cuatro es el único hecho difícil de discutir, y es sobre el que se calcula el ROAS.'],
      ['ROAS',
        'Cobrado y verificado ÷ gasto. No sobre lo cotizado: un anuncio que solo genera propuestas que nunca cierran mostraría el mejor retorno del libro. El cociente sobre lo cotizado se publica aparte, con su nombre ("Cotizado / gasto").'],

      ['— Los tres desenlaces de la pérdida —', ''],
      ['Por qué se separaron',
        'Hasta el 26/11/2026 había un solo contador ("Leads descartados" / "Perdidos") que sumaba el descarte del Setter Funnel y la pérdida del Funnel de Ventas: 713 contra 199 en ese corte. Mezclados no se puede decir si el anuncio trae contactos que nunca llegaron a ser una oportunidad o clientes reales que no compraron, y a uno se le corta el presupuesto y al otro se le revisa el cierre. La columna de siempre sigue publicándose y es la SUMA de las tres de abajo, así que el desglose se comprueba en la misma fila.'],
      ['Descartados sin respuesta',
        'Se descartó en el Setter Funnel y NADIE le contestó nunca. Lo que hay que mirar acá es si el problema fue el contacto o que no se lo atendió.'],
      ['Descartados tras contacto',
        'Se descartó en el Setter Funnel y sí se le había contestado: alguien lo trabajó y decidió que no servía. Afirma que una persona lo revisó, NO por qué lo descartó — el motivo ("solo curioso", "pide gratis", "número equivocado") todavía no se registra en ninguna columna y no se puede derivar sin inventarlo.'],
      ['Perdidos en ventas',
        'Llegó al closer y no compró. Es el único de los tres que habla de un cliente real.'],
      ['Si las tres no suman la columna de siempre',
        'En la hoja por anuncio puede pasar en un caso, y es una ficha que hay que ir a mirar: el lead con el proyecto abierto o la cuota verificada que quedó con la tarjeta en "Perdido" se cuenta en "Ventas cerradas" y además en "Perdidos en ventas". En la hoja de campañas suman siempre.'],

      ['— Viabilidad: son dos columnas distintas —', ''],
      ['Viabilidad (número) vs Nivel de viabilidad',
        'La primera es el puntaje que calcula el evaluador y la segunda la banda Alta / Media / Baja, que es la que el equipo usa para filtrar su tablero. La hoja publicaba solo el puntaje y promediado por anuncio, y un promedio no distingue diez leads mediocres de cinco altos y cinco bajos — que es la diferencia que decide si el anuncio se escala.'],
      ['"Sin viabilidad registrada"',
        'Nadie la evaluó. Solo tienen banda los leads que pasaron por el evaluador o por Avan, que son la minoría, así que esta columna suele ser la más grande de las cuatro. Las tres bandas en cero pueden ser un anuncio malo o leads sin evaluar, y por eso se publica en vez de omitirse: contarlos como "Baja" diría que el anuncio trae leads malos cuando lo que pasa es que no se los miró.'],

      ['— Los tres estados, y por qué no son dos —', ''],
      ['Calificado',
        '"Sí" / "No" / "Sin calificar". El tercero es información: separa al lead que nadie revisó del revisado y descartado. Se escribe con todas las letras justamente para que ningún importador lo lea como un "No". Es el juicio de una PERSONA sobre si el contacto sirve.'],
      ['"Calificados (Avan)" (hoja de campañas) — CAMBIÓ el 26/11/2026',
        'Cuenta los contactos con informe de viabilidad de Avan: completó la sesión del bot o el lead tiene puntaje de viabilidad. Antes contaba además a cualquier lead que hubiera salido de la bandeja, así que venía SIEMPRE igual a "Leads" (397 de 397 en Meta) y no servía para comparar dos anuncios. La cifra ahora es mucho más chica y eso es el arreglo, no un fallo: las series anteriores a esta fecha no son comparables con las nuevas. El juicio del setter es otra cosa y va en "Calificados por el setter".'],
      ['Cita asistida',
        '"Sí" / "No" / "Sin registrar". Lo marca una persona y nunca un automatismo: Google Calendar no sabe quién entró a la sala. Un "No" por defecto mostraría como ausencias todas las reuniones viejas.'],
      ['Calidad de la reunión',
        'Alta / Media / Baja / "Sin calificar", y `-` cuando no hubo reunión asistida de la que hablar. Alta es que hay tema, plazo y presupuesto; media es interés real con algo por definir; baja es que vino a preguntar. La califica quien estuvo en la reunión: no se deriva de ningún dato, porque no hay ninguno del que se pueda derivar sin inventarlo.'],
      ['Por qué existe, si ya está "Cita asistida"',
        'Porque de las reuniones que sí ocurren, unas son con alguien que compra y otras con alguien que entró a preguntar, y contadas juntas el anuncio que trae curiosos se lee tan bien como el que trae clientes. Es el mismo arreglo que separó la cita agendada de la asistida, un paso más arriba.'],
      ['Las cuatro bandas suman "Citas asistidas", no "Leads generados"',
        'A diferencia de la viabilidad, que es del LEAD, la calidad es de una reunión que ocurrió. Por eso el denominador son las citas asistidas: así la fila se puede comprobar sumando lo que hay en ella.'],
      ['"Costo por reunión de calidad alta" es un TECHO',
        'Se divide el gasto entre las reuniones altas CONOCIDAS, así que una fila con muchas en "Sin calidad registrada" sale más cara de lo que es. Hay que leerlo junto a esa columna: si es grande, lo que falta es completar el registro, no bajar el presupuesto.'],
      ['Qué VIDEO trae las reuniones buenas',
        'Se contesta en la hoja "Ruta de leads", que publica "ID del video" y "Video" junto a la calidad de cada reunión. En la hoja por anuncio no: una campaña Smart+ reporta el gasto al anuncio padre y rota varias piezas debajo, así que esa fila mezcla todos sus videos — y la pieza de un lead puede no conocerse (ver "Leads con pieza desconocida"), que es un dato faltante y nunca se adivina por descarte.'],
      ['Cita sin reunión registrada',
        'El lead está en la etapa de cita y no hay una reunión con fecha y hora detrás, así que esa cita no se puede ir a buscar en ninguna agenda. Es lo que explica la diferencia entre las citas que cuenta la etapa y las que tienen fecha.'],

      ['— Por qué se pierden —', ''],
      ['"Desenlace de la pérdida" vs "Motivo de la pérdida"',
        'Son dos preguntas. El desenlace dice en qué PASO se perdió (nunca llegó a ser oportunidad, o era un cliente real que no compró) y se deriva de la etapa; el motivo dice POR QUÉ y lo marca una persona desde la tarjeta del tablero. El mismo motivo aparece en los dos pasos: "precio elevado" en el setter es alguien que preguntó cuánto cuesta y se fue, y en ventas una propuesta que no cerró.'],
      ['Los cuatro motivos',
        'Precio elevado · Clic por error · Largo plazo · No interesado ahora. Es un catálogo cerrado a propósito: con texto libre el mismo motivo se escribe de cinco maneras y no se puede sumar por anuncio, que es justo para lo que se pide. "Clic por error" es la señal más dura sobre la segmentación de un anuncio; "Largo plazo" no es una pérdida del anuncio sino del momento.'],
      ['"Sin registrar" en el motivo',
        'El lead se perdió y nadie anotó por qué. No es un quinto motivo ni se reparte entre los otros cuatro: si es la mayoría, lo que falta es completar el registro, no concluir nada sobre el anuncio.'],

      ['— Primera respuesta —', ''],
      ['De dónde sale',
        'De la ficha del lead (primera respuesta registrada), que cubre tanto el mensaje de WhatsApp —lo mande Avan o una persona— como la primera nota, que es el único registro que deja una llamada. Antes se calculaba como el primer saliente de la conversación, y el lead de formulario que nunca escribió por WhatsApp salía siempre vacío.'],
      ['Mediana, P90 y respuesta humana',
        'Se publican las tres. La mediana sola puede ser el acuse automático de Avan: en el corte del 10/11/2026 decía ~20 segundos con 51 leads esperando más de una hora. El P90 mide la cola y la mediana humana mide al equipo.'],
      ['Quién respondió primero',
        '"Avan o app de WhatsApp" cuando no fue nadie desde el panel — no se afirma que contestó el bot, porque un asesor escribiendo desde WhatsApp Business llega por el mismo camino.'],

      ['— De dónde salió el lead —', ''],
      ['"Orgánico" + canal "WhatsApp"',
        'Escribió por WhatsApp sin venir de un anuncio (no hay referral). NO es un dato faltante: es la respuesta, y así se publica desde que existe la columna.'],
      ['"Otro" como plataforma',
        'No hay NINGUNA evidencia del origen de ese lead. Es deliberado que no diga "Meta": el origen se escribe una sola vez, con la evidencia que lo prueba (el id que la plataforma emitió para ese envío, su marcador en las notas o la recepción del webhook), y rellenarlo por descarte fue justo lo que acreditó a TikTok ventas que no trajo. Un lead "Otro" se corrige completando su evidencia, no cambiándole la plataforma.'],
      ['"Fuente de atribución" y "Confianza de atribución"',
        'Con qué se supo la plataforma de ese lead. Una confianza baja significa que se emparejó por teléfono, que sirve para no duplicar a una persona pero no para afirmar de qué anuncio salió: coincidir no es identificar.'],

      ['— La hoja "Mensajes" —', ''],
      ...this.#readMeMessages(mensajes, mensajesAparte),

      ['— La ficha de la persona, en "Ruta de leads" —', ''],
      ['Universidad · Grado de instrucción · Ciclo · Nivel del trabajo',
        '"Grado de instrucción" es qué ES hoy (Estudiante, Egresado, Bachiller, Titulado, Magíster) y "Nivel del trabajo" qué BUSCA (pregrado, maestría, doctorado). Son dos columnas porque son dos preguntas, y la primera es la que contesta "este anuncio trae egresados de hace años". El ciclo solo existe para quien está estudiando, así que en un egresado dice "-": no le falta, no le corresponde.'],
      ['Año de egreso — "sin dato" en TODAS las filas',
        'Ese dato no existe en ninguna columna del CRM: no lo pregunta el formulario de Meta, ni el de TikTok, ni Avan, y "Egresado" no dice desde cuándo. La columna se publica igual y vacía de contenido a propósito: si faltara, se leería como que el dato se perdió; diciendo "sin dato" en todas las filas es exactamente la pregunta que hay que agregarle al formulario. El día que se agregue, esta columna se llena sin tocar la hoja.'],
      ['Edad',
        'Se calcula de la fecha de nacimiento de la ficha, que casi nunca está cargada en los leads de anuncio: ahí dice "sin dato". Ni el formulario ni Avan la preguntan. No se deduce de nada.'],
      ['"Notas de la ficha" vs "Notas de la setter"',
        'Dos textos libres y dos columnas. El primero lo escribe el prospecto en el evaluador, el formulario del anuncio (ahí van las respuestas que no calzaron en ningún campo del CRM) o quien carga el lead a mano. El segundo es la bitácora interna, con la fecha y el autor de cada apunte. Mezclados no se podría saber si una frase la dijo el contacto o la escribió el equipo, que es la diferencia de la que depende poder citarla en un guion.'],
      ['La hoja "Notas de seguimiento"',
        'Las notas que el equipo escribe en la ficha del lead, desde el Setter Funnel o desde el Funnel de Ventas: una fila por nota, con su fecha y su autor. Son las mismas de la columna "Notas de la setter", separadas para poder filtrarlas. El rango del informe elige los LEADS y no las notas: de cada lead salen todas, y una nota escrita hoy en un lead que entró antes del rango no figura — hay que ampliar el rango.'],
      ['"Calificado" CAMBIÓ de significado el 08/12/2026 (esquema 4)',
        'Decía la marca que pone una PERSONA en la tarjeta (`leads.qualified`), que está vacía en casi todos los leads: la hoja salía con "Sin calificar" en las 596 filas mientras la cabecera del Setter Funnel decía 7%. Eran dos preguntas distintas con el mismo nombre. Ahora dice lo que cuenta el tablero: el lead salió de la bandeja (nuevo / conversación abierta) y nadie lo descartó. La marca de la persona se publica en "Calificado por una persona", con sus tres estados — no se perdió, se mudó. Las series anteriores a esta fecha NO son comparables en esa columna.'],
      ...this.#readMeQualification(report, campaigns, campaignIds),

      ['— Cómo se escriben las celdas —', ''],
      ['"-"', 'No corresponde: acá no hay nada que poner (un lead orgánico no tiene anuncio).'],
      ['"sin dato"', 'Esto vino de un anuncio y el dato falta. Es lo que hay que ir a buscar; nunca se trata como cero.'],
      ['0 vs "sin dato" en las columnas de dinero',
        '0 es "no entró nada" y "sin dato" es "no se puede saber". Escribir S/ 0 de un contacto sin ficha afirma que no pagó nada, y con eso se apaga un anuncio que sí vendía.'],
      ['Identificadores',
        'Van como TEXTO. Los ids de Meta y de TikTok tienen 15 a 17 dígitos: leídos como número, Excel les cambia los últimos y el cruce contra el Administrador de anuncios deja de cerrar.']
    ];

    for (const [tema, detalle] of filas) {
      const fila = sheet.addRow({ tema, detalle });
      fila.alignment = { vertical: 'top', wrapText: true };
      // Los separadores de bloque se leen como títulos y no como una fila a
      // la que le falta la segunda celda.
      if (!detalle) fila.getCell(1).font = { bold: true };
    }

    return sheet;
  }

  /**
   * Las filas de la hoja de lectura que hablan de los mensajes.
   *
   * Se arman aparte porque son las que cambian según lo que de verdad entró en
   * ESTE archivo: cuántos mensajes salieron, cuántas conversaciones no se
   * pudieron enlazar con una ficha y si el piso del alcance recortó algo. Los
   * avisos del servicio se copian tal cual — es el mismo criterio del sobre de
   * `bridgeContract.js`: un recorte que el consumidor tiene que descubrir
   * restando es un recorte que no se descubre.
   *
   * Y cuando la hoja NO está, se dice por qué. Omitirla en silencio haría
   * creer que no hay conversaciones registradas.
   */
  /**
   * El «% de calificación» calculado SOBRE LAS FILAS DE ESTA HOJA.
   *
   * Existe para que la comparación contra la cabecera del Setter Funnel se
   * pueda hacer sin salir del archivo — y, sobre todo, para que cuando las dos
   * cifras no coincidan se vea por qué. La regla es la misma
   * (`boardQualified()`, un solo módulo con su espejo en la pantalla), pero el
   * CONJUNTO de leads no: esta hoja lista a los de los dos tableros y de todos
   * los orígenes, y la cabecera del tablero cuenta solo los leads que ese
   * tablero muestra a esa persona. Dos cifras con la misma regla y distinto
   * denominador no tienen por qué dar lo mismo, y decirlo acá es lo que evita
   * que la diferencia se lea como un error del reporte.
   */
  #readMeQualification(report, campaigns, campaignIds) {
    const rows = visibleTrail(report.leadTrail || [], campaigns, campaignIds);
    if (!rows.length) return [];

    const total = rows.length;
    const si = rows.filter((r) => r.qualified === true).length;
    const porPersona = rows.filter((r) => r.setterQualified === true).length;

    return [[
      'El % de calificación de ESTA hoja',
      `${Math.round((si / total) * 100)}% (${si} de ${total} filas dicen "Sí" en "Calificado"). `
      + `Por la marca de una persona serían ${Math.round((porPersona / total) * 100)}% `
      + `(${porPersona} de ${total}). La regla es la misma que la de la cabecera del Setter Funnel, `
      + 'pero el conjunto de leads no: esta hoja lista los de los DOS tableros y de todos los '
      + 'orígenes, y la cabecera cuenta solo los que ese tablero le muestra a quien lo mira. Si los '
      + 'dos números no coinciden, la diferencia está en el denominador y no en la regla.'
    ]];
  }

  #readMeMessages(mensajes, mensajesAparte = false) {
    if (!mensajes) {
      return [[
        'No está en este archivo',
        'La hoja de mensajes solo sale para quien tiene el permiso "campaigns.messages": son conversaciones privadas de clientes. Si hace falta, se pide a quien administra los perfiles del panel.'
      ]];
    }
    if (mensajes.error) {
      return [[
        'No se pudo leer',
        `${mensajes.error} — el resto del libro es correcto: el gasto y las ventas no dependen de esta hoja.`
      ]];
    }

    const r = mensajes.resumen || {};
    const filas = [
      ['Qué es',
        'Una fila por mensaje: la conversación completa de cada lead que lista "Ruta de leads", del primer mensaje al último. Las dos hojas se cruzan por "ID del lead" y por "Teléfono".'],
      ['Versión del esquema de "Mensajes"',
        `${LEAD_MESSAGES_SCHEMA_VERSION}. Sube solo cuando una columna cambia de SIGNIFICADO, no cuando se agrega una: quien guarda un archivo de hace tres meses tiene que poder saber si lo puede comparar con el de hoy.`],
      ['Qué entró',
        `${r.mensajes || 0} mensajes y ${r.notas_internas || 0} notas internas, de ${r.conversaciones || 0} conversaciones (${r.leads || 0} leads con ficha).`]
    ];

    if (mensajesAparte) {
      filas.push(['Dónde está',
        `En un ARCHIVO APARTE, "mensajes-AAAA-MM-DD.xlsx", con el mismo corte y la misma fecha que este libro: pasó el tope de ${this.messagesInBookLimit.toLocaleString('es-PE')} filas que entran acá sin que el archivo se vuelva imposible de abrir. Son dos mitades de un solo reporte.`]);
    }

    filas.push(
      ['Desde cuándo',
        MESSAGE_TRAIL_FLOOR
          ? `Este entorno publica mensajes solo desde ${MESSAGE_TRAIL_FLOOR} (LEAD_MESSAGE_TRAIL_FROM): una conversación anterior sale cortada por arriba.`
          : 'Todo el historial, desde el primer mensaje de cada lead. No hay piso.'],
      ['No se recorta por el rango del informe',
        'A propósito: el rango elige los LEADS y la conversación se publica completa. Recortarla por el mismo rango la dejaría empezando a mitad justo en los leads más viejos, que son los que se investigan.'],
      ['N.º de mensaje',
        'Cuenta dentro de la conversación de ese lead. Un texto que no cabe en una celda de Excel (32.767 caracteres) se parte en varias filas que CONSERVAN su número, con "(cont.)" al final de cada trozo menos el último: así se ve que son el mismo mensaje y no dos. Nada se recorta.'],
      ['Dirección',
        '"Entrante" lo escribió el lead y "Saliente" salió de acá. "Interno" es un apunte del equipo (ver abajo): el lead NO lo vio, y leerlo como algo que se le dijo al cliente es el peor error posible en una hoja con la que se escriben guiones.'],
      ['Notas internas',
        'Van como filas, en su lugar de la conversación, con "Tipo" = "Nota interna" y el nombre de quien la escribió. Son el único registro que deja una llamada telefónica —el teléfono no pasa por el sistema—, así que sin ellas la conversación tiene huecos que no se pueden explicar.'],
      ['Quién lo envió',
        '"Lead" es el contacto; "Avan" es el bot; un nombre propio es alguien del equipo escribiendo desde el panel; "App de WhatsApp Business" es un asesor contestando desde su celular. Esa última se distingue desde el 08/12/2026: los mensajes ANTERIORES a esa fecha no tienen con qué distinguirse y salen como "Avan", así que en el histórico esa etiqueta puede incluir alguna respuesta humana.'],
      ['Audios',
        'El texto es la transcripción cuando se pudo hacer (Whisper). Cuando no, dice "[audio sin transcribir]" — que no es lo mismo que un mensaje vacío.'],
      ['ID de origen',
        'El del referral del PRIMER mensaje de la conversación, repetido en todas sus filas: es un dato de la conversación y no del mensaje. Es la misma columna que publica "Ruta de leads". "-" cuando esa conversación no nació de un anuncio.'],
      ['Etapa del lead al exportar',
        'La columna del tablero en la que está HOY, no la que tenía cuando escribió ese mensaje. Se repite en todas sus filas, y es lo que permite leer solo las conversaciones de los descartados sin volver a la otra hoja.'],
      ['Uso de estos datos',
        'Son conversaciones privadas de clientes. Se usan dentro de Avantage para medir anuncios y escribir guiones; no se comparten fuera ni se cargan en herramientas externas.']
    );

    for (const aviso of mensajes.avisos || []) filas.push(['Aviso', aviso]);
    return filas;
  }

  /**
   * Hoja de atribución anuncio → venta: una fila por campaña > conjunto >
   * anuncio con el cruce entre la inversión de Meta y el desenlace comercial.
   *
   * Se listan los anuncios de las métricas de Meta —incluidos los que no
   * trajeron ningún lead— y, a continuación, los grupos del CRM que no casaron
   * con ninguno de ellos, para que ningún lead atribuido quede fuera del
   * reporte por haberse borrado el anuncio en Meta.
   */
  #addAdAttributionSheet(workbook, campaigns, currency) {
    const sheet = workbook.addWorksheet('Atribución anuncio → venta');
    const columns = adAttributionColumns(currency);
    // Fija el bloque de identificación completo: campaña, plataforma, conjunto
    // (id y nombre), anuncio (id y nombre) y el id de origen.
    styleSheet(sheet, columns, 7);

    const rows = [];
    for (const campaign of campaigns) {
      const crmByAdId = new Map();
      const unmatched = [];
      for (const group of campaign.adBreakdown || []) {
        if (group.adId) crmByAdId.set(String(group.adId), group);
        else unmatched.push(group);
      }

      for (const ad of campaign.metaAds || []) {
        const key = String(ad.adId);
        rows.push(adAttributionRow(campaign, ad, crmByAdId.get(key) || null));
        crmByAdId.delete(key);
      }

      for (const group of [...crmByAdId.values(), ...unmatched]) {
        rows.push(adAttributionRow(campaign, null, group));
      }
    }

    rows.sort(byEffectiveness);
    rows.forEach((row) => sheet.addRow(row));

    if (sheet.rowCount === 1) {
      sheet.addRow({
        campaignName: 'No hay anuncios ni leads atribuidos en el rango seleccionado. Pulsa «Sincronizar con Meta» en la vista de Campañas.'
      });
    }
    return sheet;
  }

  /**
   * Hoja "Ruta de leads": una fila por lead, atribuido o no.
   *
   * Van TODOS los leads del rango y no solo los de campaña. La hoja contesta
   * "¿de dónde salió cada lead?", y con solo los atribuidos no se puede
   * comprobar que ninguno se haya quedado sin plataforma — que es lo que
   * marketing verifica para dar el arreglo por bueno. Los leads cuyo anuncio
   * no está mapeado a ninguna campaña también salen: son contactos reales, y
   * esconderlos daba a entender que el anuncio no trajo a nadie.
   *
   * Dos reglas de redacción, y la diferencia importa: `-` es "acá no hay nada
   * que poner" (un lead orgánico no tiene anuncio) y `sin dato` es "esto vino
   * de un anuncio y el dato falta". Marketing trata lo segundo como dato
   * faltante que hay que ir a buscar, no como cero.
   */
  #addLeadTrailSheet(workbook, leadTrail, campaigns, campaignIds, currency) {
    const sheet = workbook.addWorksheet('Ruta de leads');
    const columns = leadTrailColumns(currency);
    styleSheet(sheet, columns, 2); // fija el lead y su teléfono

    const rows = visibleTrail(leadTrail, campaigns, campaignIds);

    for (const row of rows) {
      // Lo que falta de un lead PAGADO se nombra; lo que no corresponde, no.
      const faltante = row.paid ? 'sin dato' : '-';

      sheet.addRow({
        ...row,
        origin: row.origin || '-',
        channel: row.channel || '-',
        // Nunca vacío y nunca "Meta" por descarte: lo que no se reconoce es
        // "Otro" (ver `leadOrigin.js`).
        platform: row.platform || PLATFORM_FALLBACK,
        network: row.network || '-',
        campaignName: row.campaignName || (row.paid ? 'sin dato' : 'Sin campaña asignada'),
        campaignId: asText(row.campaignId) || faltante,
        adsetName: row.adsetName || faltante,
        adsetId: asText(row.adsetId) || faltante,
        adName: row.adName || faltante,
        adSourceId: asText(row.adSourceId) || faltante,
        adHeadline: row.adHeadline || '-',
        platformLeadId: asText(row.platformLeadId) || '-',
        phone: asText(row.phone) || '-',
        email: row.email || '-',
        career: row.career || '-',
        onlyGreeted: row.onlyGreeted ? 'Sí' : 'No',
        /*
         * «Calificado» CAMBIÓ DE SIGNIFICADO el 08/12/2026, y por eso
         * `LEAD_TRAIL_SCHEMA_VERSION` subió a 4.
         *
         * Decía la marca que pone una persona (`leads.qualified`), que está
         * vacía en casi todos los leads: la hoja salía con «Sin calificar» en
         * las 596 filas mientras la cabecera del Setter Funnel decía 7%, y las
         * dos cifras se llamaban igual. Ahora dice lo que cuenta el tablero —el
         * lead salió de la bandeja y nadie lo descartó, `boardQualified()`— que
         * es con lo que marketing compara contra la pantalla.
         *
         * La marca de la persona no se perdió: se publica en «Calificado por
         * una persona», con sus tres estados. Son dos preguntas y ahora tienen
         * dos nombres.
         *
         * `sin dato` solo cuando el lead no tiene etapa, que no debería pasar:
         * un lead sin status no es un lead descalificado.
         */
        qualified: row.qualified === null || row.qualified === undefined
          ? 'sin dato'
          : (row.qualified ? 'Sí' : 'No'),
        /*
         * La misma regla de tres estados que "Calificado" y por la misma
         * razón: un "No" por defecto mostraría como ausencias todas las
         * reuniones de las que nadie dijo nada, que son casi todas.
         */
        meetingAttendance: row.meetingAttendance === 'asistio' ? 'Sí'
          : row.meetingAttendance === 'no_asistio' ? 'No'
          : 'Sin registrar',
        /*
         * La calidad de esa reunión, con la misma regla y la misma pareja de
         * convenciones del resto de la hoja: "Sin calificar" escrito con todas
         * las letras cuando la reunión ocurrió y nadie la calificó, y `-`
         * cuando no hay reunión asistida de la que hablar. Son dos cosas
         * distintas y colapsarlas en una celda vacía es lo que el importador
         * de marketing lee como la banda más baja.
         */
        meetingQuality: row.meetingAttendance === 'asistio'
          ? (MEETING_QUALITY_LABELS[row.meetingQuality] || 'Sin calificar')
          : '-',
        // Solo se afirma del lead que SÍ está en la etapa de cita: del resto
        // no hay nada que decir, y un "No" en todas las filas es ruido.
        appointmentWithoutMeeting: row.appointmentWithoutMeeting ? 'Sí' : '-',
        /*
         * Los dos datos nuevos, con la misma regla de tres estados del resto
         * de la hoja: "Sin registrar" escrito, y `-` solo donde de verdad no
         * corresponde (un lead que no se perdió no tiene desenlace de
         * pérdida).
         */
        viabilityBand: row.viabilityBand
          ? row.viabilityBand.charAt(0).toUpperCase() + row.viabilityBand.slice(1)
          : 'Sin registrar',
        lossStage: row.lossStage ? LOSS_STAGE_LABELS[row.lossStage] || row.lossStage : '-',
        // `-` solo si el lead NO se perdió: en uno perdido la celda vacía se
        // leería como un motivo que no es ninguno de los cuatro.
        lossReason: row.lossStage
          ? (lossReasonLabel(row.lossReason) || 'Sin registrar')
          : '-',
        /*
         * Quién contestó primero. Nulo con respuesta registrada no es "el
         * bot": es "no fue nadie del panel" —puede ser Avan o el eco de un
         * asesor escribiendo desde la app de WhatsApp Business—, y afirmar lo
         * primero haría pasar por automática una respuesta humana.
         */
        firstResponseBy: row.firstResponseMinutes == null
          ? 'Sin respuesta registrada'
          : (row.firstResponseBy || 'Avan o app de WhatsApp'),
        // `-` porque no corresponde: a este lead no le contestó una persona.
        humanFirstResponseMinutes: row.humanFirstResponseMinutes ?? '-',
        enteredAt: toLocalDateTime(row.enteredAt),
        firstMessageAt: toLocalDateTime(row.firstMessageAt),
        meetingAt: toLocalDateTime(row.meetingAt),
        closedAt: toLocalDateTime(row.closedAt),
        // Sin lead en el CRM no hay columna: el contacto escribió pero nadie
        // lo registró todavía, y decirlo es más útil que dejar la celda vacía.
        funnelColumn: row.funnelColumn || 'Sin lead en el CRM',

        /*
         * Las dos convenciones de esta hoja, aplicadas también acá: `-` es "no
         * corresponde" y `sin dato` es "esto vino de un anuncio y el dato
         * falta". Un lead orgánico no tiene fuente de atribución que publicar;
         * uno pagado que no la tiene es justo lo que marketing va a buscar.
         */
        attributionMethod: ATTRIBUTION_METHOD_LABELS[row.attributionMethod] || faltante,
        attributionConfidence: row.attributionConfidence || faltante,
        attributionReconciledAt: toLocalDateTime(row.attributionReconciledAt),
        secondaryPlatforms: row.secondaryPlatforms || '-',
        schemaVersion: LEAD_TRAIL_SCHEMA_VERSION,

        /*
         * El nivel se nombra siempre, incluso "Desconocido": acá `-` no sirve
         * —no es "no corresponde" sino "no lo sabemos"— y es justo lo que
         * marketing va a ir a buscar para pedir el acceso que falta.
         */
        attributionLevel: levelLabel(row.attributionLevel),
        parentAdId: asText(row.parentAdId) || faltante,
        creativeId: asText(row.creativeId) || (row.paid ? 'desconocida' : '-'),
        videoId: asText(row.videoId) || (row.paid ? 'desconocido' : '-'),
        videoName: row.videoName || (row.paid ? 'desconocido' : '-'),
        creativeValidFrom: toLocalDateTime(row.creativeValidFrom),
        creativeValidTo: toLocalDateTime(row.creativeValidTo),

        /*
         * `null` es "no se puede saber" y `0` es "no entró nada". Un contacto
         * sin ficha en el CRM no tiene cobros que consultar, y escribir S/ 0
         * de él afirma que no pagó nada cuando lo que pasa es que no lo
         * sabemos — con eso se apaga un anuncio que sí vendía.
         */
        paidRevenue: row.paidRevenue ?? 'sin dato',
        wonRevenue: row.wonRevenue ?? 'sin dato',
        pactedRevenue: row.pactedRevenue ?? 'sin dato',
        billedRevenue: row.billedRevenue ?? 'sin dato',

        /*
         * La ficha de la persona. Las dos convenciones de la hoja valen acá
         * igual: `-` es "no corresponde" y `sin dato` es "esto debería estar y
         * falta". Un contacto SIN ficha en el CRM no tiene universidad que
         * consultar —no hay nada que pedirle a nadie— y por eso dice `-`;
         * una ficha que existe y no tiene universidad cargada dice "sin dato",
         * que es lo que marketing va a ir a reclamar al formulario.
         */
        leadId: row.leadId == null ? 'Sin lead en el CRM' : asText(row.leadId),
        university: row.leadId ? (row.university || 'sin dato') : '-',
        academicStatus: row.leadId ? (row.academicStatus || 'sin dato') : '-',
        // El ciclo solo existe para quien está estudiando: a un egresado no le
        // falta el ciclo, no le corresponde.
        academicCycle: row.academicCycle ?? '-',
        academicLevel: row.leadId ? (row.academicLevel || 'sin dato') : '-',
        /*
         * El año de egreso y la edad se leen de lo que la persona escribió,
         * con la mano muy corta (ver `leadProfileFacts.js`): se exige la
         * palabra al lado del número y nunca se infiere. Lo que no se puede
         * leer dice "sin dato" y no se deja la celda vacía: la celda vacía la
         * rellena el importador con lo que le parezca — así 450 leads
         * terminaron marcados como descalificados en el corte del 10/11/2026.
         */
        graduationYear: row.leadId ? (row.graduationYear ?? 'sin dato') : '-',
        hasBachelor: row.leadId
          ? (row.hasBachelor == null ? 'sin dato' : (row.hasBachelor ? 'Sí' : 'No'))
          : '-',
        age: row.leadId ? (row.age ?? 'sin dato') : '-',
        /*
         * `-` y no "sin dato" cuando no hay notas: una ficha sin apuntes no
         * tiene un dato faltante, tiene una bitácora vacía. Es lo que pidió la
         * dirección para estas dos columnas y es la convención de la hoja.
         */
        additionalNotes: row.leadId ? (asNoteText(row.additionalNotes) || '-') : '-',
        setterNotes: row.leadId ? (setterNotesText(row.setterNotes) || '-') : '-',
        // 0 es un cero de verdad: la ficha existe y esa persona no escribió
        // nunca. Sin ficha no hay conversación que contar.
        inboundMessages: row.leadId ? (row.inboundMessages ?? 0) : '-',
        /*
         * La marca de una persona, con sus tres estados escritos. Es la que
         * estaba en la columna «Calificado» hasta el 08/12/2026: se movió acá,
         * no se perdió.
         */
        setterQualified: row.setterQualified === null || row.setterQualified === undefined
          ? 'Sin calificar'
          : (row.setterQualified ? 'Sí' : 'No'),

        // ── Verificación de los eventos hacia Meta ──
        hasCtwaClid: row.leadId ? (row.hasCtwaClid ? 'Sí' : 'No') : '-',
        metaEvents: metaEventsText(row.metaEvents) || 'Ninguno',
        metaLastState: metaLastStateText(row.metaLastAttempt)
      });
    }

    if (sheet.rowCount === 1) {
      sheet.addRow({ name: 'No hay leads en el rango seleccionado.' });
    }
    return sheet;
  }

  /**
   * Hoja "Notas de seguimiento": una fila por nota de la bitácora del lead.
   *
   * "Ruta de leads" ya las publica todas juntas en una celda, pero ahí no se
   * pueden filtrar por autor ni ordenar por fecha. Sale del MISMO conjunto de
   * leads (`visibleTrail`) y de las mismas notas ya cargadas, así que las dos
   * hojas no pueden decir cosas distintas.
   */
  #addFollowUpNotesSheet(workbook, leadTrail, campaigns, campaignIds) {
    const sheet = workbook.addWorksheet('Notas de seguimiento');
    const columns = followUpNoteColumns();
    styleSheet(sheet, columns, 2);

    // Un lead con dos contactos en la ruta tiene una sola bitácora.
    const vistos = new Set();
    for (const row of visibleTrail(leadTrail, campaigns, campaignIds)) {
      if (!row.leadId || vistos.has(row.leadId)) continue;
      vistos.add(row.leadId);

      for (const note of row.setterNotes || []) {
        for (const text of splitForCells(String(note.body || '').trim())) {
          sheet.addRow({
            leadId: asText(row.leadId),
            name: row.name || '-',
            phone: asText(row.phone) || 'sin dato',
            at: toLocalDateTime(note.created_at),
            author: note.author_name || 'Autor no registrado',
            text,
            funnelColumn: row.funnelColumn || '-',
            platform: row.platform || PLATFORM_FALLBACK,
            campaignName: row.campaignName || (row.paid ? 'sin dato' : '-'),
            adName: row.adName || (row.paid ? 'sin dato' : '-')
          });
        }
      }
    }

    sheet.getColumn('text').alignment = { wrapText: true, vertical: 'top' };

    if (sheet.rowCount === 1) {
      sheet.addRow({ text: 'Ningún lead del rango seleccionado tiene notas de seguimiento.' });
    }
    return sheet;
  }

  /**
   * Pide la conversación de los leads que lista "Ruta de leads".
   *
   * **Por los leads de la hoja y no por el rango de fechas de la pantalla**, y
   * esa es la decisión que la hace útil: lo que se viene a leer es la
   * conversación COMPLETA de cada lead —"desde el primer hola hasta el último
   * mensaje"—, y recortarla por el mismo rango con el que se eligieron los
   * leads la dejaría empezando a mitad justo en los leads más viejos, que son
   * los que se están investigando. El único recorte es el piso del alcance
   * (`MESSAGE_TRAIL_FLOOR`), que va declarado.
   *
   * Un fallo acá NO tumba el libro: se devuelve el motivo y la hoja de lectura
   * lo dice. El gasto y las ventas son lo que este archivo tiene que entregar,
   * y perderlos por una consulta de mensajes es el peor cambio posible.
   */
  async #loadMessages(leadTrail, campaigns, campaignIds) {
    if (!this.leadMessageTrailService) {
      return { rows: [], error: 'El servicio de mensajes no está disponible en este entorno.' };
    }
    const leadIds = [...new Set(
      visibleTrail(leadTrail, campaigns, campaignIds).map((r) => r.leadId).filter(Boolean)
    )];

    try {
      return await this.leadMessageTrailService.list({ leadIds });
    } catch (error) {
      console.error('❌ [Exportable] No se pudo leer el historial de mensajes:', error);
      return { rows: [], error: error.message };
    }
  }

  /**
   * Hoja "Mensajes": una fila por mensaje, agrupada por conversación.
   *
   * Va DESPUÉS de "Ruta de leads" porque es su detalle: ahí se ve que un
   * anuncio trajo siete leads y en qué etapa quedaron, y acá qué escribió cada
   * uno. Se cruzan por "ID del lead", que las dos hojas publican.
   */
  #addMessagesSheet(workbook, mensajes) {
    const sheet = workbook.addWorksheet('Mensajes');
    const columns = leadMessageColumns();
    // Se fijan el id y el canal: al desplazarse a la columna del texto —que es
    // la ancha— hay que seguir sabiendo de quién es la fila.
    styleSheet(sheet, columns, 2);

    for (const row of mensajes.rows || []) {
      sheet.addRow({
        ...row,
        // "Sin lead en el CRM" y no una celda vacía, igual que en "Ruta de
        // leads": es una conversación real de alguien a quien nadie registró,
        // no un hueco de la exportación.
        leadId: row.leadId == null ? 'Sin lead en el CRM' : asText(row.leadId),
        phone: asText(row.phone) || 'sin dato',
        at: toLocalDateTimeSec(row.at),
        // `-` porque no corresponde: una conversación que no nació de un
        // anuncio no tiene anuncio de origen que publicar.
        adSourceId: asText(row.adSourceId) || '-',
        // Sin ficha no hay etapa: `-` y no "sin dato", porque no hay nada que
        // ir a completar — el lead no existe.
        stage: row.stage || '-'
      });
    }

    // El texto se lee en varias líneas: un mensaje largo en una celda de una
    // línea obliga a abrir cada fila para leerla.
    sheet.getColumn(columns.findIndex((c) => c.key === 'text') + 1).alignment = {
      wrapText: true, vertical: 'top'
    };

    if (sheet.rowCount === 1) {
      sheet.addRow({
        leadId: mensajes.error
          ? `No se pudieron leer los mensajes: ${mensajes.error}`
          : `No hay mensajes registrados desde el ${MESSAGE_TRAIL_FLOOR} para los leads de esta hoja.`
      });
    }
    return sheet;
  }

  #addAdsSheet(workbook, campaigns, currency) {
    const sheet = workbook.addWorksheet('Anuncios');
    const columns = adColumns(currency);
    styleSheet(sheet, columns, 3); // fija hasta el nombre del anuncio

    for (const campaign of campaigns) {
      for (const ad of campaign.metaAds || []) {
        sheet.addRow({
          reportStart: toLocalDate(ad.dateStart),
          reportStop: toLocalDate(ad.dateStop),
          adName: ad.adName,
          delivery: deliveryLabel(ad.delivery),
          attributionSetting: ad.attributionSetting || '-',
          results: ad.results,
          resultIndicator: ad.resultIndicator || '-',
          reach: ad.reach,
          frequency: ad.frequency,
          costPerResult: ad.costPerResult,
          adsetBudget: ad.adsetBudget,
          adsetBudgetType: budgetTypeLabel(ad.adsetBudgetType),
          spend: ad.spend,
          endTime: toLocalDate(ad.endTime),
          qualityRanking: rankingLabel(ad.qualityRanking),
          engagementRanking: rankingLabel(ad.engagementRanking),
          conversionRanking: rankingLabel(ad.conversionRanking),
          impressions: ad.impressions,
          cpm: ad.cpm,
          linkClicks: ad.linkClicks,
          shopClicks: ad.shopClicks,
          costPerLinkClick: ad.costPerLinkClick,
          linkCtr: ad.linkCtr,
          clicks: ad.clicks,
          ctr: ad.ctr,
          cpc: ad.cpc,
          landingPageViews: ad.landingPageViews,
          costPerLandingPageView: ad.costPerLandingPageView,
          initialResults: null,
          initialResultIndicator: null,
          campaignName: campaign.name,
          adsetName: ad.adsetName || '-'
        });
      }
    }

    if (sheet.rowCount === 1) {
      sheet.addRow({
        adName: 'Todavía no hay métricas por anuncio. Pulsa «Sincronizar con Meta» en la vista de Campañas.'
      });
    }
    return sheet;
  }

  #addAdsetsSheet(workbook, campaigns, currency) {
    const sheet = workbook.addWorksheet('Conjuntos de anuncios');
    const columns = adsetColumns(currency);
    styleSheet(sheet, columns, 3); // fija hasta el nombre del conjunto

    for (const campaign of campaigns) {
      // Cuántos anuncios cuelgan de cada conjunto: es la columna que explica
      // por qué un conjunto con presupuesto no gastó nada (no tiene anuncios).
      const adCountByAdset = new Map();
      for (const ad of campaign.metaAds || []) {
        if (!ad.adsetId) continue;
        adCountByAdset.set(String(ad.adsetId), (adCountByAdset.get(String(ad.adsetId)) || 0) + 1);
      }

      for (const set of campaign.metaAdsets || []) {
        sheet.addRow({
          reportStart: toLocalDate(set.dateStart),
          reportStop: toLocalDate(set.dateStop),
          adsetName: set.adsetName,
          delivery: deliveryLabel(set.delivery),
          attributionSetting: set.attributionSetting || '-',
          results: set.results,
          resultIndicator: set.resultIndicator || '-',
          reach: set.reach,
          frequency: set.frequency,
          costPerResult: set.costPerResult,
          budget: set.budget,
          budgetType: budgetTypeLabel(set.budgetType),
          spend: set.spend,
          startTime: toLocalDate(set.startTime),
          endTime: toLocalDate(set.endTime),
          optimizationGoal: set.optimizationGoal || '-',
          impressions: set.impressions,
          cpm: set.cpm,
          linkClicks: set.linkClicks,
          shopClicks: set.shopClicks,
          costPerLinkClick: set.costPerLinkClick,
          linkCtr: set.linkCtr,
          clicks: set.clicks,
          ctr: set.ctr,
          cpc: set.cpc,
          landingPageViews: set.landingPageViews,
          costPerLandingPageView: set.costPerLandingPageView,
          adCount: adCountByAdset.get(String(set.adsetId)) || 0,
          campaignName: campaign.name
        });
      }
    }

    if (sheet.rowCount === 1) {
      sheet.addRow({
        adsetName: 'Todavía no hay conjuntos de anuncios sincronizados. Pulsa «Sincronizar con Meta» en la vista de Campañas.'
      });
    }
    return sheet;
  }

  #addCampaignsSheet(workbook, campaigns, currency) {
    const sheet = workbook.addWorksheet('Campañas');
    const columns = campaignColumns(currency);
    styleSheet(sheet, columns, 1);

    for (const campaign of campaigns) {
      const m = campaign.metrics;
      sheet.addRow({
        name: campaign.name,
        status: STATUS_LABELS[campaign.status] || campaign.status,
        platform: campaign.platform,
        objective: campaign.objective || '-',
        source: campaign.source === 'meta' ? 'Meta Ads' : 'Manual',
        startDate: toLocalDate(campaign.startDate),
        endDate: toLocalDate(campaign.endDate),
        reportStart: toLocalDate(m.reportStart),
        reportStop: toLocalDate(m.reportStop),
        attributionSetting: m.attributionSetting || '-',
        metaResults: m.metaResults,
        metaResultIndicator: m.metaResultIndicator || '-',
        metaCostPerResult: m.metaCostPerResult,
        reach: m.reach,
        frequency: m.frequency,
        spend: m.metaSpend ?? m.spend,
        impressions: m.impressions,
        cpm: m.cpm,
        linkClicks: m.linkClicks,
        shopClicks: m.shopClicks,
        costPerLinkClick: m.costPerLinkClick,
        linkCtr: m.linkCtr,
        clicks: m.clicks,
        ctr: m.ctr,
        cpc: m.cpc,
        landingPageViews: m.landingPageViews,
        costPerLandingPageView: m.costPerLandingPageView,
        metaMessagingStarted: m.metaMessagingStarted,
        conversations: m.conversations,
        /*
         * Estaba DECLARADA como columna y nunca se escribía, así que
         * "Personas nuevas (CRM)" salía en blanco en todas las filas. Es
         * justamente el tercer nivel que separa la conversación del contacto
         * que NO estaba: sin ella, un anuncio de retargeting se lee tan
         * eficiente como uno que trae gente nueva.
         */
        newOpportunities: m.newOpportunities,
        responded: m.responded,
        noFirstResponse: m.noFirstResponse,
        qualified: m.qualified,
        setterQualified: m.setterQualified,
        setterDisqualified: m.setterDisqualified,
        setterUnreviewed: m.setterUnreviewed,
        appointments: m.appointments,
        attended: m.attended,
        appointmentsWithoutMeeting: m.appointmentsWithoutMeeting,
        won: m.won,
        lost: m.lost,
        discardedNoResponse: m.discardedNoResponse,
        discardedAfterContact: m.discardedAfterContact,
        lostInSales: m.lostInSales,
        viabilityHigh: m.viabilityHigh,
        viabilityMid: m.viabilityMid,
        viabilityLow: m.viabilityLow,
        viabilityUnset: m.viabilityUnset,
        // La calidad de las reuniones que ocurrieron. Se copia acá, que es el
        // paso que se olvidó con "Personas nuevas (CRM)" y la dejó en blanco
        // en todas las filas: una columna declarada y sin escribir es un cero.
        meetingQualityHigh: m.meetingQualityHigh,
        meetingQualityMid: m.meetingQualityMid,
        meetingQualityLow: m.meetingQualityLow,
        meetingQualityUnset: m.meetingQualityUnset,
        costPerHighQualityMeeting: m.costPerHighQualityMeeting,
        qualificationRate: m.qualificationRate,
        conversationToAppointmentRate: m.conversationToAppointmentRate,
        attendanceRate: m.attendanceRate,
        appointmentToWonRate: m.appointmentToWonRate,
        attendedToWonRate: m.attendedToWonRate,
        avgViability: m.avgViability,
        medianFirstResponseMin: m.medianFirstResponseMin,
        p90FirstResponseMin: m.p90FirstResponseMin,
        medianHumanResponseMin: m.medianHumanResponseMin,
        costPerConversation: m.costPerConversation,
        costPerAppointment: m.costPerAppointment,
        costPerAttended: m.costPerAttended,
        costPerWon: m.costPerWon,
        quotedLeads: m.quotedLeads,
        quotedValue: m.quotedValue,
        wonRevenue: m.wonRevenue,
        pactedRevenue: m.pactedRevenue,
        collectedRevenue: m.collectedRevenue,
        roas: m.roas,
        quotedToSpend: m.quotedToSpend,
        lastSyncedAt: campaign.lastSyncedAt
          ? new Date(campaign.lastSyncedAt).toLocaleString('es-PE')
          : 'Sin sincronizar'
      });
    }

    if (sheet.rowCount === 1) {
      sheet.addRow({ name: 'No hay campañas en el rango seleccionado.' });
    }
    return sheet;
  }
}
