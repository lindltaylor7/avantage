import { test } from 'node:test';
import assert from 'node:assert/strict';

import { CHANNELS, isFormLead, leadOrigin } from '../leadOrigin.js';
import { cameFromForm } from '../../../src/leadOrigin.js';

/**
 * «Llegó por formulario»: la regla del backend y su espejo en el navegador.
 *
 * De esto depende que la tarjeta del tablero se pinte para que alguien atienda
 * ese lead primero, y el lead de formulario es justo el que se enfría solo: al
 * de WhatsApp lo atiende el bot en el acto, mientras que el de formulario
 * —la mayoría de lo que entra por anuncios— espera a que alguien entre a
 * mirar.
 *
 * Son dos implementaciones a propósito. En el backend la regla se **define
 * como** el canal de `leadOrigin()`, así que reconoce sola la cuarta
 * plataforma que se agregue. En el navegador hay que enumerar los casos,
 * porque la tarjeta no puede cargarse el módulo de origen entero para
 * contestar un sí o un no dos mil veces. Este test es lo que impide que se
 * separen: el fallo sería silencioso —el tablero dejaría de resaltar un
 * formulario que el resto del sistema sí cuenta como tal— y no rompe nada.
 */

/** Los leads con los que se compara. Cada uno es un caso real del sistema. */
const CASOS = [
  ['formulario instantáneo de Meta', {
    origin_platform: 'Meta', meta_leadgen_id: '1234567890', meta_form_id: '99',
    meta_ad_id: '120210000000000001', source: 'Facebook Ads'
  }, true],

  ['formulario de TikTok', {
    origin_platform: 'TikTok', tiktok_lead_id: '7400000000000000001',
    tiktok_ad_id: '1790000000000000001', source: 'TikTok Ads'
  }, true],

  ['evaluador público de la web', { source: 'Chatbot Web' }, true],

  ['ficha vieja, con el envío solo en las notas', {
    additional_notes: 'Vino del formulario.\n\n[Meta leadgen_id=555]'
  }, true],

  ['ficha vieja de TikTok, solo en las notas', {
    additional_notes: '[TikTok lead_id=7400000000000000002]'
  }, true],

  // ── Los que NO son formulario ────────────────────────────────────────
  ['clic en anuncio que abre WhatsApp', {
    origin_platform: 'Meta', ctwa_clid: 'ARAbc123', ctwa_ad_id: '120210000000000002',
    source: 'WhatsApp Directo'
  }, false],

  ['WhatsApp orgánico', { source: 'WhatsApp Directo' }, false],

  ['mensaje directo de Instagram', { source: 'Instagram' }, false],

  ['alta manual desde el panel', { source: 'Base fría', created_by: 7 }, false],

  ['referido', { origin_platform: 'Referido', source: 'Referido por un cliente' }, false],

  ['sin nada', {}, false]
];

for (const [nombre, lead, esperado] of CASOS) {
  test(`${nombre}: el backend y el navegador contestan lo mismo`, () => {
    assert.equal(isFormLead(lead), esperado, `el backend dijo ${isFormLead(lead)}`);
    assert.equal(cameFromForm(lead), esperado, `el navegador dijo ${cameFromForm(lead)}`);
  });
}

test('sin lead ninguno de los dos lanza', () => {
  assert.equal(isFormLead(null), false);
  assert.equal(isFormLead(undefined), false);
  assert.equal(cameFromForm(null), false);
  assert.equal(cameFromForm(undefined), false);
});

test('la regla del backend ES el canal del origen, no una lista de columnas', () => {
  /*
   * La propiedad que hace que el backend no se pueda desincronizar de sí
   * mismo: todo lead cuyo canal sea «Formulario» queda marcado, sin que
   * `isFormLead()` nombre una sola plataforma. El día que se agregue la cuarta,
   * entra sola acá — y el test de arriba es el que obliga a acordarse del
   * espejo.
   */
  for (const [nombre, lead] of CASOS.map(([n, l]) => [n, l])) {
    if (leadOrigin(lead).channel === CHANNELS.form) {
      assert.equal(isFormLead(lead), true, nombre);
    }
  }
});

test('el clic a WhatsApp no se marca aunque venga de un anuncio', () => {
  /*
   * Es la distinción que justifica toda la función. Esa persona escribió un
   * mensaje y el bot la está atendiendo; el de formulario no habló con nadie.
   * Marcar los dos igual devolvería el tablero a donde estaba: media columna
   * resaltada y ninguna prioridad.
   */
  const ctwa = { origin_platform: 'Meta', ctwa_clid: 'AR123', ctwa_ad_id: '77', source: 'WhatsApp Directo' };
  assert.equal(leadOrigin(ctwa).channel, CHANNELS.whatsapp);
  assert.equal(isFormLead(ctwa), false);
  assert.equal(cameFromForm(ctwa), false);
});
