import { auth, db, waitForAuthUser } from './firebase-client.js?v=20261201';
import { collection, deleteDoc, doc, getDocs, query, serverTimestamp, setDoc, updateDoc, where, writeBatch } from 'https://www.gstatic.com/firebasejs/13.1.0/firebase-firestore.js';
import { confirmDialog, showToast } from './ui-feedback.js?v=20261201';
import { getUserRole } from './user-role.js?v=20261201z';

const adventRef = collection(db, 'Adviento');
const board = document.querySelector('.advent-board');
const grid = document.getElementById('advent-grid');
const statusHeadline = document.getElementById('advent-status-headline');
const progressFill = document.getElementById('advent-progress-fill');
const progressLabel = document.getElementById('advent-progress-label');
const yearSelect = document.getElementById('advent-year-select');
const prepareToggle = document.getElementById('advent-prepare-toggle');
const prepareLabel = document.getElementById('advent-prepare-label');
const prepareBanner = document.getElementById('advent-prepare-banner');
const fillSuggestionsBtn = document.getElementById('advent-fill-suggestions');
const feedback = document.getElementById('advent-feedback');

const revealDialog = document.getElementById('advent-reveal-dialog');
const revealBadge = document.getElementById('advent-reveal-badge');
const revealIcon = document.getElementById('advent-reveal-icon');
const revealTitle = document.getElementById('advent-reveal-title');
const revealCategory = document.getElementById('advent-reveal-category');
const revealCategoryIcon = document.getElementById('advent-reveal-category-icon');
const revealCategoryLabel = document.getElementById('advent-reveal-category-label');
const revealGiftIcon = document.getElementById('advent-reveal-gift-icon');
const revealGiftHeading = document.getElementById('advent-reveal-gift-heading');
const revealText = document.getElementById('advent-reveal-text');
const revealGift = document.getElementById('advent-reveal-gift');
const revealEditBtn = document.getElementById('advent-reveal-edit');

const editDialog = document.getElementById('advent-edit-dialog');
const editForm = document.getElementById('advent-edit-form');
const editEyebrow = document.getElementById('advent-edit-eyebrow');
const editHeading = document.getElementById('advent-edit-heading');
const editFeedback = document.getElementById('advent-edit-feedback');
const editSaveBtn = document.getElementById('advent-edit-save');
const editDeleteBtn = document.getElementById('advent-edit-delete');
const suggestDayBtn = document.getElementById('advent-suggest-day');
const suggestChips = document.getElementById('advent-suggest-chips');
const categoryPicker = document.getElementById('advent-category-picker');
const iconPicker = document.getElementById('advent-icon-picker');
const resealWrap = document.getElementById('advent-reseal-wrap');

const CATEGORY_OPTIONS = {
  regalo: { id: 'regalo', label: 'Regalo', icon: 'redeem', revealHeading: 'Tu regalo de hoy' },
  actividad: { id: 'actividad', label: 'Actividad', icon: 'celebration', revealHeading: 'Tu actividad de hoy' },
  ambas: { id: 'ambas', label: 'Ambas', icon: 'auto_awesome', revealHeading: 'Regalo y actividad de hoy' }
};

function validCategory(value) {
  const key = String(value || '').trim().toLowerCase();
  return Object.hasOwn(CATEGORY_OPTIONS, key) ? key : 'regalo';
}

function getCategoryMeta(value) {
  return CATEGORY_OPTIONS[validCategory(value)];
}

const ICON_OPTIONS = [
  { id: 'card_giftcard', label: 'Regalo' },
  { id: 'favorite', label: 'Corazón' },
  { id: 'local_cafe', label: 'Café' },
  { id: 'restaurant', label: 'Cena' },
  { id: 'movie', label: 'Película' },
  { id: 'music_note', label: 'Música' },
  { id: 'spa', label: 'Relax' },
  { id: 'photo_camera', label: 'Foto' },
  { id: 'palette', label: 'Arte' },
  { id: 'cake', label: 'Postre' },
  { id: 'mail', label: 'Carta' },
  { id: 'auto_awesome', label: 'Especial' }
];

