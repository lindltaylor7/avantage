<template>
  <!--
    Horarios del equipo: el lado administrador de «Mi Horario».

    Son dos preguntas en una pantalla, como las dos pestañas de Entregables: la
    lista de la izquierda contesta «¿a quién le falta cargar su horario?» —que
    es por lo que se entra acá— y la grilla de la derecha contesta «¿cuál es el
    de esta persona?» y deja cambiarlo. La grilla es el MISMO componente que
    usa cada quien para el suyo, así que las dos pantallas no pueden terminar
    pintando distinto.
  -->
  <main class="container-fluid schedules-page">
    <header class="page-header">
      <div class="page-header-titles">
        <span class="page-eyebrow">Administración</span>
        <h2 class="section-heading"><span class="heading-icon">🗂️</span> Horarios del equipo</h2>
        <p class="section-subheading">
          El horario de asistencia de cada cuenta del panel: quién trabaja cuándo y desde dónde.
          Elige a una persona para ver el suyo o cargárselo.
        </p>
      </div>
      <div class="page-header-actions">
        <button class="btn-action-secondary" :disabled="isLoading" @click="loadRoster">
          {{ isLoading ? '↻ Cargando…' : '↻ Actualizar' }}
        </button>
      </div>
    </header>

    <p v-if="errorMessage" class="state-banner state-error" role="alert">⚠️ {{ errorMessage }}</p>
    <p v-if="savedMessage" class="state-banner state-ok">✅ {{ savedMessage }}</p>

    <div class="kpi-row">
      <div class="kpi-tile">
        <span class="kpi-label">Cuentas</span>
        <span class="kpi-value">{{ users.length }}</span>
      </div>
      <div class="kpi-tile">
        <span class="kpi-label">Con horario</span>
        <span class="kpi-value">{{ withSchedule }}</span>
      </div>
      <!--
        La única cifra que cuenta lo que FALTA, y por eso va con su propio
        tinte: es la que decide si hay algo que hacer en esta pantalla.
      -->
      <div class="kpi-tile" :class="withSchedule === users.length && users.length ? 'kpi-tile-clean' : 'kpi-tile-pending'">
        <span class="kpi-label">Sin cargar</span>
        <span class="kpi-value">{{ users.length - withSchedule }}</span>
        <span class="kpi-sub">
          {{ users.length && withSchedule === users.length ? 'todas tienen el suyo ✓' : 'cuentas sin un solo bloque' }}
        </span>
      </div>
      <div class="kpi-tile">
        <span class="kpi-label">Horas del equipo</span>
        <span class="kpi-value">{{ formatHours(teamBlocks.total / 2) }}</span>
        <span class="kpi-sub">
          {{ formatHours(teamBlocks.presencial / 2) }} presencial ·
          {{ formatHours(teamBlocks.virtual / 2) }} virtual
        </span>
      </div>
    </div>

    <div class="schedules-layout">
      <!-- La lista: a quién le falta y quién tiene qué -->
      <aside class="roster">
        <div class="roster-search">
          <span aria-hidden="true">🔍</span>
          <input v-model="search" type="search" placeholder="Buscar persona" aria-label="Buscar persona" />
        </div>

        <p v-if="!filteredUsers.length" class="roster-empty">
          {{ search ? `Nadie coincide con "${search}".` : 'No hay cuentas en el panel.' }}
        </p>

        <ul v-else class="roster-list">
          <li v-for="person in filteredUsers" :key="person.id">
            <button
              type="button"
              class="roster-row"
              :class="{ 'is-selected': person.id === selectedId }"
              :aria-current="person.id === selectedId"
              @click="select(person.id)"
            >
              <span class="roster-avatar" :style="{ backgroundColor: avatarColor(person.name) }">
                <img v-if="person.avatar_url" :src="person.avatar_url" :alt="person.name" />
                <template v-else>{{ initials(person.name) }}</template>
              </span>
              <span class="roster-info">
                <strong class="roster-name">{{ person.name }}</strong>
                <span class="roster-role">{{ person.role_name || 'Sin perfil' }}</span>
              </span>
              <!--
                "Sin cargar" escrito con todas las letras y no una fila en
                blanco: es la respuesta que se viene a buscar, y una celda
                vacía se lee como un error de carga.
              -->
              <span class="roster-hours" :class="{ 'is-missing': !person.has_schedule }">
                <template v-if="person.has_schedule">{{ formatHours(person.blocks.total / 2) }}</template>
                <template v-else>Sin cargar</template>
              </span>
            </button>
          </li>
        </ul>
      </aside>

      <!-- La grilla de la persona elegida -->
      <section class="editor-pane">
        <template v-if="selected">
          <div class="editor-head">
            <div class="editor-titles">
              <h3 class="editor-name">{{ selected.name }}</h3>
              <span class="editor-sub">
                {{ selected.role_name || 'Sin perfil' }} · {{ selected.email }}
              </span>
              <span v-if="selected.updated_at" class="editor-stamp">
                Última vez: {{ formatDate(selected.updated_at) }}
                <template v-if="selected.updated_by_name"> · por {{ selected.updated_by_name }}</template>
              </span>
              <span v-else-if="selected.has_schedule" class="editor-stamp">Sin registro de quién lo cargó.</span>
            </div>
            <div class="editor-actions">
              <button class="btn-action-secondary" :disabled="isSaving || isLoadingOne" @click="cells = {}">
                🧹 Limpiar
              </button>
              <button class="btn-action-primary" :disabled="isSaving || isLoadingOne || !isDirty" @click="save">
                {{ isSaving ? 'Guardando…' : (isDirty ? '💾 Guardar horario' : '✅ Guardado') }}
              </button>
            </div>
          </div>

          <AppLoader
            v-if="isLoadingOne"
            variant="table"
            icon="🕒"
            title="Abriendo el horario…"
            :subtitle="`Buscando la semana de ${selected.name}.`"
          />
          <WorkScheduleEditor
            v-else
            v-model="cells"
            :modalities="modalities"
            :summary-title="`La semana de ${selected.name}`"
            :empty-text="`${selected.name} no tiene ningún bloque cargado. Elige una brocha y pinta su jornada.`"
          />
        </template>

        <div v-else class="editor-empty">
          <span class="editor-empty-icon" aria-hidden="true">👈</span>
          <p>Elige a alguien de la lista para ver o cargar su horario.</p>
        </div>
      </section>
    </div>
  </main>
