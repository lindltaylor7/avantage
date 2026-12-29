<template>
  <Teleport to="body">
    <!-- No se cierra al hacer clic afuera: puede haber montos a medio escribir. -->
    <div class="admin-layout work-modal-host">
      <div class="modal-overlay">
        <div class="modal-content work-modal" role="dialog" aria-modal="true" :aria-label="item.title">
          <div class="modal-header">
            <h3 class="modal-title">{{ kind === 'deliverables' ? '📦' : '🗂️' }} {{ item.title }}</h3>
            <button type="button" class="modal-close-btn" aria-label="Cerrar" @click="close">✕</button>
          </div>

          <div class="modal-body">
            <p v-if="errorMessage" class="work-error" role="alert">⚠️ {{ errorMessage }}</p>

            <form id="work-form" @submit.prevent="save">
              <label class="form-label" for="work-status">Estado del trabajo</label>
              <select id="work-status" v-model="form.status" class="form-select" :disabled="locked">
                <option v-for="s in WORK_STATUSES" :key="s.key" :value="s.key">{{ s.icon }} {{ s.label }}</option>
              </select>

              <fieldset v-for="side in SIDES" :key="side.key" class="work-side" :disabled="locked || isSettled(side.key)">
                <div class="work-side-person">
                  <label class="form-label" :for="`work-${side.key}`">{{ side.label }}</label>
                  <select :id="`work-${side.key}`" v-model="form[side.key].userId" class="form-select">
                    <option value="">{{ side.empty }}</option>
                    <option v-for="m in optionsFor(side.key)" :key="m.id" :value="m.id">
                      {{ m.name }}{{ m.role === 'externo' ? ' · ya no está en el equipo' : '' }}
                    </option>
                  </select>
                </div>
                <div v-if="canPay" class="work-side-cost">
                  <label class="form-label" :for="`work-${side.key}-cost`">Se le paga (S/)</label>
                  <input
                    :id="`work-${side.key}-cost`" v-model="form[side.key].cost" type="number" min="0.01" step="0.01"
                    inputmode="decimal" class="form-input" placeholder="Sin costo"
                  />
                </div>
                <p v-if="isSettled(side.key)" class="work-note">
                  ✅ Liquidado: para cambiar la persona o el monto, Finanzas tiene que deshacerlo.
                </p>
              </fieldset>
              <p v-if="team.length === 0" class="work-note">
                Este proyecto todavía no tiene líder ni colaboradores: asígnalos en «Equipo y Plazo».
              </p>
              <p v-else class="work-note">
                Deja el revisor vacío si no se revisa o si lo revisa quien lo hizo.
                <template v-if="canPay">La liquidación la marca Finanzas en su pestaña «Liquidaciones».</template>
              </p>
            </form>

            <section class="work-block">
              <h4>📎 Archivos</h4>
              <ul v-if="files.length" class="work-files">
                <li v-for="file in files" :key="file.id">
                  <button type="button" class="work-file" :title="`Descargar ${file.original_name}`" @click="download(file)">
                    {{ file.original_name }}
                  </button>
                  <small v-if="file.uploaded_by_name">{{ file.uploaded_by_name }}</small>
                  <button v-if="!locked" type="button" class="work-file-remove" :aria-label="`Quitar ${file.original_name}`" @click="removeFile(file)">✕</button>
                </li>
              </ul>
              <p v-else class="work-note">Todavía no hay archivos de este trabajo.</p>
              <label v-if="!locked" class="btn-action-secondary work-upload">
                <input type="file" multiple :disabled="busy" @change="upload" />
                {{ uploading ? 'Subiendo…' : '＋ Subir archivos' }}
              </label>
            </section>

            <section v-if="delivered !== null" class="work-block">
              <h4>🤝 Entrega al cliente</h4>
              <p class="work-note">
                {{ delivered ? 'Ya se le entregó al cliente.' : 'Todavía no se le entregó al cliente.' }}
                <template v-if="kind === 'tasks'">Una actividad se entrega con su entregable.</template>
              </p>
              <button
                v-if="kind === 'deliverables' && canDeliver && !locked" type="button" class="btn-action-secondary"
                :disabled="busy || (!delivered && !canBeDelivered)" @click="toggleDelivered"
              >{{ delivered ? 'Deshacer la entrega' : 'Marcar entregado al cliente' }}</button>
              <p v-if="kind === 'deliverables' && !delivered && !canBeDelivered" class="work-note">
                {{ CLIENT_PAYMENT[clientPayment]?.hint }}
              </p>
            </section>
          </div>

          <div class="work-footer">
            <button type="button" class="btn-action-ghost" @click="close">{{ locked ? 'Cerrar' : 'Cancelar' }}</button>
            <button v-if="!locked" type="submit" form="work-form" class="btn-action-primary" :disabled="busy">
              {{ saving ? 'Guardando…' : 'Guardar' }}
            </button>
          </div>
        </div>
      </div>
    </div>
  </Teleport>