const GIFT_SUGGESTIONS = [
  { day: 1, tag: 'Café', categoria: 'ambas', titulo: 'Arranca nuestro diciembre', regalo: 'Un café especial y un postre juntos donde tú elijas', texto: 'Empieza nuestro mes favorito y quiero que cada día hasta Navidad tenga un pedacito de lo mucho que te amo.', icono: 'local_cafe' },
  { day: 2, tag: 'Carta', categoria: 'regalo', titulo: 'Carta de bolsillo', regalo: 'Una carta escrita a mano con 5 cosas que admiro de ti', texto: 'A veces en la rutina se nos pasa decir en voz alta todo lo que nos enamora. Hoy quiero dejártelo por escrito.', icono: 'mail' },
  { day: 3, tag: 'Noche', categoria: 'actividad', titulo: 'Maratón acogedor', regalo: 'Noche de K-drama o película elegida 100% por ti + crispetas', texto: 'Hoy tú tienes el control remoto y yo me encargo de los abrazos y la comida rica.', icono: 'movie' },
  { day: 4, tag: 'Cocina', categoria: 'ambas', titulo: 'Chef en casa', regalo: 'Vale por tu plato favorito cocinado especialmente para ti', texto: 'Cocinar para ti siempre es una de mis formas favoritas de decirte te quiero.', icono: 'restaurant' },
  { day: 5, tag: 'Música', categoria: 'regalo', titulo: 'Canción dedicada', regalo: 'Una nueva canción en Nuestra banda sonora con dedicatoria', texto: 'Hay melodías que apenas suenan me llevan directo a pensar en tu sonrisa.', icono: 'music_note' },
  { day: 6, tag: 'Relax', categoria: 'actividad', titulo: 'Pausa para consentirte', regalo: 'Masaje relajante de espalda y pies sin prisa', texto: 'Gracias por todo lo que haces cada semana. Hoy toca descansar y dejarte consentir.', icono: 'spa' },
  { day: 7, tag: 'Velitas', categoria: 'actividad', titulo: 'Noche de velitas', regalo: 'Encender velitas juntos y pedir 3 deseos para nuestro próximo año', texto: 'En esta noche mágica, mi primer deseo siempre eres tú y seguir caminando de la mano.', icono: 'auto_awesome' },
  { day: 8, tag: 'Dulce', categoria: 'regalo', titulo: 'Antojo sorpresa', regalo: 'Tu chocolate, helado o dulce favorito entregado hoy', texto: 'Un detalle dulce para recordarte que haces mis días muchísimo más bonitos.', icono: 'cake' },
  { day: 9, tag: 'Aniversario', categoria: 'ambas', titulo: 'Nuestro día 9', regalo: 'Brindis especial celebrando otro mes juntos', texto: 'Cada día 9 me recuerda la mejor decisión de mi vida: caminar contigo.', icono: 'favorite' },
  { day: 10, tag: 'Arte', categoria: 'actividad', titulo: 'Tarde creativa', regalo: 'Tarde de pintar juntos con música suave de fondo', texto: 'Me encanta compartir tu mundo y crear recuerdos con nuestras propias manos.', icono: 'palette' },
  { day: 11, tag: 'Foto', categoria: 'regalo', titulo: 'Recuerdo impreso', regalo: 'Una foto nuestra impresa tipo Polaroid con nota atrás', texto: 'Para que podamos tener un pedacito de nuestra historia fuera de la pantalla.', icono: 'photo_camera' },
  { day: 12, tag: 'Desayuno', categoria: 'ambas', titulo: 'Mañana lenta', regalo: 'Desayuno sorpresa preparado con cariño', texto: 'Empezar el día contigo es mi momento favorito de cualquier mañana.', icono: 'local_cafe' },
  { day: 13, tag: 'Paseo', categoria: 'actividad', titulo: 'Caminata al atardecer', regalo: 'Paseo sin celulares por un lugar bonito + parada por algo caliente', texto: 'Solo tú, yo, una buena conversación y el cielo cambiando de color.', icono: 'favorite' },
  { day: 14, tag: 'Juego', categoria: 'actividad', titulo: 'Noche de juegos', regalo: 'Partida de videojuegos o juego de mesa (el perdedor invita el postre)', texto: 'Reírnos juntos y competir un poquito siempre termina siendo el mejor plan.', icono: 'auto_awesome' },
  { day: 15, tag: 'Detalle', categoria: 'regalo', titulo: 'Pequeño tesoro', regalo: 'Un detallito sorpresa envuelto con cariño (accesorio, flores o vela)', texto: 'Lo vi y pensé inmediatamente en ti. Ojalá te saque una gran sonrisa.', icono: 'card_giftcard' },
  { day: 16, tag: 'Baile', categoria: 'actividad', titulo: 'Baile en la sala', regalo: '3 canciones bailadas juntos en casa con luces bajitas', texto: 'No hace falta pista ni ocasión especial cuando estoy bailando contigo.', icono: 'music_note' },
  { day: 17, tag: 'Cita', categoria: 'actividad', titulo: 'Cita improvisada', regalo: 'Probar un café o restaurante nuevo y guardarlo en Nuestros lugares', texto: 'Siempre quiero seguir sumando puntos nuevos a nuestro mapa juntos.', icono: 'restaurant' },
  { day: 18, tag: 'Carta', categoria: 'regalo', titulo: '10 razones', regalo: 'Lista de 10 momentos de este año que me hicieron muy feliz contigo', texto: 'Mirar atrás y ver todo lo que hemos vivido me llena el corazón de gratitud.', icono: 'mail' },
  { day: 19, tag: 'Relax', categoria: 'actividad', titulo: 'Spa en casa', regalo: 'Mascarillas, té caliente y noche de desconexión total', texto: 'Cuidarnos y regalarnos calma también es amar bonito.', icono: 'spa' },
  { day: 20, tag: 'Dulce', categoria: 'ambas', titulo: 'Postre compartido', regalo: 'Hornear o comprar un postre navideño para comer entre los dos', texto: 'Que nunca nos falten excusas para compartir lo dulce de la vida.', icono: 'cake' },
  { day: 21, tag: 'Foto', categoria: 'actividad', titulo: 'Sesión de fotos', regalo: 'Tomarnos 3 fotos nuevas navideñas para subir al Álbum', texto: 'Quiero guardar cómo nos mirábamos en esta Navidad para verlas en muchos años.', icono: 'photo_camera' },
  { day: 22, tag: 'Sueño', categoria: 'actividad', titulo: 'Un sueño nuevo', regalo: 'Elegir juntos un viaje o meta nueva para agregar a Futuro', texto: 'Lo más bonito de estar contigo es imaginar todo lo que todavía nos falta vivir.', icono: 'auto_awesome' },
  { day: 23, tag: 'Abrazo', categoria: 'actividad', titulo: 'Víspera de Navidad', regalo: 'Vale por una noche de abrazos largos, luces navideñas y chocolate caliente', texto: 'A un día de Navidad, mi regalo favorito ya está aquí conmigo.', icono: 'favorite' },
  { day: 24, tag: 'Nochebuena', categoria: 'ambas', titulo: 'Feliz Navidad, amor', regalo: 'Nuestro regalo principal de Navidad + una promesa para el próximo año', texto: 'Gracias por ser mi hogar, mi alegría y mi compañía. Que esta sea la primera de muchísimas Navidades juntos. Estás, estoy.', icono: 'card_giftcard' }
];

