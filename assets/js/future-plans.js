import {
  createFutureDocument,
  deleteFutureDocument,
  getFutureDocuments,
  updateFutureDocument
} from './firestore-collections.js?v=20261201';
import { formatCreatorMetadata } from './firestore-fields.js?v=20261201';
import { confirmDialog, showToast } from './ui-feedback.js?v=20261201';
import { getUserRole } from './user-role.js?v=20261201z';

let canWrite = false;
let canDelete = false;

const goalAddOpen = document.getElementById('goal-add-open');
const bucketAddOpen = document.getElementById('bucket-add-open');
const goalList = document.getElementById('goal-list');
const bucketList = document.getElementById('bucket-list');
const goalSummary = document.getElementById('goals-summary');
const bucketSummary = document.getElementById('bucket-summary');
const feedback = document.getElementById('future-feedback');
const editDialog = document.getElementById('future-edit-dialog');
const editForm = document.getElementById('future-edit-form');
const editTitle = document.getElementById('future-edit-title');
const editNameLabel = document.getElementById('future-edit-name-label');
const editSubmit = document.getElementById('future-edit-submit');
const editFeedback = document.getElementById('future-edit-feedback');
const editDateLabel = document.getElementById('future-edit-date-label');
const plans = { goals: [], dreams: [] };
let pendingRowAnimation = null;
const prefersReducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

function animatePlanRow(row, kind) {
  if (!row || typeof row.animate !== 'function') return;
  if (prefersReducedMotion()) {
    row.animate([{ opacity: 0.4 }, { opacity: 1 }], { duration: 150, easing: 'ease-out' });
    return;
  }
  if (kind === 'completed') {
    row.animate(
      [
        { opacity: 0.85, transform: 'scale(0.985)' },
        { opacity: 1, transform: 'scale(1.015)', offset: 0.45 },
        { opacity: 1, transform: 'scale(1)' }
      ],
      { duration: 240, easing: 'cubic-bezier(0.23, 1, 0.32, 1)' }
    );
    return;
  }
  if (kind === 'created') {
    row.animate(
      [
        { opacity: 0, transform: 'translateY(-6px) scale(0.985)' },
        { opacity: 1, transform: 'translateY(0) scale(1)' }
      ],
      { duration: 220, easing: 'cubic-bezier(0.23, 1, 0.32, 1)' }
    );
  }
}

function report(message, isError = false) {
  if (isError) {
    feedback.textContent = message;
    feedback.dataset.state = 'error';
    feedback.hidden = !message;
    if (message) showToast(message, { tone: 'error', duration: 4200 });
    return;
  }
  feedback.hidden = true;
  feedback.textContent = '';
  if (message) showToast(message, { tone: 'success' });
}

function errorMessage(error, action) {
  console.warn(`No se pudo ${action} en la colección Futuro.`, error);
  return error?.code === 'permission-denied'
    ? 'Tu cuenta no tiene permiso para realizar este cambio. Contacta al administrador si necesitas acceso.'
    : `No pudimos ${action}. Revisa tu conexión e inténtalo de nuevo.`;
}

function dateLabel(value) {
  if (!value) return '';
  const [year, month, day] = value.split('-').map(Number);
  return new Intl.DateTimeFormat('es-CO', { dateStyle: 'long', timeZone: 'UTC' })
    .format(new Date(Date.UTC(year, month - 1, day)));
}

function createIconButton(icon, label, action) {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'future-item__icon-button';
  button.dataset.action = action;
  button.setAttribute('aria-label', label);
  button.title = label;
  const glyph = document.createElement('span');
  glyph.className = 'material-symbols-outlined';
  glyph.setAttribute('aria-hidden', 'true');
  glyph.textContent = icon;
  button.append(glyph);
  return button;
}

