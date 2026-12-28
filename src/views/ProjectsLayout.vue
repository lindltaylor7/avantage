<template>
  <!--
    El módulo de Proyectos es maestro-detalle: una columna angosta con los
    proyectos al lado del menú del panel, y la ficha del elegido ocupando el
    resto. La tabla a pantalla completa que había antes contestaba "¿cómo va
    la cartera?" y obligaba a salir y volver para mirar dos proyectos seguidos,
    que es lo que se hace todo el día acá — el trabajo es sobre UN proyecto a
    la vez.

    La columna y la ficha son dos rutas anidadas y no dos estados de una
    pantalla: así el enlace a un proyecto sigue siendo `/admin/projects/:id`
    —lo usan el aviso de proyecto nuevo, el correo y los enlaces que la gente
    ya tiene guardados— y volver atrás en el navegador hace lo que se espera.
  -->
  <main class="container-fluid projects-shell">
    <!-- ───────────────────────── La columna ───────────────────────── -->
    <aside class="pl-list" :class="{ 'is-hidden-mobile': hasSelection }">
      <header class="pl-list-head">
        <h2 class="pl-list-title">
          <span aria-hidden="true">🚀</span> Proyectos
          <span class="pl-list-count">{{ projects.length }}</span>
        </h2>
        <div class="pl-list-head-actions">
          <button
            type="button"
            class="pl-icon-btn"
            :disabled="isLoading"
            title="Volver a cargar la lista"
            @click="fetchProjects"
          >{{ isLoading ? '…' : '🔄' }}</button>
          <button
            type="button"
            class="pl-icon-btn is-primary"
            title="Crear un proyecto nuevo"
            @click="openCreateModal"
          >＋</button>
        </div>
      </header>

      <div class="pl-filters">
        <label class="pl-search-wrap">
          <span class="pl-search-icon" aria-hidden="true">🔎</span>
          <input
            v-model="search"
            type="search"
            class="pl-search"
            placeholder="Tema, cliente, carrera, tipo…"
          />
          <button v-if="search" type="button" class="pl-search-clear" title="Borrar la búsqueda" @click="search = ''">✕</button>
        </label>

        <!--
          El filtro por tipo se queda; el de ESTADO no hace falta: la lista va
          agrupada por estado y cada grupo se pliega, que es el mismo recorte
          con la cuenta a la vista. Dos maneras de hacer lo mismo en una
          columna de 280 px es la mitad del espacio gastada en elegir cuál usar.
        -->
        <div class="pl-type-filter" role="group" aria-label="Filtrar por tipo de proyecto">
          <button
            type="button"
            class="pl-type-btn"
            :class="{ 'is-on': typeFilter === 'all' }"
            :aria-pressed="typeFilter === 'all'"
            title="Proyectos de los dos tipos"
            @click="typeFilter = 'all'"
          >Todos</button>
          <button
            v-for="key in PROJECT_TYPES"
            :key="key"
            type="button"
            class="pl-type-btn"
            :class="{ 'is-on': typeFilter === key }"
            :aria-pressed="typeFilter === key"
            :title="`${PROJECT_TYPE_META[key].label} — ${PROJECT_TYPE_META[key].hint}`"
            @click="typeFilter = typeFilter === key ? 'all' : key"
          >{{ PROJECT_TYPE_META[key].icon }} {{ PROJECT_TYPE_META[key].short }}</button>
        </div>
      </div>

      <div v-if="loadError" class="pl-error">⚠️ {{ loadError }}</div>

      <!--
        La lista va agrupada por estado, con la cuenta en cada cabecera y los
        grupos plegables: una columna angosta con treinta proyectos corridos no
        dice en qué va ninguno, y plegar "Entregado" y "Cancelado" deja a la
        vista lo que de verdad se trabaja. La cuenta sigue escrita con el grupo
        plegado, así que nada se esconde en silencio.
      -->
      <div class="pl-scroll custom-scrollbar">
        <template v-if="visibleProjects.length > 0">
          <section v-for="group in groupedProjects" :key="group.key" class="pl-group" :class="group.railClass">
            <button
              type="button"
              class="pl-group-head"
              :class="{ 'is-collapsed': isCollapsed(group) }"
              :aria-expanded="!isCollapsed(group)"
              @click="toggleGroup(group)"
            >
              <span class="pl-group-caret" aria-hidden="true">▾</span>
              <span class="pl-group-name" :title="group.hint">{{ group.label }}</span>
              <span class="pl-group-count">{{ group.summary.total }}</span>
              <span
                v-if="group.summary.vencidos > 0"
                class="pl-group-overdue"
                :title="`${group.summary.vencidos} con el plazo vencido`"
              >⚠️ {{ group.summary.vencidos }}</span>
            </button>

            <ul v-if="!isCollapsed(group)" class="pl-items">
              <li v-for="project in group.items" :key="project.id">
                <router-link
                  :to="`/admin/projects/${project.id}`"
                  class="pl-item"
                  :class="{ 'is-locked': project.is_locked }"
                  active-class="is-current"
                >
                  <span class="pl-item-rail" aria-hidden="true"></span>
                  <span class="pl-item-line">
                    <span
                      class="pl-item-type"
                      :title="`${typeMeta(project).label} — ${typeMeta(project).hint}`"
                    >{{ typeMeta(project).icon }}</span>
                    <span class="pl-item-topic" :title="project.topic">{{ project.topic }}</span>
                    <span v-if="project.is_locked" class="pl-item-lock" :title="lockedTitle(project)">🔒</span>
                  </span>
                  <!--
                    El cliente es el segundo renglón porque muchas veces el tema
                    de dos tesis se parece y el cliente es lo que las separa. El
                    avance y el aviso de vencido van en la misma línea: son las
                    dos cosas que se miran para decidir a cuál entrar.
                  -->
                  <span class="pl-item-line is-sub">
                    <span class="pl-item-client" :title="clientTitle(project)">
                      {{ project.client_name || project.client_email || 'Sin cliente' }}
                    </span>
                    <span
                      v-if="isOverdue(project)"
                      class="pl-item-overdue"
                      :title="`Venció el ${formatDate(project.deadline)}`"
                    >⚠️</span>
                    <span
                      v-if="project.deliveries?.total"
                      class="pl-item-deliveries"
                      :class="{ 'is-late': isDeliveryLate(project) }"
                      :title="deliveriesTitle(project)"
                    >📦 {{ project.deliveries.done }}/{{ project.deliveries.total }}</span>
                    <span
                      class="pl-item-bar"
                      :title="`${project.progress_percentage || 0}% · ${project.completed_tasks || 0}/${project.total_tasks || 0} tareas`"
                    >
                      <span
                        class="pl-item-bar-fill"
                        :style="{ width: (project.progress_percentage || 0) + '%', background: progressColor(project.progress_percentage) }"
                      ></span>
                    </span>
                  </span>
                </router-link>
              </li>
            </ul>
          </section>
        </template>

        <p v-else-if="isLoading" class="pl-loading">Cargando proyectos…</p>

        <!-- Dos vacíos distintos: "no hay nada" y "no hay nada que coincida".
             Mostrar el mismo mensaje en los dos casos hace creer que se
             borraron los proyectos. -->
        <div v-else-if="projects.length > 0" class="pl-empty">
          <p>Ningún proyecto coincide con la búsqueda.</p>
          <button type="button" class="btn-secondary pv-btn" @click="clearFilters">✕ Quitar filtros</button>
        </div>

        <div v-else class="pl-empty">
          <p>Todavía no hay proyectos.</p>
          <p class="pl-empty-hint">
            Nacen solos cuando una venta se cierra en el
            <router-link to="/admin/leads">Funnel de Ventas</router-link>.
          </p>
        </div>
      </div>

      <!-- Correo de avisos. Va plegado y al pie: se configura una vez y
           después estorba. El encabezado muestra la dirección guardada para
           comprobarla de un vistazo sin abrir nada. Mismo patrón que en
           Entregables. -->
      <section class="pv-config">
        <button
          type="button"
          class="pv-config-toggle"
          :class="{ 'is-open': showSettings }"
          :aria-expanded="showSettings"
          @click="showSettings = !showSettings"
        >
          <span>✉️ Aviso de proyecto nuevo</span>
          <span class="pv-config-current">{{ settings.noticeEmail || 'sin configurar' }}</span>
          <span class="pv-config-caret">{{ showSettings ? '▲' : '▼' }}</span>
        </button>

        <div v-if="showSettings" class="pv-config-body">
          <p class="pv-config-intro">
            Un proyecto nace casi siempre solo, cuando una venta se cierra en el Funnel de Ventas.
            Cada vez que eso pase llega un correo a esta dirección con el cliente, el tema y si el
            proyecto queda bloqueado esperando la verificación del primer pago.
            Es <strong>una sola</strong> dirección.
          </p>

          <div class="pv-config-field">
            <label class="form-label" for="pv-notice-email">¿A qué correo mandamos los avisos?</label>
            <input
              id="pv-notice-email"
              v-model="settingsForm.noticeEmail"
              type="email"
              class="form-input"
              placeholder="nombre@empresa.com"
              autocomplete="email"
            />
            <p class="form-hint">
              Si lo dejas vacío, los avisos van al correo interno configurado en el servidor.
            </p>
          </div>

          <div class="pv-config-actions">
            <button
              type="button"
              class="btn-primary pv-btn"
              :disabled="settingsSaving || !settingsDirty"
              @click="saveSettings"
            >{{ settingsSaving ? 'Guardando…' : 'Guardar correo' }}</button>

            <!-- Probar ANTES de guardar es a propósito: si la dirección estaba mal
                 escrita, lo último que se quiere es haberla dejado guardada. -->
            <button
              type="button"
              class="btn-secondary pv-btn"
              :disabled="settingsTesting"
              @click="sendTestEmail"
            >{{ settingsTesting ? 'Enviando…' : '📨 Correo de prueba' }}</button>
          </div>

          <p v-if="settingsMessage" class="pv-config-ok">✅ {{ settingsMessage }}</p>
          <p v-if="settingsError" class="pv-config-error">⚠️ {{ settingsError }}</p>
        </div>
      </section>
    </aside>

    <!-- ───────────────────────── La ficha ───────────────────────── -->
    <section class="pl-detail" :class="{ 'is-hidden-mobile': !hasSelection }">
      <router-view />
    </section>

    <!-- Modal: Crear Proyecto Libremente -->
    <div v-if="showCreateModal" class="modal-overlay" @click.self="showCreateModal = false">
      <div class="modal-content" style="max-width: 520px;">
        <div class="modal-header">
          <h3 style="font-family: var(--font-heading); font-size: 1.05rem; color: var(--text-main); margin: 0;">
            🚀 Nuevo Proyecto
          </h3>
          <button class="btn-secondary" style="padding: 0.3rem 0.75rem;" @click="showCreateModal = false">✕ Cerrar</button>
        </div>
        <div class="modal-body">
          <p style="font-size: 0.82rem; color: var(--text-muted); margin-bottom: 1.25rem;">
            Crea un proyecto directamente, sin que provenga de un lead ganado en el funnel de ventas.
          </p>
          <form @submit.prevent="createProject">
            <div class="form-group">
              <label class="form-label">Proyecto / Tema</label>
              <input v-model="newProject.topic" type="text" class="form-input" placeholder="Ej: Sistema de gestión documental para MYPEs" required />
            </div>
            <div class="form-group">
              <label class="form-label">Correo del cliente</label>
              <input v-model="newProject.clientEmail" type="email" class="form-input" required />
            </div>
            <div class="form-group">
              <label class="form-label">Celular del cliente</label>
              <input v-model="newProject.clientPhone" type="text" class="form-input" required />
            </div>

            <!-- Tipo de proyecto. Van los dos a la vista y no en un desplegable
                 porque son dos y de esta elección depende el resto del
                 formulario: con un `<select>` hay que abrirlo para saber que la
                 otra opción existe. El criterio de cada uno va escrito debajo,
                 por la misma razón que el criterio de calificación del lead
                 está a la vista: dos personas clasificando distinto vuelven el
                 campo tan inútil como no tenerlo. -->
            <div class="form-group">
              <label class="form-label">Tipo de proyecto</label>
              <div class="pv-type-choice">
                <button
                  v-for="key in PROJECT_TYPES"
                  :key="key"
                  type="button"
                  class="pv-type-option"
                  :class="[`is-${PROJECT_TYPE_META[key].tone}`, { 'is-on': newProject.projectType === key }]"
                  :aria-pressed="newProject.projectType === key"
                  @click="newProject.projectType = key"
                >
                  <span class="pv-type-icon" aria-hidden="true">{{ PROJECT_TYPE_META[key].icon }}</span>
                  <span class="pv-type-name">{{ PROJECT_TYPE_META[key].label }}</span>
                </button>
              </div>
              <p class="form-hint">{{ PROJECT_TYPE_META[newProject.projectType].hint }}</p>
            </div>

            <!-- El nivel y la carrera existen solo en un proyecto académico, y
                 la pregunta es la MISMA que hace la ruta: un campo obligatorio
                 que no se ve es un formulario que no se puede enviar. -->
            <template v-if="requiresAcademicFields(newProject.projectType)">
              <div class="form-group">
                <label class="form-label">Nivel académico</label>
                <select v-model="newProject.academicLevel" class="form-select" required>
                  <option v-for="level in ACADEMIC_LEVELS" :key="level" :value="level">{{ level }}</option>
                </select>
              </div>
              <div class="form-group">
                <label class="form-label">Carrera / Campo de estudio</label>
                <select v-model="newProject.fieldOfStudy" class="form-select" required>
                  <optgroup v-for="group in careerGroupsWith(newProject.fieldOfStudy)" :key="group.label" :label="group.label">
                    <option v-for="career in group.careers" :key="career" :value="career">{{ career }}</option>
                  </optgroup>
                </select>
              </div>
            </template>
            <div class="form-group">
              <label class="form-label">Fecha límite (opcional)</label>
              <input v-model="newProject.deadline" type="date" class="form-input" />
            </div>

            <div v-if="createError" style="color: var(--accent-rose); font-size: 0.82rem; margin-bottom: 1rem;">{{ createError }}</div>

            <button type="submit" class="btn-primary" :disabled="isCreating">
              {{ isCreating ? 'Creando...' : 'Crear Proyecto' }}
            </button>
          </form>
        </div>
      </div>
    </div>

    <!-- Modal: Editar / Eliminar Proyecto -->
    <div v-if="editing" class="modal-overlay" @click.self="closeEditModal">
      <div class="modal-content" style="max-width: 520px;">
        <div class="modal-header">
          <h3 style="font-family: var(--font-heading); font-size: 1.05rem; color: var(--text-main); margin: 0;">
            ✏️ Editar Proyecto
          </h3>
          <button class="btn-secondary" style="padding: 0.3rem 0.75rem;" @click="closeEditModal">✕ Cerrar</button>
        </div>
        <div class="modal-body">
          <form @submit.prevent="saveProject">
            <div class="form-group">
              <label class="form-label">Proyecto / Tema</label>
              <input v-model="editing.topic" type="text" class="form-input" required />
            </div>
            <div class="form-group">
              <label class="form-label">Correo del cliente</label>
              <input v-model="editing.clientEmail" type="email" class="form-input" required />
              <p class="form-hint">
                Es la identidad del cliente en el portal: si lo cambias, se le manda la invitación al correo nuevo.
              </p>
            </div>
            <div class="form-group">
              <label class="form-label">Celular del cliente</label>
              <input v-model="editing.clientPhone" type="text" class="form-input" />
            </div>

            <div class="form-group">
              <label class="form-label">Tipo de proyecto</label>
              <div class="pv-type-choice">
                <button
                  v-for="key in PROJECT_TYPES"
                  :key="key"
                  type="button"
                  class="pv-type-option"
                  :class="[`is-${PROJECT_TYPE_META[key].tone}`, { 'is-on': editing.projectType === key }]"
                  :aria-pressed="editing.projectType === key"
                  @click="editing.projectType = key"
                >
                  <span class="pv-type-icon" aria-hidden="true">{{ PROJECT_TYPE_META[key].icon }}</span>
                  <span class="pv-type-name">{{ PROJECT_TYPE_META[key].label }}</span>
                </button>
              </div>
              <p class="form-hint">{{ PROJECT_TYPE_META[editing.projectType].hint }}</p>
              <!-- Pasar un proyecto a empresarial le borra el nivel y la
                   carrera (lo hace el servidor). Se avisa ANTES de guardar: es
                   un dato que alguien escribió y que no se puede recuperar,
                   mismo cuidado que al quitarle la banda de calidad a una
                   reunión. -->
              <p
                v-if="!requiresAcademicFields(editing.projectType) && (editing.hadAcademicFields)"
                class="pv-type-warning"
              >
                ⚠️ Al guardarlo como empresarial se le quitan el nivel académico y la carrera.
              </p>
            </div>

            <template v-if="requiresAcademicFields(editing.projectType)">
              <div class="form-group">
                <label class="form-label">Nivel académico</label>
                <select v-model="editing.academicLevel" class="form-select">
                  <option v-for="level in ACADEMIC_LEVELS" :key="level" :value="level">{{ level }}</option>
                </select>
              </div>
              <div class="form-group">
                <label class="form-label">Carrera / Campo de estudio</label>
                <select v-model="editing.fieldOfStudy" class="form-select">
                  <optgroup v-for="group in careerGroupsWith(editing.fieldOfStudy)" :key="group.label" :label="group.label">
                    <option v-for="career in group.careers" :key="career" :value="career">{{ career }}</option>
                  </optgroup>
                </select>
              </div>
            </template>
            <div class="form-group">
              <label class="form-label">Fecha límite (opcional)</label>
              <input v-model="editing.deadline" type="date" class="form-input" />
            </div>

            <div v-if="editError" style="color: var(--accent-rose); font-size: 0.82rem; margin-bottom: 1rem;">{{ editError }}</div>

            <div style="display: flex; gap: 0.6rem;">
              <button type="submit" class="btn-primary" :disabled="isSaving || isDeleting">
                {{ isSaving ? 'Guardando...' : 'Guardar cambios' }}
              </button>
              <button type="button" class="btn-danger" :disabled="isSaving || isDeleting" @click="deleteProject">
                {{ isDeleting ? 'Eliminando...' : '🗑️ Eliminar' }}
              </button>
            </div>
            <p class="form-hint" style="margin-top: 0.75rem;">
              Eliminar borra también sus tareas, su equipo y su línea de tiempo. Los ingresos del cliente
              siguen registrados en Finanzas.
            </p>
          </form>
        </div>
      </div>
    </div>
  </main>
