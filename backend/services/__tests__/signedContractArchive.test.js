import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_PAGE_SIZE,
  MAX_PAGE_SIZE,
  archiveRow,
  fileUrlFor,
  normalizeArchiveFilters
} from '../signedContractService.js';

/**
 * El módulo de Contratos Firmados: las reglas que deciden qué se consulta y
 * cómo se presenta cada fila, probadas sin base de datos.
 */

test('lo que no es un código posible vuelve como "sin filtro"', () => {
  /*
   * Los filtros viajan en la URL. Un valor inventado tiene que llegar a la
   * consulta como "no filtres por esto" y no como un pedazo de texto: es la
   * misma regla de `parseActor()` y `parseOrigin()` en el Reporte de Leads.
   */
  const filtros = normalizeArchiveFilters({ source: 'pdf', tie: 'quizas', from: 'ayer', to: '' });
  assert.equal(filtros.source, null);
  assert.equal(filtros.tie, null);
  assert.equal(filtros.from, null);
  assert.equal(filtros.to, null);

  const validos = normalizeArchiveFilters({ source: 'enlace', tie: 'atado', from: '2026-11-01' });
  assert.equal(validos.source, 'enlace');
  assert.equal(validos.tie, 'atado');
  assert.equal(validos.from, '2026-11-01');
});

test('un rango de fechas al revés se usa igual, no devuelve vacío', () => {
  // Un rango invertido que no devuelve nada se lee como "la pantalla está rota".
  const filtros = normalizeArchiveFilters({ from: '2026-12-31', to: '2026-01-01' });
  assert.equal(filtros.from, '2026-01-01');
  assert.equal(filtros.to, '2026-12-31');
});

test('la paginación tiene piso y techo', () => {
  assert.equal(normalizeArchiveFilters({}).page, 1);
  assert.equal(normalizeArchiveFilters({ page: '0' }).page, 1);
  assert.equal(normalizeArchiveFilters({ page: '-4' }).page, 1);
  assert.equal(normalizeArchiveFilters({}).pageSize, DEFAULT_PAGE_SIZE);
  // Sin tope, un `pageSize=100000` descarga el archivo entero de una.
  assert.equal(normalizeArchiveFilters({ pageSize: '100000' }).pageSize, MAX_PAGE_SIZE);
});

test('la descarga cuelga del LEAD y no del documento suelto', () => {
  /*
   * El id del lead viaja en la ruta porque es lo que permite comprobar que el
   * documento sea de ESE lead y no solo que exista — el mismo cuidado que la
   * ruta de adjuntos de WhatsApp. La arma el servidor para que la pantalla no
   * tenga una segunda copia de la forma de la ruta.
   */
  assert.equal(
    fileUrlFor({ id: 9, lead_id: 412, file_filename: 'abc.pdf' }),
    '/api/leads/412/signed-contracts/9/file'
  );
  // Un documento guardado como enlace no se descarga del panel: no es nuestro.
  assert.equal(fileUrlFor({ id: 9, lead_id: 412, external_url: 'https://drive.google.com/x' }), null);
});

test('cada fila dice de quién es y a qué tablero manda', () => {
  const stageOf = (lead) => ({
    status: lead.status,
    label: 'Ganado',
    board: lead.sales_funnel_at ? 'ventas' : 'setter'
  });

  const fila = archiveRow({
    id: 3,
    lead_id: 77,
    contract_id: 12,
    contract_title: 'Contrato de servicios',
    contract_status: 'firmado',
    title: 'Adenda 1',
    file_filename: 'x.pdf',
    file_original_name: 'adenda.pdf',
    signed_at: new Date(2026, 10, 3),
    lead_name: 'Rodrigo Medina',
    lead_status: 'ganado',
    lead_sales_funnel_at: '2026-10-02 10:00:00'
  }, stageOf);

  assert.equal(fila.title, 'Adenda 1');
  assert.equal(fila.source, 'archivo');
  assert.equal(fila.signed_at, '2026-11-03');
  assert.equal(fila.contract_status, 'firmado');
  assert.equal(fila.lead.name, 'Rodrigo Medina');
  assert.equal(fila.lead.stage.board, 'ventas');
  assert.equal(fila.file_url, '/api/leads/77/signed-contracts/3/file');
});

test('un lead sin nombre se nombra por su id y no queda en blanco', () => {
  // Una fila sin cliente no se puede buscar ni abrir: el id es lo único que
  // siempre está, y es como se nombra un lead entre pantallas ("el #412").
  const fila = archiveRow({ id: 1, lead_id: 412, external_url: 'https://drive.google.com/x' });
  assert.equal(fila.lead.name, 'Lead #412');
  assert.equal(fila.lead.stage, null);
  assert.equal(fila.source, 'enlace');
});
