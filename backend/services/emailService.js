import { fileURLToPath } from 'url';
import nodemailer from 'nodemailer';
import dotenv from 'dotenv';
import { BRAND_MARK_CID, BRAND_MARK_PATH, buildQuotationDocument, formatQuoteNumber } from './quotationDocument.js';
import { formatReceiptNumber } from './paymentReceiptDocument.js';
import { buildPaymentReceiptPdf, receiptPdfFilename } from './paymentReceiptPdf.js';
dotenv.config();

/** Escapa la nota libre del asesor antes de meterla en el cuerpo HTML. */
function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * Servicio para formatear y enviar el informe de viabilidad de tesis por correo electrónico
 */
export class EmailService {
  constructor() {
    this.transporter = null;
    this.initPromise = this.initializeTransporter();
  }

  /**
   * Configura el transportador de correo (SMTP real o Ethereal Mail automático)
   */
  async initializeTransporter() {
    const host = process.env.SMTP_HOST;
    const port = parseInt(process.env.SMTP_PORT || '587', 10);
    const user = process.env.SMTP_USER;
    const pass = process.env.SMTP_PASS;

    if (host && user && pass) {
      this.transporter = nodemailer.createTransport({
        host,
        port,
        secure: port === 465,
        auth: { user, pass }
      });
      console.log('✅ Nodemailer configurado con servidor SMTP:', host);
      return { isEthereal: false };
    } else {
      // Crear cuenta de pruebas instantánea en Ethereal
      try {
        const testAccount = await nodemailer.createTestAccount();
        this.transporter = nodemailer.createTransport({
          host: 'smtp.ethereal.email',
          port: 587,
          secure: false,
          auth: {
            user: testAccount.user,
            pass: testAccount.pass
          }
        });
        console.log('ℹ️ Nodemailer usando cuenta de prueba Ethereal:', testAccount.user);
        return { isEthereal: true, user: testAccount.user };
      } catch (err) {
        console.warn('⚠️ No se pudo inicializar Ethereal Mail, los correos se simularán localmente:', err.message);
        return { isEthereal: true, simulated: true };
      }
    }
  }

