import { auth, db } from './firebase-client.js?v=20261201';
import { onAuthStateChanged } from 'https://www.gstatic.com/firebasejs/13.1.0/firebase-auth.js';
import { collection, addDoc, deleteDoc, doc, getDocs, serverTimestamp, updateDoc } from 'https://www.gstatic.com/firebasejs/13.1.0/firebase-firestore.js';
import { formatCreatorMetadata } from './firestore-fields.js?v=20261201';
import { confirmDialog, showToast } from './ui-feedback.js?v=20261201';
import { getUserRole } from './user-role.js?v=20261201z';

let canWrite = false;
let canDelete = false;

const CONTENT = {
  Bienestar: { group: 'wellbeing', label: 'Lo que nos hace bien', title: 'Una cosa que nos hace bien', placeholder: 'Un plan, hábito o detalle que disfrutamos', hint: 'Puede ser un ritual, una actividad o algo pequeño de todos los días.' },
  Favoritos: { group: 'favorites', label: 'Nuestros favoritos', title: '¿Qué favorito quieren guardar?', placeholder: 'Comida, canción, película o plan', hint: 'Escribe el tipo de favorito en el título y su nombre en el detalle.' },
  Preguntas: { group: 'connection', label: 'Pregunta para conversar', title: 'Una pregunta para los dos', placeholder: '¿Qué recuerdo nuestro te gustaría repetir?', hint: 'Guarden una pregunta y agreguen la respuesta cuando la conversen.' },
  Carino: { group: 'wellbeing', label: 'Cómo recibimos cariño', title: 'Una forma de hacernos sentir queridos', placeholder: '¿Qué detalle te hace sentir acompañado?', hint: 'Pueden escribir una idea para Ignacio, Brenda o ambos.' },
  Lugares: { group: 'roots', label: 'Lugar importante', title: 'Un lugar de nuestra historia', placeholder: 'Ciudad, barrio o lugar especial', hint: 'Cuenten por qué es importante. También pueden ver sus lugares en el mapa.' },
  Palabras: { group: 'connection', label: 'Palabra nuestra', title: 'Una palabra o frase especial', placeholder: 'Una frase que solo ustedes entienden', hint: 'Agreguen el significado, la historia o el momento detrás de la frase.' }
};
const GROUPS = [
  { id: 'wellbeing', title: 'Lo que nos hace bien', description: 'Planes, gestos y formas de acompañarse.', categories: ['Bienestar', 'Carino'], empty: 'Todavía no guardan sus pequeños rituales.', defaultCategory: 'Bienestar' },
  { id: 'favorites', title: 'Nuestros favoritos', description: 'Comidas, canciones, películas y planes para compartir.', categories: ['Favoritos'], empty: 'Aquí pueden guardar sus favoritos compartidos.', defaultCategory: 'Favoritos' },
  { id: 'connection', title: 'Para seguir conociéndonos', description: 'Preguntas para conversar y palabras que son suyas.', categories: ['Preguntas', 'Palabras'], empty: 'Agreguen una pregunta o una frase que quieran recordar.', defaultCategory: 'Preguntas' },
  { id: 'roots', title: 'Lugares importantes', description: 'Ciudades, rincones y lugares que forman parte de su historia.', categories: ['Lugares'], empty: 'Guarden aquí un lugar especial de su historia.', defaultCategory: 'Lugares', map: true }
];
const SUGGESTED_QUESTIONS = [
  '¿Qué recuerdo nuestro te gustaría repetir?',
  '¿Qué detalle pequeño te hace sentir acompañado?',
  '¿Qué lugar te gustaría conocer conmigo?',
  '¿Qué hábito bonito te gustaría que construyéramos?',
  '¿Qué momento te hizo sentir más cerca de mí?',
  '¿Qué canción te recuerda a nosotros?',
  '¿Qué plan sencillo nunca te cansa?',
  '¿Qué te gustaría aprender juntos?'
];
const recordsRef = collection(db, 'Nosotros');
const openButton = document.getElementById('profile-entry-open');
const grid = document.getElementById('profile-shared-grid');
const feedback = document.getElementById('profile-shared-feedback');
const dialog = document.getElementById('profile-entry-dialog');
const form = document.getElementById('profile-entry-form');
const formFeedback = document.getElementById('profile-entry-feedback');
const saveButton = document.getElementById('profile-entry-save');
const categorySelect = form.elements.Categoria;
const entries = new Map();
let editingId = null;

