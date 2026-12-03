<template>
  <!--
    El archivo de contratos firmados: todo lo que el equipo sube desde el botón
    «📝 Contrato firmado» de la ficha del lead, en una sola pantalla.

    La pantalla contesta dos preguntas y no una. La tabla contesta "¿dónde está
    el contrato de este cliente?" —que antes obligaba a saber de antemano a qué
    lead pertenecía y a abrir su ficha—, y el panel de arriba contesta "¿falta
    alguno?", que es la pregunta por la que se entra a un archivo y la que no se
    podía contestar de ninguna manera: no había forma de ver una venta cerrada
    sin su contrato guardado salvo revisando fichas de a una.
  -->
  <main class="container-fluid signed-page">
    <header class="page-header">
      <div class="page-header-titles">
        <span class="page-eyebrow">Lo que volvió firmado</span>
        <h2 class="section-heading"><span class="heading-icon">📝</span> Contratos Firmados</h2>
        <p class="section-subheading">
          Los contratos que el cliente devolvió firmados: los que se subieron como archivo y los
          que viven en Drive. Se registran desde la ficha del lead, en el Funnel de Ventas.
        </p>
      </div>
      <div class="page-header-actions">
        <button type="button" class="btn-action-secondary" :disabled="loading" @click="load">
          {{ loading ? '↻ Cargando…' : '↻ Actualizar' }}
        </button>
      </div>
    </header>

    <p v-if="errorMsg" class="state-banner state-error" role="alert">⚠️ {{ errorMsg }}</p>

    <!--
      El archivo reusa la visibilidad del funnel, así que a quien solo ve sus
      leads la lista le sale corta. Se dice en vez de dejar que la pantalla
      parezca vacía por error: es la misma banda del Reporte de Leads.
    -->
    <p v-if="scopeNote" class="state-banner state-hint">🔒 {{ scopeNote }}</p>

    <div class="kpi-row">
      <div class="kpi-tile">
        <span class="kpi-label">Documentos</span>
        <span class="kpi-value">{{ summary.total }}</span>
        <span class="kpi-sub" v-if="isFiltered">con los filtros puestos</span>
      </div>
      <div class="kpi-tile">
        <span class="kpi-label">Clientes</span>
        <span class="kpi-value">{{ summary.clientes }}</span>
        <span class="kpi-sub">con al menos un contrato archivado</span>
      </div>
      <div class="kpi-tile">
        <span class="kpi-label">Archivo · Enlace</span>
        <span class="kpi-value">{{ summary.archivos }} · {{ summary.enlaces }}</span>
        <span class="kpi-sub">subidos al panel · guardados en Drive</span>
      </div>
      <div class="kpi-tile">
        <span class="kpi-label">Atados a un contrato</span>
        <span class="kpi-value">{{ summary.atados }}</span>
        <span class="kpi-sub">{{ summary.sueltos }} firmados fuera del sistema</span>
      </div>
      <!--
        La única cifra del panel que no cuenta lo que hay sino lo que falta, y
        por eso va con su propio tinte: es lo que hay que ir a buscar.
      -->
      <button
        type="button"
        class="kpi-tile kpi-tile-pending"
        :class="{ 'is-open': showPending, 'is-clean': !pending.total }"
        :aria-expanded="showPending"
        @click="showPending = !showPending"
      >
        <span class="kpi-label">Ventas sin contrato</span>
        <span class="kpi-value">{{ pending.total }}</span>
        <span class="kpi-sub">
          {{ pending.total ? (showPending ? 'ocultar la lista ▲' : 'ver quiénes son ▼') : 'todas tienen el suyo ✓' }}
        </span>
      </button>
    </div>

    <!--
      Las ventas cerradas a las que les falta su contrato archivado. "Venta
      cerrada" se pregunta por el PROYECTO abierto y no por la etapa, que es lo
      que mueven el bot y los automatismos — el mismo criterio con el que
      Campañas cuenta una venta.
    -->
    <section v-if="showPending && pending.total" class="pending-panel">
      <h3 class="pending-title">
        Ventas cerradas sin contrato firmado archivado
        <span class="pending-count">{{ pending.total }}</span>
      </h3>
      <p class="pending-hint">
        Tienen proyecto abierto y ni un solo documento guardado. El contrato se sube desde la ficha
        del cliente, con el botón «📝 Contrato firmado».
      </p>
      <ul class="pending-list">
        <li v-for="lead in pending.leads" :key="lead.id" class="pending-item">
          <component
            :is="linkFor(lead) ? 'router-link' : 'span'"
            v-bind="linkFor(lead) ? { to: linkFor(lead) } : {}"
            class="pending-name"
          >{{ lead.name }}</component>
          <span v-if="lead.stage" class="pill pill-neutral pending-stage">{{ lead.stage.label }}</span>
          <span class="pending-date">cerrada el {{ formatDate(lead.closed_at) }}</span>
        </li>
      </ul>
      <p v-if="pending.truncated" class="pending-hint">
        Se listan las {{ pending.leads.length }} más recientes de {{ pending.total }}: el conteo va
        completo, la lista no.
      </p>
    </section>

    <div class="filters-bar">
      <div class="search-box">
        <span class="search-icon" aria-hidden="true">🔍</span>
        <input
          v-model="search"
          type="search"
          class="search-input"
          placeholder="Cliente, celular, DNI o nombre del documento"
          aria-label="Buscar en el archivo"
        />
      </div>

      <label class="filter-field">
        <span class="filter-label">Cómo está guardado</span>
        <select v-model="source" class="form-select">
          <option value="">Todos</option>
          <option value="archivo">📎 Archivo subido</option>
          <option value="enlace">🔗 Enlace (Drive)</option>
        </select>
      </label>

      <label class="filter-field">
        <span class="filter-label">Contrato emitido</span>
        <select v-model="tie" class="form-select">
          <option value="">Todos</option>
          <option value="atado">Atado a uno del sistema</option>
          <option value="suelto">Firmado fuera del sistema</option>
        </select>
      </label>

      <label class="filter-field filter-field-date">
        <span class="filter-label">Firmado desde</span>
        <input v-model="from" type="date" class="form-input" />
      </label>

      <label class="filter-field filter-field-date">
        <span class="filter-label">hasta</span>
        <input v-model="to" type="date" class="form-input" />
      </label>

      <button v-if="isFiltered" type="button" class="btn-action-ghost" @click="clearFilters">
        Limpiar filtros
      </button>
    </div>

    <!--
      Lo que el rango de fechas deja afuera, dicho: el filtro se aplica sobre la
      fecha de la FIRMA, y hay documentos que nadie fechó. Sin esto desaparecen
      en silencio y la lista parece completa cuando no lo está.
    -->
    <p v-if="summary.sinFechaDeFirma" class="state-banner state-hint">
      📅 {{ summary.sinFechaDeFirma }} documento(s) quedan fuera de este rango porque no tienen
      fecha de firma registrada. Quita las fechas para verlos.
    </p>

    <AppLoader
      v-if="loading && !documents.length"
      variant="table"
      icon="📝"
      title="Abriendo el archivo…"
      subtitle="Buscando los contratos que volvieron firmados."
    />

    <div v-else-if="!documents.length" class="empty-state">
      <span class="empty-icon" aria-hidden="true">{{ isFiltered ? '🔍' : '📭' }}</span>
      <p class="empty-text">
        {{ emptyMessage }}
      </p>
      <button v-if="isFiltered" type="button" class="btn-action-secondary" @click="clearFilters">
        Limpiar filtros
      </button>
    </div>

    <div v-else class="signed-table-wrapper">
      <table class="data-table signed-table">
        <thead>
          <tr>
            <th>Cliente</th>
            <th>Documento</th>
            <th>Firmado</th>
            <th>Contrato emitido</th>
            <th>Archivado</th>
            <th class="col-actions"></th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="doc in documents" :key="doc.id">
            <td data-label="Cliente">
              <component
                :is="linkFor(doc.lead) ? 'router-link' : 'span'"
                v-bind="linkFor(doc.lead) ? { to: linkFor(doc.lead), title: boardTitle(doc.lead) } : {}"
                class="lead-link"
              >{{ doc.lead.name }}</component>
              <span v-if="doc.lead.stage" class="signed-sub">{{ doc.lead.stage.label }}</span>
              <span v-if="doc.lead.assigned_to" class="signed-sub">
                Responsable: {{ doc.lead.assigned_to }}
              </span>
            </td>

            <td data-label="Documento">
              <span class="signed-title" :title="doc.title">{{ doc.title }}</span>
              <span class="signed-sub">
                <span class="pill" :class="doc.source === 'archivo' ? 'pill-info' : 'pill-neutral'">
                  {{ doc.source === 'archivo' ? '📎 Archivo' : '🔗 Enlace' }}
                </span>
                <template v-if="doc.source === 'archivo' && doc.file_size">
                  · {{ sizeLabel(doc.file_size) }}
                </template>
              </span>
              <span v-if="doc.notes" class="signed-note" :title="doc.notes">🗒️ {{ doc.notes }}</span>
            </td>

            <!--
              "Sin fecha" escrito y no una celda vacía: en una pantalla que
              ordena por esta columna, el vacío se lee como un error de carga y
              no como lo que es (nadie la anotó al subir el documento).
            -->
            <td data-label="Firmado" class="data-mono">
              <span v-if="doc.signed_at">{{ formatDay(doc.signed_at) }}</span>
              <span v-else class="signed-missing">Sin fecha</span>
            </td>

            <td data-label="Contrato emitido">
              <template v-if="doc.contract_id">
                <span class="signed-title" :title="doc.contract_title || ''">
                  {{ doc.contract_title || `Contrato #${doc.contract_id}` }}
                </span>
                <span v-if="doc.contract_status" class="pill pill-success signed-sub-pill">
                  {{ doc.contract_status === 'firmado' ? 'Firmado' : doc.contract_status }}
                </span>
              </template>
              <span v-else class="signed-missing">Firmado fuera del sistema</span>
            </td>

            <td data-label="Archivado" class="data-mono">
              <span>{{ formatDate(doc.created_at) }}</span>
              <span class="signed-sub">{{ doc.uploaded_by_name || 'Autor desconocido' }}</span>
            </td>

            <td data-label="" class="col-actions">
              <a
                v-if="doc.source === 'enlace'"
                :href="doc.external_url"
                target="_blank"
                rel="noopener noreferrer"
                class="btn-action-secondary btn-row"
              >Abrir ↗</a>
              <button
                v-else
                type="button"
                class="btn-action-secondary btn-row"
                :disabled="opening === doc.id"
                @click="openFile(doc)"
              >{{ opening === doc.id ? '⏳' : 'Ver' }}</button>
            </td>
          </tr>
        </tbody>
      </table>
    </div>

    <div v-if="totalPages > 1" class="pagination-bar">
      <button type="button" class="page-btn" :disabled="page <= 1" @click="page = 1">⏮</button>
      <button type="button" class="page-btn" :disabled="page <= 1" @click="page--">◀</button>
      <span class="page-info">Página {{ page }} de {{ totalPages }} · {{ summary.total }} documento(s)</span>
      <button type="button" class="page-btn" :disabled="page >= totalPages" @click="page++">▶</button>
      <button type="button" class="page-btn" :disabled="page >= totalPages" @click="page = totalPages">⏭</button>
    </div>
  </main>