function createPlanRow(item, type) {
  const row = document.createElement('li');
  row.className = `future-item${item.done ? ' is-done' : ''}`;
  row.dataset.id = item.id;
  row.dataset.type = type;

  const label = document.createElement('label');
  label.className = 'future-item__label';
  const checkbox = document.createElement('input');
  checkbox.type = 'checkbox';
  checkbox.checked = Boolean(item.done);
  checkbox.dataset.action = 'toggle';
  checkbox.setAttribute('aria-label', `${item.done ? 'Marcar pendiente' : 'Marcar cumplido'}: ${item.title}`);
  const titleBlock = document.createElement('span');
  titleBlock.className = 'future-item__title-block';
  const title = document.createElement('span');
  title.textContent = item.title;
  const byline = document.createElement('span');
  byline.className = 'future-item__creator';
  byline.textContent = `Creado por ${formatCreatorMetadata(item.creadoPor, item.creadoEn)}`;
  titleBlock.append(title, byline);
  label.append(checkbox, titleBlock);
  row.append(label);

  if (type === 'goal' && item.date) {
    const date = document.createElement('time');
    date.className = 'future-item__date';
    date.dateTime = item.date;
    date.textContent = dateLabel(item.date);
    row.append(date);
  }

  const actions = document.createElement('div');
  actions.className = 'future-item__actions';
  if (canWrite) {
    actions.append(createIconButton('edit', `Editar ${item.title}`, 'edit'));
  }
  if (canDelete) {
    actions.append(createIconButton('delete', `Eliminar ${item.title}`, 'delete'));
  }
  row.append(actions);
  return row;
}

function renderList(list, items, type, noun) {
  list.replaceChildren();
  if (!items.length) {
    const empty = document.createElement('li');
    empty.className = 'future-list__empty';
    empty.textContent = type === 'goal'
      ? 'Todavía no hay metas. Agreguen la primera para empezar a planear.'
      : 'La lista está esperando su primera aventura.';
    list.append(empty);
  } else {
    items.forEach((item) => {
      const row = createPlanRow(item, type);
      list.append(row);
      if (pendingRowAnimation && pendingRowAnimation.id === item.id) {
        animatePlanRow(row, pendingRowAnimation.kind);
        pendingRowAnimation = null;
      }
    });
  }

  const completed = items.filter((item) => item.done).length;
  const summary = type === 'goal' ? goalSummary : bucketSummary;
  const plural = items.length === 1 ? noun : `${noun}s`;
  const participle = type === 'goal'
    ? (items.length === 1 ? 'completada' : 'completadas')
    : (items.length === 1 ? 'cumplido' : 'cumplidos');
  summary.textContent = `${completed} de ${items.length} ${plural} ${participle}`;
}

function render() {
  renderList(goalList, plans.goals, 'goal', 'meta');
  renderList(bucketList, plans.dreams, 'dream', 'sueño');
}

async function loadPlans() {
  goalList.innerHTML = '<li class="future-list__empty">Cargando metas…</li>';
  bucketList.innerHTML = '<li class="future-list__empty">Cargando sueños…</li>';
  try {
    const [documents, roleState] = await Promise.all([getFutureDocuments(), getUserRole()]);
    canWrite = roleState.canWrite;
    canDelete = roleState.canDelete;
    if (goalAddOpen) goalAddOpen.hidden = !canWrite;
    if (bucketAddOpen) bucketAddOpen.hidden = !canWrite;
    plans.goals = documents.filter((item) => item.type === 'goal');
    plans.dreams = documents.filter((item) => item.type === 'dream');
    render();
  } catch (error) {
    console.warn('No se pudieron consultar los datos de Futuro en Firestore.', error);
    goalList.innerHTML = '<li class="future-list__empty">No pudimos cargar tus metas.</li>';
    bucketList.innerHTML = '<li class="future-list__empty">No pudimos cargar tus sueños.</li>';
    report(error?.code === 'permission-denied'
      ? 'No tienes acceso a esta lista. Contacta al administrador si necesitas ayuda.'
      : 'No pudimos cargar tus metas y sueños. Revisa tu conexión e inténtalo de nuevo.', true);
  }
}

function openPlanDialog({ type, item = null }) {
  const isGoal = type === 'goal';
  const isEditing = Boolean(item);
  editForm.reset();
  editForm.elements.id.value = item?.id || '';
  editForm.elements.type.value = type;
  editForm.elements.title.value = item?.title || '';
  editForm.elements.date.value = item?.date || '';
  editDateLabel.hidden = !isGoal;
  editTitle.textContent = isEditing
    ? (isGoal ? 'Editar meta' : 'Editar sueño')
    : (isGoal ? 'Nueva meta' : 'Nuevo sueño');
  editNameLabel.textContent = isGoal ? '¿Qué quieren lograr juntos?' : '¿Qué sueño quieren cumplir?';
  editForm.elements.title.placeholder = isGoal
    ? 'Ej. Planear nuestro próximo viaje'
    : 'Ej. Ver el amanecer desde una montaña';
  editSubmit.textContent = isEditing ? 'Guardar cambios' : (isGoal ? 'Guardar meta' : 'Guardar sueño');
  editFeedback.textContent = '';
  editDialog.showModal();
  editForm.elements.title.focus();
}

