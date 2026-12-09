import { test } from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs';
import ExcelJS from 'exceljs';

import { CampaignExportService } from '../campaignExportService.js';
import { MESSAGE_TRAIL_FLOOR } from '../leadMessageTrail.js';

/**
 * La hoja "Mensajes" y las columnas de ficha que se le agregaron a "Ruta de
 * leads" el 08/12/2026.
 *
 * Lo que fijan estas pruebas es sobre todo lo que NO se puede colapsar: una
 * columna declarada que nunca se escribe (el fallo que dejó "Motivo de la
 * pérdida" diciendo "Sin registrar" en 450 filas y que ya había dejado en
 * blanco "Citas agendadas"), un dato que el CRM no tiene y que la hoja afirma
 * igual, y un recorte que el archivo no declara.
 */

/** Las columnas de la hoja de mensajes, en su orden exacto. */
const COLUMNAS_MENSAJES = [
  'ID del lead', 'Canal', 'Contacto (ID / teléfono)', 'Fecha y hora (Lima)',
  'Dirección', 'Quién lo envió', 'Tipo', 'Texto', 'Anuncio de origen (ID)'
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
    birthDate: '1998-03-20',
    additionalNotes: 'Llegó por el formulario. Pregunta por el precio.',
    setterNotes: [
      { body: 'La llamé, no contestó.', author_name: 'Mishel', created_at: '2026-11-20T15:00:00.000Z' },
      { body: 'Quedó en avisar el lunes.', author_name: 'Edmi', created_at: '2026-11-24T19:30:00.000Z' }
    ],
    lossStage: 'descartado_tras_contacto',
    lossReason: 'precio_elevado',
    qualified: false,
    ...extra
  };
}

/** Lo que devuelve el servicio de mensajes para esa conversación. */
function entregaDeMensajes(extra = {}) {
  return {
    rows: [
      {
        leadId: 777,
        channel: 'WhatsApp',
        contactId: '51987654321',
        at: '2026-11-18T14:52:00.000Z',
        direction: 'Entrante (lead)',
        sender: 'Lead',
        type: 'Texto',
        text: 'Hola, soy egresada de la UNCP, necesito asesoría de tesis',
        adSourceId: '120210000123456789'
      },
      {
        leadId: 777,
        channel: 'WhatsApp',
        contactId: '51987654321',
        at: '2026-11-18T14:52:20.000Z',
        direction: 'Saliente',
        sender: 'Avan o app de WhatsApp',
        type: 'Texto',
        text: '¡Hola! Con gusto te ayudo.',
        adSourceId: '120210000123456789'
      },
      {
        // Una conversación que nadie registró como lead: se publica igual.
        leadId: null,
        channel: 'WhatsApp',
        contactId: 'PE.2379096279586501',
        at: '2026-11-19T10:00:00.000Z',
        direction: 'Entrante (lead)',
        sender: 'Lead',
        type: 'Audio',
        text: 'audio sin transcribir',
        adSourceId: null
      }
    ],
    totalFilas: 3,
    filas: 3,
    offset: 0,
    limites: { filas_por_entrega: 100000, desde_el: MESSAGE_TRAIL_FLOOR },
    avisos: [],
    resumen: { mensajes: 3, conversaciones: 2, leads: 1, sin_lead: 1 },
    ...extra
  };
}

async function build({ leadTrail = [], mensajes = null, includeMessages = true } = {}) {
  const service = new CampaignExportService({
    campaignService: {
      async getPerformance() { return { campaigns: [], leadTrail }; }
    },
    leadMessageTrailService: mensajes
      ? { async list() { return mensajes; } }
      : null
  });

  const { workbook, filename } = await service.buildWorkbook({ includeMessages });
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'mensajes-')), filename);
  await workbook.xlsx.writeFile(file);

  const leido = new ExcelJS.Workbook();
  await leido.xlsx.readFile(file);
  fs.rmSync(path.dirname(file), { recursive: true, force: true });
  return leido;
}

// ────────────────────────────── La hoja nueva ───────────────────────────────

test('la hoja "Mensajes" trae sus columnas en orden', async () => {
  const wb = await build({ leadTrail: [leadConFicha()], mensajes: entregaDeMensajes() });
  const sheet = wb.getWorksheet('Mensajes');

  assert.ok(sheet, 'la hoja debería existir');
  assert.deepEqual(sheet.getRow(1).values.slice(1), COLUMNAS_MENSAJES);
});

test('una fila por mensaje, con quién habló y qué dijo', async () => {
  const wb = await build({ leadTrail: [leadConFicha()], mensajes: entregaDeMensajes() });
  const filas = readSheet(wb.getWorksheet('Mensajes'));

  assert.equal(filas.length, 3);
  assert.equal(filas[0]['Quién lo envió'], 'Lead');
  assert.equal(filas[0]['Texto'], 'Hola, soy egresada de la UNCP, necesito asesoría de tesis');
  /*
   * El saliente sin autor no se atribuye al bot: un asesor escribiendo desde
   * la app de WhatsApp Business llega por el mismo camino.
   */
  assert.equal(filas[1]['Quién lo envió'], 'Avan o app de WhatsApp');
});

