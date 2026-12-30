<template>
  <main class="container-fluid bot-perf-page">
    <header class="bp-header">
      <div>
        <h2 class="section-heading"><span class="heading-icon">🤖</span> Rendimiento del Bot</h2>
        <p class="section-subheading">
          Hasta dónde llega cada conversación con Avan, a quién hay que atender hoy y si la IA está contestando.
        </p>
      </div>
      <div class="bp-controls">
        <div class="bp-segmented" role="group" aria-label="Período">
          <button
            v-for="option in PERIODS"
            :key="option"
            type="button"
            :class="{ 'is-active': days === option }"
            :aria-pressed="days === option"
            @click="days = option"
          >{{ option }} días</button>
        </div>
        <select v-model="source" class="form-select bp-source" aria-label="Filtrar por origen o anuncio">
          <option value="">Todos los orígenes</option>
          <optgroup v-if="report?.sources.platforms.length" label="Plataforma">
            <option v-for="o in report.sources.platforms" :key="o.key" :value="o.key">{{ o.label }} ({{ o.total }})</option>
          </optgroup>
          <optgroup v-if="report?.sources.ads.length" label="Anuncio">
            <option v-for="o in report.sources.ads" :key="o.key" :value="o.key">{{ o.label }} ({{ o.total }})</option>
          </optgroup>
        </select>
        <button type="button" class="btn-action-secondary" :disabled="isLoading" @click="load">
          {{ isLoading ? 'Cargando…' : '🔄 Actualizar' }}
        </button>
      </div>
    </header>

    <p v-if="error" class="bp-note is-bad" role="alert">{{ error }}</p>

    <template v-if="report">
      <p v-if="!report.available" class="bp-note is-bad">
        El embudo todavía no se está registrando: falta aplicar la migración pendiente (npm run migrate) en el
        servidor. Las listas de abajo sí funcionan.
      </p>
      <p v-else-if="!report.recordingSince" class="bp-note">
        El embudo empieza a llenarse con las próximas conversaciones nuevas. Las listas de abajo ya funcionan.
      </p>
      <p v-else-if="recordingIsPartial" class="bp-note">
        El embudo se registra desde el {{ formatDay(report.recordingSince) }}: lo anterior no está contado.
      </p>

      <section class="bp-kpis" aria-label="Resumen">
        <article class="bp-kpi">
          <span class="bp-kpi-label">Conversaciones nuevas</span>
          <strong>{{ integer(report.funnel.total) }}</strong>
          <span class="bp-kpi-foot">{{ report.previous ? `${integer(report.previous.total)} en el período anterior` : `últimos ${report.days} días` }}</span>
        </article>
        <article class="bp-kpi">
          <span class="bp-kpi-label">Reservaron reunión</span>
          <strong>{{ integer(report.funnel.booked) }} <small>{{ pct(report.funnel.bookingRate) }}</small></strong>
          <span class="bp-kpi-foot">
            <template v-if="bookingDelta">{{ bookingDelta.arrow }} {{ bookingDelta.text }} contra el período anterior</template>
            <template v-else>Sin período anterior completo para comparar</template>
          </span>
        </article>
        <article class="bp-kpi">
          <span class="bp-kpi-label">Asistieron</span>
          <strong>{{ integer(report.attendance.attended) }}</strong>
          <span class="bp-kpi-foot">{{ attendanceNote }}</span>
        </article>
        <article class="bp-kpi" :class="{ 'is-bad': report.health.fallback > 0 }">
          <span class="bp-kpi-label">Respuestas sin IA</span>
          <strong>{{ integer(report.health.fallback) }} <small>{{ pct(report.health.fallbackRate) }}</small></strong>
          <span class="bp-kpi-foot">de {{ integer(report.health.total) }} respuestas, todos los orígenes</span>
        </article>
      </section>

      <section class="bp-card">
        <h3>¿Dónde se quedan?</h3>
        <p v-if="!report.funnel.total" class="bp-empty">No hay conversaciones registradas en este período{{ source ? ' para ese origen' : '' }}.</p>
        <template v-else>
          <p v-if="dropText" class="bp-drop">{{ dropText }}</p>
          <ol class="bp-funnel">
            <li v-for="step in report.funnel.steps" :key="step.key">
              <div class="bp-step-head">
                <span class="bp-step-name">{{ step.label }}</span>
                <span class="bp-step-value"><strong>{{ integer(step.reached) }}</strong> · {{ pct(step.ofTotal) }}</span>
              </div>
              <div class="bp-track"><div class="bp-bar" :style="{ width: `${step.ofTotal || 0}%` }"></div></div>
              <p v-if="stoppedText(step)" class="bp-step-foot">{{ stoppedText(step) }}</p>
            </li>
          </ol>
          <p v-if="report.price.asked.total" class="bp-price">
            💰 Preguntaron el precio: {{ integer(report.price.asked.total) }}. De ellos reservó el
            <strong>{{ pct(report.price.asked.rate) }}</strong>; del resto, el <strong>{{ pct(report.price.rest.rate) }}</strong>.
          </p>
        </template>
      </section>

      <section class="bp-card">
        <h3>Para atender hoy</h3>
        <p class="bp-hint">
          Cada persona sale una sola vez, en lo más urgente.
          <template v-if="report.todo.scope === 'mine'">Ves tus leads y los contactos que todavía no tienen ficha.</template>
        </p>
        <div class="bp-tabs" role="tablist" aria-label="Listas de pendientes">
          <button
            v-for="list in report.todo.lists"
            :key="list.key"
            type="button"
            role="tab"
            :aria-selected="activeList?.key === list.key"
            :class="{ 'is-active': activeList?.key === list.key }"
            @click="listKey = list.key"
          >{{ list.label }} <span class="bp-count">{{ list.total }}</span></button>
        </div>

        <p v-if="!activeList.total" class="bp-empty">Nadie en esta lista 🎉</p>
        <ul v-else class="bp-list">
          <li v-for="row in activeList.rows" :key="row.waId">
            <div class="bp-person">
              <div class="bp-person-head">
                <strong>{{ row.name }}</strong>
                <span class="bp-when">{{ ago(row.since) }}</span>
                <span v-if="row.askedPrice" class="pill pill-warning">Preguntó el precio</span>
                <span v-if="!row.windowOpen" class="pill pill-neutral" title="Pasaron más de 24 h desde su último mensaje: WhatsApp solo admite plantillas">Fuera de las 24 h</span>
              </div>
              <p v-if="row.reason" class="bp-reason">{{ row.reason }}</p>
              <p class="bp-message">{{ row.lastFromContact ? 'Escribió' : 'Le dijimos' }}: «{{ row.lastMessage }}»</p>
              <p class="bp-meta">{{ row.origin }} · {{ row.assignedTo ? `A cargo: ${row.assignedTo}` : 'Sin asignar' }}</p>
            </div>
            <div class="bp-actions">
              <router-link v-if="canOpenChat" class="btn-action-primary" :to="{ path: '/admin/whatsapp', query: { waId: row.waId } }">Abrir chat</router-link>
              <router-link v-if="canOpenLead(row)" class="btn-action-secondary" :to="leadLink(row)">Ver ficha</router-link>
            </div>
          </li>
        </ul>
        <p v-if="activeList.truncated" class="bp-hint">Se muestran {{ activeList.rows.length }} de {{ activeList.total }}.</p>
      </section>

      <section class="bp-card">
        <h3>Salud del bot</h3>
        <p class="bp-hint">Últimos {{ report.days }} días, todos los orígenes.</p>
        <p v-if="!report.health.quality?.disponible" class="bp-empty">{{ report.health.quality?.aviso || 'El monitor de calidad no está disponible.' }}</p>
        <template v-else>
          <div class="bp-health">
            <button
              v-for="kind in KINDS"
              :key="kind.key"
              type="button"
              :aria-expanded="openKind === kind.key"
              :class="{ 'is-active': openKind === kind.key }"
              @click="toggleKind(kind.key)"
            >
              <strong>{{ integer(report.health.quality.porPregunta[kind.key].total) }}</strong>
              <span>{{ kind.label }}</span>
            </button>
          </div>
          <template v-if="openKind">
            <p v-if="eventsLoading" class="bp-empty">Cargando…</p>
            <p v-else-if="eventsError" class="bp-note is-bad" role="alert">{{ eventsError }}</p>
            <p v-else-if="!events.length" class="bp-empty">Sin registros en este período.</p>
            <ul v-else class="bp-events">
              <li v-for="event in events" :key="event.id">
                <span class="bp-when">{{ formatDateTime(event.created_at) }}</span>
                <span>{{ EVENT_LABELS[event.event_type] || event.event_type }}<template v-if="event.detail">: {{ event.detail }}</template></span>
                <router-link v-if="canOpenChat && event.wa_id" :to="{ path: '/admin/whatsapp', query: { waId: event.wa_id } }">Ver chat</router-link>
              </li>
            </ul>
          </template>
        </template>
      </section>
    </template>
  </main>
