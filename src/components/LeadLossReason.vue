<template>
  <!--
    Por qué se perdió este lead.

    Se ve de dos maneras y es el MISMO componente: una píldora en la tarjeta de
    los dos tableros (`compact`) y la fila de opciones en la ficha de detalle.
    Con una copia por sitio, el día que se agregue un motivo la tarjeta y la
    ficha ofrecerían cosas distintas sobre el mismo lead.

    Solo existe sobre un lead perdido: en cualquier otra etapa no se dibuja
    nada. Es la misma regla que aplica el servidor (409), preguntada acá para no
    ofrecer un botón que la ruta va a rechazar.
  -->
  <span v-if="applies" class="lead-loss" :class="{ 'is-compact': compact }">
    <!-- Tarjeta: una píldora que dice el motivo, o la invitación a ponerlo.
         El "Sin motivo" se muestra con todas las letras y no se deja la celda
         vacía: en una columna de doscientas tarjetas, lo que no se ve no se
         registra nunca. -->
    <button
      v-if="compact"
      type="button"
      class="loss-pill"
      :class="[current ? `tone-${meta.tone}` : 'is-empty']"
      :disabled="saving"
      :title="buttonTitle"
      @click.stop="toggle"
    >
      <span class="loss-pill-icon" aria-hidden="true">{{ current ? meta.icon : '＋' }}</span>
      <span class="loss-pill-text">{{ current ? meta.short : 'Sin motivo' }}</span>
    </button>

    <!-- Ficha: las cuatro opciones a la vista, como la calificación. Acá hay
         sitio, y un menú escondería justo lo que se viene a registrar. -->
    <template v-else>
      <div class="loss-row">
        <button
          v-for="option in LOSS_REASON_OPTIONS"
          :key="option.key"
          type="button"
          class="loss-btn"
          :class="[`tone-${option.tone}`, { 'is-active': current === option.key }]"
          :disabled="saving"
          :title="option.hint"
          @click.stop="choose(option.key)"
        >
          <span aria-hidden="true">{{ option.icon }}</span> {{ option.label }}
        </button>
        <button
          type="button"
          class="loss-btn is-clear"
          :class="{ 'is-active': current === null }"
          :disabled="saving"
          title="Volver a «sin motivo registrado»"
          @click.stop="choose(null)"
        >—</button>
      </div>

      <p class="loss-meta">
        <template v-if="!current">Sin motivo registrado</template>
        <template v-else>
          {{ meta.label }}
          <template v-if="lead.loss_reason_by_name"> · {{ lead.loss_reason_by_name }}</template>
          <template v-if="markedOn"> · {{ markedOn }}</template>
        </template>
      </p>
      <p v-if="current" class="loss-hint">{{ meta.hint }}</p>
      <p v-if="error" class="loss-error">⚠️ {{ error }}</p>
    </template>

    <!--
      El menú va al `body` y no colgando de la tarjeta: la tarjeta recorta su
      contenido (`overflow: hidden`) y la columna tiene scroll propio, así que
      ahí dentro quedaría cortado a los 20 px. Mismo arreglo y mismas razones
      que el menú del responsable.
    -->
    <Teleport to="body">
      <div v-if="isOpen" class="loss-backdrop" @click="close" @contextmenu.prevent="close">
        <div class="loss-pop" :style="popStyle" @click.stop>
          <header class="loss-pop-header">
            <span class="loss-pop-title">¿Por qué se perdió?</span>
          </header>

          <p v-if="error" class="loss-error">⚠️ {{ error }}</p>

          <ul class="loss-pop-list">
            <li v-for="option in LOSS_REASON_OPTIONS" :key="option.key">
              <button
                type="button"
                class="loss-pop-option"
                :class="{ 'is-current': current === option.key }"
                :title="option.hint"
                @click="choose(option.key)"
              >
                <span class="loss-pop-icon" aria-hidden="true">{{ option.icon }}</span>
                <span class="loss-pop-text">
                  <strong>{{ option.label }}</strong>
                  <small>{{ option.hint }}</small>
                </span>
                <span v-if="current === option.key" class="loss-pop-check" aria-hidden="true">✓</span>
              </button>
            </li>
          </ul>

          <button v-if="current" type="button" class="loss-pop-clear" @click="choose(null)">
            Quitar el motivo
          </button>
        </div>
      </div>
    </Teleport>
  </span>
</template>

<script setup>
import { computed, onUnmounted, ref } from 'vue';
import { apiFetch } from '../apiClient.js';
import { LOSS_REASON_META, LOSS_REASON_OPTIONS, acceptsLossReason } from '../lossReason.js';