</template>

<script setup>
import { computed, reactive, ref } from 'vue';
import { apiFetch } from '../apiClient.js';
import { WORK_STATUSES } from '../workStatus.js';
import { CLIENT_PAYMENT } from '../workLabels.js';

/**
 * El detalle de un entregable o de una actividad: estado, quién hace, quién
 * revisa, cuánto cobra cada uno, sus archivos y la entrega. El mismo para los
 * dos (`kind`), porque se trabajan igual.
 */
const props = defineProps({
  kind: { type: String, required: true },
  item: { type: Object, required: true },
  team: { type: Array, default: () => [] },
  canPay: { type: Boolean, default: false },
  canDeliver: { type: Boolean, default: false },
  locked: { type: Boolean, default: false },
  clientPayment: { type: String, default: null },
  delivered: { type: Boolean, default: null }
});
const emit = defineEmits(['close', 'changed']);

const SIDES = [
  { key: 'assignee', label: 'Responsable (lo hace)', empty: 'Sin responsable' },
  { key: 'reviewer', label: 'Revisor (opcional)', empty: 'Sin revisor' }
];

const sideForm = (side) => ({
  userId: props.item[`${side}_user_id`] || '',
  cost: props.item[`${side}_cost`] ?? ''
});
const form = reactive({ status: props.item.status, assignee: sideForm('assignee'), reviewer: sideForm('reviewer') });
const original = JSON.stringify(form);

const files = ref([...(props.item.files || [])]);
const saving = ref(false);
const uploading = ref(false);
const delivering = ref(false);
const busy = computed(() => saving.value || uploading.value || delivering.value);
const errorMessage = ref('');
const canBeDelivered = computed(() => !props.clientPayment || props.clientPayment === 'pagado');

function isSettled(side) {
  return Boolean(props.item[`${side}_settled_at`]);
}

/** El equipo, más quien ya lo tiene y salió: si no, parecería sin asignar. */
function optionsFor(side) {
  const id = props.item[`${side}_user_id`];
  if (!id || props.team.some((m) => m.id === id)) return props.team;
  return [...props.team, { id, name: props.item[`${side}_name`] || `Cuenta #${id}`, role: 'externo' }];
}

function close() {
  if (JSON.stringify(form) !== original && !window.confirm('Hay cambios sin guardar. ¿Cerrar igual?')) return;
  emit('close');
}

async function request(url, options) {
  const response = await apiFetch(url, options);
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || 'No se pudo completar la acción.');
  return data;
}

async function run(flag, action) {
  if (busy.value) return;
  flag.value = true;
  errorMessage.value = '';
  try {
    await action();
  } catch (error) {
    errorMessage.value = error.message;
  } finally {
    flag.value = false;
  }
}

function save() {
  return run(saving, async () => {
    const payload = {
      status: form.status,
      assigneeUserId: form.assignee.userId || null,
      reviewerUserId: form.reviewer.userId || null
    };
    if (props.canPay) {
      payload.assigneeCost = form.assignee.cost;
      payload.reviewerCost = form.reviewer.cost;
    }
    await request(`/api/work/${props.kind}/${props.item.id}`, { method: 'PUT', body: JSON.stringify(payload) });
    emit('changed');
    emit('close');
  });
}

