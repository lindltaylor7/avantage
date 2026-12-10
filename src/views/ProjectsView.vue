<template>
  <main class="container-fluid projects-page">
    <header class="pv-header">
      <div class="pv-header-text">
        <h2 class="section-heading"><span>🚀</span> Proyectos</h2>
        <p class="section-subheading pv-subtitle">
          Se generan automáticamente cuando un lead llega al estado "Ganado" en el
          <router-link to="/admin/leads">Funnel de Ventas</router-link>.
        </p>
      </div>
      <div class="pv-header-actions">
        <button class="btn-primary pv-btn" @click="openCreateModal">+ Nuevo Proyecto</button>
        <button class="btn-secondary pv-btn" :disabled="isLoading" @click="fetchProjects">
          {{ isLoading ? 'Cargando…' : '🔄 Actualizar' }}
        </button>
      </div>
    </header>

    <div v-if="loadError" class="info-box pv-alert">
      <h4>⚠️ No se pudo cargar los proyectos</h4>
      <p>{{ loadError }}</p>
    </div>

    <!-- Correo de avisos. Va plegado: se configura una vez y después estorba.
         El encabezado muestra la dirección guardada para comprobarla de un
         vistazo sin abrir nada. Mismo patrón que en Entregables. -->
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
          >{{ settingsTesting ? 'Enviando…' : '📨 Enviar correo de prueba' }}</button>
        </div>

        <p v-if="settingsMessage" class="pv-config-ok">✅ {{ settingsMessage }}</p>
        <p v-if="settingsError" class="pv-config-error">⚠️ {{ settingsError }}</p>
      </div>
    </section>

    <!-- Buscador y filtro por estado. Los contadores cuentan SIEMPRE todo, no lo
         filtrado: si contaran lo visible, filtrar por "Activo" dejaría todos los
         demás en cero y el resumen dejaría de servir como resumen. -->
    <section class="pv-toolbar">
      <label class="pv-search-wrap">
        <span class="pv-search-icon" aria-hidden="true">🔎</span>
        <input
          v-model="search"
          type="search"
          class="pv-search"
          placeholder="Buscar por tema, cliente, correo o carrera…"
        />
        <button v-if="search" type="button" class="pv-search-clear" title="Borrar la búsqueda" @click="search = ''">✕</button>
      </label>

      <div class="pv-status-filters">
        <button
          type="button"
          class="pv-status-chip"
          :class="{ 'is-on': statusFilter === 'all' }"
          @click="statusFilter = 'all'"
        >
          Todos <span class="pv-chip-count">{{ projects.length }}</span>
        </button>
        <button
          v-for="s in STATUSES"
          :key="s"
          type="button"
          class="pv-status-chip"
          :class="{ 'is-on': statusFilter === s, 'is-empty': !countByStatus[s] }"
          @click="statusFilter = statusFilter === s ? 'all' : s"
        >
          <span :class="['status-pill', statusClass(s)]">{{ s }}</span>
          <span class="pv-chip-count">{{ countByStatus[s] || 0 }}</span>
        </button>
      </div>

      <!-- Filtro por tipo, aparte del de estado: son dos preguntas distintas
           sobre el mismo proyecto (en qué va y de qué negocio es) y se cruzan.
           Los contadores cuentan TODO, igual que los de estado. -->
      <div class="pv-status-filters pv-type-filters">
        <button
          type="button"
          class="pv-status-chip"
          :class="{ 'is-on': typeFilter === 'all' }"
          @click="typeFilter = 'all'"
        >
          Todo tipo <span class="pv-chip-count">{{ projects.length }}</span>
        </button>
        <button
          v-for="key in PROJECT_TYPES"
          :key="key"
          type="button"
          class="pv-status-chip"
          :class="{ 'is-on': typeFilter === key, 'is-empty': !countByType[key] }"
          :title="PROJECT_TYPE_META[key].hint"
          @click="typeFilter = typeFilter === key ? 'all' : key"
        >
          <span class="pv-type-pill" :class="`is-${PROJECT_TYPE_META[key].tone}`">
            {{ PROJECT_TYPE_META[key].icon }} {{ PROJECT_TYPE_META[key].short }}
          </span>
          <span class="pv-chip-count">{{ countByType[key] || 0 }}</span>
        </button>
      </div>
    </section>

    <!--
      Agrupar por. Va pegado al tablero y no en la barra de filtros de arriba
      porque no filtra nada: los tres criterios son la misma lista repartida de
      tres maneras, y ninguno esconde un proyecto.
    -->
    <div v-if="visibleProjects.length > 0" class="pv-groupbar">
      <span class="pv-groupbar-label">Agrupar por</span>
      <div class="pv-groupbar-modes" role="group" aria-label="Agrupar los proyectos por">
        <button
          v-for="mode in GROUP_MODES"
          :key="mode.key"
          type="button"
          class="pv-groupbar-mode"
          :class="{ 'is-on': groupMode === mode.key }"
          :aria-pressed="groupMode === mode.key"
          @click="setGroupMode(mode.key)"
        >{{ mode.label }}</button>
      </div>
    </div>

    <div class="glass-panel pv-panel">
      <!--
        El tablero es UNA sola tabla con un `<tbody>` por grupo, y no una tabla
        por grupo: así las columnas quedan alineadas entre grupos sin tener que
        fijarles un ancho a mano, que es lo que hace que seis tablas apiladas se
        vean como seis tablas y no como un tablero.

        Y una sola cabecera pegajosa arriba en vez de repetirla en cada grupo
        (como hace Monday): acá todos los grupos tienen las mismas columnas, así
        que repetirla seis veces es ruido — y la que está arriba se queda a la
        vista al desplazar, que es para lo que servía la repetición.

        Por debajo de 1000 px la tabla se convierte en tarjetas apiladas (ver los
        estilos): cada celda lleva su rótulo en `data-label`, así que en el
        celular se lee "Cliente: …" en vez de una columna sin cabecera.
      -->
      <table v-if="visibleProjects.length > 0" class="projects-table">
        <thead>
          <tr>
            <th class="pv-col-topic">Proyecto</th>
            <th class="pv-col-type">Tipo</th>
            <th class="pv-col-client">Cliente</th>
            <th class="pv-col-study">Nivel / Carrera</th>
            <th class="pv-col-team">Equipo</th>
            <th class="pv-col-status">Estado</th>
            <th class="pv-col-progress">Avance</th>
            <th class="pv-col-deadline">Fecha límite</th>
            <th class="pv-col-actions"><span class="pv-sr-only">Acciones</span></th>
          </tr>
        </thead>

        <tbody v-for="group in groupedProjects" :key="group.key" class="pv-group" :class="group.railClass">
          <!-- Cabecera del grupo: la franja de color, el nombre y el tamaño.
               El conteo va SIEMPRE, también plegado: un grupo cerrado que no
               dice cuántos tiene adentro esconde filas en silencio. -->
          <tr class="pv-group-row">
            <td :colspan="9">
              <button
                type="button"
                class="pv-group-head"
                :class="{ 'is-collapsed': isCollapsed(group) }"
                :aria-expanded="!isCollapsed(group)"
                @click="toggleGroup(group)"
              >
                <span class="pv-group-caret" aria-hidden="true">▾</span>
                <span v-if="group.pillClass" :class="group.pillClass" :title="group.hint">{{ group.pillText }}</span>
                <span v-else class="pv-group-name" :title="group.hint">{{ group.label }}</span>
                <span class="pv-group-count">
                  {{ group.summary.total }} {{ group.summary.total === 1 ? 'proyecto' : 'proyectos' }}
                </span>
                <!-- Lo vencido se dice en la cabecera y no solo dentro de la
                     fila: los grupos se pueden plegar, así que un aviso que
                     solo existe adentro solo lo encuentra quien ya fue a
                     buscarlo (misma razón que la insignia del cierre en
                     Finanzas). -->
                <span v-if="group.summary.vencidos > 0" class="pv-group-overdue">
                  ⚠️ {{ group.summary.vencidos }} con el plazo vencido
                </span>
              </button>
            </td>
          </tr>

          <template v-if="!isCollapsed(group)">
            <tr
              v-for="project in group.items"
              :key="project.id"
              class="pv-row"
              :class="{ 'is-locked': project.is_locked }"
            >
              <!-- Una línea por celda: el tema, el cliente y la carrera se
                   recortan con puntos suspensivos y lo entero queda en el
                   `title`. Es lo que hace que entren el doble de proyectos en
                   la pantalla, que es de lo que se trata un tablero. -->
              <td class="pv-cell-topic" data-label="Proyecto">
                <span class="pv-rail" aria-hidden="true"></span>
                <router-link
                  :to="`/admin/projects/${project.id}`"
                  class="pv-topic-link"
                  :title="`${project.topic} · creado el ${formatDate(project.created_at)}`"
                >{{ project.topic }}</router-link>
                <span
                  v-if="project.is_locked"
                  class="pv-lock"
                  :title="lockedTitle(project)"
                >🔒</span>
              </td>

              <!-- El tipo tiene columna propia y no un icono pegado al tema:
                   cada tipo lleva su tinte para poder barrer una lista larga,
                   pero la PALABRA va siempre escrita — el oliva y el azul son
                   el mismo color con deuteranopía, y un emoji solo obliga a
                   pasar el mouse para saber cuál es cuál. -->
              <td class="pv-cell-type" data-label="Tipo">
                <span
                  class="pv-type-pill"
                  :class="`is-${typeMeta(project).tone}`"
                  :title="typeMeta(project).hint"
                >{{ typeMeta(project).icon }} {{ typeMeta(project).short }}</span>
              </td>

              <!-- El correo y el celular dejaron de ocupar dos renglones
                   propios: viven en el `title` y en la ficha del proyecto, y
                   el buscador los sigue mirando. En una tabla densa el nombre
                   es lo único que identifica al cliente de un vistazo. -->
              <td class="pv-cell-client" data-label="Cliente">
                <span :title="clientTitle(project)">
                  {{ project.client_name || project.client_email || '—' }}
                </span>
              </td>

              <!-- Un proyecto empresarial no tiene nivel ni carrera, y la celda
                   lo dice con todas las letras: el vacío en una columna se lee
                   como un error de carga, no como "acá no corresponde". -->
              <td class="pv-cell-study" data-label="Nivel / Carrera">
                <span
                  v-if="project.academic_level || project.field_of_study"
                  :title="[project.academic_level, project.field_of_study].filter(Boolean).join(' · ')"
                >{{ [project.academic_level, project.field_of_study].filter(Boolean).join(' · ') }}</span>
                <span
                  v-else
                  class="pv-na"
                  :title="requiresAcademicFields(projectTypeOf(project))
                    ? 'Este proyecto académico no tiene nivel ni carrera registrados.'
                    : 'Un proyecto empresarial no tiene nivel académico ni carrera.'"
                >No aplica</span>
              </td>

              <!-- Equipo: el líder primero y con anillo, los colaboradores
                   después. Sin esto había que entrar a cada proyecto para saber
                   de quién era. -->
              <td class="pv-cell-team" data-label="Equipo">
                <div v-if="teamOf(project).length > 0" class="pv-avatars">
                  <span
                    v-for="member in teamOf(project).slice(0, 4)"
                    :key="member.id"
                    class="pv-avatar"
                    :class="{ 'is-leader': member.isLeader }"
                    :style="{ background: avatarColor(member.name) }"
                    :title="member.isLeader ? `${member.name} · líder del proyecto` : member.name"
                  >
                    <!-- Hoy los usuarios no tienen foto; cuando la tengan, basta
                         con que venga `avatar_url` y esta imagen la usa. -->
                    <img v-if="member.avatar_url" :src="member.avatar_url" :alt="member.name" />
                    <template v-else>{{ initials(member.name) }}</template>
                    <span v-if="member.isLeader" class="pv-avatar-crown" aria-hidden="true">★</span>
                  </span>
                  <span
                    v-if="teamOf(project).length > 4"
                    class="pv-avatar is-more"
                    :title="teamOf(project).slice(4).map((m) => m.name).join(', ')"
                  >+{{ teamOf(project).length - 4 }}</span>
                </div>
                <span v-else class="pv-unassigned" title="Este proyecto no tiene líder ni colaboradores">
                  <span class="pv-avatar is-empty">?</span>
                </span>
              </td>

              <!-- La celda ENTERA se tiñe del color del estado, como en un
                   tablero: es la columna que se barre de un vistazo y una
                   píldora chica dentro de una celda blanca obliga a leerla fila
                   por fila. El nombre del estado va siempre escrito adentro.
                   Sigue siendo un `<select>` —el estado se cambia desde acá— y
                   el bloqueado no, porque Finanzas todavía no verificó el pago. -->
              <td
                class="pv-cell-status"
                :class="statusClass(project.status)"
                data-label="Estado"
              >
                <select
                  v-if="!project.is_locked"
                  :value="project.status"
                  class="pv-status-select"
                  :title="projectStatusHint(project.status)"
                  @change="updateStatus(project, $event.target.value)"
                >
                  <option v-for="s in STATUSES" :key="s" :value="s">{{ s }}</option>
                </select>
                <span v-else class="pv-status-locked" :title="lockedTitle(project)">
                  🔒 {{ project.status }}
                </span>
              </td>

              <td class="pv-cell-progress" data-label="Avance">
                <!-- La barra y el número van dentro de un envoltorio y no
                     sueltos en la celda: un `display: flex` sobre el `<td>` lo
                     saca del layout de tabla y se lleva por delante los anchos
                     de columna. -->
                <div class="pv-progress">
                  <span
                    class="pv-bar"
                    :title="`${project.completed_tasks || 0} de ${project.total_tasks || 0} tareas completadas`"
                  >
                    <span
                      class="pv-bar-fill"
                      :style="{ width: (project.progress_percentage || 0) + '%', background: progressColor(project.progress_percentage) }"
                    ></span>
                  </span>
                  <span class="pv-bar-value">{{ project.progress_percentage || 0 }}%</span>
                </div>
              </td>

              <td class="pv-cell-deadline" data-label="Fecha límite">
                <span
                  v-if="project.deadline"
                  class="pv-date"
                  :class="{ 'is-overdue': isOverdue(project) }"
                  :title="isOverdue(project) ? 'El plazo ya pasó' : 'Fecha límite del proyecto'"
                >
                  <template v-if="isOverdue(project)">⚠️ </template>{{ formatDate(project.deadline) }}
                </span>
                <span v-else class="pv-na" title="Este proyecto no tiene fecha límite">Sin fecha</span>
              </td>

              <td class="pv-cell-actions" data-label="">
                <button class="pv-row-edit" title="Editar o eliminar el proyecto" @click="openEditModal(project)">✏️</button>
              </td>
            </tr>

            <!-- Totales del grupo. Son las tres cifras que no se pueden leer
                 mirando las filas: cuánta gente distinta trabaja ahí, cuánto
                 avanza en promedio y cuántos plazos ya se pasaron. -->
            <tr class="pv-sum-row">
              <td class="pv-cell-topic">
                <span class="pv-rail" aria-hidden="true"></span>
                <span class="pv-sum-label">
                  Σ {{ group.summary.total }}<template v-if="!group.single"> en {{ group.label }}</template>
                </span>
              </td>
              <td></td>
              <td></td>
              <td></td>
              <td class="pv-cell-team">
                <span class="pv-sum-value" :title="'Personas distintas que trabajan estos proyectos'">
                  {{ group.summary.personas }} {{ group.summary.personas === 1 ? 'persona' : 'personas' }}
                </span>
              </td>
              <td></td>
              <td class="pv-cell-progress">
                <div class="pv-progress">
                  <span class="pv-bar" title="Avance medio del grupo, un proyecto un voto">
                    <span class="pv-bar-fill" :style="{ width: group.summary.avance + '%', background: progressColor(group.summary.avance) }"></span>
                  </span>
                  <span class="pv-bar-value">{{ group.summary.avance }}%</span>
                </div>
              </td>
              <td class="pv-cell-deadline">
                <span v-if="group.summary.vencidos > 0" class="pv-sum-value is-overdue">
                  {{ group.summary.vencidos }} vencidos
                </span>
                <span v-else-if="group.summary.sinFecha === group.summary.total" class="pv-sum-value">Sin fechas</span>
                <span v-else class="pv-sum-value">Al día</span>
              </td>
              <td></td>
            </tr>
          </template>
        </tbody>
      </table>

      <AppLoader
        v-else-if="isLoading"
        variant="table"
        icon="🚀"
        title="Cargando proyectos…"
        subtitle="Consultando avances, tareas, plazos y equipos asignados."
      />

      <!-- Dos vacíos distintos: "no hay nada" y "no hay nada que coincida".
           Mostrar el mismo mensaje en los dos casos hace creer que se borraron
           los proyectos. -->
      <div v-else-if="projects.length > 0" class="pv-no-results">
        <p>Ningún proyecto coincide con lo que estás buscando.</p>
        <button class="btn-secondary pv-btn" @click="clearFilters">✕ Quitar filtros</button>
      </div>

      <div v-else class="projects-empty-card">
        <div class="empty-state-visual">
          <img src="/images/empty_projects_state.jpg" alt="Proyectos y Avances" class="empty-state-photo" />
        </div>
        <h4 class="projects-empty-title">Aún no hay proyectos registrados</h4>
        <p class="projects-empty-desc">
          Los proyectos se generan automáticamente cuando un prospecto llega al estado "Ganado" en el funnel comercial, o puedes crearlo manualmente.
        </p>
        <button class="btn-primary pv-btn" @click="openCreateModal">+ Registrar Primer Proyecto</button>
      </div>
    </div>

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
import { ref, reactive, computed, onMounted } from 'vue';
import { apiFetch } from '../apiClient.js';
import { careerGroupsWith, DEFAULT_CAREER } from '../data/careers.js';
import { avatarColor, initials } from '../avatars.js';
import {
  DEFAULT_PROJECT_TYPE,
  PROJECT_TYPES,
  PROJECT_TYPE_META,
  projectTypeOf,
  requiresAcademicFields
} from '../projectType.js';
import {
  PROJECT_STATUSES,
  projectStatusClass,
  projectStatusHint,
  projectStatusKey,
  projectStatusOrder
} from '../projectStatus.js';
import AppLoader from '../components/AppLoader.vue';

