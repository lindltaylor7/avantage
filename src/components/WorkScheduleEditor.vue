<template>
  <!--
    La grilla de horario de asistencia: la brocha, la semana pintable y el
    resumen escrito.

    Es un componente y no el mismo bloque copiado en dos vistas porque las dos
    pantallas que lo usan —«Mi Horario», donde cada quien pinta el suyo, y
    «Horarios del equipo», donde un administrador pinta el de cualquiera— son
    el MISMO trabajo visto desde dos puestos. Copiada, la segunda se queda
    atrás en cuanto alguien ajuste la primera: es la misma razón por la que la
    cabecera de los dos tableros de leads es un solo `FunnelPageBar`.

    Lo que el componente NO hace es pedir ni guardar: recibe los bloques y
    avisa cuando cambian. De quién es el horario, y qué pasa al guardarlo, lo
    decide cada pantalla.
  -->
  <div class="schedule-editor" :class="{ 'is-disabled': disabled }">
    <!--
      La brocha. Es un radiogroup y no tres botones sueltos porque son
      excluyentes: lo que se pinte depende de cuál esté activa, y eso tiene que
      poder leerse de un vistazo antes de arrastrar sobre la grilla.
    -->
    <section class="brush-bar" role="radiogroup" aria-label="Qué se pinta en la grilla">
      <span class="brush-label">Pintar como:</span>
      <button
        v-for="option in brushes"
        :key="option.key"
        type="button"
        role="radio"
        :aria-checked="brush === option.key"
        class="brush-pill"
        :class="[`brush-${option.key}`, { 'is-active': brush === option.key }]"
        :disabled="disabled"
        @click="brush = option.key"
      >
        <span class="brush-swatch" :class="`swatch-${option.key}`" aria-hidden="true"></span>
        {{ option.icon }} {{ option.label }}
      </button>

      <span class="brush-spacer"></span>

      <!--
        Los atajos pintan con la brocha activa y no con una modalidad fija: el
        caso normal es "toda la semana presencial salvo los miércoles", y con
        atajos de una sola modalidad habría que repintar media grilla a mano.
      -->
      <span class="brush-label">Atajos:</span>
      <button
        v-for="preset in PRESETS"
        :key="preset.key"
        type="button"
        class="preset-pill"
        :disabled="disabled"
        :title="`Pinta ${preset.title} con la brocha activa (${activeBrushLabel})`"
        @click="applyPreset(preset)"
      >{{ preset.label }}</button>
    </section>

    <section class="grid-wrapper custom-scrollbar" @mouseleave="stopPaint" @mouseup="stopPaint">
      <div class="grid" :style="gridStyle">
        <div class="grid-corner">Hora</div>
        <div v-for="day in DAYS" :key="day.value" class="grid-day-header">{{ day.short }}</div>

        <template v-for="slot in TIME_SLOTS" :key="slot">
          <div class="grid-time-label">{{ slot }}</div>
          <div
            v-for="day in DAYS"
            :key="`${day.value}-${slot}`"
            class="grid-cell"
            :class="cellClass(day.value, slot)"
            :title="cellTitle(day, slot)"
            @mousedown.prevent="startPaint(day.value, slot)"
            @mouseenter="enterCell(day.value, slot)"
            @touchstart.prevent="paintCell(day.value, slot)"
          ></div>
        </template>
      </div>
    </section>

    <!--
      El resumen escrito no es un adorno: en una grilla de 22 px el oliva y el
      azul son lo único que distingue una modalidad de la otra, y acá cada
      tramo va con su palabra al lado. Es la misma regla por la que la píldora
      del motivo de pérdida lleva el texto escrito y no solo su tinte.
    -->
    <section class="summary-card">
      <div class="summary-head">
        <h4>📋 {{ summaryTitle }}</h4>
        <div class="summary-totals">
          <span v-for="option in modalities" :key="option.key" class="pill pill-neutral total-pill">
            <span class="summary-dot" :class="`swatch-${option.key}`" aria-hidden="true"></span>
            {{ formatHours((totals[option.key] || 0) / 2) }} {{ option.label.toLowerCase() }}
          </span>
          <span class="pill pill-neutral">Σ {{ formatHours(totals.total / 2) }} a la semana</span>
        </div>
      </div>

      <p v-if="!totals.total" class="summary-empty">{{ emptyText }}</p>
      <ul v-else class="summary-list">
        <li v-for="day in DAYS" :key="day.value" v-show="summaryByDay[day.value]">
          <strong>{{ day.label }}:</strong>
          <span v-for="(tramo, i) in summaryByDay[day.value]" :key="i" class="summary-range">
            <span class="summary-dot" :class="`swatch-${tramo.modality}`" aria-hidden="true"></span>
            {{ tramo.text }} · {{ modalityLabel(tramo.modality) }}
          </span>
        </li>
      </ul>
    </section>
  </div>