const entries = new Map();
const openingDays = new Set();
let selectedYear = 2026;
let canPrepareAdvent = false;
let prepareMode = false;
let hasAnimatedGrid = false;
let activeRevealDay = null;
let suggestionCursor = 0;

const prefersReducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

function bogotaToday() {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Bogota',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).formatToParts(new Date());
  const read = (type) => Number(parts.find((p) => p.type === type)?.value || 0);
  return { year: read('year'), month: read('month'), day: read('day') };
}

function docIdFor(year, day) {
  return `${year}-${String(day).padStart(2, '0')}`;
}

function maxUnlockedDayFor(year) {
  const today = bogotaToday();
  if (year < today.year) return 24;
  if (year > today.year) return 0;
  if (today.month === 12) return Math.min(today.day, 24);
  return 0;
}

function isTodayInCalendar(year, day) {
  const today = bogotaToday();
  return year === today.year && today.month === 12 && today.day === day;
}

function daysUntilDecemberFirst(year) {
  const today = bogotaToday();
  const currentUtc = Date.UTC(today.year, today.month - 1, today.day);
  const targetUtc = Date.UTC(year, 11, 1);
  return Math.max(0, Math.round((targetUtc - currentUtc) / 86400000));
}

function setFeedback(element, message, isError = false) {
  if (!element) return;
  element.textContent = message;
  element.dataset.state = isError ? 'error' : 'success';
  element.hidden = !message;
}

function validIcon(name) {
  return ICON_OPTIONS.some((item) => item.id === name) ? name : 'card_giftcard';
}

function initYearOptions() {
  const today = bogotaToday();
  selectedYear = today.year;
  const years = [...new Set([today.year - 1, today.year, today.year + 1])]
    .filter((y) => y >= 2025)
    .sort((a, b) => b - a);
  yearSelect.replaceChildren();
  years.forEach((year) => {
    const option = document.createElement('option');
    option.value = String(year);
    option.textContent = `Diciembre ${year}`;
    option.selected = year === selectedYear;
    yearSelect.append(option);
  });
}

function initIconPicker() {
  if (!iconPicker) return;
  iconPicker.replaceChildren();
  ICON_OPTIONS.forEach(({ id, label }) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'advent-icon-choice';
    button.dataset.iconValue = id;
    button.setAttribute('aria-label', label);
    button.title = label;
    button.setAttribute('aria-pressed', String(id === 'card_giftcard'));
    const span = document.createElement('span');
    span.className = 'material-symbols-outlined';
    span.setAttribute('aria-hidden', 'true');
    span.textContent = id;
    button.append(span);
    iconPicker.append(button);
  });
}

function selectIcon(iconName) {
  const chosen = validIcon(iconName);
  editForm.elements.Icono.value = chosen;
  iconPicker?.querySelectorAll('.advent-icon-choice').forEach((button) => {
    button.setAttribute('aria-pressed', String(button.dataset.iconValue === chosen));
  });
}

function selectCategory(categoryValue) {
  const chosen = validCategory(categoryValue);
  if (editForm?.elements?.Categoria) {
    editForm.elements.Categoria.value = chosen;
  }
  categoryPicker?.querySelectorAll('.advent-category-choice').forEach((button) => {
    button.setAttribute('aria-pressed', String(button.dataset.categoryValue === chosen));
  });
}

function initSuggestChips() {
  if (!suggestChips) return;
  suggestChips.replaceChildren();
  const featured = [0, 1, 2, 3, 5, 7, 10, 23];
  featured.forEach((idx) => {
    const idea = GIFT_SUGGESTIONS[idx];
    const chip = document.createElement('button');
    chip.type = 'button';
    chip.className = 'advent-suggest-chip';
    chip.dataset.suggestionIndex = String(idx);
    chip.textContent = idea.tag;
    chip.title = `${idea.titulo}: ${idea.regalo}`;
    suggestChips.append(chip);
  });
}

