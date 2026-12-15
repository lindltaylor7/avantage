<template>
  <main class="container-fluid email-marketing-page">
    <header class="em-header">
      <div>
        <h2 class="section-heading">
          <span class="heading-icon">📧</span> Email marketing
        </h2>
        <p class="section-subheading">
          Escribí el correo, mirá cómo va a llegar y elegí a quién le sale.
        </p>
      </div>
      <div class="em-header-actions">
        <button class="btn-action-secondary" :disabled="loadingList" @click="loadCampaigns">
          <span :class="['btn-icon', { 'spin-animation': loadingList }]">🔄</span>
          {{ loadingList ? 'Cargando…' : 'Actualizar' }}
        </button>
        <button class="btn-action-primary" @click="startNew">
          <span class="btn-icon">✏️</span> Nueva campaña
        </button>
      </div>
    </header>

    <p v-if="feedback" :class="['em-feedback', `is-${feedback.kind}`]">{{ feedback.text }}</p>

    <div class="em-layout">
      <!-- ─────────────────────────── Las campañas ─────────────────────────── -->
      <aside class="em-list card">
        <h3 class="card-title">Campañas</h3>

        <p v-if="!loadingList && campaigns.length === 0" class="em-empty">
          Todavía no hay ninguna. Apretá «Nueva campaña» para escribir la primera.
        </p>

        <button
          v-for="c in campaigns"
          :key="c.id"
          type="button"
          class="em-list-row"
          :class="{ 'is-active': c.id === selectedId }"
          @click="selectCampaign(c.id)"
        >
          <span class="em-list-name">{{ c.name }}</span>
          <span class="em-list-meta">
            <span :class="['pill', statusPill(c.status)]">{{ statusLabel(c.status) }}</span>
            <!--
              El avance se escribe al lado del estado y no solo en la ficha: lo
              que uno se pregunta mirando la lista es si salió todo, y con una
              tanda de trescientos la respuesta «enviado» sola no lo dice.
            -->
            <span v-if="c.recipients > 0" class="em-list-count">
              {{ c.sent }}/{{ c.recipients }}
              <em v-if="c.failed > 0" class="em-list-failed">· {{ c.failed }} con error</em>
            </span>
          </span>
        </button>
      </aside>

      <!-- ───────────────────── El editor y la vista previa ───────────────────── -->
      <section v-if="!selected && !isNew" class="em-placeholder card">
        <p>Elegí una campaña de la izquierda, o creá una nueva.</p>
      </section>

      <section v-else class="em-editor">
        <!--
          Las dos pestañas son sobre lo MISMO y no dos pantallas: el contenido y
          a quién le sale son las dos mitades del mismo trabajo, y la vista
          previa de la derecha se queda quieta mientras se cambia de una a otra
          — que es justo el punto, porque lo que se revisa es el diseño.
        -->
        <nav class="em-tabs">
          <button
            type="button"
            :class="['em-tab', { 'is-on': tab === 'contenido' }]"
            @click="tab = 'contenido'"
          >
            ✍️ Contenido
          </button>
          <button
            type="button"
            :class="['em-tab', { 'is-on': tab === 'destinatarios' }]"
            :disabled="isNew"
            :title="isNew ? 'Guardá la campaña y después elegí a quién le llega' : ''"
            @click="openRecipients"
          >
            👥 Destinatarios
            <span v-if="chosen.size > 0" class="em-tab-badge">{{ chosen.size }}</span>
          </button>
        </nav>

        <div class="em-panes">
          <!-- ── Lo que se escribe ── -->
          <div class="em-form card">
            <!--
              Una campaña ya enviada no se edita: lo que dice esa fila es lo que
              la gente recibió, y reescribirla deja el panel contando una
              campaña que nadie leyó. El servidor también lo rechaza (409) — lo
              que se ve y lo que se aplica no pueden decir cosas distintas.
            -->
            <p v-if="locked" class="em-locked">
              🔒 Esta campaña ya se envió, así que no se puede cambiar: lo que dice
              es lo que la gente recibió. Para mandar otra cosa, creá una campaña nueva.
            </p>

            <template v-if="tab === 'contenido'">
              <div class="form-group">
                <label class="form-label" for="em-name">Nombre <em>(solo para encontrarla acá)</em></label>
                <input
                  id="em-name" v-model="form.name" type="text" class="form-input"
                  maxlength="160" :disabled="locked" placeholder="Promo de verano — diciembre"
                />
              </div>

              <div class="form-group">
                <label class="form-label" for="em-template">Diseño</label>
                <select id="em-template" v-model="form.template" class="form-select" :disabled="locked">
                  <option v-for="t in TEMPLATES" :key="t.key" :value="t.key">{{ t.label }}</option>
                </select>
                <span class="field-hint">{{ templateHint }}</span>
              </div>

              <div class="form-group">
                <label class="form-label" for="em-subject">Asunto</label>
                <input
                  id="em-subject" v-model="form.subject" type="text" class="form-input"
                  maxlength="255" :disabled="locked" placeholder="{{nombre}}, terminá tu tesis este verano"
                />
              </div>

              <div class="form-group">
                <label class="form-label" for="em-preheader">
                  Adelanto <em>(lo que se lee al lado del asunto en la bandeja)</em>
                </label>
                <input
                  id="em-preheader" v-model="form.preheader" type="text" class="form-input"
                  maxlength="255" :disabled="locked" placeholder="Asesoría con fecha de sustentación"
                />
                <span class="field-hint">
                  Si lo dejás vacío, ahí aparece el principio del correo.
                </span>
              </div>

              <div v-if="form.template === 'anuncio'" class="form-group">
                <label class="form-label" for="em-heading">Título grande</label>
                <input
                  id="em-heading" v-model="form.heading" type="text" class="form-input"
                  maxlength="255" :disabled="locked" placeholder="Terminá tu tesis este verano"
                />
              </div>

              <div class="form-group">
                <label class="form-label" for="em-body">Mensaje</label>
                <textarea
                  id="em-body" v-model="form.body" class="form-textarea" rows="9"
                  :disabled="locked"
                  placeholder="Hola {{nombre}},&#10;&#10;Te escribimos de Avantage…"
                ></textarea>
                <span class="field-hint">
                  Una línea en blanco empieza un párrafo nuevo. El diseño lo pone el panel.
                </span>
              </div>

              <!--
                Los marcadores se ofrecen como botones y no se explican en un
                texto de ayuda: hay que poder meterlos sin escribirlos bien de
                memoria, que es como se termina mandando `{{Nombre}}` literal a
                doscientas personas.
              -->
              <div class="form-group">
                <span class="form-label">Datos de cada persona</span>
                <div class="em-merge">
                  <button
                    v-for="campo in MERGE_FIELDS" :key="campo.key" type="button"
                    class="em-merge-chip" :disabled="locked"
                    :title="`Inserta ${campo.label.toLowerCase()} de cada destinatario`"
                    @click="insertMerge(campo.key)"
                  >
                    {{ campo.label }}
                  </button>
                </div>
                <span class="field-hint">
                  Se reemplazan por los datos de cada destinatario. Lo que falte sale vacío.
                </span>
              </div>

              <div class="form-group em-action-pair">
                <div>
                  <label class="form-label" for="em-action-label">Texto del botón</label>
                  <input
                    id="em-action-label" v-model="form.action_label" type="text" class="form-input"
                    maxlength="80" :disabled="locked" placeholder="Quiero saber más"
                  />
                </div>
                <div>
                  <label class="form-label" for="em-action-url">Enlace del botón</label>
                  <input
                    id="em-action-url" v-model="form.action_url" type="url" class="form-input"
                    maxlength="500" :disabled="locked" placeholder="https://avantagegroup.pe/…"
                  />
                </div>
              </div>
              <span class="field-hint">Sin enlace no se dibuja el botón.</span>
            </template>

            <!-- ── A quién le llega ── -->
            <template v-else>
              <div class="em-aud-bar">
                <input
                  v-model="audienceSearch" type="search" class="form-input"
                  placeholder="Buscar por nombre, correo o universidad…"
                  @keyup.enter="loadAudience"
                />
                <select v-model="audienceGroup" class="form-select" @change="loadAudience">
                  <option value="todos">Todos los registrados</option>
                  <option value="leads">Solo leads</option>
                  <option value="clientes">Solo clientes del portal</option>
                  <option value="ganados">Solo ventas cerradas</option>
                </select>
                <button class="btn-action-secondary" :disabled="loadingAudience" @click="loadAudience">
                  <span :class="['btn-icon', { 'spin-animation': loadingAudience }]">🔍</span>
                  Buscar
                </button>
              </div>

              <!--
                El alcance se explica en vez de dejar la lista pareciendo
                incompleta: quien no administra el área comercial ve solo los
                correos de SUS leads, que es la misma regla de su tablero.
              -->
              <p v-if="audience.scope && audience.scope !== 'all'" class="em-scope">
                Estás viendo los correos de los leads que te tocan a vos. Quien administra
                el área comercial ve la base completa.
              </p>

              <div class="em-aud-head">
                <label class="em-check-all">
                  <input
                    type="checkbox" :disabled="locked || selectableRows.length === 0"
                    :checked="allVisibleChosen" @change="toggleAllVisible"
                  />
                  <!--
                    «Elegir todos» elige lo que la lista MUESTRA con sus filtros,
                    no la base entera: el número que se ve antes de marcar y la
                    gente a la que le sale el correo tienen que ser los mismos.
                  -->
                  <span>Elegir los {{ selectableRows.length }} de esta lista</span>
                </label>
                <span class="em-aud-count">
                  <strong>{{ chosen.size }}</strong> elegidos
                  <em v-if="audience.optedOut > 0">· {{ audience.optedOut }} dados de baja</em>
                </span>
              </div>

              <p v-if="!loadingAudience && audience.recipients.length === 0" class="em-empty">
                No hay correos registrados que coincidan con esa búsqueda.
              </p>

              <ul class="em-aud-list">
                <li
                  v-for="fila in audience.recipients" :key="fila.email"
                  :class="{ 'is-out': fila.opted_out }"
                >
                  <label>
                    <input
                      type="checkbox" :disabled="locked || fila.opted_out"
                      :checked="chosen.has(fila.email)" @change="toggleOne(fila.email)"
                    />
                    <span class="em-aud-person">
                      <strong>{{ fila.name || 'Sin nombre' }}</strong>
                      <span class="em-aud-email">{{ fila.email }}</span>
                    </span>
                  </label>
                  <span class="em-aud-tags">
                    <span :class="['pill', fila.source === 'cliente' ? 'pill-success' : 'pill-neutral']">
                      {{ fila.source === 'cliente' ? 'Cliente' : 'Lead' }}
                    </span>
                    <!--
                      Quien se dio de baja sigue en la lista, marcado y sin poder
                      elegirse: escondido, quien arma la campaña lo busca, no lo
                      encuentra y lo carga a mano por otro lado — que es
                      exactamente la baja incumplida.
                    -->
                    <span v-if="fila.opted_out" class="pill pill-warning">Se dio de baja</span>
                  </span>
                </li>
              </ul>

              <p v-if="audience.total > audience.recipients.length" class="field-hint">
                Mostrando {{ audience.recipients.length }} de {{ audience.total }}.
                Afiná la búsqueda para encontrar al resto.
              </p>
            </template>

            <!-- ── El pie: guardar y enviar ── -->
            <footer v-if="!locked" class="em-form-footer">
              <button class="btn-action-secondary" :disabled="saving" @click="save">
                <span :class="['btn-icon', { 'spin-animation': saving }]">💾</span>
                {{ saving ? 'Guardando…' : 'Guardar' }}
              </button>
              <button
                v-if="!isNew" class="btn-action-ghost" :disabled="sendingTest"
                title="Te lo manda a vos solo, para verlo en tu propio correo"
                @click="sendTest"
              >
                <span :class="['btn-icon', { 'spin-animation': sendingTest }]">✉️</span>
                Mandarme una prueba
              </button>
              <button
                v-if="!isNew" class="btn-action-primary" :disabled="sending || chosen.size === 0"
                :title="chosen.size === 0 ? 'Elegí primero a quién le llega' : ''"
                @click="confirmSend"
              >
                <span :class="['btn-icon', { 'spin-animation': sending }]">🚀</span>
                Enviar a {{ chosen.size }}
              </button>
            </footer>

            <footer v-else-if="selected && selected.failed > 0" class="em-form-footer">
              <button class="btn-action-secondary" :disabled="sending" @click="confirmSend">
                <span :class="['btn-icon', { 'spin-animation': sending }]">🔁</span>
                Reintentar los {{ selected.failed }} que fallaron
              </button>
            </footer>
          </div>

          <!-- ── Lo que de verdad va a llegar ── -->
          <div class="em-preview card">
            <div class="em-preview-head">
              <h3 class="card-title">Así se va a ver</h3>
              <select
                v-if="recipientOptions.length > 1" v-model="previewEmail"
                class="form-select em-preview-pick" @change="loadPreview"
              >
                <option v-for="r in recipientOptions" :key="r.email" :value="r.email">
                  {{ r.name || r.email }}
                </option>
              </select>
            </div>

            <!--
              La vista previa se arma en el SERVIDOR, con la misma función que
              manda el correo (`buildMarketingEmail()`). Dibujada acá con un
              segundo maquetador, lo que se aprueba en pantalla deja de ser lo
              que llega — que es justo lo que esta pantalla vino a resolver.
            -->
            <p v-if="preview?.sample" class="em-preview-note">
              ⚠️ Todavía no elegiste destinatarios, así que esto va con datos de
              ejemplo. Elegí a alguien y vas a ver su correo de verdad.
            </p>
            <p v-else-if="preview" class="em-preview-note is-real">
              Es el correo de <strong>{{ preview.recipient.name || preview.recipient.email }}</strong>,
              con sus datos ya puestos.
            </p>

            <!--
              El asunto sale solo cuando hay algo que mostrar: un renglón
              «ASUNTO —» sobre una tarjeta vacía parece un campo que no se pudo
              cargar, cuando lo que pasa es que la campaña todavía no se guardó.
            -->
            <p v-if="preview?.subject" class="em-preview-subject">
              <span class="em-preview-label">Asunto</span>
              {{ preview.subject }}
            </p>

            <!--
              Va en un iframe y no en un `<div v-html>`: el correo trae su propio
              `<body>` con sus estilos, y suelto en la página pelearía con el CSS
              del panel — lo que se vería sería el correo mezclado con el panel y
              no el correo. Es el mismo iframe que usa la vista previa del
              comprobante de pago.
            -->
            <iframe
              v-if="preview?.html" :srcdoc="preview.html" class="em-preview-frame"
              title="Vista previa del correo"
            ></iframe>
            <!--
              El vacío ocupa el alto del correo que va a ir ahí, en vez de dejar
              la tarjeta como una tira de dos renglones al lado de un formulario
              largo: así se ve dónde va a aparecer el diseño y la pantalla no se
              reacomoda entera al guardar.
            -->
            <div v-else class="em-preview-empty">
              <span class="em-preview-empty-icon">✉️</span>
              <p>{{ isNew ? 'Guardá la campaña y acá vas a ver el correo tal como le va a llegar.' : 'Armando la vista previa…' }}</p>
            </div>
          </div>
        </div>

        <!-- ── Cómo le fue a la tanda ── -->
        <div v-if="selected && selected.recipients?.length > 0 && selected.status !== 'borrador'" class="card em-result">
          <h3 class="card-title">
            Cómo le fue
            <span class="em-result-count">
              {{ sentCount }} enviados · {{ failedCount }} con error · {{ pendingCount }} pendientes
            </span>
          </h3>
          <!--
            Los que fallaron van primero y con el motivo del servidor de correo
            tal cual: es lo único que dice qué corregir, y traducido no se puede
            buscar. Esconderlos dejaría la campaña diciendo «enviado» con gente
            que no recibió nada.
          -->
          <ul class="em-result-list">
            <li v-for="r in sortedResults" :key="r.id">
              <span :class="['pill', r.status === 'enviado' ? 'pill-success' : r.status === 'fallido' ? 'pill-danger' : 'pill-neutral']">
                {{ r.status }}
              </span>
              <span class="em-result-email">{{ r.email }}</span>
              <span v-if="r.error" class="em-result-error">{{ r.error }}</span>
            </li>
          </ul>
        </div>
      </section>
    </div>
  </main>
