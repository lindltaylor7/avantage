<template>
  <!--
    Mi horario de asistencia: en qué bloques de media hora trabajo y si ese
    rato estoy presencial o virtual.

    La grilla vive en `WorkScheduleEditor.vue` porque la comparte con
    «Horarios del equipo», donde un administrador pinta el de otra persona: es
    el mismo trabajo visto desde dos puestos. Acá queda lo que SÍ es propio de
    esta pantalla — de quién es el horario (del token, sin id en la ruta) y qué
    pasa al guardarlo.
  -->
  <main class="container-fluid schedule-page">
    <header class="page-header">
      <div class="page-header-titles">
        <span class="page-eyebrow">Mi cuenta</span>
        <h2 class="section-heading"><span class="heading-icon">🕒</span> Mi Horario</h2>
        <p class="section-subheading">
          Marca en qué bloques de media hora trabajas y desde dónde. Elige la brocha y haz clic y
          arrastra para pintar varios a la vez.
        </p>
      </div>
      <div class="page-header-actions">
        <button class="btn-action-secondary" :disabled="isSaving" @click="cells = {}">🧹 Limpiar todo</button>
        <button class="btn-action-primary" :disabled="isSaving || !isDirty" @click="save">
          {{ isSaving ? 'Guardando…' : (isDirty ? '💾 Guardar horario' : '✅ Guardado') }}
        </button>
      </div>
    </header>

    <p v-if="errorMessage" class="state-banner state-error" role="alert">⚠️ {{ errorMessage }}</p>
    <p v-if="savedMessage" class="state-banner state-ok">✅ {{ savedMessage }}</p>

    <WorkScheduleEditor v-model="cells" :modalities="modalities" summary-title="Tu semana" />

    <p class="schedule-note">
      Este horario es tuyo y solo lo ves tú —y quien administre los horarios del equipo—. No tiene
      nada que ver con <strong>Mi Disponibilidad</strong>: allá marcas las horas en las que Avan
      puede agendarte <em>reuniones</em>, que suelen ser muchas menos que tu jornada.
    </p>
  </main>
</template>

<script setup>
/**
 * Mi Horario: la jornada de cada quien, presencial o virtual.
 *
 * La pantalla no sabe pintar: eso es `WorkScheduleEditor`. Lo que decide acá
 * es de quién es el horario —del token, porque la ruta no recibe id— y el
 * guardado tipo "foto completa".
 */
import { computed, onMounted, ref } from 'vue';
import { apiFetch } from '../apiClient.js';
import WorkScheduleEditor from '../components/WorkScheduleEditor.vue';
import { blocksToCells, cellsToBlocks, snapshotOf } from '../workScheduleCells.js';

const cells = ref({});
const modalities = ref([]);
const savedSnapshot = ref('');
const isSaving = ref(false);
const errorMessage = ref('');
const savedMessage = ref('');

const isDirty = computed(() => snapshotOf(cells.value) !== savedSnapshot.value);

async function load() {
  errorMessage.value = '';
  try {
    const response = await apiFetch('/api/work-schedule');
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || 'No se pudo obtener tu horario.');
    modalities.value = data.modalities || [];
    cells.value = blocksToCells(data.blocks);
    savedSnapshot.value = snapshotOf(cells.value);
  } catch (error) {
    errorMessage.value = error.message;
  }
}

async function save() {
  isSaving.value = true;
  errorMessage.value = '';
  savedMessage.value = '';
  try {
    const response = await apiFetch('/api/work-schedule', {
      method: 'PUT',
      body: JSON.stringify({ blocks: cellsToBlocks(cells.value) })
    });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || 'No se pudo guardar tu horario.');
    /*
     * Se redibuja con lo que el servidor devolvió y no con lo que había en
     * pantalla: si descartó algún bloque, lo que se ve tiene que ser lo que de
     * verdad quedó guardado.
     */
    cells.value = blocksToCells(data.blocks);
    savedSnapshot.value = snapshotOf(cells.value);
    savedMessage.value = 'Tu horario quedó guardado.';
    setTimeout(() => { savedMessage.value = ''; }, 3000);
  } catch (error) {
    errorMessage.value = error.message;
  } finally {
    isSaving.value = false;
  }
}

onMounted(load);
</script>

<style scoped>
.schedule-page {
  padding: var(--page-py) var(--page-px) var(--page-pb);
  display: flex;
  flex-direction: column;
  gap: 1rem;
  width: 100%;
}

.schedule-note {
  margin: 0;
  font-size: 0.78rem;
  color: var(--text-muted);
  line-height: 1.5;
}
</style>