</template>

<script setup>
import { ref, reactive, computed, onMounted, provide } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { apiFetch } from '../apiClient.js';
import { careerGroupsWith, DEFAULT_CAREER } from '../data/careers.js';
import {
  DEFAULT_PROJECT_TYPE,
  PROJECT_TYPES,
  PROJECT_TYPE_META,
  projectTypeOf,
  requiresAcademicFields
} from '../projectType.js';
import {
  projectStatusHint,
  projectStatusKey,
  projectStatusOrder
} from '../projectStatus.js';

const ACADEMIC_LEVELS = ['Pregrado (Bachiller/Título)', 'Posgrado (Maestría)', 'Posgrado (Doctorado)'];


const projects = ref([]);
const isLoading = ref(false);
const loadError = ref('');
const search = ref('');
const typeFilter = ref('all');

/**
 * Lo que la tabla muestra. Los contadores de arriba siguen contando TODO a
 * propósito: si contaran lo filtrado, elegir "Activo" dejaría los demás en cero
 * y el resumen dejaría de ser un resumen.
 *
 * El tipo entra también en el texto buscable: la píldora de la fila dice
 * "Empresarial", así que escribir eso en el buscador tiene que encontrarlo —un
 * buscador que no encuentra lo que la pantalla muestra se lee como roto.
 */