function waitForUser() {
  if (auth.currentUser) return Promise.resolve(auth.currentUser);
  return new Promise((resolve) => {
    const unsubscribe = onAuthStateChanged(auth, (user) => {
      unsubscribe();
      resolve(user);
    }, () => {
      unsubscribe();
      resolve(null);
    });
  });
}

function setFeedback(element, message, isError = false) {
  element.textContent = message;
  element.dataset.state = isError ? 'error' : 'success';
  element.hidden = !message;
}

function createActionButton(action, label, icon) {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'profile-content-item__action';
  button.dataset.action = action;
  button.setAttribute('aria-label', label);
  button.title = label;
  const symbol = document.createElement('span');
  symbol.className = 'material-symbols-outlined';
  symbol.setAttribute('aria-hidden', 'true');
  symbol.textContent = icon;
  button.append(symbol);
  return button;
}

function makeGroup(group) {
  const section = document.createElement('section');
  section.className = 'profile-shared-group';
  section.dataset.group = group.id;
  const header = document.createElement('header');
  header.className = 'profile-shared-group__header';
  const heading = document.createElement('div');
  const title = document.createElement('h3');
  title.textContent = group.title;
  const description = document.createElement('p');
  description.textContent = group.description;
  heading.append(title, description);
  const tools = document.createElement('div');
  tools.className = 'profile-shared-group__tools';
  if (group.map) {
    const mapLink = document.createElement('a');
    mapLink.href = 'lugares.html';
    mapLink.className = 'profile-shared-group__map-link';
    mapLink.textContent = 'Abrir mapa';
    tools.append(mapLink);
  }
  if (canWrite) {
    const add = document.createElement('button');
    add.type = 'button';
    add.className = 'profile-shared-group__add';
    add.dataset.category = group.defaultCategory;
    add.setAttribute('aria-label', `Agregar en ${group.title}`);
    add.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>';
    tools.append(add);
  }
  header.append(heading, tools);
  const list = document.createElement('ul');
  list.className = 'profile-shared-group__list';
  list.dataset.list = group.id;
  section.append(header, list);
  return section;
}

function contentRow(record) {
  const item = document.createElement('li');
  item.className = 'profile-content-item';
  item.dataset.id = record.id;
  const heading = document.createElement('div');
  heading.className = 'profile-content-item__heading';
  const title = document.createElement('h4');
  title.textContent = record.titulo;
  const person = document.createElement('span');
  person.className = 'profile-content-item__person';
  person.textContent = record.persona === 'Ambos' ? 'Los dos' : record.persona;
  heading.append(title, person);
  const category = document.createElement('p');
  category.className = 'profile-content-item__category';
  category.textContent = CONTENT[record.categoria]?.label || record.categoria;
  item.append(category, heading);
  if (record.contenido) {
    const detail = document.createElement('p');
    detail.className = 'profile-content-item__detail';
    detail.textContent = record.contenido;
    item.append(detail);
  }
  const footer = document.createElement('footer');
  footer.className = 'profile-content-item__footer';
  const meta = document.createElement('span');
  meta.className = 'profile-content-item__creator';
  meta.textContent = `Creado por ${formatCreatorMetadata(record.creadoPor, record.creadoEn)}`;
  const actions = document.createElement('span');
  actions.className = 'profile-content-item__actions';
  if (canWrite) {
    actions.append(createActionButton('edit', `Editar ${record.titulo}`, 'edit'));
  }
  if (canDelete) {
    actions.append(createActionButton('delete', `Eliminar ${record.titulo}`, 'delete'));
  }
  footer.append(meta, actions);
  item.append(footer);
  return item;
}