</template>

<script setup>
import { computed, onMounted, onUnmounted, ref, watch } from 'vue';
import { apiFetch } from '../apiClient.js';

/**
 * Email marketing: escribir el correo, verlo y elegir a quién le sale.
 *
 * Las dos decisiones que ordenan la pantalla vienen del pedido original:
 *
 * (1) **La vista previa está siempre a la vista**, a la derecha y no detrás de
 *     un botón ni de una pestaña: es lo único que se puede revisar antes de que
 *     el correo sea irreversible, y escondida nadie la abre.
 *
 * (2) **La vista previa la arma el servidor**, con la misma función que manda
 *     el correo. Dibujarla acá con un segundo maquetador haría que lo aprobado
 *     en pantalla no sea lo que llega.
 */

/*
 * Las dos plantillas, repetidas acá para poder nombrarlas en el desplegable.
 * Es una copia del catálogo del servidor (`EMAIL_TEMPLATES`) y lo correcto
 * sería traerlas del `GET`; se deja escrita porque son dos y porque el servidor
 * ya rechaza lo que no reconoce — pero si llegan a ser cinco, hay que pedirlas.
 */
const TEMPLATES = [
  { key: 'anuncio', label: 'Anuncio', hint: 'Título grande, el texto y un botón. Para novedades y promociones.' },
  { key: 'carta', label: 'Carta', hint: 'Sin título grande: se lee como un correo escrito a mano.' }
];

