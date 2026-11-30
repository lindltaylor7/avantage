<template>
  <!--
    Los botones que no se usan todos los días, detrás de un "⋯".

    La barra de los dos tableros tenía seis y siete botones en fila, todos del
    mismo tamaño: "Conciliar Meta" y "Restablecer columnas" —que se aprietan una
    vez al mes y una de ellas pide confirmación porque reescribe el tablero—
    ocupaban lo mismo que "Nueva Columna". Lo que se usa a diario se queda a la
    vista; el resto entra acá, CON su nombre escrito: esconderlos detrás de un
    icono suelto los vuelve imposibles de encontrar para quien no sabía que
    existían.

    El panel se teletransporta al `body` por lo mismo que el menú del
    responsable: la barra puede estar dentro de contenedores con `overflow`, y
    ahí un desplegable queda cortado.
  -->
  <span class="overflow-menu">
    <button
      type="button"
      class="btn-action-ghost om-trigger"
      :title="label"
      :aria-expanded="open"
      @click.stop="toggle"
    >⋯</button>

    <Teleport to="body">
      <div v-if="open" class="om-backdrop" @click="close" @contextmenu.prevent="close">
        <div class="om-pop" :style="style" @click.stop>
          <!-- `close` viaja al slot para que cada acción cierre el menú al
               dispararse: un panel que se queda abierto encima del modal que
               acaba de abrir tapa justo lo que se vino a hacer. -->
          <slot :close="close" />
        </div>
      </div>
    </Teleport>
  </span>
</template>

<script setup>
import { onUnmounted, ref } from 'vue';

defineProps({
  label: { type: String, default: 'Más acciones' }
});

const open = ref(false);
const style = ref({});

function onKeydown(event) {
  if (event.key === 'Escape') close();
}

function close() {
  open.value = false;
  window.removeEventListener('keydown', onKeydown);
}

onUnmounted(() => window.removeEventListener('keydown', onKeydown));

function toggle(event) {
  if (open.value) {
    close();
    return;
  }

  // Alineado a la derecha del botón y hacia abajo, que es donde hay sitio: la
  // barra vive en lo alto de la pantalla.
  const rect = event.currentTarget.getBoundingClientRect();
  const WIDTH = 230;
  const MARGIN = 8;
  const left = Math.min(Math.max(MARGIN, rect.right - WIDTH), window.innerWidth - WIDTH - MARGIN);
  style.value = { left: `${left}px`, top: `${rect.bottom + 6}px`, maxHeight: `${window.innerHeight - rect.bottom - 16}px` };

  open.value = true;
  window.addEventListener('keydown', onKeydown);
}
</script>

<style scoped>
.overflow-menu { display: inline-flex; }

.om-trigger {
  min-width: 2.2rem;
  padding: 0.35rem 0.6rem;
  font-size: 1rem;
  line-height: 1;
}

.om-backdrop { position: fixed; inset: 0; z-index: 2600; }

.om-pop {
  position: fixed;
  width: 230px;
  display: flex;
  flex-direction: column;
  gap: 0.15rem;
  overflow: auto;
  padding: 0.35rem;
  background: var(--bg-card-solid, #fff);
  border: 1px solid var(--border-color, #d8dcc8);
  border-radius: 12px;
  box-shadow: 0 12px 32px rgba(0, 0, 0, 0.18);
}

/*
 * El contenido lo pone cada pantalla, pero el aspecto de los renglones es de
 * acá: con los estilos del lado del llamador, los dos tableros terminan con dos
 * menús que se ven distinto.
 */
:slotted(.om-item) {
  width: 100%;
  display: flex;
  align-items: center;
  gap: 0.5rem;
  padding: 0.45rem 0.5rem;
  border: 0;
  border-radius: 8px;
  background: transparent;
  font: inherit;
  font-size: 0.82rem;
  color: var(--text-main, #2c3028);
  text-align: left;
  cursor: pointer;
}

:slotted(.om-item:hover) { background: var(--surface-2, #f3f4ec); }
:slotted(.om-item:disabled) { opacity: 0.55; cursor: default; }
:slotted(.om-sep) { height: 1px; margin: 0.2rem 0; background: var(--border-color, #d8dcc8); }
</style>
