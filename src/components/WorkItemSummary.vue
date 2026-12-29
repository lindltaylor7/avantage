<template>
  <!--
    Quién hace, quién revisa y los cuatro estados de un entregable o de una
    actividad. Es un componente porque lo dibujan la tarjeta del entregable, la
    tabla y el Kanban: con tres copias, cada una acabaría diciendo otra cosa.
  -->
  <div class="work-summary">
    <span class="work-people">
      <span>👤 {{ item.assignee_name || 'Sin responsable' }}<b v-if="item.assignee_cost != null"> · {{ money(item.assignee_cost) }}</b></span>
      <span v-if="item.reviewer_name || item.reviewer_cost != null">
        🔍 {{ item.reviewer_name || 'Revisor por elegir' }}<b v-if="item.reviewer_cost != null"> · {{ money(item.reviewer_cost) }}</b>
      </span>
      <span v-if="item.files?.length">📎 {{ item.files.length }}</span>
    </span>
    <span class="work-pills">
      <span v-if="showStatus" class="pill" :class="isWorkDone(item.status) ? 'pill-success' : 'pill-neutral'" title="Trabajo: lo mueve el equipo del proyecto">
        {{ workStatusLabel(item.status) }}
      </span>
      <span v-if="payment" class="pill" :class="payment.tone" :title="payment.hint">{{ payment.label }}</span>
      <span v-if="settlement" class="pill" :class="settlement.tone" :title="settlement.hint">{{ settlement.label }}</span>
      <span v-if="delivered !== null" class="pill" :class="delivered ? 'pill-success' : 'pill-neutral'">
        {{ delivered ? 'Entregado al cliente' : 'No entregado' }}
      </span>
    </span>
  </div>
</template>

<script setup>
import { computed } from 'vue';
import { isWorkDone, workStatusLabel } from '../workStatus.js';
import { CLIENT_PAYMENT, SETTLEMENT, money } from '../workLabels.js';

const props = defineProps({
  item: { type: Object, required: true },
  // `null` cuando no corresponde: una actividad suelta no se le cobra ni se le
  // entrega a nadie.
  clientPayment: { type: String, default: null },
  delivered: { type: Boolean, default: null },
  showStatus: { type: Boolean, default: false }
});

const payment = computed(() => CLIENT_PAYMENT[props.clientPayment] || null);
const settlement = computed(() => SETTLEMENT[props.item.settlement] || null);
</script>

<style scoped>
.work-summary { display: flex; flex-direction: column; gap: 0.35rem; min-width: 0; }
.work-people { display: flex; flex-wrap: wrap; gap: 0.15rem 0.7rem; font-size: 0.74rem; color: var(--text-sub); }
.work-people b { font-weight: 600; color: var(--text-main); }
.work-pills { display: flex; flex-wrap: wrap; gap: 0.25rem; }
.work-pills .pill { font-size: 0.68rem; padding: 0.1rem 0.45rem; }
</style>