  /**
   * Genera el contenido HTML del reporte de tesis
   */
  buildHtmlReport(reportData) {
    const { topic, academicLevel, fieldOfStudy, timestamp, embeddingInfo, priorityAlignments, evaluation } = reportData;
    const dateFormatted = new Date(timestamp).toLocaleDateString('es-PE', {
      weekday: 'long',
      year: 'numeric',
      month: 'long',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit'
    });

    const scoreColor = evaluation.overallViabilityScore >= 80 ? '#10B981' : (evaluation.overallViabilityScore >= 65 ? '#F59E0B' : '#EF4444');

    return `
    <!DOCTYPE html>
    <html lang="es">
    <head>
      <meta charset="UTF-8">
      <style>
        body { font-family: 'Segoe UI', Tahoma, Geneva, Verdana, sans-serif; background-color: #F8FAFC; color: #0F172A; margin: 0; padding: 20px; }
        .container { max-width: 680px; margin: 0 auto; background: #FFFFFF; border-radius: 16px; overflow: hidden; border: 1px solid #E2E8F0; box-shadow: 0 10px 25px rgba(0,0,0,0.06); color: #0F172A; }
        .header { background: linear-gradient(135deg, #105EFF 0%, #1B1B1B 100%); padding: 32px 24px; text-align: center; color: #FFFFFF; }
        .header h1 { margin: 0; font-size: 24px; letter-spacing: -0.5px; color: #FFFFFF !important; }
        .header p { margin: 6px 0 0 0; color: #FFFFFF !important; opacity: 0.95; font-size: 14px; }
        .badge { display: inline-block; padding: 6px 16px; border-radius: 9999px; background: rgba(255,255,255,0.25); font-weight: bold; font-size: 13px; margin-top: 10px; text-transform: uppercase; color: #FFFFFF !important; }
        .content { padding: 28px 24px; color: #0F172A; background-color: #FFFFFF; }
        .card { background-color: #FFFFFF; border: 1px solid #CBD5E1; border-radius: 12px; padding: 18px; margin-bottom: 20px; color: #0F172A; }
        .score-box { text-align: center; padding: 22px; background-color: #F8FAFC; border-radius: 12px; border: 3px solid ${scoreColor}; margin-bottom: 24px; color: #0F172A; }
        .score-number { font-size: 52px; font-weight: 800; color: ${scoreColor} !important; line-height: 1; }
        .score-label { font-size: 14px; text-transform: uppercase; letter-spacing: 1px; color: #334155 !important; margin-top: 8px; font-weight: 700; }
        .section-title { font-size: 17px; font-weight: 700; color: #105EFF !important; margin-top: 0; margin-bottom: 12px; border-bottom: 2px solid #E2E8F0; padding-bottom: 6px; }
        ul { margin: 0; padding-left: 20px; color: #0F172A; }
        li { margin-bottom: 8px; line-height: 1.5; font-size: 14px; color: #0F172A !important; }
        .footer { text-align: center; padding: 20px; font-size: 12px; color: #64748B !important; border-top: 1px solid #E2E8F0; background-color: #F8FAFC; }
      </style>
    </head>
    <body style="background-color: #F8FAFC; color: #0F172A; margin: 0; padding: 20px; font-family: 'Segoe UI', Tahoma, Geneva, Verdana, sans-serif;">
      <div class="container" style="max-width: 680px; margin: 0 auto; background-color: #FFFFFF; border-radius: 16px; overflow: hidden; border: 1px solid #E2E8F0; color: #0F172A;">
        
        <!-- Header -->
        <div class="header" style="background: linear-gradient(135deg, #105EFF 0%, #1B1B1B 100%); padding: 32px 24px; text-align: center; color: #FFFFFF;">
          <h1 style="margin: 0; font-size: 24px; color: #FFFFFF !important; font-weight: 700;">Reporte de Viabilidad de Tesis</h1>
          <p style="margin: 6px 0 0 0; color: #FFFFFF !important; font-size: 14px;">Evaluación Automatizada para Universidades del Perú (SUNEDU / CONCYTEC)</p>
          <div class="badge" style="display: inline-block; padding: 6px 16px; border-radius: 9999px; background: rgba(255,255,255,0.25); font-weight: bold; font-size: 13px; margin-top: 10px; color: #FFFFFF !important;">
            NIVEL: ${academicLevel.toUpperCase()}
          </div>
        </div>

        <div class="content" style="padding: 28px 24px; background-color: #FFFFFF; color: #0F172A;">
          
          <!-- Puntuación Global -->
          <div class="score-box" style="text-align: center; padding: 22px; background-color: #F8FAFC; border-radius: 12px; border: 3px solid ${scoreColor}; margin-bottom: 24px; color: #0F172A;">
            <div class="score-number" style="font-size: 52px; font-weight: 800; color: ${scoreColor} !important; line-height: 1;">${evaluation.overallViabilityScore}%</div>
            <div class="score-label" style="font-size: 14px; text-transform: uppercase; letter-spacing: 1px; color: #334155 !important; margin-top: 8px; font-weight: 700;">ÍNDICE DE VIABILIDAD (${evaluation.viabilityLevel.toUpperCase()})</div>
          </div>

          <!-- Tema Evaluado -->
          <div class="card" style="background-color: #FFFFFF; border: 1px solid #CBD5E1; border-radius: 12px; padding: 18px; margin-bottom: 20px; color: #0F172A;">
            <h3 class="section-title" style="font-size: 17px; font-weight: 700; color: #105EFF !important; margin: 0 0 12px 0; border-bottom: 2px solid #E2E8F0; padding-bottom: 6px;">📌 Tema Evaluado</h3>
            <p style="font-size: 16px; font-weight: 700; color: #0F172A !important; margin: 0; line-height: 1.4;">"${topic}"</p>
            <p style="font-size: 13px; color: #475569 !important; margin-top: 8px;"><strong style="color: #0F172A !important;">Carrera / Campo:</strong> ${fieldOfStudy} | <strong style="color: #0F172A !important;">Fecha:</strong> ${dateFormatted}</p>
          </div>

          <!-- Desglose por Dimensiones -->
          <div class="card" style="background-color: #FFFFFF; border: 1px solid #CBD5E1; border-radius: 12px; padding: 18px; margin-bottom: 20px; color: #0F172A;">
            <h3 class="section-title" style="font-size: 17px; font-weight: 700; color: #105EFF !important; margin: 0 0 12px 0; border-bottom: 2px solid #E2E8F0; padding-bottom: 6px;">📊 Desglose de Evaluación (Dimensiones)</h3>
            <div style="margin-bottom: 10px; color: #0F172A !important; font-size: 14px; line-height: 1.9;">
              <strong style="color: #105EFF !important;">Rigor Metodológico:</strong> <span style="color: #0F172A !important; font-weight: 700;">${evaluation.dimensionScores.rigorMethodological}%</span><br/>
              <strong style="color: #105EFF !important;">Novedad y Aporte Académico:</strong> <span style="color: #0F172A !important; font-weight: 700;">${evaluation.dimensionScores.noveltyAcademic}%</span><br/>
              <strong style="color: #105EFF !important;">Pertinencia Nacional en Perú:</strong> <span style="color: #0F172A !important; font-weight: 700;">${evaluation.dimensionScores.peruRelevance}%</span><br/>
              <strong style="color: #105EFF !important;">Disponibilidad de Datos:</strong> <span style="color: #0F172A !important; font-weight: 700;">${evaluation.dimensionScores.dataAvailability}%</span>
            </div>
          </div>

          <!-- Pertinencia Nacional -->
          <div class="card" style="background-color: #FFFFFF; border: 1px solid #CBD5E1; border-radius: 12px; padding: 18px; margin-bottom: 20px; color: #0F172A;">
            <h3 class="section-title" style="font-size: 17px; font-weight: 700; color: #105EFF !important; margin: 0 0 12px 0; border-bottom: 2px solid #E2E8F0; padding-bottom: 6px;">🇵🇪 Pertinencia y Contexto Nacional</h3>
            <p style="font-size: 14px; line-height: 1.6; margin: 0; color: #0F172A !important;">${evaluation.peruContextRelevance}</p>
            <p style="font-size: 13px; color: #105EFF !important; margin-top: 10px;"><strong style="color: #0F172A !important;">Línea CONCYTEC prioritaria:</strong> <span style="color: #105EFF !important; font-weight: 700;">${evaluation.keyConcytecLine}</span></p>
          </div>

          <!-- Fortalezas -->
          <div class="card" style="background-color: #FFFFFF; border: 1px solid #CBD5E1; border-radius: 12px; padding: 18px; margin-bottom: 20px; color: #0F172A;">
            <h3 class="section-title" style="font-size: 17px; font-weight: 700; color: #105EFF !important; margin: 0 0 12px 0; border-bottom: 2px solid #E2E8F0; padding-bottom: 6px;">✨ Fortalezas Principales</h3>
            <ul style="color: #0F172A !important; margin: 0; padding-left: 20px;">
              ${evaluation.strengths.map(s => `<li style="color: #0F172A !important; font-size: 14px; margin-bottom: 8px; line-height: 1.5;"><strong style="color: #059669 !important;">✓</strong> ${s}</li>`).join('')}
            </ul>
          </div>

          <!-- Riesgos -->
          <div class="card" style="background-color: #FFFFFF; border: 1px solid #CBD5E1; border-radius: 12px; padding: 18px; margin-bottom: 20px; color: #0F172A;">
            <h3 class="section-title" style="font-size: 17px; font-weight: 700; color: #105EFF !important; margin: 0 0 12px 0; border-bottom: 2px solid #E2E8F0; padding-bottom: 6px;">⚠️ Riesgos y Limitaciones</h3>
            <ul style="color: #0F172A !important; margin: 0; padding-left: 20px;">
              ${evaluation.risksAndLimitations.map(r => `<li style="color: #0F172A !important; font-size: 14px; margin-bottom: 8px; line-height: 1.5;"><strong style="color: #DC2626 !important;">!</strong> ${r}</li>`).join('')}
            </ul>
          </div>

          <!-- Delimitación -->
          <div class="card" style="background-color: #EFF6FF; border: 1px solid #BFDBFE; border-radius: 12px; padding: 18px; margin-bottom: 20px; color: #1E3A8A;">
            <h3 class="section-title" style="font-size: 17px; font-weight: 700; color: #1D4ED8 !important; margin: 0 0 12px 0; border-bottom: 2px solid #BFDBFE; padding-bottom: 6px;">💡 Delimitación Recomendada para Jurado</h3>
            <p style="font-size: 15px; font-style: italic; color: #1E3A8A !important; margin: 0; font-weight: 600; line-height: 1.5;">${evaluation.recommendedDelimitation}</p>
            <div style="margin-top: 12px; font-size: 13px; color: #1E40AF !important; line-height: 1.7;">
              <strong style="color: #1E3A8A !important;">Enfoque sugerido:</strong> ${evaluation.suggestedMethodology.approach}<br/>
              <strong style="color: #1E3A8A !important;">Diseño:</strong> ${evaluation.suggestedMethodology.design}<br/>
              <strong style="color: #1E3A8A !important;">Ámbito / Muestra:</strong> ${evaluation.suggestedMethodology.sampleOrDataTarget}
            </div>
          </div>

          <!-- Vector Embedding -->
          <div class="card" style="background-color: #FFFFFF; border: 1px solid #CBD5E1; border-radius: 12px; padding: 18px; margin-bottom: 20px; color: #0F172A;">
            <h3 class="section-title" style="font-size: 17px; font-weight: 700; color: #105EFF !important; margin: 0 0 12px 0; border-bottom: 2px solid #E2E8F0; padding-bottom: 6px;">🧠 Análisis de Embedding Vectorial (Ollama)</h3>
            <p style="font-size: 13px; margin: 0; color: #334155 !important; line-height: 1.7;">
              <strong style="color: #0F172A !important;">Modelo de Embedding:</strong> ${embeddingInfo.model} (${embeddingInfo.source})<br/>
              <strong style="color: #0F172A !important;">Dimensiones de Vector:</strong> ${embeddingInfo.dimension} dimensiones<br/>
              <strong style="color: #0F172A !important;">Top Alineación:</strong> <span style="color: #059669 !important; font-weight: 700;">${priorityAlignments[0].priorityArea} (${priorityAlignments[0].alignmentPercentage}% coincidencia)</span>
            </p>
          </div>
        </div>

        <!-- Footer -->
        <div class="footer" style="text-align: center; padding: 20px; font-size: 12px; color: #64748B !important; border-top: 1px solid #E2E8F0; background-color: #F8FAFC;">
          <p style="margin: 0; color: #64748B !important;">Generado automáticamente mediante Node.js, Ollama Cloud Engine y Nodemailer.</p>
          <p style="margin: 4px 0 0 0; color: #64748B !important;">Avantage Group — Plataforma de Viabilidad de Tesis © ${new Date().getFullYear()}</p>
        </div>
      </div>
    </body>
    </html>
    `;
  }