function applySuggestionToForm(idea) {
  if (!idea) return;
  editForm.elements.Titulo.value = idea.titulo;
  editForm.elements.Regalo.value = idea.regalo;
  editForm.elements.Texto.value = idea.texto;
  selectCategory(idea.categoria || 'regalo');
  selectIcon(idea.icono);
}

function updateSummary() {
  const maxUnlocked = maxUnlockedDayFor(selectedYear);
  const today = bogotaToday();
  let openedCount = 0;
  let filledCount = 0;
  for (let day = 1; day <= 24; day += 1) {
    const entry = entries.get(day);
    if (entry) {
      filledCount += 1;
      if (entry.abierto) openedCount += 1;
    }
  }

  if (maxUnlocked === 0) {
    const remaining = daysUntilDecemberFirst(selectedYear);
    statusHeadline.textContent = remaining === 1
      ? `Mañana se desbloquea la casilla 1 de diciembre ${selectedYear}.`
      : `Faltan ${remaining} días para abrir la casilla 1 de diciembre ${selectedYear}.`;
  } else if (maxUnlocked >= 24) {
    statusHeadline.textContent = `¡Feliz Navidad! Las 24 casillas de diciembre ${selectedYear} están desbloqueadas.`;
  } else if (selectedYear === today.year && today.month === 12) {
    statusHeadline.textContent = `Hoy es ${today.day} de diciembre · ${maxUnlocked === 1 ? '1 casilla desbloqueada' : `${maxUnlocked} casillas desbloqueadas`}`;
  } else {
    statusHeadline.textContent = `${maxUnlocked} de 24 casillas desbloqueadas`;
  }

  const ratio = openedCount / 24;
  if (progressFill) progressFill.style.transform = `scaleX(${ratio})`;
  if (progressLabel) {
    progressLabel.textContent = prepareMode
      ? `${filledCount} de 24 preparadas`
      : `${openedCount} de 24 abiertas`;
  }

  const emptyCount = 24 - filledCount;
  if (prepareToggle) {
    prepareToggle.hidden = !canPrepareAdvent;
  }
  if (fillSuggestionsBtn) {
    fillSuggestionsBtn.hidden = !(canPrepareAdvent && prepareMode && emptyCount > 0);
    const labelSpan = fillSuggestionsBtn.querySelector('span:last-child');
    if (labelSpan) {
      labelSpan.textContent = emptyCount === 24
        ? 'Llenar 24 con sugerencias'
        : `Llenar ${emptyCount} vacías con sugerencias`;
    }
  }
}

function createSparkleBurst(tileElement) {
  if (!tileElement || prefersReducedMotion()) return;
  const layer = document.createElement('div');
  layer.className = 'advent-sparkle-layer';
  layer.setAttribute('aria-hidden', 'true');
  tileElement.append(layer);

  const colors = ['', 'advent-sparkle--olive', 'advent-sparkle--berry'];
  const count = 10;
  for (let i = 0; i < count; i += 1) {
    const dot = document.createElement('span');
    dot.className = `advent-sparkle ${colors[i % colors.length]}`.trim();
    layer.append(dot);
    const angle = (Math.PI * 2 * i) / count + (i % 2 === 0 ? 0.15 : -0.15);
    const distance = 36 + (i % 3) * 14;
    const tx = Math.cos(angle) * distance;
    const ty = Math.sin(angle) * distance - 10;
    dot.animate?.(
      [
        { opacity: 0, transform: 'translate3d(0, 0, 0) scale(0.5)' },
        { opacity: 1, transform: `translate3d(${tx * 0.55}px, ${ty * 0.55}px, 0) scale(1.15)`, offset: 0.32 },
        { opacity: 0, transform: `translate3d(${tx}px, ${ty}px, 0) scale(0.4)` }
      ],
      { duration: 540, easing: 'cubic-bezier(0.23, 1, 0.32, 1)', fill: 'forwards' }
    );
  }
  window.setTimeout(() => layer.remove(), 600);
}

function nudgeLockedTile(tileElement) {
  if (!tileElement || prefersReducedMotion() || typeof tileElement.animate !== 'function') return;
  tileElement.animate(
    [
      { transform: 'translateX(0)' },
      { transform: 'translateX(-5px)' },
      { transform: 'translateX(5px)' },
      { transform: 'translateX(-3px)' },
      { transform: 'translateX(2px)' },
      { transform: 'translateX(0)' }
    ],
    { duration: 260, easing: 'cubic-bezier(0.23, 1, 0.32, 1)' }
  );
}