</template>

<script setup>
import { computed, onMounted, ref, watch } from 'vue';
import { apiFetch } from '../apiClient.js';
import { hasPermission } from '../auth.js';
import { leadBoardPermission, leadFunnelLink } from '../leadDeepLink.js';
import { integer, pct, pointDelta } from '../components/report/reportFormat.js';

const PERIODS = [7, 30, 90];
const EVENTS_SHOWN = 50;

const KINDS = [
  { key: 'error', label: 'Errores' },
  { key: 'pregunta_no_resuelta', label: 'Preguntas sin resolver' },
  { key: 'respuesta_repetida', label: 'Respuestas repetidas' },
  { key: 'abandono', label: 'Abandonos' }
];

// Los más frecuentes; los que no estén salen con su clave, que igual se puede buscar.
const EVENT_LABELS = {
  llm_fallback: 'La IA no respondió y contestó el guion fijo',
  conversation_turn_failed: 'Se cayó una respuesta',
  turn_error_recovering: 'Se cayó una respuesta y se recuperó',
  send_failed: 'No se pudo enviar un mensaje',
  google_calendar_disconnected: 'Google Calendar desconectado',
  whatsapp_reminder_undeliverable: 'Recordatorio que no se pudo entregar',
  step_miss: 'No entendió la respuesta',
  scheduling_aside_failed: 'No pudo revisar una pregunta',
  slot_reply_no_alternatives: 'No tenía otro horario que ofrecer',
  unreadable_message: 'Mandó algo que el bot no puede leer',
  garbage_value_ignored: 'Dato sin sentido',
  redundant_message_suppressed: 'Iba a repetir un mensaje',
  redundant_question_fixed: 'Iba a repetir una pregunta',
  send_skipped_duplicate: 'Mensaje duplicado que no salió',
  confirm_reasked: 'Volvió a pedir la confirmación',
  inactivity_frozen: 'El contacto dejó de responder',
  unanswered_inbound: 'Escribió y nadie le respondió',
  handoff_unattended: 'Derivado a un asesor y sin atender',
  paused_inbound_message: 'Escribió con el bot en pausa',
  orphan_inbound_recovered: 'Conversación sin ficha recuperada'
};