</template>

<script setup>
/**
 * Horarios del equipo: ver y editar la jornada de cualquier cuenta del panel.
 *
 * Tres decisiones:
 *
 * 1. **La grilla es el MISMO componente** que usa cada quien para su propio
 *    horario (`WorkScheduleEditor`). Copiada, la segunda se queda atrás en
 *    cuanto alguien ajuste la primera — es la razón por la que la cabecera de
 *    los dos tableros de leads es un solo componente.
 *
 * 2. **La lista trae a TODOS, no solo a quienes ya cargaron su horario.** La
 *    pregunta que trae a alguien acá es "¿a quién le falta?", y una lista que
 *    muestra solo a los que ya lo tienen es la que no la contesta. Quien no
 *    tiene nada dice "Sin cargar" con todas las letras.
 *
 * 3. **Cambiar de persona con cambios sin guardar pregunta antes.** Un clic en
 *    la lista es un gesto barato y lo que se pierde es una grilla entera
 *    pintada a mano; el aviso es la única forma de que ese clic no sea
 *    destructivo.
 */
import { computed, onMounted, ref, watch } from 'vue';
import { apiFetch } from '../apiClient.js';
import { avatarColor, initials } from '../avatars.js';
import AppLoader from '../components/AppLoader.vue';
import WorkScheduleEditor from '../components/WorkScheduleEditor.vue';
import { blocksToCells, cellsToBlocks, snapshotOf } from '../workScheduleCells.js';

const users = ref([]);
const modalities = ref([]);
const selectedId = ref(null);
const cells = ref({});
const savedSnapshot = ref('');
const search = ref('');

const isLoading = ref(false);
const isLoadingOne = ref(false);
const isSaving = ref(false);
const errorMessage = ref('');
const savedMessage = ref('');

const selected = computed(() => users.value.find((person) => person.id === selectedId.value) || null);
const isDirty = computed(() => snapshotOf(cells.value) !== savedSnapshot.value);

const withSchedule = computed(() => users.value.filter((person) => person.has_schedule).length);

/** Las horas de todo el equipo, que es lo que esta pantalla puede sumar y las otras no. */
const teamBlocks = computed(() => users.value.reduce((suma, person) => {
  for (const [clave, valor] of Object.entries(person.blocks || {})) {
    suma[clave] = (suma[clave] || 0) + valor;
  }
  return suma;
}, { total: 0, presencial: 0, virtual: 0 }));