</template>

<script setup>
/**
 * El editor de un horario de asistencia.
 *
 * Tres decisiones:
 *
 * 1. **La aritmética de la grilla se importa, no se copia.**
 *    `src/availabilityGrid.js` ya tiene los días (0 = lunes, que NO es el
 *    `getDay()` del navegador), los bloques de media hora y el plegado de
 *    bloques sueltos en rangos corridos. Es el mismo módulo que usan el
 *    Calendario y el modal que muestra el horario de un asesor.
 *
 * 2. **La brocha se elige antes de pintar.** Un bloque tiene TRES estados
 *    (presencial, virtual, vacío), así que un clic que cicle entre ellos
 *    obligaría a contar cuántas veces tocar cada casilla para dejar una franja
 *    entera en virtual. Con brocha, arrastrar pinta siempre lo mismo.
 *
 * 3. **El componente no pide ni guarda nada.** Recibe los bloques por
 *    `v-model` y avisa cuando cambian; de quién es el horario y qué pasa al
 *    guardarlo lo decide la pantalla. Así el mismo editor sirve para el propio
 *    y para el de otra persona sin enterarse de la diferencia.
 */
import { computed, onMounted, onUnmounted, ref, watch } from 'vue';
import { DAYS, TIME_SLOTS, formatRange, mergeRanges, minutesOf } from '../availabilityGrid.js';

const props = defineProps({
  /** `{ "<día>-<hh:mm>": "presencial" | "virtual" }`. Lo que no está, no se trabaja. */
  modelValue: { type: Object, default: () => ({}) },
  /** El catálogo que manda el servidor: `[{ key, label }]`. */
  modalities: { type: Array, default: () => [] },
  disabled: { type: Boolean, default: false },
  summaryTitle: { type: String, default: 'Tu semana' },
  emptyText: {
    type: String,
    default: 'Todavía no hay ningún bloque marcado. Elige una brocha arriba y pinta la jornada en la grilla.'
  }
});
const emit = defineEmits(['update:modelValue']);

/** Lo presentacional de cada modalidad. Las claves válidas las manda el servidor. */
const BRUSH_LOOK = { presencial: '🏢', virtual: '💻' };

const PRESETS = [
  { key: 'manana', label: '☀️ Lun-Vie 9am-1pm', title: 'de lunes a viernes, de 9:00 a 13:00', days: [0, 1, 2, 3, 4], from: '09:00', to: '13:00' },
  { key: 'tarde', label: '🌤️ Lun-Vie 3pm-7pm', title: 'de lunes a viernes, de 15:00 a 19:00', days: [0, 1, 2, 3, 4], from: '15:00', to: '19:00' },
  { key: 'completo', label: '🗂️ Lun-Vie 9am-6pm', title: 'de lunes a viernes, de 9:00 a 18:00', days: [0, 1, 2, 3, 4], from: '09:00', to: '18:00' },
  { key: 'sabado', label: '📆 Sáb 9am-1pm', title: 'el sábado, de 9:00 a 13:00', days: [5], from: '09:00', to: '13:00' }
];