</template>

<script setup>
/**
 * Módulo de Contratos Firmados.
 *
 * Tres decisiones de la pantalla:
 *
 * 1. **Los filtros y la paginación se resuelven en el SERVIDOR.** Filtrar en el
 *    navegador sobre lo cargado es "busca entre los primeros 25", y el contrato
 *    que se viene a buscar es justamente el que no está a mano. Es la misma
 *    razón por la que el Reporte de Leads pagina del lado del servidor.
 *
 * 2. **El enlace a la ficha sale de `leadDeepLink.js`** y solo si quien mira
 *    tiene el permiso de ESE tablero: sin él, el guard del router lo mandaría
 *    al Dashboard sin decirle por qué. El destino lo decide `lead.stage.board`,
 *    que es el mismo dato con el que la fila escribe la etapa.
 *
 * 3. **La descarga no es un `<a href>`.** El archivo se sirve detrás del token
 *    Bearer, que un enlace no manda, así que se pide con `apiFetch` y se abre
 *    desde un blob — el mismo camino de los comprobantes de Finanzas y de los
 *    documentos emitidos. El enlace de Drive sí es un `<a>`: ese archivo no es
 *    nuestro y no pasa por el panel.
 */
import { computed, onMounted, ref, watch } from 'vue';
import { apiFetch } from '../apiClient.js';
import { hasPermission } from '../auth.js';
import { BOARD_LABEL, leadBoard, leadBoardPermission, leadFunnelLink } from '../leadDeepLink.js';
import AppLoader from '../components/AppLoader.vue';