/** Sin tildes ni mayúsculas, igual que el resto de los buscadores del panel. */
function searchable(value) {
  return String(value || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
}

const filteredUsers = computed(() => {
  const term = searchable(search.value).trim();
  if (!term) return users.value;
  return users.value.filter((person) => (
    searchable(person.name).includes(term) || searchable(person.email).includes(term)
  ));
});

/** "4,5 h" — los bloques son de media hora, así que redondear a enteros mentiría. */
function formatHours(hours) {
  const value = Number(hours) || 0;
  return `${Number.isInteger(value) ? value : value.toFixed(1).replace('.', ',')} h`;
}

function formatDate(value) {
  if (!value) return '—';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString('es-PE', {
    day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit'
  });
}

async function loadRoster() {
  isLoading.value = true;
  errorMessage.value = '';
  try {
    const response = await apiFetch('/api/work-schedules');
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || 'No se pudieron obtener los horarios.');
    users.value = data.users || [];
    modalities.value = data.modalities || [];
    // Si a quien estaba abierto le borraron la cuenta, se cierra la grilla en
    // vez de dejarla pintando el horario de nadie.
    if (selectedId.value && !users.value.some((person) => person.id === selectedId.value)) {
      selectedId.value = null;
    }
  } catch (error) {
    errorMessage.value = error.message;
  } finally {
    isLoading.value = false;
  }
}

async function loadSchedule(userId) {
  isLoadingOne.value = true;
  errorMessage.value = '';
  try {
    const response = await apiFetch(`/api/work-schedules/${userId}`);
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || 'No se pudo obtener el horario.');
    if (data.modalities) modalities.value = data.modalities;
    cells.value = blocksToCells(data.blocks);
    savedSnapshot.value = snapshotOf(cells.value);
  } catch (error) {
    errorMessage.value = error.message;
    // La grilla queda vacía y el snapshot también: así no se ofrece guardar un
    // horario que nunca se llegó a leer, que lo borraría.
    cells.value = {};
    savedSnapshot.value = '';
  } finally {
    isLoadingOne.value = false;
  }
}

/**
 * Cambiar de persona con cambios sin guardar pregunta antes: lo que se pierde
 * es una grilla pintada a mano, y un clic en la lista es un gesto barato.
 */
function select(userId) {
  if (userId === selectedId.value) return;
  if (isDirty.value && !window.confirm('Tienes cambios sin guardar en este horario. ¿Los descartas?')) return;
  selectedId.value = userId;
}

watch(selectedId, (id) => {
  savedMessage.value = '';
  if (id) loadSchedule(id);
  else { cells.value = {}; savedSnapshot.value = ''; }
});

async function save() {
  if (!selectedId.value) return;
  isSaving.value = true;
  errorMessage.value = '';
  savedMessage.value = '';
  try {
    const response = await apiFetch(`/api/work-schedules/${selectedId.value}`, {
      method: 'PUT',
      body: JSON.stringify({ blocks: cellsToBlocks(cells.value) })
    });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || 'No se pudo guardar el horario.');
    /*
     * Se redibuja con lo que el servidor devolvió y no con lo que había en
     * pantalla: si descartó algún bloque, lo que se ve tiene que ser lo que de
     * verdad quedó guardado.
     */
    cells.value = blocksToCells(data.blocks);
    savedSnapshot.value = snapshotOf(cells.value);
    savedMessage.value = `El horario de ${selected.value?.name || 'la persona'} quedó guardado.`;
    setTimeout(() => { savedMessage.value = ''; }, 3000);
    // La lista muestra las horas de cada quien: sin esto seguiría diciendo las
    // de antes de guardar, que es la clase de cifra que después nadie cree.
    await loadRoster();
  } catch (error) {
    errorMessage.value = error.message;
  } finally {
    isSaving.value = false;
  }
}

onMounted(loadRoster);
</script>

<style scoped>
.schedules-page {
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
}

.kpi-label { font-size: 0.72rem; color: var(--text-muted); text-transform: uppercase; letter-spacing: 0.04em; }
.kpi-value { font-size: 1.35rem; font-weight: 700; color: var(--text-main); }
.kpi-sub { font-size: 0.72rem; color: var(--text-muted); }

/* Lo que falta se ve distinto de lo que hay, y nunca solo por el color: la
   cifra lleva su frase al lado. */