const MERGE_FIELDS = [
  { key: 'nombre', label: 'Nombre de pila' },
  { key: 'nombre_completo', label: 'Nombre completo' },
  { key: 'correo', label: 'Su correo' },
  { key: 'universidad', label: 'Universidad' },
  { key: 'carrera', label: 'Carrera' }
];

const EMPTY_FORM = {
  name: '',
  subject: '',
  preheader: '',
  heading: '',
  body: '',
  template: 'anuncio',
  action_url: '',
  action_label: ''
};

const campaigns = ref([]);
const selected = ref(null);
const selectedId = ref(null);
const isNew = ref(false);
const tab = ref('contenido');
const form = ref({ ...EMPTY_FORM });

const audience = ref({ recipients: [], total: 0, optedOut: 0, scope: null });
const audienceSearch = ref('');
const audienceGroup = ref('todos');
const chosen = ref(new Set());

const preview = ref(null);
const previewEmail = ref('');

const loadingList = ref(false);
const loadingAudience = ref(false);
const saving = ref(false);
const sending = ref(false);
const sendingTest = ref(false);
const feedback = ref(null);

let previewTimer = null;
let progressTimer = null;

const locked = computed(() => Boolean(selected.value) && selected.value.status !== 'borrador');
const templateHint = computed(
  () => TEMPLATES.find((t) => t.key === form.value.template)?.hint || ''
);