const EMPTY_SUMMARY = {
  total: 0, archivos: 0, enlaces: 0, atados: 0, sueltos: 0, clientes: 0, sinFechaDeFirma: 0
};

const documents = ref([]);
const summary = ref({ ...EMPTY_SUMMARY });
const pending = ref({ total: 0, leads: [], truncated: false });
const scope = ref('all');
const pageSize = ref(25);

const loading = ref(false);
const errorMsg = ref('');
const opening = ref(null);
const showPending = ref(false);

const search = ref('');
const source = ref('');
const tie = ref('');
const from = ref('');
const to = ref('');
const page = ref(1);

const isFiltered = computed(() => Boolean(
  search.value.trim() || source.value || tie.value || from.value || to.value
));

const totalPages = computed(() => Math.max(1, Math.ceil(summary.value.total / pageSize.value)));

const emptyMessage = computed(() => (isFiltered.value
  ? 'Ningún contrato firmado coincide con los filtros puestos.'
  : 'Todavía no hay ningún contrato firmado archivado. Se suben desde la ficha del cliente, en el Funnel de Ventas.'));

const scopeNote = computed(() => {
  if (scope.value === 'mine') {
    return 'Ves los contratos de los leads que tienes a tu nombre. El archivo completo lo ve quien administra el área comercial.';
  }
  if (scope.value === 'setter') {
    return 'Ves los contratos de tus leads y los de todo el Setter Funnel.';
  }
  return '';
});