  /**
   * Genera el contenido HTML de una cotización enviada a un lead, con la
   * identidad de marca de Avantage Group (mismo documento que la vista
   * imprimible del Funnel de Ventas).
   */
  buildHtmlQuote({ quote, lead }) {
    return buildQuotationDocument({ quote, lead, forPrint: false, forEmail: true });
  }

  /**
   * Envía al cliente el comprobante de un pago ya verificado por Finanzas.
   *
   * Va como cuerpo HTML y no como adjunto, por la misma razón que la
   * cotización: el cliente lo ve apenas abre el correo, sin descargar nada.
   * El símbolo viaja adjunto por `cid:` porque los clientes de correo
   * bloquean las imágenes `data:`.
   */
  /**
   * Comprobante de pago al cliente.
   *
   * `includeDocument` decide si va el comprobante que arma el sistema: cuando
   * Finanzas manda la boleta o factura real (adjunta en `attachments`), el
   * documento generado sobra y duplicar constancias del mismo pago confunde
   * al cliente. Con `false` el correo es la nota más los adjuntos.
   */
  async sendPaymentReceiptEmail(recipientEmail, { income, message, includeDocument = true, attachments = [] }) {
    await this.initPromise;

    const fromAddress = process.env.SMTP_FROM || '"Avantage Group" <tesis@avantagegroup.pe>';
    const number = formatReceiptNumber(income);

    // El comprobante va como PDF adjunto, no incrustado en el cuerpo: así el
    // cliente se queda con un archivo que puede guardar, reenviar o presentar
    // en un trámite. Si el dibujado falla, el correo sale igual con la nota y
    // los adjuntos del asesor — quedarse sin avisar del pago es peor.
    let receiptPdf = null;
    if (includeDocument) {
      try {
        receiptPdf = {
          filename: receiptPdfFilename(income),
          content: await buildPaymentReceiptPdf({ income }),
          contentType: 'application/pdf'
        };
      } catch (error) {
        console.error('❌ No se pudo generar el PDF del comprobante:', error.message);
      }
    }

    // La nota del asesor va primero: es lo que el cliente lee al abrir.
    const note = (message || '').trim();
    const noteHtml = note
      ? `<p style="font-family:Arial,sans-serif;font-size:14px;line-height:1.55">${escapeHtml(note).replace(/\n/g, '<br>')}</p>`
      : '';
    const bodyLine = receiptPdf
      ? `Adjuntamos el comprobante de tu pago <strong>${escapeHtml(number)}</strong> en formato PDF.`
      : 'Adjuntamos la documentación de tu pago.';
    const htmlContent = `${noteHtml}<p style="font-family:Arial,sans-serif;font-size:14px;line-height:1.55">${bodyLine}</p>` +
      '<p style="font-family:Arial,sans-serif;font-size:13px;line-height:1.55;color:#5d5e51">' +
      'Gracias por tu confianza.<br><strong>Avantage Group</strong></p>';

    const mailOptions = {
      from: fromAddress,
      to: recipientEmail,
      subject: `🧾 Comprobante de pago ${number} — Avantage Group`,
      html: htmlContent,
      attachments: [
        ...(receiptPdf ? [receiptPdf] : []),
        ...attachments
      ]
    };

    try {
      if (!this.transporter) {
        return { success: false, error: 'El servicio de correo no está configurado.', recipient: recipientEmail, mode: 'Sin transporte' };
      }
      const info = await this.transporter.sendMail(mailOptions);
      const previewUrl = nodemailer.getTestMessageUrl(info) || null;
      return {
        success: true,
        messageId: info.messageId,
        recipient: recipientEmail,
        previewUrl,
        mode: previewUrl ? 'Ethereal Mail (Prueba activa)' : 'Servidor SMTP Directo'
      };
    } catch (error) {
      console.error('Error al enviar el comprobante de pago:', error);
      return { success: false, error: error.message, recipient: recipientEmail, mode: 'Error' };
    }
  }

