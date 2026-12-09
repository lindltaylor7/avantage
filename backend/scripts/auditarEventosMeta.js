import { db } from '../db/connection.js';
import { MetaConversionsService } from '../services/metaConversionsService.js';
import { LEAD_ORIGIN_COLUMNS, leadOrigin } from '../services/leadOrigin.js';

/**
 * Las tres preguntas que marketing pidió por escrito el 08/12/2026 sobre los
 * eventos que el CRM le manda a Meta, más los dos pendientes que quedaron
 * abiertos del documento del 26/11.
 *
 * **Solo LEE.** No envía ningún evento, no toca ninguna ficha y no escribe en
 * ninguna tabla: es para contestar con números antes de cambiar nada.
 *
 * Uso:
 *   node backend/scripts/auditarEventosMeta.js [días]
 *
 * Contesta:
 *   1. Cuántos eventos se enviaron por tipo en los últimos N días
 *      (`QualifiedLead`, `LeadSubmitted`, `Purchase`), cuántos aceptó Meta y
 *      cuántos rechazó con su mensaje tal cual.
 *   2. Cuántos llevaban `ctwa_clid` y cuántos el `lead_id` del formulario.
 *   3. Qué porcentaje de los leads de anuncio de WhatsApp tienen el
 *      `ctwa_clid` guardado en la ficha.
 *   4. (T5) Los leads cuyo origen quedó en "Otro", o sea sin ninguna evidencia
 *      de de dónde salieron.
 *   5. (T7) Si las ventas ganadas cuadran con su fecha de cierre.
 *
 * El `ctwa_clid` no se imprime: identifica un clic y no hay razón para dejarlo
 * entero en la consola de nadie. Los teléfonos y los correos tampoco.
 */

const dias = Number(process.argv[2]) || 30;

function tabla(filas, columnas) {
  if (!filas.length) {
    console.log('   (ninguna fila)');
    return;
  }
  const anchos = columnas.map((c) => Math.max(c.label.length, ...filas.map((f) => String(f[c.key] ?? '').length)));
  const linea = (celdas) => '   ' + celdas.map((v, i) => String(v ?? '').padEnd(anchos[i])).join('  ');
  console.log(linea(columnas.map((c) => c.label)));
  console.log('   ' + anchos.map((a) => '─'.repeat(a)).join('  '));
  for (const fila of filas) console.log(linea(columnas.map((c) => fila[c.key])));
}

const service = new MetaConversionsService();
const config = service.config();

console.log(`\n═══ Eventos hacia Meta · últimos ${dias} días ═══\n`);
console.log('▶ Configuración');
console.log(`   Integración: ${config.enabled ? 'encendida' : 'APAGADA (faltan credenciales en el .env)'}`);
console.log(`   Conjunto de CRM (formularios): ${config.datasetId || 'sin configurar'}`);
console.log(`   Conjunto de mensajería (Click-to-WhatsApp): ${config.messagingDatasetId || 'SIN CONFIGURAR'}`);
if (!config.messagingDatasetId) {
  console.log('   ⚠️  Sin ese conjunto, la mitad de Click-to-WhatsApp queda apagada: Meta acepta el');
  console.log('      evento en el conjunto de CRM y NO lo atribuye a ningún anuncio, sin dar error.');
}
console.log(`   Identidad del canal: page_id ${config.messagingPageId || '—'} / waba_id ${config.messagingWabaId || '—'}`);
console.log(`   Versión de la Graph API: ${config.version}`);

let report = null;
try {
  report = await service.report({ days: dias });
} catch (error) {
  console.log(`\n❌ No se pudieron leer los eventos: ${error.message}`);
  if (error.code === 'ER_NO_SUCH_TABLE') {
    console.log('   Faltan las tablas de conversiones: ejecuta `npm run migrate` en este entorno.');
  }
}

if (report) {
  console.log('\n▶ 1 y 2 · Qué se envió, por tipo de evento');
  tabla(report.eventos, [
    { key: 'evento', label: 'Evento' },
    { key: 'enviados', label: 'Aceptados' },
    { key: 'errores', label: 'Rechazados' },
    { key: 'omitidos', label: 'No enviados' },
    { key: 'por_ctwa_clid', label: 'Con ctwa_clid' },
    { key: 'por_lead_id', label: 'Con lead_id' }
  ]);
  if (!report.eventos.length) {
    console.log('   No se envió NADA en el período. Si la integración está encendida, lo que falta');
    console.log('   es que algún lead de Meta cambie de etapa o se marque como calificado.');
  }

  console.log('\n▶ Rechazos de Meta, con su mensaje tal cual');
  tabla(report.rechazos, [
    { key: 'evento', label: 'Evento' },
    { key: 'veces', label: 'Veces' },
    { key: 'motivo', label: 'Mensaje de Meta' }
  ]);
  /*
   * El aviso que importa de esta corrida: `QualifiedLead` es nuevo y puede que
   * Meta no acepte ese nombre con `action_source: business_messaging`. Si está
   * rechazado, el mensaje de arriba lo dice y el arreglo no es inventarle un
   * reemplazo — mandarlo como `LeadSubmitted` haría que la calificación y la
   * cita contaran como el mismo evento y se perdería justo la señal nueva.
   */
  const qualified = report.eventos.find((e) => e.evento === 'QualifiedLead');
  if (qualified && qualified.errores > 0 && qualified.enviados === 0) {
    console.log('\n   ⚠️  QualifiedLead se está rechazando SIEMPRE. Lo más probable es que Meta no');
    console.log('      acepte ese nombre con action_source=business_messaging (ver el mensaje de');
    console.log('      arriba). Es el riesgo que quedó declarado al implementarlo.');
  }

  const c = report.ctwa_clid_en_fichas;
  console.log('\n▶ 3 · El ctwa_clid en las fichas');
  console.log(`   Leads que vinieron de un anuncio de WhatsApp: ${c.leads_de_anuncio_whatsapp}`);
  console.log(`   De esos, con el click id guardado: ${c.con_clid}`
    + (c.porcentaje === null ? ' (no hay con qué medir el porcentaje)' : ` (${c.porcentaje}%)`));
  if (c.porcentaje !== null && c.porcentaje < 90) {
    console.log('   ⚠️  Sin el click id, esos leads NO se pueden reportar por Click-to-WhatsApp.');
    console.log('      Es del proveedor de WhatsApp: hay que revisar que reenvíe el referral entero');
    console.log('      (ver backend/scripts/diagnosticarCtwa.js).');
  }
}

