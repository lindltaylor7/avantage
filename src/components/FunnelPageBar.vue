<template>
  <!--
    La cabecera de los dos tableros de leads, en UNA franja.

    Antes eran tres bloques apilados —título con un párrafo de instrucciones,
    una fila de seis botones y cuatro (o cinco) tarjetas de métricas con su
    icono en un cuadrado— que se comían unos 400 px antes de la primera tarjeta
    del tablero. En una pantalla de portátil eso es casi la mitad del alto útil
    de una pantalla que existe para mirar columnas de tarjetas: había que bajar
    para ver el tablero, y el tablero es la pantalla.

    Lo que se quitó es ruido, no información: el párrafo explicaba cómo se usa
    un Kanban (se aprende arrastrando una tarjeta, no leyéndolo cada mañana) y
    los cuadrados de colores de las métricas no decían nada que el número no
    dijera. Las cifras siguen todas, en una tira de una línea; el texto de
    ayuda queda en el `title` del título, a un segundo de distancia.

    Vive en un componente porque los dos tableros la usan igual: copiada, la
    segunda pantalla se queda atrás en cuanto alguien ajuste la primera.
  -->
  <header class="funnel-bar">
    <div class="funnel-bar-head">
      <h2 class="funnel-bar-title" :title="hint">
        <span class="funnel-bar-icon" aria-hidden="true">{{ icon }}</span>{{ title }}
      </h2>

      <!--
        Las cifras, en línea y sin tarjeta. Cada una lleva su número y su
        nombre: un número suelto no se puede leer, y el icono es solo un ancla
        para encontrarla de un vistazo.
      -->
      <ul v-if="stats.length" class="funnel-bar-stats">
        <li v-for="stat in stats" :key="stat.label" class="funnel-bar-stat" :title="stat.title || stat.label">
          <span v-if="stat.icon" class="stat-dot" aria-hidden="true">{{ stat.icon }}</span>
          <strong class="stat-num">{{ stat.value }}</strong>
          <span class="stat-name">{{ stat.label }}</span>
        </li>
      </ul>
    </div>

    <div class="funnel-bar-actions">
      <slot name="actions" />
    </div>
  </header>
</template>

<script setup>
defineProps({
  icon: { type: String, default: '📋' },
  title: { type: String, required: true },
  /** El texto largo que antes era un párrafo: se lee al pasar el mouse. */
  hint: { type: String, default: '' },
  /** `[{ icon?, label, value, title? }]`, en el orden en que se muestran. */
  stats: { type: Array, default: () => [] }
});
</script>

<style scoped>
.funnel-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 1rem 1.25rem;
  flex-wrap: wrap;
}

.funnel-bar-head {
  display: flex;
  align-items: center;
  gap: 0.5rem 1rem;
  flex-wrap: wrap;
  min-width: 0;
}

.funnel-bar-title {
  display: flex;
  align-items: center;
  gap: 0.4rem;
  margin: 0;
  font-size: 1.05rem;
  font-weight: 800;
  line-height: 1.2;
  color: var(--text-main);
  white-space: nowrap;
}

.funnel-bar-icon { font-size: 1.1rem; }

/*
 * La tira de cifras va separada del título por una línea vertical y no por una
 * tarjeta: lo que hay que distinguir es "esto es el nombre de la pantalla" de
 * "esto son sus números", y para eso alcanza un pelo de borde.
 */
.funnel-bar-stats {
  display: flex;
  align-items: center;
  gap: 0.15rem 0.9rem;
  flex-wrap: wrap;
  list-style: none;
  margin: 0;
  padding: 0 0 0 1rem;
  border-left: 1px solid var(--border-color);
}

.funnel-bar-stat {
  display: inline-flex;
  align-items: baseline;
  gap: 0.3rem;
  white-space: nowrap;
}

.stat-dot { font-size: 0.8rem; }

.stat-num {
  font-size: 0.98rem;
  font-weight: 800;
  color: var(--text-main);
  font-variant-numeric: tabular-nums;
}

.stat-name {
  font-size: 0.74rem;
  color: var(--text-sub);
}

.funnel-bar-actions {
  display: flex;
  align-items: center;
  gap: 0.4rem;
  flex-wrap: wrap;
}

/*
 * En el celular el título se queda solo en su línea y las cifras pasan debajo,
 * sin la línea vertical: ahí el borde separaría dos renglones en vez de dos
 * grupos.
 */
@media (max-width: 760px) {
  .funnel-bar-head { width: 100%; }

  .funnel-bar-stats {
    width: 100%;
    padding-left: 0;
    border-left: 0;
    gap: 0.15rem 0.75rem;
  }

  .funnel-bar-actions { width: 100%; }
}
</style>
