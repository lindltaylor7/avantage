<template>
  <section class="ledger-tab">
    <p class="ledger-hint">
      Lo que se le paga al equipo por cada <strong>entregable</strong> y cada <strong>actividad</strong>,
      una fila por persona: quien lo hizo y quien lo revisó. Los montos se fijan en la ficha del
      proyecto; acá se marca a quién ya se le pagó. Marcarlo <strong>no descuenta</strong> del
      balance: el desembolso, con su cuenta y su comprobante, se registra en Salarios.
    </p>

    <div class="ledger-controls">
      <label class="ledger-search">
        <span class="ledger-search-icon" aria-hidden="true">🔎</span>
        <input
          v-model="search" type="search" class="ledger-search-input"
          placeholder="Buscar por persona, proyecto, cliente o entregable" aria-label="Buscar liquidaciones"
        />
      </label>
      <select v-model="stateFilter" class="ledger-filter" aria-label="Filtrar por liquidación">
        <option value="pending">No liquidado</option>
        <option value="done">Liquidado</option>
        <option value="">Todo</option>
      </select>
    </div>

    <p v-if="errorMessage" class="info-box ledger-alert">⚠️ {{ errorMessage }}</p>

    <div class="settle-totals">
      <span>Por liquidar <strong>{{ money(totals.por_liquidar.total) }}</strong> ({{ totals.por_liquidar.n }})</span>
      <span>Liquidado <strong>{{ money(totals.liquidado.total) }}</strong> ({{ totals.liquidado.n }})</span>
    </div>

    <AppLoader v-if="isLoading" variant="table" icon="🤝" title="Cargando liquidaciones…" />

    <div v-else-if="visible.length === 0" class="empty-state">
      <p class="empty-state-title">{{ rows.length === 0 ? 'Todavía no hay montos por liquidar' : 'Nada coincide con el filtro' }}</p>
      <p v-if="rows.length === 0" class="empty-state-text">
        Aparecen acá cuando a un entregable o a una actividad se le fija cuánto se paga.
      </p>
    </div>

    <div v-else class="data-table-wrapper ledger-table-wrapper">
      <table class="data-table ledger-table">
        <thead>
          <tr>
            <th>Para</th>
            <th>Trabajo</th>
            <th>Proyecto</th>
            <th>Avance</th>
            <th>Cliente</th>
            <th class="ledger-num">Monto</th>
            <th>Liquidación</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="row in visible" :key="row.key">
            <td>
              <span class="ledger-eyebrow">{{ row.side_label }}</span>
              <span class="ledger-stack-main">{{ row.person || 'Sin asignar' }}</span>
            </td>
            <td>
              <span class="ledger-eyebrow">{{ row.kind === 'tasks' ? `Actividad${row.deliverable_title ? ' de ' + row.deliverable_title : ''}` : 'Entregable' }}</span>
              <span class="ledger-stack-main">{{ row.title }}</span>
            </td>
            <td>
              <span class="ledger-eyebrow">{{ row.client_name || 'Sin cliente' }}</span>
              <span class="ledger-stack-main">{{ row.project_topic }}</span>
            </td>
            <td>
              {{ workStatusLabel(row.work_status) }}
              <span v-if="row.delivered" class="ledger-eyebrow">Entregado al cliente</span>
            </td>
            <td>
              <span v-if="CLIENT_PAYMENT[row.client_payment]" class="pill" :class="CLIENT_PAYMENT[row.client_payment].tone" :title="CLIENT_PAYMENT[row.client_payment].hint">
                {{ CLIENT_PAYMENT[row.client_payment].label }}
              </span>
              <span v-else class="ledger-muted">—</span>
            </td>
            <td class="ledger-num"><strong class="ledger-amount">{{ money(row.cost) }}</strong></td>
            <td>
              <button
                type="button" class="pill pill-toggle" :class="row.settled_at ? 'pill-success' : 'pill-warning'"
                :disabled="savingKey !== null || (!row.settled_at && !row.person)"
                :title="toggleHint(row)" @click="toggle(row)"
              >{{ savingKey === row.key ? '…' : row.settled_at ? 'Liquidado' : 'No liquidado' }}</button>
              <span v-if="row.settled_at" class="ledger-eyebrow">
                {{ formatDay(row.settled_at) }}{{ row.settled_by_name ? ` · ${row.settled_by_name}` : '' }}
              </span>
            </td>
          </tr>
        </tbody>
      </table>
    </div>
  </section>
</template>

<script setup>
import { computed, onActivated, ref } from 'vue';
import './ledger.css';
import { apiFetch } from '../../apiClient.js';
import AppLoader from '../../components/AppLoader.vue';
import { CLIENT_PAYMENT, money } from '../../workLabels.js';
import { workStatusLabel } from '../../workStatus.js';

const rows = ref([]);
const totals = ref({ por_liquidar: { n: 0, total: 0 }, liquidado: { n: 0, total: 0 } });
const search = ref('');
const stateFilter = ref('pending');
const isLoading = ref(true);
const savingKey = ref(null);
const errorMessage = ref('');

const visible = computed(() => {
  const term = search.value.trim().toLowerCase();
  return rows.value.filter((row) => {
    if (stateFilter.value && Boolean(row.settled_at) !== (stateFilter.value === 'done')) return false;
    return !term || [row.person, row.title, row.deliverable_title, row.project_topic, row.client_name]
      .some((text) => String(text || '').toLowerCase().includes(term));
  });
});

function toggleHint(row) {
  if (row.settled_at) return 'Deshacer la liquidación';
  return row.person ? `Marcar que ya se le pagó a ${row.person}` : 'Falta indicar a quién se le paga, en la ficha del proyecto';
}

function formatDay(value) {
  return new Date(value).toLocaleDateString('es-PE', { timeZone: 'America/Lima', day: '2-digit', month: 'short', year: 'numeric' });
}

async function load() {
  const response = await apiFetch('/api/finance/work-settlements');
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || 'No se pudieron cargar las liquidaciones.');
  rows.value = data.rows;
  totals.value = data.totals;
}

async function toggle(row) {
  if (row.settled_at && !window.confirm(`¿Deshacer la liquidación de ${row.person || 'este trabajo'}?`)) return;
  savingKey.value = row.key;
  errorMessage.value = '';
  try {
    const response = await apiFetch(`/api/finance/work-settlements/${row.kind}/${row.item_id}/${row.side}`, {
      method: 'PATCH',
      body: JSON.stringify({ settled: !row.settled_at })
    });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || 'No se pudo registrar la liquidación.');
    await load();
  } catch (error) {
    errorMessage.value = error.message;
  } finally {
    savingKey.value = null;
  }
}

// Las pestañas viven en un <keep-alive>: al volver hay que releer, porque los
// montos los fija otra persona desde Proyectos.
onActivated(async () => {
  errorMessage.value = '';
  try {
    await load();
  } catch (error) {
    errorMessage.value = error.message;
  } finally {
    isLoading.value = false;
  }
});
</script>

<style scoped>
.settle-totals { display: flex; flex-wrap: wrap; gap: 0.4rem 1.4rem; margin-bottom: 0.9rem; font-size: 0.84rem; color: var(--text-sub); }
.settle-totals strong { color: var(--text-main); }
</style>