const visibleProjects = computed(() => {
  const query = search.value.trim().toLowerCase();
  return projects.value.filter((project) => {
    if (typeFilter.value !== 'all' && projectTypeOf(project) !== typeFilter.value) return false;
    if (!query) return true;
    return [
      project.topic, project.client_name, project.client_email, project.client_phone,
      project.field_of_study, project.academic_level, project.leader_name,
      typeMeta(project).label
    ].filter(Boolean).join(' ').toLowerCase().includes(query);
  });
});

function clearFilters() {
  search.value = '';
  typeFilter.value = 'all';
}

// --------------------------------------------------------------- SELECCIÓN

const route = useRoute();
const router = useRouter();

/*
 * Qué proyecto está abierto. Sale de la ruta y no de un `ref` propio: el
 * enlace `/admin/projects/:id` lo usan el aviso de proyecto nuevo, el correo
 * y los enlaces que la gente ya tiene guardados, así que la URL tiene que ser
 * la que manda — con un estado aparte, entrar por un enlace dejaría la columna
 * marcando otro proyecto que el que se está viendo.
 */
const selectedId = computed(() => Number(route.params.id) || null);
const hasSelection = computed(() => selectedId.value !== null);

/*
 * El modal de alta vive en la columna, pero el botón que más falta hace está
 * en la pantalla vacía de la derecha —cuando no hay un solo proyecto, ahí es
 * donde mira uno—. Se pasa por `provide` en vez de por un `emit` porque entre
 * los dos hay un `<router-view>`, y hacerlo subir y bajar por eventos sería
 * cablear la ruta para una sola función.
 */