/** Lo que de esta lista se puede elegir: el dado de baja se ve pero no se marca. */
const selectableRows = computed(() => audience.value.recipients.filter((r) => !r.opted_out));
const allVisibleChosen = computed(
  () => selectableRows.value.length > 0 && selectableRows.value.every((r) => chosen.value.has(r.email))
);

/** Entre quiénes se puede mirar la vista previa: los que ya están guardados. */
const recipientOptions = computed(() => selected.value?.recipients || []);

const sentCount = computed(() => (selected.value?.recipients || []).filter((r) => r.status === 'enviado').length);
const failedCount = computed(() => (selected.value?.recipients || []).filter((r) => r.status === 'fallido').length);
const pendingCount = computed(() => (selected.value?.recipients || []).filter((r) => r.status === 'pendiente').length);

/** Los que fallaron primero: son los únicos sobre los que hay algo que hacer. */
const sortedResults = computed(() => {
  const peso = { fallido: 0, pendiente: 1, enviado: 2 };
  return [...(selected.value?.recipients || [])].sort(
    (a, b) => (peso[a.status] ?? 3) - (peso[b.status] ?? 3)
  );
});

function say(text, kind = 'ok') {
  feedback.value = { text, kind };
  setTimeout(() => { feedback.value = null; }, 6000);
}