const props = defineProps({
  lead: { type: Object, required: true },
  /** En la tarjeta, una píldora; en la ficha, las cuatro opciones a la vista. */
  compact: { type: Boolean, default: false }
});
const emit = defineEmits(['updated']);

const isOpen = ref(false);
const saving = ref(false);
const error = ref('');
const popStyle = ref({});

/** El motivo solo existe sobre un lead perdido (las dos etapas, los dos tableros). */
const applies = computed(() => acceptsLossReason(props.lead?.status));

const current = computed(() => props.lead?.loss_reason || null);
const meta = computed(() => LOSS_REASON_META[current.value] || {});

const markedOn = computed(() => {
  if (!props.lead?.loss_reason_at) return '';
  const date = new Date(props.lead.loss_reason_at);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleDateString('es-PE', { day: '2-digit', month: 'short', timeZone: 'America/Lima' });
});

const buttonTitle = computed(() => (current.value
  ? `Se perdió por: ${meta.value.label} — clic para cambiarlo`
  : 'Nadie registró por qué se perdió — clic para elegir el motivo'));

function onKeydown(event) {
  if (event.key === 'Escape') close();
}

function close() {
  isOpen.value = false;
  error.value = '';
  window.removeEventListener('keydown', onKeydown);
}

onUnmounted(() => window.removeEventListener('keydown', onKeydown));

function toggle(event) {
  if (isOpen.value) {
    close();
    return;
  }

  /*
   * El menú está en el `body`, así que se ubica a mano desde la píldora: hacia
   * abajo salvo que no quepa —una tarjeta del final de la columna—, y entonces
   * anclado hacia arriba.
   */
  const rect = event.currentTarget.getBoundingClientRect();
  const WIDTH = 268;
  const MARGIN = 8;
  const left = Math.min(Math.max(MARGIN, rect.left), window.innerWidth - WIDTH - MARGIN);
  const below = window.innerHeight - rect.bottom;

  popStyle.value = below > 280 || below > rect.top
    ? { left: `${left}px`, top: `${rect.bottom + 6}px`, maxHeight: `${below - MARGIN - 6}px` }
    : { left: `${left}px`, bottom: `${window.innerHeight - rect.top + 6}px`, maxHeight: `${rect.top - MARGIN - 6}px` };

  isOpen.value = true;
  window.addEventListener('keydown', onKeydown);
}

async function choose(reason) {
  if (saving.value || reason === current.value) {
    close();
    return;
  }

  saving.value = true;
  error.value = '';
  try {
    const response = await apiFetch(`/api/leads/${props.lead.id}/loss-reason`, {
      method: 'PATCH',
      body: JSON.stringify({ lossReason: reason })
    });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || 'No se pudo guardar el motivo.');
    /*
     * El lead actualizado sube al tablero: la tarjeta y la ficha leen el MISMO
     * objeto, así que refrescarlo solo acá las dejaría diciendo cosas
     * distintas.
     */
    emit('updated', data.lead);
    close();
  } catch (err) {
    error.value = err.message;
  } finally {
    saving.value = false;
  }
}
</script>

<style scoped>
.lead-loss { display: flex; flex-direction: column; gap: 0.25rem; min-width: 0; }
.lead-loss.is-compact { display: inline-flex; min-width: 0; flex-shrink: 1; }

/* ----------------------------- La píldora ------------------------------- */
/*
 * Va en el renglón de la fecha de la tarjeta, que mide 52 px de alto: una línea
 * más y dejan de entrar diez tarjetas por columna, que es como se trabaja el
 * tablero. De ahí el tamaño y el `white-space: nowrap`.
 */
.loss-pill {
  display: inline-flex;
  align-items: center;
  gap: 0.2rem;
  /* Encogible: cuando el nombre del motivo no entra, lo que cede es él —el
     renglón tiene que seguir mostrando la fecha completa, que es el otro dato
     por el que se ordena una columna de perdidos. */
  min-width: 0;
  flex-shrink: 1;
  padding: 0 0.35rem;
  border-radius: 999px;
  border: 1px solid transparent;
  font: inherit;
  font-size: 0.66rem;
  /* Entre los dos, el renglón mide lo mismo que medía con el celular: la
     tarjeta tiene 52 px de alto fijo y no admite un pixel más. */
  line-height: 1.35;
  white-space: nowrap;
  cursor: pointer;
}
.loss-pill:disabled { opacity: 0.6; cursor: wait; }
.loss-pill-text { overflow: hidden; text-overflow: ellipsis; }

/* Sin motivo: punteado y apagado, para que se note que falta sin competir con
   los que sí lo tienen. */
