<template>
  <section class="glass-panel pt-panel">
    <header class="pt-head">
      <h3 class="pt-title">🧭 Línea de tiempo del proyecto</h3>
      <ul class="pt-legend">
        <li><i class="pt-dot is-done"></i> Hecho</li>
        <li><i class="pt-dot is-planned"></i> Por venir</li>
        <li><i class="pt-dot is-review"></i> Finanzas lo revisa</li>
        <li><i class="pt-dot is-late"></i> Atrasado</li>
      </ul>
    </header>

    <p v-if="error" class="pt-note is-error">⚠️ {{ error }}</p>
    <p v-else-if="!layout" class="pt-note">Cargando la línea de tiempo…</p>

    <template v-else>
      <div class="pt-board">
        <div class="pt-names" aria-hidden="true">
          <div class="pt-axis"></div>
          <div v-for="lane in layout.lanes" :key="lane.key" class="pt-name" :style="{ height: laneHeight(lane) }">
            {{ lane.label }}
          </div>
        </div>
        <div ref="scroller" class="pt-scroll custom-scrollbar" tabindex="0" aria-label="Línea de tiempo, desplazable">
          <div class="pt-canvas" :style="{ width: layout.width + 'px' }">
            <div class="pt-axis">
              <span v-for="month in layout.months" :key="month.key" class="pt-month" :style="{ left: month.left + 'px' }">
                {{ month.label }}
              </span>
            </div>
            <div class="pt-today" :style="{ left: layout.todayLeft + 'px' }"><span>hoy</span></div>
            <div v-for="lane in layout.lanes" :key="lane.key" class="pt-lane" :style="{ height: laneHeight(lane) }">
              <div
                v-for="item in lane.items"
                :key="item.id"
                class="pt-event"
                :style="{ left: item.left + 'px', top: item.row * ROW_HEIGHT + 8 + 'px', width: LABEL_WIDTH + 'px' }"
                :title="describe(item)"
              >
                <i class="pt-dot" :class="'is-' + item.tone"></i>
                <strong>{{ item.label }}</strong>
                <small>{{ shortDate(item.date) }}<template v-if="item.detail"> · {{ item.detail }}</template></small>
              </div>
            </div>
          </div>
        </div>
      </div>

      <!-- En el teléfono un eje horizontal solo se lee arrastrándolo: los
           mismos eventos van en lista. -->
      <ol class="pt-list">
        <li v-for="item in timeline.events" :key="item.id">
          <i class="pt-dot" :class="'is-' + item.tone"></i>
          <span>
            <strong>{{ item.label }}</strong>
            <small>{{ shortDate(item.date) }}<template v-if="item.detail"> · {{ item.detail }}</template></small>
          </span>
        </li>
      </ol>

      <p v-if="timeline.undated.length > 0" class="pt-note">
        Sin fecha, por eso no aparecen arriba:
        {{ timeline.undated.map((item) => item.label).join(' · ') }}.
      </p>
    </template>
  </section>
</template>

<script setup>
import { computed, nextTick, ref, watch } from 'vue';
import { apiFetch } from '../apiClient.js';
import { LABEL_WIDTH, layoutTimeline } from '../projectTimelineLayout.js';

const props = defineProps({
  projectId: { type: [String, Number], required: true },
  /** Cambia cuando se publica o se borra un avance: vuelve a pedir la línea. */
  refreshKey: { type: [String, Number], default: 0 }
});

const ROW_HEIGHT = 64;
const timeline = ref(null);
const error = ref('');
const scroller = ref(null);

const layout = computed(() => (timeline.value ? layoutTimeline(timeline.value.events, timeline.value.today) : null));
const laneHeight = (lane) => `${lane.rows * ROW_HEIGHT + 14}px`;

function shortDate(iso) {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(y, m - 1, d).toLocaleDateString('es-PE', { day: '2-digit', month: 'short' });
}

const describe = (item) => [item.label, item.date, item.detail].filter(Boolean).join(' · ');

