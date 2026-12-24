import { test } from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs';
import ExcelJS from 'exceljs';

import { CampaignExportService, LEAD_TRAIL_SCHEMA_VERSION } from '../campaignExportService.js';
import { MAX_CELL_CHARS } from '../leadMessageTrail.js';

/**
 * La hoja «Mensajes» y las columnas que se le agregaron a «Ruta de leads».
 *
 * Lo que fijan estas pruebas es sobre todo lo que NO se puede colapsar: una
 * columna declarada que nunca se escribe (el fallo que dejó «Motivo de la
 * pérdida» diciendo «Sin registrar» en 511 filas y que ya había dejado en
 * blanco «Citas agendadas»), un dato que el CRM no tiene y que la hoja afirma
 * igual, un texto recortado sin avisar, y una nota interna leída como algo que
 * se le dijo al cliente.
 */

/** Las columnas de la hoja de mensajes, en el orden que pidió la dirección. */
const COLUMNAS_MENSAJES = [
  'ID del lead', 'Teléfono', 'ID de origen', 'N.º de mensaje', 'Fecha y hora',
  'Dirección', 'Quién lo envió', 'Tipo', 'Texto', 'Canal', 'Etapa del lead al exportar'
];

function readSheet(sheet) {
  if (!sheet) return [];
  const headers = sheet.getRow(1).values.slice(1);
  const rows = [];
  sheet.eachRow((row, i) => {
    if (i === 1) return;
    const values = row.values.slice(1);
    rows.push(Object.fromEntries(headers.map((h, k) => [h, values[k]])));
  });
  return rows;
}

/** Un lead de formulario con la ficha completa que ahora publica la hoja. */
function leadConFicha(extra = {}) {
  return {
    leadId: 777,
    name: 'Lucía Quispe',
    phone: '987654321',
    origin: 'Formulario',
    channel: 'Formulario',
    platform: 'Meta',
    paid: true,
    university: 'Universidad Nacional del Centro del Perú',
    academicStatus: 'Egresado',
    academicCycle: null,
    academicLevel: 'Pregrado',
    // Los tres datos ya resueltos por `leadProfileFacts` en campaignService.
    graduationYear: 2009,
    hasBachelor: false,
    age: 34,
    inboundMessages: 7,
    additionalNotes: 'Llegó por el formulario. Pregunta por el precio.',
    setterNotes: [
      { body: 'La llamé, no contestó.', author_name: 'Mishel', created_at: '2026-11-20T15:00:00.000Z' },
      { body: 'Quedó en avisar el lunes.', author_name: 'Edmi', created_at: '2026-11-24T19:30:00.000Z' }
    ],
    lossStage: 'descartado_tras_contacto',
    lossReason: 'precio_elevado',
    // La derivada del tablero y la marca de la persona, que ahora son dos.
    qualified: true,
    setterQualified: null,
    hasCtwaClid: true,
    metaEvents: [
      { eventName: 'QualifiedLead', at: '2026-12-07T15:00:00.000Z' },
      { eventName: 'LeadSubmitted', at: '2026-12-08T15:00:00.000Z' }
    ],
    metaLastAttempt: { state: 'enviado', reason: null, at: '2026-12-08T15:00:00.000Z' },
    ...extra
  };
}

/** Lo que devuelve el servicio de mensajes para esa conversación. */
function entregaDeMensajes(extra = {}) {
  return {
    rows: [
      {
        leadId: 777,
        phone: '987654321',
        contactId: '51987654321',
        adSourceId: '52612751062205',
        seq: 1,
        at: '2026-12-08T14:17:05.000Z',
        direction: 'Entrante',
        sender: 'Lead',
        type: 'Texto',
        text: 'Hola, egresé el 2009 de la UNCP 😊',
        channel: 'WhatsApp',
        stage: 'No Califica / Sin Resp.'
      },
      {
        leadId: 777,
        phone: '987654321',
        contactId: '51987654321',
        adSourceId: '52612751062205',
        seq: 2,
        at: '2026-12-08T14:17:25.000Z',
        direction: 'Saliente',
        sender: 'Avan',
        type: 'Texto',
        text: '¡Hola! Con gusto te ayudo.',
        channel: 'WhatsApp',
        stage: 'No Califica / Sin Resp.'
      },
      {
        leadId: 777,
        phone: '987654321',
        contactId: null,
        adSourceId: null,
        seq: 3,
        at: '2026-12-08T14:30:00.000Z',
        direction: 'Interno',
        sender: 'Mishel',
        type: 'Nota interna',
        text: 'La llamé: egresó hace años, no califica.',
        channel: 'Nota interna',
        stage: 'No Califica / Sin Resp.'
      },
      {
        // Una conversación que nadie registró como lead: se publica igual.
        leadId: null,
        phone: 'PE.2379096279586501',
        contactId: 'PE.2379096279586501',
        adSourceId: null,
        seq: 1,
        at: '2026-12-08T15:00:00.000Z',
        direction: 'Entrante',
        sender: 'Lead',
        type: 'Audio',
        text: '[audio sin transcribir]',
        channel: 'WhatsApp',
        stage: null
      }
    ],
    totalFilas: 4,
    filas: 4,
    offset: 0,
    limites: { filas_por_entrega: 120000, desde_el: 'sin piso: todo el historial' },
    avisos: [],
    resumen: { mensajes: 3, notas_internas: 1, filas: 4, conversaciones: 2, leads: 1, sin_lead: 1 },
    ...extra
  };
}