const days = ref(30);
const source = ref('');
const report = ref(null);
const error = ref('');
const isLoading = ref(false);
const listKey = ref('');
const openKind = ref('');
const events = ref([]);
const eventsLoading = ref(false);
const eventsError = ref('');

const canOpenChat = hasPermission('whatsapp.view');

// Cambiar dos filtros seguidos deja dos pedidos en vuelo: solo vale el último.
let request = 0;
let eventsRequest = 0;

async function load() {
  const current = ++request;
  isLoading.value = true;
  error.value = '';
  try {
    const params = new URLSearchParams({ days: String(days.value) });
    if (source.value) params.set('source', source.value);
    const response = await apiFetch(`/api/whatsapp/bot/performance?${params}`);
    const body = await response.json();
    if (current !== request) return;
    if (!response.ok) throw new Error(body.error || 'No se pudo leer el rendimiento del bot.');
    report.value = body;
  } catch (err) {
    if (current === request) error.value = err.message;
  } finally {
    if (current === request) isLoading.value = false;
  }
  if (openKind.value && current === request) loadEvents();
}

async function loadEvents() {
  const current = ++eventsRequest;
  eventsLoading.value = true;
  eventsError.value = '';
  events.value = [];
  try {
    const response = await apiFetch(`/api/whatsapp/bot/quality?days=${days.value}&kind=${openKind.value}`);
    const body = await response.json();
    if (current !== eventsRequest) return;
    if (!response.ok) throw new Error(body.error || 'No se pudo leer el detalle.');
    events.value = body.events.slice(0, EVENTS_SHOWN);
  } catch (err) {
    if (current === eventsRequest) eventsError.value = err.message;
  } finally {
    if (current === eventsRequest) eventsLoading.value = false;
  }
}

function toggleKind(key) {
  openKind.value = openKind.value === key ? '' : key;
  if (openKind.value) loadEvents();
}