test('el ID del lead es el mismo de "Ruta de leads": es el único cruce', async () => {
  const wb = await build({ leadTrail: [leadConFicha()], mensajes: entregaDeMensajes() });
  const ruta = readSheet(wb.getWorksheet('Ruta de leads'));
  const mensajes = readSheet(wb.getWorksheet('Mensajes'));

  assert.equal(ruta[0]['ID del lead'], '777');
  assert.equal(mensajes[0]['ID del lead'], '777');
});

test('los ids viajan como texto y llegan enteros', async () => {
  const wb = await build({ leadTrail: [leadConFicha()], mensajes: entregaDeMensajes() });
  const filas = readSheet(wb.getWorksheet('Mensajes'));

  // 18 dígitos: leído como número, Excel le cambia los últimos.
  assert.equal(filas[0]['Anuncio de origen (ID)'], '120210000123456789');
  assert.equal(typeof filas[0]['Anuncio de origen (ID)'], 'string');
  // Y el `wa_id` que NO es un teléfono se publica tal cual.
  assert.equal(filas[2]['Contacto (ID / teléfono)'], 'PE.2379096279586501');
});

test('una conversación sin ficha se publica y se dice, no se esconde', async () => {
  /*
   * Es una persona que escribió, a la que el bot hasta le contestó, y que no
   * figura en ningún tablero. Esconderla es exactamente el fallo que
   * `orphanConversationService` vino a tapar.
   */
  const wb = await build({ leadTrail: [leadConFicha()], mensajes: entregaDeMensajes() });
  const filas = readSheet(wb.getWorksheet('Mensajes'));

  assert.equal(filas[2]['ID del lead'], 'Sin lead en el CRM');
});

test('una conversación que no nació de un anuncio dice "-" y no queda vacía', async () => {
  const wb = await build({ leadTrail: [leadConFicha()], mensajes: entregaDeMensajes() });
  const filas = readSheet(wb.getWorksheet('Mensajes'));

  assert.equal(filas[2]['Anuncio de origen (ID)'], '-');
});

test('sin mensajes la hoja lo dice en vez de quedar en blanco', async () => {
  const wb = await build({
    leadTrail: [leadConFicha()],
    mensajes: { ...entregaDeMensajes(), rows: [], totalFilas: 0, filas: 0 }
  });
  const filas = readSheet(wb.getWorksheet('Mensajes'));

  assert.equal(filas.length, 1);
  assert.match(String(filas[0]['ID del lead']), new RegExp(MESSAGE_TRAIL_FLOOR));
});

// ──────────────────── El permiso y la hoja de lectura ───────────────────────

test('sin el permiso la hoja no va, y la hoja de lectura dice por qué', async () => {
  const wb = await build({ leadTrail: [leadConFicha()], mensajes: null, includeMessages: false });

  assert.equal(wb.getWorksheet('Mensajes'), undefined);
  /*
   * Omitirla en silencio haría creer que no hay conversaciones registradas,
   * que es la conclusión opuesta a la verdadera.
   */
  const lectura = readSheet(wb.getWorksheet('Cómo leer este libro'));
  const fila = lectura.find((r) => String(r['Qué dice'] || '').includes('campaigns.messages'));
  assert.ok(fila, 'la hoja de lectura debería nombrar el permiso que falta');
});

test('la hoja de lectura publica cuántos mensajes entraron y desde cuándo', async () => {
  const wb = await build({ leadTrail: [leadConFicha()], mensajes: entregaDeMensajes() });
  const lectura = readSheet(wb.getWorksheet('Cómo leer este libro'));
  const texto = lectura.map((r) => `${r['Tema']} ${r['Qué dice']}`).join('\n');

  assert.match(texto, /3 mensajes de 2 conversaciones/);
  assert.match(texto, new RegExp(MESSAGE_TRAIL_FLOOR));
});

test('los avisos del servicio se copian a la hoja de lectura', async () => {
  /*
   * Un recorte que el consumidor tiene que descubrir restando filas es un
   * recorte que no se descubre: la misma regla del sobre de
   * `bridgeContract.js`.
   */
  const wb = await build({
    leadTrail: [leadConFicha()],
    mensajes: entregaDeMensajes({ avisos: ['Se entregaron 100000 de 240000 filas.'] })
  });
  const lectura = readSheet(wb.getWorksheet('Cómo leer este libro'));
  const texto = lectura.map((r) => String(r['Qué dice'] || '')).join('\n');

  assert.match(texto, /100000 de 240000/);
});