async function load() {
  loading.value = true;
  errorMsg.value = '';
  try {
    const params = new URLSearchParams({ page: String(page.value) });
    if (search.value.trim()) params.set('search', search.value.trim());
    if (source.value) params.set('source', source.value);
    if (tie.value) params.set('tie', tie.value);
    if (from.value) params.set('from', from.value);
    if (to.value) params.set('to', to.value);

    const res = await apiFetch(`/api/signed-contracts?${params}`);
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'No se pudo abrir el archivo de contratos firmados.');

    documents.value = data.documents || [];
    summary.value = { ...EMPTY_SUMMARY, ...(data.summary || {}) };
    pending.value = data.pending || pending.value;
    scope.value = data.scope || 'all';
    pageSize.value = data.pageSize || pageSize.value;
    /*
     * Las fechas vuelven ya normalizadas del servidor: si se mandó un rango al
     * revés, lo que se ve aplicado tiene que ser lo que de verdad se aplicó.
     */
    if (data.filters) {
      from.value = data.filters.from || '';
      to.value = data.filters.to || '';
    }
  } catch (err) {
    errorMsg.value = err.message;
  } finally {
    loading.value = false;
  }
}

/*
 * El buscador consulta al servidor, así que no puede salir una llamada por
 * tecla. Los desplegables y las fechas sí piden al instante: son un clic y no
 * una ráfaga.
 */
let searchTimer = null;
watch(search, () => {
  clearTimeout(searchTimer);
  searchTimer = setTimeout(() => {
    page.value = 1;
    load();
  }, 350);
});

watch([source, tie, from, to], () => {
  page.value = 1;
  load();
});

watch(page, load);

function clearFilters() {
  clearTimeout(searchTimer);
  search.value = '';
  source.value = '';
  tie.value = '';
  from.value = '';
  to.value = '';
  page.value = 1;
  load();
}

/**
 * El destino de la fila, o `null` si quien mira no tiene el permiso de ESE
 * tablero: un enlace que siempre termina en el Dashboard es peor que no tener
 * enlace.
 */
function linkFor(lead) {
  if (!lead?.id) return null;
  return hasPermission(leadBoardPermission(lead)) ? leadFunnelLink(lead) : null;
}

function boardTitle(lead) {
  return `Abrir la ficha en ${BOARD_LABEL[leadBoard(lead)]}`;
}