// ─────────────────────────── T5 · Leads sin origen ──────────────────────────

console.log('\n═══ T5 · Leads cuyo origen quedó en "Otro" ═══\n');
/*
 * "Otro" significa que NO hay ninguna evidencia del origen de ese lead. Es
 * deliberado que no diga "Meta": el origen se escribe una vez, con la
 * evidencia que lo prueba, y rellenarlo por descarte fue justo lo que acreditó
 * a TikTok ventas que no trajo. Se corrige completando su evidencia, no
 * cambiándole la plataforma.
 */
const columnas = ['id', 'full_name', 'status', 'created_at', 'source',
  ...LEAD_ORIGIN_COLUMNS.filter((col) => col !== 'created_at')];
const candidatos = await db('leads')
  .whereNull('meta_ad_id')
  .whereNull('tiktok_ad_id')
  .whereNull('ctwa_ad_id')
  .orderBy('created_at', 'desc')
  .limit(500)
  .select(columnas);

const sinOrigen = candidatos.filter((lead) => leadOrigin(lead).platform === 'Otro');
console.log(`▶ Revisados los ${candidatos.length} leads más recientes sin columnas de anuncio.`);
console.log(`▶ Con plataforma "Otro": ${sinOrigen.length}`);
tabla(sinOrigen.slice(0, 20).map((l) => ({
  id: l.id,
  nombre: l.full_name || '(sin nombre)',
  etapa: l.status,
  alta: String(l.created_at).slice(0, 10),
  // El texto libre del canal es el último recurso de `leadOrigin()`: si está
  // vacío, no hay absolutamente nada con lo que saber de dónde salió.
  source: l.source || '(vacío)'
})), [
  { key: 'id', label: 'Lead' },
  { key: 'nombre', label: 'Nombre' },
  { key: 'etapa', label: 'Etapa' },
  { key: 'alta', label: 'Alta' },
  { key: 'source', label: 'Canal escrito a mano' }
]);
if (sinOrigen.length > 20) console.log(`   … y ${sinOrigen.length - 20} más.`);

// ──────────────── T7 · Ganados contra su fecha de cierre ────────────────────

console.log('\n═══ T7 · Ventas ganadas y su fecha de cierre ═══\n');
/*
 * La "Fecha de cierre" del exportable es el `created_at` del PROYECTO: el
 * proyecto nace al ganar el lead, así que es el único momento datado de ese
 * hecho — `leads.status` dice que está ganado pero no desde cuándo. Lo que se
 * comprueba acá es que todo ganado tenga ese proyecto: uno sin proyecto sale
 * en la hoja con la celda vacía y no se puede fechar.
 */
const ganados = await db('leads as l')
  .leftJoin('projects as p', 'p.lead_id', 'l.id')
  .whereIn('l.status', ['ganado'])
  .select('l.id', 'l.full_name', 'l.status', 'l.total_amount', 'p.id as project_id', 'p.created_at as closed_at');

const sinProyecto = ganados.filter((g) => !g.project_id);
console.log(`▶ Leads en la etapa "ganado": ${ganados.length}`);
console.log(`▶ Con proyecto abierto (o sea, con fecha de cierre): ${ganados.length - sinProyecto.length}`);
console.log(`▶ SIN proyecto: ${sinProyecto.length}`);
if (sinProyecto.length) {
  console.log('   Estos salen en el exportable con "Fecha de cierre" vacía. El proyecto nace al');
  console.log('   ganar el lead, así que un ganado sin proyecto es una venta que se marcó a mano');
  console.log('   sin pasar por el cierre.');
  tabla(sinProyecto.slice(0, 20).map((g) => ({
    id: g.id, nombre: g.full_name || '(sin nombre)', monto: g.total_amount ?? 'sin precio'
  })), [
    { key: 'id', label: 'Lead' },
    { key: 'nombre', label: 'Nombre' },
    { key: 'monto', label: 'Precio pactado' }
  ]);
}

/*
 * Y al revés: proyectos abiertos cuyo lead ya no dice "ganado". Es la otra
 * mitad y es la que el reporte del 23/11/2026 encontró: el exportable los
 * cuenta como ventas cerradas por el proyecto abierto (`isWonLead`), así que la
 * cifra está bien — lo que puede estar mal es dónde quedó la tarjeta.
 */
const proyectosSinGanado = await db('projects as p')
  .join('leads as l', 'l.id', 'p.lead_id')
  .whereNot('l.status', 'ganado')
  .count('* as n')
  .first();
console.log(`\n▶ Proyectos abiertos cuyo lead NO dice "ganado": ${Number(proyectosSinGanado?.n || 0)}`);
console.log('   El exportable los cuenta igual como venta cerrada (por el proyecto abierto), así');
console.log('   que la cifra de ventas está bien. Lo que conviene revisar es la etapa de su tarjeta');
console.log('   con backend/scripts/diagnosticarEtapaGanadora.js.');

console.log('');
await db.destroy();