provide('openProjectCreateModal', () => openCreateModal());

/*
 * El modal de editar/eliminar se abre desde la FICHA —ahí es donde uno está
 * mirando el proyecto cuando decide corregirle el tema o la fecha— pero vive
 * acá, al lado de la lista, porque lo que edita es una fila de `projects` y
 * guardar tiene que actualizar la columna en el acto. Mudarlo a la ficha
 * obligaría a que el guardado viajara de vuelta hasta acá para que el nombre
 * de la lista no se quedara diciendo el viejo.
 */
provide('openProjectEditModal', (project) => openEditModal(project));

/*
 * Y la vuelta: la ficha también está mostrando ese proyecto, así que después
 * de guardar hay que decirle que se recargue. Es un contador y no un evento
 * porque entre las dos hay un `<router-view>` — un `emit` tendría que subir y
 * bajar por la ruta para avisar de algo que pasó dos elementos más arriba.
 */
const projectsVersion = ref(0);
provide('projectsVersion', projectsVersion);

/*
 * Cuántos proyectos hay, para que la pantalla vacía de la derecha sepa cuál de
 * sus dos mensajes mostrar ("elegí uno" o "todavía no hay ninguno"). Se lo
 * pasa la columna porque ya los tiene cargados: pedírselos otra vez al
 * servidor sería una segunda consulta para elegir un texto, y las dos
 * pantallas podrían contestar cosas distintas mientras una de las dos vuelve.
 */
provide('projectsCount', computed(() => projects.value.length));

// --------------------------------------------------------------- AGRUPACIÓN

/*
 * La columna va agrupada por estado, con la cuenta en cada cabecera y los
 * grupos plegables. Una columna angosta con treinta proyectos corridos no dice
 * en qué va ninguno, y plegar "Entregado" y "Cancelado" deja a la vista lo que
 * de verdad se trabaja.
 *
 * Esto REEMPLAZA al filtro por estado que había: es el mismo recorte con la
 * cuenta siempre a la vista, y un grupo plegado no esconde nada en silencio
 * —su cabecera sigue diciendo cuántos tiene adentro—, que es justo lo que le
 * falta al interruptor de "no concretados" de Finanzas y por lo que aquel no
 * se recuerda entre visitas. Este sí.
 */
const COLLAPSED_STORAGE_KEY = 'proyectos.gruposPlegados';

function readStored(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    return raw === null ? fallback : raw;
  } catch {
    // Ventana privada: el acceso lanza. Se sigue sin preferencia guardada.
    return fallback;
  }
}

function writeStored(key, value) {
  try {
    localStorage.setItem(key, value);
  } catch {
    /* Ventana privada: la preferencia se pierde al salir y no pasa nada más. */
  }
}

/*
 * Lo plegado se guarda como JSON y no como una cadena con separador: las
 * claves son nombres de estado, y cualquier carácter que se elija como
 * separador puede aparecer en uno. Un JSON roto o de otra forma se descarta
 * entero —se vuelve a "nada plegado", que es el estado seguro— en vez de
 * dejar media columna plegada por claves basura.
 */
function readCollapsed() {
  try {
    const parsed = JSON.parse(readStored(COLLAPSED_STORAGE_KEY, '[]'));
    return new Set(Array.isArray(parsed) ? parsed.filter((k) => typeof k === 'string') : []);
  } catch {
    return new Set();
  }
}

const collapsedGroups = ref(readCollapsed());

function isCollapsed(group) {
  return collapsedGroups.value.has(group.key);
}

function toggleGroup(group) {
  // Se reemplaza el Set en vez de mutarlo: Vue no reacciona a `.add()` sobre
  // un Set dentro de un ref.
  const next = new Set(collapsedGroups.value);
  if (next.has(group.key)) next.delete(group.key);
  else next.add(group.key);
  collapsedGroups.value = next;
  writeStored(COLLAPSED_STORAGE_KEY, JSON.stringify([...next]));
}

/**
 * Lo que dice la cabecera de cada grupo además del nombre.
 *
 * Los vencidos se cuentan por grupo y se muestran ahí, no solo dentro de cada
 * fila: los grupos se pliegan, así que un aviso que solo existe adentro solo
 * lo encuentra quien ya fue a buscarlo (misma razón que la insignia del cierre
 * en Finanzas).
 */
function summarise(items) {
  let vencidos = 0;
  for (const project of items) if (isOverdue(project)) vencidos += 1;
  return { total: items.length, vencidos };
}

/**
 * Los grupos de la columna, ya ordenados.
 *
 * Se arman sobre `visibleProjects` y no sobre la lista cruda: lo que el
 * buscador y el filtro de tipo dejaron fuera tampoco cuenta en la cabecera del
 * grupo — el número que se ve y las filas que tiene debajo tienen que ser lo
 * mismo, que es la misma regla por la que el borrado de una columna del funnel
 * filtra sobre lo que el tablero DIBUJA.
 *
 * El orden es el del camino del proyecto (`projectStatusOrder`) y no el
 * alfabético: "Cancelado" antes que "Creado" no significa nada.
 */
const groupedProjects = computed(() => {
  const map = new Map();
  for (const project of visibleProjects.value) {
    const status = project.status;
    if (!map.has(status)) {
      map.set(status, {
        key: status,
        label: status,
        hint: projectStatusHint(status),
        // La franja de color al borde de cada fila del grupo. Va aparte de la
        // clase de la píldora porque esa pinta fondo y texto, y puesta sobre
        // el grupo lo teñiría entero en vez de su borde.
        railClass: `rail-${projectStatusKey(status)}`,
        items: []
      });
    }
    map.get(status).items.push(project);
  }

  return [...map.values()]
    .map((group) => ({ ...group, summary: summarise(group.items) }))
    .sort((a, b) => projectStatusOrder(a.key) - projectStatusOrder(b.key));
});