function render() {
  grid.replaceChildren();
  GROUPS.forEach((group) => {
    const section = makeGroup(group);
    const list = section.querySelector('[data-list]');
    const records = [...entries.values()]
      .filter((entry) => group.categories.includes(entry.categoria))
      .sort((first, second) => {
        const millis = (value) => value?.toMillis ? value.toMillis() : value instanceof Date ? value.getTime() : 0;
        return millis(second.creadoEn) - millis(first.creadoEn);
      });
    if (!records.length) {
      const empty = document.createElement('li');
      empty.className = 'profile-shared-group__empty';
      empty.textContent = group.empty;
      list.append(empty);
    } else {
      records.forEach((record) => list.append(contentRow(record)));
    }
    grid.append(section);
  });
}

function setFormMode(category = 'Bienestar', record = null) {
  editingId = record?.id || null;
  form.reset();
  categorySelect.value = record?.categoria || category;
  form.elements.Persona.value = record?.persona || 'Ambos';
  form.elements.Titulo.value = record?.titulo || '';
  form.elements.Contenido.value = record?.contenido || '';
  document.getElementById('profile-entry-form-title').textContent = editingId ? 'Editar contenido' : 'Nuevo contenido';
  saveButton.textContent = editingId ? 'Guardar cambios' : 'Guardar';
  updateCategoryHelp();
  document.getElementById('profile-question-suggest').hidden = categorySelect.value !== 'Preguntas' || Boolean(editingId);
  setFeedback(formFeedback, '');
  if (dialog && !dialog.open) dialog.showModal();
  form.elements.Titulo.focus();
}

function updateCategoryHelp() {
  const config = CONTENT[categorySelect.value];
  document.getElementById('profile-entry-title-caption').textContent = config.title;
  form.elements.Titulo.placeholder = config.placeholder;
  document.getElementById('profile-entry-title-hint').textContent = config.hint;
  document.getElementById('profile-question-suggest').hidden = categorySelect.value !== 'Preguntas' || Boolean(editingId);
  form.elements.Contenido.required = categorySelect.value !== 'Preguntas';
  document.querySelector('.profile-entry-form__optional').hidden = categorySelect.value !== 'Preguntas';
}

async function loadEntries() {
  grid.replaceChildren();
  const loading = document.createElement('p');
  loading.className = 'profile-shared__loading';
  loading.textContent = 'Cargando sus recuerdos…';
  grid.append(loading);
  try {
    const user = await waitForUser();
    if (!user) return;
    const [snapshot, roleState] = await Promise.all([getDocs(recordsRef), getUserRole()]);
    canWrite = roleState.canWrite;
    canDelete = roleState.canDelete;
    if (openButton) openButton.hidden = !canWrite;
    entries.clear();
    snapshot.docs.forEach((document) => {
      const data = document.data();
      if (!CONTENT[data.Categoria]) return;
      entries.set(document.id, {
        id: document.id,
        categoria: data.Categoria,
        persona: data.Persona || 'Ambos',
        titulo: String(data.Titulo || ''),
        contenido: String(data.Contenido || ''),
        creadoPor: String(data.CreadoPor || ''),
        creadoEn: data.CreadoEn || null
      });
    });
    feedback.hidden = true;
    render();
  } catch (error) {
    console.error('No se pudo cargar la colección Nosotros.', error);
    grid.replaceChildren();
    const empty = document.createElement('p');
    empty.className = 'profile-shared__loading';
    empty.textContent = 'No pudimos cargar este contenido. Revisa la conexión e inténtalo de nuevo.';
    grid.append(empty);
    setFeedback(feedback, error.code === 'permission-denied'
      ? 'Firestore no permitió leer la colección Nosotros. Revisa que las reglas estén publicadas.'
      : 'No pudimos cargar el contenido. Revisa tu conexión e inténtalo de nuevo.', true);
  }
}