// El catálogo vive en `projectStatus.js`: lo comparten esta pantalla y la ficha
// del proyecto, y estaba escrito en las dos.
const STATUSES = PROJECT_STATUSES;

const ACADEMIC_LEVELS = ['Pregrado (Bachiller/Título)', 'Posgrado (Maestría)', 'Posgrado (Doctorado)'];


const projects = ref([]);
const isLoading = ref(false);
const loadError = ref('');
const search = ref('');
const statusFilter = ref('all');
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
    if (statusFilter.value !== 'all' && project.status !== statusFilter.value) return false;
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
  statusFilter.value = 'all';
  typeFilter.value = 'all';
}

// --------------------------------------------------------------- AGRUPACIÓN

/*
 * La tabla se lee agrupada, como un tablero: cada grupo lleva su franja de
 * color, su nombre, cuántos proyectos tiene y una fila de totales al pie.
 *
 * Una lista plana de proyectos no contesta la pregunta con la que se entra a
 * esta pantalla —"¿qué está trabado y qué está por entregarse?"—: obliga a
 * recorrer la columna Estado fila por fila. Agrupada, el tamaño de cada grupo
 * ES la respuesta, y el pie dice de cada uno cuánto avanza y cuántos están
 * vencidos sin tener que sumar a mano.
 *
 * Los tres criterios son los tres repartos con los que se mira un proyecto: en
 * qué va (estado), de qué negocio es (tipo) y quién lo lleva (líder). "Sin
 * agrupar" queda porque para buscar uno concreto una lista corrida es mejor
 * que seis grupos.
 */