  /**
   * Envía la cotización al lead por correo electrónico.
   * @param {string} recipientEmail
   * @param {{ quote: object, lead: object }} quoteData
   */
  async sendQuoteEmail(recipientEmail, quoteData) {
    await this.initPromise;

    const fromAddress = process.env.SMTP_FROM || '"Avantage Group" <tesis@avantagegroup.pe>';
    const htmlContent = this.buildHtmlQuote(quoteData);
    const quoteNumber = formatQuoteNumber(quoteData.quote);

    const mailOptions = {
      from: fromAddress,
      to: recipientEmail,
      subject: `💰 Cotización ${quoteNumber} — Avantage Group`,
      html: htmlContent,
      // El símbolo va adjunto y referenciado por `cid:` desde el HTML: es la
      // única forma en que Gmail lo muestra (bloquea tanto las imágenes
      // `data:` como el `<svg>` inline). `cid` lo deja como adjunto embebido,
      // así que no aparece como archivo suelto en el correo.
      attachments: [{
        filename: 'avantage-group.png',
        path: fileURLToPath(BRAND_MARK_PATH),
        cid: BRAND_MARK_CID
      }]
    };

    try {
      if (this.transporter) {
        const info = await this.transporter.sendMail(mailOptions);
        const previewUrl = nodemailer.getTestMessageUrl(info) || null;

        return {
          success: true,
          messageId: info.messageId,
          recipient: recipientEmail,
          previewUrl,
          htmlContent,
          mode: previewUrl ? 'Ethereal Mail (Prueba activa)' : 'Servidor SMTP Directo'
        };
      }
    } catch (error) {
      console.error('Error al enviar cotización:', error);
      return {
        success: false,
        error: error.message,
        htmlContent,
        mode: 'Simulación (Fallback)'
      };
    }
  }