const brush = ref('presencial');
const isPainting = ref(false);
/** Con qué se está pintando ESTE arrastre: se congela al empezar. */
const paintValue = ref('presencial');

const gridStyle = computed(() => ({ gridTemplateColumns: `70px repeat(${DAYS.length}, 1fr)` }));

/** La brocha de borrar va al final y es una más: borrar también es pintar. */
const brushes = computed(() => [
  ...props.modalities.map((option) => ({ ...option, icon: BRUSH_LOOK[option.key] || '•' })),
  { key: 'libre', label: 'No trabajo', icon: '🧽' }
]);

const activeBrushLabel = computed(
  () => brushes.value.find((option) => option.key === brush.value)?.label || brush.value
);

/*
 * La brocha activa tiene que ser una de las que el servidor reconoce: si
 * mañana se renombra una modalidad, la pantalla no puede quedarse pintando con
 * una clave que el guardado va a descartar en silencio.
 */
watch(() => props.modalities, (lista) => {
  if (!lista.length) return;
  if (!lista.some((option) => option.key === brush.value)) brush.value = lista[0].key;
}, { immediate: true });

function modalityLabel(key) {
  return props.modalities.find((option) => option.key === key)?.label || key;
}

function keyOf(day, slot) {
  return `${day}-${slot}`;
}

function modalityAt(day, slot) {
  return props.modelValue[keyOf(day, slot)] || null;
}

function cellClass(day, slot) {
  const modality = modalityAt(day, slot);
  return modality ? `is-${modality}` : '';
}

function cellTitle(day, slot) {
  const modality = modalityAt(day.value, slot);
  return modality
    ? `${day.label} ${slot} · ${modalityLabel(modality)}`
    : `${day.label} ${slot} · sin marcar`;
}

/**
 * Pinta UNA casilla con lo que diga `value` (`'libre'` la borra).
 *
 * No muta `modelValue`: arma el objeto nuevo y lo emite. Un arrastre emite una
 * vez por casilla, que para 196 casillas de media hora no se nota — y mutar la
 * prop dejaría a la pantalla sin enterarse de lo que cambió.
 */
function setCell(day, slot, value) {
  if (props.disabled) return;
  const clave = keyOf(day, slot);
  const actual = props.modelValue[clave] || null;
  if (value === 'libre' ? !actual : actual === value) return;

  const siguiente = { ...props.modelValue };
  if (value === 'libre') delete siguiente[clave];
  else siguiente[clave] = value;
  emit('update:modelValue', siguiente);
}

function paintCell(day, slot) {
  setCell(day, slot, brush.value);
}

function startPaint(day, slot) {
  if (props.disabled) return;
  isPainting.value = true;
  paintValue.value = brush.value;
  setCell(day, slot, paintValue.value);
}

function enterCell(day, slot) {
  if (isPainting.value) setCell(day, slot, paintValue.value);
}

function stopPaint() {
  isPainting.value = false;
}

function applyPreset(preset) {
  if (props.disabled) return;
  const desde = minutesOf(preset.from);
  const hasta = minutesOf(preset.to);
  // Un solo emit para todo el atajo: cuarenta emits seguidos harían cuarenta
  // renders de la grilla entera.
  const siguiente = { ...props.modelValue };
  for (const day of preset.days) {
    for (const slot of TIME_SLOTS) {
      const minuto = minutesOf(slot);
      if (minuto >= desde && minuto < hasta) {
        if (brush.value === 'libre') delete siguiente[keyOf(day, slot)];
        else siguiente[keyOf(day, slot)] = brush.value;
      }
    }
  }
  emit('update:modelValue', siguiente);
}

const totals = computed(() => {
  const conteo = { total: 0 };
  for (const option of props.modalities) conteo[option.key] = 0;
  for (const modality of Object.values(props.modelValue)) {
    conteo[modality] = (conteo[modality] || 0) + 1;
    conteo.total += 1;
  }
  return conteo;
});