function sizeLabel(bytes) {
  if (bytes >= 1024 * 1024) return `${(bytes / 1024 / 1024).toFixed(1).replace('.', ',')} MB`;
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

/** "2026-10-23" → "23/10/2026", leída como fecha LOCAL para no correr el día. */
function formatDay(iso) {
  const partes = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(iso || ''));
  return partes ? `${partes[3]}/${partes[2]}/${partes[1]}` : (iso || '—');
}

function formatDate(value) {
  if (!value) return '—';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleDateString('es-PE', { day: '2-digit', month: 'short', year: 'numeric' });
}

async function openFile(doc) {
  if (!doc.file_url) return;
  opening.value = doc.id;
  try {
    const res = await apiFetch(doc.file_url);
    if (!res.ok) throw new Error('No se pudo descargar el documento.');
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const win = window.open(url, '_blank');
    if (!win) {
      // El navegador bloqueó la ventana emergente: se baja el archivo.
      const link = document.createElement('a');
      link.href = url;
      link.download = doc.file_original_name || `contrato-firmado-${doc.id}`;
      link.click();
    }
    setTimeout(() => URL.revokeObjectURL(url), 60000);
  } catch (err) {
    errorMsg.value = `No se pudo abrir el documento: ${err.message}`;
  } finally {
    opening.value = null;
  }
}

onMounted(load);
</script>

<style scoped>
.signed-page {
  padding: var(--page-py) var(--page-px) var(--page-pb);
  display: flex;
  flex-direction: column;
  gap: 1rem;
  width: 100%;
}

.kpi-row {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(160px, 1fr));
  gap: 0.75rem;
}

.kpi-tile {
  background: var(--bg-card);
  border: 1px solid var(--border-color);
  border-radius: 12px;
  padding: 0.7rem 0.9rem;
  display: flex;
  flex-direction: column;
  gap: 0.15rem;
  text-align: left;
}

.kpi-label { font-size: 0.72rem; color: var(--text-muted); text-transform: uppercase; letter-spacing: 0.04em; }
.kpi-value { font-size: 1.35rem; font-weight: 700; color: var(--text-main); }
.kpi-sub { font-size: 0.72rem; color: var(--text-muted); }

/* Lo que falta se ve distinto de lo que hay, y nunca solo por el color: la
   cifra lleva su frase al lado, por lo mismo que los avisos de vencimiento de
   Finanzas llevan su plazo escrito. */
.kpi-tile-pending {
  cursor: pointer;
  font: inherit;
  border-color: rgba(222, 117, 75, 0.45);
  background: rgba(222, 117, 75, 0.08);
}
.kpi-tile-pending:hover { filter: brightness(1.03); }
.kpi-tile-pending.is-open { border-color: rgba(222, 117, 75, 0.8); }
.kpi-tile-pending.is-clean {
  border-color: rgba(46, 125, 70, 0.35);
  background: rgba(46, 125, 70, 0.08);
  cursor: default;
}

.pending-panel {
  border: 1px solid rgba(222, 117, 75, 0.35);
  background: rgba(222, 117, 75, 0.06);
  border-radius: 12px;
  padding: 0.8rem 0.95rem;
}

.pending-title {
  margin: 0 0 0.2rem;
  font-size: 0.92rem;
  color: var(--text-main);
  display: flex;
  align-items: center;
  gap: 0.45rem;
  flex-wrap: wrap;
}

.pending-count {
  font-family: var(--font-mono);
  font-size: 0.75rem;
  background: var(--surface-2);
  border-radius: 6px;
  padding: 0.05rem 0.4rem;
}

.pending-hint { margin: 0 0 0.5rem; font-size: 0.76rem; color: var(--text-muted); line-height: 1.45; }

.pending-list { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 0.3rem; }

.pending-item {
  display: flex;
  align-items: center;
  gap: 0.5rem;
  flex-wrap: wrap;
  font-size: 0.82rem;
}

.pending-name { color: var(--text-main); font-weight: 600; text-decoration: none; }
a.pending-name { border-bottom: 1px dashed var(--border-color); }
a.pending-name:hover { border-bottom-style: solid; }
.pending-stage { font-size: 0.68rem; }
.pending-date { font-size: 0.74rem; color: var(--text-muted); font-family: var(--font-mono); }