.kpi-tile-pending { border-color: rgba(222, 117, 75, 0.45); background: rgba(222, 117, 75, 0.08); }
.kpi-tile-clean { border-color: rgba(46, 125, 70, 0.35); background: rgba(46, 125, 70, 0.08); }

/* La lista a la izquierda y la grilla a la derecha: se busca a alguien y se
   mira su semana sin perder de vista a quién le falta. */
.schedules-layout {
  display: grid;
  grid-template-columns: minmax(230px, 280px) minmax(0, 1fr);
  gap: 1rem;
  align-items: start;
}

.roster {
  background: var(--bg-card);
  border: 1px solid var(--border-color);
  border-radius: 14px;
  padding: 0.7rem;
  display: flex;
  flex-direction: column;
  gap: 0.5rem;
  max-height: 680px;
}

.roster-search {
  display: flex;
  align-items: center;
  gap: 0.4rem;
  background: var(--bg-card-solid);
  border: 1px solid var(--border-color);
  border-radius: 9px;
  padding: 0.3rem 0.55rem;
  font-size: 0.8rem;
}

.roster-search input {
  border: none;
  background: transparent;
  color: var(--text-main);
  font-size: 0.82rem;
  min-width: 0;
  flex: 1;
  outline: none;
}

.roster-empty { margin: 0; font-size: 0.8rem; color: var(--text-muted); padding: 0.5rem 0.2rem; }

.roster-list {
  list-style: none;
  margin: 0;
  padding: 0;
  overflow-y: auto;
  display: flex;
  flex-direction: column;
  gap: 0.2rem;
}

.roster-row {
  width: 100%;
  display: flex;
  align-items: center;
  gap: 0.55rem;
  background: transparent;
  border: 1px solid transparent;
  border-radius: 10px;
  padding: 0.4rem 0.5rem;
  cursor: pointer;
  text-align: left;
  font: inherit;
}

.roster-row:hover { background: var(--surface-1); }

/* La fila elegida no se marca solo con el fondo: lleva también el borde, que
   es lo que sobrevive a cualquier daltonismo. */
.roster-row.is-selected {
  background: var(--surface-2);
  border-color: var(--primary);
}

.roster-avatar {
  width: 30px;
  height: 30px;
  border-radius: 50%;
  display: grid;
  place-items: center;
  color: #fff;
  font-size: 0.7rem;
  font-weight: 700;
  overflow: hidden;
  flex: none;
}

.roster-avatar img { width: 100%; height: 100%; object-fit: cover; }

.roster-info { display: flex; flex-direction: column; min-width: 0; flex: 1; }
.roster-name { font-size: 0.82rem; color: var(--text-main); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.roster-role { font-size: 0.7rem; color: var(--text-muted); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }

.roster-hours {
  font-size: 0.72rem;
  color: var(--text-sub);
  font-family: var(--font-mono);
  white-space: nowrap;
}

.roster-hours.is-missing { color: var(--accent-amber); font-family: inherit; }

.editor-pane { min-width: 0; display: flex; flex-direction: column; gap: 1rem; }

.editor-head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 0.75rem;
  flex-wrap: wrap;
}

.editor-titles { display: flex; flex-direction: column; gap: 0.1rem; min-width: 0; }
.editor-name { margin: 0; font-size: 1rem; color: var(--text-main); }
.editor-sub { font-size: 0.76rem; color: var(--text-muted); }
.editor-stamp { font-size: 0.72rem; color: var(--text-muted); }
.editor-actions { display: flex; gap: 0.5rem; flex-wrap: wrap; }

.editor-empty {
  background: var(--bg-card);
  border: 1px dashed var(--border-color);
  border-radius: 14px;
  padding: 3rem 1rem;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 0.5rem;
  color: var(--text-muted);
  font-size: 0.86rem;
  text-align: center;
}

.editor-empty-icon { font-size: 1.6rem; opacity: 0.7; }
.editor-empty p { margin: 0; }

@media (max-width: 900px) {
  /* En una columna la lista va arriba y acotada: la grilla es lo que se viene
     a mirar, y una lista de veinte cuentas la empujaría fuera de la pantalla. */
  .schedules-layout { grid-template-columns: minmax(0, 1fr); }
  .roster { max-height: 320px; }
  .editor-empty-icon { transform: rotate(-90deg); }
}
</style>