function renderGrid() {
  if (!grid) return;
  const maxUnlocked = maxUnlockedDayFor(selectedYear);
  const shouldStagger = !hasAnimatedGrid;
  hasAnimatedGrid = true;

  if (board) board.dataset.prepare = String(prepareMode);
  grid.replaceChildren();

  for (let day = 1; day <= 24; day += 1) {
    const entry = entries.get(day) || null;
    const isUnlocked = day <= maxUnlocked;
    const isToday = isTodayInCalendar(selectedYear, day);
    const state = !isUnlocked ? 'locked' : (entry?.abierto ? 'opened' : 'ready');

    const tile = document.createElement('li');
    tile.className = shouldStagger ? 'advent-tile is-entering' : 'advent-tile';
    if (shouldStagger) tile.style.setProperty('--tile-stagger', `${Math.min(day - 1, 10) * 24}ms`);
    tile.dataset.day = String(day);
    tile.dataset.state = state;
    tile.dataset.filled = String(Boolean(entry));
    tile.dataset.today = String(isToday);

    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'advent-tile__button';
    button.dataset.day = String(day);

    const ariaDetail = prepareMode
      ? (entry ? `Editar casilla del ${day} de diciembre` : `Preparar casilla del ${day} de diciembre`)
      : state === 'locked'
        ? `Casilla ${day} de diciembre, bloqueada hasta el ${day} de diciembre`
        : state === 'opened'
          ? `Abrir sorpresa guardada del ${day} de diciembre: ${entry.titulo || entry.regalo}`
          : `Abrir casilla del ${day} de diciembre`;
    button.setAttribute('aria-label', ariaDetail);

    const inside = document.createElement('span');
    inside.className = 'advent-tile__inside';
    const insideIconWrap = document.createElement('span');
    insideIconWrap.className = 'advent-tile__inside-icon';
    insideIconWrap.setAttribute('aria-hidden', 'true');
    const insideIcon = document.createElement('span');
    insideIcon.className = 'material-symbols-outlined';
    insideIcon.textContent = validIcon(entry?.icono);
    insideIconWrap.append(insideIcon);

    const insideDay = document.createElement('span');
    insideDay.className = 'advent-tile__inside-day';
    insideDay.textContent = `Día ${day}`;

    const categoryMeta = getCategoryMeta(entry?.categoria);
    const insideCategory = document.createElement('span');
    insideCategory.className = 'advent-tile__inside-category';
    insideCategory.dataset.category = categoryMeta.id;
    insideCategory.textContent = categoryMeta.label;

    const insideTitle = document.createElement('span');
    insideTitle.className = 'advent-tile__inside-title';
    insideTitle.textContent = entry?.titulo || entry?.regalo || 'Sorpresa lista';

    const insideCta = document.createElement('span');
    insideCta.className = 'advent-tile__inside-cta';
    insideCta.textContent = categoryMeta.id === 'actividad' ? 'Ver actividad' : categoryMeta.id === 'ambas' ? 'Ver sorpresa' : 'Ver regalo';

    inside.append(insideIconWrap, insideDay, insideCategory, insideTitle, insideCta);

    const door = document.createElement('span');
    door.className = 'advent-tile__door';
    const seal = document.createElement('span');
    seal.className = 'advent-tile__seal';
    seal.setAttribute('aria-hidden', 'true');
    const sealIcon = document.createElement('span');
    sealIcon.className = 'material-symbols-outlined';
    if (prepareMode) {
      sealIcon.textContent = entry ? 'check' : 'add';
    } else if (state === 'locked') {
      sealIcon.textContent = 'lock';
    } else if (day === 24) {
      sealIcon.textContent = 'star';
    } else if (isToday) {
      sealIcon.textContent = 'redeem';
    } else {
      sealIcon.textContent = 'card_giftcard';
    }
    seal.append(sealIcon);

    const numeral = document.createElement('span');
    numeral.className = 'advent-tile__number';
    numeral.textContent = String(day);

    const caption = document.createElement('span');
    caption.className = 'advent-tile__caption';
    if (prepareMode) {
      caption.textContent = entry ? `Lista · ${categoryMeta.label}` : 'Sin preparar';
    } else if (state === 'locked') {
      caption.textContent = `${day} de dic`;
    } else if (!entry) {
      caption.textContent = canPrepareAdvent ? 'Preparar hoy' : 'Próximamente';
    } else if (isToday) {
      caption.textContent = '¡Ábrela hoy!';
    } else {
      caption.textContent = 'Toca para abrir';
    }

    door.append(seal, numeral, caption);
    button.append(inside, door);
    tile.append(button);
    grid.append(tile);
  }

  updateSummary();
}

function openRevealDialog(day) {
  const entry = entries.get(day);
  if (!entry || !revealDialog) return;
  activeRevealDay = day;
  const cat = getCategoryMeta(entry.categoria);
  revealBadge.textContent = `Día ${day} · ${day} de diciembre`;
  revealIcon.textContent = validIcon(entry.icono);
  revealTitle.textContent = entry.titulo || `Sorpresa del ${day} de diciembre`;
  if (revealCategory) revealCategory.dataset.category = cat.id;
  if (revealCategoryIcon) revealCategoryIcon.textContent = cat.icon;
  if (revealCategoryLabel) revealCategoryLabel.textContent = cat.label;
  if (revealGiftIcon) revealGiftIcon.textContent = cat.icon;
  if (revealGiftHeading) revealGiftHeading.textContent = cat.revealHeading;
  revealText.textContent = `“${entry.texto}”`;
  revealGift.textContent = entry.regalo;
  if (revealEditBtn) revealEditBtn.hidden = !canPrepareAdvent;
  if (!revealDialog.open) revealDialog.showModal();
}