/**
 * Los bloques de cada día plegados en tramos corridos, uno por modalidad: dos
 * ratos pegados pero de modalidad distinta son DOS tramos, porque son dos
 * cosas distintas y unirlos diría que el día entero fue de una sola forma.
 */
const summaryByDay = computed(() => {
  const resumen = {};
  for (const day of DAYS) {
    const tramos = [];
    for (const option of props.modalities) {
      const inicios = TIME_SLOTS
        .filter((slot) => modalityAt(day.value, slot) === option.key)
        .map(minutesOf);
      for (const rango of mergeRanges(inicios)) {
        tramos.push({ modality: option.key, start: rango.start, text: formatRange(rango) });
      }
    }
    if (tramos.length) resumen[day.value] = tramos.sort((a, b) => a.start - b.start);
  }
  return resumen;
});

/** "4,5 h" — los bloques son de media hora, así que redondear a enteros mentiría. */
function formatHours(hours) {
  const value = Number(hours) || 0;
  return `${Number.isInteger(value) ? value : value.toFixed(1).replace('.', ',')} h`;
}

/*
 * Soltar el botón FUERA de la grilla también termina el trazo. Sin esto, quien
 * suelta el mouse sobre la cabecera y vuelve a entrar sigue pintando sin
 * haberlo pedido — el mismo arreglo que tiene "Mi Disponibilidad".
 */
onMounted(() => window.addEventListener('mouseup', stopPaint));
onUnmounted(() => window.removeEventListener('mouseup', stopPaint));
</script>

<style scoped>
/*
  El par oliva/azul es el mismo de `--viz-1` / `--viz-2` del Reporte General:
  es el que pasó el chequeo de daltonismo contra los dos temas. El naranja de
  marca junto al oliva no se distingue con deuteranopía, así que no se usa acá.
*/
.schedule-editor {
  --mod-presencial: #6F8125;
  --mod-presencial-border: #56621D;
  --mod-virtual: #2F6DC0;
  --mod-virtual-border: #24559A;

  display: flex;
  flex-direction: column;
  gap: 1rem;
}

/* El tema oscuro se marca con `data-theme` en la raíz y no con
   `prefers-color-scheme`: es el mismo selector con el que el Reporte General
   cambia sus dos series, y son los mismos dos tonos validados. */
:root[data-theme="dark"] .schedule-editor {
  --mod-presencial: #7C9A2E;
  --mod-presencial-border: #93B33F;
  --mod-virtual: #4A88DA;
  --mod-virtual-border: #6BA2E8;
}

.schedule-editor.is-disabled { opacity: 0.6; }

.brush-bar {
  display: flex;
  align-items: center;
  gap: 0.45rem;
  flex-wrap: wrap;
  background: var(--bg-card);
  border: 1px solid var(--border-color);
  border-radius: 12px;
  padding: 0.6rem 0.8rem;
}

.brush-label { font-size: 0.72rem; color: var(--text-muted); text-transform: uppercase; letter-spacing: 0.04em; }
.brush-spacer { flex: 1 1 1.5rem; min-width: 0; }

.brush-pill {
  display: inline-flex;
  align-items: center;
  gap: 0.35rem;
  border: 1px solid var(--border-strong, var(--border-color));
  background: var(--bg-card-solid);
  color: var(--text-sub);
  border-radius: 999px;
  padding: 0.3rem 0.7rem;
  font-size: 0.8rem;
  font-weight: 600;
  cursor: pointer;
}

.brush-pill:hover:not(:disabled) { filter: brightness(1.04); }
.brush-pill:disabled, .preset-pill:disabled { cursor: not-allowed; opacity: 0.6; }

/* La brocha activa no se distingue solo por el color: se marca con el borde
   grueso y el fondo, y además lleva su nombre escrito. */
.brush-pill.is-active {
  border-width: 2px;
  background: var(--surface-2);
  color: var(--text-main);
}
.brush-pill.brush-presencial.is-active { border-color: var(--mod-presencial); }
.brush-pill.brush-virtual.is-active { border-color: var(--mod-virtual); }
.brush-pill.brush-libre.is-active { border-color: var(--text-muted); }

