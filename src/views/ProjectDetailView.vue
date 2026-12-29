<template>
  <main class="container-fluid project-detail-page">
    <!--
      En el escritorio la lista está siempre a la izquierda, así que "volver"
      no lleva a ningún lado nuevo: el enlace sale solo en pantalla chica, que
      es donde el módulo muestra UNA de las dos columnas y este es el único
      camino de vuelta a la lista.
    -->
    <router-link to="/admin/projects" class="pd-back">← Volver a Proyectos</router-link>

    <div v-if="loadError" class="info-box" style="border-color: rgba(200, 85, 50, 0.4); margin-bottom: 1.5rem;">
      <h4 style="color: var(--accent-rose);">⚠️ No se pudo cargar el proyecto</h4>
      <p>{{ loadError }}</p>
    </div>

    <div v-if="project">
      <div style="display: flex; justify-content: space-between; align-items: flex-start; flex-wrap: wrap; gap: 1rem; margin-bottom: 1.25rem;">
        <div>
          <h2 class="section-heading"><span>🚀</span> {{ project.topic }}</h2>
          <!-- El tipo va primero: es lo que dice cómo se lee el resto. Y los
               datos académicos solo si los hay — un proyecto empresarial no
               tiene ninguno, y "null — null" es peor que no escribir nada. -->
          <p class="section-subheading pd-identity" style="margin-bottom: 0;">
            <span class="pd-type-pill" :class="`is-${typeMeta.tone}`" :title="typeMeta.hint">
              {{ typeMeta.icon }} {{ typeMeta.label }}
            </span>
            ✉️ {{ project.client_email }} | 📱 {{ project.client_phone }}<template
              v-if="project.academic_level || project.field_of_study"
            > | {{ [project.academic_level, project.field_of_study].filter(Boolean).join(' — ') }}</template>
          </p>
        </div>
        <div class="pd-head-actions">
          <!-- Corregir el tema, el cliente, el tipo o la fecha se hace desde
               acá y no desde la lista: es sobre ESTE proyecto, y es donde uno
               está mirando cuando se da cuenta. El modal vive en la columna
               porque lo que edita es una fila de esa lista. -->
          <button
            v-if="openEditModal"
            type="button"
            class="pd-edit-btn"
            title="Editar el proyecto o eliminarlo"
            @click="openEditModal(project)"
          >✏️ Editar</button>
          <span
            :class="['status-pill', statusClass(project.status)]"
            :title="projectStatusHint(project.status)"
            style="font-size: 0.85rem; padding: 0.35rem 0.9rem;"
          >
            <span v-if="isLocked">🔒 </span>{{ project.status }}
          </span>
        </div>
      </div>

      <!-- Mientras Finanzas no verifique el primer pago, el proyecto se consulta
           pero no se gestiona: el backend rechaza igual cualquier cambio. -->
      <div v-if="isLocked" class="locked-banner">
        <div class="locked-banner-text">
          <h4>⚠️ Esperando la verificación del primer pago</h4>
          <p>
            El primer pago ({{ project.initial_payment?.code }}) está en estado
            <strong>{{ project.initial_payment?.estado }}</strong>. Hasta que Finanzas lo
            verifique, este proyecto es de solo lectura: no se pueden crear actividades, asignar
            equipo ni publicar avances.
          </p>
        </div>
        <label v-if="project.initial_payment?.estado === 'pendiente'" class="locked-upload-btn">
          <input type="file" accept="image/*,application/pdf" multiple hidden :disabled="isUploadingVoucher" @change="uploadVoucher" />
          {{ isUploadingVoucher ? 'Subiendo...' : '📎 Subir voucher' }}
        </label>
      </div>

      <!-- Equipo y Plazo -->
      <div class="glass-panel" style="padding: 1.25rem 1.5rem; margin-bottom: 1.5rem;">
        <h3 style="font-size: 0.95rem; color: var(--accent-cyan); margin-bottom: 1rem;">👥 Equipo y Plazo</h3>

        <div class="team-grid">
          <div class="form-group" style="margin-bottom: 0;">
            <label class="form-label">📅 Fecha límite</label>
            <div style="display: flex; gap: 0.5rem;">
              <input v-model="deadlineInput" type="date" class="form-input" style="border-radius: 10px;" :disabled="isLocked" />
              <button class="btn-secondary" style="white-space: nowrap;" :disabled="isLocked" @click="saveDeadline">Guardar</button>
            </div>
            <p v-if="isOverdue" style="color: var(--accent-rose); font-size: 0.78rem; margin-top: 0.4rem;">⚠️ Plazo vencido</p>
          </div>

          <div class="form-group" style="margin-bottom: 0;">
            <label class="form-label">🧭 Líder del Proyecto</label>
            <select :value="project.leader_id || ''" class="form-select" :disabled="isLocked" @change="saveLeader($event.target.value)">
              <option value="">Sin asignar</option>
              <option v-for="member in leaderOptions" :key="member.id" :value="member.id">{{ member.name }}</option>
            </select>
            <!-- Quién aparece en la lista depende del tipo de proyecto, y se
                 dice: un desplegable que ofrece tres personas de doce sin
                 explicar por qué se lee como que faltan usuarios. -->
            <p class="form-hint pd-team-note">{{ assignableNote }}</p>
          </div>
        </div>

        <div class="form-group" style="margin-top: 1.1rem; margin-bottom: 0;">
          <label class="form-label">🤝 Colaboradores</label>
          <div style="display: flex; flex-wrap: wrap; gap: 0.5rem; margin-bottom: 0.75rem;">
            <span v-for="collaborator in project.collaborators" :key="collaborator.id" class="collaborator-chip">
              {{ collaborator.name }}
              <button v-if="!isLocked" type="button" title="Quitar colaborador" @click="removeCollaborator(collaborator.id)">✕</button>
            </span>
            <span v-if="!project.collaborators || project.collaborators.length === 0" style="color: var(--text-muted); font-size: 0.82rem;">
              Sin colaboradores asignados.
            </span>
          </div>
          <div style="display: flex; gap: 0.5rem;">
            <select v-model="collaboratorToAdd" class="form-select" :disabled="isLocked">
              <option value="" disabled>
                {{ availableCollaborators.length > 0
                  ? 'Selecciona un colaborador para agregar'
                  : 'No queda nadie por agregar' }}
              </option>
              <option v-for="member in availableCollaborators" :key="member.id" :value="member.id">{{ member.name }}</option>
            </select>
            <button class="btn-secondary" style="white-space: nowrap;" :disabled="!collaboratorToAdd || isLocked" @click="addCollaborator">Agregar</button>
          </div>
        </div>
      </div>

      <!-- Pagos al equipo. Sólo se dibuja con `projects.pay`: acá hay
           importes, y la regla del módulo es que en Proyectos no se muestran
           (el dinero del cliente se consulta en Finanzas). Para quien no tenga
           el permiso, esta pantalla se ve exactamente como siempre. -->
      <div v-if="canSeeTeamPay" class="glass-panel" style="padding: 1.25rem 1.5rem; margin-bottom: 1.5rem;">
        <div class="teampay-head">
          <h3 style="font-size: 0.95rem; color: var(--accent-cyan);">💰 Pagos al equipo</h3>
          <span class="teampay-total">
            Monto general: <strong>{{ money(teamPayTotals.total) }}</strong>
            · Por entregables y actividades: <strong>{{ money(workPay.total) }}</strong>
          </span>
        </div>
        <p class="form-hint teampay-note">
          El monto general por persona, si se acuerda uno por todo el proyecto. Va aparte de lo que
          se fija en cada entregable y actividad: no pongas el mismo pago en los dos sitios.
          Es el compromiso: el desembolso se registra en Finanzas → Salarios.
        </p>

        <p v-if="teamPayError" class="teampay-error">{{ teamPayError }}</p>

        <p v-if="teamPay.length === 0" class="teampay-empty">
          Todavía no hay a quién pagarle: asigna primero un líder o un colaborador.
        </p>

        <div v-for="row in teamPay" :key="row.user_id" class="teampay-row">
          <div class="teampay-person">
            <span class="teampay-role" :class="'is-' + row.role">{{ row.role_label }}</span>
            <strong>{{ row.name }}</strong>
            <small v-if="row.updated_by_name">· lo fijó {{ row.updated_by_name }}</small>
            <small v-if="workPay.byUser.has(row.user_id)">
              · por entregables y actividades {{ money(workPay.byUser.get(row.user_id).total) }}
              (liquidado {{ money(workPay.byUser.get(row.user_id).settled) }})
            </small>
          </div>
          <div class="teampay-fields">
            <div class="teampay-amount">
              <span>S/</span>
              <input
                v-model="row.amountInput" type="number" min="0" step="0.01" inputmode="decimal"
                class="form-input" placeholder="0.00" :disabled="isLocked"
                @keyup.enter="saveTeamPay(row)"
              />
            </div>
            <input
              v-model="row.notesInput" type="text" maxlength="500" class="form-input"
              placeholder="Por qué ese monto (opcional)" :disabled="isLocked"
              @keyup.enter="saveTeamPay(row)"
            />
            <button
              class="btn-secondary" style="white-space: nowrap;"
              :disabled="isLocked || !teamPayDirty(row) || teamPaySaving === row.user_id"
              @click="saveTeamPay(row)"
            >
              {{ teamPaySaving === row.user_id ? 'Guardando…' : 'Guardar' }}
            </button>
            <button
              v-if="row.amount !== null" type="button" class="teampay-clear"
              title="Quitar el monto acordado" :disabled="isLocked" @click="removeTeamPay(row)"
            >✕</button>
          </div>
        </div>

        <p v-if="teamPayTotals.sinAsignar > 0" class="form-hint teampay-pending">
          {{ teamPayTotals.sinAsignar === 1 ? 'Falta 1 persona' : `Faltan ${teamPayTotals.sinAsignar} personas` }}
          del equipo por asignar.
        </p>
      </div>

      <!-- Progreso del Proyecto -->
      <div class="glass-panel" style="padding: 1.25rem 1.5rem; margin-bottom: 1.5rem;">
        <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 0.5rem;">
          <h3 style="font-size: 0.95rem; color: var(--accent-cyan);">📈 Avance del Proyecto</h3>
          <strong style="color: var(--text-main);">{{ progressPercentage }}% ({{ completedCount }}/{{ tasks.length }} actividades<template v-if="deliverables.length > 0"> · {{ deliveredCount }}/{{ deliverables.length }} entregas</template>)</strong>
        </div>
        <div class="metric-bar-bg">
          <div class="metric-bar-fill" :style="{ width: progressPercentage + '%', background: progressColor(progressPercentage) }"></div>
        </div>
      </div>

      <!-- Tabs: Actividades / Línea de Tiempo -->
      <div class="tab-bar">
        <button type="button" class="tab-button" :class="{ active: activeTab === 'tasks' }" @click="activeTab = 'tasks'">
          🗂️ Tablero de Actividades
        </button>
        <button type="button" class="tab-button" :class="{ active: activeTab === 'timeline' }" @click="activeTab = 'timeline'">
          📅 Línea de Tiempo
        </button>
      </div>

      <div v-if="activeTab === 'tasks'">
        <!-- Plan de entregas del proyecto. Es el mismo que trabaja el módulo de
             Entregables (de ahí salen el estado y el cruce con el cobro), pero
             visto desde adentro: acá cada entregable es el PAQUETE DE TRABAJO
             que hay que terminar, con sus actividades y su avance. Al elegir uno, el
             tablero de abajo se queda solo con sus actividades. -->
        <div class="glass-panel deliverables-panel">
          <div class="deliverables-head">
            <h3 class="deliverables-title">📦 Entregables del proyecto</h3>
            <div class="deliverables-head-actions">
              <button
                v-if="contractPlanAvailable > 0"
                type="button"
                class="btn-secondary deliverable-btn"
                :disabled="isLocked || isImportingPlan"
                title="Copia las entregas comprometidas en el contrato vigente"
                @click="importContractPlan"
              >
                {{ isImportingPlan ? 'Importando…' : `📄 Traer ${contractPlanAvailable} del contrato` }}
              </button>
              <button
                type="button"
                class="btn-secondary deliverable-btn"
                :disabled="isLocked"
                @click="showDeliverableForm = !showDeliverableForm"
              >
                {{ showDeliverableForm ? '✕ Cancelar' : '➕ Agregar entregable' }}
              </button>
            </div>
          </div>

          <form v-if="showDeliverableForm" class="deliverable-form" @submit.prevent="addDeliverable">
            <div class="form-group" style="margin-bottom: 0;">
              <label class="form-label">¿Qué se entrega?</label>
              <input v-model="deliverableForm.title" type="text" class="form-input" placeholder="Ej: Capítulo I y II" required />
            </div>
            <div class="form-group" style="margin-bottom: 0;">
              <label class="form-label">Fecha pactada</label>
              <input v-model="deliverableForm.dueDate" type="date" class="form-input" />
            </div>
            <button type="submit" class="btn-primary deliverable-submit" :disabled="!deliverableForm.title.trim() || deliverableSaving">
              {{ deliverableSaving ? 'Guardando…' : 'Agregar' }}
            </button>
            <p v-if="project?.lead_id" class="deliverable-hint">
              {{ canLinkIncome
                ? 'La cuota con la que se cobra se elige en su tarjeta, después de agregarla.'
                : 'La cuota con la que se cobra la elige quien tiene acceso a Entregables.' }}
            </p>
            <p v-if="deliverableError" class="deliverable-error">⚠️ {{ deliverableError }}</p>
          </form>

          <p v-if="deliverables.length === 0" class="deliverables-empty">
            Este proyecto todavía no tiene entregables.
            <template v-if="contractPlanAvailable > 0">
              Puedes traer los del contrato con el botón de arriba.
            </template>
            <template v-else>Agrega el primero para empezar a colgarle actividades.</template>
          </p>

          <div v-else class="deliverable-cards">
            <!-- Cada tarjeta filtra el tablero: es la forma de pasar del "qué
                 hay que entregar" al "qué falta hacer para entregarlo". -->
            <article
              v-for="item in deliverables"
              :key="item.id"
              class="deliverable-card"
              :class="{ 'is-active': String(deliverableFilter) === String(item.id) }"
            >
              <button
                type="button"
                class="deliverable-card-main"
                :title="`Ver solo las actividades de ${item.title}`"
                @click="deliverableFilter = String(deliverableFilter) === String(item.id) ? 'all' : item.id"
              >
                <span class="deliverable-card-title">{{ item.title }}</span>
                <span class="deliverable-card-meta">
                  <span v-if="item.due_date">📅 {{ formatDate(item.due_date) }}</span>
                  <span v-if="item.is_overdue" class="deliverable-tag is-bad">fuera de fecha</span>
                </span>
                <span class="deliverable-card-tasks">
                  <template v-if="item.task_total > 0">
                    🗂️ {{ item.task_done }}/{{ item.task_total }} actividades ({{ item.task_progress }}%)
                  </template>
                  <template v-else>Sin actividades todavía</template>
                </span>
                <span v-if="item.task_total > 0" class="deliverable-bar">
                  <span class="deliverable-bar-fill" :style="{ width: item.task_progress + '%' }"></span>
                </span>
              </button>
              <div class="deliverable-work">
                <WorkItemSummary
                  :item="workOf('deliverables', item)" show-status
                  :client-payment="item.client_payment" :delivered="item.status === 'entregado'"
                />
                <button type="button" class="btn-secondary deliverable-btn" @click="openWork('deliverables', item)">
                  ✏️ Responsable, revisor y archivos
                </button>
              </div>
              <div v-if="canLinkIncome && item.client_payment" class="deliverable-income">
                <select
                  v-if="payments.length > 0"
                  class="task-deliverable-select"
                  :class="{ 'is-loose': !item.income_id }"
                  :value="item.income_id || ''"
                  :disabled="linkingIncomeId === item.id"
                  :aria-label="`Cuota con la que se cobra ${item.title}`"
                  @change="linkIncome(item, $event.target)"
                >
                  <option value="">Elegir la cuota…</option>
                  <option v-for="(payment, i) in payments" :key="payment.id" :value="payment.id">
                    {{ paymentOption(payment, i) }}
                  </option>
                </select>
                <span v-else class="deliverable-hint">El cliente no tiene cuotas registradas en Finanzas.</span>
              </div>
              <button
                type="button"
                class="deliverable-remove"
                title="Quitar del plan (las actividades no se borran)"
                :disabled="isLocked"
                @click="removeDeliverable(item)"
              >✕</button>
            </article>
          </div>

          <!-- Filtro del tablero. "Sueltas" existe para que las actividades internas
               (coordinar con el asesor, revisar formato) no desaparezcan por no
               pertenecer a ninguna entrega. -->
          <div v-if="deliverables.length > 0" class="deliverable-filters">
            <button type="button" class="deliverable-filter" :class="{ 'is-on': deliverableFilter === 'all' }" @click="deliverableFilter = 'all'">
              Ver todas ({{ tasks.length }})
            </button>
            <button type="button" class="deliverable-filter" :class="{ 'is-on': deliverableFilter === 'none' }" @click="deliverableFilter = 'none'">
              Sueltas ({{ looseTaskCount }})
            </button>
          </div>
        </div>

        <!-- Agregar actividad (todo) -->
        <div class="glass-panel" style="padding: 1.25rem 1.5rem; margin-bottom: 1.5rem;">
          <div style="display: flex; justify-content: space-between; align-items: center; gap: 0.75rem; margin-bottom: 0.75rem;">
            <h3 style="font-size: 0.95rem; color: var(--accent-cyan);">📝 Agregar Actividad</h3>
            <button type="button" class="btn-secondary" style="padding: 0.35rem 0.8rem; font-size: 0.8rem;" @click="openTemplates">
              📋 Plantillas
            </button>
          </div>
          <form class="add-task-form" @submit.prevent="addTask">
            <input
              v-model="newTaskTitle"
              type="text"
              class="form-input"
              placeholder="Ej: Redactar marco teórico, capítulo 2..."
              style="border-radius: 10px;"
              :disabled="isLocked"
            />
            <select v-if="deliverables.length > 0" v-model="newTaskDeliverableId" class="form-select add-task-deliverable" :disabled="isLocked">
              <option value="">Sin entregable</option>
              <option v-for="item in deliverables" :key="item.id" :value="item.id">{{ item.title }}</option>
            </select>
            <button type="submit" class="btn-primary" style="width: auto; padding: 0 1.5rem; border-radius: 10px;" :disabled="!newTaskTitle.trim() || isLocked">
              Agregar
            </button>
          </form>
        </div>

        <!-- Un proyecto sin actividades arranca con la plantilla que le toca (la de
             su universidad, si hay): se ven las actividades antes de importarlas. -->
        <div v-if="suggestedTemplate" class="template-suggestion">
          <div class="template-suggestion-main">
            <h4>
              📋 {{ suggestedTemplate.name }}
              <span v-if="suggestedTemplate.university" class="template-chip">{{ suggestedTemplate.university }}</span>
            </h4>
            <p class="template-suggestion-hint">
              Este proyecto todavía no tiene actividades. La plantilla
              {{ suggestedTemplate.university ? `de ${suggestedTemplate.university}` : 'general' }}
              trae {{ suggestedTemplate.items.length }}:
            </p>
            <ul class="template-preview">
              <li v-for="item in suggestedTemplate.items.slice(0, 6)" :key="item.id">{{ item.title }}</li>
              <li v-if="suggestedTemplate.items.length > 6" class="is-more">
                + {{ suggestedTemplate.items.length - 6 }} más…
              </li>
            </ul>
          </div>
          <div class="template-suggestion-actions">
            <button class="btn-primary" style="width: auto; padding: 0.5rem 1.1rem;" :disabled="isLocked || isImporting" @click="importTemplate(suggestedTemplate)">
              {{ isImporting ? 'Importando...' : 'Usar estas actividades' }}
            </button>
            <button class="btn-secondary" style="padding: 0.5rem 1.1rem;" @click="openTemplates">Ver otras</button>
          </div>
        </div>

        <!--
          Dos vistas sobre las MISMAS actividades, igual que las dos pestañas de
          Entregables y las dos vistas del Setter Funnel: el Kanban contesta
          "¿qué está en curso?" y se arrastra; la tabla contesta "¿qué falta de
          cada entregable?", que en el Kanban obliga a recorrer las tres
          columnas buscando las tarjetas de una misma entrega.

          La tabla NO vuelve a filtrar por su cuenta: se arma sobre
          `visibleTasks`, el mismo conjunto que el Kanban, así que el filtro por
          entregable de arriba recorta las dos por igual. Dos vistas con
          criterios propios es como se llega a que cada una diga un número
          distinto.
        -->
        <div class="tasks-viewbar">
          <h3 class="tasks-viewbar-title">🗂️ Actividades</h3>
          <div class="tasks-viewbar-modes" role="group" aria-label="Cómo ver las actividades">
            <button
              type="button"
              class="tasks-viewbar-mode"
              :class="{ 'is-on': taskView === 'kanban' }"
              :aria-pressed="taskView === 'kanban'"
              title="Tablero por estado, se arrastra"
              @click="setTaskView('kanban')"
            >📋 Kanban</button>
            <button
              type="button"
              class="tasks-viewbar-mode"
              :class="{ 'is-on': taskView === 'table' }"
              :aria-pressed="taskView === 'table'"
              title="Tabla agrupada por entregable"
              @click="setTaskView('table')"
            >📑 Tabla</button>
          </div>
        </div>

        <!-- Tabla agrupada por entregable -->
        <div v-if="taskView === 'table'" class="glass-panel tasks-table-panel">
          <table v-if="visibleTasks.length > 0" class="tasks-table">
            <thead>
              <tr>
                <th class="tt-col-task">Actividad</th>
                <th class="tt-col-status">Estado</th>
                <th class="tt-col-deliverable">Entregable</th>
                <th class="tt-col-assignee">Responsable</th>
                <th class="tt-col-actions"><span class="tt-sr-only">Acciones</span></th>
              </tr>
            </thead>

            <tbody v-for="group in tasksByDeliverable" :key="group.key" class="tt-group">
              <tr class="tt-group-row">
                <td :colspan="5">
                  <button
                    type="button"
                    class="tt-group-head"
                    :class="{ 'is-collapsed': isTaskGroupCollapsed(group) }"
                    :aria-expanded="!isTaskGroupCollapsed(group)"
                    @click="toggleTaskGroup(group)"
                  >
                    <span class="tt-group-caret" aria-hidden="true">▾</span>
                    <span class="tt-group-name" :title="group.hint">{{ group.icon }} {{ group.label }}</span>
                    <!-- El conteo y el avance van SIEMPRE, también plegado: un
                         grupo cerrado que no dice qué tiene adentro esconde
                         actividades en silencio. -->
                    <span class="tt-group-count">
                      {{ group.summary.total }} {{ group.summary.total === 1 ? 'actividad' : 'actividades' }}
                      · {{ group.summary.done }} completada{{ group.summary.done === 1 ? '' : 's' }}
                    </span>
                    <span class="tt-group-bar" :title="`${group.summary.percent}% de avance`">
                      <span
                        class="tt-group-bar-fill"
                        :style="{ width: group.summary.percent + '%', background: progressColor(group.summary.percent) }"
                      ></span>
                    </span>
                    <span class="tt-group-percent">{{ group.summary.percent }}%</span>
                  </button>
                </td>
              </tr>

              <tr
                v-for="task in group.items"
                v-show="!isTaskGroupCollapsed(group)"
                :key="task.id"
                class="tt-row"
              >
                <td class="tt-cell-task" data-label="Actividad">
                  <span class="tt-rail" aria-hidden="true"></span>
                  <label class="tt-check">
                    <input
                      type="checkbox"
                      :checked="isWorkDone(task.status)"
                      :disabled="isLocked"
                      @change="toggleComplete(task, $event.target.checked)"
                    />
                    <span class="tt-task-title" :class="{ 'is-done': isWorkDone(task.status) }" :title="task.title">
                      {{ task.title }}
                    </span>
                  </label>
                  <WorkItemSummary class="tt-work" :item="workOf('tasks', task)" v-bind="deliveryOf(task)" />
                </td>

                <!-- La celda entera se tiñe del estado, como en el tablero de
                     Proyectos: es la columna que se barre de un vistazo. Y
                     sigue siendo el control que lo cambia — en la tabla no se
                     puede arrastrar, así que acá el estado se elige. -->
                <td class="tt-cell-status" :class="`task-status-${task.status}`" data-label="Estado">
                  <select
                    :value="task.status"
                    class="tt-status-select"
                    :disabled="isLocked"
                    @change="moveTaskToStatus(task, $event.target.value)"
                  >
                    <option v-for="col in TASK_COLUMNS" :key="col.key" :value="col.key">{{ col.label }}</option>
                  </select>
                </td>

                <td class="tt-cell-deliverable" data-label="Entregable">
                  <select
                    v-if="deliverables.length > 0"
                    class="task-deliverable-select"
                    :class="{ 'is-loose': !task.deliverable_id }"
                    :value="task.deliverable_id || ''"
                    :disabled="isLocked"
                    @change="moveTaskToDeliverable(task, $event.target.value)"
                  >
                    <option value="">📄 Sin entregable</option>
                    <option v-for="item in deliverables" :key="item.id" :value="item.id">📦 {{ item.title }}</option>
                  </select>
                  <span v-else class="tt-muted">—</span>
                </td>

                <!--
                  Quién hace esta actividad. Las opciones son el EQUIPO del
                  proyecto —el líder y sus colaboradores— y no las cuentas del
                  panel: una actividad la hace quien lleva este proyecto, y
                  ofrecerlas todas es cómo se termina con una actividad a nombre de
                  alguien que no la va a mirar nunca. El servidor aplica la
                  misma regla: lo que acá no se ofrece entra igual por la API.
                -->
                <td class="tt-cell-assignee" data-label="Responsable">
                  <select
                    v-if="assigneeOptions(task).length > 0"
                    class="task-deliverable-select"
                    :class="{ 'is-loose': !task.assignee_user_id }"
                    :value="task.assignee_user_id || ''"
                    :disabled="isLocked"
                    :title="task.assignee_name ? `Responsable: ${task.assignee_name}` : 'Esta actividad todavía no tiene responsable'"
                    @change="assignTask(task, $event.target.value)"
                  >
                    <option value="">👤 Sin responsable</option>
                    <option v-for="member in assigneeOptions(task)" :key="member.id" :value="member.id">
                      {{ member.name }}{{ member.role === 'externo' ? ' · ya no está en el equipo' : '' }}
                    </option>
                  </select>
                  <!-- Sin equipo el desplegable quedaría vacío y parecería
                       roto: se dice qué falta hacer para poder repartir. -->
                  <span v-else class="tt-muted" :title="emptyTeamNote">Sin equipo</span>
                </td>

                <td class="tt-cell-actions" data-label="">
                  <button type="button" class="task-detail-btn" title="Revisor, pagos y archivos" :aria-label="`Detalle de ${task.title}`" @click="openWork('tasks', task)">✏️</button>
                  <button v-if="!isLocked" type="button" class="tt-delete" title="Eliminar actividad" @click="removeTask(task)">✕</button>
                </td>
              </tr>

              <!--
                Alta rápida, al pie de SU grupo. La actividad nace ya colgada del
                entregable del grupo, que es el dato que más se olvida cargar
                cuando se escribe arriba y después hay que corregir fila por
                fila. El formulario grande de arriba se queda: es por donde se
                entra con una plantilla y donde se elige otro entregable.
              -->
              <tr v-if="!isLocked" v-show="!isTaskGroupCollapsed(group)" class="tt-add-row">
                <td :colspan="5">
                  <form class="tt-add" @submit.prevent="addTaskToGroup(group)">
                    <span class="tt-add-plus" aria-hidden="true">＋</span>
                    <input
                      v-model="quickTask[group.key]"
                      type="text"
                      class="tt-add-input"
                      :placeholder="`Agregar actividad en ${group.label}…`"
                      :aria-label="`Agregar una actividad en ${group.label}`"
                      :disabled="quickTaskSaving === group.key"
                      @keydown.esc="quickTask[group.key] = ''"
                    />
                    <!-- El botón solo aparece con algo escrito: vacío sería un
                         control que no hace nada repetido en cada grupo. Enter
                         también crea, que es como se cargan cinco seguidas. -->
                    <button
                      v-if="(quickTask[group.key] || '').trim()"
                      type="submit"
                      class="tt-add-btn"
                      :disabled="quickTaskSaving === group.key"
                    >{{ quickTaskSaving === group.key ? 'Agregando…' : 'Agregar' }}</button>
                  </form>
                </td>
              </tr>
            </tbody>
          </table>

          <p v-else class="tt-empty">
            No hay actividades que mostrar con el filtro de entregable que está puesto.
          </p>
        </div>

        <!-- Kanban de Actividades -->
        <div v-else class="task-board">
          <div
            v-for="col in TASK_COLUMNS"
            :key="col.key"
            class="task-column"
            :class="{ 'is-drag-over': hoveredColumn === col.key }"
            @dragover.prevent="hoveredColumn = col.key"
            @dragleave="onColumnDragLeave(col.key)"
            @drop="onDrop(col.key)"
          >
            <div class="task-column-header">
              <span>{{ col.icon }} {{ col.label }}</span>
              <span class="kanban-count">{{ (tasksByColumn[col.key] || []).length }}</span>
            </div>

            <div class="task-column-body">
              <div
                v-for="task in tasksByColumn[col.key]"
                :key="task.id"
                class="task-card"
                :draggable="!isLocked"
                @dragstart="onDragStart(task)"
                @dragend="hoveredColumn = null"
              >
                <label class="task-checkbox-row">
                  <input
                    type="checkbox"
                    :checked="isWorkDone(task.status)"
                    :disabled="isLocked"
                    @change="toggleComplete(task, $event.target.checked)"
                  />
                  <span :style="{ textDecoration: isWorkDone(task.status) ? 'line-through' : 'none', opacity: isWorkDone(task.status) ? 0.6 : 1 }">
                    {{ task.title }}
                  </span>
                </label>
                <button v-if="!isLocked" class="task-delete-btn" title="Eliminar actividad" @click="removeTask(task)">✕</button>

                <!-- De qué entregable es esta actividad. Se ve siempre (si no, al
                     mirar el tablero completo no habría forma de saber para qué
                     entrega es cada cosa) y se puede cambiar sin reescribirla. -->
                <select
                  v-if="deliverables.length > 0"
                  class="task-deliverable-select"
                  :class="{ 'is-loose': !task.deliverable_id }"
                  :value="task.deliverable_id || ''"
                  :disabled="isLocked"
                  :title="task.deliverable_id ? deliverableById.get(task.deliverable_id)?.title : 'Esta actividad no cuelga de ningún entregable'"
                  @click.stop
                  @change="moveTaskToDeliverable(task, $event.target.value)"
                >
                  <option value="">📄 Sin entregable</option>
                  <option v-for="item in deliverables" :key="item.id" :value="item.id">📦 {{ item.title }}</option>
                </select>

                <div class="task-card-work">
                  <WorkItemSummary :item="workOf('tasks', task)" v-bind="deliveryOf(task)" />
                  <button type="button" class="task-detail-btn" :aria-label="`Detalle de ${task.title}`" @click="openWork('tasks', task)">✏️ Detalle</button>
                </div>
              </div>

              <div v-if="(tasksByColumn[col.key] || []).length === 0" class="kanban-empty">
                Sin actividades
              </div>
            </div>
          </div>
        </div>
      </div>

      <!-- Línea de Tiempo del Proyecto -->
      <div v-else>
        <ProjectTimeline :project-id="id" :refresh-key="timelineKey" />

        <div class="glass-panel" style="padding: 1.25rem 1.5rem; margin-bottom: 1.5rem;">
          <form @submit.prevent="publishUpdate">
            <div class="form-group">
              <label class="form-label">Nueva actualización</label>
              <textarea
                v-model="newUpdateContent"
                class="form-textarea"
                style="min-height: 80px;"
                placeholder="Describe el hito o avance (ej: Se sustentó el capítulo 1 ante el asesor)..."
                :disabled="isLocked"
              ></textarea>
            </div>
            <div style="display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 0.75rem;">
              <input type="file" class="update-file-input" :disabled="isLocked" @change="onFileSelected" />
              <button type="submit" class="btn-primary" style="width: auto; padding: 0 1.5rem; border-radius: 10px;" :disabled="!newUpdateContent.trim() || isPublishing || isLocked">
                {{ isPublishing ? 'Publicando...' : 'Publicar Actualización' }}
              </button>
            </div>

            <!-- El entregable se sube igual, pero el cliente no lo descarga
                 hasta que Finanzas verifique la cuota que se elija acá. -->
            <div v-if="newUpdateFile" class="update-gate">
              <label class="form-label">Se libera al cliente con…</label>
              <select v-model="newUpdateIncomeId" class="form-select" :disabled="isLocked">
                <option value="">Sin condición — descargable apenas se publique</option>
                <option v-for="p in payments" :key="p.id" :value="p.id" :disabled="p.estado === 'verificado'">
                  Cuota {{ p.cuota }} · vence {{ formatDate(p.due_date) }}
                  {{ p.estado === 'verificado' ? '(ya verificada)' : '' }}
                </option>
              </select>
              <p class="update-gate-hint">
                El cliente ve el avance en su portal con el adjunto bloqueado; sube su comprobante
                y, cuando Finanzas lo verifica, la descarga se habilita sola.
              </p>
            </div>
          </form>
        </div>

        <div v-if="updates.length > 0" class="timeline-list">
          <div v-for="update in updates" :key="update.id" class="timeline-item">
            <div class="timeline-dot"></div>
            <div class="timeline-content">
              <div style="display: flex; justify-content: space-between; align-items: baseline; gap: 0.75rem; flex-wrap: wrap;">
                <strong style="color: var(--text-main); font-size: 0.85rem;">{{ update.author_name || 'Usuario' }}</strong>
                <span class="timeline-meta">
                  <span style="color: var(--text-muted); font-size: 0.75rem;">{{ formatDateTime(update.created_at) }}</span>
                  <button
                    v-if="!isLocked"
                    type="button"
                    class="timeline-delete-btn"
                    title="Eliminar este hito de la línea de tiempo"
                    :disabled="deletingUpdateId === update.id"
                    @click="removeUpdate(update)"
                  >{{ deletingUpdateId === update.id ? '…' : '✕' }}</button>
                </span>
              </div>
              <p style="color: var(--text-sub); font-size: 0.88rem; margin-top: 0.4rem; white-space: pre-line;">{{ update.content }}</p>
              <button
                v-if="update.attachment_filename"
                type="button"
                class="btn-secondary"
                style="margin-top: 0.6rem; font-size: 0.78rem; padding: 0.35rem 0.75rem;"
                @click="downloadAttachment(update)"
              >
                📎 {{ update.attachment_original_name }} ({{ formatFileSize(update.attachment_size) }})
              </button>
              <p v-if="update.income_id" class="update-gate-state" :class="{ 'is-open': !update.is_locked }">
                {{ update.is_locked ? '🔒 Bloqueado para el cliente' : '🔓 Liberado al cliente' }}
                — cuota {{ update.unlock_cuota }},
                {{ update.is_locked ? `en estado "${update.unlock_estado}"` : 'verificada por Finanzas' }}.
              </p>
            </div>
          </div>
        </div>
        <div v-else class="glass-panel" style="padding: 2rem; text-align: center; color: var(--text-muted);">
          Aún no hay actualizaciones. Publica el primer hito del proyecto arriba.
        </div>
      </div>
    </div>
    <WorkItemModal
      v-if="openWorkItem"
      :key="`${openWorkItem.kind}-${openWorkItem.id}`"
      v-bind="openWorkItem.props"
      :kind="openWorkItem.kind"
      :team="projectTeam"
      :can-pay="canSeeTeamPay"
      :can-deliver="canLinkIncome"
      :locked="isLocked"
      @close="openWorkRef = null"
      @changed="refreshWork"
    />

    <!-- Modal: plantillas de actividades -->
    <div v-if="showTemplates" class="modal-overlay" @click.self="showTemplates = false">
      <div class="modal-content" style="max-width: 640px;">
        <div class="modal-header">
          <h3 style="font-family: var(--font-heading); font-size: 1.05rem; color: var(--text-main); margin: 0;">
            📋 Plantillas de actividades
          </h3>
          <button class="btn-secondary" style="padding: 0.3rem 0.75rem;" @click="showTemplates = false">✕ Cerrar</button>
        </div>
        <div class="modal-body">
          <div class="template-filters">
            <input v-model="templateSearch" type="text" class="form-input" placeholder="🔎 Buscar por nombre..." />
            <select v-model="templateUniversity" class="form-select">
              <option value="">Todas las universidades</option>
              <option v-for="uni in templateUniversities" :key="uni" :value="uni">{{ uni }}</option>
            </select>
          </div>

          <p v-if="templateError" style="color: var(--accent-rose); font-size: 0.82rem;">{{ templateError }}</p>

          <div v-if="filteredTemplates.length > 0" class="template-list">
            <div v-for="template in filteredTemplates" :key="template.id" class="template-card">
              <div class="template-card-main">
                <h4>
                  {{ template.name }}
                  <span v-if="template.university" class="template-chip">{{ template.university }}</span>
                </h4>
                <p class="template-card-meta">
                  {{ template.items.length }} actividad(es) · usada {{ template.times_used }} vez(ces)
                  <template v-if="template.created_by_name">· {{ template.created_by_name }}</template>
                </p>
                <ul class="template-preview">
                  <li v-for="item in template.items.slice(0, 4)" :key="item.id">{{ item.title }}</li>
                  <li v-if="template.items.length > 4" class="is-more">+ {{ template.items.length - 4 }} más…</li>
                </ul>
              </div>
              <div class="template-card-actions">
                <button class="btn-primary" style="width: auto; padding: 0.4rem 0.9rem; font-size: 0.8rem;" :disabled="isLocked || isImporting" @click="importTemplate(template)">
                  Importar
                </button>
                <button class="template-delete-btn" title="Eliminar plantilla" @click="deleteTemplate(template)">🗑️</button>
              </div>
            </div>
          </div>
          <p v-else class="template-empty">
            {{ templates.length === 0
              ? 'Todavía no hay plantillas guardadas. Arma las actividades de un proyecto y guárdalas acá abajo.'
              : 'Ninguna plantilla coincide con la búsqueda.' }}
          </p>

          <!-- Guardar las actividades de este proyecto como plantilla nueva -->
          <div class="template-save">
            <h4>💾 Guardar las actividades de este proyecto</h4>
            <p class="template-save-hint">
              Se guardan las {{ tasks.length }} actividad(es) actuales con su orden. La universidad es opcional:
              sin ella queda como plantilla general.
            </p>
            <div class="template-save-fields">
              <input v-model="newTemplate.name" type="text" class="form-input" placeholder="Nombre (ej: Tesis pregrado — UNCP)" />
              <input v-model="newTemplate.university" type="text" class="form-input" list="template-universities" placeholder="Universidad (opcional)" />
              <datalist id="template-universities">
                <option v-for="uni in templateUniversities" :key="uni" :value="uni"></option>
              </datalist>
            </div>
            <button
              class="btn-secondary"
              style="margin-top: 0.6rem;"
              :disabled="tasks.length === 0 || !newTemplate.name.trim() || isSavingTemplate"
              @click="saveCurrentAsTemplate"
            >
              {{ isSavingTemplate ? 'Guardando...' : `Guardar ${tasks.length} actividad(es) como plantilla` }}
            </button>
          </div>
        </div>
      </div>
    </div>
  </main>