function openEditDialog(day) {
  if (!canPrepareAdvent || !editDialog || !editForm) return;
  const entry = entries.get(day) || null;
  editForm.reset();
  editForm.elements.Dia.value = String(day);
  editForm.elements.Titulo.value = entry?.titulo || '';
  editForm.elements.Regalo.value = entry?.regalo || '';
  editForm.elements.Texto.value = entry?.texto || '';
  selectCategory(entry?.categoria || GIFT_SUGGESTIONS[day - 1]?.categoria || 'regalo');
  selectIcon(entry?.icono || GIFT_SUGGESTIONS[day - 1]?.icono || 'card_giftcard');

  editEyebrow.textContent = `${day} de diciembre de ${selectedYear}`;
  editHeading.textContent = entry ? `Editar día ${day}` : `Preparar día ${day}`;
  editSaveBtn.textContent = entry ? 'Guardar cambios' : 'Guardar casilla';
  editDeleteBtn.hidden = !entry;
  if (resealWrap) {
    resealWrap.hidden = !entry?.abierto;
    editForm.elements.Resellar.checked = false;
  }
  suggestionCursor = day - 1;
  setFeedback(editFeedback, '');
  if (!editDialog.open) editDialog.showModal();
  editForm.elements.Regalo.focus();
}

async function unwrapTile(day, tileElement) {
  const entry = entries.get(day);
  if (!entry) {
    if (canPrepareAdvent) {
      showToast(`La casilla ${day} aún está vacía. ¡Prepárala con una sorpresa!`);
      openEditDialog(day);
    } else {
      showToast('Esta sorpresa todavía se está preparando con cariño ✨');
    }
    return;
  }
  if (entry.abierto) {
    openRevealDialog(day);
    return;
  }
  if (openingDays.has(day)) return;
  openingDays.add(day);

  tileElement.classList.add('is-opening');
  createSparkleBurst(tileElement);

  const persistPromise = updateDoc(doc(db, 'Adviento', docIdFor(selectedYear, day)), {
    Abierto: true,
    AbiertoEn: serverTimestamp()
  }).then(() => {
    entries.set(day, { ...entry, abierto: true, abiertoEn: new Date() });
  }).catch((error) => {
    console.warn('No se pudo marcar la casilla como abierta en Adviento.', error);
    setFeedback(
      feedback,
      error.code === 'permission-denied'
        ? 'Publica las reglas actualizadas de firebase/firestore.rules para guardar el estado de Adviento.'
        : 'Abrimos tu sorpresa, pero no pudimos guardar el estado en Firebase.',
      true
    );
  });

  const revealDelay = prefersReducedMotion() ? 160 : 480;
  await new Promise((resolve) => window.setTimeout(resolve, revealDelay));
  await persistPromise;
  openingDays.delete(day);
  renderGrid();
  openRevealDialog(day);
}

async function loadAdventYear(year) {
  if (!grid) return;
  selectedYear = year;
  hasAnimatedGrid = false;
  grid.innerHTML = '<li class="advent-loading">Cargando nuestras 24 sorpresas…</li>';
  try {
    const user = await waitForAuthUser();
    if (!user) return;
    const roleState = await getUserRole();
    canPrepareAdvent = roleState.canPrepareAdvent;
    if (!canPrepareAdvent) {
      prepareMode = false;
      if (prepareBanner) prepareBanner.hidden = true;
    }
    const snapshot = await getDocs(query(adventRef, where('Anio', '==', selectedYear)));
    entries.clear();
    snapshot.docs.forEach((document) => {
      const data = document.data();
      const day = Number(data.Dia);
      if (!Number.isInteger(day) || day < 1 || day > 24) return;
      entries.set(day, {
        id: document.id,
        anio: selectedYear,
        dia: day,
        titulo: String(data.Titulo || '').trim(),
        texto: String(data.Texto || '').trim(),
        regalo: String(data.Regalo || '').trim(),
        categoria: validCategory(data.Categoria),
        icono: validIcon(data.Icono),
        abierto: Boolean(data.Abierto),
        abiertoEn: data.AbiertoEn || null,
        creadoPor: String(data.CreadoPor || ''),
        creadoEn: data.CreadoEn || null
      });
    });
    setFeedback(feedback, '');
    renderGrid();
  } catch (error) {
    console.warn('No se pudo cargar la colección Adviento.', error);
    entries.clear();
    renderGrid();
    setFeedback(
      feedback,
      error.code === 'permission-denied'
        ? 'Falta publicar las reglas de la colección Adviento (firebase/firestore.rules) en Firebase Console.'
        : 'No pudimos cargar las sorpresas de Adviento. Revisa tu conexión e inténtalo de nuevo.',
      true
    );
  }
}