const recordingIsPartial = computed(() => (
  new Date(report.value.recordingSince).getTime() > Date.now() - report.value.days * 24 * 60 * 60 * 1000
));

const bookingDelta = computed(() => (
  report.value.previous ? pointDelta(report.value.funnel.bookingRate, report.value.previous.bookingRate) : null
));

const attendanceNote = computed(() => {
  const a = report.value.attendance;
  const parts = [
    a.missed && `${a.missed} sin asistir`,
    a.upcoming && `${a.upcoming} por ocurrir`,
    a.cancelled && `canceladas: ${a.cancelled}`,
    a.unregistered && `${a.unregistered} sin registrar`
  ].filter(Boolean);
  return parts.length ? parts.join(' · ') : `reuniones reservadas: ${integer(a.booked)}`;
});

const dropText = computed(() => {
  const drop = report.value.funnel.biggestDrop;
  if (!drop) return '';
  const label = (key) => report.value.funnel.steps.find((s) => s.key === key).label;
  return `La mayor caída: ${integer(drop.lost)} no pasaron de «${label(drop.from)}» a «${label(drop.to)}».`;
});

const activeList = computed(() => {
  const lists = report.value.todo.lists;
  return lists.find((l) => l.key === listKey.value) || lists.find((l) => l.total) || lists[0];
});

function stoppedText(step) {
  return [
    step.stopped && `${integer(step.stopped)} ${step.stopped === 1 ? 'sigue' : 'siguen'} en este paso`,
    step.handedOff && `${integer(step.handedOff)} ${step.handedOff === 1 ? 'pasó' : 'pasaron'} a un asesor`,
    step.closed && `${integer(step.closed)} ${step.closed === 1 ? 'cerrada' : 'cerradas'} (no interesado, no califica o pospuesto)`
  ].filter(Boolean).join(' · ');
}

const asLead = (row) => ({ id: row.leadId, stage: { board: row.board } });
const leadLink = (row) => leadFunnelLink(asLead(row));
const canOpenLead = (row) => !!row.leadId && hasPermission(leadBoardPermission(asLead(row)));

const LIMA = 'America/Lima';
const formatDay = (value) => new Date(value).toLocaleDateString('es-PE', { timeZone: LIMA, day: 'numeric', month: 'long' });
const formatDateTime = (value) => new Date(value).toLocaleString('es-PE', {
  timeZone: LIMA, day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit'
});

function ago(value) {
  const minutes = Math.max(0, Math.round((Date.now() - new Date(value).getTime()) / 60000));
  if (minutes < 60) return `hace ${minutes} min`;
  if (minutes < 48 * 60) return `hace ${Math.round(minutes / 60)} h`;
  return `hace ${Math.round(minutes / 1440)} días`;
}

watch([days, source], load);
onMounted(load);
</script>

