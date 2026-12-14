import { COMPANY, BRAND_MARK_CID } from './quotationDocument.js';
import { renderMergeFields, unsubscribeToken } from './emailAudience.js';

/**
 * El diseño del correo de marketing: UNA función que arma el HTML que sale.
 *
 * La vista previa de la pantalla y el envío llaman a **esta misma** función.
 * Con dos caminos —uno que dibuja la maqueta y otro que arma el correo— lo que
 * se aprueba en pantalla no es lo que llega, y en este módulo la vista previa
 * es la única forma de revisar algo antes de mandárselo a doscientas personas.
 * Es la misma regla por la que el comprobante de pago muestra como vista
 * previa el PDF que de verdad se adjunta.
 *
 * El HTML es de **tabla y con estilos en línea**, que en 2026 sigue siendo lo
 * único que se ve igual en Gmail, Outlook y el correo del teléfono: Outlook de
 * escritorio dibuja con el motor de Word, que ignora `flex`, `grid`, y buena
 * parte de lo que haría esto legible en un navegador. No es un descuido ni una
 * plantilla vieja — un correo maquetado con `<div>` y clases llega apilado y
 * sin color a una parte del público.
 */

const MAX_WIDTH = 600;

/** Escapa lo que la persona escribió antes de meterlo en el HTML. */
function esc(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * Las dos plantillas que se pueden elegir.
 *
 * Son dos y no un editor de bloques a propósito: lo que se pidió es poder ver
 * el diseño antes de mandarlo, y un armador libre vuelve a poner la maqueta en
 * manos de quien escribe el correo — que es como se llega a un correo que se
 * ve bien en la pantalla de quien lo redactó y roto en el teléfono del que lo
 * recibe. El catálogo es cerrado por la misma razón que `projectType`: de esta
 * palabra cuelga cómo se dibuja, y con una lista editable "simple", "sencillo"
 * y "básico" serían tres plantillas que no se pueden sumar.
 */
export const EMAIL_TEMPLATES = [
  {
    key: 'anuncio',
    label: 'Anuncio',
    description: 'Título grande, el texto y un botón. Para novedades y promociones.'
  },
  {
    key: 'carta',
    label: 'Carta',
    description: 'Sin título ni botón destacado: se lee como un correo escrito a mano.'
  }
];

export const DEFAULT_TEMPLATE = 'anuncio';

/** La plantilla del catálogo, o la de por defecto si no es ninguna. */
export function normalizeTemplate(value) {
  const clave = String(value ?? '').trim().toLowerCase();
  return EMAIL_TEMPLATES.some((t) => t.key === clave) ? clave : DEFAULT_TEMPLATE;
}

/**
 * El cuerpo escrito a mano, pasado a HTML.
 *
 * Se trabaja en **texto** y no en HTML libre: un cuadro de HTML en manos de
 * quien redacta es la otra forma de romper el correo en Outlook, y además
 * cualquier cosa pegada desde Word arrastra su propio marcado. Lo que se
 * respeta son los párrafos (una línea en blanco) y los saltos, que es lo que
 * la gente de verdad usa al escribir.
 */
function bodyToHtml(text) {
  const parrafos = String(text ?? '')
    .split(/\n\s*\n/)
    .map((bloque) => bloque.trim())
    .filter(Boolean);

  if (parrafos.length === 0) return '';

  return parrafos
    .map((bloque) => {
      const conSaltos = esc(bloque).replace(/\n/g, '<br />');
      return `<p style="margin:0 0 16px;font-size:16px;line-height:1.65;color:#0F172A;">${conSaltos}</p>`;
    })
    .join('');
}

/**
 * ¿El enlace del botón se puede poner en un correo?
 *
 * Acá sí se admite una dirección de afuera —al revés que el enlace de un aviso
 * al equipo, que tiene que ser una ruta del panel—: un correo de marketing
 * lleva al sitio, a un formulario o a un WhatsApp, y todos son de otro
 * dominio. Lo que se exige es el protocolo, porque lo guardado termina siendo
 * un `href`: un `javascript:` pegado ahí se ejecuta al hacer clic.
 */
export function normalizeActionUrl(value) {
  const crudo = String(value ?? '').trim();
  if (!crudo) return '';
  try {
    const url = new URL(crudo);
    return url.protocol === 'http:' || url.protocol === 'https:' ? url.toString() : '';
  } catch {
    return '';
  }
}

/**
 * Arma el correo de una campaña para UN destinatario.
 *
 * Recibe el destinatario y no solo la campaña porque el asunto y el cuerpo
 * llevan marcadores: el correo de cada persona es distinto, y la vista previa
 * tiene que mostrar el de alguien de verdad. Un `{{nombre}}` literal en la
 * pantalla no deja ver lo único que hay que revisar — cómo queda el saludo del
 * que no tiene nombre cargado.
 */
export function buildMarketingEmail(campaign, recipient, { baseUrl = '' } = {}) {
  const plantilla = normalizeTemplate(campaign?.template);
  const subject = renderMergeFields(campaign?.subject, recipient).trim();
  const preheader = renderMergeFields(campaign?.preheader, recipient).trim();
  const heading = renderMergeFields(campaign?.heading, recipient).trim();
  const body = renderMergeFields(campaign?.body, recipient);
  const actionUrl = normalizeActionUrl(campaign?.action_url);
  const actionLabel = String(campaign?.action_label ?? '').trim() || 'Ver más';

  const base = String(baseUrl || process.env.APP_BASE_URL || '').replace(/\/$/, '');
  const unsubUrl = `${base}/api/email-marketing/baja`
    + `?e=${encodeURIComponent(recipient?.email || '')}`
    + `&t=${unsubscribeToken(recipient?.email || '')}`;

  const htmlBody = bodyToHtml(body);

  const tituloHtml = plantilla === 'anuncio' && heading
    ? `<h1 style="margin:0 0 18px;font-family:Georgia,'Times New Roman',serif;font-size:26px;line-height:1.25;color:#0F172A;font-weight:700;">${esc(heading)}</h1>`
    : '';

  /*
   * El botón se dibuja con una tabla y no con un `<a>` suelto con relleno:
   * Outlook ignora el `padding` de un enlace, así que el "botón" le llega como
   * texto azul subrayado — el llamado a la acción del correo entero,
   * desaparecido en el cliente más usado en oficinas.
   */
  const botonHtml = actionUrl
    ? `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:8px 0 4px;">
         <tr>
           <td align="center" bgcolor="#2F7D5A" style="border-radius:8px;">
             <a href="${esc(actionUrl)}"
                style="display:inline-block;padding:13px 26px;font-family:'Segoe UI',Tahoma,sans-serif;font-size:15px;font-weight:600;color:#FFFFFF;text-decoration:none;border-radius:8px;">
               ${esc(actionLabel)}
             </a>
           </td>
         </tr>
       </table>`
    : '';

  const sedesHtml = COMPANY.offices
    .map((o) => `${esc(o.city)}: ${esc(o.address)}`)
    .join(' &nbsp;·&nbsp; ');

  const html = `<!doctype html>
<html lang="es">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width,initial-scale=1" />
<title>${esc(subject)}</title>
</head>
<body style="margin:0;padding:0;background:#F1F5F9;">
  <!-- El preheader es lo que la bandeja muestra al lado del asunto. Sin él,
       ahí aparece el primer texto del correo, que suele ser el nombre de la
       empresa del encabezado: dos veces lo mismo y ninguna pista de qué dice
       adentro. Va oculto en el cuerpo porque ese es el único sitio desde el
       que se puede escribir. -->
  <div style="display:none;max-height:0;overflow:hidden;opacity:0;mso-hide:all;">${esc(preheader)}</div>

  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:#F1F5F9;">
    <tr>
      <td align="center" style="padding:28px 12px;">
        <table role="presentation" width="${MAX_WIDTH}" cellpadding="0" cellspacing="0" border="0"
               style="width:100%;max-width:${MAX_WIDTH}px;background:#FFFFFF;border-radius:14px;overflow:hidden;border:1px solid #E2E8F0;">

          <tr>
            <td style="padding:22px 28px 0;">
              <img src="cid:${BRAND_MARK_CID}" alt="${esc(COMPANY.brandName)}" width="40" height="40"
                   style="display:block;border:0;width:40px;height:40px;" />
            </td>
          </tr>

          <tr>
            <td style="padding:20px 28px 26px;font-family:'Segoe UI',Tahoma,sans-serif;">
              ${tituloHtml}
              ${htmlBody}
              ${botonHtml}
            </td>
          </tr>

          <tr>
            <td style="padding:18px 28px 22px;border-top:1px solid #E2E8F0;font-family:'Segoe UI',Tahoma,sans-serif;font-size:12px;line-height:1.6;color:#64748B;">
              <strong style="color:#334155;">${esc(COMPANY.brandName)}</strong> &nbsp;·&nbsp; RUC ${esc(COMPANY.ruc)}<br />
              ${sedesHtml}
              <br /><br />
              <!-- La baja va en TODOS los correos del módulo y no detrás de una
                   casilla que se pueda desmarcar: sin ella, quien no quiere
                   recibir más no tiene otra forma de salir que marcar spam, y
                   eso le cuesta la entrega al resto de la lista. -->
              <a href="${esc(unsubUrl)}" style="color:#64748B;text-decoration:underline;">
                Darme de baja de estos correos
              </a>
            </td>
          </tr>

        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;

  /*
   * El texto plano no es un adorno: hay clientes que no dibujan HTML, y un
   * correo que llega vacío en esos es un correo perdido — y los filtros de
   * spam puntúan peor al que viene solo en HTML. Lleva el enlace del botón y
   * el de la baja escritos, porque ahí no hay nada en qué hacer clic.
   */
  const text = [
    heading && plantilla === 'anuncio' ? `${heading}\n` : '',
    String(body ?? '').trim(),
    actionUrl ? `\n${actionLabel}: ${actionUrl}` : '',
    `\n—\n${COMPANY.brandName} · RUC ${COMPANY.ruc}`,
    `Para dejar de recibir estos correos: ${unsubUrl}`
  ].filter(Boolean).join('\n');

  return { subject, html, text, unsubscribeUrl: unsubUrl };
}