test('si los mensajes fallan el libro sale igual, con el motivo escrito', async () => {
  /*
   * El gasto y las ventas son lo que este archivo tiene que entregar sí o sí;
   * la conversación es una capa encima.
   */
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

// ─────────────── Las columnas nuevas de "Ruta de leads" ─────────────────────

test('la ficha académica se escribe: ninguna columna nueva queda declarada y vacía', async () => {
  /*
   * El fallo que motivó buena parte de esto: una columna declarada que nunca
   * se llena no rompe nada y se lee como un cero o como un "no". "Motivo de la
   * pérdida" salía "Sin registrar" en las 450 filas perdidas del corte del
   * 07/12/2026 porque `loss_reason` no se leía de la base.
   */
  const wb = await build({ leadTrail: [leadConFicha()], mensajes: entregaDeMensajes() });
  const fila = readSheet(wb.getWorksheet('Ruta de leads'))[0];

  assert.equal(fila['Universidad'], 'Universidad Nacional del Centro del Perú');
  assert.equal(fila['Grado de instrucción'], 'Egresado');
  assert.equal(fila['Nivel del trabajo'], 'Pregrado');
  assert.equal(fila['Motivo de la pérdida'], 'Precio elevado');
  assert.match(String(fila['Notas de la ficha']), /Pregunta por el precio/);
});

test('la bitácora de la setter sale completa, con fecha y autor de cada apunte', async () => {
  // Una bitácora de la que solo se ve el último apunte no dice cómo se llegó
  // ahí, que es justo lo que se viene a leer.
  const wb = await build({ leadTrail: [leadConFicha()], mensajes: entregaDeMensajes() });
  const fila = readSheet(wb.getWorksheet('Ruta de leads'))[0];
  const notas = String(fila['Notas de la setter']);

  assert.match(notas, /Mishel/);
  assert.match(notas, /Edmi/);
  assert.match(notas, /La llamé, no contestó/);
  assert.match(notas, /20\/11\/2026/);
});

test('el ciclo de un egresado dice "-": no le falta, no le corresponde', async () => {
  const wb = await build({ leadTrail: [leadConFicha()], mensajes: entregaDeMensajes() });
  const fila = readSheet(wb.getWorksheet('Ruta de leads'))[0];

  assert.equal(fila['Ciclo'], '-');
});

test('el año de egreso dice "sin dato" porque el CRM no lo tiene, y no se deduce', async () => {
  /*
   * No lo pregunta el formulario de Meta, ni el de TikTok, ni Avan, y
   * "Egresado" no dice desde cuándo. La columna se publica igual: si faltara
   * se leería como que el dato se perdió, y diciendo "sin dato" es exactamente
   * la pregunta que hay que llevarle al formulario.
   */
  const wb = await build({ leadTrail: [leadConFicha()], mensajes: entregaDeMensajes() });
  const fila = readSheet(wb.getWorksheet('Ruta de leads'))[0];

  assert.equal(fila['Año de egreso'], 'sin dato');

  const lectura = readSheet(wb.getWorksheet('Cómo leer este libro'));
  const texto = lectura.map((r) => `${r['Tema']} ${r['Qué dice']}`).join('\n');
  assert.match(texto, /Año de egreso/);
});

test('la edad sale de la fecha de nacimiento y dice "sin dato" cuando no está', async () => {
  const wb = await build({
    leadTrail: [leadConFicha(), leadConFicha({ leadId: 778, birthDate: null })],
    mensajes: entregaDeMensajes()
  });
  const filas = readSheet(wb.getWorksheet('Ruta de leads'));

  assert.ok(Number(filas[0]['Edad']) >= 27, 'nacida en 1998');
  assert.equal(filas[1]['Edad'], 'sin dato');
});

test('un contacto SIN ficha dice "-" en la ficha académica y no "sin dato"', async () => {
  /*
   * Las dos convenciones de la hoja: `-` es "no corresponde" y `sin dato` es
   * "esto debería estar y falta". A un contacto que nadie registró no hay a
   * quién pedirle la universidad.
   */
  const wb = await build({
    leadTrail: [{ leadId: null, name: 'Sin ficha', phone: '999888777', platform: 'Meta', paid: true }],
    mensajes: entregaDeMensajes()
  });
  const fila = readSheet(wb.getWorksheet('Ruta de leads'))[0];

  assert.equal(fila['ID del lead'], 'Sin lead en el CRM');
  assert.equal(fila['Universidad'], '-');
  assert.equal(fila['Año de egreso'], '-');
  assert.equal(fila['Edad'], '-');
  assert.equal(fila['Notas de la setter'], '-');
});

test('las columnas nuevas van al FINAL: el contrato con marketing no se mueve', async () => {
  /*
   * El importador de marketing busca las columnas por el nombre del
   * encabezado, pero no hay forma de comprobar desde acá que no haya además un
   * lector posicional. Correr 40 columnas para ganar comodidad de lectura es
   * un riesgo que no hace falta correr — el id va al final por eso.
   */
  const wb = await build({ leadTrail: [leadConFicha()], mensajes: entregaDeMensajes() });
  const headers = wb.getWorksheet('Ruta de leads').getRow(1).values.slice(1);

  assert.equal(headers[0], 'Lead', 'la primera columna sigue siendo la de siempre');
  assert.equal(headers[1], 'Teléfono');
  assert.deepEqual(headers.slice(-9), [
    'ID del lead', 'Universidad', 'Grado de instrucción', 'Ciclo', 'Nivel del trabajo',
    'Año de egreso', 'Edad', 'Notas de la ficha', 'Notas de la setter'
  ]);
});