// ------------------------------------------------------------ TIPO DE PROYECTO

/**
 * Cómo se dibuja el tipo de un proyecto. Sale de `projectTypeOf()` y no de
 * `project.project_type` crudo: una fila anterior a la columna la tiene en
 * NULL y se lee como académica, que es lo que de hecho era.
 */
function typeMeta(project) {
  return PROJECT_TYPE_META[projectTypeOf(project)];
}

// ---------------------------------------------------- CORREO DE LOS AVISOS

/**
 * A qué correo llega el aviso de proyecto nuevo. Se guarda en
 * `project_settings` (fila única) y es UNO solo: repartirlo entre todos los que
 * pueden abrir el módulo lo vuelve ruido que nadie mira.
 */
const showSettings = ref(false);
const settings = ref({ noticeEmail: '' });
const settingsForm = reactive({ noticeEmail: '' });
const settingsSaving = ref(false);
const settingsTesting = ref(false);
const settingsMessage = ref('');
const settingsError = ref('');

/** Sin cambios no hay nada que guardar: el botón se apaga en vez de mentir. */
const settingsDirty = computed(
  () => settingsForm.noticeEmail.trim() !== (settings.value.noticeEmail || '').trim()
);

async function fetchSettings() {
  try {
    const response = await apiFetch('/api/project-settings');
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || 'No se pudo leer la configuración.');
    settings.value = data.settings || { noticeEmail: '' };
    settingsForm.noticeEmail = settings.value.noticeEmail || '';
  } catch (error) {
    settingsError.value = error.message;
  }
}

async function saveSettings() {
  settingsSaving.value = true;
  settingsMessage.value = '';
  settingsError.value = '';
  try {
    const response = await apiFetch('/api/project-settings', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ noticeEmail: settingsForm.noticeEmail })
    });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || 'No se pudo guardar el correo.');
    settings.value = data.settings;
    settingsForm.noticeEmail = data.settings.noticeEmail || '';
    settingsMessage.value = data.settings.noticeEmail
      ? `Listo: los avisos van a ${data.settings.noticeEmail}.`
      : 'Listo: sin correo propio, los avisos van al correo interno del servidor.';
  } catch (error) {
    settingsError.value = error.message;
  } finally {
    settingsSaving.value = false;
  }
}

/**
 * Manda el correo de ejemplo a lo que haya ESCRITO en el campo, no a lo
 * guardado: así se comprueba una dirección nueva antes de dejarla fija.
 */
async function sendTestEmail() {
  settingsTesting.value = true;
  settingsMessage.value = '';
  settingsError.value = '';
  try {
    const response = await apiFetch('/api/project-settings/test', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: settingsForm.noticeEmail })
    });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || 'No se pudo enviar el correo de prueba.');
    settingsMessage.value = `Correo de prueba enviado a ${data.recipient}. `
      + 'Si no llega en unos minutos, revisa la carpeta de spam.';
  } catch (error) {
    settingsError.value = error.message;
  } finally {
    settingsTesting.value = false;
  }
}

const showCreateModal = ref(false);
// Proyecto que se está editando en el modal (null = modal cerrado).
const editing = ref(null);
const editError = ref('');
const isSaving = ref(false);
const isDeleting = ref(false);
const isCreating = ref(false);
const createError = ref('');
const newProject = reactive({
  topic: '',
  clientEmail: '',
  clientPhone: '',
  projectType: DEFAULT_PROJECT_TYPE,
  academicLevel: 'Pregrado (Bachiller/Título)',
  fieldOfStudy: DEFAULT_CAREER,
  deadline: ''
});

async function fetchProjects() {
  isLoading.value = true;
  loadError.value = '';
  try {
    const response = await apiFetch('/api/projects');
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || 'Error al obtener los proyectos.');
    projects.value = data.projects || [];
  } catch (err) {
    loadError.value = err.message;
  } finally {
    isLoading.value = false;
  }
}

/*
 * Todo lo del cliente en una línea de `title`: en la columna solo entra su
 * nombre, pero el correo y el celular no se pueden perder — son con lo que se
 * le escribe o se le llama. Siguen enteros en la ficha del proyecto, y el
 * buscador los sigue mirando.
 */
function clientTitle(project) {
  return [project.client_name, project.client_email, project.client_phone]
    .filter(Boolean)
    .join(' · ') || 'Este proyecto no tiene datos del cliente.';
}

/** ¿La próxima entrega ya se pasó de su fecha? El día es el de Lima. */
function isDeliveryLate(project) {
  const due = project.deliveries?.next?.due_date;
  return Boolean(due) && due < new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Lima' }).format(new Date());
}

function deliveriesTitle(project) {
  const { done, total, next } = project.deliveries;
  const base = `${done} de ${total} entregables entregados`;
  if (!next) return base;
  return `${base}. ${isDeliveryLate(project) ? 'Atrasado' : 'Próximo'}: ${next.title} (${formatDate(`${next.due_date}T00:00:00`)})`;
}

function lockedTitle(project) {
  return `El proyecto se puede consultar pero no gestionar hasta que Finanzas verifique ` +
    `el primer pago (${project.initial_payment?.code || 'ingreso'}).`;
}

function progressColor(percentage) {
  if (percentage >= 100) return '#2F7D5A';
  if (percentage >= 50) return '#56624A';
  if (percentage > 0) return '#C9922E';
  return 'var(--surface-4)';
}

function formatDate(isoStr) {
  if (!isoStr) return '';
  return new Date(isoStr).toLocaleDateString('es-PE', { day: '2-digit', month: '2-digit', year: 'numeric' });
}

function isOverdue(project) {
  if (!project.deadline || ['Entregado', 'Cancelado'].includes(project.status)) return false;
  return new Date(project.deadline) < new Date(new Date().toDateString());
}

function openCreateModal() {
  createError.value = '';
  newProject.topic = '';
  newProject.clientEmail = '';
  newProject.clientPhone = '';
  // El formulario arranca en académico porque es lo que se registra casi
  // siempre. Es un valor por defecto del formulario y no del dominio: el
  // servidor exige que el tipo sea uno del catálogo, no que sea este.
  newProject.projectType = DEFAULT_PROJECT_TYPE;
  newProject.academicLevel = 'Pregrado (Bachiller/Título)';
  newProject.fieldOfStudy = DEFAULT_CAREER;
  newProject.deadline = '';
  showCreateModal.value = true;
}