async function fillEmptyDaysWithSuggestions() {
  if (!canPrepareAdvent) return;
  const user = auth.currentUser;
  if (!user?.email) {
    showToast('Inicia sesión para guardar las sugerencias.', { tone: 'error' });
    return;
  }
  const emptyDays = [];
  for (let day = 1; day <= 24; day += 1) {
    if (!entries.has(day)) emptyDays.push(day);
  }
  if (!emptyDays.length) {
    showToast('Todas las 24 casillas ya están preparadas.');
    return;
  }
  const confirmed = await confirmDialog({
    title: `¿Llenar ${emptyDays.length} ${emptyDays.length === 1 ? 'casilla vacía' : 'casillas vacías'}?`,
    description: 'Se guardarán regalitos y mensajes románticos sugeridos en Firebase. Luego podrás editar cualquier día cuando quieras.',
    confirmLabel: 'Llenar con sugerencias',
    cancelLabel: 'Cancelar'
  });
  if (!confirmed) return;

  fillSuggestionsBtn.disabled = true;
  try {
    const batch = writeBatch(db);
    emptyDays.forEach((day) => {
      const idea = GIFT_SUGGESTIONS[day - 1];
      const ref = doc(db, 'Adviento', docIdFor(selectedYear, day));
      batch.set(ref, {
        Anio: selectedYear,
        Dia: day,
        Titulo: idea.titulo,
        Texto: idea.texto,
        Regalo: idea.regalo,
        Categoria: validCategory(idea.categoria),
        Icono: idea.icono,
        Abierto: false,
        CreadoPor: user.email,
        CreadoEn: serverTimestamp()
      });
    });
    await batch.commit();
    emptyDays.forEach((day) => {
      const idea = GIFT_SUGGESTIONS[day - 1];
      entries.set(day, {
        id: docIdFor(selectedYear, day),
        anio: selectedYear,
        dia: day,
        titulo: idea.titulo,
        texto: idea.texto,
        regalo: idea.regalo,
        categoria: validCategory(idea.categoria),
        icono: idea.icono,
        abierto: false,
        abiertoEn: null,
        creadoPor: user.email,
        creadoEn: new Date()
      });
    });
    setFeedback(feedback, '');
    renderGrid();
    showToast(`¡Listo! Se prepararon ${emptyDays.length} casillas con sugerencias.`);
  } catch (error) {
    console.error('No se pudieron llenar las casillas sugeridas en Adviento.', error);
    setFeedback(
      feedback,
      error.code === 'permission-denied'
        ? 'Firestore rechazó el guardado. Publica las reglas actualizadas de firebase/firestore.rules (colección Adviento).'
        : 'No pudimos guardar las sugerencias. Revisa tu conexión e inténtalo de nuevo.',
      true
    );
  } finally {
    fillSuggestionsBtn.disabled = false;
  }
}

yearSelect?.addEventListener('change', () => {
  const chosen = Number(yearSelect.value);
  if (Number.isInteger(chosen)) loadAdventYear(chosen);
});

prepareToggle?.addEventListener('click', () => {
  if (!canPrepareAdvent) return;
  prepareMode = !prepareMode;
  prepareToggle.setAttribute('aria-pressed', String(prepareMode));
  if (prepareLabel) prepareLabel.textContent = prepareMode ? 'Listo, volver' : 'Preparar regalos';
  if (prepareBanner) prepareBanner.hidden = !prepareMode;
  renderGrid();
});

fillSuggestionsBtn?.addEventListener('click', fillEmptyDaysWithSuggestions);

grid?.addEventListener('click', (event) => {
  const button = event.target.closest('.advent-tile__button');
  if (!button) return;
  const tile = button.closest('.advent-tile');
  const day = Number(button.dataset.day);
  if (!Number.isInteger(day) || day < 1 || day > 24) return;

  if (prepareMode) {
    openEditDialog(day);
    return;
  }

  const maxUnlocked = maxUnlockedDayFor(selectedYear);
  if (day > maxUnlocked) {
    nudgeLockedTile(tile);
    showToast(`Aún no es momento ✨ La casilla ${day} se desbloquea el ${day} de diciembre.`);
    return;
  }

  unwrapTile(day, tile);
});

document.querySelectorAll('#advent-reveal-close, #advent-reveal-ok').forEach((button) => {
  button.addEventListener('click', () => revealDialog?.close());
});
revealDialog?.addEventListener('click', (event) => {
  if (event.target === revealDialog) revealDialog.close();
});
revealEditBtn?.addEventListener('click', () => {
  const day = activeRevealDay;
  revealDialog?.close();
  if (day) openEditDialog(day);
});

document.querySelectorAll('#advent-edit-close, #advent-edit-cancel').forEach((button) => {
  button.addEventListener('click', () => editDialog?.close());
});
editDialog?.addEventListener('click', (event) => {
  if (event.target === editDialog) editDialog.close();
});

categoryPicker?.addEventListener('click', (event) => {
  const button = event.target.closest('.advent-category-choice');
  if (!button) return;
  selectCategory(button.dataset.categoryValue);
});

