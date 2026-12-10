<template>
  <!--
    El lado derecho del módulo de Proyectos cuando no hay ninguno elegido.
    Es una ruta y no un `v-else` dentro del layout porque la columna y la ficha
    son rutas anidadas: así `/admin/projects` sigue siendo una dirección válida
    —la que tiene el menú del panel— en vez de un estado al que solo se llega
    de rebote.

    Dice dos cosas distintas según el caso, igual que los dos vacíos de la
    columna: con proyectos cargados lo único que falta es elegir uno; sin
    ninguno, lo que hace falta es explicar de dónde salen y ofrecer el botón.
    El mismo texto en los dos casos hace creer que se borraron los proyectos.
  -->
  <div class="pe-wrap">
    <template v-if="hasProjects">
      <div class="pe-art" aria-hidden="true">🗂️</div>
      <h3 class="pe-title">Elegí un proyecto</h3>
      <p class="pe-desc">
        En la columna de la izquierda están todos, agrupados por estado.
        Al abrir uno vas a ver su equipo, su plan de entregas, sus tareas y su línea de tiempo.
      </p>
    </template>

    <template v-else>
      <div class="pe-visual">
        <img src="/images/empty_projects_state.jpg" alt="Proyectos y Avances" class="pe-photo" />
      </div>
      <h3 class="pe-title">Aún no hay proyectos registrados</h3>
      <p class="pe-desc">
        Un proyecto nace solo cuando un lead llega a la etapa ganadora del
        <router-link to="/admin/leads">Funnel de Ventas</router-link>.
        También podés crear uno a mano.
      </p>
      <!-- El botón solo sale si el layout lo proveyó: así esta vista no se
           rompe el día que alguien la monte en otro sitio. -->
      <button v-if="openCreateModal" type="button" class="btn-primary pe-btn" @click="openCreateModal()">
        + Registrar el primer proyecto
      </button>
    </template>
  </div>
</template>

<script setup>
import { computed, inject } from 'vue';

/*
 * El alta vive en la columna —ahí está el ＋ y ahí está el modal—, así que acá
 * solo se pide la función. Viaja por `provide`/`inject` y no por un `emit`
 * porque entre las dos hay un `<router-view>`, y hacerla subir y bajar por
 * eventos sería cablear la ruta para una sola llamada.
 */
const openCreateModal = inject('openProjectCreateModal', null);

/*
 * Cuántos proyectos hay, para saber cuál de los dos vacíos mostrar. Lo pasa la
 * columna, que ya los tiene cargados: volver a pedírselos al servidor sería
 * una segunda consulta para elegir un texto, y las dos pantallas podrían
 * contestar cosas distintas mientras una de las dos vuelve.
 *
 * Sin el `provide` —montada fuera de su layout, o mientras la lista carga— se
 * asume que SÍ hay: "elegí un proyecto" es inofensivo con la lista vacía,
 * mientras que "todavía no hay proyectos" parpadeando en una cuenta con
 * cuarenta se lee como un fallo.
 */
const projectsCount = inject('projectsCount', null);
const hasProjects = computed(() => (projectsCount ? projectsCount.value > 0 : true));
</script>

<style scoped>
.pe-wrap {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  text-align: center;
  gap: 0.6rem;
  min-height: 60vh;
  padding: 2rem 1.5rem;
  color: var(--text-muted);
}

.pe-art { font-size: 2.6rem; opacity: 0.5; }

.pe-visual { max-width: 260px; margin-bottom: 0.5rem; }
.pe-photo { width: 100%; height: auto; border-radius: var(--radius-md); }

.pe-title {
  font-family: var(--font-heading);
  font-size: 1.05rem;
  color: var(--text-main);
  margin: 0;
}

.pe-desc {
  max-width: 34rem;
  margin: 0;
  font-size: 0.85rem;
  line-height: 1.5;
}

.pe-desc a { color: var(--accent-cyan); }

.pe-btn { width: auto; padding: 0.55rem 1.2rem; margin-top: 0.5rem; }
</style>