const GROUP_MODES = [
  { key: 'status', label: 'Estado' },
  { key: 'type', label: 'Tipo' },
  { key: 'leader', label: 'Líder' },
  { key: 'none', label: 'Sin agrupar' }
];

const GROUP_STORAGE_KEY = 'proyectos.agruparPor';
const COLLAPSED_STORAGE_KEY = 'proyectos.gruposPlegados';

/*
 * El criterio elegido y los grupos plegados se recuerdan entre visitas, igual
 * que la vista de Entregables y la del Setter Funnel: son dos maneras de mirar
 * lo mismo, no un recorte que esconda filas. Plegar un grupo tampoco esconde
 * nada en silencio — su cabecera sigue a la vista con el conteo adentro, que
 * es justo lo que le falta al interruptor de "no concretados" de Finanzas y
 * por lo que aquel NO se recuerda.
 *
 * Entre `try` porque en una ventana privada el acceso lanza.
 */
function readStored(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    return raw === null ? fallback : raw;
  } catch {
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

/* Un criterio guardado que ya no existe (o basura) vuelve al de fábrica en vez
   de dejar el tablero sin agrupar sin que nadie lo haya pedido. */
const storedMode = readStored(GROUP_STORAGE_KEY, 'status');
const groupMode = ref(GROUP_MODES.some((m) => m.key === storedMode) ? storedMode : 'status');

/*
 * Lo plegado se guarda como JSON y no como una cadena con separador: las claves
 * de grupo llevan adentro el nombre del líder o del estado, y cualquier
 * carácter que se elija como separador puede aparecer en uno de ellos. Un JSON
 * roto o de otra forma se descarta entero —se vuelve a "nada plegado", que es
 * el estado seguro— en vez de dejar medio tablero plegado por claves basura.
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

function setGroupMode(key) {
  groupMode.value = key;
  writeStored(GROUP_STORAGE_KEY, key);
}

function isCollapsed(group) {
  return collapsedGroups.value.has(`${groupMode.value}:${group.key}`);
}

function toggleGroup(group) {
  // Se reemplaza el Set en vez de mutarlo: Vue no reacciona a `.add()` sobre
  // un Set dentro de un ref.
  const next = new Set(collapsedGroups.value);
  const id = `${groupMode.value}:${group.key}`;
  if (next.has(id)) next.delete(id);
  else next.add(id);
  collapsedGroups.value = next;
  writeStored(COLLAPSED_STORAGE_KEY, JSON.stringify([...next]));
}

/**
 * A qué grupo pertenece un proyecto, según el criterio elegido.
 *
 * Cada grupo trae ya armada su **píldora** (la clase y el texto) en vez de que
 * la cabecera resuelva con tres `v-if` cuál de los tres vocabularios usar: el
 * estado y el tipo tienen su propia píldora en el panel y se tienen que ver
 * igual acá que en la fila, y el líder no tiene ninguna — ahí el nombre va
 * suelto, que es lo correcto: una píldora de color alrededor del nombre de una
 * persona inventa una categoría que no existe.
 */
function groupOf(project) {
  if (groupMode.value === 'type') {
    const meta = typeMeta(project);
    return {
      key: projectTypeOf(project),
      label: meta.label,
      hint: meta.hint,
      pillClass: `pv-type-pill is-${meta.tone}`,
      pillText: `${meta.icon} ${meta.label}`
    };
  }

  if (groupMode.value === 'leader') {
    /*
     * Sin líder es un grupo con nombre propio y no un hueco: "¿qué proyecto no
     * tiene a nadie a cargo?" es justamente la pregunta que se viene a hacer
     * acá, y repartirlo entre los demás o esconderlo la deja sin respuesta.
     */
    return project.leader_id
      ? { key: `u${project.leader_id}`, label: project.leader_name || 'Sin nombre', hint: '' }
      : {
          key: 'sin-lider',
          label: 'Sin líder asignado',
          hint: 'Nadie está a cargo de estos proyectos.'
        };
  }

  const status = project.status;
  return {
    key: status,
    label: status,
    hint: projectStatusHint(status),
    pillClass: `status-pill ${statusClass(status)}`,
    pillText: status,
    // La franja de color del grupo. Va aparte de la clase de la píldora porque
    // esa pinta fondo y texto, y puesta sobre el `<tbody>` teñiría el grupo
    // entero en vez de su borde.
    railClass: `rail-${projectStatusKey(status)}`
  };
}

/**
 * Qué dice la fila de totales de cada grupo.
 *
 * Son las tres cifras que no se pueden leer mirando las filas: cuánta gente
 * distinta trabaja ahí, cuánto avanza el grupo en promedio y cuántos plazos ya
 * se pasaron. El promedio es **simple** y no ponderado por tareas: un proyecto
 * es un proyecto, y ponderar haría que el que tiene cuarenta tareas tapara a
 * los otros cinco.
 */
function summarise(items) {
  const personas = new Set();
  let avance = 0;
  let vencidos = 0;
  let sinFecha = 0;

  for (const project of items) {
    for (const member of teamOf(project)) personas.add(member.id);
    avance += Number(project.progress_percentage) || 0;
    if (isOverdue(project)) vencidos += 1;
    if (!project.deadline) sinFecha += 1;
  }

  return {
    total: items.length,
    personas: personas.size,
    avance: items.length ? Math.round(avance / items.length) : 0,
    vencidos,
    sinFecha
  };
}

/**
 * Los grupos que dibuja el tablero, ya ordenados y con su resumen.
 *
 * Se arman sobre `visibleProjects`, no sobre la lista cruda: lo que el buscador
 * y los filtros dejaron fuera tampoco cuenta en el resumen del grupo — el
 * número que se ve arriba del grupo y las filas que tiene debajo tienen que ser
 * lo mismo, que es la misma regla por la que el borrado de una columna del
 * funnel filtra sobre lo que el tablero DIBUJA.
 *
 * El orden de los grupos de estado es el del camino del proyecto
 * (`projectStatusOrder`) y no el alfabético: "Cancelado" antes que "Creado" no
 * significa nada. Los demás criterios ordenan por tamaño, que es lo que pone
 * arriba al que tiene más trabajo, y desempatan por nombre para que dos
 * lecturas seguidas no cambien el orden.
 */
const groupedProjects = computed(() => {
  const items = visibleProjects.value;
  if (groupMode.value === 'none') {
    return [{ key: 'all', label: 'Todos los proyectos', single: true, items, summary: summarise(items) }];
  }

  const map = new Map();
  for (const project of items) {
    const group = groupOf(project);
    if (!map.has(group.key)) map.set(group.key, { ...group, items: [] });
    map.get(group.key).items.push(project);
  }

  const groups = [...map.values()].map((group) => ({ ...group, summary: summarise(group.items) }));

  if (groupMode.value === 'status') {
    groups.sort((a, b) => projectStatusOrder(a.key) - projectStatusOrder(b.key));
  } else {
    groups.sort((a, b) => b.items.length - a.items.length || a.label.localeCompare(b.label, 'es'));
  }
  return groups;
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

/** Cuántos proyectos hay de cada tipo. Cuenta TODO, igual que los de estado. */
const countByType = computed(() => {
  const counts = {};
  for (const key of PROJECT_TYPES) counts[key] = 0;
  for (const project of projects.value) counts[projectTypeOf(project)] += 1;
  return counts;
});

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

// ------------------------------------------------------------------- EQUIPO

/**
 * Quién trabaja el proyecto, en el orden en que se mira: el líder primero.
 *
 * Si además está como colaborador no se repite — en la tabla saldrían dos
 * círculos iguales y parecería que son dos personas.
 */
function teamOf(project) {
  const members = [];
  if (project.leader_id) {
    members.push({
      id: project.leader_id,
      name: project.leader_name || 'Sin nombre',
      avatar_url: project.leader_avatar_url || null,
      isLeader: true
    });
  }
  for (const collaborator of project.collaborators || []) {
    if (Number(collaborator.id) === Number(project.leader_id)) continue;
    members.push({ ...collaborator, isLeader: false });
  }
  return members;
}

/* Las iniciales y el color del círculo salen de `src/avatars.js`: los mismos
   que usan las tarjetas de los dos tableros de leads, para que una persona se
   vea igual en todo el panel. */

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

const countByStatus = computed(() => {
  const counts = {};
  for (const project of projects.value) {
    counts[project.status] = (counts[project.status] || 0) + 1;
  }
  return counts;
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

async function updateStatus(project, newStatus) {
  const previousStatus = project.status;
  project.status = newStatus;
  try {
    const response = await apiFetch(`/api/projects/${project.id}/status`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status: newStatus })
    });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || 'Error al actualizar el proyecto.');
    project.status = data.project.status;
  } catch (err) {
    project.status = previousStatus;
    alert('No se pudo actualizar el proyecto: ' + err.message);
  }
}

const statusClass = projectStatusClass;

/*
 * Todo lo del cliente en una línea de `title`: el correo y el celular dejaron
 * de tener renglón propio para que la fila entre en una línea, pero no se
 * pueden perder — son con lo que se le escribe o se le llama. Siguen en la
 * ficha del proyecto y el buscador los sigue mirando.
 */
function clientTitle(project) {
  return [project.client_name, project.client_email, project.client_phone]
    .filter(Boolean)
    .join(' · ') || 'Este proyecto no tiene datos del cliente.';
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

    projects.value = projects.value.filter((p) => p.id !== editing.value.id);
    closeEditModal();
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
.projects-page {
  padding: var(--page-py) var(--page-px) var(--page-pb);
  width: 100%;
  box-sizing: border-box;
}

.pv-sr-only {
  position: absolute;
  width: 1px;
  height: 1px;
  overflow: hidden;
  clip: rect(0 0 0 0);
  white-space: nowrap;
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

/* --- Encabezado y barra de herramientas --------------------------------- */

.pv-header {
  display: flex;
  justify-content: space-between;
  align-items: flex-end;
  flex-wrap: wrap;
  gap: 1rem;
  margin-bottom: 1.25rem;
}

.pv-header-text { flex: 1 1 320px; }
.pv-subtitle { margin-bottom: 0; }
.pv-subtitle a { color: var(--accent-cyan); }
.pv-header-actions { display: flex; gap: 0.6rem; flex-wrap: wrap; }
.pv-btn { width: auto; padding: 0 1.25rem; white-space: nowrap; }

.pv-alert { border-color: rgba(200, 85, 50, 0.4); margin-bottom: 1.25rem; }
.pv-alert h4 { color: var(--accent-rose); }

.pv-toolbar {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 0.75rem 1rem;
  margin-bottom: 1.25rem;
}

.pv-search-wrap {
  position: relative;
  display: flex;
  align-items: center;
  flex: 1 1 260px;
  min-width: 0;
}

.pv-search-icon { position: absolute; left: 0.75rem; font-size: 0.9rem; pointer-events: none; }

.pv-search {
  width: 100%;
  padding: 0.55rem 2.4rem;
  border-radius: var(--radius-md);
  border: 1px solid var(--border-color);
  background: var(--bg-card);
  color: var(--text-main);
  font-family: var(--font-body);
  font-size: 0.85rem;
}

.pv-search:focus { outline: none; border-color: var(--primary); box-shadow: 0 0 0 3px var(--border-glow); }

.pv-search-clear {
  position: absolute;
  right: 0.45rem;
  width: 26px;
  height: 26px;
  border: none;
  border-radius: 50%;
  background: var(--surface-2);
  color: var(--text-sub);
  font-size: 0.75rem;
  cursor: pointer;
}

.pv-status-filters { display: flex; flex-wrap: wrap; gap: 0.45rem; }

/* Los contadores de estado ahora filtran. Antes solo informaban y la tabla
   había que recorrerla a ojo para encontrar los de un estado. */
.pv-status-chip {
  display: inline-flex;
  align-items: center;
  gap: 0.45rem;
  padding: 0.3rem 0.7rem;
  border-radius: 9999px;
  border: 1px solid var(--border-color);
  background: var(--surface-2);
  font-family: var(--font-body);
  font-size: 0.8rem;
  color: var(--text-sub);
  cursor: pointer;
  transition: border-color 0.15s ease, background 0.15s ease;
}

.pv-status-chip:hover { border-color: var(--border-strong); }
.pv-status-chip.is-on { border-color: var(--primary); background: rgba(111, 129, 37, 0.1); }
.pv-status-chip.is-empty { opacity: 0.55; }
.pv-chip-count { font-weight: 700; color: var(--text-main); }

/* --- Barra de agrupación -------------------------------------------------- */

.pv-groupbar {
  display: flex;
  align-items: center;
  gap: 0.6rem;
  margin: 0 0 0.45rem;
  flex-wrap: wrap;
}

.pv-groupbar-label {
  font-size: 0.72rem;
  font-weight: 600;
  text-transform: uppercase;
  letter-spacing: 0.04em;
  color: var(--text-muted);
}

.pv-groupbar-modes {
  display: inline-flex;
  border: 1px solid var(--border-color);
  border-radius: var(--radius-sm);
  overflow: hidden;
  background: var(--bg-card);
}

.pv-groupbar-mode {
  border: none;
  background: transparent;
  padding: 0.28rem 0.7rem;
  font-family: var(--font-body);
  font-size: 0.76rem;
  font-weight: 600;
  color: var(--text-muted);
  cursor: pointer;
  transition: background 0.15s ease, color 0.15s ease;
}

.pv-groupbar-mode + .pv-groupbar-mode { border-left: 1px solid var(--border-color); }
.pv-groupbar-mode:hover { background: var(--surface-1); color: var(--text-sub); }

/*
 * El elegido va con el tinte del primario y el texto en `--on-tint-strong`, que
 * es el token hecho para leerse encima de ese tinte — el mismo recurso que usan
 * las píldoras de filtro de esta misma pantalla. En blanco sobre el primario
 * sólido no se puede: en el tema oscuro el primario se aclara (#9EBA4B) y el
 * texto blanco encima no llega ni a 2:1.
 */
.pv-groupbar-mode.is-on {
  background: rgba(111, 129, 37, 0.14);
  color: var(--on-tint-strong);
}

/* --- Tablero -------------------------------------------------------------- */

.pv-panel { padding: 0; overflow-x: auto; }

/*
 * La tabla densa: filas de UNA línea, con las columnas separadas por una línea
 * vertical. La separación vertical es lo que convierte una lista en una grilla
 * —sin ella, dos celdas cortas seguidas se leen como un solo texto— y es lo que
 * permite bajar el alto de fila sin que la lectura se enrede.
 *
 * `table-layout: fixed` es lo que hace que los anchos los mande el `<th>` y no
 * el contenido: sin esto un tema largo se come la mitad de la tabla y las
 * columnas bailan al filtrar, que es justo lo que hace que un tablero no se
 * vea como un tablero.
 */
.projects-table {
  width: 100%;
  /* Por debajo de esto el tablero se desplaza de lado en vez de aplastarse: la
     píldora del tipo y la del estado tienen un ancho mínimo real, y apretarlas
     deja texto cortado que no dice nada. Más abajo de 1000 px ya no hay tabla
     sino tarjetas, así que este mínimo solo manda en el tramo intermedio. */
  min-width: 1180px;
  border-collapse: collapse;
  table-layout: fixed;
  font-size: 0.8rem;
}

/*
 * Los nueve anchos son porcentajes y suman 100. Mezclarlos con `rem` parece
 * más preciso y hace lo contrario: con `table-layout: fixed`, si lo fijo más
 * lo porcentual se pasa del ancho de la tabla, el navegador reparte el
 * sobrante a su criterio y las columnas terminan donde ninguno de los dos
 * números decía.
 */
.pv-col-topic { width: 21%; }
.pv-col-type { width: 10%; }
.pv-col-client { width: 14%; }
.pv-col-study { width: 15%; }
.pv-col-team { width: 7%; }
.pv-col-status { width: 12%; }
.pv-col-progress { width: 10%; }
.pv-col-deadline { width: 8%; }
.pv-col-actions { width: 3%; }

.projects-table th {
  text-align: left;
  color: var(--text-muted);
  font-weight: 600;
  font-size: 0.68rem;
  text-transform: uppercase;
  letter-spacing: 0.04em;
  padding: 0.45rem 0.6rem;
  border-bottom: 1px solid var(--border-color);
  /* La cabecera se queda a la vista al desplazar una lista larga: sin esto, a
     partir de la fila diez ya no se sabe qué columna es cuál. Es UNA sola y no
     una por grupo, porque todos los grupos tienen las mismas columnas. */
  position: sticky;
  top: 0;
  background: var(--bg-card-solid);
  z-index: 2;
}

.projects-table th + th { border-left: 1px solid var(--border-color); }

.projects-table td {
  padding: 0;
  height: 2.3rem;
  border-bottom: 1px solid var(--border-color);
  vertical-align: middle;
}

/*
 * El color del texto lo pone la FILA y no la celda, y no es un detalle de
 * estilo: la celda de estado se pinta con `.status-*`, que es una clase de
 * 0,1,0, y `.projects-table td` es 0,1,1 — puesto en la celda le ganaba a la
 * paleta y el estado quedaba con texto gris oscuro sobre su relleno oscuro,
 * ilegible justo en la columna que esto vino a hacer legible. Heredado desde
 * la fila, cualquier color que la celda declare por su cuenta manda.
 */
.pv-row { color: var(--text-sub); }
.pv-row td { padding: 0 0.6rem; }
.pv-row td + td { border-left: 1px solid var(--border-color); }
.pv-row { transition: background 0.12s ease; }
.pv-row:hover { background: var(--surface-1); }

/* Una línea por celda. Lo entero vive en el `title`. */
.pv-cell-topic,
.pv-cell-client,
.pv-cell-study,
.pv-cell-type {
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

/* --- Cabecera de grupo ---------------------------------------------------- */

/*
 * La franja de color del grupo y su cabecera. El bloque entero es un `<button>`
 * para que plegar funcione con el teclado y no solo con el mouse.
 */
.pv-group-row td {
  padding: 0;
  border-bottom: 1px solid var(--border-color);
  background: var(--surface-1);
}

.pv-group + .pv-group .pv-group-row td { border-top: 1px solid var(--border-color); }

.pv-group-head {
  display: flex;
  align-items: center;
  gap: 0.55rem;
  width: 100%;
  padding: 0.4rem 0.6rem;
  border: none;
  background: transparent;
  font-family: var(--font-body);
  text-align: left;
  cursor: pointer;
}

.pv-group-head:hover { background: var(--surface-2); }

.pv-group-caret {
  color: var(--text-muted);
  font-size: 0.7rem;
  transition: transform 0.15s ease;
}

.pv-group-head.is-collapsed .pv-group-caret { transform: rotate(-90deg); }

.pv-group-name {
  font-size: 0.8rem;
  font-weight: 700;
  color: var(--text-main);
}

.pv-group-count {
  font-size: 0.72rem;
  color: var(--text-muted);
}

.pv-group-overdue {
  font-size: 0.72rem;
  font-weight: 600;
  color: var(--accent-rose);
}

/*
 * La franja de color al borde izquierdo de cada fila del grupo. Es lo que hace
 * que un grupo se lea como un bloque y no como filas sueltas, y por eso va
 * también en la fila de totales: sin ella, el pie parece de la tabla y no del
 * grupo.
 *
 * Es un elemento y no un `border-left` de la celda porque la celda ya usa su
 * borde para la grilla vertical, y porque así la franja llega de arriba a abajo
 * de la fila sin que el `padding` le deje muescas.
 */
.pv-cell-topic { position: relative; }

.pv-rail {
  position: absolute;
  left: 0;
  top: 0;
  bottom: 0;
  width: 3px;
  background: var(--border-strong);
}

/*
 * El color de la franja sale del estado del grupo cuando se agrupa por estado;
 * agrupado por tipo o por líder queda neutra, porque ahí el color no
 * significaría nada.
 *
 * Lo decide una clase que pone el `<tbody>` y NO un `:has()` sobre la píldora:
 * con `:has()`, un grupo por líder se teñía del estado de cualquiera de sus
 * filas —todas las filas llevan una clase `status-*` en su celda de estado— y
 * el color habría dicho algo que el grupo no dice. El hex sale del token de
 * `style.css`, que es donde vive la paleta.
 */
.pv-group.rail-creado .pv-rail { background: var(--status-fill-creado); }
.pv-group.rail-activo .pv-rail { background: var(--status-fill-activo); }
.pv-group.rail-iniciado .pv-rail { background: var(--status-fill-iniciado); }
.pv-group.rail-en-desarrollo .pv-rail { background: var(--status-fill-en-desarrollo); }
.pv-group.rail-entregado .pv-rail { background: var(--status-fill-entregado); }
.pv-group.rail-cancelado .pv-rail { background: var(--status-fill-cancelado); }

/* --- Celdas --------------------------------------------------------------- */

/* Gana con especificidad y no con `!important`: `.pv-row td` ya trae su propio
   padding, y un `!important` acá obligaría a otro en cada ajuste posterior. */
.pv-row td.pv-cell-topic,
.pv-sum-row td.pv-cell-topic { padding-left: 1rem; }

.pv-topic-link {
  color: var(--text-main);
  text-decoration: none;
  font-weight: 600;
}

.pv-topic-link:hover { color: var(--accent-cyan); text-decoration: underline; }

.pv-lock { margin-left: 0.3rem; cursor: help; }

/*
 * Esperando el visto bueno de Finanzas. La fila se tiñe de ámbar y el tema se
 * apaga, que es lo que distingue "no se puede gestionar" de "no se ha hecho
 * nada" — y el 🔒 va igual al lado del tema, porque el tinte solo no dice qué
 * está esperando y con cualquier daltonismo es apenas un gris.
 */
.pv-row.is-locked { background: rgba(222, 117, 75, 0.07); }
.pv-row.is-locked .pv-topic-link { color: var(--text-sub); }

.pv-na { color: var(--text-muted); font-style: italic; }

/*
 * La celda de estado va rellena de color con el nombre escrito encima: es la
 * columna que se barre de un vistazo, y una píldora chica dentro de una celda
 * blanca obliga a leer fila por fila. El `<select>` se queda transparente para
 * que el color lo ponga la celda y el estado se siga pudiendo cambiar desde
 * acá, que es lo que hacía antes.
 */
.pv-row td.pv-cell-status { padding: 0; text-align: center; }

.pv-status-select,
.pv-status-locked {
  display: block;
  width: 100%;
  height: 2.3rem;
  border: none;
  background: transparent;
  color: inherit;
  font-family: var(--font-body);
  font-size: 0.74rem;
  font-weight: 700;
  text-align: center;
  text-align-last: center;
  letter-spacing: 0.01em;
}

.pv-status-select { cursor: pointer; appearance: none; }
.pv-status-select:hover { filter: brightness(1.06); }
/* El foco tiene que verse sobre cualquiera de los seis rellenos: un contorno
   del color del panel desaparecería sobre el oliva o sobre el rojo. */
.pv-status-select:focus-visible { outline: 2px solid var(--text-main); outline-offset: -3px; }

.pv-status-locked { display: flex; align-items: center; justify-content: center; cursor: help; }

/* El desplegable se abre con los colores del sistema, no con los de la celda:
   en una lista de opciones, seis rellenos de color se leen peor que seis
   líneas de texto. */
.pv-status-select option {
  background: var(--bg-card-solid);
  color: var(--text-main);
  font-weight: 500;
}

.pv-progress { display: flex; align-items: center; gap: 0.4rem; }

.pv-bar {
  flex: 1;
  height: 6px;
  border-radius: 9999px;
  background: var(--surface-3);
  overflow: hidden;
}

.pv-bar-fill { display: block; height: 100%; border-radius: 9999px; }

.pv-bar-value {
  font-family: var(--font-mono);
  font-variant-numeric: tabular-nums;
  font-size: 0.72rem;
  color: var(--text-muted);
  min-width: 2.4rem;
  text-align: right;
}

.pv-date {
  font-family: var(--font-mono);
  font-variant-numeric: tabular-nums;
  font-size: 0.74rem;
  white-space: nowrap;
}

/* El vencido lleva el icono Y el color: el rojo y el gris son el mismo color
   con deuteranopía, y de esta marca depende a qué proyecto se corre. */
.pv-date.is-overdue { color: var(--accent-rose); font-weight: 700; }

.pv-cell-actions { text-align: center; }

.pv-row-edit {
  border: 1px solid transparent;
  background: transparent;
  border-radius: var(--radius-sm);
  padding: 0.15rem 0.35rem;
  font-size: 0.85rem;
  cursor: pointer;
  opacity: 0;
  transition: opacity 0.12s ease, border-color 0.12s ease;
}

/* El lápiz aparece al pasar por encima de la fila, como en un tablero: con
   ochenta filas, ochenta botones a la vista son ochenta manchas. Se queda
   visible al enfocarlo con el teclado, que es lo que impide que desaparezca
   para quien no usa el mouse. */
.pv-row:hover .pv-row-edit,
.pv-row-edit:focus-visible { opacity: 1; border-color: var(--border-color); }

/* --- Totales del grupo ---------------------------------------------------- */

.pv-sum-row td {
  background: var(--surface-1);
  padding: 0 0.6rem;
  height: 1.9rem;
  border-bottom: 1px solid var(--border-color);
}

.pv-sum-row td + td { border-left: 1px solid var(--border-color); }

.pv-sum-label {
  font-size: 0.72rem;
  font-weight: 700;
  color: var(--text-muted);
}

.pv-sum-value {
  font-size: 0.72rem;
  color: var(--text-muted);
}

.pv-sum-value.is-overdue { color: var(--accent-rose); font-weight: 700; }

/* --- Tipo de proyecto ---------------------------------------------------- */

/*
 * El par oliva + azul es el ya validado del panel (los mismos `--viz-1` /
 * `--viz-2` del Reporte General, que pasaron el chequeo de daltonismo en los
 * dos temas). Aun así el color nunca va solo: la píldora lleva el nombre del
 * tipo escrito, porque el oliva y el azul son el mismo color con deuteranopía.
 */
.pv-type-pill {
  display: inline-flex;
  align-items: center;
  gap: 0.25rem;
  padding: 0.12rem 0.5rem;
  border-radius: 9999px;
  font-size: 0.68rem;
  font-weight: 700;
  letter-spacing: 0.02em;
  white-space: nowrap;
  line-height: 1.5;
}

.pv-type-pill.is-olive {
  background: rgba(111, 129, 37, 0.12);
  color: var(--on-tint-strong);
  border: 1px solid rgba(111, 129, 37, 0.32);
}
.pv-type-pill.is-blue {
  background: rgba(47, 109, 192, 0.12);
  color: #1F4E8C;
  border: 1px solid rgba(47, 109, 192, 0.32);
}
:root[data-theme="dark"] .pv-type-pill.is-olive { color: #7C9A2E; }
:root[data-theme="dark"] .pv-type-pill.is-blue { color: #4A88DA; }

.pv-type-filters { margin-top: 0.4rem; }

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

/* "No aplica" escrito, en punteado: una celda vacía se lee como un error de
   carga y no como "acá no corresponde". Misma regla que el "Sin motivo" de la
   tarjeta de un lead perdido. */
.pv-na {
  font-size: 0.78rem;
  color: var(--text-muted);
  border-bottom: 1px dotted var(--border-strong);
  cursor: help;
}

/* --- Equipo: círculos ---------------------------------------------------- */

/* Los círculos se superponen un poco: así cuatro personas ocupan lo que
   ocuparían dos y la columna no empuja al resto de la tabla. */
.pv-avatars { display: flex; align-items: center; }
.pv-avatars > * + * { margin-left: -0.4rem; }

.pv-avatar {
  position: relative;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  /* 26 px y no 32: la fila del tablero mide 2.3rem, y un círculo de 32 con su
     estrella asomando por arriba se sale del renglón y pisa la fila de encima. */
  width: 26px;
  height: 26px;
  flex: 0 0 auto;
  border-radius: 50%;
  border: 2px solid var(--bg-card);
  background: var(--surface-4);
  color: #FFFFFF;
  font-size: 0.64rem;
  font-weight: 700;
  letter-spacing: 0.02em;
  overflow: visible;
  cursor: default;
}

.pv-avatar img {
  width: 100%;
  height: 100%;
  border-radius: 50%;
  object-fit: cover;
}

/* El líder se distingue sin leer nada: anillo propio y una estrella. */
.pv-avatar.is-leader { box-shadow: 0 0 0 2px var(--primary); z-index: 2; }

.pv-avatar-crown {
  position: absolute;
  top: -5px;
  right: -3px;
  font-size: 0.5rem;
  color: var(--primary);
  text-shadow: 0 0 2px var(--bg-card), 0 0 2px var(--bg-card);
}

.pv-avatar.is-more {
  background: var(--surface-3);
  color: var(--text-sub);
  font-size: 0.7rem;
}

.pv-avatar.is-empty {
  background: transparent;
  border: 2px dashed var(--border-strong);
  color: var(--text-muted);
}

.pv-unassigned {
  display: inline-flex;
  align-items: center;
  gap: 0.45rem;
  font-size: 0.78rem;
  color: var(--text-muted);
  white-space: nowrap;
}

/* --- Vacíos y carga ------------------------------------------------------ */


.pv-no-results {
  padding: 2.5rem 1.25rem;
  text-align: center;
  color: var(--text-sub);
  font-size: 0.9rem;
}

.pv-no-results p { margin: 0 0 1rem; }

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

/* --- Pantallas chicas: la tabla pasa a tarjetas -------------------------- */

/*
 * Por debajo de 1000 px una tabla de ocho columnas solo se puede usar
 * arrastrándola de lado, y lo primero que se sale de la pantalla es el estado y
 * las acciones. Cada fila pasa a ser una tarjeta y cada celda lleva su rótulo
 * (el `data-label` del template), que es lo que la cabecera ya no puede decir.
 */
/*
 * En el celular la tabla no se achica: se vuelve tarjetas. Una grilla de ocho
 * columnas en 380 px solo se puede leer arrastrándola de lado, y la cabecera
 * pegajosa queda fuera de la pantalla. Cada celda lleva su rótulo en
 * `data-label`, así que se lee "Cliente: …" en vez de una columna sin cabecera.
 * Es la misma decisión que Cobranzas y el Setter Funnel.
 *
 * Las cabeceras de grupo SIGUEN siendo cabeceras de grupo: en una lista de
 * tarjetas son lo único que dice dónde empieza y termina cada bloque, y
 * plegarlas es todavía más útil acá que en el escritorio.
 */
@media (max-width: 1000px) {
  .pv-panel { overflow-x: visible; padding: 0.75rem; }

  .projects-table,
  .projects-table tbody,
  .projects-table tr,
  .projects-table td { display: block; width: 100%; }

  .projects-table { min-width: 0; table-layout: auto; }
  .projects-table thead { display: none; }

  .pv-row {
    border: 1px solid var(--border-color);
    border-radius: var(--radius-md);
    background: var(--bg-card);
    padding: 0.85rem 1rem;
    margin-bottom: 0.75rem;
  }

  .pv-row.is-locked { border-left: 4px solid var(--accent-amber); }

  .pv-row td,
  .pv-sum-row td {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 0.75rem;
    height: auto;
    padding: 0.4rem 0;
    border-bottom: none;
    border-left: none;
    text-align: right;
  }

  .pv-row td::before {
    content: attr(data-label);
    flex: 0 0 auto;
    text-align: left;
    font-size: 0.7rem;
    text-transform: uppercase;
    letter-spacing: 0.04em;
    color: var(--text-muted);
    font-weight: 600;
  }

  /* El tema del proyecto es el título de la tarjeta: ocupa la línea entera y
     deja de recortarse, porque acá sí hay sitio para que se lea completo. */
  .pv-row td.pv-cell-topic {
    display: block;
    white-space: normal;
    text-align: left;
    padding: 0 0 0.6rem;
    margin-bottom: 0.4rem;
    border-bottom: 1px solid var(--border-color);
  }

  .pv-row td.pv-cell-topic::before { content: none; }
  .pv-row td.pv-cell-client,
  .pv-row td.pv-cell-study,
  .pv-row td.pv-cell-type { white-space: normal; }
  .pv-topic-link { font-size: 0.95rem; }

  /* La franja de color del grupo pasa al borde de la tarjeta: en una tarjeta
     con padding, una barra absoluta de 3px queda flotando en el aire. */
  .pv-rail { display: none; }
  .pv-row td.pv-cell-topic { padding-left: 0; }

  .pv-avatars { justify-content: flex-end; }

  /* La celda de estado deja de ser un bloque de color a ancho completo: en una
     tarjeta, una banda de color de borde a borde tapa al resto de los datos.
     Vuelve a ser una píldora, que es como se ve el estado en el resto del
     panel. */
  .pv-row td.pv-cell-status {
    background: none;
    color: inherit;
    padding: 0.4rem 0;
  }

  .pv-status-select,
  .pv-status-locked {
    width: auto;
    height: auto;
    padding: 0.2rem 0.6rem;
    border-radius: 9999px;
    background: var(--surface-2);
    border: 1px solid var(--border-color);
    color: var(--text-main);
  }

  .pv-progress { flex: 1; }
  .pv-row-edit { opacity: 1; border-color: var(--border-color); padding: 0.4rem 0.8rem; }

  /* Los totales del grupo se leen de corrido al pie, sin rótulos ni celdas
     vacías: una fila de ocho celdas convertida en ocho renglones, cinco de
     ellos en blanco, es ruido. */
  .pv-sum-row { display: flex; flex-wrap: wrap; gap: 0.5rem 1rem; padding: 0 0.25rem 0.75rem; }
  .pv-sum-row td { padding: 0; background: none; width: auto; }
  .pv-sum-row td:empty { display: none; }
  .pv-sum-row td.pv-cell-progress { flex: 1 1 8rem; }
}

@media (max-width: 560px) {
  .pv-config-toggle { flex-wrap: wrap; }
  .pv-config-current { flex: 1 1 100%; font-size: 0.8rem; }
  .pv-config-actions .pv-btn { width: 100%; }

  .pv-header-actions { width: 100%; }
  .pv-header-actions .pv-btn { flex: 1 1 auto; }
  .pv-search-wrap { flex: 1 1 100%; }
}

/* --- Vacío ---------------------------------------------------------------- */

/*
 * La paleta de los seis estados ya NO vive acá: se mudó a `src/style.css`,
 * donde la comparten esta pantalla y la ficha del proyecto. Estaba copiada
 * entera en las dos, así que corregir un color acá dejaba la ficha diciendo
 * otra cosa.
 */

.projects-empty-card {
  padding: 2.5rem 1.5rem;
  text-align: center;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
}

.empty-state-visual {
  width: 170px;
  height: 125px;
  border-radius: var(--radius-lg);
  overflow: hidden;
  margin-bottom: 1.25rem;
  box-shadow: var(--shadow-sm);
  border: 1px solid var(--border-color);
}

.empty-state-photo {
  width: 100%;
  height: 100%;
  object-fit: cover;
  display: block;
}

.projects-empty-title {
  font-family: var(--font-heading);
  font-weight: 700;
  font-size: 1.15rem;
  color: var(--text-main);
  margin-bottom: 0.4rem;
}

.projects-empty-desc {
  font-size: 0.88rem;
  color: var(--text-muted);
  max-width: 480px;
  line-height: 1.5;
  margin-bottom: 1.25rem;
}
</style>