function statusLabel(status) {
  return { borrador: 'Borrador', enviando: 'Enviando…', enviado: 'Enviado' }[status] || status;
}
function statusPill(status) {
  return { borrador: 'pill-neutral', enviando: 'pill-warning', enviado: 'pill-success' }[status] || 'pill-neutral';
}

/*
 * `apiFetch` devuelve la **Response cruda** y no el JSON: adjunta el token y
 * cierra la sesión con un 401, nada más. Esta pantalla estaba escrita como si
 * devolviera el cuerpo ya parseado, así que `audience.value` quedaba siendo una
 * Response —sin `recipients`— y la pestaña de destinatarios se caía al dibujar
 * ("Cannot read properties of undefined (reading 'filter')"); lo mismo le
 * pasaba a la lista, a la vista previa y al guardado, que no fallaban a la
 * vista porque el servidor sí hacía su parte. El wrapper se hace acá y no en
 * `apiClient.js` porque las otras cuarenta vistas dependen de recibir la
 * Response.
 */
async function pedirJson(url, options) {
  const response = await apiFetch(url, options);
  const data = await response.json().catch(() => null);
  if (!response.ok) {
    throw new Error(data?.error || `No se pudo completar la operación (${response.status}).`);
  }
  return data ?? {};
}

async function loadCampaigns() {
  loadingList.value = true;
  try {
    const data = await pedirJson('/api/email-marketing/campaigns');
    campaigns.value = data.campaigns || [];
  } catch (error) {
    say(error.message || 'No se pudieron cargar las campañas.', 'error');
  } finally {
    loadingList.value = false;
  }
}

async function selectCampaign(id) {
  isNew.value = false;
  selectedId.value = id;
  tab.value = 'contenido';
  try {
    const data = await pedirJson(`/api/email-marketing/campaigns/${id}`);
    selected.value = data;
    form.value = {
      name: data.name || '',
      subject: data.subject || '',
      preheader: data.preheader || '',
      heading: data.heading || '',
      body: data.body || '',
      template: data.template || 'anuncio',
      action_url: data.action_url || '',
      action_label: data.action_label || ''
    };
    // Lo elegido se rearma desde las filas guardadas y no se conserva de la
    // campaña anterior: arrastrada, la lista de destinatarios de una campaña
    // terminaría escribiéndose sobre otra.
    chosen.value = new Set((data.recipients || []).map((r) => r.email));
    previewEmail.value = data.recipients?.[0]?.email || '';
    await loadPreview();
    watchProgress();
  } catch (error) {
    say(error.message || 'No se pudo abrir la campaña.', 'error');
  }
}

function startNew() {
  isNew.value = true;
  selected.value = null;
  selectedId.value = null;
  tab.value = 'contenido';
  form.value = { ...EMPTY_FORM };
  chosen.value = new Set();
  preview.value = null;
  stopProgress();
}

async function save() {
  saving.value = true;
  try {
    const cuerpo = JSON.stringify(form.value);
    const guardada = isNew.value
      ? await pedirJson('/api/email-marketing/campaigns', { method: 'POST', body: cuerpo })
      : await pedirJson(`/api/email-marketing/campaigns/${selectedId.value}`, { method: 'PUT', body: cuerpo });

    const eraNueva = isNew.value;
    isNew.value = false;
    selectedId.value = guardada.id;
    selected.value = guardada;

    // Los destinatarios se guardan aparte (es otra ruta, y otra foto completa):
    // así, corregir una coma del asunto no reescribe la lista entera.
    if (!eraNueva || chosen.value.size > 0) await saveRecipients();

    await Promise.all([loadCampaigns(), loadPreview()]);
    say('Guardado.');
  } catch (error) {
    say(error.message || 'No se pudo guardar.', 'error');
  } finally {
    saving.value = false;
  }
}

async function saveRecipients() {
  const data = await pedirJson(`/api/email-marketing/campaigns/${selectedId.value}/recipients`, {
    method: 'PUT',
    body: JSON.stringify({ emails: [...chosen.value] })
  });
  /*
   * Lo que el servidor salteó se dice y no se traga: un correo que no está en
   * ninguna ficha, o uno dado de baja, se queda afuera, y sin el aviso quien
   * armó la lista cree que le va a salir a doscientos cuando le sale a ciento
   * noventa.
   */
  const { optedOut = 0, unknown = 0 } = data.skipped || {};
  if (optedOut > 0 || unknown > 0) {
    const partes = [];
    if (optedOut > 0) partes.push(`${optedOut} se dieron de baja`);
    if (unknown > 0) partes.push(`${unknown} no están en ninguna ficha`);
    say(`Quedaron ${data.recipients} destinatarios: ${partes.join(' y ')}.`, 'warn');
  }
  const refrescada = await pedirJson(`/api/email-marketing/campaigns/${selectedId.value}`);
  selected.value = refrescada;
  chosen.value = new Set((refrescada.recipients || []).map((r) => r.email));
  if (!previewEmail.value) previewEmail.value = refrescada.recipients?.[0]?.email || '';
}