async function createProject() {
  isCreating.value = true;
  createError.value = '';
  try {
    const response = await apiFetch('/api/projects', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...newProject, deadline: newProject.deadline || null })
    });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || 'Error al crear el proyecto.');
    projects.value.unshift(data.project);
    showCreateModal.value = false;
  } catch (err) {
    createError.value = err.message;
  } finally {
    isCreating.value = false;
  }
}

/** Abre el modal con una copia editable: cancelar no debe tocar la tabla. */
function openEditModal(project) {
  editError.value = '';
  editing.value = {
    id: project.id,
    topic: project.topic || '',
    clientEmail: project.client_email || '',
    clientPhone: project.client_phone || '',
    projectType: projectTypeOf(project),
    // Un proyecto empresarial no tiene nivel ni carrera: los campos quedan
    // precargados con los de siempre por si alguien lo pasa a académico, pero
    // no se muestran ni viajan mientras el tipo sea empresarial (el servidor
    // los guarda en NULL de todos modos, ver `academicFieldsFor()`).
    academicLevel: project.academic_level || ACADEMIC_LEVELS[0],
    fieldOfStudy: project.field_of_study || DEFAULT_CAREER,
    // Si el proyecto TENÍA nivel o carrera guardados, pasarlo a empresarial se
    // los borra y hay que avisarlo. Se mira el dato guardado y no el del
    // formulario, que viene precargado con un valor por defecto aunque la fila
    // esté vacía: avisar de un borrado que no borra nada enseña a ignorar el
    // aviso.
    hadAcademicFields: Boolean(project.academic_level || project.field_of_study),
    deadline: project.deadline ? String(project.deadline).slice(0, 10) : ''
  };
}

function closeEditModal() {
  editing.value = null;
}