.filters-bar {
  display: flex;
  align-items: flex-end;
  gap: 0.6rem;
  flex-wrap: wrap;
}

.search-box {
  display: flex;
  align-items: center;
  gap: 0.4rem;
  background: var(--bg-card-solid);
  border: 1px solid var(--border-color);
  border-radius: 9px;
  padding: 0.3rem 0.6rem;
  flex: 1 1 260px;
}

.search-icon { font-size: 0.8rem; opacity: 0.65; }

.search-input {
  border: none;
  background: transparent;
  color: var(--text-main);
  font-size: 0.83rem;
  min-width: 0;
  flex: 1;
  outline: none;
}

.filter-field { display: flex; flex-direction: column; gap: 0.15rem; }
.filter-field-date { max-width: 160px; }
.filter-label { font-size: 0.68rem; color: var(--text-muted); text-transform: uppercase; letter-spacing: 0.04em; }

.signed-table-wrapper {
  /* La tabla scrollea dentro de su caja: la página nunca se desplaza en
     horizontal aunque el nombre del documento sea largo. */
  overflow-x: auto;
  background: var(--bg-card);
  border: 1px solid var(--border-color);
  border-radius: 12px;
}

.lead-link {
  display: block;
  color: var(--text-main);
  font-weight: 600;
  text-decoration: none;
}
a.lead-link { border-bottom: 1px dashed var(--border-color); width: fit-content; }
a.lead-link:hover { border-bottom-style: solid; }

.signed-title {
  display: block;
  max-width: 280px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-weight: 600;
}

.signed-sub { display: block; font-size: 0.72rem; color: var(--text-muted); margin-top: 0.12rem; }
.signed-sub-pill { font-size: 0.68rem; margin-top: 0.18rem; display: inline-block; }

.signed-note {
  display: block;
  max-width: 280px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 0.72rem;
  color: var(--text-sub);
  margin-top: 0.12rem;
}

.signed-missing { color: var(--text-muted); font-style: italic; font-size: 0.78rem; }

.col-actions { text-align: right; white-space: nowrap; }
.btn-row { text-decoration: none; display: inline-flex; }

.empty-state {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 0.6rem;
  padding: 3rem 1rem;
  background: var(--bg-card);
  border: 1px dashed var(--border-color);
  border-radius: 12px;
}

.empty-icon { font-size: 2rem; opacity: 0.6; }
.empty-text { margin: 0; color: var(--text-muted); font-size: 0.88rem; text-align: center; max-width: 520px; }

.pagination-bar {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 0.4rem;
}

.page-btn {
  border: 1px solid var(--border-color);
  background: var(--surface-1);
  color: var(--text-main);
  border-radius: 7px;
  padding: 0.25rem 0.55rem;
  font-size: 0.78rem;
  cursor: pointer;
}

.page-btn:disabled { opacity: 0.4; cursor: not-allowed; }
.page-info { font-size: 0.78rem; color: var(--text-muted); font-family: var(--font-mono); }

/*
  En el celular la tabla no se achica: se vuelve tarjetas con los rótulos
  adentro, igual que Cobranzas. Seis columnas en 380 px solo se leen
  arrastrando la tabla de lado.
*/
@media (max-width: 760px) {
  .signed-table-wrapper { overflow-x: visible; background: transparent; border: none; }

  .signed-table,
  .signed-table tbody,
  .signed-table tr,
  .signed-table td {
    display: block;
    width: 100%;
  }

  .signed-table thead { display: none; }

  .signed-table tr {
    border: 1px solid var(--border-color);
    border-radius: var(--radius-md);
    padding: 0.6rem 0.7rem;
    margin-bottom: 0.6rem;
    background: var(--bg-card-solid);
  }

  .signed-table td { border: none; padding: 0.22rem 0; }

  .signed-table td[data-label]:not([data-label=""])::before {
    content: attr(data-label);
    display: block;
    font-size: 0.64rem;
    text-transform: uppercase;
    letter-spacing: 0.04em;
    color: var(--text-muted);
  }

  .signed-title, .signed-note { max-width: none; white-space: normal; }
  .col-actions { text-align: left; padding-top: 0.5rem; }
  .filter-field, .filter-field-date { flex: 1 1 100%; max-width: none; }
}
</style>