.loss-pill.is-empty {
  border-style: dashed;
  border-color: var(--border-color, #d8dcc8);
  background: transparent;
  color: var(--text-sub, #6b7063);
}
.loss-pill.is-empty:hover { border-color: var(--text-sub, #6b7063); }

/*
 * Un tinte por motivo para poder barrer la columna con la vista, pero la
 * PALABRA va siempre escrita: el ámbar y el rosa son el mismo color con
 * deuteranopía, y de esta marca depende qué se decide sobre un anuncio.
 */
.tone-amber { background: rgba(222, 117, 75, 0.14); color: #8C4A24; border-color: rgba(222, 117, 75, 0.35); }
.tone-slate { background: rgba(107, 122, 94, 0.14); color: #3F4A38; border-color: rgba(107, 122, 94, 0.35); }
.tone-blue { background: rgba(58, 107, 138, 0.14); color: #2A4F66; border-color: rgba(58, 107, 138, 0.35); }
.tone-rose { background: rgba(200, 85, 50, 0.12); color: #7A3620; border-color: rgba(200, 85, 50, 0.35); }

/* ------------------------- La fila de la ficha --------------------------- */

.loss-row { display: flex; flex-wrap: wrap; gap: 0.25rem; }

.loss-btn {
  padding: 0.2rem 0.5rem;
  border: 1px solid var(--border-color, #d8dcc8);
  border-radius: 999px;
  background: var(--surface-2, #fff);
  color: var(--text-secondary, #5b6052);
  font: inherit;
  font-size: 0.76rem;
  line-height: 1.4;
  cursor: pointer;
}
.loss-btn:disabled { opacity: 0.6; cursor: wait; }
.loss-btn.is-clear { min-width: 2.25rem; }
.loss-btn.is-active { font-weight: 700; }
.loss-btn.tone-amber.is-active { background: rgba(222, 117, 75, 0.2); border-color: #8C4A24; color: #8C4A24; }
.loss-btn.tone-slate.is-active { background: rgba(107, 122, 94, 0.2); border-color: #3F4A38; color: #3F4A38; }
.loss-btn.tone-blue.is-active { background: rgba(58, 107, 138, 0.2); border-color: #2A4F66; color: #2A4F66; }
.loss-btn.tone-rose.is-active { background: rgba(200, 85, 50, 0.18); border-color: #7A3620; color: #7A3620; }
.loss-btn.is-clear.is-active { background: var(--surface-3, #eceee3); color: var(--text-primary, #2c3028); }

.loss-meta { margin: 0; font-size: 0.72rem; color: var(--text-sub, #6b7063); }
.loss-hint { margin: 0; font-size: 0.7rem; color: var(--text-sub, #6b7063); font-style: italic; }
.loss-error { margin: 0; font-size: 0.72rem; color: #9a3b36; }

/* ------------------------------- El menú --------------------------------- */

.loss-backdrop { position: fixed; inset: 0; z-index: 2600; }

.loss-pop {
  position: fixed;
  width: 268px;
  display: flex;
  flex-direction: column;
  overflow: auto;
  background: var(--bg-card-solid, #fff);
  border: 1px solid var(--border-color, #d8dcc8);
  border-radius: 12px;
  box-shadow: 0 12px 32px rgba(0, 0, 0, 0.18);
  padding: 0.5rem;
  gap: 0.3rem;
}

.loss-pop-header { display: flex; align-items: center; justify-content: space-between; }
.loss-pop-title { font-size: 0.78rem; font-weight: 700; color: var(--text-main, #2c3028); }

.loss-pop-list { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 0.15rem; }

.loss-pop-option {
  width: 100%;
  display: flex;
  align-items: center;
  gap: 0.5rem;
  padding: 0.35rem 0.4rem;
  border: 0;
  border-radius: 8px;
  background: transparent;
  font: inherit;
  text-align: left;
  cursor: pointer;
}
.loss-pop-option:hover { background: var(--surface-2, #f3f4ec); }
.loss-pop-option.is-current { background: var(--surface-3, #eceee3); }
.loss-pop-icon { font-size: 1rem; flex-shrink: 0; }
.loss-pop-text { display: flex; flex-direction: column; min-width: 0; }
.loss-pop-text strong { font-size: 0.78rem; color: var(--text-main, #2c3028); }
.loss-pop-text small { font-size: 0.68rem; color: var(--text-sub, #6b7063); line-height: 1.3; }
.loss-pop-check { margin-left: auto; color: var(--accent-cyan, #2C8C99); }

.loss-pop-clear {
  padding: 0.3rem;
  border: 1px solid var(--border-color, #d8dcc8);
  border-radius: 8px;
  background: transparent;
  font: inherit;
  font-size: 0.74rem;
  color: var(--text-sub, #6b7063);
  cursor: pointer;
}
.loss-pop-clear:hover { color: var(--text-main, #2c3028); }
</style>