async function build({ leadTrail = [], mensajes = null, includeMessages = true, topeEnElLibro } = {}) {
  const service = new CampaignExportService({
    campaignService: {
      async getPerformance() { return { campaigns: [], leadTrail }; }
    },
    leadMessageTrailService: mensajes
      ? { async list() { return mensajes; } }
      : null,
    // El tope se inyecta para poder probar el corte sin armar un libro de
    // 50.001 filas: esa prueba costaba más que todo el resto de la suite.
    ...(topeEnElLibro === undefined ? {} : { messagesInBookLimit: topeEnElLibro })
  });

  const { workbook, filename, messagesFile } = await service.buildWorkbook({ includeMessages });
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mensajes-'));
  const file = path.join(dir, filename);
  await workbook.xlsx.writeFile(file);

  const leido = new ExcelJS.Workbook();
  await leido.xlsx.readFile(file);

  let aparte = null;
  if (messagesFile) {
    const file2 = path.join(dir, messagesFile.filename);
    await messagesFile.workbook.xlsx.writeFile(file2);
    aparte = new ExcelJS.Workbook();
    await aparte.xlsx.readFile(file2);
  }
  fs.rmSync(dir, { recursive: true, force: true });
  return { workbook: leido, filename, messagesFile, aparte };
}

// ────────────────────────────── La hoja nueva ───────────────────────────────

test('la hoja "Mensajes" trae sus columnas en el orden pedido', async () => {
  const { workbook } = await build({ leadTrail: [leadConFicha()], mensajes: entregaDeMensajes() });
  const sheet = workbook.getWorksheet('Mensajes');

  assert.ok(sheet, 'la hoja debería existir');
  assert.deepEqual(sheet.getRow(1).values.slice(1), COLUMNAS_MENSAJES);
});

test('una fila por mensaje, numerada dentro de la conversación del lead', async () => {
  const { workbook } = await build({ leadTrail: [leadConFicha()], mensajes: entregaDeMensajes() });
  const filas = readSheet(workbook.getWorksheet('Mensajes'));

  assert.equal(filas.length, 4);
  assert.deepEqual(filas.map((f) => f['N.º de mensaje']), [1, 2, 3, 1]);
  assert.equal(filas[0]['Quién lo envió'], 'Lead');
  assert.equal(filas[0]['Texto'], 'Hola, egresé el 2009 de la UNCP 😊', 'los emojis viajan tal cual');
  assert.equal(filas[1]['Quién lo envió'], 'Avan');
});

test('una nota interna NO se escribe como saliente', async () => {
  /*
   * El lead nunca la vio. Leerla como algo que se le dijo al cliente es el peor
   * error posible en una hoja con la que se escriben guiones.
   */
  const { workbook } = await build({ leadTrail: [leadConFicha()], mensajes: entregaDeMensajes() });
  const nota = readSheet(workbook.getWorksheet('Mensajes'))[2];

  assert.equal(nota['Dirección'], 'Interno');
  assert.equal(nota['Tipo'], 'Nota interna');
  assert.equal(nota['Quién lo envió'], 'Mishel');
});