async function saveProject() {
  isSaving.value = true;
  editError.value = '';
  try {
    const response = await apiFetch(`/api/projects/${editing.value.id}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...editing.value, deadline: editing.value.deadline || null })
    });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || 'Error al guardar el proyecto.');

    const index = projects.value.findIndex((p) => p.id === data.project.id);
    if (index !== -1) projects.value[index] = { ...projects.value[index], ...data.project };
    // La ficha de la derecha está mostrando este mismo proyecto: que se entere.
    projectsVersion.value += 1;
    closeEditModal();
  } catch (err) {
    editError.value = err.message;
  } finally {
    isSaving.value = false;
  }
}

async function deleteProject() {
  const confirmed = window.confirm(
    `¿Eliminar el proyecto "${editing.value.topic}"?

` +
    'Se borran sus tareas, su equipo y su línea de tiempo (incluidos los adjuntos). ' +
    'Los ingresos del cliente siguen en Finanzas. Esta acción no se puede deshacer.'
  );
  if (!confirmed) return;

  isDeleting.value = true;
  editError.value = '';
  try {
    const response = await apiFetch(`/api/projects/${editing.value.id}`, { method: 'DELETE' });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || 'Error al eliminar el proyecto.');

    const borrado = editing.value.id;
    projects.value = projects.value.filter((p) => p.id !== borrado);
    closeEditModal();
    /*
     * Si el que se borró era el que estaba abierto, la ficha de la derecha
     * quedaría pidiéndole al servidor un proyecto que ya no existe y mostrando
     * su propio error. Se vuelve a la lista, que es lo único que queda por
     * mirar.
     */
    if (selectedId.value === borrado) router.replace('/admin/projects');
  } catch (err) {
    editError.value = err.message;
  } finally {
    isDeleting.value = false;
  }
}

onMounted(() => {
  fetchProjects();
  // La configuración se lee aunque el panel esté plegado: el encabezado muestra
  // la dirección guardada, y ahí es donde se comprueba de un vistazo.
  fetchSettings();
});
</script>

<style scoped>
/*
 * La rejilla del módulo: columna fija a la izquierda, ficha ocupando el resto.
 * `minmax(0, 1fr)` y no `1fr` a secas porque la ficha tiene adentro tablas y
 * un Kanban que se desplazan de lado: con `1fr`, el ancho mínimo del contenido
 * manda sobre la rejilla y la columna de la lista se va achicando sola hasta
 * desaparecer.
 */
.projects-shell {
  display: grid;
  grid-template-columns: var(--pl-list-w) minmax(0, 1fr);
  gap: 0.6rem;
  align-items: start;
  padding: var(--page-py) var(--page-px) var(--page-pb);
  width: 100%;
  box-sizing: border-box;
}

.projects-shell { --pl-list-w: 17.5rem; }

/* ---------------------------------------------------------- La columna --- */

/*
 * Se queda pegada al desplazar y tiene su propio scroll: la ficha de un
 * proyecto es larga —equipo, entregables, tareas, línea de tiempo— y sin esto
 * la lista se va hacia arriba a las dos pantallas, que es justo lo que este
 * layout vino a evitar (pasar de un proyecto a otro sin volver atrás).
 */
.pl-list {
  position: sticky;
  top: var(--page-py);
  display: flex;
  flex-direction: column;
  max-height: calc(100vh - 7rem);
  background: var(--bg-card);
  border: 1px solid var(--border-color);
  border-radius: var(--radius-md);
  overflow: hidden;
}

.pl-list-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.5rem;
  padding: 0.55rem 0.6rem;
  border-bottom: 1px solid var(--border-color);
}

.pl-list-title {
  display: flex;
  align-items: center;
  gap: 0.35rem;
  margin: 0;
  font-family: var(--font-heading);
  font-size: 0.92rem;
  font-weight: 700;
  color: var(--text-main);
}

.pl-list-count {
  font-family: var(--font-mono);
  font-size: 0.72rem;
  font-weight: 600;
  color: var(--text-muted);
  background: var(--surface-2);
  border-radius: 9999px;
  padding: 0.05rem 0.4rem;
}

.pl-list-head-actions { display: flex; gap: 0.3rem; }

.pl-icon-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 1.75rem;
  height: 1.75rem;
  border: 1px solid var(--border-color);
  border-radius: var(--radius-sm);
  background: var(--surface-1);
  color: var(--text-sub);
  font-size: 0.85rem;
  line-height: 1;
  cursor: pointer;
  transition: background 0.15s ease, border-color 0.15s ease;
}

.pl-icon-btn:hover:not(:disabled) { background: var(--surface-2); border-color: var(--border-strong); }
.pl-icon-btn:disabled { opacity: 0.6; cursor: wait; }

.pl-icon-btn.is-primary {
  background: rgba(111, 129, 37, 0.14);
  border-color: rgba(111, 129, 37, 0.35);
  color: var(--on-tint-strong);
  font-size: 1rem;
  font-weight: 700;
}

/* --- Buscador y filtro de tipo ------------------------------------------- */

.pl-filters {
  display: flex;
  flex-direction: column;
  gap: 0.4rem;
  padding: 0.5rem 0.6rem;
  border-bottom: 1px solid var(--border-color);
}

.pl-search-wrap {
  position: relative;
  display: flex;
  align-items: center;
}

.pl-search-icon {
  position: absolute;
  left: 0.5rem;
  font-size: 0.75rem;
  opacity: 0.6;
  pointer-events: none;
}

.pl-search {
  width: 100%;
  padding: 0.35rem 1.6rem 0.35rem 1.75rem;
  border: 1px solid var(--border-color);
  border-radius: var(--radius-sm);
  background: var(--surface-1);
  color: var(--text-main);
  font-family: var(--font-body);
  font-size: 0.78rem;
}

.pl-search::-webkit-search-cancel-button { display: none; }
.pl-search:focus { outline: none; border-color: var(--border-glow); }

.pl-search-clear {
  position: absolute;
  right: 0.35rem;
  border: none;
  background: transparent;
  color: var(--text-muted);
  font-size: 0.75rem;
  cursor: pointer;
  padding: 0.15rem 0.25rem;
}

.pl-type-filter { display: flex; gap: 0.25rem; }

/*
 * "Todos" se queda con lo que ocupa su palabra y los dos tipos se reparten el
 * resto: en tres partes iguales, "Académico" y "Empresarial" salían cortados
 * ("Académ…") mientras "Todos" sobraba espacio.
 */
.pl-type-btn {
  flex: 1 1 auto;
  min-width: 0;
  padding: 0.22rem 0.35rem;
  border: 1px solid var(--border-color);
  border-radius: var(--radius-sm);
  background: var(--surface-1);
  color: var(--text-muted);
  font-family: var(--font-body);
  font-size: 0.68rem;
  font-weight: 600;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  cursor: pointer;
  transition: background 0.15s ease, color 0.15s ease, border-color 0.15s ease;
}

.pl-type-btn:first-child { flex: 0 0 auto; }
.pl-type-btn:hover { border-color: var(--border-strong); }

/* El elegido va con el tinte del primario y el texto en `--on-tint-strong`,
   el token hecho para leerse encima de ese tinte: en blanco sobre el primario
   sólido no se puede, porque en el tema oscuro el primario se aclara
   (#9EBA4B) y el texto blanco encima no llega ni a 2:1. */
.pl-type-btn.is-on {
  background: rgba(111, 129, 37, 0.14);
  border-color: rgba(111, 129, 37, 0.35);
  color: var(--on-tint-strong);
}

.pl-error {
  margin: 0;
  padding: 0.5rem 0.6rem;
  font-size: 0.75rem;
  line-height: 1.4;
  color: var(--accent-rose);
  background: rgba(200, 85, 50, 0.08);
  border-bottom: 1px solid var(--border-color);
}

/* --- La lista ------------------------------------------------------------ */

.pl-scroll { flex: 1; overflow-y: auto; min-height: 6rem; }

.pl-group + .pl-group { border-top: 1px solid var(--border-color); }

.pl-group-head {
  display: flex;
  align-items: center;
  gap: 0.35rem;
  width: 100%;
  padding: 0.3rem 0.6rem;
  border: none;
  background: var(--surface-1);
  font-family: var(--font-body);
  text-align: left;
  cursor: pointer;
}

.pl-group-head:hover { background: var(--surface-2); }

/* El contorno por defecto del navegador es un rectángulo negro de borde a
   borde encima de una franja de color: se cambia por el realce del panel, que
   se ve igual de claro sin tapar el grupo. */
.pl-group-head:focus-visible {
  outline: 2px solid var(--border-glow);
  outline-offset: -2px;
}

.pl-group-caret {
  color: var(--text-muted);
  font-size: 0.6rem;
  transition: transform 0.15s ease;
}

.pl-group-head.is-collapsed .pl-group-caret { transform: rotate(-90deg); }

.pl-group-name {
  flex: 1;
  font-size: 0.72rem;
  font-weight: 700;
  text-transform: uppercase;
  letter-spacing: 0.03em;
  color: var(--text-sub);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.pl-group-count {
  font-family: var(--font-mono);
  font-size: 0.7rem;
  color: var(--text-muted);
}

.pl-group-overdue { font-size: 0.68rem; color: var(--accent-rose); font-weight: 700; }

.pl-items { list-style: none; margin: 0; padding: 0; }

/*
 * Cada proyecto son dos renglones: el tema arriba y el cliente abajo con su
 * avance. Dos y no uno porque el tema de dos tesis se parece muchísimo y el
 * cliente es lo que las separa; dos y no tres porque la lista tiene que dejar
 * ver diez proyectos sin desplazarse.
 */
.pl-item {
  position: relative;
  display: block;
  padding: 0.35rem 0.6rem 0.35rem 0.75rem;
  border-bottom: 1px solid var(--border-color);
  text-decoration: none;
  color: inherit;
  transition: background 0.12s ease;
}

.pl-item:hover { background: var(--surface-1); }

/* La franja de color del estado del grupo, al borde de cada fila. */
.pl-item-rail {
  position: absolute;
  left: 0;
  top: 0;
  bottom: 0;
  width: 3px;
  background: var(--border-strong);
}

.pl-group.rail-creado .pl-item-rail { background: var(--status-fill-creado); }
.pl-group.rail-activo .pl-item-rail { background: var(--status-fill-activo); }
.pl-group.rail-iniciado .pl-item-rail { background: var(--status-fill-iniciado); }
.pl-group.rail-en-desarrollo .pl-item-rail { background: var(--status-fill-en-desarrollo); }
.pl-group.rail-entregado .pl-item-rail { background: var(--status-fill-entregado); }
.pl-group.rail-cancelado .pl-item-rail { background: var(--status-fill-cancelado); }

/*
 * El elegido se marca con fondo Y con el tema en negrita, no solo con color:
 * en una lista de veinte, un fondo apenas distinto se pierde — y con el panel
 * en tema oscuro, más.
 */
.pl-item.is-current { background: rgba(111, 129, 37, 0.12); }
.pl-item.is-current .pl-item-topic { color: var(--on-tint-strong); font-weight: 700; }
.pl-item.is-current .pl-item-rail { width: 4px; }

.pl-item-line {
  display: flex;
  align-items: center;
  gap: 0.3rem;
  min-width: 0;
}

.pl-item-line.is-sub { margin-top: 0.1rem; }

.pl-item-type { font-size: 0.72rem; flex: 0 0 auto; }

.pl-item-topic {
  flex: 1;
  min-width: 0;
  font-size: 0.8rem;
  font-weight: 600;
  color: var(--text-main);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.pl-item-lock { font-size: 0.7rem; flex: 0 0 auto; }

.pl-item-client {
  flex: 1;
  min-width: 0;
  font-size: 0.72rem;
  color: var(--text-muted);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.pl-item-overdue { font-size: 0.68rem; flex: 0 0 auto; }
.pl-item-deliveries { font-size: 0.68rem; flex: 0 0 auto; color: var(--text-sub); white-space: nowrap; }
.pl-item-deliveries.is-late { color: var(--accent-rose); font-weight: 700; }

.pl-item-bar {
  flex: 0 0 2.5rem;
  height: 4px;
  border-radius: 9999px;
  background: var(--surface-3);
  overflow: hidden;
}

.pl-item-bar-fill { display: block; height: 100%; border-radius: 9999px; }

.pl-loading,
.pl-empty {
  padding: 1.5rem 0.9rem;
  text-align: center;
  font-size: 0.8rem;
  color: var(--text-muted);
  line-height: 1.5;
}

.pl-empty p { margin: 0 0 0.6rem; }
.pl-empty-hint { font-size: 0.75rem; }
.pl-empty-hint a { color: var(--accent-cyan); }

/* ------------------------------------------------------------ La ficha --- */

.pl-detail { min-width: 0; }

/* ------------------------------------------------------------ Angosto ---- */

@media (max-width: 1200px) {
  .projects-shell { --pl-list-w: 15rem; }
}

/*
 * En pantalla chica no hay sitio para las dos columnas, así que se ve UNA: la
 * lista mientras no haya proyecto elegido, y la ficha cuando lo hay. Es el
 * patrón de siempre del maestro-detalle en el teléfono, y el "← Volver a
 * Proyectos" que la ficha ya tenía es lo que lo cierra — por eso se queda,
 * aunque en el escritorio la lista esté siempre a la vista.
 */
@media (max-width: 900px) {
  .projects-shell { grid-template-columns: minmax(0, 1fr); }

  .pl-list {
    position: static;
    max-height: none;
  }

  .pl-list.is-hidden-mobile,
  .pl-detail.is-hidden-mobile { display: none; }
}

/* --- Correo de los avisos ------------------------------------------------ */

.pv-config {
  margin-bottom: 1.25rem;
  border: 1px solid var(--border-color);
  border-radius: var(--radius-md);
  background: var(--bg-card);
  overflow: hidden;
}

.pv-config-toggle {
  display: flex;
  align-items: center;
  gap: 0.6rem;
  width: 100%;
  padding: 0.6rem 1rem;
  border: none;
  background: var(--bg-card);
  color: var(--text-main);
  font-family: var(--font-body);
  font-size: 0.85rem;
  font-weight: 600;
  text-align: left;
  cursor: pointer;
}

.pv-config-toggle:hover { background: var(--bg-card-hover); }
.pv-config-toggle.is-open { border-bottom: 1px solid var(--border-color); }

/* La dirección guardada se lee sin abrir el panel: es la comprobación que se
   hace más seguido ("¿a dónde está yendo esto?"). */
.pv-config-current {
  flex: 1 1 auto;
  min-width: 0;
  font-weight: 500;
  color: var(--text-muted);
  overflow-wrap: anywhere;
}

.pv-config-caret { flex: 0 0 auto; color: var(--text-muted); font-size: 0.75rem; }

.pv-config-body { padding: 1rem; }

.pv-config-intro {
  font-size: 0.82rem;
  line-height: 1.55;
  color: var(--text-sub);
  margin: 0 0 1rem;
  max-width: 70ch;
}

.pv-config-field { margin-bottom: 0.9rem; max-width: 420px; }
.pv-config-actions { display: flex; flex-wrap: wrap; gap: 0.6rem; }

.pv-config-ok,
.pv-config-error {
  margin: 0.85rem 0 0;
  padding: 0.6rem 0.8rem;
  border-radius: var(--radius-sm);
  font-size: 0.85rem;
  line-height: 1.5;
}

.pv-config-ok { color: var(--accent-emerald); background: rgba(46, 125, 70, 0.08); }
.pv-config-error { color: var(--accent-rose); background: rgba(200, 85, 50, 0.08); }

/* --- Tipo de proyecto ---------------------------------------------------- */

/*
 * El par oliva + azul es el ya validado del panel (los mismos `--viz-1` /
 * `--viz-2` del Reporte General, que pasaron el chequeo de daltonismo en los
 * dos temas). Aun así el color nunca va solo: la píldora lleva el nombre del
 * tipo escrito, porque el oliva y el azul son el mismo color con deuteranopía.
 */
/*
 * Los dos tipos a la vista en el formulario y no en un desplegable: son dos, y
 * de esta elección depende el resto del formulario — con un `<select>` hay que
 * abrirlo para enterarse de que la otra opción existe.
 */
.pv-type-choice { display: flex; flex-wrap: wrap; gap: 0.5rem; }

.pv-type-option {
  display: inline-flex;
  align-items: center;
  gap: 0.4rem;
  flex: 1 1 10rem;
  justify-content: center;
  padding: 0.55rem 0.8rem;
  border-radius: 10px;
  border: 1px solid var(--border-color);
  background: var(--surface-2);
  font-family: var(--font-body);
  font-size: 0.85rem;
  font-weight: 600;
  color: var(--text-sub);
  cursor: pointer;
  transition: border-color 0.15s ease, background 0.15s ease, color 0.15s ease;
}

.pv-type-option:hover { border-color: var(--border-strong); }

/* El elegido se marca con el borde Y con el texto en su tono: solo con el
   fondo teñido, los dos se parecen demasiado en el tema oscuro. */
.pv-type-option.is-on.is-olive {
  border-color: #6F8125;
  background: rgba(111, 129, 37, 0.12);
  color: var(--on-tint-strong);
}
.pv-type-option.is-on.is-blue {
  border-color: #2F6DC0;
  background: rgba(47, 109, 192, 0.12);
  color: #1F4E8C;
}
:root[data-theme="dark"] .pv-type-option.is-on.is-olive { border-color: #7C9A2E; color: #7C9A2E; }
:root[data-theme="dark"] .pv-type-option.is-on.is-blue { border-color: #4A88DA; color: #4A88DA; }

.pv-type-icon { font-size: 1rem; line-height: 1; }

.pv-type-warning {
  margin: 0.4rem 0 0;
  font-size: 0.76rem;
  color: var(--accent-rose);
}

.btn-danger {
  background: rgba(200, 85, 50, 0.12);
  border: 1px solid rgba(200, 85, 50, 0.4);
  color: var(--accent-rose);
  border-radius: 10px;
  padding: 0.6rem 1rem;
  font-size: 0.875rem;
  font-weight: 500;
  cursor: pointer;
  transition: all 0.2s ease;
}

.btn-danger:hover:not(:disabled) { background: rgba(200, 85, 50, 0.2); }
.btn-danger:disabled { opacity: 0.6; cursor: not-allowed; }

.form-hint {
  font-size: 0.75rem;
  color: var(--text-muted);
  line-height: 1.5;
  margin-top: 0.35rem;
}

</style>