  /**
   * Envía un correo genérico con un archivo adjunto (p. ej. la constancia
   * tributaria de un ingreso) al cliente.
   */
  async sendFileEmail(recipientEmail, { subject, message, filePath, filename }) {
    await this.initPromise;

    const fromAddress = process.env.SMTP_FROM || '"Avantage Group" <tesis@avantagegroup.pe>';
    const bodyText = message?.trim() || 'Adjuntamos el documento solicitado.';

    const mailOptions = {
      from: fromAddress,
      to: recipientEmail,
      subject: subject?.trim() || 'Documento tributario — Avantage Group',
      text: bodyText,
      html: `<p style="font-family: 'Segoe UI', Tahoma, sans-serif; font-size: 14px; color: #0F172A; white-space: pre-line;">${bodyText}</p>`,
      attachments: [{ filename: filename || 'documento', path: filePath }]
    };

    try {
      if (!this.transporter) throw new Error('El servidor de correo no está disponible.');
      const info = await this.transporter.sendMail(mailOptions);
      const previewUrl = nodemailer.getTestMessageUrl(info) || null;
      return {
        success: true,
        messageId: info.messageId,
        recipient: recipientEmail,
        previewUrl,
        mode: previewUrl ? 'Ethereal Mail (Prueba activa)' : 'Servidor SMTP Directo'
      };
    } catch (error) {
      console.error('Error al enviar el archivo por correo:', error);
      return { success: false, error: error.message, recipient: recipientEmail, mode: 'Error' };
    }
  }

  /**
   * Envía la agenda diaria de reuniones al vendedor por correo (reemplaza el
   * envío por WhatsApp: a las 8 a.m. la ventana de 24 h del negocio con ese
   * número suele estar cerrada, así que el mensaje nunca llegaba).
   */
  async sendDailyAgendaEmail(recipientEmail, { subject, bodyText }) {
    await this.initPromise;

    const fromAddress = process.env.SMTP_FROM || '"Avantage Group" <tesis@avantagegroup.pe>';
    const htmlBody = bodyText
      .split('\n')
      .map((line) => (line ? line.replace(/</g, '&lt;').replace(/>/g, '&gt;') : '&nbsp;'))
      .join('<br/>');

    const mailOptions = {
      from: fromAddress,
      to: recipientEmail,
      subject,
      text: bodyText,
      html: `<div style="font-family: 'Segoe UI', Tahoma, sans-serif; font-size: 14px; color: #0F172A; line-height: 1.6;">${htmlBody}</div>`
    };

    try {
      if (!this.transporter) throw new Error('El servidor de correo no está disponible.');
      const info = await this.transporter.sendMail(mailOptions);
      const previewUrl = nodemailer.getTestMessageUrl(info) || null;
      return {
        success: true,
        messageId: info.messageId,
        recipient: recipientEmail,
        previewUrl,
        mode: previewUrl ? 'Ethereal Mail (Prueba activa)' : 'Servidor SMTP Directo'
      };
    } catch (error) {
      console.error('Error al enviar la agenda diaria por correo:', error);
      return { success: false, error: error.message, recipient: recipientEmail, mode: 'Error' };
    }
  }