test('la fecha lleva segundos y es hora de Lima', async () => {
  const { workbook } = await build({ leadTrail: [leadConFicha()], mensajes: entregaDeMensajes() });
  const sheet = workbook.getWorksheet('Mensajes');
  const headers = sheet.getRow(1).values.slice(1);
  const col = headers.indexOf('Fecha y hora') + 1;
  const valor = sheet.getRow(2).getCell(col).value;

  assert.ok(valor instanceof Date, 'debería ser una fecha de Excel, no texto');
  // 14:17:05 UTC = 09:17:05 en Lima.
  assert.equal(valor.getHours(), 9);
  assert.equal(valor.getMinutes(), 17);
  assert.equal(valor.getSeconds(), 5, 'sin los segundos el orden no se puede comprobar');
  assert.equal(sheet.getColumn(col).numFmt, 'dd/mm/yyyy hh:mm:ss');
});

test('el lead y su teléfono cruzan con "Ruta de leads"', async () => {
  const { workbook } = await build({ leadTrail: [leadConFicha()], mensajes: entregaDeMensajes() });
  const ruta = readSheet(workbook.getWorksheet('Ruta de leads'));
  const mensajes = readSheet(workbook.getWorksheet('Mensajes'));

  assert.equal(ruta[0]['ID del lead'], '777');
  assert.equal(mensajes[0]['ID del lead'], '777');
  assert.equal(ruta[0]['Teléfono'], '987654321');
  assert.equal(mensajes[0]['Teléfono'], '987654321');
});

test('el ID de origen se llama igual en las dos hojas y llega entero', async () => {
  const { workbook } = await build({ leadTrail: [leadConFicha({ adSourceId: '52612751062205' })], mensajes: entregaDeMensajes() });
  const mensajes = readSheet(workbook.getWorksheet('Mensajes'));

  assert.equal(mensajes[0]['ID de origen'], '52612751062205');
  assert.equal(typeof mensajes[0]['ID de origen'], 'string', 'como texto: 14 dígitos');
});

test('una conversación sin ficha se publica y se dice, no se esconde', async () => {
  const { workbook } = await build({ leadTrail: [leadConFicha()], mensajes: entregaDeMensajes() });
  const filas = readSheet(workbook.getWorksheet('Mensajes'));

  assert.equal(filas[3]['ID del lead'], 'Sin lead en el CRM');
  assert.equal(filas[3]['Etapa del lead al exportar'], '-', 'sin ficha no hay etapa que completar');
  assert.equal(filas[3]['ID de origen'], '-');
});

test('la etapa del lead se repite en todas sus filas', async () => {
  // Es la etapa AL EXPORTAR y no la que tenía al escribir cada mensaje: es lo
  // que permite leer solo las conversaciones de los descartados.
  const { workbook } = await build({ leadTrail: [leadConFicha()], mensajes: entregaDeMensajes() });
  const filas = readSheet(workbook.getWorksheet('Mensajes')).slice(0, 3);

  for (const fila of filas) assert.equal(fila['Etapa del lead al exportar'], 'No Califica / Sin Resp.');
});

test('sin mensajes la hoja lo dice en vez de quedar en blanco', async () => {
  const { workbook } = await build({
    leadTrail: [leadConFicha()],
    mensajes: { ...entregaDeMensajes(), rows: [], totalFilas: 0, filas: 0 }
  });
  const filas = readSheet(workbook.getWorksheet('Mensajes'));

  assert.equal(filas.length, 1);
  assert.match(String(filas[0]['ID del lead']), /No hay mensajes/);
});

// ──────────────────── El archivo aparte y el permiso ────────────────────────

test('pasado el tope, los mensajes salen en un archivo aparte con el mismo corte', async () => {
  /*
   * El libro se arma entero en memoria y la dirección pidió que el archivo de
   * campañas no pase de 20 MB. El corte es por filas y no por bytes: el tamaño
   * del .xlsx solo se conoce después de comprimirlo, o sea después de haber
   * armado en memoria justo lo que se quería evitar.
   */
  const muchas = Array.from({ length: 3 }, (_, i) => ({
    leadId: 777, phone: '987654321', contactId: '51987654321', adSourceId: null,
    seq: i + 1, at: '2026-12-08T14:17:05.000Z', direction: 'Entrante', sender: 'Lead',
    type: 'Texto', text: `mensaje ${i}`, channel: 'WhatsApp', stage: 'Descartado'
  }));

  const { workbook, messagesFile, aparte } = await build({
    leadTrail: [leadConFicha()],
    mensajes: { ...entregaDeMensajes(), rows: muchas, totalFilas: muchas.length, filas: muchas.length },
    topeEnElLibro: 2
  });

  assert.equal(workbook.getWorksheet('Mensajes'), undefined, 'no va en el libro de campañas');
  assert.ok(messagesFile, 'debería venir el archivo aparte');
  assert.match(messagesFile.filename, /^mensajes-\d{4}-\d{2}-\d{2}\.xlsx$/);
  assert.ok(aparte.getWorksheet('Mensajes'), 'y la hoja va en ese archivo');

  // Y el libro de campañas dice dónde quedaron, en vez de omitirlas en silencio.
  const lectura = readSheet(workbook.getWorksheet('Cómo leer este libro'));
  const texto = lectura.map((r) => String(r['Qué dice'] || '')).join('\n');
  assert.match(texto, /archivo aparte/i);
});