async function loadAudience() {
  loadingAudience.value = true;
  try {
    const params = new URLSearchParams({ search: audienceSearch.value, group: audienceGroup.value });
    audience.value = await pedirJson(`/api/email-marketing/audience?${params}`);
  } catch (error) {
    say(error.message || 'No se pudieron cargar los correos registrados.', 'error');
  } finally {
    loadingAudience.value = false;
  }
}

function openRecipients() {
  if (isNew.value) return;
  tab.value = 'destinatarios';
  if (audience.value.recipients.length === 0) loadAudience();
}

function toggleOne(email) {
  const copia = new Set(chosen.value);
  if (copia.has(email)) copia.delete(email); else copia.add(email);
  chosen.value = copia;
}

function toggleAllVisible() {
  const copia = new Set(chosen.value);
  if (allVisibleChosen.value) {
    for (const fila of selectableRows.value) copia.delete(fila.email);
  } else {
    for (const fila of selectableRows.value) copia.add(fila.email);
  }
  chosen.value = copia;
}

function insertMerge(key) {
  // Se agrega al final del mensaje y no en la posición del cursor: es un campo
  // compartido entre dos cajas (asunto y mensaje), y adivinar en cuál estaba el
  // cursor acierta a veces y mete el marcador en la otra el resto.
  form.value.body = `${form.value.body}{{${key}}}`;
}

async function loadPreview() {
  if (!selectedId.value) return;
  try {
    const params = previewEmail.value ? `?email=${encodeURIComponent(previewEmail.value)}` : '';
    preview.value = await pedirJson(`/api/email-marketing/campaigns/${selectedId.value}/preview${params}`);
  } catch (error) {
    say(error.message || 'No se pudo armar la vista previa.', 'error');
  }
}

/*
 * La vista previa sigue a lo que se escribe, con un respiro: pedirla en cada
 * tecla son veinte llamadas por palabra. Pide el borrador GUARDADO, así que
 * primero se guarda — con un camino que no guardara, la pantalla mostraría una
 * cosa y el envío mandaría otra, que es lo único que esto no puede permitirse.
 */
watch(form, () => {
  if (isNew.value || locked.value) return;
  clearTimeout(previewTimer);
  previewTimer = setTimeout(async () => {
    try {
      await pedirJson(`/api/email-marketing/campaigns/${selectedId.value}`, {
        method: 'PUT',
        body: JSON.stringify(form.value)
      });
      await loadPreview();
    } catch {
      // Un borrador a medio escribir no valida (le falta el asunto, o el
      // mensaje): no se avisa nada, porque el error saldría mientras alguien
      // está tecleando y la vista previa se actualiza sola en cuanto completa.
    }
  }, 1200);
}, { deep: true });

/*
 * Mientras la tanda corre, la pantalla la sigue. El avance se lee de las filas
 * de destinatarios —el estado está en la base y no en la memoria del servidor—,
 * así que se consulta en vez de esperar una respuesta que tardaría minutos.
 */
function watchProgress() {
  stopProgress();
  if (selected.value?.status !== 'enviando') return;
  progressTimer = setInterval(async () => {
    try {
      const data = await pedirJson(`/api/email-marketing/campaigns/${selectedId.value}`);
      selected.value = data;
      if (data.status !== 'enviando') {
        stopProgress();
        await loadCampaigns();
        say(`Terminó el envío: ${sentCount.value} enviados, ${failedCount.value} con error.`);
      }
    } catch {
      stopProgress();
    }
  }, 4000);
}
function stopProgress() {
  clearInterval(progressTimer);
  progressTimer = null;
}

async function sendTest() {
  sendingTest.value = true;
  try {
    const data = await pedirJson(`/api/email-marketing/campaigns/${selectedId.value}/test`, { method: 'POST' });
    say(`Te mandamos la prueba a ${data.recipient}. Miralo en tu correo, no acá.`);
  } catch (error) {
    say(error.message || 'No se pudo mandar la prueba.', 'error');
  } finally {
    sendingTest.value = false;
  }
}

async function confirmSend() {
  /*
   * Se pregunta antes, y la pregunta dice el número: un correo mandado no se
   * deshace, y es el único botón del panel del que eso es literal. El resto de
   * las confirmaciones del panel protegen un dato que se puede volver a cargar.
   */
  const cuantos = locked.value ? failedCount.value : chosen.value.size;
  const texto = locked.value
    ? `¿Reintentar el envío a los ${cuantos} que fallaron?`
    : `Vas a mandarle este correo a ${cuantos} ${cuantos === 1 ? 'persona' : 'personas'}. `
      + 'Un correo enviado no se puede deshacer. ¿Lo mandamos?';
  if (!window.confirm(texto)) return;

  sending.value = true;
  try {
    await pedirJson(`/api/email-marketing/campaigns/${selectedId.value}/send`, { method: 'POST' });
    const data = await pedirJson(`/api/email-marketing/campaigns/${selectedId.value}`);
    selected.value = data;
    await loadCampaigns();
    say('Empezó a salir. Te vamos mostrando el avance acá abajo.');
    watchProgress();
  } catch (error) {
    say(error.message || 'No se pudo enviar.', 'error');
  } finally {
    sending.value = false;
  }
}