  /**
   * Alerta interna para el equipo (lead transferido a un asesor, recordatorio
   * que no se pudo entregar por WhatsApp, etc.).
   *
   * Va por correo y NO por WhatsApp a propósito: el número interno casi nunca
   * tiene la ventana de 24 h abierta con el número de negocio, así que esas
   * alertas se perdían calladas (las 3 transferencias reales que fallaron
   * nunca llegaron a nadie). El correo no depende de ninguna ventana.
   *
   * Lleva un botón directo a la conversación en el panel: quien recibe la
   * alerta tiene que poder abrir el chat sin buscar el número a mano.
   */
  async sendInternalAlertEmail(recipientEmail, { subject, title, bodyText, actionUrl = null, actionLabel = 'Abrir la conversación' }) {
    await this.initPromise;

    const fromAddress = process.env.SMTP_FROM || '"Avantage Group" <tesis@avantagegroup.pe>';
    const htmlBody = String(bodyText || '')
      .split(/\r?\n/)
      .map((line) => (line ? escapeHtml(line) : '&nbsp;'))
      .join('<br/>');

    const button = actionUrl
      ? `<p style="margin: 22px 0 0;">
           <a href="${escapeHtml(actionUrl)}"
              style="display:inline-block;background:#2F7D5A;color:#ffffff;text-decoration:none;
                     font-weight:600;font-size:14px;padding:11px 20px;border-radius:8px;">
             ${escapeHtml(actionLabel)}
           </a>
         </p>
         <p style="margin: 12px 0 0; font-size: 12px; color: #64748B;">
           Si el botón no funciona, copia este enlace:<br/>${escapeHtml(actionUrl)}
         </p>`
      : '';

    const mailOptions = {
      from: fromAddress,
      to: recipientEmail,
      subject,
      // El texto plano repite el enlace: hay clientes de correo que no
      // renderizan HTML, y ahí el botón desaparecería sin dejar rastro.
      text: `${title}

${bodyText}${actionUrl ? `

${actionLabel}: ${actionUrl}` : ''}`,
      html: `<div style="font-family:'Segoe UI',Tahoma,sans-serif;font-size:14px;color:#0F172A;line-height:1.6;">
               <h2 style="margin:0 0 12px;font-size:17px;color:#0F172A;">${escapeHtml(title)}</h2>
               <div>${htmlBody}</div>
               ${button}
             </div>`
    };

    try {
      if (!this.transporter) throw new Error('El servidor de correo no está disponible.');
      const info = await this.transporter.sendMail(mailOptions);
      return { success: true, messageId: info.messageId, recipient: recipientEmail };
    } catch (error) {
      console.error('Error al enviar la alerta interna por correo:', error);
      return { success: false, error: error.message, recipient: recipientEmail };
    }
  }

  /**
   * Invitación al portal de clientes: se manda apenas nace la cuenta (al
   * crearse su proyecto), con el link para que el cliente ponga su propia
   * contraseña. Sin este correo la cuenta queda inservible para siempre —
   * nace sin `password_hash`.
   */
  async sendClientPortalInviteEmail(recipientEmail, { name, activationUrl }) {
    await this.initPromise;

    const fromAddress = process.env.SMTP_FROM || '"Avantage Group" <tesis@avantagegroup.pe>';
    const greeting = name ? `Hola ${name},` : 'Hola,';
    const bodyText = `${greeting}\n\nYa puedes seguir el avance de tu proyecto y subir tus comprobantes de pago desde tu portal de cliente.\n\nActiva tu acceso aquí (vence en 7 días):\n${activationUrl}\n\nAvantage Group`;

    const mailOptions = {
      from: fromAddress,
      to: recipientEmail,
      subject: '🔑 Activa tu portal de cliente — Avantage Group',
      text: bodyText,
      html: `
        <div style="font-family: 'Segoe UI', Tahoma, sans-serif; font-size: 15px; color: #0F172A; line-height: 1.6; max-width: 480px;">
          <p>${greeting}</p>
          <p>Ya puedes seguir el avance de tu proyecto y subir tus comprobantes de pago desde tu portal de cliente.</p>
          <p style="text-align: center; margin: 28px 0;">
            <a href="${activationUrl}" style="display: inline-block; background: #105EFF; color: #FFFFFF; text-decoration: none; padding: 14px 28px; border-radius: 10px; font-weight: 700;">Activar mi portal</a>
          </p>
          <p style="font-size: 13px; color: #64748B;">Este link vence en 7 días. Si no funciona el botón, copia y pega esta URL en tu navegador:<br/>${activationUrl}</p>
          <p>Avantage Group</p>
        </div>
      `
    };

    try {
      if (!this.transporter) throw new Error('El servidor de correo no está disponible.');
      const info = await this.transporter.sendMail(mailOptions);
      const previewUrl = nodemailer.getTestMessageUrl(info) || null;
      return { success: true, messageId: info.messageId, recipient: recipientEmail, previewUrl };
    } catch (error) {
      console.error('Error al enviar la invitación al portal de clientes:', error);
      return { success: false, error: error.message, recipient: recipientEmail };
    }
  }

