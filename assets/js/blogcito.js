import { auth, db, waitForAuthUser } from './firebase-client.js?v=20261201';
import { addDoc, collection, deleteDoc, doc, getDocs, serverTimestamp } from 'https://www.gstatic.com/firebasejs/13.1.0/firebase-firestore.js';
import { formatCreatorMetadata } from './firestore-fields.js?v=20261201';
import { clearMediaPreview, resolveMediaUrl, showMediaPreview, uploadMediaFile, validateVideoFile } from './media-storage.js?v=20261201d';
import { confirmDialog, showToast } from './ui-feedback.js?v=20261201';
import { getUserRole } from './user-role.js?v=20261201z';

let canWrite = false;
let canDelete = false;

const MONTHS = [
  { name: 'Enero', flower: 'enero' }, { name: 'Febrero', flower: 'febrero' },
  { name: 'Marzo', flower: 'marzo' }, { name: 'Abril', flower: 'abril' },
  { name: 'Mayo', flower: 'mayo' }, { name: 'Junio', flower: 'junio' },
  { name: 'Julio', flower: 'julio' }, { name: 'Agosto', flower: 'agosto' },
  { name: 'Septiembre', flower: 'septiembre' }, { name: 'Octubre', flower: 'octubre' },
  { name: 'Noviembre', flower: 'noviembre' }, { name: 'Diciembre', flower: 'diciembre' }
];
const MONTH_INDEX = new Map(MONTHS.map((month, index) => [month.name, index]));
const START_YEAR = 2025;
const START_MONTH_INDEX = 10;
const videosRef = collection(db, 'blogicito');
const yearsContainer = document.querySelector('#blogcito-years');
const summary = document.querySelector('#blogcito-summary');
const pageFeedback = document.querySelector('#blogcito-feedback');
const dialog = document.querySelector('#blogcito-dialog');
const monthView = document.querySelector('#blog-month-view');
const form = document.querySelector('#blog-entry-form');
const formTitle = document.querySelector('#blog-form-title');
const formFeedback = document.querySelector('#blog-form-feedback');
const dialogFeedback = document.querySelector('#blog-dialog-feedback');
const videoList = document.querySelector('#blog-video-list');
const player = document.querySelector('#blog-player');
const favoriteFilter = document.querySelector('#blog-favorite-filter');
const sourceSwitch = document.querySelector('#blog-source-switch');
const youtubePanel = document.querySelector('#blog-source-youtube');
const filePanel = document.querySelector('#blog-source-file');
const videoFileInput = document.querySelector('#blog-video-input');
const videoPreview = document.querySelector('#blog-video-preview');
const videoFileStatus = document.querySelector('#blog-file-status');

let videos = [];
let onlyFavorites = false;
let selectedMonth = null;
let lastTrigger = null;
let sourceMode = 'youtube';
let selectedVideoFile = null;

const setFeedback = (element, message, state = '') => {
  element.textContent = message;
  if (state) element.dataset.state = state;
  else delete element.dataset.state;
};