</template>

<script setup>
import { ref, reactive, computed, inject, onMounted, watch } from 'vue';
import { apiFetch } from '../apiClient.js';
import { hasPermission } from '../auth.js';
import { PROJECT_TYPE_META, projectTypeOf } from '../projectType.js';
import { projectStatusClass, projectStatusHint } from '../projectStatus.js';

/*
 * El alta y la edición de un proyecto viven en la columna de la izquierda
 * (`ProjectsLayout`), que es donde está la lista que hay que mantener al día.
 * Acá solo se pide el botón. Van con valor por defecto `null` para que esta
 * vista siga funcionando el día que alguien la monte fuera de ese layout: sin
 * el `provide`, el botón simplemente no sale.
 */
const openEditModal = inject('openProjectEditModal', null);
const projectsVersion = inject('projectsVersion', null);
import { projectAssignees, projectAssigneesIsFallback } from '../data/projectRoles.js';
import { projectTeamMembers } from '../projectTeam.js';
import { projectProgress } from '../projectProgress.js';
import { WORK_STATUSES as TASK_COLUMNS, isWorkDone } from '../workStatus.js';
import { money } from '../workLabels.js';
import WorkItemModal from '../components/WorkItemModal.vue';
import WorkItemSummary from '../components/WorkItemSummary.vue';
import ProjectTimeline from '../components/ProjectTimeline.vue';

