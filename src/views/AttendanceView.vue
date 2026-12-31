<template>
  <main class="container-fluid attendance-page">
    <header class="page-header">
      <div class="page-header-titles">
        <span class="page-eyebrow">Administración</span>
        <h2 class="section-heading"><span class="heading-icon">📍</span> Asistencia</h2>
        <p class="section-subheading">
          Entradas y salidas marcadas desde la app, con la hora del servidor y el lugar desde donde se envió cada una.
        </p>
      </div>
      <div class="page-header-actions">
        <button class="btn-action-secondary" :disabled="isLoading" @click="load">
          {{ isLoading ? '↻ Cargando…' : '↻ Actualizar' }}
        </button>
      </div>
    </header>

    <div class="filters">
      <label>Desde <input v-model="from" type="date" class="form-input" :max="to" /></label>
      <label>Hasta <input v-model="to" type="date" class="form-input" :min="from" /></label>
      <label>Persona
        <select v-model="userId" class="form-select">
          <option value="">Todas</option>
          <option v-for="person in people" :key="person.id" :value="person.id">{{ person.name }}</option>
        </select>
      </label>
    </div>

    <p v-if="errorMessage" class="notice" role="alert">⚠️ {{ errorMessage }}</p>
    <p v-if="truncated" class="notice">
      Se muestran las {{ marks.length }} marcas más recientes; hay más en este rango. Acorta las fechas para verlas.
    </p>

    <div class="table-card">
      <table class="marks">
        <thead>
          <tr><th>Persona</th><th>Marca</th><th>Fecha y hora</th><th>Ubicación</th><th>Teléfono</th><th>Observaciones</th></tr>
        </thead>
        <tbody>
          <tr v-for="mark in marks" :key="mark.id">
            <td data-label="Persona"><strong>{{ mark.user_name }}</strong></td>
            <td data-label="Marca">
              <span class="pill" :class="mark.kind === 'entrada' ? 'pill-success' : 'pill-neutral'">
                {{ mark.kind === 'entrada' ? '→ Entrada' : '← Salida' }}
              </span>
            </td>
            <td data-label="Fecha y hora">{{ formatDate(mark.marked_at) }}</td>
            <td data-label="Ubicación">
              <a :href="mapUrl(mark)" target="_blank" rel="noopener noreferrer">
                {{ mark.latitude.toFixed(6) }}, {{ mark.longitude.toFixed(6) }}
              </a>
              <small v-if="mark.accuracy_m !== null"> ± {{ mark.accuracy_m }} m</small>
            </td>
            <td data-label="Teléfono">{{ mark.device_label || 'Sin dato' }}</td>
            <td data-label="Observaciones">
              <span v-if="mark.is_mocked" class="pill pill-danger">Ubicación simulada</span>
              <span v-if="mark.shared_device_with.length" class="pill pill-warning">
                Teléfono usado también por {{ mark.shared_device_with.join(', ') }}
              </span>
              <template v-if="!mark.is_mocked && !mark.shared_device_with.length">—</template>
            </td>
          </tr>
          <tr v-if="!marks.length && !isLoading && !errorMessage">
            <td colspan="6" class="empty">Nadie marcó asistencia en estas fechas.</td>
          </tr>
        </tbody>
      </table>
    </div>
  </main>
</template>

<script setup>
import { onMounted, ref, watch } from 'vue';
import { apiFetch } from '../apiClient.js';
import { limaToday } from './finance/dueSoon.js';

const from = ref(limaToday());
const to = ref(limaToday());
const userId = ref('');
const people = ref([]);
const marks = ref([]);
const truncated = ref(false);
const isLoading = ref(false);
const errorMessage = ref('');
let lastRequest = 0;

const mapUrl = (mark) => `https://www.google.com/maps?q=${mark.latitude},${mark.longitude}`;

function formatDate(value) {
  return new Date(value).toLocaleString('es-PE', {
    timeZone: 'America/Lima', weekday: 'short', day: '2-digit', month: 'short', year: 'numeric',
    hour: '2-digit', minute: '2-digit', second: '2-digit'
  });
}

async function load() {
  // Dos filtros seguidos pueden responder en otro orden: solo vale el último.
  const request = ++lastRequest;
  isLoading.value = true;
  errorMessage.value = '';
  try {
    const query = new URLSearchParams({ from: from.value, to: to.value, userId: userId.value });
    const response = await apiFetch(`/api/attendance?${query}`);
    const data = await response.json();
    if (request !== lastRequest) return;
    if (!response.ok) throw new Error(data.error || 'No se pudo obtener la asistencia.');
    marks.value = data.marks;
    people.value = data.people;
    truncated.value = data.truncated;
  } catch (error) {
    if (request !== lastRequest) return;
    marks.value = [];
    truncated.value = false;
    errorMessage.value = error.message;
  } finally {
    if (request === lastRequest) isLoading.value = false;
  }
}

watch([from, to, userId], load);
onMounted(load);
</script>

<style scoped>
.attendance-page {
  padding: var(--page-py) var(--page-px) var(--page-pb);
  display: flex;
  flex-direction: column;
  gap: 1rem;
  width: 100%;
}
.filters { display: flex; flex-wrap: wrap; gap: 0.75rem; }
.filters label { display: flex; flex-direction: column; gap: 0.25rem; font-size: 0.78rem; color: var(--text-muted); }
.notice { margin: 0; font-size: 0.85rem; color: var(--text-sub); }
.table-card { background: var(--bg-card); border: 1px solid var(--border-color); border-radius: 14px; overflow-x: auto; }
.marks { width: 100%; border-collapse: collapse; font-size: 0.85rem; }
.marks th, .marks td { padding: 0.6rem 0.8rem; text-align: left; border-bottom: 1px solid var(--border-color); }
.marks th { font-size: 0.72rem; color: var(--text-muted); }
.marks small { color: var(--text-muted); }
.marks .empty { text-align: center; color: var(--text-muted); padding: 2rem; }

@media (max-width: 760px) {
  .marks thead { display: none; }
  .marks tr { display: block; padding: 0.6rem 0; border-bottom: 1px solid var(--border-color); }
  .marks td { display: flex; justify-content: space-between; gap: 1rem; border: none; padding: 0.3rem 0.8rem; }
  .marks td[data-label]::before { content: attr(data-label); color: var(--text-muted); }
}
</style>