function youtubeId(value) {
  try {
    const url = new URL(value.trim());
    const host = url.hostname.toLowerCase().replace(/^www\./, '');
    let id = '';
    if (host === 'youtu.be') id = url.pathname.split('/').filter(Boolean)[0] || '';
    else if (['youtube.com', 'm.youtube.com', 'youtube-nocookie.com'].includes(host)) {
      if (url.pathname === '/watch') id = url.searchParams.get('v') || '';
      else if (/^\/(shorts|embed|live)\//.test(url.pathname)) id = url.pathname.split('/')[2] || '';
    }
    return /^[\w-]{11}$/.test(id) ? id : null;
  } catch {
    return null;
  }
}

function normalizeVideoPath(rawPath) {
  const value = String(rawPath || '').trim();
  if (!value) return '';
  if (/^(https?:)?\/\//i.test(value) || value.startsWith('/')) return value;
  const cleaned = value.replace(/^\.?\/*/, '');
  return /^videos\//i.test(cleaned) ? `videos/${cleaned.slice(7)}` : `videos/${cleaned}`;
}

function readVideo(data, id) {
  const year = Number(data.Anio);
  const month = String(data.Mes || '');
  if (!Number.isInteger(year) || year < START_YEAR || !MONTH_INDEX.has(month)
    || (year === START_YEAR && MONTH_INDEX.get(month) < START_MONTH_INDEX)) return null;

  const link = String(data.LinkYouTube || '').trim();
  const rawVideoPath = String(data.RutaVideo || '').trim();
  const videoId = link ? youtubeId(link) : null;
  const videoPath = rawVideoPath ? normalizeVideoPath(rawVideoPath) : '';
  if (!videoId && !videoPath) return null;

  const sourceType = videoPath && !videoId ? 'file' : (data.Tipo === 'archivo' && videoPath ? 'file' : 'youtube');
  const tags = Array.isArray(data.Tags) ? data.Tags.filter((tag) => typeof tag === 'string').map((tag) => tag.trim()).filter(Boolean) : [];
  return {
    id,
    year,
    month,
    sourceType,
    videoId,
    videoPath,
    title: String(data.Titulo || '').trim(),
    tags,
    favorite: data.Favorito === true,
    creadoPor: String(data.CreadoPor || ''),
    creadoEn: data.CreadoEn || null
  };
}

function visibleVideos() {
  return videos.filter((video) => !onlyFavorites || video.favorite);
}

function setSourceMode(mode) {
  sourceMode = mode === 'file' ? 'file' : 'youtube';
  sourceSwitch?.querySelectorAll('button[data-source]').forEach((button) => {
    button.setAttribute('aria-pressed', String(button.dataset.source === sourceMode));
  });
  if (youtubePanel) youtubePanel.hidden = sourceMode !== 'youtube';
  if (filePanel) filePanel.hidden = sourceMode !== 'file';
  if (form.elements.youtubeUrl) form.elements.youtubeUrl.required = sourceMode === 'youtube';
  setFeedback(formFeedback, '');
}

sourceSwitch?.addEventListener('click', (event) => {
  const button = event.target.closest('button[data-source]');
  if (!button) return;
  setSourceMode(button.dataset.source);
});

videoFileInput?.addEventListener('change', async () => {
  const file = videoFileInput.files?.[0] || null;
  if (!file) {
    selectedVideoFile = null;
    clearMediaPreview(videoPreview);
    if (videoFileStatus) videoFileStatus.textContent = '';
    return;
  }
  const error = validateVideoFile(file);
  if (error) {
    selectedVideoFile = null;
    videoFileInput.value = '';
    clearMediaPreview(videoPreview);
    if (videoFileStatus) videoFileStatus.textContent = error;
    return;
  }
  selectedVideoFile = file;
  if (videoFileStatus) videoFileStatus.textContent = `Video listo para subir (${(file.size / (1024 * 1024)).toFixed(1)} MB).`;
  await showMediaPreview(videoPreview, { file, alt: file.name });
});

let hasAnimatedCalendar = false;

function renderCalendar() {
  const shouldStagger = !hasAnimatedCalendar;
  hasAnimatedCalendar = true;
  let staggerIndex = 0;
  const shownVideos = visibleVideos();
  const years = [...new Set([...shownVideos.map((video) => video.year), new Date().getFullYear(), START_YEAR])]
    .filter((year) => year >= START_YEAR)
    .sort((a, b) => b - a);
  yearsContainer.replaceChildren();
  summary.textContent = `${shownVideos.length} ${shownVideos.length === 1 ? 'video guardado' : 'videos guardados'}${onlyFavorites ? ' en favoritos' : ''}`;
  if (!shownVideos.length && onlyFavorites) {
    const empty = document.createElement('p');
    empty.className = 'blogcito-empty';
    empty.textContent = 'Todavía no hay videos favoritos. Puedes marcar uno al agregarlo.';
    yearsContainer.append(empty);
    return;
  }

  years.forEach((year) => {
    const yearVideos = shownVideos.filter((video) => video.year === year);
    const section = document.createElement('section');
    section.className = 'blogcito-year';
    const heading = document.createElement('div');
    heading.className = 'blogcito-year__heading';
    const title = document.createElement('h2');
    title.textContent = String(year);
    const count = document.createElement('span');
    count.textContent = `${yearVideos.length} ${yearVideos.length === 1 ? 'video' : 'videos'}`;
    heading.append(title, count);
    const grid = document.createElement('div');
    grid.className = 'blogcito-month-grid';

    const availableMonths = year === START_YEAR ? MONTHS.slice(START_MONTH_INDEX) : MONTHS;
    availableMonths.forEach((month) => {
      const index = MONTH_INDEX.get(month.name);
      const monthVideos = yearVideos.filter((video) => video.month === month.name).sort((a, b) => a.id.localeCompare(b.id));
      const card = document.createElement('button');
      card.type = 'button';
      card.className = shouldStagger ? 'blogcito-month is-entering' : 'blogcito-month';
      if (shouldStagger) {
        card.style.setProperty('--month-stagger', `${Math.min(staggerIndex, 8) * 30}ms`);
        staggerIndex += 1;
      }
      card.dataset.monthIndex = String(index);
      card.dataset.hasVideos = String(monthVideos.length > 0);
      card.setAttribute('aria-label', `${month.name} ${year}, ${monthVideos.length} ${monthVideos.length === 1 ? 'video' : 'videos'}`);
      const top = document.createElement('span');
      top.className = 'blogcito-month__top';
      const flower = document.createElement('span');
      flower.className = 'blogcito-month__flower';
      flower.setAttribute('aria-hidden', 'true');
      const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
      svg.setAttribute('viewBox', '0 0 64 64');
      const use = document.createElementNS('http://www.w3.org/2000/svg', 'use');
      use.setAttribute('href', `#blog-flower-${month.flower}`);
      svg.append(use);
      flower.append(svg);
      const badge = document.createElement('span');
      badge.className = 'blogcito-month__count';
      badge.textContent = String(monthVideos.length);
      top.append(flower, badge);
      const name = document.createElement('span');
      name.className = 'blogcito-month__name';
      name.textContent = month.name;
      const hint = document.createElement('span');
      hint.className = 'blogcito-month__hint';
      hint.textContent = monthVideos.length ? (monthVideos.length === 1 ? 'Ver recuerdo' : 'Ver recuerdos') : 'Agregar un recuerdo';
      card.append(top, name, hint);
      card.addEventListener('click', () => openMonth(year, month.name, card));
      grid.append(card);
    });
    section.append(heading, grid);
    yearsContainer.append(section);
  });
}

function stopActivePlayer() {
  const activeVideo = player.querySelector('video');
  if (activeVideo) {
    activeVideo.pause();
    activeVideo.removeAttribute('src');
    activeVideo.load();
  }
  player.replaceChildren();
}

function showEmptyPlayer(message) {
  stopActivePlayer();
  const text = document.createElement('p');
  text.className = 'blogcito-player__empty';
  text.textContent = message;
  player.replaceChildren(text);
}

async function playVideo(video, button) {
  stopActivePlayer();
  videoList.querySelectorAll('.blogcito-video-choice').forEach((choice) => choice.setAttribute('aria-current', String(choice === button)));

  if (video.sourceType === 'file') {
    const media = document.createElement('video');
    media.controls = true;
    media.playsInline = true;
    media.preload = 'metadata';
    media.setAttribute('aria-label', video.title || `Video guardado, ${video.month} ${video.year}`);
    media.src = await resolveMediaUrl(video.videoPath);
    media.addEventListener('error', () => {
      showEmptyPlayer('No pudimos reproducir este video. Verifica que el archivo exista en la carpeta videos/.');
    }, { once: true });
    player.replaceChildren(media);
    return;
  }

  const iframe = document.createElement('iframe');
  iframe.title = video.title || `Video de YouTube, ${video.month} ${video.year}`;
  iframe.src = `https://www.youtube-nocookie.com/embed/${video.videoId}?autoplay=1&rel=0`;
  iframe.allow = 'accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share';
  iframe.referrerPolicy = 'strict-origin-when-cross-origin';
  iframe.allowFullscreen = true;
  player.replaceChildren(iframe);
}

function renderMonthVideos() {
  const [year, month] = selectedMonth;
  const monthVideos = visibleVideos().filter((video) => video.year === year && video.month === month);
  videoList.replaceChildren();
  dialogFeedback.textContent = '';
  if (!monthVideos.length) {
    showEmptyPlayer(onlyFavorites ? 'No hay favoritos para este mes.' : 'Este mes todavía está esperando su primer recuerdo.');
    return;
  }
  monthVideos.forEach((video, index) => {
    const item = document.createElement('li');
    item.className = 'blogcito-video-list__item';
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'blogcito-video-choice';
    button.setAttribute('aria-current', 'false');
    const label = document.createElement('span');
    label.textContent = video.title || `Video ${index + 1}`;
    const sourceBadge = document.createElement('span');
    sourceBadge.className = 'blogcito-video-choice__badge';
    sourceBadge.dataset.source = video.sourceType;
    sourceBadge.textContent = video.sourceType === 'file' ? 'Video' : 'YouTube';
    const tags = document.createElement('span');
    tags.className = 'blogcito-video-choice__tags';
    tags.textContent = video.tags.length ? video.tags.join(' · ') : 'Sin tags';
    const creator = document.createElement('span');
    creator.className = 'blogcito-video-choice__creator';
    creator.textContent = `Creado por ${formatCreatorMetadata(video.creadoPor, video.creadoEn)}`;
    const heart = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    heart.setAttribute('viewBox', '0 0 24 24');
    heart.setAttribute('aria-label', 'Favorito');
    heart.classList.add('blogcito-video-choice__favorite');
    heart.toggleAttribute('hidden', !video.favorite);
    const heartPath = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    heartPath.setAttribute('d', 'M20.8 4.6a5.5 5.5 0 0 0-7.8 0L12 5.7l-1.1-1.1a5.5 5.5 0 0 0-7.8 7.8l1.1 1.1L12 21l7.8-7.5 1.1-1.1a5.5 5.5 0 0 0-.1-7.8Z');
    heart.append(heartPath);
    button.append(label, sourceBadge, heart, tags, creator);
    button.addEventListener('click', () => playVideo(video, button));
    item.append(button);
    if (canDelete) {
      const removeButton = document.createElement('button');
      removeButton.type = 'button';
      removeButton.className = 'blogcito-video-delete';
      removeButton.setAttribute('aria-label', `Eliminar ${video.title || `Video ${index + 1}`}`);
      removeButton.title = 'Eliminar video';
      removeButton.textContent = '×';
      removeButton.addEventListener('click', async () => {
        if (!canDelete) return;
        const confirmed = await confirmDialog({
          title: '¿Eliminar este video?',
          description: `“${video.title || `Video ${index + 1}`}” se quitará de Blogcito.`,
          confirmLabel: 'Eliminar',
          cancelLabel: 'Conservar'
        });
        if (!confirmed) return;
        removeButton.disabled = true;
        try {
          await deleteDoc(doc(db, 'blogicito', video.id));
          videos = videos.filter((entry) => entry.id !== video.id);
          renderCalendar();
          renderMonthVideos();
          showToast('Video eliminado de Blogcito.');
        } catch (error) {
          removeButton.disabled = false;
          setFeedback(
            dialogFeedback,
            error?.code === 'permission-denied'
              ? 'Tu cuenta no tiene permiso para eliminar videos.'
              : 'No pudimos eliminar el video. Inténtalo de nuevo.'
          );
        }
      });
      item.append(removeButton);
    }
    videoList.append(item);
    if (index === 0) playVideo(video, button);
  });
}

function showMonthView() {
  monthView.hidden = false;
  form.hidden = true;
}

function openMonth(year, month, trigger) {
  selectedMonth = [year, month];
  lastTrigger = trigger;
  document.querySelector('#blog-dialog-title').textContent = `${month} ${year}`;
  showMonthView();
  renderMonthVideos();
  if (!dialog.open) dialog.showModal();
}

function openForm({ year = new Date().getFullYear(), month = MONTHS[new Date().getMonth()].name, title = 'Nuevo video', trigger } = {}) {
  lastTrigger = trigger || lastTrigger;
  form.reset();
  selectedVideoFile = null;
  if (videoFileInput) videoFileInput.value = '';
  clearMediaPreview(videoPreview);
  if (videoFileStatus) videoFileStatus.textContent = '';
  setSourceMode('youtube');
  const allowedYear = Math.max(START_YEAR, Number(year) || new Date().getFullYear());
  form.elements.year.value = String(allowedYear);
  syncMonthOptions(month, allowedYear);
  formTitle.textContent = title;
  setFeedback(formFeedback, '');
  showMonthView();
  monthView.hidden = true;
  form.hidden = false;
  if (!dialog.open) dialog.showModal();
  form.elements.title?.focus();
}

async function loadVideos() {
  const loading = document.createElement('p');
  loading.className = 'blogcito-loading';
  loading.textContent = 'Cargando recuerdos…';
  yearsContainer.replaceChildren(loading);
  try {
    const user = await waitForAuthUser();
    if (!user) return;
    const [snapshot, roleState] = await Promise.all([getDocs(videosRef), getUserRole()]);
    canWrite = roleState.canWrite;
    canDelete = roleState.canDelete;
    const blogAddOpen = document.querySelector('#blog-add-open');
    const blogAddInMonth = document.querySelector('#blog-add-in-month');
    if (blogAddOpen) blogAddOpen.hidden = !canWrite;
    if (blogAddInMonth) blogAddInMonth.hidden = !canWrite;
    videos = snapshot.docs.map((doc) => readVideo(doc.data(), doc.id)).filter(Boolean);
    pageFeedback.hidden = true;
    renderCalendar();
  } catch (error) {
    yearsContainer.replaceChildren();
    setFeedback(pageFeedback, error.code === 'permission-denied'
      ? 'No se pudo abrir Blogcito. Revisa que hayas iniciado sesión y que las reglas de Firestore estén publicadas.'
      : 'No pudimos cargar los videos. Comprueba tu conexión e inténtalo de nuevo.');
    pageFeedback.hidden = false;
    summary.textContent = 'No se pudo cargar la videoteca';
  }
}

document.querySelector('#blog-add-open').addEventListener('click', (event) => {
  selectedMonth = null;
  openForm({ trigger: event.currentTarget });
});
document.querySelector('#blog-add-in-month').addEventListener('click', () => openForm({ year: selectedMonth[0], month: selectedMonth[1], trigger: document.querySelector('#blog-add-in-month') }));
document.querySelector('#blog-dialog-close').addEventListener('click', () => dialog.close());
document.querySelector('#blog-form-cancel').addEventListener('click', () => {
  if (selectedMonth) {
    showMonthView();
    renderMonthVideos();
  } else dialog.close();
});
dialog.addEventListener('click', (event) => {
  if (event.target === dialog) dialog.close();
});
dialog.addEventListener('close', () => {
  stopActivePlayer();
  clearMediaPreview(videoPreview);
  selectedVideoFile = null;
  lastTrigger?.focus();
});
favoriteFilter.addEventListener('click', () => {
  onlyFavorites = !onlyFavorites;
  favoriteFilter.setAttribute('aria-pressed', String(onlyFavorites));
  renderCalendar();
  if (dialog.open && selectedMonth && !monthView.hidden) renderMonthVideos();
});

form.addEventListener('submit', async (event) => {
  event.preventDefault();
  if (!form.reportValidity()) return;
  const user = await waitForAuthUser();
  if (!user) {
    setFeedback(formFeedback, 'Tu sesión terminó. Inicia sesión nuevamente para guardar el video.');
    return;
  }
  const year = Number(form.elements.year.value);
  const month = form.elements.month.value;
  if (!Number.isInteger(year) || year < START_YEAR || year > 2200) {
    setFeedback(formFeedback, `Escribe un año entre ${START_YEAR} y 2200.`);
    return;
  }
  if (year < START_YEAR || (year === START_YEAR && MONTH_INDEX.get(month) < START_MONTH_INDEX)) {
    setFeedback(formFeedback, 'Blogcito comienza en noviembre de 2025. Elige esa fecha o una posterior.');
    return;
  }

  const title = String(form.elements.title?.value || '').trim();
  const tags = [...new Set(form.elements.tags.value.split(',').map((tag) => tag.trim()).filter(Boolean))];
  const isFavorite = form.elements.favorite.checked;
  const submit = document.querySelector('#blog-form-submit');

  let record = {
    Anio: year,
    Mes: month,
    Tags: tags,
    Favorito: isFavorite,
    CreadoPor: user.email || '',
    CreadoEn: serverTimestamp()
  };
  if (title) record.Titulo = title;

  if (sourceMode === 'youtube') {
    const link = form.elements.youtubeUrl.value.trim();
    const id = youtubeId(link);
    if (!id) {
      setFeedback(formFeedback, 'Ese enlace no parece válido. Pega un enlace de YouTube o YouTube Shorts.');
      return;
    }
    record.LinkYouTube = `https://www.youtube.com/watch?v=${id}`;
  } else {
    if (!selectedVideoFile) {
      setFeedback(formFeedback, 'Selecciona un archivo de video para subir.');
      videoFileInput?.focus();
      return;
    }
    const validationError = validateVideoFile(selectedVideoFile);
    if (validationError) {
      setFeedback(formFeedback, validationError);
      return;
    }
  }

  submit.disabled = true;
  setFeedback(formFeedback, sourceMode === 'file' ? 'Subiendo video…' : 'Guardando tu recuerdo…');
  try {
    if (sourceMode === 'file') {
      const uploaded = await uploadMediaFile(selectedVideoFile, 'videos', (progress) => {
        setFeedback(formFeedback, `Subiendo video: ${Math.round(progress * 100)}%`);
      });
      record.RutaVideo = normalizeVideoPath(uploaded.path);
      record.Tipo = 'archivo';
      setFeedback(formFeedback, 'Registrando video en Blogcito…');
    }
    await addDoc(videosRef, record);
    if (onlyFavorites && !isFavorite) {
      onlyFavorites = false;
      favoriteFilter.setAttribute('aria-pressed', 'false');
    }
    selectedVideoFile = null;
    if (videoFileInput) videoFileInput.value = '';
    clearMediaPreview(videoPreview);
    await loadVideos();
    selectedMonth = [year, month];
    document.querySelector('#blog-dialog-title').textContent = `${month} ${year}`;
    showMonthView();
    renderMonthVideos();
    setFeedback(dialogFeedback, 'El video quedó guardado en este mes.', 'success');
    showToast(sourceMode === 'file' ? 'Video subido y guardado en Blogcito.' : 'Video guardado en Blogcito.');
  } catch (error) {
    console.error('No se pudo guardar el video en Blogcito.', error);
    const message = error?.code === 'permission-denied'
      ? 'Firestore rechazó el registro. Publica las reglas actualizadas de la colección blogicito y vuelve a intentarlo.'
      : error?.isHostingerUploadError
        ? error.message
        : 'No pudimos guardar el video. Revisa tu conexión e inténtalo de nuevo.';
    setFeedback(formFeedback, message);
  } finally {
    submit.disabled = false;
  }
});

const monthSelect = form.elements.month;
function syncMonthOptions(preferredMonth, year) {
  const availableMonths = year === START_YEAR ? MONTHS.slice(START_MONTH_INDEX) : MONTHS;
  monthSelect.replaceChildren(...availableMonths.map(({ name }) => {
    const option = document.createElement('option');
    option.value = name;
    option.textContent = name;
    return option;
  }));
  monthSelect.value = availableMonths.some(({ name }) => name === preferredMonth)
    ? preferredMonth
    : availableMonths[0].name;
}

form.elements.year.min = String(START_YEAR);
form.elements.year.value = String(Math.max(START_YEAR, new Date().getFullYear()));
syncMonthOptions(MONTHS[new Date().getMonth()].name, Number(form.elements.year.value));
form.elements.year.addEventListener('input', () => {
  syncMonthOptions(monthSelect.value, Number(form.elements.year.value));
});
setSourceMode('youtube');
loadVideos();