  /**
   * Aviso al cliente de que Finanzas verificó su pago y los entregables que
   * dependían de esa cuota ya se pueden descargar del portal. Se manda al
   * verificar, no al subir el comprobante: hasta el visto bueno el documento
   * sigue retenido y avisar antes solo genera un reclamo.
   */
  async sendDeliverablesUnlockedEmail(recipientEmail, { name, projectTopic, cuota, monto, documents, portalUrl }) {
    await this.initPromise;

    const fromAddress = process.env.SMTP_FROM || '"Avantage Group" <tesis@avantagegroup.pe>';
    const greeting = name ? `Hola ${name},` : 'Hola,';
    const list = (documents || []).map((d) => `• ${d}`).join('\n');
    const amount = `S/ ${Number(monto || 0).toFixed(2)}`;
    const bodyText = `${greeting}\n\nConfirmamos tu pago de la cuota ${cuota} (${amount}) de "${projectTopic}".\n\n` +
      `Ya puedes descargar desde tu portal:\n${list}\n\n${portalUrl}\n\nAvantage Group`;

    const mailOptions = {
      from: fromAddress,
      to: recipientEmail,
      subject: `✅ Pago confirmado — ya puedes descargar tu avance`,
      text: bodyText,
      html: `
        <div style="font-family: 'Segoe UI', Tahoma, sans-serif; font-size: 15px; color: #0F172A; line-height: 1.6; max-width: 480px;">
          <p>${greeting}</p>
          <p>Confirmamos tu pago de la <strong>cuota ${cuota}</strong> (${amount}) de <strong>${projectTopic}</strong>.</p>
          <p>Ya puedes descargar desde tu portal:</p>
          <ul>${(documents || []).map((d) => `<li>${d}</li>`).join('')}</ul>
          <p style="text-align: center; margin: 28px 0;">
            <a href="${portalUrl}" style="display: inline-block; background: #105EFF; color: #FFFFFF; text-decoration: none; padding: 14px 28px; border-radius: 10px; font-weight: 700;">Ir a mi portal</a>
          </p>
          <p>Avantage Group</p>
        </div>
      `
    };

    try {
      if (!this.transporter) throw new Error('El servidor de correo no está disponible.');
      const info = await this.transporter.sendMail(mailOptions);
      return { success: true, messageId: info.messageId, recipient: recipientEmail, previewUrl: nodemailer.getTestMessageUrl(info) || null };
    } catch (error) {
      console.error('Error al avisar al cliente de los entregables liberados:', error);
      return { success: false, error: error.message, recipient: recipientEmail };
    }
  }

  /** Correo con el link para restablecer la contraseña del portal de clientes. */
  async sendClientPortalResetEmail(recipientEmail, { name, resetUrl }) {
    await this.initPromise;

    const fromAddress = process.env.SMTP_FROM || '"Avantage Group" <tesis@avantagegroup.pe>';
    const greeting = name ? `Hola ${name},` : 'Hola,';
    const bodyText = `${greeting}\n\nPediste restablecer tu contraseña del portal de clientes.\n\nElige una nueva aquí (vence en 1 hora):\n${resetUrl}\n\nSi no fuiste tú, ignora este correo.\n\nAvantage Group`;

    const mailOptions = {
      from: fromAddress,
      to: recipientEmail,
      subject: '🔒 Restablece tu contraseña — Avantage Group',
      text: bodyText,
      html: `
        <div style="font-family: 'Segoe UI', Tahoma, sans-serif; font-size: 15px; color: #0F172A; line-height: 1.6; max-width: 480px;">
          <p>${greeting}</p>
          <p>Pediste restablecer tu contraseña del portal de clientes.</p>
          <p style="text-align: center; margin: 28px 0;">
            <a href="${resetUrl}" style="display: inline-block; background: #105EFF; color: #FFFFFF; text-decoration: none; padding: 14px 28px; border-radius: 10px; font-weight: 700;">Elegir nueva contraseña</a>
          </p>
          <p style="font-size: 13px; color: #64748B;">Este link vence en 1 hora. Si no fuiste tú, ignora este correo.</p>
          <p>Avantage Group</p>
        </div>
      `
    };

    try {
      if (!this.transporter) throw new Error('El servidor de correo no está disponible.');
      const info = await this.transporter.sendMail(mailOptions);
      const previewUrl = nodemailer.getTestMessageUrl(info) || null;
      return { success: true, messageId: info.messageId, recipient: recipientEmail, previewUrl };
    } catch (error) {
      console.error('Error al enviar el restablecimiento del portal de clientes:', error);
      return { success: false, error: error.message, recipient: recipientEmail };
    }
  }