const props = defineProps({ id: { type: String, required: true } });

const activeTab = ref('tasks');
const project = ref(null);
const tasks = ref([]);
const updates = ref([]);
const teamDirectory = ref([]);
const loadError = ref('');
const newTaskTitle = ref('');
const draggedTask = ref(null);
const hoveredColumn = ref(null);
const deadlineInput = ref('');
const collaboratorToAdd = ref('');
const newUpdateContent = ref('');
const newUpdateFile = ref(null);
const newUpdateIncomeId = ref('');
const payments = ref([]);
const isPublishing = ref(false);
// Lo que obliga a volver a pedir la línea de tiempo con la pestaña abierta.
const timelineKey = computed(() => `${updates.value.map((u) => u.id).join('-')}|${project.value?.deadline || ''}`);
const deletingUpdateId = ref(null);
const isUploadingVoucher = ref(false);

// Plantillas de tareas: conjuntos guardados que se importan al proyecto.
const templates = ref([]);
const templateUniversities = ref([]);
const showTemplates = ref(false);
const templateSearch = ref('');
const templateUniversity = ref('');
const templateError = ref('');
const isImporting = ref(false);
const isSavingTemplate = ref(false);
const newTemplate = reactive({ name: '', university: '' });

/**
 * El proyecto está a la espera de que Finanzas verifique su primer pago. Lo
 * decide el backend (`is_locked`), que además rechaza cualquier cambio: aquí
 * solo se refleja en la UI para no ofrecer botones que van a fallar.
 */
const isLocked = computed(() => Boolean(project.value?.is_locked));

/**
 * Cómo se dibuja el tipo del proyecto. Sale de `projectTypeOf()` y no de la
 * columna cruda: una fila anterior a ella la tiene en NULL y se lee como
 * académica, que es lo que de hecho era.
 */
const projectType = computed(() => projectTypeOf(project.value));
const typeMeta = computed(() => PROJECT_TYPE_META[projectType.value]);

/** Atajo para que el responsable del proyecto adjunte el voucher del primer pago. */
async function uploadVoucher(event) {
  const files = Array.from(event.target.files || []).slice(0, 10);
  event.target.value = '';
  const incomeId = project.value?.initial_payment?.id;
  if (files.length === 0 || !incomeId) return;

  isUploadingVoucher.value = true;
  try {
    const fd = new FormData();
    for (const file of files) fd.append('receipts', file);
    const response = await apiFetch(`/api/finance/income/${incomeId}/receipts`, { method: 'POST', body: fd });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || 'No se pudo subir el voucher.');
    await fetchProject();
  } catch (err) {
    alert('No se pudo subir el voucher: ' + err.message);
  } finally {
    isUploadingVoucher.value = false;
  }
}

// ------------------------------------------------- Entregables del proyecto

/**
 * El plan de entregas visto desde el proyecto: qué hay que entregarle al
 * cliente, con qué fecha y contra qué cuota. Sale del contrato (importado) o se
 * agrega a mano, y es el mismo plan que trabaja el módulo de Entregables.
 *
 * Acá vive para que el tablero deje de ser treinta tareas sueltas: cada
 * entregable es un paquete de trabajo con SUS tareas, y al elegir uno el
 * tablero se queda solo con ellas.
 */