test('sin el permiso la hoja no va, y la hoja de lectura dice por qué', async () => {
  const { workbook } = await build({ leadTrail: [leadConFicha()], mensajes: null, includeMessages: false });

  assert.equal(workbook.getWorksheet('Mensajes'), undefined);
  const lectura = readSheet(workbook.getWorksheet('Cómo leer este libro'));
  const fila = lectura.find((r) => String(r['Qué dice'] || '').includes('campaigns.messages'));
  assert.ok(fila, 'la hoja de lectura debería nombrar el permiso que falta');
});

test('los avisos del servicio se copian a la hoja de lectura', async () => {
  const { workbook } = await build({
    leadTrail: [leadConFicha()],
    mensajes: entregaDeMensajes({ avisos: ['Se entregaron 120000 de 240000 filas.'] })
  });
  const lectura = readSheet(workbook.getWorksheet('Cómo leer este libro'));
  const texto = lectura.map((r) => String(r['Qué dice'] || '')).join('\n');

  assert.match(texto, /120000 de 240000/);
});

test('si los mensajes fallan el libro sale igual, con el motivo escrito', async () => {
  const service = new CampaignExportService({
    campaignService: { async getPerformance() { return { campaigns: [], leadTrail: [leadConFicha()] }; } },
    leadMessageTrailService: { async list() { throw new Error('tabla inaccesible'); } }
  });
  const { workbook } = await service.buildWorkbook({ includeMessages: true });

  assert.ok(workbook.getWorksheet('Ruta de leads'), 'la ruta de leads sigue ahí');
  const lectura = readSheet(workbook.getWorksheet('Cómo leer este libro'));
  const texto = lectura.map((r) => String(r['Qué dice'] || '')).join('\n');
  assert.match(texto, /tabla inaccesible/);
});

// ─────────────── Las columnas nuevas de «Ruta de leads» ─────────────────────

test('la ficha académica se escribe: ninguna columna nueva queda declarada y vacía', async () => {
  const { workbook } = await build({ leadTrail: [leadConFicha()], mensajes: entregaDeMensajes() });
  const fila = readSheet(workbook.getWorksheet('Ruta de leads'))[0];

  assert.equal(fila['Universidad'], 'Universidad Nacional del Centro del Perú');
  assert.equal(fila['Grado de instrucción'], 'Egresado');
  assert.equal(fila['Nivel del trabajo'], 'Pregrado');
  assert.equal(fila['Año de egreso'], 2009);
  assert.equal(fila['Tiene bachiller'], 'No', 'egresado es "le falta el grado"');
  assert.equal(fila['Edad'], 34);
  assert.equal(fila['N.º de mensajes del lead'], 7);
  assert.equal(fila['Motivo de la pérdida'], 'Precio elevado');
});

test('«Calificado» dice lo que cuenta el tablero y la marca humana va aparte', async () => {
  /*
   * El fallo que esto cierra: la hoja publicaba la marca de una persona —vacía
   * en casi todos los leads— en una columna llamada «Calificado», así que decía
   * «Sin calificar» en las 596 filas mientras la cabecera del Setter Funnel
   * decía 7%. Dos preguntas distintas con el mismo nombre.
   */
  const { workbook } = await build({
    leadTrail: [leadConFicha(), leadConFicha({ leadId: 778, qualified: false, setterQualified: true })],
    mensajes: entregaDeMensajes()
  });
  const filas = readSheet(workbook.getWorksheet('Ruta de leads'));

  assert.equal(filas[0]['Calificado'], 'Sí');
  assert.equal(filas[0]['Calificado por una persona'], 'Sin calificar');
  assert.equal(filas[1]['Calificado'], 'No');
  assert.equal(filas[1]['Calificado por una persona'], 'Sí');
});