<style scoped>
/* El azul es el de los otros reportes, ya validado contra los dos fondos. */
.bot-perf-page { --viz: #2F6DC0; padding: var(--page-py) var(--page-px) var(--page-pb); }
:root[data-theme="dark"] .bot-perf-page { --viz: #4A88DA; }

.bp-header { display: flex; flex-wrap: wrap; justify-content: space-between; gap: 0.75rem; margin-bottom: 0.75rem; }
.bp-controls { display: flex; flex-wrap: wrap; gap: 0.5rem; align-items: center; }
.bp-source { width: auto; max-width: 260px; }
.bp-segmented { display: inline-flex; border: 1px solid var(--border-strong); border-radius: var(--radius-md); overflow: hidden; }
.bp-segmented button { border: 0; background: transparent; padding: 0.4rem 0.75rem; font-size: 0.8rem; color: var(--text-sub); cursor: pointer; }
.bp-segmented button.is-active { background: var(--primary); color: #fff; font-weight: 600; }
:root[data-theme="dark"] .bp-segmented button.is-active { color: #101414; }

.bp-note { padding: 0.55rem 0.75rem; margin: 0 0 0.75rem; border: 1px solid var(--border-strong); border-radius: var(--radius-md); font-size: 0.84rem; color: var(--text-sub); }
.bp-note.is-bad { border-color: var(--accent-rose); }

.bp-kpis { display: grid; grid-template-columns: repeat(auto-fit, minmax(190px, 1fr)); gap: 0.6rem; margin-bottom: 0.75rem; }
.bp-kpi, .bp-card { background: var(--bg-card); border: 1px solid var(--border-color); border-radius: var(--radius-md); }
.bp-kpi { display: flex; flex-direction: column; gap: 0.15rem; padding: 0.7rem 0.85rem; }
.bp-kpi.is-bad { border-color: var(--accent-rose); }
.bp-kpi strong { font-size: 1.5rem; color: var(--text-main); }
.bp-kpi small { font-size: 0.9rem; font-weight: 500; color: var(--text-sub); }
.bp-kpi-label { font-size: 0.8rem; color: var(--text-sub); }
.bp-kpi-foot { font-size: 0.75rem; color: var(--text-muted); }

.bp-card { padding: 0.9rem 1rem; margin-bottom: 0.75rem; }
.bp-card h3 { margin: 0 0 0.4rem; font-size: 1rem; }
.bp-hint, .bp-empty { font-size: 0.82rem; color: var(--text-muted); margin: 0 0 0.6rem; }
.bp-drop { font-size: 0.88rem; font-weight: 600; color: var(--text-main); margin: 0 0 0.7rem; }
.bp-price { font-size: 0.85rem; color: var(--text-sub); margin: 0.8rem 0 0; }

.bp-funnel { list-style: none; margin: 0; padding: 0; display: grid; gap: 0.7rem; }
.bp-step-head { display: flex; justify-content: space-between; gap: 0.5rem; font-size: 0.86rem; color: var(--text-sub); }
.bp-step-name { color: var(--text-main); }
.bp-track { height: 12px; margin-top: 0.2rem; background: var(--surface-2); border-radius: 4px; overflow: hidden; }
.bp-bar { height: 100%; background: var(--viz); border-radius: 0 4px 4px 0; }
.bp-step-foot { margin: 0.2rem 0 0; font-size: 0.76rem; color: var(--text-muted); }

.bp-tabs { display: flex; flex-wrap: wrap; gap: 0.4rem; margin-bottom: 0.6rem; }
.bp-tabs button { border: 1px solid var(--border-color); border-radius: 999px; background: transparent; padding: 0.35rem 0.75rem; font-size: 0.82rem; color: var(--text-sub); cursor: pointer; }
.bp-tabs button.is-active { border-color: var(--primary); color: var(--text-main); font-weight: 600; }
.bp-count { margin-left: 0.25rem; font-weight: 700; }

.bp-list, .bp-events { list-style: none; margin: 0; padding: 0; }
.bp-list li { display: flex; justify-content: space-between; align-items: center; gap: 1rem; padding: 0.65rem 0; border-top: 1px solid var(--border-color); }
.bp-person { min-width: 0; }
.bp-person p { margin: 0.15rem 0 0; font-size: 0.82rem; color: var(--text-sub); overflow-wrap: anywhere; }
.bp-person-head { display: flex; flex-wrap: wrap; align-items: center; gap: 0.45rem; }
.bp-person .bp-meta { color: var(--text-muted); font-size: 0.76rem; }
.bp-when { font-size: 0.76rem; color: var(--text-muted); white-space: nowrap; }
.bp-actions { display: flex; gap: 0.4rem; flex-shrink: 0; }
.bp-actions a { text-decoration: none; }
.bp-segmented button, .bp-tabs button, .bp-health button { font-family: inherit; }

.bp-health { display: grid; grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); gap: 0.5rem; }
.bp-health button { display: flex; flex-direction: column; align-items: flex-start; padding: 0.6rem 0.75rem; border: 1px solid var(--border-color); border-radius: var(--radius-md); background: transparent; color: var(--text-sub); font-size: 0.8rem; cursor: pointer; }
.bp-health button.is-active { border-color: var(--primary); }
.bp-health strong { font-size: 1.2rem; color: var(--text-main); }
.bp-events { margin-top: 0.6rem; }
.bp-events li { display: flex; gap: 0.75rem; padding: 0.4rem 0; border-top: 1px solid var(--border-color); font-size: 0.82rem; color: var(--text-sub); overflow-wrap: anywhere; }
.bp-events a { margin-left: auto; white-space: nowrap; }

@media (max-width: 700px) {
  .bp-list li { flex-direction: column; align-items: stretch; gap: 0.5rem; }
  .bp-events li { flex-wrap: wrap; gap: 0.3rem 0.75rem; }
}
</style>