function upload(event) {
  const chosen = Array.from(event.target.files || []);
  event.target.value = '';
  if (chosen.length === 0) return undefined;
  return run(uploading, async () => {
    const body = new FormData();
    for (const file of chosen) body.append('files', file);
    const data = await request(`/api/work/${props.kind}/${props.item.id}/files`, { method: 'POST', body });
    files.value = data.item.files;
    emit('changed');
  });
}

function removeFile(file) {
  if (!window.confirm(`¿Quitar «${file.original_name}»? El archivo se borra y no se puede recuperar.`)) return undefined;
  return run(uploading, async () => {
    await request(`/api/work-files/${file.id}`, { method: 'DELETE' });
    files.value = files.value.filter((f) => f.id !== file.id);
    emit('changed');
  });
}

async function download(file) {
  errorMessage.value = '';
  try {
    const response = await apiFetch(`/api/work-files/${file.id}`);
    if (!response.ok) throw new Error((await response.json()).error || 'No se pudo descargar el archivo.');
    const url = URL.createObjectURL(await response.blob());
    const link = document.createElement('a');
    link.href = url;
    link.download = file.original_name;
    link.click();
    URL.revokeObjectURL(url);
  } catch (error) {
    errorMessage.value = error.message;
  }
}

function toggleDelivered() {
  if (props.delivered && !window.confirm('¿Deshacer la entrega? Se borran su fecha y quién la hizo.')) return undefined;
  return run(delivering, async () => {
    await request(`/api/deliverables/${props.item.id}/${props.delivered ? 'undeliver' : 'deliver'}`, { method: 'POST', body: '{}' });
    emit('changed');
  });
}
</script>

<style scoped>
/* Fuera del layout por el Teleport: la clase trae la escala del panel, no su caja. */
.work-modal-host { display: contents; }
.work-modal { max-width: 560px; }
.work-side {
  display: flex; flex-wrap: wrap; gap: 0.6rem;
  margin: 0.9rem 0 0; padding: 0; border: 0; min-width: 0;
}
.work-side-person { flex: 1 1 220px; min-width: 0; }
.work-side-cost { flex: 0 1 140px; }
.work-side .work-note { flex: 1 0 100%; margin: 0; }
.work-note { margin: 0.6rem 0 0; font-size: 0.78rem; color: var(--text-muted); }
.work-error { margin: 0 0 0.8rem; font-size: 0.82rem; color: var(--accent-rose); }
.work-block { margin-top: 1.1rem; padding-top: 0.9rem; border-top: 1px solid var(--border-color); }
.work-block h4 { margin: 0; font-size: 0.86rem; color: var(--text-main); }
.work-block > button, .work-upload { margin-top: 0.6rem; }
.work-files { list-style: none; margin: 0.5rem 0 0; padding: 0; }
.work-files li { display: flex; align-items: center; gap: 0.5rem; padding: 0.25rem 0; }
.work-files small { color: var(--text-muted); font-size: 0.72rem; white-space: nowrap; }
.work-file {
  flex: 1 1 auto; min-width: 0; padding: 0; border: 0; background: none; cursor: pointer;
  font: inherit; font-size: 0.82rem; text-align: left; color: var(--primary); overflow-wrap: anywhere;
}
.work-file:hover { text-decoration: underline; }
.work-file-remove { border: 0; background: none; cursor: pointer; color: var(--text-muted); }
.work-file-remove:hover { color: var(--accent-rose); }
.work-upload { display: inline-flex; cursor: pointer; position: relative; }
.work-upload input { position: absolute; inset: 0; opacity: 0; cursor: pointer; font-size: 0; }
.work-upload:focus-within { outline: 2px solid var(--primary); outline-offset: 2px; }
.work-footer {
  display: flex; justify-content: flex-end; gap: 0.6rem;
  padding: 0.8rem 1.1rem; border-top: 1px solid var(--border-color);
}
</style>