test('el cambio de significado de «Calificado» sube la versión del esquema', async () => {
  // Es exactamente para lo que existe esa versión: una columna que empieza a
  // contar otra cosa rompe la comparación con los archivos viejos.
  assert.equal(LEAD_TRAIL_SCHEMA_VERSION, 4);

  const { workbook } = await build({ leadTrail: [leadConFicha()], mensajes: entregaDeMensajes() });
  const fila = readSheet(workbook.getWorksheet('Ruta de leads'))[0];
  assert.equal(fila['Versión del esquema'], 4);
});

test('las tres columnas de verificación de Meta se escriben', async () => {
  const { workbook } = await build({ leadTrail: [leadConFicha()], mensajes: entregaDeMensajes() });
  const fila = readSheet(workbook.getWorksheet('Ruta de leads'))[0];

  assert.equal(fila['Tiene ctwa_clid'], 'Sí');
  assert.equal(fila['Eventos enviados a Meta'], 'QualifiedLead 07/12 · LeadSubmitted 08/12');
  assert.equal(fila['Estado del último envío'], 'Aceptado');
});

test('un rechazo de Meta viaja con su mensaje, y un omitido no es un rechazo', async () => {
  /*
   * El mensaje de Meta es lo único que dice qué hay que corregir. Y un
   * `omitido` —el lead no tenía atribución de Meta— no es un error: tratarlo
   * como tal mandaría a arreglar algo que está bien.
   */
  const { workbook } = await build({
    leadTrail: [
      leadConFicha({ metaLastAttempt: { state: 'error', reason: 'Invalid event name', at: '2026-12-08T15:00:00.000Z' } }),
      leadConFicha({ leadId: 778, metaEvents: [], metaLastAttempt: { state: 'omitido', reason: 'sin_atribucion_meta', at: null } }),
      leadConFicha({ leadId: 779, metaEvents: [], metaLastAttempt: null })
    ],
    mensajes: entregaDeMensajes()
  });
  const filas = readSheet(workbook.getWorksheet('Ruta de leads'));

  assert.equal(filas[0]['Estado del último envío'], 'Rechazado: Invalid event name');
  assert.match(String(filas[1]['Estado del último envío']), /^No enviado \(sin_atribucion_meta\)/);
  assert.equal(filas[1]['Eventos enviados a Meta'], 'Ninguno');
  assert.equal(filas[2]['Estado del último envío'], 'No enviado');
});

test('la bitácora de la setter sale completa, con fecha y autor de cada apunte', async () => {
  const { workbook } = await build({ leadTrail: [leadConFicha()], mensajes: entregaDeMensajes() });
  const fila = readSheet(workbook.getWorksheet('Ruta de leads'))[0];
  const notas = String(fila['Notas de la setter']);

  assert.match(notas, /Mishel/);
  assert.match(notas, /Edmi/);
  assert.match(notas, /La llamé, no contestó/);
  assert.match(notas, /20\/11\/2026/);
});

test('la hoja "Notas de seguimiento" trae una fila por nota, sin repetir las de un mismo lead', async () => {
  // Sin mensajes: las notas no dependen del permiso de las conversaciones.
  const { workbook } = await build({
    leadTrail: [leadConFicha(), leadConFicha(), leadConFicha({ leadId: 778, setterNotes: [] })],
    includeMessages: false
  });
  const filas = readSheet(workbook.getWorksheet('Notas de seguimiento'));

  assert.equal(filas.length, 2);
  assert.deepEqual(filas.map((f) => f.Autor), ['Mishel', 'Edmi']);
  assert.equal(filas[0]['ID del lead'], '777');
  assert.equal(filas[0].Lead, 'Lucía Quispe');
  assert.equal(filas[0].Nota, 'La llamé, no contestó.');
  // 15:00 UTC = 10:00 en Lima.
  assert.equal(filas[0]['Fecha y hora'].getHours(), 10);
});

test('sin ninguna nota la hoja lo dice en vez de salir vacía', async () => {
  const { workbook } = await build({ leadTrail: [leadConFicha({ setterNotes: [] })], includeMessages: false });
  const filas = readSheet(workbook.getWorksheet('Notas de seguimiento'));

  assert.equal(filas.length, 1);
  assert.match(filas[0].Nota, /tiene notas/);
});