  /**
   * Envía el correo al destinatario
   */
  async sendReportEmail(recipientEmail, reportData) {
    await this.initPromise;

    const fromAddress = process.env.SMTP_FROM || '"Avantage Group" <tesis@avantagegroup.pe>';
    const htmlContent = this.buildHtmlReport(reportData);

    const mailOptions = {
      from: fromAddress,
      to: recipientEmail,
      subject: `🎓 Reporte de Viabilidad de Tesis: "${reportData.topic.substring(0, 50)}..."`,
      html: htmlContent
    };

    try {
      if (this.transporter) {
        const info = await this.transporter.sendMail(mailOptions);
        const previewUrl = nodemailer.getTestMessageUrl(info) || null;

        return {
          success: true,
          messageId: info.messageId,
          recipient: recipientEmail,
          previewUrl,
          htmlContent,
          mode: previewUrl ? 'Ethereal Mail (Prueba activa)' : 'Servidor SMTP Directo'
        };
      }
    } catch (error) {
      console.error('Error al enviar correo:', error);
      return {
        success: false,
        error: error.message,
        htmlContent,
        mode: 'Simulación (Fallback)'
      };
    }
  }
  /**
   * Un correo de la campaña de email marketing.
   *
   * Es el único método de esta clase que recibe el HTML **ya armado**: el resto
   * lo construye acá adentro porque cada uno tiene su propio formato fijo (la
   * cotización, el comprobante, la invitación al portal), mientras que el de
   * marketing lo arma `emailTemplate.js` — y lo arma ahí porque la vista previa
   * de la pantalla tiene que poder pedir exactamente el mismo HTML sin mandar
   * nada. Con el diseño escrito acá, la vista previa tendría que reconstruirlo
   * y lo que se aprueba en pantalla dejaría de ser lo que llega.
   *
   * Devuelve `{ success }` en vez de lanzar, como los demás envíos del panel: a
   * una tanda de doscientos, un rebote no le puede cortar los ciento noventa y
   * nueve que faltan — el destinatario que falló queda marcado con su motivo y
   * la tanda sigue.
   */
  async sendMarketingEmail(recipientEmail, { subject, html, text, unsubscribeUrl = null }) {
    await this.initPromise;

    const fromAddress = process.env.SMTP_FROM || '"Avantage Group" <tesis@avantagegroup.pe>';

    const mailOptions = {
      from: fromAddress,
      to: recipientEmail,
      subject,
      html,
      // El texto plano no es un adorno: hay clientes que no dibujan HTML, y los
      // filtros de spam puntúan peor al correo que viene solo en HTML — que en
      // un envío masivo es la diferencia entre llegar a la bandeja y al correo
      // no deseado.
      text,
      attachments: [{
        filename: 'avantage-group.png',
        path: fileURLToPath(BRAND_MARK_PATH),
        cid: BRAND_MARK_CID
      }]
    };

    /*
     * `List-Unsubscribe` es la baja que el propio Gmail ofrece arriba del
     * correo, al lado del remitente. Va **además** del enlace del pie y no en
     * su lugar: es la que de verdad usa la gente, y sin ella quien no quiere
     * recibir más marca spam — que le cuesta la entrega a toda la lista, no
     * solo a ese correo. `One-Click` es lo que Gmail y Yahoo exigen desde 2024
     * a quien manda en volumen, y el `POST` al que apunta es la misma ruta del
     * enlace del pie: un solo camino de baja, así que no puede pasar que una
     * puerta dé de baja y la otra no.
     *
     * No va en el correo de prueba (llega con `unsubscribeUrl` en null): ahí un
     * clic distraído daría de baja al propio equipo.
     */
    if (unsubscribeUrl) {
      mailOptions.headers = {
        'List-Unsubscribe': `<${unsubscribeUrl}>`,
        'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click'
      };
    }

    try {
      if (!this.transporter) throw new Error('El servidor de correo no está disponible.');
      const info = await this.transporter.sendMail(mailOptions);
      return {
        success: true,
        messageId: info.messageId,
        recipient: recipientEmail,
        previewUrl: nodemailer.getTestMessageUrl(info) || null
      };
    } catch (error) {
      // No se escribe en consola por destinatario: una tanda con cincuenta
      // rebotes llenaría el log del proceso con lo mismo cincuenta veces. El
      // motivo queda en la fila del destinatario, que es donde se consulta.
      return { success: false, error: error.message, recipient: recipientEmail };
    }
  }
}