.brush-swatch {
  width: 11px;
  height: 11px;
  border-radius: 3px;
  display: inline-block;
}

.swatch-presencial { background: var(--mod-presencial); }
.swatch-virtual { background: var(--mod-virtual); }
.swatch-libre { background: var(--surface-3); border: 1px solid var(--border-color); }

.preset-pill {
  border: 1px dashed var(--border-color);
  background: transparent;
  color: var(--text-sub);
  border-radius: 999px;
  padding: 0.28rem 0.65rem;
  font-size: 0.75rem;
  cursor: pointer;
}
.preset-pill:hover:not(:disabled) { background: var(--surface-1); color: var(--text-main); }

/* La grilla es la misma de "Mi Disponibilidad": la misma semana mirada por la
   misma persona tiene que verse igual en las dos pantallas. */
.grid-wrapper {
  background: var(--bg-card);
  border: 1px solid var(--border-color);
  border-radius: 14px;
  padding: 1rem;
  overflow: auto;
  max-height: 560px;
}

.grid {
  display: grid;
  gap: 3px;
  min-width: 520px;
  /* Pintar arrastrando no puede ir seleccionando el texto de las etiquetas. */
  user-select: none;
}

.grid-corner {
  position: sticky;
  top: 0;
  left: 0;
  z-index: 3;
  background: var(--bg-card);
}

.grid-day-header {
  position: sticky;
  top: 0;
  z-index: 2;
  background: var(--bg-card);
  text-align: center;
  font-size: 0.78rem;
  font-weight: 700;
  color: var(--text-main);
  padding: 0.4rem 0;
  font-family: var(--font-heading);
}

.grid-time-label {
  position: sticky;
  left: 0;
  z-index: 1;
  background: var(--bg-card);
  font-size: 0.7rem;
  color: var(--text-sub);
  display: flex;
  align-items: center;
  justify-content: flex-end;
  padding-right: 0.5rem;
  white-space: nowrap;
}

.grid-cell {
  height: 22px;
  border-radius: 4px;
  background: var(--surface-2);
  border: 1px solid var(--surface-2);
  cursor: pointer;
  transition: background 0.1s ease;
}

.grid-cell:hover { background: var(--surface-3); }

.grid-cell.is-presencial {
  background: var(--mod-presencial);
  border-color: var(--mod-presencial-border);
}

.grid-cell.is-virtual {
  background: var(--mod-virtual);
  border-color: var(--mod-virtual-border);
}

.summary-card {
  background: var(--bg-card);
  border: 1px solid var(--border-color);
  border-radius: 14px;
  padding: 1rem 1.15rem;
}

.summary-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.6rem;
  flex-wrap: wrap;
  margin-bottom: 0.6rem;
}

.summary-head h4 { font-size: 0.9rem; color: var(--text-main); margin: 0; }
.summary-totals { display: flex; gap: 0.35rem; flex-wrap: wrap; }

.summary-empty { margin: 0; font-size: 0.82rem; color: var(--text-muted); }

.summary-list { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 0.35rem; }
.summary-list li { font-size: 0.82rem; color: var(--text-sub); display: flex; gap: 0.5rem; flex-wrap: wrap; align-items: baseline; }
.summary-list strong { color: var(--text-main); min-width: 82px; }

.summary-range { display: inline-flex; align-items: center; gap: 0.3rem; white-space: nowrap; }

.summary-dot {
  width: 9px;
  height: 9px;
  border-radius: 2px;
  display: inline-block;
}

/* La cifra de cada modalidad lleva su mismo cuadrito de color: es lo que la
   ata a lo que se ve pintado en la grilla. */
.total-pill { display: inline-flex; align-items: center; gap: 0.3rem; }

@media (max-width: 760px) {
  .brush-spacer { display: none; }
  .summary-list li { flex-direction: column; gap: 0.2rem; }
  .summary-list strong { min-width: 0; }
}
</style>