iconPicker?.addEventListener('click', (event) => {
  const button = event.target.closest('.advent-icon-choice');
  if (!button) return;
  selectIcon(button.dataset.iconValue);
});

suggestDayBtn?.addEventListener('click', () => {
  const idea = GIFT_SUGGESTIONS[suggestionCursor % GIFT_SUGGESTIONS.length];
  applySuggestionToForm(idea);
  suggestionCursor = (suggestionCursor + 1) % GIFT_SUGGESTIONS.length;
  showToast(`Sugerencia cargada: ${idea.titulo}`);
});

suggestChips?.addEventListener('click', (event) => {
  const chip = event.target.closest('.advent-suggest-chip');
  if (!chip) return;
  const idea = GIFT_SUGGESTIONS[Number(chip.dataset.suggestionIndex)];
  if (!idea) return;
  applySuggestionToForm(idea);
});

editDeleteBtn?.addEventListener('click', async () => {
  if (!canPrepareAdvent) return;
  const day = Number(editForm.elements.Dia.value);
  if (!entries.has(day)) return;
  const confirmed = await confirmDialog({
    title: `¿Vaciar la casilla ${day}?`,
    description: 'Se eliminará el mensaje y el regalo guardado para este día.',
    confirmLabel: 'Vaciar casilla',
    cancelLabel: 'Conservar'
  });
  if (!confirmed) return;

  editDeleteBtn.disabled = true;
  try {
    await deleteDoc(doc(db, 'Adviento', docIdFor(selectedYear, day)));
    entries.delete(day);
    editDialog?.close();
    renderGrid();
    showToast(`Casilla ${day} vaciada.`);
  } catch (error) {
    setFeedback(
      editFeedback,
      error.code === 'permission-denied'
        ? 'Tu cuenta no tiene permiso para vaciar esta casilla.'
        : 'No pudimos vaciar la casilla. Inténtalo de nuevo.',
      true
    );
  } finally {
    editDeleteBtn.disabled = false;
  }
});

editForm?.addEventListener('submit', async (event) => {
  event.preventDefault();
  if (!canPrepareAdvent) return;
  if (!editForm.reportValidity()) return;
  const user = auth.currentUser;
  if (!user?.email) {
    setFeedback(editFeedback, 'Tu sesión no está activa. Inicia sesión otra vez para guardar.', true);
    return;
  }

  const day = Number(editForm.elements.Dia.value);
  const titulo = editForm.elements.Titulo.value.trim();
  const categoria = validCategory(editForm.elements.Categoria?.value);
  const regalo = editForm.elements.Regalo.value.trim();
  const texto = editForm.elements.Texto.value.trim();
  const icono = validIcon(editForm.elements.Icono.value);
  const prior = entries.get(day) || null;
  const reseal = Boolean(editForm.elements.Resellar?.checked);
  const abierto = prior ? (reseal ? false : prior.abierto) : false;

  editSaveBtn.disabled = true;
  setFeedback(editFeedback, 'Guardando casilla…');
  try {
    const docRef = doc(db, 'Adviento', docIdFor(selectedYear, day));
    if (prior) {
      const updatePayload = {
        Titulo: titulo,
        Texto: texto,
        Regalo: regalo,
        Categoria: categoria,
        Icono: icono,
        Abierto: abierto
      };
      if (reseal) updatePayload.AbiertoEn = null;
      await updateDoc(docRef, updatePayload);
      entries.set(day, {
        ...prior,
        titulo,
        texto,
        regalo,
        categoria,
        icono,
        abierto,
        abiertoEn: reseal ? null : prior.abiertoEn
      });
    } else {
      const createPayload = {
        Anio: selectedYear,
        Dia: day,
        Texto: texto,
        Regalo: regalo,
        Categoria: categoria,
        Icono: icono,
        Abierto: false,
        CreadoPor: user.email,
        CreadoEn: serverTimestamp()
      };
      if (titulo) createPayload.Titulo = titulo;
      await setDoc(docRef, createPayload);
      entries.set(day, {
        id: docIdFor(selectedYear, day),
        anio: selectedYear,
        dia: day,
        titulo,
        texto,
        regalo,
        categoria,
        icono,
        abierto: false,
        abiertoEn: null,
        creadoPor: user.email,
        creadoEn: new Date()
      });
    }
    editDialog?.close();
    setFeedback(feedback, '');
    renderGrid();
    showToast(`Día ${day} guardado en el calendario.`);
  } catch (error) {
    console.error('No se pudo guardar el día en Adviento.', error);
    setFeedback(
      editFeedback,
      error.code === 'permission-denied'
        ? 'Firestore rechazó el guardado. Publica las reglas de la colección Adviento en Firebase Console.'
        : 'No pudimos guardar la casilla. Revisa tu conexión e inténtalo de nuevo.',
      true
    );
  } finally {
    editSaveBtn.disabled = false;
  }
});

initYearOptions();
initIconPicker();
initSuggestChips();
loadAdventYear(selectedYear);
