<template>
  <div class="pp">
    <div class="pp-bar">
      <input v-model="query" type="text" class="form-input pp-search" placeholder="Buscar permiso" aria-label="Buscar permiso" />
      <select v-if="copyableRoles.length" class="form-select pp-copy" aria-label="Copiar los permisos de otro rol" @change="copyFrom">
        <option value="">Copiar de otro rol…</option>
        <option v-for="role in copyableRoles" :key="role.id" :value="role.id">{{ role.name }}</option>
      </select>
    </div>

    <div class="pp-list">
      <p v-if="groups.length === 0" class="pp-empty">Ningún permiso coincide con la búsqueda.</p>
      <fieldset v-for="group in groups" :key="group.label" class="pp-group">
        <legend class="pp-legend">
          <span>{{ group.label }} · {{ countOn(group) }}/{{ group.items.length }}</span>
          <button type="button" class="pp-all" :aria-label="`${allOn(group) ? 'Quitar' : 'Marcar'} todo: ${group.label}`" @click="toggleGroup(group)">
            {{ allOn(group) ? 'Quitar todo' : 'Marcar todo' }}
          </button>
        </legend>
        <label v-for="p in group.items" :key="p.id" class="pp-row">
          <input type="checkbox" :checked="selected.has(p.id)" @change="set([p.id], $event.target.checked)" />
          <span class="pp-label">{{ p.label }}</span>
          <span v-if="differs(p.id)" class="pp-diff">{{ selected.has(p.id) ? 'Añadido' : 'Quitado' }}</span>
        </label>
      </fieldset>
    </div>
  </div>
</template>

<script setup>
/**
 * Elegir permisos: el mismo selector para un rol y para una persona. No guarda
 * nada, solo avisa qué quedó marcado.
 */
import { ref, computed } from 'vue';
import { groupPermissions } from '../permissionGroups.js';

const props = defineProps({
  permissions: { type: Array, required: true },
  modelValue: { type: Array, required: true },
  // Roles de los que se puede copiar.
  roles: { type: Array, default: () => [] },
  // Lo que ya da el rol: con esto se señala en qué se aparta una persona.
  baseIds: { type: Array, default: null }
});
const emit = defineEmits(['update:modelValue']);

const query = ref('');
const selected = computed(() => new Set(props.modelValue));
const base = computed(() => (props.baseIds ? new Set(props.baseIds) : null));
const copyableRoles = computed(() => props.roles.filter((r) => r.permissions.length > 0));

const plain = (text) => String(text || '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
const groups = computed(() => {
  const q = plain(query.value.trim());
  return groupPermissions(props.permissions)
    .map((g) => (!q || plain(g.label).includes(q)
      ? g
      : { ...g, items: g.items.filter((p) => plain(`${p.label} ${p.key}`).includes(q)) }))
    .filter((g) => g.items.length > 0);
});

const countOn = (group) => group.items.filter((p) => selected.value.has(p.id)).length;
const allOn = (group) => countOn(group) === group.items.length;
const differs = (id) => base.value !== null && base.value.has(id) !== selected.value.has(id);

function set(ids, on) {
  const next = new Set(props.modelValue);
  for (const id of ids) {
    if (on) next.add(id);
    else next.delete(id);
  }
  emit('update:modelValue', [...next]);
}

function toggleGroup(group) {
  set(group.items.map((p) => p.id), !allOn(group));
}

function copyFrom(event) {
  const role = props.roles.find((r) => r.id === Number(event.target.value));
  event.target.value = '';
  if (role) emit('update:modelValue', role.permissions.map((p) => p.id));
}
</script>

<style scoped>
.pp-bar { display: flex; gap: 0.5rem; margin-bottom: 0.6rem; }
.pp-search, .pp-copy { flex: 1 1 0; min-width: 0; }
.pp-list {
  max-height: 40vh;
  overflow-y: auto;
  border: 1px solid var(--border-color);
  border-radius: var(--radius-sm);
  padding: 0.35rem 0.6rem 0.6rem;
}
.pp-group { border: 0; margin: 0; padding: 0; min-width: 0; }
.pp-legend {
  display: flex;
  align-items: center;
  justify-content: space-between;
  width: 100%;
  padding: 0.6rem 0 0.2rem;
  font-size: 0.78rem;
  font-weight: 700;
  color: var(--text-sub);
}
.pp-all {
  border: 0;
  background: none;
  color: var(--primary);
  font-size: 0.75rem;
  font-weight: 600;
  cursor: pointer;
  padding: 0.2rem 0.3rem;
}
.pp-all:hover { text-decoration: underline; }
.pp-row {
  display: flex;
  align-items: center;
  gap: 0.6rem;
  padding: 0.4rem 0.3rem;
  border-radius: var(--radius-sm);
  cursor: pointer;
}
.pp-row:hover { background: var(--surface-1); }
.pp-row input { width: 16px; height: 16px; flex-shrink: 0; }
.pp-label { flex: 1; min-width: 0; font-size: 0.85rem; color: var(--text-main); }
.pp-diff {
  font-size: 0.7rem;
  font-weight: 600;
  color: var(--text-sub);
  background: var(--surface-2);
  border-radius: 999px;
  padding: 0.05rem 0.5rem;
}
.pp-empty { font-size: 0.82rem; color: var(--text-muted); margin: 0.6rem 0 0; }
@media (max-width: 560px) { .pp-bar { flex-direction: column; } }
</style>