onMounted(loadCampaigns);
onUnmounted(() => {
  clearTimeout(previewTimer);
  stopProgress();
});
</script>

<style scoped>
.em-header {
  display: flex;
  justify-content: space-between;
  align-items: flex-start;
  gap: 1rem;
  flex-wrap: wrap;
  margin-bottom: 0.9rem;
}
.em-header-actions { display: flex; gap: 0.5rem; flex-wrap: wrap; }

.em-feedback {
  margin: 0 0 0.8rem;
  padding: 0.55rem 0.8rem;
  border-radius: var(--radius-sm);
  font-size: 0.85rem;
  border: 1px solid transparent;
}
.em-feedback.is-ok { background: rgba(46, 125, 70, 0.12); border-color: rgba(46, 125, 70, 0.3); color: var(--accent-emerald); }
.em-feedback.is-warn { background: rgba(217, 139, 24, 0.12); border-color: rgba(217, 139, 24, 0.3); color: var(--accent-amber); }
.em-feedback.is-error { background: rgba(200, 50, 50, 0.12); border-color: rgba(200, 50, 50, 0.3); color: #C83232; }

/* La lista a la izquierda y el trabajo a la derecha, como Proyectos. */
.em-layout {
  display: grid;
  grid-template-columns: 260px minmax(0, 1fr);
  gap: 1rem;
  align-items: start;
}

.em-list { padding: 0.8rem; position: sticky; top: 0.5rem; max-height: calc(100vh - 7rem); overflow-y: auto; }
.em-list-row {
  display: flex;
  flex-direction: column;
  gap: 0.25rem;
  width: 100%;
  text-align: left;
  background: transparent;
  border: 1px solid transparent;
  border-radius: var(--radius-sm);
  padding: 0.5rem 0.55rem;
  cursor: pointer;
  color: inherit;
}
.em-list-row:hover { background: var(--bg-card-hover); }
.em-list-row.is-active { background: var(--bg-card-hover); border-color: var(--border-color); }
.em-list-name { font-weight: 600; font-size: 0.86rem; color: var(--text-main); }
.em-list-meta { display: flex; align-items: center; gap: 0.4rem; flex-wrap: wrap; }
.em-list-count { font-size: 0.72rem; color: var(--text-muted); }
.em-list-failed { color: #C83232; font-style: normal; }

.em-placeholder { padding: 2.5rem 1rem; text-align: center; color: var(--text-muted); }

.em-tabs { display: flex; gap: 0.4rem; margin-bottom: 0.6rem; }
.em-tab {
  background: transparent;
  border: 1px solid var(--border-color);
  border-radius: var(--radius-sm);
  padding: 0.4rem 0.8rem;
  font-size: 0.83rem;
  cursor: pointer;
  color: var(--text-muted);
}
.em-tab.is-on { background: var(--bg-card-hover); color: var(--text-main); font-weight: 600; }
.em-tab:disabled { opacity: 0.5; cursor: not-allowed; }
.em-tab-badge {
  display: inline-block;
  margin-left: 0.3rem;
  padding: 0 0.35rem;
  border-radius: 999px;
  background: var(--accent-emerald);
  color: #fff;
  font-size: 0.7rem;
}

/*
 * El formulario y la vista previa, lado a lado: el diseño es lo que esta
 * pantalla vino a mostrar, así que no se esconde detrás de una pestaña.
 *
 * La vista previa se tope en 640 px y no se lleva la mitad de la pantalla: el
 * correo se maqueta a 600 px de ancho (es lo que entra en una ventana de Gmail
 * y en un teléfono), así que todo lo que sobre de ahí no agranda el correo —
 * agrega fondo gris alrededor mientras le roba ancho al formulario, que sí lo
 * usa. `minmax(0, …)` en las dos porque el iframe y la tabla de resultados
 * tienen ancho mínimo propio y con `1fr` a secas se comen la rejilla.
 */
.em-panes {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(0, 640px);
  gap: 1rem;
  align-items: start;
}
/*
 * Y el formulario tampoco se estira sin fin: un campo de texto de 900 px es
 * más largo que cualquier cosa que se escriba adentro, y la etiqueta queda a
 * una cuadra del final del campo. El resto del panel es denso y esta pantalla
 * no tiene por qué ser la excepción.
 */
.em-form { padding: 1rem; }
.em-form > .form-group,
.em-form > .field-hint { max-width: 620px; }
.em-action-pair { display: grid; grid-template-columns: 1fr 1fr; gap: 0.6rem; }

.em-locked {
  margin: 0 0 0.8rem;
  padding: 0.55rem 0.7rem;
  border-radius: var(--radius-sm);
  background: rgba(127, 127, 127, 0.1);
  border: 1px solid var(--border-color);
  font-size: 0.82rem;
  color: var(--text-muted);
}

.em-merge { display: flex; flex-wrap: wrap; gap: 0.35rem; }
.em-merge-chip {
  background: transparent;
  border: 1px dashed var(--border-color);
  border-radius: 999px;
  padding: 0.22rem 0.6rem;
  font-size: 0.75rem;
  cursor: pointer;
  color: var(--text-muted);
}
.em-merge-chip:hover:not(:disabled) { border-style: solid; color: var(--text-main); }
.em-merge-chip:disabled { opacity: 0.5; cursor: not-allowed; }

.em-form-footer {
  display: flex;
  gap: 0.5rem;
  flex-wrap: wrap;
  margin-top: 1rem;
  padding-top: 0.8rem;
  border-top: 1px solid var(--border-color);
}

.em-aud-bar { display: grid; grid-template-columns: minmax(0, 1fr) auto auto; gap: 0.5rem; margin-bottom: 0.6rem; }
.em-scope {
  margin: 0 0 0.6rem;
  font-size: 0.78rem;
  color: var(--text-muted);
  padding: 0.45rem 0.6rem;
  background: rgba(127, 127, 127, 0.08);
  border-radius: var(--radius-sm);
}
.em-aud-head {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 0.6rem;
  flex-wrap: wrap;
  padding-bottom: 0.5rem;
  border-bottom: 1px solid var(--border-color);
  margin-bottom: 0.4rem;
}
.em-check-all { display: flex; align-items: center; gap: 0.4rem; font-size: 0.8rem; cursor: pointer; }
.em-aud-count { font-size: 0.8rem; color: var(--text-muted); }
.em-aud-count em { font-style: normal; }

.em-aud-list { list-style: none; margin: 0; padding: 0; max-height: 420px; overflow-y: auto; }
.em-aud-list li {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 0.5rem;
  padding: 0.4rem 0.2rem;
  border-bottom: 1px solid var(--border-color);
}
.em-aud-list li.is-out { opacity: 0.6; }
.em-aud-list label { display: flex; align-items: center; gap: 0.5rem; cursor: pointer; min-width: 0; }
.em-aud-person { display: flex; flex-direction: column; min-width: 0; }
.em-aud-person strong { font-size: 0.83rem; color: var(--text-main); }
.em-aud-email { font-size: 0.74rem; color: var(--text-muted); overflow: hidden; text-overflow: ellipsis; }
.em-aud-tags { display: flex; gap: 0.3rem; flex-shrink: 0; }

.em-preview { padding: 1rem; position: sticky; top: 0.5rem; }
.em-preview-head { display: flex; justify-content: space-between; align-items: center; gap: 0.6rem; }
.em-preview-pick { max-width: 55%; font-size: 0.78rem; }
.em-preview-note {
  margin: 0.5rem 0;
  font-size: 0.78rem;
  padding: 0.45rem 0.6rem;
  border-radius: var(--radius-sm);
  background: rgba(217, 139, 24, 0.12);
  color: var(--accent-amber);
}
.em-preview-note.is-real { background: rgba(46, 125, 70, 0.1); color: var(--accent-emerald); }
.em-preview-subject {
  margin: 0.4rem 0 0.6rem;
  font-size: 0.86rem;
  color: var(--text-main);
  font-weight: 600;
}
.em-preview-label {
  display: inline-block;
  margin-right: 0.4rem;
  font-size: 0.68rem;
  text-transform: uppercase;
  letter-spacing: 0.04em;
  color: var(--text-muted);
  font-weight: 500;
}
.em-preview-empty {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 0.5rem;
  /* El mismo alto que el iframe: lo que va a ocupar el correo cuando aparezca. */
  height: 560px;
  border: 1px dashed var(--border-color);
  border-radius: var(--radius-sm);
  color: var(--text-muted);
  font-size: 0.84rem;
  text-align: center;
  padding: 1rem;
}
.em-preview-empty p { margin: 0; max-width: 24rem; }
.em-preview-empty-icon { font-size: 1.8rem; opacity: 0.55; }

.em-preview-frame {
  width: 100%;
  height: 560px;
  border: 1px solid var(--border-color);
  border-radius: var(--radius-sm);
  background: #F1F5F9;
}

.em-result { padding: 1rem; margin-top: 1rem; }
.em-result-count { font-size: 0.78rem; font-weight: 400; color: var(--text-muted); margin-left: 0.5rem; }
.em-result-list { list-style: none; margin: 0.5rem 0 0; padding: 0; max-height: 300px; overflow-y: auto; }
.em-result-list li {
  display: flex;
  align-items: center;
  gap: 0.5rem;
  padding: 0.35rem 0.2rem;
  border-bottom: 1px solid var(--border-color);
  font-size: 0.8rem;
}
.em-result-email { color: var(--text-main); }
.em-result-error { color: #C83232; font-size: 0.74rem; }

.em-empty { color: var(--text-muted); font-size: 0.84rem; padding: 0.8rem 0; }

/*
 * Por debajo de 1100 px la vista previa baja: en una pantalla angosta, dos
 * columnas dejan el correo en 300 px de ancho, que es más angosto que el
 * teléfono en el que se va a leer y entonces la vista previa deja de mostrar
 * lo que muestra.
 */
@media (max-width: 1100px) {
  .em-panes { grid-template-columns: minmax(0, 1fr); }
  .em-preview { position: static; }
}

@media (max-width: 900px) {
  .em-layout { grid-template-columns: minmax(0, 1fr); }
  .em-list { position: static; max-height: 240px; }
  .em-aud-bar { grid-template-columns: minmax(0, 1fr); }
  .em-action-pair { grid-template-columns: minmax(0, 1fr); }
}
</style>