const deliverables = ref([]);
const contractPlanAvailable = ref(0);
const deliverableFilter = ref('all');
const newTaskDeliverableId = ref('');
const isImportingPlan = ref(false);
const showDeliverableForm = ref(false);
const deliverableForm = reactive({ title: '', dueDate: '' });
const deliverableSaving = ref(false);
const deliverableError = ref('');

// ------------------------------- Quién hace, quién revisa, pagos y archivos

/**
 * Lo que comparten entregables y actividades. Va aparte de `tasks` y de
 * `deliverables` porque trae los importes, que el servidor solo manda a quien
 * puede verlos.
 */
const work = ref({ deliverables: [], tasks: [] });
const openWorkRef = ref(null);

async function fetchWork() {
  const response = await apiFetch(`/api/projects/${props.id}/work`);
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || 'Error al obtener los responsables y archivos.');
  work.value = data;
}

const workById = computed(() => ({
  deliverables: new Map(work.value.deliverables.map((w) => [w.id, w])),
  tasks: new Map(work.value.tasks.map((w) => [w.id, w]))
}));

/**
 * El trabajo de una fila. En una actividad manda la fila del tablero, que es la
 * que cambia al arrastrarla; en un entregable su `status` es otra cosa (si se
 * entregó), así que solo cuenta lo del trabajo.
 */
function workOf(kind, row) {
  const entry = workById.value[kind].get(row.id);
  if (kind === 'tasks') return { ...entry, ...row };
  return entry || { id: row.id, title: row.title, status: 'pendiente', files: [] };
}

/** Una actividad se cobra y se entrega con su entregable; suelta, con ninguno. */
function deliveryOf(task) {
  const parent = deliverableById.value.get(task.deliverable_id);
  return { clientPayment: parent?.client_payment || null, delivered: parent ? parent.status === 'entregado' : null };
}

function openWork(kind, row) {
  openWorkRef.value = { kind, id: row.id };
}

/** Se arma en cada lectura: tras marcar la entrega, el modal abierto lo refleja. */
const openWorkItem = computed(() => {
  if (!openWorkRef.value) return null;
  const { kind, id } = openWorkRef.value;
  const row = (kind === 'tasks' ? tasks : deliverables).value.find((item) => item.id === id);
  if (!row) return null;
  const delivery = kind === 'tasks'
    ? deliveryOf(row)
    : { clientPayment: row.client_payment, delivered: row.status === 'entregado' };
  return { kind, id, props: { item: workOf(kind, row), ...delivery } };
});

async function refreshWork() {
  try {
    await Promise.all([fetchTasks(), fetchDeliverables()]);
  } catch (err) {
    alert('Se guardó, pero no se pudo actualizar la pantalla: ' + err.message);
  }
}

/** Relee avances y pagos tras un cambio que YA se guardó: si falla, no se deshace. */
function refreshPlan() {
  fetchDeliverables().catch((err) => console.warn('No se pudo releer el plan de entregas:', err.message));
}

/** Lo que cobra cada quien por trabajo, en céntimos hasta el final. */
const workPay = computed(() => {
  const cents = new Map();
  let total = 0;
  for (const item of [...work.value.deliverables, ...work.value.tasks]) {
    for (const side of ['assignee', 'reviewer']) {
      const cost = Math.round(Number(item[`${side}_cost`] || 0) * 100);
      if (!cost) continue;
      total += cost;
      const own = cents.get(item[`${side}_user_id`]) || { total: 0, settled: 0 };
      own.total += cost;
      if (item[`${side}_settled_at`]) own.settled += cost;
      cents.set(item[`${side}_user_id`], own);
    }
  }
  const byUser = new Map([...cents].map(([id, own]) => [id, { total: own.total / 100, settled: own.settled / 100 }]));
  return { total: total / 100, byUser };
});

/*
 * Atar la cuota decide si el trabajo se puede entregar, así que pide el mismo
 * permiso que el módulo de Entregables y no el de ver proyectos.
 */
const canLinkIncome = computed(() => hasPermission('deliverables.view'));
const linkingIncomeId = ref(null);
const INCOME_STATE = { verificado: 'pagada', pagado: 'pago en revisión', pendiente: 'sin pagar' };

/** Por su posición en el cronograma: el texto `cuota` puede quedar desfasado. */
function paymentOption(payment, index) {
  const due = payment.due_date ? ` (${formatDate(payment.due_date)})` : '';
  return `Cuota ${index + 1} de ${payments.value.length}${due} · ${INCOME_STATE[payment.estado] || payment.estado}`;
}

async function linkIncome(deliverable, select) {
  linkingIncomeId.value = deliverable.id;
  try {
    const response = await apiFetch(`/api/deliverables/${deliverable.id}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ incomeId: select.value ? Number(select.value) : null })
    });
    if (!response.ok) throw new Error((await response.json()).error || 'No se pudo guardar la cuota.');
    await fetchDeliverables();
  } catch (err) {
    select.value = deliverable.income_id || '';
    alert('No se pudo guardar la cuota: ' + err.message);
  } finally {
    linkingIncomeId.value = null;
  }
}

const deliverableById = computed(() => new Map(deliverables.value.map((d) => [d.id, d])));

// ------------------------------------------------- LAS DOS VISTAS DE TAREAS

const TASK_VIEW_STORAGE_KEY = 'proyecto.vistaTareas';
const TASK_COLLAPSED_STORAGE_KEY = 'proyecto.gruposTareasPlegados';

/*
 * La vista elegida se recuerda entre visitas (entre `try`, porque en una
 * ventana privada el acceso lanza), igual que la de Entregables y la del
 * Setter Funnel: son dos maneras de mirar lo mismo, no un recorte que esconda
 * tareas.
 */
function readTaskStored(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    return raw === null ? fallback : raw;
  } catch {
    return fallback;
  }
}

function writeTaskStored(key, value) {
  try {
    localStorage.setItem(key, value);
  } catch {
    /* Ventana privada: se pierde al salir y no pasa nada más. */
  }
}

const storedTaskView = readTaskStored(TASK_VIEW_STORAGE_KEY, 'kanban');
const taskView = ref(storedTaskView === 'table' ? 'table' : 'kanban');

function setTaskView(mode) {
  taskView.value = mode;
  writeTaskStored(TASK_VIEW_STORAGE_KEY, mode);
}

/*
 * Lo plegado se guarda como JSON y no como una cadena con separador: las
 * claves llevan el id del entregable, y un JSON roto o de otra forma se
 * descarta entero —se vuelve a "nada plegado", que es el estado seguro—.
 */
function readTaskCollapsed() {
  try {
    const parsed = JSON.parse(readTaskStored(TASK_COLLAPSED_STORAGE_KEY, '[]'));
    return new Set(Array.isArray(parsed) ? parsed.filter((k) => typeof k === 'string') : []);
  } catch {
    return new Set();
  }
}

const collapsedTaskGroups = ref(readTaskCollapsed());

function isTaskGroupCollapsed(group) {
  return collapsedTaskGroups.value.has(group.key);
}

function toggleTaskGroup(group) {
  // Se reemplaza el Set en vez de mutarlo: Vue no reacciona a `.add()` sobre
  // un Set dentro de un ref.
  const next = new Set(collapsedTaskGroups.value);
  if (next.has(group.key)) next.delete(group.key);
  else next.add(group.key);
  collapsedTaskGroups.value = next;
  writeTaskStored(TASK_COLLAPSED_STORAGE_KEY, JSON.stringify([...next]));
}

/**
 * Las tareas agrupadas por entregable, que es lo que contesta la tabla.
 *
 * Se arman sobre `visibleTasks` —el MISMO conjunto que dibuja el Kanban— así
 * que el filtro por entregable de arriba recorta las dos por igual: el número
 * que dice la cabecera de un grupo y las filas que tiene debajo tienen que ser
 * lo mismo.
 *
 * El orden es el de `deliverables`, o sea el del plan de entregas, y las
 * tareas sueltas van al FINAL: son el trabajo interno que no le toca a ninguna
 * entrega (coordinar con el asesor, revisar formato) y ponerlas arriba daría
 * el primer lugar de la pantalla a lo que no se entrega.
 *
 * Un entregable sin tareas no sale en la tabla: su tarjeta de arriba ya dice
 * "Sin tareas todavía", y una fila de grupo vacía repetida cinco veces es
 * ruido entre los que sí tienen trabajo.
 */
const tasksByDeliverable = computed(() => {
  const porEntregable = new Map();
  const sueltas = [];

  for (const task of visibleTasks.value) {
    if (!task.deliverable_id) {
      sueltas.push(task);
      continue;
    }
    const key = String(task.deliverable_id);
    if (!porEntregable.has(key)) porEntregable.set(key, []);
    porEntregable.get(key).push(task);
  }

  const resumen = (items) => {
    const done = items.filter((t) => isWorkDone(t.status)).length;
    return {
      total: items.length,
      done,
      percent: items.length === 0 ? 0 : Math.round((done / items.length) * 100)
    };
  };

  const grupos = [];
  for (const item of deliverables.value) {
    const items = porEntregable.get(String(item.id));
    if (!items || items.length === 0) continue;
    grupos.push({
      key: `d${item.id}`,
      label: item.title,
      icon: '📦',
      hint: item.due_date ? `Fecha pactada: ${formatDate(item.due_date)}` : 'Sin fecha pactada',
      items,
      summary: resumen(items)
    });
  }

  if (sueltas.length > 0) {
    grupos.push({
      key: 'sueltas',
      label: 'Sin entregable',
      icon: '📄',
      hint: 'Trabajo interno que no cuelga de ninguna entrega.',
      items: sueltas,
      summary: resumen(sueltas)
    });
  }

  return grupos;
});

/**
 * Las tareas que el tablero muestra. `all` es todo; `none` son las tareas
 * internas que no cuelgan de ninguna entrega (coordinar con el asesor, revisar
 * formato) y que por eso no desaparecen del tablero.
 */
const visibleTasks = computed(() => {
  if (deliverableFilter.value === 'all') return tasks.value;
  if (deliverableFilter.value === 'none') return tasks.value.filter((t) => !t.deliverable_id);
  return tasks.value.filter((t) => Number(t.deliverable_id) === Number(deliverableFilter.value));
});

const looseTaskCount = computed(() => tasks.value.filter((t) => !t.deliverable_id).length);

const tasksByColumn = computed(() => {
  const grouped = {};
  for (const col of TASK_COLUMNS) grouped[col.key] = [];
  for (const task of visibleTasks.value) {
    (grouped[task.status] || grouped.pendiente).push(task);
  }
  return grouped;
});

const completedCount = computed(() => tasks.value.filter(t => isWorkDone(t.status)).length);
const deliveredCount = computed(() => deliverables.value.filter((d) => d.status === 'entregado').length);
const progressPercentage = computed(() => projectProgress(tasks.value, deliverables.value));

/**
 * A quién se le puede ofrecer el proyecto: el equipo operativo si es académico,
 * todo el panel si es empresarial (ver `src/data/projectRoles.js`).
 *
 * El líder y los colaboradores salen de la MISMA lista: son el mismo trabajo
 * repartido, y con dos listas el día que cambie la regla una pantalla ofrecería
 * a alguien que la otra no.
 */
const assignableTeam = computed(() => projectAssignees(teamDirectory.value, projectType.value));

/** ¿Se está ofreciendo el panel entero porque ningún rol se llama operativo? */
const assignableIsFallback = computed(
  () => projectAssigneesIsFallback(teamDirectory.value, projectType.value)
);

/**
 * El líder ya guardado se ofrece SIEMPRE, aunque su rol no sea operativo.
 *
 * Esto acota lo que se ofrece y no lo que es válido: hay proyectos con un líder
 * de otro rol puesto antes de que la regla existiera, y sin esto el desplegable
 * se mostraría en "Sin asignar" —diciendo que el proyecto no tiene líder cuando
 * sí lo tiene— y bastaría guardar cualquier otro campo para perderlo.
 */
const leaderOptions = computed(() => {
  const opciones = assignableTeam.value;
  const leaderId = project.value?.leader_id;
  if (!leaderId || opciones.some((m) => m.id === leaderId)) return opciones;
  const actual = teamDirectory.value.find((m) => m.id === leaderId);
  return actual ? [actual, ...opciones] : opciones;
});

const availableCollaborators = computed(() => {
  const collaboratorIds = new Set((project.value?.collaborators || []).map(c => c.id));
  return assignableTeam.value.filter(member => !collaboratorIds.has(member.id));
});

/* ------------------------------ Responsable de cada tarea ---------------- */

/**
 * El equipo del proyecto: el líder y sus colaboradores, en ese orden.
 *
 * Es la lista que se ofrece como responsable de una tarea, y sale de
 * `projectTeam.js` —el espejo de la regla del servidor— y no de
 * `assignableTeam`, que es otra pregunta: aquella es a quién se le puede DAR
 * el proyecto (todo el equipo operativo del panel) y esta es quién ya lo está
 * trabajando. Repartir una tarea entre cuarenta cuentas es cómo se termina con
 * trabajo a nombre de alguien que no abre este proyecto nunca.
 */
const projectTeam = computed(() => projectTeamMembers({
  leader: project.value?.leader_id
    ? { id: project.value.leader_id, name: project.value.leader_name }
    : null,
  collaborators: project.value?.collaborators || []
}));

/**
 * Las opciones de UNA tarea: el equipo, más su responsable actual cuando ya no
 * está en el equipo.
 *
 * Sin eso, cambiarle el líder al proyecto dejaría el desplegable en «Sin
 * responsable» diciendo que la tarea no tiene dueño cuando sí lo tiene — el
 * mismo cuidado que `leaderOptions`. Sale marcado para poder corregirlo; el
 * servidor acepta quitarlo pero no volver a ponerlo (409).
 */
function assigneeOptions(task) {
  const equipo = projectTeam.value;
  const actual = Number(task.assignee_user_id) || null;
  if (!actual || equipo.some((member) => member.id === actual)) return equipo;
  return [
    ...equipo,
    { id: actual, name: task.assignee_name || `Cuenta #${actual}`, role: 'externo', role_label: 'Ya no está en el equipo' }
  ];
}

/** Por qué la lista está vacía y qué hacer: un desplegable sin opciones parece roto. */
const emptyTeamNote = 'Este proyecto todavía no tiene líder ni colaboradores: '
  + 'asígnalos arriba, en «Equipo del Proyecto», para poder repartir las actividades.';

/**
 * Por qué la lista tiene a quien tiene. Las tres respuestas son distintas y se
 * arreglan distinto: un empresarial ofrece a todos, un académico ofrece al
 * equipo operativo, y un académico SIN ningún rol operativo ofrece a todos
 * porque la alternativa es un desplegable vacío — eso último hay que decirlo,
 * o parece que el filtro no está puesto.
 */
const assignableNote = computed(() => {
  if (projectType.value !== 'academico') {
    return 'Un proyecto empresarial lo puede llevar cualquier cuenta del panel.';
  }
  if (assignableIsFallback.value) {
    return 'Se muestran todas las cuentas: ningún perfil del panel se llama "Operativo". '
      + 'Crea ese perfil en Roles y Permisos para que la lista ofrezca solo al equipo operativo.';
  }
  return 'Un proyecto académico lo lleva el equipo operativo: solo se muestran los perfiles operativos.';
});

// ------------------------------------------------- Pagos al equipo

/**
 * Cuánto se le va a pagar al líder y a cada colaborador por este proyecto.
 *
 * Toda la tarjeta cuelga de `projects.pay` y no de `projects.view`: acá hay
 * importes, y la regla del módulo es que en Proyectos no se muestran. Sin el
 * permiso no se dibuja nada y tampoco se pide la ruta —un 403 por una tarjeta
 * que no se ve solo ensucia la consola y haría fallar la carga entera—.
 */
const canSeeTeamPay = computed(() => hasPermission('projects.pay'));
const teamPay = ref([]);
const teamPayTotals = ref({ total: 0, conMonto: 0, sinAsignar: 0 });
const teamPayError = ref('');
const teamPaySaving = ref(null);

/** Lo guardado (`amount`, `notes`) y lo que se está escribiendo, por separado. */
function teamPayRow(member) {
  return {
    ...member,
    amountInput: member.amount === null || member.amount === undefined ? '' : String(member.amount),
    notesInput: member.notes || ''
  };
}

/**
 * Vuelca lo que devolvió el servidor conservando lo que haya a medio escribir
 * en las OTRAS filas: la respuesta trae la lista entera, y pisarla tal cual le
 * borraría al usuario el monto que acaba de teclear en el renglón de al lado.
 */
function applyTeamPayRoster(data, savedUserId = null) {
  const previas = new Map(teamPay.value.map((row) => [row.user_id, row]));
  teamPay.value = (data.members || []).map((member) => {
    const fresca = teamPayRow(member);
    const previa = previas.get(member.user_id);
    if (!previa || member.user_id === savedUserId || !teamPayDirty(previa)) return fresca;
    return { ...fresca, amountInput: previa.amountInput, notesInput: previa.notesInput };
  });
  teamPayTotals.value = data.totals || { total: 0, conMonto: 0, sinAsignar: 0 };
}

async function fetchTeamPayments() {
  if (!canSeeTeamPay.value) return;
  const response = await apiFetch(`/api/projects/${props.id}/team-payments`);
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || 'Error al obtener los pagos al equipo.');
  applyTeamPayRoster(data);
}