openButton?.addEventListener('click', () => {
  if (!canWrite) return;
  setFormMode(categorySelect.value || 'Bienestar');
});
document.querySelectorAll('#profile-entry-close, #profile-entry-cancel').forEach((button) => {
  button.addEventListener('click', () => { dialog?.close(); setFeedback(formFeedback, ''); });
});
dialog?.addEventListener('click', (event) => {
  if (event.target === dialog) dialog.close();
});
dialog?.addEventListener('close', () => {
  editingId = null;
  setFeedback(formFeedback, '');
});
categorySelect.addEventListener('change', updateCategoryHelp);
document.getElementById('profile-question-random').addEventListener('click', () => {
  const current = form.elements.Titulo.value;
  const options = SUGGESTED_QUESTIONS.filter((question) => question !== current);
  form.elements.Titulo.value = options[Math.floor(Math.random() * options.length)] || SUGGESTED_QUESTIONS[0];
  form.elements.Contenido.focus();
});
grid.addEventListener('click', async (event) => {
  const addButton = event.target.closest('[data-category]');
  if (addButton) {
    setFormMode(addButton.dataset.category);
    return;
  }
  const actionButton = event.target.closest('.profile-content-item__action');
  if (!actionButton) return;
  const row = actionButton.closest('.profile-content-item');
  const record = entries.get(row.dataset.id);
  if (!record) return;
  if (actionButton.dataset.action === 'edit') {
    setFormMode(record.categoria, record);
    return;
  }
  if (!canDelete) return;
  const confirmed = await confirmDialog({
    title: '¿Eliminar este contenido?',
    description: `“${record.titulo}” se quitará de Nosotros. Esta acción no se puede deshacer.`,
    confirmLabel: 'Eliminar',
    cancelLabel: 'Conservar'
  });
  if (!confirmed) {
    actionButton.focus();
    return;
  }
  actionButton.disabled = true;
  try {
    await deleteDoc(doc(db, 'Nosotros', record.id));
    entries.delete(record.id);
    render();
    feedback.hidden = true;
    showToast('Contenido eliminado.');
  } catch (error) {
    actionButton.disabled = false;
    setFeedback(feedback, error.code === 'permission-denied'
      ? 'Tu cuenta no tiene permiso para eliminar este contenido.'
      : 'No pudimos eliminarlo. Revisa tu conexión e inténtalo de nuevo.', true);
  }
});

form.addEventListener('submit', async (event) => {
  event.preventDefault();
  if (!form.reportValidity()) return;
  const user = auth.currentUser;
  if (!user?.email) {
    setFeedback(formFeedback, 'Tu sesión no está activa. Inicia sesión otra vez para guardar.', true);
    return;
  }
  const values = {
    Categoria: categorySelect.value,
    Persona: form.elements.Persona.value,
    Titulo: form.elements.Titulo.value.trim(),
    Contenido: form.elements.Contenido.value.trim()
  };
  saveButton.disabled = true;
  setFeedback(formFeedback, editingId ? 'Guardando cambios…' : 'Guardando…');
  try {
    if (editingId) {
      await updateDoc(doc(db, 'Nosotros', editingId), values);
      const prior = entries.get(editingId);
      entries.set(editingId, { ...prior, categoria: values.Categoria, persona: values.Persona, titulo: values.Titulo, contenido: values.Contenido });
      feedback.hidden = true;
      showToast('Cambios guardados.');
    } else {
      const reference = await addDoc(recordsRef, {
        ...values,
        CreadoPor: user.email,
        CreadoEn: serverTimestamp()
      });
      entries.set(reference.id, {
        id: reference.id,
        categoria: values.Categoria,
        persona: values.Persona,
        titulo: values.Titulo,
        contenido: values.Contenido,
        creadoPor: user.email,
        creadoEn: new Date()
      });
      feedback.hidden = true;
      showToast('Contenido guardado en Nosotros.');
    }
    dialog?.close();
    setFeedback(formFeedback, '');
    render();
  } catch (error) {
    console.error('No se pudo guardar contenido en Nosotros.', error);
    setFeedback(formFeedback, error.code === 'permission-denied'
      ? 'Firestore rechazó el registro. Publica las reglas de la colección Nosotros y vuelve a intentarlo.'
      : 'No pudimos guardar el contenido. Revisa tu conexión e inténtalo de nuevo.', true);
  } finally {
    saveButton.disabled = false;
  }
});

updateCategoryHelp();
loadEntries();