goalAddOpen?.addEventListener('click', () => openPlanDialog({ type: 'goal' }));
bucketAddOpen?.addEventListener('click', () => openPlanDialog({ type: 'dream' }));

document.addEventListener('change', async (event) => {
  const checkbox = event.target.closest('.future-item__label input[data-action="toggle"]');
  if (!checkbox) return;
  const row = checkbox.closest('.future-item');
  const items = row.dataset.type === 'goal' ? plans.goals : plans.dreams;
  const item = items.find(({ id }) => id === row.dataset.id);
  if (!item) return;
  const nextValue = checkbox.checked;
  checkbox.disabled = true;
  try {
    await updateFutureDocument(item.id, { done: nextValue });
    item.done = nextValue;
    if (nextValue) pendingRowAnimation = { id: item.id, kind: 'completed' };
    render();
    const status = row.dataset.type === 'goal'
      ? (nextValue ? 'Meta marcada como cumplida.' : 'Meta marcada como pendiente.')
      : (nextValue ? 'Sueño marcado como cumplido.' : 'Sueño marcado como pendiente.');
    report(status);
  } catch (error) {
    checkbox.checked = item.done;
    report(errorMessage(error, 'actualizar el estado'), true);
  } finally {
    checkbox.disabled = false;
  }
});

document.addEventListener('click', async (event) => {
  const button = event.target.closest('.future-item__icon-button[data-action]');
  if (!button) return;
  const row = button.closest('.future-item');
  const items = row.dataset.type === 'goal' ? plans.goals : plans.dreams;
  const item = items.find(({ id }) => id === row.dataset.id);
  if (!item) return;

  if (button.dataset.action === 'edit') {
    openPlanDialog({ type: row.dataset.type, item });
    return;
  }

  if (!canDelete) return;

  const confirmed = await confirmDialog({
    title: row.dataset.type === 'goal' ? '¿Eliminar esta meta?' : '¿Eliminar este sueño?',
    description: `“${item.title}” se quitará de su lista. Esta acción no se puede deshacer.`,
    confirmLabel: 'Eliminar',
    cancelLabel: 'Conservar'
  });
  if (!confirmed) {
    button.focus();
    return;
  }
  button.disabled = true;
  try {
    await deleteFutureDocument(item.id);
    const key = row.dataset.type === 'goal' ? 'goals' : 'dreams';
    plans[key] = plans[key].filter(({ id }) => id !== item.id);
    render();
    report(row.dataset.type === 'goal' ? 'Meta eliminada de tu lista.' : 'Sueño eliminado de tu lista.');
  } catch (error) {
    button.disabled = false;
    report(errorMessage(error, 'eliminar el elemento'), true);
  }
});

editForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  const submit = editForm.querySelector('[type="submit"]');
  const data = new FormData(editForm);
  const id = String(data.get('id') || '').trim();
  const type = String(data.get('type'));
  const key = type === 'goal' ? 'goals' : 'dreams';
  const title = String(data.get('title') || '').trim();
  if (!title) return;
  const date = type === 'goal' ? String(data.get('date') || '') : '';
  submit.disabled = true;
  editFeedback.textContent = id ? 'Guardando cambios…' : 'Guardando…';
  try {
    if (id) {
      const item = plans[key].find((entry) => entry.id === id);
      if (!item) return;
      await updateFutureDocument(item.id, { title, date });
      item.title = title;
      item.date = date;
      editDialog.close();
      render();
      report('Cambios guardados.');
    } else {
      const created = await createFutureDocument({ type, title, date });
      plans[key].unshift({ ...created, type, title, date, done: false });
      pendingRowAnimation = { id: created.id, kind: 'created' };
      editDialog.close();
      render();
      report(type === 'goal' ? 'Meta agregada a tu lista.' : 'Sueño agregado a tu lista.');
    }
  } catch (error) {
    editFeedback.textContent = errorMessage(error, id ? 'actualizar el elemento' : 'guardar el elemento');
  } finally {
    submit.disabled = false;
  }
});

document.querySelectorAll('#future-edit-close, #future-edit-cancel').forEach((button) => {
  button.addEventListener('click', () => editDialog.close());
});
editDialog.addEventListener('click', (event) => {
  if (event.target === editDialog) editDialog.close();
});

loadPlans();
