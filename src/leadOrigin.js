/**
 * ¿Este lead llegó llenando un formulario?
 *
 * Es el espejo para el navegador de `isFormLead()` en
 * `backend/services/leadOrigin.js`, y un test los compara caso por caso
 * (`backend/services/__tests__/formLeadMark.test.js`). El espejo existe porque
 * la tarjeta del tablero no puede cargarse el módulo de origen entero —resuelve
 * campañas, anuncios, evidencia y conflictos— para contestar un sí o un no que
 * se pregunta una vez por cada una de las dos mil tarjetas que dibuja.
 *
 * Allá la regla se define como «el canal del origen es Formulario», así que
 * reconoce sola la cuarta plataforma que se agregue. Acá hay que enumerar, y
 * por eso el test: lo que no se puede permitir es que el tablero deje de
 * resaltar un formulario que el resto del sistema sí cuenta como tal.
 *
 * Hoy son tres caminos, más un rescate:
 *
 *   1. El formulario instantáneo de **Meta** (`meta_leadgen_id` / `meta_form_id`).
 *   2. El formulario de **TikTok** (`tiktok_lead_id`).
 *   3. El **evaluador público** de la web, que no tiene columnas de atribución
 *      y se reconoce por su `source` — el mismo texto que escribe `createLead()`.
 *   4. Las fichas anteriores a esas columnas, que llevan el marcador del envío
 *      solo en las notas.
 *
 * Lo que NO cuenta es el clic en un anuncio que abre WhatsApp: ahí la persona
 * escribió un mensaje, no llenó nada, y el bot la atiende. Por eso no se deduce
 * de `source`: "Facebook Ads" lo lleva también quien llegó por ese camino.
 */

const TEXTO_EVALUADOR = ['chatbot', 'evaluador', 'formulario'];

function dice(source, palabras) {
  const texto = String(source || '')
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase();
  return palabras.some((palabra) => texto.includes(palabra));
}

export function cameFromForm(lead) {
  if (!lead) return false;

  if (lead.meta_leadgen_id || lead.meta_form_id) return true;
  if (lead.tiktok_lead_id) return true;

  const notas = String(lead.additional_notes || '');
  if (notas.includes('[Meta leadgen_id=') || notas.includes('[TikTok lead_id=')) return true;

  /*
   * El evaluador de la web. Se mira el `source` y solo para los leads SIN
   * atribución de anuncio: un lead con `ctwa_clid` dice "WhatsApp Directo" y no
   * tiene que entrar por acá, y uno de un anuncio ya salió arriba por su id.
   */
  if (lead.ctwa_clid || lead.ctwa_ad_id || lead.meta_ad_id || lead.tiktok_ad_id) return false;
  return dice(lead.source, TEXTO_EVALUADOR);
}