async function load(centerToday) {
  const id = props.projectId;
  error.value = '';
  try {
    const response = await apiFetch(`/api/projects/${id}/timeline`);
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || 'No se pudo cargar la línea de tiempo.');
    // Se cambió de proyecto mientras viajaba: esta respuesta ya es de otro.
    if (id !== props.projectId) return;
    timeline.value = data;
    if (centerToday) {
      await nextTick();
      if (scroller.value) scroller.value.scrollLeft = layout.value.todayLeft - scroller.value.clientWidth / 2;
    }
  } catch (err) {
    if (id === props.projectId) error.value = err.message;
  }
}

watch(() => props.projectId, () => { timeline.value = null; load(true); }, { immediate: true });
watch(() => props.refreshKey, () => load(false));
</script>

<style scoped>
.pt-panel { padding: 1.1rem 1.25rem; margin-bottom: 1.5rem; }
.pt-head { display: flex; flex-wrap: wrap; justify-content: space-between; align-items: center; gap: 0.5rem 1rem; margin-bottom: 0.75rem; }
.pt-title { font-size: 0.95rem; color: var(--accent-cyan); margin: 0; }
.pt-legend { display: flex; flex-wrap: wrap; gap: 0.25rem 0.9rem; list-style: none; margin: 0; padding: 0; font-size: 0.75rem; color: var(--text-sub); }
.pt-legend li { display: flex; align-items: center; gap: 0.35rem; }

.pt-board { display: grid; grid-template-columns: 92px minmax(0, 1fr); }
.pt-scroll { overflow-x: auto; }
.pt-canvas { position: relative; }
.pt-axis { position: relative; height: 42px; }
.pt-month { position: absolute; top: 20px; font-size: 0.72rem; color: var(--text-muted); white-space: nowrap; }
.pt-name, .pt-lane { border-top: 1px solid var(--border-color); }
.pt-name { padding-top: 0.55rem; font-size: 0.8rem; font-weight: 600; color: var(--text-main); }
.pt-lane { position: relative; }

.pt-event { position: absolute; transform: translateX(-50%); display: flex; flex-direction: column; align-items: center; text-align: center; padding: 0 4px; line-height: 1.25; }
.pt-event strong { max-width: 100%; font-size: 0.75rem; font-weight: 600; color: var(--text-main); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; margin-top: 3px; }
.pt-event small { max-width: 100%; font-size: 0.7rem; color: var(--text-sub); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }

/* La forma distingue los estados además del color: verde y rojo son el mismo
   tono con deuteranopía. */
.pt-dot { flex: none; display: inline-block; width: 12px; height: 12px; border-radius: 50%; border: 2px solid var(--accent-emerald); }
.pt-dot.is-done { background: var(--accent-emerald); }
.pt-dot.is-planned { border-color: var(--text-muted); }
.pt-dot.is-review { border-color: var(--status-fill-iniciado); background: linear-gradient(90deg, var(--status-fill-iniciado) 50%, transparent 50%); }
.pt-dot.is-late { border-color: var(--accent-rose); background: var(--accent-rose); border-radius: 2px; transform: rotate(45deg); }

.pt-today { position: absolute; top: 0; bottom: 0; width: 0; border-left: 2px dashed var(--accent-rose); opacity: 0.7; }
.pt-today span { position: absolute; top: 0; left: 4px; font-size: 0.72rem; font-weight: 700; color: var(--accent-rose); }

.pt-list { display: none; list-style: none; margin: 0; padding: 0; }
.pt-list li { display: flex; gap: 0.7rem; align-items: flex-start; padding: 0.5rem 0; border-top: 1px solid var(--border-color); }
.pt-list .pt-dot { margin-top: 4px; }
.pt-list strong { display: block; font-size: 0.85rem; color: var(--text-main); overflow-wrap: anywhere; }
.pt-list small { font-size: 0.78rem; color: var(--text-sub); }

.pt-note { margin: 0.75rem 0 0; font-size: 0.8rem; color: var(--text-sub); overflow-wrap: anywhere; }
.pt-note.is-error { color: var(--accent-rose); }

@media (max-width: 760px) {
  .pt-board { display: none; }
  .pt-list { display: block; }
}
</style>