/**
 * Relee la tarjeta después de un cambio de equipo. Nunca puede tumbar la
 * acción que la provocó —agregar un colaborador salió bien aunque esta
 * lectura falle—, así que el error se queda en la tarjeta.
 */
async function refreshTeamPayments() {
  if (!canSeeTeamPay.value) return;
  try {
    await fetchTeamPayments();
  } catch (err) {
    teamPayError.value = err.message;
  }
}

/** ¿Lo escrito dice algo distinto de lo guardado? De esto depende el botón. */
function teamPayDirty(row) {
  const escrito = String(row.amountInput).trim();
  const monto = escrito === '' ? null : Number(escrito);
  const nota = row.notesInput.trim() || null;
  return monto !== row.amount || nota !== (row.notes || null);
}

async function saveTeamPay(row) {
  if (isLocked.value || teamPaySaving.value || !teamPayDirty(row)) return;
  teamPaySaving.value = row.user_id;
  teamPayError.value = '';
  try {
    const escrito = String(row.amountInput).trim();
    const response = await apiFetch(`/api/projects/${props.id}/team-payments/${row.user_id}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ amount: escrito === '' ? null : escrito, notes: row.notesInput })
    });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || 'No se pudo guardar el pago al equipo.');
    applyTeamPayRoster(data, row.user_id);
  } catch (err) {
    teamPayError.value = err.message;
  } finally {
    teamPaySaving.value = null;
  }
}

/**
 * Quita el monto acordado. Se pregunta porque es un dato que alguien escribió
 * y no se puede recuperar, igual que al borrar la banda de calidad de una
 * reunión.
 */
async function removeTeamPay(row) {
  if (isLocked.value) return;
  if (!window.confirm(`¿Quitar el pago acordado de ${row.name} en este proyecto?`)) return;
  teamPaySaving.value = row.user_id;
  teamPayError.value = '';
  try {
    const response = await apiFetch(`/api/projects/${props.id}/team-payments/${row.user_id}`, { method: 'DELETE' });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || 'No se pudo quitar el pago al equipo.');
    applyTeamPayRoster(data, row.user_id);
  } catch (err) {
    teamPayError.value = err.message;
  } finally {
    teamPaySaving.value = null;
  }
}

const isOverdue = computed(() => {
  if (!project.value?.deadline) return false;
  if (['Entregado', 'Cancelado'].includes(project.value.status)) return false;
  return new Date(project.value.deadline) < new Date(new Date().toDateString());
});

async function fetchProject() {
  const response = await apiFetch(`/api/projects/${props.id}`);
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || 'Error al obtener el proyecto.');
  project.value = data.project;
  deadlineInput.value = toDateInputValue(data.project.deadline);
}

async function fetchTasks() {
  const response = await apiFetch(`/api/projects/${props.id}/tasks`);
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || 'Error al obtener las actividades.');
  tasks.value = data.tasks || [];
}

async function fetchDeliverables() {
  // Los dos juntos: un entregable sin sus responsables se vería sin repartir.
  const [response] = await Promise.all([apiFetch(`/api/projects/${props.id}/deliverables`), fetchWork()]);
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || 'Error al obtener los entregables.');
  deliverables.value = data.deliverables || [];
  contractPlanAvailable.value = data.contract_plan_available || 0;

  // Si el entregable que se estaba mirando ya no está, el tablero vuelve a
  // mostrarlo todo en vez de quedarse vacío sin decir por qué.
  if (deliverableFilter.value !== 'all' && deliverableFilter.value !== 'none'
    && !deliverables.value.some((d) => Number(d.id) === Number(deliverableFilter.value))) {
    deliverableFilter.value = 'all';
  }
}

async function addDeliverable() {
  const title = deliverableForm.title.trim();
  if (!title) return;
  deliverableSaving.value = true;
  deliverableError.value = '';
  try {
    const response = await apiFetch(`/api/projects/${props.id}/deliverables`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ title, dueDate: deliverableForm.dueDate || null })
    });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || 'No se pudo agregar el entregable.');
    Object.assign(deliverableForm, { title: '', dueDate: '' });
    showDeliverableForm.value = false;
    await fetchDeliverables();
  } catch (err) {
    deliverableError.value = err.message;
  } finally {
    deliverableSaving.value = false;
  }
}

/**
 * Quita un entregable del plan. Las tareas que colgaban de él NO se borran:
 * quedan sueltas en el tablero, porque sacar algo del plan no puede borrar el
 * trabajo que ya se hizo. El aviso lo dice para que nadie lo descubra después.
 */
async function removeDeliverable(deliverable) {
  const withTasks = deliverable.task_total > 0
    ? `\n\nSus ${deliverable.task_total} actividad(es) NO se borran: quedan sueltas en el tablero.`
    : '';
  if (!window.confirm(`¿Quitar "${deliverable.title}" del plan de entregas?${withTasks}`)) return;

  try {
    const response = await apiFetch(`/api/projects/${props.id}/deliverables/${deliverable.id}`, { method: 'DELETE' });
    if (!response.ok) throw new Error((await response.json()).error || 'No se pudo quitar el entregable.');
    await Promise.all([fetchDeliverables(), fetchTasks()]);
  } catch (err) {
    alert('No se pudo quitar el entregable: ' + err.message);
  }
}

async function importContractPlan() {
  isImportingPlan.value = true;
  try {
    const response = await apiFetch(`/api/projects/${props.id}/deliverables/import`, { method: 'POST' });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || 'No se pudo importar el cronograma del contrato.');
    await fetchDeliverables();
  } catch (err) {
    alert('No se pudo importar: ' + err.message);
  } finally {
    isImportingPlan.value = false;
  }
}

/** Mueve una tarea a otro entregable del proyecto, o la deja suelta. */
async function moveTaskToDeliverable(task, deliverableId) {
  const previous = task.deliverable_id;
  task.deliverable_id = deliverableId ? Number(deliverableId) : null;
  try {
    const response = await apiFetch(`/api/tasks/${task.id}/deliverable`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ deliverableId: deliverableId || null })
    });
    if (!response.ok) throw new Error((await response.json()).error || 'No se pudo mover la actividad.');
    await fetchDeliverables();
  } catch (err) {
    task.deliverable_id = previous;
    alert('No se pudo mover la actividad: ' + err.message);
  }
}

/**
 * Pone o quita el responsable de una tarea.
 *
 * Se escribe la fila en memoria y no se recarga la lista: recargarla
 * devolvería el tablero al principio y perdería el grupo que esté plegado.
 * El avance del entregable no cambia —quién la hace no mueve el porcentaje—,
 * así que tampoco hay que volver a pedir el plan.
 */
async function assignTask(task, userId) {
  const previousId = task.assignee_user_id;
  const previousName = task.assignee_name;
  const assigneeUserId = userId ? Number(userId) : null;

  task.assignee_user_id = assigneeUserId;
  task.assignee_name = assigneeUserId
    ? (projectTeam.value.find((member) => member.id === assigneeUserId)?.name || previousName)
    : null;

  try {
    const response = await apiFetch(`/api/tasks/${task.id}/assignee`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ assigneeUserId })
    });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || 'No se pudo asignar el responsable.');
    Object.assign(task, data.task);
    refreshPlan();
  } catch (err) {
    task.assignee_user_id = previousId;
    task.assignee_name = previousName;
    alert('No se pudo asignar el responsable: ' + err.message);
  }
}

async function fetchUpdates() {
  const response = await apiFetch(`/api/projects/${props.id}/updates`);
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || 'Error al obtener la línea de tiempo.');
  updates.value = data.updates || [];
}

/** Cronograma del proyecto: alimenta el selector "se libera con la cuota…". */
async function fetchPayments() {
  const response = await apiFetch(`/api/projects/${props.id}/payments`);
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || 'Error al obtener el cronograma de pagos.');
  payments.value = data.payments || [];
}

/**
 * Borra un hito publicado. Se confirma porque el adjunto se va con él: el
 * archivo se elimina del disco y el cliente deja de verlo en su portal.
 */
async function removeUpdate(update) {
  const label = update.attachment_original_name
    ? `"${update.content.slice(0, 60)}" y su adjunto ${update.attachment_original_name}`
    : `"${update.content.slice(0, 60)}"`;
  if (!window.confirm(`¿Eliminar ${label}?

El cliente dejará de verlo en su portal y no se puede deshacer.`)) return;

  deletingUpdateId.value = update.id;
  try {
    const response = await apiFetch(`/api/project-updates/${update.id}`, { method: 'DELETE' });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || 'No se pudo eliminar la actualización.');
    updates.value = updates.value.filter((u) => u.id !== update.id);
  } catch (err) {
    alert('No se pudo eliminar la actualización: ' + err.message);
  } finally {
    deletingUpdateId.value = null;
  }
}

async function fetchTemplates() {
  const response = await apiFetch('/api/task-templates');
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || 'Error al obtener las plantillas de actividades.');
  templates.value = data.templates || [];
  templateUniversities.value = data.universities || [];
}

async function fetchTeamDirectory() {
  const response = await apiFetch('/api/team-directory');
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || 'Error al obtener el directorio de equipo.');
  teamDirectory.value = data.users || [];
}

async function loadAll() {
  loadError.value = '';
  try {
    await Promise.all([
      fetchProject(), fetchTasks(), fetchDeliverables(), fetchUpdates(), fetchPayments(),
      fetchTeamDirectory(), fetchTemplates(), fetchTeamPayments()
    ]);
  } catch (err) {
    loadError.value = err.message;
  }
}

function toDateInputValue(value) {
  if (!value) return '';
  return String(value).slice(0, 10);
}

async function saveDeadline() {
  try {
    const response = await apiFetch(`/api/projects/${props.id}/deadline`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ deadline: deadlineInput.value || null })
    });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || 'Error al guardar el plazo.');
    project.value = { ...project.value, ...data.project };
  } catch (err) {
    alert('No se pudo guardar el plazo: ' + err.message);
  }
}

async function saveLeader(userId) {
  try {
    const response = await apiFetch(`/api/projects/${props.id}/leader`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ userId: userId || null })
    });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || 'Error al asignar el líder.');
    project.value = { ...project.value, ...data.project };
    // La tarjeta de pagos ES el equipo: si cambia quién lo lleva, cambia a
    // quién hay que pagarle y con qué papel.
    await refreshTeamPayments();
  } catch (err) {
    alert('No se pudo asignar el líder: ' + err.message);
  }
}

async function addCollaborator() {
  if (!collaboratorToAdd.value) return;
  try {
    const response = await apiFetch(`/api/projects/${props.id}/collaborators`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ userId: collaboratorToAdd.value })
    });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || 'Error al agregar el colaborador.');
    project.value = { ...project.value, ...data.project };
    collaboratorToAdd.value = '';
    await refreshTeamPayments();
  } catch (err) {
    alert('No se pudo agregar el colaborador: ' + err.message);
  }
}

async function removeCollaborator(userId) {
  try {
    const response = await apiFetch(`/api/projects/${props.id}/collaborators/${userId}`, { method: 'DELETE' });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || 'Error al quitar el colaborador.');
    project.value = { ...project.value, ...data.project };
    await refreshTeamPayments();
  } catch (err) {
    alert('No se pudo quitar el colaborador: ' + err.message);
  }
}

function onFileSelected(event) {
  newUpdateFile.value = event.target.files[0] || null;
}

async function publishUpdate() {
  const content = newUpdateContent.value.trim();
  if (!content) return;
  isPublishing.value = true;
  try {
    const formData = new FormData();
    formData.append('content', content);
    if (newUpdateFile.value) formData.append('attachment', newUpdateFile.value);
    if (newUpdateFile.value && newUpdateIncomeId.value) formData.append('incomeId', newUpdateIncomeId.value);

    const response = await apiFetch(`/api/projects/${props.id}/updates`, {
      method: 'POST',
      body: formData
    });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || 'Error al publicar la actualización.');

    updates.value.unshift(data.update);
    newUpdateContent.value = '';
    newUpdateFile.value = null;
    newUpdateIncomeId.value = '';
    const fileInput = document.querySelector('.update-file-input');
    if (fileInput) fileInput.value = '';
  } catch (err) {
    alert('No se pudo publicar la actualización: ' + err.message);
  } finally {
    isPublishing.value = false;
  }
}

async function downloadAttachment(update) {
  try {
    const response = await apiFetch(`/api/project-updates/${update.id}/attachment`);
    if (!response.ok) throw new Error('Error al descargar el archivo.');
    const blob = await response.blob();
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = update.attachment_original_name || 'archivo';
    link.click();
    URL.revokeObjectURL(url);
  } catch (err) {
    alert('No se pudo descargar el adjunto: ' + err.message);
  }
}

/** Fecha corta de una cuota ("12 oct 2026"); las del backend vienen como YYYY-MM-DD. */
function formatDate(value) {
  if (!value) return 'sin fecha';
  const [y, m, d] = String(value).slice(0, 10).split('-').map(Number);
  if (!y || !m || !d) return 'sin fecha';
  return new Date(y, m - 1, d).toLocaleDateString('es-PE', { day: '2-digit', month: 'short', year: 'numeric' });
}

function formatDateTime(isoStr) {
  if (!isoStr) return '';
  return new Date(isoStr).toLocaleString('es-PE', { dateStyle: 'medium', timeStyle: 'short' });
}

function formatFileSize(bytes) {
  if (!bytes) return '';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

async function addTask() {
  const title = newTaskTitle.value.trim();
  if (!title) return;
  try {
    const response = await apiFetch(`/api/projects/${props.id}/tasks`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ title, deliverableId: newTaskDeliverableId.value || null })
    });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || 'Error al crear la actividad.');
    tasks.value.push(data.task);
    newTaskTitle.value = '';
    // El entregable elegido se mantiene: al desglosar una entrega se cargan
    // varias tareas seguidas, y volver a elegirlo cada vez sobra.
    if (data.task.deliverable_id) await fetchDeliverables();
  } catch (err) {
    alert('No se pudo agregar la actividad: ' + err.message);
  }
}

/*
 * Lo que se está escribiendo en el alta rápida de cada grupo, y cuál se está
 * guardando.
 *
 * Es un mapa por grupo y no un solo campo compartido: con uno solo, escribir
 * en un grupo haría aparecer el texto en todos los demás, y la tarea que se
 * empezó a escribir en "Capítulo 2" se perdería al bajar a cargar una en
 * "Capítulo 3".
 */
const quickTask = reactive({});
const quickTaskSaving = ref(null);

/**
 * Crea una tarea desde el pie de un grupo, ya colgada de SU entregable.
 *
 * Reusa el mismo endpoint que el formulario de arriba; lo único que cambia es
 * de dónde sale el entregable — del grupo y no de un desplegable que hay que
 * acordarse de elegir, que es el dato que más se termina corrigiendo después
 * fila por fila.
 *
 * El campo se vacía solo al guardar bien y el foco se queda donde está: las
 * tareas de una entrega se cargan de a cinco seguidas.
 */
async function addTaskToGroup(group) {
  if (isLocked.value) return;
  const title = String(quickTask[group.key] || '').trim();
  if (!title || quickTaskSaving.value) return;

  // El grupo de las sueltas no tiene entregable; los demás llevan su id en la
  // clave (`d12`), que es de donde sale sin tener que arrastrar el objeto.
  const deliverableId = group.key === 'sueltas' ? null : Number(group.key.slice(1));

  quickTaskSaving.value = group.key;
  try {
    const response = await apiFetch(`/api/projects/${props.id}/tasks`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ title, deliverableId })
    });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || 'Error al crear la actividad.');
    tasks.value.push(data.task);
    quickTask[group.key] = '';
    // El avance del entregable lo calcula el servidor: hay que volver a pedirlo
    // o la cabecera del grupo seguiría diciendo el porcentaje de antes.
    if (data.task.deliverable_id) await fetchDeliverables();
  } catch (err) {
    alert('No se pudo agregar la actividad: ' + err.message);
  } finally {
    quickTaskSaving.value = null;
  }
}

async function removeTask(task) {
  const previousTasks = tasks.value;
  tasks.value = tasks.value.filter(t => t.id !== task.id);
  try {
    const response = await apiFetch(`/api/tasks/${task.id}`, { method: 'DELETE' });
    if (!response.ok) throw new Error((await response.json()).error || 'Error al eliminar la actividad.');
    refreshPlan();
  } catch (err) {
    tasks.value = previousTasks;
    alert('No se pudo eliminar la actividad: ' + err.message);
  }
}

async function toggleComplete(task, checked) {
  await moveTaskToStatus(task, checked ? 'completado' : 'pendiente');
}

function onDragStart(task) {
  draggedTask.value = task;
}

function onColumnDragLeave(colKey) {
  if (hoveredColumn.value === colKey) hoveredColumn.value = null;
}

function onDrop(columnKey) {
  hoveredColumn.value = null;
  const task = draggedTask.value;
  draggedTask.value = null;
  if (!task || task.status === columnKey) return;
  moveTaskToStatus(task, columnKey);
}

async function moveTaskToStatus(task, newStatus) {
  const previousStatus = task.status;
  task.status = newStatus;
  try {
    const response = await apiFetch(`/api/tasks/${task.id}/status`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status: newStatus })
    });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || 'Error al actualizar la actividad.');
    task.status = data.task.status;
    if (task.deliverable_id) refreshPlan();
  } catch (err) {
    task.status = previousStatus;
    alert('No se pudo actualizar la actividad: ' + err.message);
  }
}

/* El catálogo de estados vive en `projectStatus.js`: lo comparten esta ficha y
   el tablero de Proyectos, y estaba escrito en las dos. */
const statusClass = projectStatusClass;

function progressColor(percentage) {
  if (percentage >= 100) return '#2F7D5A';
  if (percentage >= 50) return '#56624A';
  if (percentage > 0) return '#C9922E';
  return 'var(--surface-4)';
}

// ----------------------------------------------------- PLANTILLAS DE TAREAS

/** Búsqueda por nombre y universidad sobre las plantillas ya cargadas. */
const filteredTemplates = computed(() => {
  const term = templateSearch.value.trim().toLowerCase();
  const uni = templateUniversity.value;
  return templates.value.filter((template) => {
    if (uni && template.university !== uni) return false;
    return !term || template.name.toLowerCase().includes(term);
  });
});

/**
 * Plantilla que se ofrece por defecto en un proyecto sin tareas: la de su
 * universidad si existe, si no la general, y como último recurso la más usada.
 * El backend ya devuelve la lista ordenada por uso.
 */
const suggestedTemplate = computed(() => {
  if (tasks.value.length > 0 || templates.value.length === 0) return null;
  const university = String(project.value?.university || '').trim().toLowerCase();
  if (university) {
    const match = templates.value.find((t) => String(t.university || '').trim().toLowerCase() === university);
    if (match) return match;
  }
  return templates.value.find((t) => !t.university) || templates.value[0];
});

function openTemplates() {
  templateError.value = '';
  // Se entra filtrando por la universidad del proyecto: es lo que se busca
  // el 90% de las veces.
  const university = String(project.value?.university || '').trim();
  templateUniversity.value = templateUniversities.value.includes(university) ? university : '';
  newTemplate.university = university;
  showTemplates.value = true;
}

async function importTemplate(template) {
  isImporting.value = true;
  templateError.value = '';
  try {
    const response = await apiFetch(`/api/projects/${props.id}/tasks/import`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ templateId: template.id })
    });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || 'No se pudo importar la plantilla.');
    tasks.value = data.tasks || [];
    showTemplates.value = false;
    await fetchTemplates();
  } catch (err) {
    templateError.value = err.message;
    if (!showTemplates.value) alert(err.message);
  } finally {
    isImporting.value = false;
  }
}

async function saveCurrentAsTemplate() {
  isSavingTemplate.value = true;
  templateError.value = '';
  try {
    const response = await apiFetch('/api/task-templates', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        projectId: props.id,
        name: newTemplate.name,
        university: newTemplate.university || null,
        academicLevel: project.value?.academic_level || null
      })
    });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || 'No se pudo guardar la plantilla.');
    newTemplate.name = '';
    await fetchTemplates();
  } catch (err) {
    templateError.value = err.message;
  } finally {
    isSavingTemplate.value = false;
  }
}

async function deleteTemplate(template) {
  if (!window.confirm(`¿Eliminar la plantilla "${template.name}"? Los proyectos que ya la usaron no se tocan.`)) return;
  templateError.value = '';
  try {
    const response = await apiFetch(`/api/task-templates/${template.id}`, { method: 'DELETE' });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || 'No se pudo eliminar la plantilla.');
    await fetchTemplates();
  } catch (err) {
    templateError.value = err.message;
  }
}

onMounted(() => {
  loadAll();
});

/*
 * Pasar de un proyecto a otro desde la columna de la izquierda tiene que
 * recargar la ficha.
 *
 * Antes no hacía falta: se entraba desde una lista a pantalla completa, así que
 * cada ficha era un montaje nuevo y `onMounted` alcanzaba. Con el maestro-
 * detalle se navega de `/admin/projects/7` a `/admin/projects/12` sin salir de
 * la misma ruta, y Vue Router **reutiliza la instancia** —solo cambia el
 * parámetro—, con lo que `onMounted` no se vuelve a disparar y la ficha se
 * queda mostrando el proyecto anterior mientras la lista marca el nuevo. Dos
 * pantallas diciendo cosas distintas sobre la misma persona es el peor
 * resultado posible: lo que se ve parece el proyecto elegido.
 *
 * Lo que es de ESTE proyecto se reinicia antes de traer el siguiente. El filtro
 * por entregable es el que más importa: guarda el id de un entregable del
 * proyecto anterior, y arrastrado al nuevo deja el tablero de tareas vacío sin
 * decir por qué.
 */
watch(() => props.id, () => {
  deliverableFilter.value = 'all';
  openWorkRef.value = null;
  work.value = { deliverables: [], tasks: [] };
  newTaskTitle.value = '';
  newTaskDeliverableId.value = '';
  draggedTask.value = null;
  hoveredColumn.value = null;
  loadError.value = '';
  loadAll();
});

/*
 * Guardar en el modal de edición —que vive en la columna de la izquierda—
 * cambia el tema, el cliente, el tipo o la fecha de ESTE proyecto, así que la
 * ficha tiene que volver a leerlo o se queda mostrando lo viejo al lado de una
 * lista que ya dice lo nuevo.
 *
 * Se recarga solo el proyecto y no todo (`loadAll`): las tareas, los
 * entregables y la línea de tiempo no los toca ese modal, y volver a pedirlos
 * serían cuatro consultas para refrescar un título.
 */
if (projectsVersion) watch(projectsVersion, () => fetchProject());
</script>

<style scoped>
/*
 * La ficha vive dentro del módulo de Proyectos, a la derecha de la columna con
 * la lista, así que el aire lateral ya lo pone esa rejilla: acá solo queda el
 * de arriba y abajo. Con el padding horizontal de una pantalla completa, la
 * ficha quedaba con el doble de margen que la columna de al lado.
 */
.project-detail-page {
  padding: 0 0 var(--page-pb);
  width: 100%;
  box-sizing: border-box;
}

/* --- Las dos vistas de tareas -------------------------------------------- */

.tasks-viewbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.6rem;
  flex-wrap: wrap;
  margin-bottom: 0.5rem;
}

.tasks-viewbar-title {
  margin: 0;
  font-size: 0.95rem;
  color: var(--accent-cyan);
}

.tasks-viewbar-modes {
  display: inline-flex;
  border: 1px solid var(--border-color);
  border-radius: var(--radius-sm);
  overflow: hidden;
  background: var(--bg-card);
}

.tasks-viewbar-mode {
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

.tasks-viewbar-mode + .tasks-viewbar-mode { border-left: 1px solid var(--border-color); }
.tasks-viewbar-mode:hover { background: var(--surface-1); color: var(--text-sub); }

/* El elegido va con el tinte del primario y el texto en `--on-tint-strong`,
   el token hecho para leerse sobre ese tinte: en blanco sobre el primario
   sólido no se puede, porque en el tema oscuro el primario se aclara
   (#9EBA4B) y el blanco encima no llega ni a 2:1. */
.tasks-viewbar-mode.is-on {
  background: rgba(111, 129, 37, 0.14);
  color: var(--on-tint-strong);
}

/* --- La tabla de tareas --------------------------------------------------- */

.tasks-table-panel { padding: 0; overflow-x: auto; margin-bottom: 1.5rem; }

/*
 * `table-layout: fixed` es lo que hace que los anchos los manden los `<th>` y
 * no el contenido: sin esto el título de una tarea larga se come la tabla y
 * las columnas bailan al filtrar por entregable.
 */
.tasks-table {
  width: 100%;
  min-width: 760px;
  border-collapse: collapse;
  table-layout: fixed;
  font-size: 0.82rem;
}

.tt-col-task { width: 42%; }
.tt-col-status { width: 15%; }
.tt-col-deliverable { width: 20%; }
.tt-col-assignee { width: 17%; }
.tt-col-actions { width: 6%; }

.tt-sr-only {
  position: absolute;
  width: 1px;
  height: 1px;
  overflow: hidden;
  clip: rect(0 0 0 0);
  white-space: nowrap;
}

.tasks-table th {
  text-align: left;
  color: var(--text-muted);
  font-weight: 600;
  font-size: 0.68rem;
  text-transform: uppercase;
  letter-spacing: 0.04em;
  padding: 0.45rem 0.6rem;
  border-bottom: 1px solid var(--border-color);
  background: var(--bg-card-solid);
  position: sticky;
  top: 0;
  z-index: 2;
}

.tasks-table th + th { border-left: 1px solid var(--border-color); }

.tasks-table td {
  padding: 0;
  height: 2.3rem;
  border-bottom: 1px solid var(--border-color);
  vertical-align: middle;
}

/*
 * El color del texto lo pone la FILA y no la celda: la celda de estado se
 * pinta con `.task-status-*`, que es una clase de 0,1,0, y `.tasks-table td`
 * es 0,1,1 — puesto en la celda le ganaría a la paleta y el estado quedaría
 * con texto oscuro sobre su relleno oscuro.
 */
.tt-row { color: var(--text-sub); transition: background 0.12s ease; }
.tt-row td { padding: 0 0.6rem; }
.tt-row td + td { border-left: 1px solid var(--border-color); }
.tt-row:hover { background: var(--surface-1); }

/* --- Cabecera de grupo (el entregable) ----------------------------------- */

.tt-group-row td { padding: 0; background: var(--surface-1); }
.tt-group + .tt-group .tt-group-row td { border-top: 1px solid var(--border-color); }

.tt-group-head {
  display: flex;
  align-items: center;
  gap: 0.5rem;
  width: 100%;
  padding: 0.35rem 0.6rem;
  border: none;
  background: transparent;
  font-family: var(--font-body);
  text-align: left;
  cursor: pointer;
}

.tt-group-head:hover { background: var(--surface-2); }

.tt-group-caret {
  color: var(--text-muted);
  font-size: 0.65rem;
  transition: transform 0.15s ease;
}

.tt-group-head.is-collapsed .tt-group-caret { transform: rotate(-90deg); }

.tt-group-name {
  font-size: 0.82rem;
  font-weight: 700;
  color: var(--text-main);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  max-width: 45%;
}

.tt-group-count { font-size: 0.72rem; color: var(--text-muted); white-space: nowrap; }

.tt-group-bar {
  flex: 1;
  min-width: 2.5rem;
  max-width: 8rem;
  height: 5px;
  border-radius: 9999px;
  background: var(--surface-3);
  overflow: hidden;
}

.tt-group-bar-fill { display: block; height: 100%; border-radius: 9999px; }

.tt-group-percent {
  font-family: var(--font-mono);
  font-variant-numeric: tabular-nums;
  font-size: 0.72rem;
  color: var(--text-muted);
}

/* La franja del entregable al borde de la fila: es lo que hace que un grupo se
   lea como un bloque y no como filas sueltas. */
.tt-cell-task { position: relative; }

.tt-rail {
  position: absolute;
  left: 0;
  top: 0;
  bottom: 0;
  width: 3px;
  background: var(--border-strong);
}

.tt-row td.tt-cell-task { padding-left: 1rem; }

.tt-check {
  display: flex;
  align-items: center;
  gap: 0.45rem;
  cursor: pointer;
  min-width: 0;
}

.tt-check input { flex: 0 0 auto; cursor: pointer; }

.tt-task-title {
  min-width: 0;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  color: var(--text-main);
}

.tt-task-title.is-done { text-decoration: line-through; opacity: 0.6; }

/*
 * La celda de estado va rellena de color con el nombre escrito encima: es la
 * columna que se barre de un vistazo. Los rellenos son los MISMOS tokens
 * de la paleta de estados del módulo (`--status-fill-*`) y no una segunda
 * paleta para la misma idea: el gris claro de "todavía no empezó", el ámbar de
 * "en marcha", el azul de "hecho" y el verde de "revisado" ya están validados ahí.
 */
.tt-row td.tt-cell-status { padding: 0; text-align: center; }

.task-status-pendiente { background: var(--status-fill-creado); color: #2B3026; }
.task-status-en_progreso { background: var(--status-fill-iniciado); color: #3A2A05; }
.task-status-completado { background: var(--status-fill-activo); color: #10324F; }
.task-status-revisado { background: var(--status-fill-entregado); color: #FFFFFF; }

.tt-status-select {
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
  cursor: pointer;
  appearance: none;
}

.tt-status-select:hover:not(:disabled) { filter: brightness(1.06); }
.tt-status-select:disabled { cursor: not-allowed; }
/* El foco tiene que verse sobre los tres rellenos: un contorno del color del
   panel desaparecería sobre el verde. */
.tt-status-select:focus-visible { outline: 2px solid var(--text-main); outline-offset: -3px; }

/* El desplegable se abre con los colores del sistema y no con los de la celda:
   en una lista de opciones, tres rellenos se leen peor que tres líneas. */
.tt-status-select option {
  background: var(--bg-card-solid);
  color: var(--text-main);
  font-weight: 500;
}

.tt-cell-actions { text-align: center; }
.tt-muted { color: var(--text-muted); }

.tt-delete {
  border: 1px solid transparent;
  background: transparent;
  border-radius: var(--radius-sm);
  padding: 0.1rem 0.35rem;
  color: var(--text-muted);
  font-size: 0.8rem;
  cursor: pointer;
  opacity: 0;
  transition: opacity 0.12s ease, color 0.12s ease;
}

/* El ✕ aparece al pasar por encima de la fila: con cuarenta tareas, cuarenta
   cruces a la vista son cuarenta invitaciones a borrar algo por error. Se
   queda visible al enfocarlo con el teclado. */
.tt-row:hover .tt-delete,
.tt-delete:focus-visible { opacity: 1; }
.tt-delete:hover { color: var(--accent-rose); border-color: var(--border-color); }

/* --- Alta rápida al pie del grupo ---------------------------------------- */

.tt-add-row td {
  padding: 0;
  background: var(--bg-card);
  border-bottom: 1px solid var(--border-color);
}

.tt-add {
  display: flex;
  align-items: center;
  gap: 0.4rem;
  padding: 0.2rem 0.6rem 0.2rem 1rem;
}

.tt-add-plus { color: var(--text-muted); font-size: 0.85rem; flex: 0 0 auto; }

/*
 * El campo se ve como texto suelto hasta que se lo usa: una caja con borde
 * repetida al pie de cada grupo compite con las tareas de verdad, que es lo
 * que hay que leer. Al enfocarlo aparece el borde, que es cuando importa saber
 * dónde empieza y termina.
 */
.tt-add-input {
  flex: 1;
  min-width: 0;
  padding: 0.3rem 0.4rem;
  border: 1px solid transparent;
  border-radius: var(--radius-sm);
  background: transparent;
  color: var(--text-main);
  font-family: var(--font-body);
  font-size: 0.82rem;
}

.tt-add-input::placeholder { color: var(--text-muted); }
.tt-add-input:hover:not(:disabled) { border-color: var(--border-color); }

.tt-add-input:focus {
  outline: none;
  border-color: var(--border-glow);
  background: var(--surface-1);
}

.tt-add-input:disabled { opacity: 0.6; cursor: wait; }

.tt-add-btn {
  flex: 0 0 auto;
  padding: 0.25rem 0.7rem;
  border: 1px solid rgba(111, 129, 37, 0.35);
  border-radius: var(--radius-sm);
  background: rgba(111, 129, 37, 0.14);
  color: var(--on-tint-strong);
  font-family: var(--font-body);
  font-size: 0.75rem;
  font-weight: 600;
  cursor: pointer;
}

.tt-add-btn:disabled { opacity: 0.6; cursor: wait; }

.tt-empty {
  padding: 2rem 1rem;
  text-align: center;
  color: var(--text-muted);
  font-size: 0.85rem;
}

/*
 * En el celular la tabla no se achica: se vuelve tarjetas, igual que Cobranzas
 * y el tablero de Proyectos. Cuatro columnas en 380 px solo se leen
 * arrastrándolas de lado.
 */
@media (max-width: 760px) {
  .tasks-table-panel { overflow-x: visible; padding: 0.6rem; }
  .tasks-table { min-width: 0; table-layout: auto; }
  .tasks-table thead { display: none; }
  .tasks-table, .tasks-table tbody, .tasks-table tr, .tasks-table td { display: block; width: 100%; }

  .tt-row {
    border: 1px solid var(--border-color);
    border-radius: var(--radius-md);
    background: var(--bg-card);
    padding: 0.6rem 0.75rem;
    margin-bottom: 0.6rem;
  }

  .tt-row td {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 0.6rem;
    height: auto;
    padding: 0.3rem 0;
    border: none;
  }

  .tt-row td::before {
    content: attr(data-label);
    flex: 0 0 auto;
    font-size: 0.68rem;
    text-transform: uppercase;
    letter-spacing: 0.04em;
    color: var(--text-muted);
    font-weight: 600;
  }

  .tt-row td.tt-cell-task { display: block; padding-left: 0; }
  .tt-row td.tt-cell-task::before { content: none; }
  .tt-task-title { white-space: normal; }
  .tt-rail { display: none; }

  /* En una tarjeta, una banda de color de borde a borde tapa al resto: el
     estado vuelve a ser un control normal. */
  .tt-row td.tt-cell-status { background: none; color: inherit; padding: 0.3rem 0; }

  .tt-status-select {
    width: auto;
    height: auto;
    padding: 0.25rem 0.6rem;
    border-radius: 9999px;
    background: var(--surface-2);
    border: 1px solid var(--border-color);
    color: var(--text-main);
  }

  .tt-delete { opacity: 1; }

  /* La fila de alta NO se vuelve tarjeta: es un formulario, no un dato. */
  .tt-add-row td { display: block; padding: 0; }
  .tt-add { padding: 0.4rem 0.2rem; }
  .tt-add-input { border-color: var(--border-color); }
}

/* --- Cabecera ------------------------------------------------------------ */

.pd-back {
  display: none;
  color: var(--accent-cyan);
  font-size: 0.85rem;
  text-decoration: none;
  margin-bottom: 1rem;
}

@media (max-width: 900px) {
  .pd-back { display: inline-block; }
}

.pd-head-actions { display: flex; align-items: center; gap: 0.5rem; }

.pd-edit-btn {
  padding: 0.3rem 0.7rem;
  border: 1px solid var(--border-color);
  border-radius: var(--radius-sm);
  background: var(--surface-1);
  color: var(--text-sub);
  font-family: var(--font-body);
  font-size: 0.78rem;
  font-weight: 600;
  cursor: pointer;
  transition: background 0.15s ease, border-color 0.15s ease;
}

.pd-edit-btn:hover { background: var(--surface-2); border-color: var(--border-strong); }

/* ------------------------------------------------------- Tipo de proyecto */

.pd-identity { display: flex; align-items: center; flex-wrap: wrap; gap: 0.45rem; }

/*
 * El par oliva + azul ya validado del panel (los mismos tonos que la píldora de
 * la tabla de Proyectos). El nombre del tipo va escrito: el color no distingue
 * nada con deuteranopía.
 */
.pd-type-pill {
  display: inline-flex;
  align-items: center;
  gap: 0.25rem;
  padding: 0.14rem 0.55rem;
  border-radius: 9999px;
  font-size: 0.72rem;
  font-weight: 700;
  letter-spacing: 0.02em;
  white-space: nowrap;
}

.pd-type-pill.is-olive {
  background: rgba(111, 129, 37, 0.12);
  color: var(--on-tint-strong);
  border: 1px solid rgba(111, 129, 37, 0.32);
}
.pd-type-pill.is-blue {
  background: rgba(47, 109, 192, 0.12);
  color: #1F4E8C;
  border: 1px solid rgba(47, 109, 192, 0.32);
}
:root[data-theme="dark"] .pd-type-pill.is-olive { color: #7C9A2E; }
:root[data-theme="dark"] .pd-type-pill.is-blue { color: #4A88DA; }

/* Por qué la lista de líder/colaboradores tiene a quien tiene. Va debajo del
   desplegable y no en un `title`: lo que hay que entender es por qué faltan
   personas, y eso no se descubre pasando el mouse por encima. */
.pd-team-note { margin: 0.4rem 0 0; }

/* ------------------------------------------------- Plantillas de tareas */
.template-suggestion {
  display: flex;
  gap: 1.25rem;
  justify-content: space-between;
  flex-wrap: wrap;
  padding: 1.1rem 1.4rem;
  margin-bottom: 1.5rem;
  border: 1px dashed var(--border-strong);
  border-radius: 14px;
  background: var(--surface-1);
}

.template-suggestion-main h4,
.template-card-main h4 {
  display: flex;
  align-items: center;
  gap: 0.5rem;
  flex-wrap: wrap;
  font-size: 0.92rem;
  color: var(--text-main);
  margin-bottom: 0.3rem;
}

.template-suggestion-hint,
.template-card-meta {
  font-size: 0.78rem;
  color: var(--text-muted);
  margin-bottom: 0.5rem;
}

.template-chip {
  padding: 0.15rem 0.55rem;
  border-radius: 9999px;
  background: var(--surface-3);
  border: 1px solid var(--border-color);
  font-size: 0.68rem;
  font-weight: 600;
  color: var(--text-sub);
}

.template-preview {
  list-style: none;
  display: flex;
  flex-direction: column;
  gap: 0.2rem;
}

.template-preview li {
  font-size: 0.8rem;
  color: var(--text-sub);
  padding-left: 0.9rem;
  position: relative;
}

.template-preview li::before {
  content: '·';
  position: absolute;
  left: 0.2rem;
  color: var(--text-muted);
}

.template-preview li.is-more {
  color: var(--text-muted);
  font-style: italic;
}

.template-suggestion-actions {
  display: flex;
  flex-direction: column;
  gap: 0.5rem;
  align-self: center;
}

.template-filters {
  display: grid;
  grid-template-columns: 1fr minmax(0, 220px);
  gap: 0.6rem;
  margin-bottom: 1rem;
}

.template-list {
  display: flex;
  flex-direction: column;
  gap: 0.75rem;
  max-height: 340px;
  overflow-y: auto;
}

.template-card {
  display: flex;
  justify-content: space-between;
  gap: 1rem;
  padding: 0.9rem 1rem;
  border: 1px solid var(--border-color);
  border-radius: 12px;
  background: var(--surface-1);
}

.template-card-actions {
  display: flex;
  flex-direction: column;
  gap: 0.4rem;
  align-items: stretch;
}

.template-delete-btn {
  background: none;
  border: 1px solid var(--border-color);
  border-radius: 8px;
  padding: 0.3rem 0.5rem;
  cursor: pointer;
  font-size: 0.8rem;
}

.template-delete-btn:hover {
  border-color: var(--accent-rose);
}

.template-empty {
  font-size: 0.85rem;
  color: var(--text-muted);
  padding: 1rem 0;
}

.template-save {
  margin-top: 1.25rem;
  padding-top: 1.1rem;
  border-top: 1px solid var(--border-color);
}

.template-save h4 {
  font-size: 0.9rem;
  color: var(--text-main);
  margin-bottom: 0.3rem;
}

.template-save-hint {
  font-size: 0.78rem;
  color: var(--text-muted);
  line-height: 1.5;
  margin-bottom: 0.6rem;
}

.template-save-fields {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 0.6rem;
}

@media (max-width: 640px) {
  .template-filters,
  .template-save-fields {
    grid-template-columns: 1fr;
  }
}

/*
 * La píldora de estado y sus seis colores ya NO viven acá: se mudaron a
 * `src/style.css`, donde los comparten esta ficha y el tablero de Proyectos.
 * Estaban copiados enteros en las dos vistas —y encima partidos a la mitad,
 * con dos colores acá arriba y los otros cuatro doscientas líneas más abajo—,
 * así que corregir uno dejaba la otra pantalla diciendo otra cosa.
 */

/* Aviso de proyecto en espera del visto bueno de Finanzas. */
.locked-banner {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 1rem;
  flex-wrap: wrap;
  padding: 1rem 1.25rem;
  margin-bottom: 1.5rem;
  border: 1px solid rgba(222, 117, 75, 0.45);
  border-left: 4px solid var(--accent-amber);
  border-radius: var(--radius-md);
  background: rgba(222, 117, 75, 0.07);
}

.locked-banner-text { flex: 1 1 340px; }

.locked-banner h4 {
  margin: 0 0 0.35rem;
  font-size: 0.9rem;
  color: var(--accent-amber);
}

.locked-banner p {
  margin: 0;
  font-size: 0.82rem;
  line-height: 1.55;
  color: var(--text-sub);
}

.locked-upload-btn {
  padding: 0.5rem 1rem;
  border-radius: var(--radius-sm);
  border: 1px solid var(--accent-amber);
  color: var(--accent-amber);
  font-size: 0.82rem;
  font-weight: 600;
  white-space: nowrap;
  cursor: pointer;
}

.locked-upload-btn:hover { background: var(--accent-amber); color: #fff; }

.tab-bar {
  display: flex;
  gap: 0.5rem;
  border-bottom: 1px solid var(--border-color);
  margin-bottom: 1.5rem;
}

.tab-button {
  background: none;
  border: none;
  border-bottom: 2px solid transparent;
  color: var(--text-muted);
  font-family: var(--font-heading);
  font-size: 0.9rem;
  font-weight: 600;
  padding: 0.7rem 0.25rem;
  cursor: pointer;
  transition: color 0.15s ease, border-color 0.15s ease;
}

.tab-button:hover {
  color: var(--text-sub);
}

.tab-button.active {
  color: var(--text-main);
  border-bottom-color: var(--primary);
}

.task-board {
  display: grid;
  grid-template-columns: repeat(4, minmax(170px, 1fr));
  gap: 0.75rem;
  overflow-x: auto;
}

@media (max-width: 760px) {
  .task-board {
    grid-template-columns: 1fr;
  }
}

.task-column {
  background: var(--bg-card);
  border: 1px solid var(--border-color);
  border-radius: 16px;
  display: flex;
  flex-direction: column;
  min-height: 320px;
  transition: border-color 0.15s ease, background 0.15s ease;
}

.task-column.is-drag-over {
  border-color: var(--primary);
  background: rgba(85, 96, 176, 0.08);
}

.task-column-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding: 0.9rem 1rem;
  font-size: 0.85rem;
  font-weight: 600;
  color: var(--text-main);
  border-bottom: 1px solid var(--border-color);
}

.kanban-count {
  background: var(--surface-2);
  border-radius: 9999px;
  padding: 0.1rem 0.55rem;
  font-size: 0.72rem;
  color: var(--text-muted);
}

.task-column-body {
  flex: 1;
  padding: 0.75rem;
  display: flex;
  flex-direction: column;
  gap: 0.6rem;
}

.task-card {
  background: var(--surface-2);
  border: 1px solid var(--border-color);
  border-radius: 10px;
  padding: 0.6rem 0.75rem;
  cursor: grab;
  display: flex;
  align-items: center;
  justify-content: space-between;
  /* El selector de entregable baja a su propia línea: la tarjeta sigue
     leyéndose como "tarea + borrar" y el entregable queda debajo, como el dato
     de contexto que es. */
  flex-wrap: wrap;
  gap: 0.5rem;
  transition: border-color 0.15s ease;
}

/* ---------------------------------------- Entregables dentro del proyecto */

.deliverables-panel { padding: 1.25rem 1.5rem; margin-bottom: 1.5rem; }

.deliverables-head {
  display: flex;
  justify-content: space-between;
  align-items: center;
  flex-wrap: wrap;
  gap: 0.6rem 0.9rem;
  margin-bottom: 0.9rem;
}

.deliverables-title { font-size: 0.95rem; color: var(--accent-cyan); }
.deliverables-head-actions { display: flex; flex-wrap: wrap; gap: 0.5rem; }
.deliverable-btn { padding: 0.35rem 0.8rem; font-size: 0.8rem; white-space: nowrap; }

.deliverable-form {
  display: grid;
  grid-template-columns: 2fr 1fr auto;
  align-items: end;
  gap: 0.6rem;
  padding: 0.9rem;
  margin-bottom: 1rem;
  border: 1px dashed var(--border-strong);
  border-radius: 10px;
}

.deliverable-submit { width: auto; padding: 0 1.2rem; border-radius: 10px; }
.deliverable-error { grid-column: 1 / -1; margin: 0; font-size: 0.8rem; color: var(--accent-rose); }
.deliverable-hint { grid-column: 1 / -1; margin: 0; font-size: 0.78rem; color: var(--text-muted); }

.deliverables-empty { font-size: 0.85rem; color: var(--text-muted); margin: 0; }

.deliverable-cards {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(260px, 1fr));
  gap: 0.6rem;
}

.deliverable-card {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-start;
  gap: 0.3rem;
  border: 1px solid var(--border-color);
  border-left: 4px solid var(--border-strong);
  border-radius: 10px;
  background: var(--surface-1);
  transition: border-color 0.15s ease, background 0.15s ease;
}

.deliverable-card:hover { background: var(--surface-2); }

/* El entregable que está filtrando el tablero se marca: si no, el tablero
   muestra "menos tareas" sin que se vea por qué. */
.deliverable-card.is-active {
  border-color: var(--primary);
  border-left-color: var(--primary);
  background: var(--surface-2);
}

.deliverable-work {
  order: 1;
  flex: 1 0 100%;
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 0.55rem;
  padding: 0 0.8rem 0.7rem;
}
.tt-work { margin: 0.35rem 0 0 1.6rem; }
.tasks-table .tt-cell-task { padding-top: 0.5rem; padding-bottom: 0.5rem; }
.task-card-work { flex: 1 1 100%; display: flex; flex-direction: column; align-items: flex-start; gap: 0.35rem; margin-top: 0.35rem; }
.task-detail-btn {
  padding: 0.15rem 0.35rem;
  border: 0;
  border-radius: 6px;
  background: none;
  color: var(--text-muted);
  font: inherit;
  font-size: 0.74rem;
  cursor: pointer;
}
.task-detail-btn:hover { background: var(--surface-2); color: var(--text-main); }

.deliverable-income { order: 1; flex: 1 0 100%; padding: 0 0.8rem 0.7rem; }
.deliverable-income select { width: 100%; }

.deliverable-card-main {
  flex: 1 1 0;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 0.3rem;
  padding: 0.7rem 0.3rem 0.7rem 0.8rem;
  background: none;
  border: none;
  text-align: left;
  font-family: var(--font-body);
  cursor: pointer;
}

.deliverable-card-title {
  font-size: 0.88rem;
  font-weight: 600;
  color: var(--text-main);
  overflow-wrap: anywhere;
}

.deliverable-card-meta {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.3rem;
  font-size: 0.74rem;
  color: var(--text-muted);
}

.deliverable-tag {
  padding: 0.1rem 0.45rem;
  border-radius: 999px;
  border: 1px solid var(--border-color);
  white-space: nowrap;
}

.deliverable-tag.is-bad { color: var(--accent-rose); border-color: rgba(200, 85, 50, 0.4); }

.deliverable-card-tasks { font-size: 0.76rem; color: var(--text-sub); }

.deliverable-bar {
  display: block;
  height: 4px;
  border-radius: 999px;
  background: var(--surface-4);
  overflow: hidden;
}

.deliverable-bar-fill { display: block; height: 100%; background: var(--primary); }

.deliverable-remove {
  flex: 0 0 auto;
  padding: 0.7rem 0.6rem;
  background: none;
  border: none;
  color: var(--text-muted);
  font-size: 0.8rem;
  cursor: pointer;
}

.deliverable-remove:hover:not(:disabled) { color: var(--accent-rose); }
.deliverable-remove:disabled { opacity: 0.4; cursor: not-allowed; }

.deliverable-filters { display: flex; flex-wrap: wrap; gap: 0.5rem; margin-top: 0.9rem; }

.deliverable-filter {
  padding: 0.3rem 0.75rem;
  border-radius: 999px;
  border: 1px solid var(--border-color);
  background: var(--bg-card);
  color: var(--text-sub);
  font-family: var(--font-body);
  font-size: 0.78rem;
  cursor: pointer;
}

.deliverable-filter.is-on { border-color: var(--primary); color: var(--primary); background: rgba(111, 129, 37, 0.08); }

.add-task-form { display: flex; gap: 0.6rem; flex-wrap: wrap; }
.add-task-form .form-input { flex: 1 1 240px; }
.add-task-deliverable { flex: 0 1 220px; border-radius: 10px; }

/* El entregable de la tarea, dentro de su tarjeta del tablero. */
/*
 * El desplegable del entregable y el del responsable son el mismo control
 * —un dato de la tarea que se elige en línea— y comparten el estilo en vez de
 * tener una copia cada uno: con dos reglas, corregir una deja la otra
 * distinta en la misma fila.
 */
.task-deliverable-select {
  flex: 1 1 100%;
  padding: 0.2rem 0.4rem;
  border-radius: 6px;
  border: 1px solid var(--border-color);
  background: var(--bg-card);
  color: var(--text-sub);
  font-family: var(--font-body);
  font-size: 0.72rem;
  cursor: pointer;
}

.task-deliverable-select.is-loose { color: var(--text-muted); border-style: dashed; }

@media (max-width: 820px) {
  .deliverable-form { grid-template-columns: 1fr; }
  .deliverable-submit { width: 100%; }
}

.task-card:hover {
  border-color: var(--surface-5);
}

.task-checkbox-row {
  display: flex;
  align-items: center;
  gap: 0.55rem;
  font-size: 0.83rem;
  color: var(--text-sub);
  cursor: pointer;
}

.task-checkbox-row input {
  accent-color: var(--primary);
  width: 15px;
  height: 15px;
  cursor: pointer;
}

.task-delete-btn {
  background: none;
  border: none;
  color: var(--text-muted);
  cursor: pointer;
  font-size: 0.8rem;
  padding: 0.2rem 0.35rem;
  border-radius: 6px;
  flex-shrink: 0;
}

.task-delete-btn:hover {
  color: var(--accent-rose);
  background: rgba(200, 85, 50, 0.12);
}

.kanban-empty {
  text-align: center;
  font-size: 0.75rem;
  color: var(--text-muted);
  padding: 1rem 0.5rem;
  border: 1px dashed var(--border-color);
  border-radius: 10px;
}

/* Pagos al equipo */
.teampay-head {
  display: flex;
  justify-content: space-between;
  align-items: baseline;
  gap: 1rem;
  flex-wrap: wrap;
}

.teampay-total {
  font-size: 0.82rem;
  color: var(--text-sub);
}

.teampay-total strong {
  color: var(--text-main);
}

.teampay-note {
  margin: 0.35rem 0 0.9rem;
}

.teampay-empty {
  color: var(--text-muted);
  font-size: 0.82rem;
}

.teampay-error {
  color: var(--accent-rose);
  font-size: 0.8rem;
  margin-bottom: 0.6rem;
}

.teampay-row {
  display: grid;
  grid-template-columns: minmax(180px, 1fr) minmax(320px, 1.4fr);
  gap: 0.75rem;
  align-items: center;
  padding: 0.55rem 0;
  border-top: 1px solid var(--border-soft, rgba(0, 0, 0, 0.08));
}

.teampay-person {
  display: flex;
  align-items: center;
  gap: 0.45rem;
  flex-wrap: wrap;
  font-size: 0.86rem;
}

.teampay-person small {
  color: var(--text-muted);
  font-size: 0.72rem;
}

/* El papel va SIEMPRE escrito y no solo coloreado: el oliva y el ámbar son el
   mismo color con deuteranopía. */
.teampay-role {
  font-size: 0.68rem;
  text-transform: uppercase;
  letter-spacing: 0.03em;
  border-radius: 9999px;
  padding: 0.12rem 0.5rem;
  border: 1px solid transparent;
  white-space: nowrap;
}

.teampay-role.is-lider {
  background: rgba(111, 129, 37, 0.14);
  border-color: rgba(111, 129, 37, 0.35);
  color: var(--text-sub);
}

.teampay-role.is-colaborador {
  background: rgba(59, 130, 246, 0.12);
  border-color: rgba(59, 130, 246, 0.3);
  color: var(--text-sub);
}

.teampay-role.is-externo {
  background: rgba(234, 88, 12, 0.12);
  border-color: rgba(234, 88, 12, 0.32);
  color: var(--text-sub);
}

.teampay-fields {
  display: flex;
  gap: 0.5rem;
  align-items: center;
}

.teampay-amount {
  display: flex;
  align-items: center;
  gap: 0.35rem;
  flex: 0 0 9.5rem;
}

.teampay-amount span {
  color: var(--text-muted);
  font-size: 0.8rem;
}

.teampay-fields .form-input {
  border-radius: 10px;
}

.teampay-clear {
  background: none;
  border: none;
  color: var(--text-muted);
  cursor: pointer;
  font-size: 0.8rem;
  padding: 0.25rem 0.4rem;
  border-radius: 50%;
}

.teampay-clear:hover:not(:disabled) {
  color: var(--accent-rose);
}

.teampay-pending {
  margin-top: 0.7rem;
}

@media (max-width: 760px) {
  .teampay-row {
    grid-template-columns: 1fr;
  }

  .teampay-fields {
    flex-wrap: wrap;
  }
}

/* Equipo y Plazo */
.team-grid {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 1.25rem;
}

@media (max-width: 640px) {
  .team-grid {
    grid-template-columns: 1fr;
  }
}

.collaborator-chip {
  display: inline-flex;
  align-items: center;
  gap: 0.4rem;
  background: rgba(111, 129, 37, 0.12);
  border: 1px solid rgba(111, 129, 37, 0.3);
  color: var(--text-sub);
  border-radius: 9999px;
  padding: 0.3rem 0.5rem 0.3rem 0.85rem;
  font-size: 0.8rem;
}

.collaborator-chip button {
  background: none;
  border: none;
  color: var(--text-muted);
  cursor: pointer;
  font-size: 0.75rem;
  padding: 0.1rem 0.3rem;
  border-radius: 50%;
}

.collaborator-chip button:hover {
  color: var(--accent-rose);
  background: rgba(200, 85, 50, 0.15);
}

/* Línea de Tiempo */
.update-file-input {
  font-size: 0.8rem;
  color: var(--text-muted);
  max-width: 260px;
}

/* Condición de liberación del entregable: el adjunto se sube igual, pero el
   cliente no lo descarga hasta que Finanzas verifique la cuota elegida. */
.update-gate {
  margin-top: 0.85rem;
  padding-top: 0.75rem;
  border-top: 1px dashed var(--border-color);
}

.update-gate-hint {
  margin: 0.4rem 0 0;
  font-size: 0.74rem;
  line-height: 1.45;
  color: var(--text-muted);
}

.update-gate-state {
  margin: 0.55rem 0 0;
  font-size: 0.73rem;
  line-height: 1.45;
  color: var(--accent-amber, var(--text-muted));
}

.update-gate-state.is-open { color: var(--accent-emerald); }

.timeline-list {
  position: relative;
  padding-left: 1.75rem;
}

.timeline-list::before {
  content: '';
  position: absolute;
  left: 6px;
  top: 6px;
  bottom: 6px;
  width: 2px;
  background: var(--border-color);
}

.timeline-item {
  position: relative;
  margin-bottom: 1.25rem;
}

.timeline-dot {
  position: absolute;
  left: -1.75rem;
  top: 0.3rem;
  width: 14px;
  height: 14px;
  border-radius: 50%;
  background: var(--primary);
  box-shadow: 0 0 0 4px rgba(111, 129, 37, 0.18);
}

.timeline-content {
  background: var(--bg-card);
  border: 1px solid var(--border-color);
  border-radius: 14px;
  padding: 1rem 1.25rem;
}
</style>