test('sin notas la celda dice "-": una bitácora vacía no es un dato que falte', async () => {
  const { workbook } = await build({
    leadTrail: [leadConFicha({ setterNotes: [], additionalNotes: null })],
    mensajes: entregaDeMensajes()
  });
  const fila = readSheet(workbook.getWorksheet('Ruta de leads'))[0];

  assert.equal(fila['Notas de la setter'], '-');
  assert.equal(fila['Notas de la ficha'], '-');
});

test('el ciclo de un egresado dice "-": no le falta, no le corresponde', async () => {
  const { workbook } = await build({ leadTrail: [leadConFicha()], mensajes: entregaDeMensajes() });
  assert.equal(readSheet(workbook.getWorksheet('Ruta de leads'))[0]['Ciclo'], '-');
});

test('lo que no se pudo leer dice "sin dato" y no se deduce', async () => {
  const { workbook } = await build({
    leadTrail: [leadConFicha({ graduationYear: null, age: null, hasBachelor: null, university: null })],
    mensajes: entregaDeMensajes()
  });
  const fila = readSheet(workbook.getWorksheet('Ruta de leads'))[0];

  assert.equal(fila['Año de egreso'], 'sin dato');
  assert.equal(fila['Edad'], 'sin dato');
  assert.equal(fila['Tiene bachiller'], 'sin dato');
  assert.equal(fila['Universidad'], 'sin dato');
});

test('un contacto SIN ficha dice "-" en la ficha académica y no "sin dato"', async () => {
  const { workbook } = await build({
    leadTrail: [{ leadId: null, name: 'Sin ficha', phone: '999888777', platform: 'Meta', paid: true }],
    mensajes: entregaDeMensajes()
  });
  const fila = readSheet(workbook.getWorksheet('Ruta de leads'))[0];

  assert.equal(fila['ID del lead'], 'Sin lead en el CRM');
  assert.equal(fila['Universidad'], '-');
  assert.equal(fila['Año de egreso'], '-');
  assert.equal(fila['Edad'], '-');
  assert.equal(fila['N.º de mensajes del lead'], '-');
  assert.equal(fila['Tiene ctwa_clid'], '-');
});

test('un lead con ficha y sin mensajes dice 0, que es un cero de verdad', async () => {
  const { workbook } = await build({
    leadTrail: [leadConFicha({ inboundMessages: 0 })],
    mensajes: entregaDeMensajes()
  });
  assert.equal(readSheet(workbook.getWorksheet('Ruta de leads'))[0]['N.º de mensajes del lead'], 0);
});

test('una nota larguísima no se recorta en silencio', async () => {
  /*
   * Excel no admite más de 32.767 caracteres en una celda —un texto más largo
   * deja el libro sin poder abrirse—, así que ahí sí hay que cortar; lo que no
   * se puede hacer es cortar sin decirlo, que es lo que esta hoja hacía.
   */
  const { workbook } = await build({
    leadTrail: [leadConFicha({ additionalNotes: 'a'.repeat(MAX_CELL_CHARS + 500) })],
    mensajes: entregaDeMensajes()
  });
  const celda = String(readSheet(workbook.getWorksheet('Ruta de leads'))[0]['Notas de la ficha']);

  assert.ok(celda.length <= MAX_CELL_CHARS, 'tiene que entrar en la celda');
  assert.match(celda, /la nota completa tiene \d+ caracteres/);
});

test('las columnas nuevas van al FINAL: el contrato con marketing no se mueve', async () => {
  const { workbook } = await build({ leadTrail: [leadConFicha()], mensajes: entregaDeMensajes() });
  const headers = workbook.getWorksheet('Ruta de leads').getRow(1).values.slice(1);

  assert.equal(headers[0], 'Lead', 'la primera columna sigue siendo la de siempre');
  assert.equal(headers[1], 'Teléfono');
  assert.deepEqual(headers.slice(-15), [
    'ID del lead', 'Universidad', 'Año de egreso', 'Tiene bachiller', 'Edad',
    'Grado de instrucción', 'Ciclo', 'Nivel del trabajo',
    'Notas de la ficha', 'Notas de la setter', 'N.º de mensajes del lead',
    'Calificado por una persona',
    'Tiene ctwa_clid', 'Eventos enviados a Meta', 'Estado del último envío'
  ]);
});
