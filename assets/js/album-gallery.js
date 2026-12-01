import { waitForAuthUser } from './firebase-client.js?v=20261201';
import { createAlbumDocument, deleteAlbumDocument, getAlbumDocuments, getAlbumLocationReferences, updateAlbumDocument } from './firestore-collections.js?v=20261201c';
import { formatDate, formatCreatorMetadata } from './firestore-fields.js?v=20261201';
import { escapeHtml, resolveAssetPath } from './dom-utils.js?v=20261201c';
import { clearMediaPreview, isVideoMedia, resolveMediaUrl, showMediaPreview, uploadMediaFile, validateMediaFile } from './media-storage.js?v=20261201';
import { confirmDialog, showToast } from './ui-feedback.js?v=20261201';
import { getUserRole } from './user-role.js?v=20261201z';

let canWrite = false;
let canDelete = false;

const container = document.getElementById('gallery-container');
const activePill = ['bg-primary', 'text-on-primary'];
const idlePill = ['border', 'border-outline-variant', 'text-on-surface-variant'];
const emptyState = document.getElementById('gallery-empty');
const addButton = document.getElementById('album-add-open');
const syncButton = document.getElementById('album-sync-button');
const syncLabel = document.getElementById('album-sync-label');
const dialog = document.getElementById('album-add-dialog');
const form = document.getElementById('album-entry-form');
const feedback = document.getElementById('album-form-feedback');
const pageFeedback = document.getElementById('album-page-feedback');
const locationSelect = document.getElementById('album-location-select');
const locationStatus = document.getElementById('album-location-status');
const locationFilter = document.getElementById('location-filter');
const dateFilter = document.getElementById('date-filter');
const dateSort = document.getElementById('date-sort');
const favoriteFilter = document.getElementById('favorite-filter');
const mediaTypeFilters = document.getElementById('media-type-filters');
const resultsCount = document.getElementById('album-results-count');
const clearFiltersButton = document.getElementById('album-clear-filters');
const saveButton = form.querySelector('[type="submit"]');
const deleteButton = document.getElementById('album-delete-entry');
const requestedLocationId = new URLSearchParams(window.location.search).get('ubicacion') || '';
const placeSearchInput = document.getElementById('album-place-search');
const placeSearchButton = document.getElementById('album-place-search-button');
const placeSearchStatus = document.getElementById('album-place-status');
const placeSearchResults = document.getElementById('album-place-results');
const albumMediaInput = document.getElementById('album-media-input');
const albumCameraInput = document.getElementById('album-camera-input');
const albumMediaPreview = document.getElementById('album-media-preview');
const albumMediaStatus = document.getElementById('album-media-status');

const normalize = (value) => String(value || '').trim().toLocaleLowerCase('es-CO').normalize('NFD').replace(/[\u0300-\u036f]/g, '');
const albumCategories = ['Viajes', 'Momentos', 'Favoritos', 'Casa', 'Celebraciones'];
const mediaExtensionPattern = /\.(jpe?g|jfif|png|webp|gif|avif|heic|heif|mp4|webm|mov|m4v|ogv|3gp)$/i;
const monthYearFormatter = new Intl.DateTimeFormat('es-CO', { month: 'long', year: 'numeric' });

let activeCategory = 'todos';
let activeMediaType = 'todos';
let onlyFavorites = false;
let sortDirection = 'desc';
let selectedMapPlace = null;
let selectedMediaFile = null;
let lastGeocodingRequest = 0;
let loadedPhotos = [];
const geocodingCache = new Map();
const locationNames = new Map();
const photosById = new Map();
let editingPhoto = null;

// Se alternan las proporciones para conservar el ritmo visual del masonry original.
const aspectRatios = ['aspect-[3/4]', 'aspect-square', 'aspect-[4/3]'];

function normalizeAlbumPath(rawPath) {
  const value = String(rawPath || '').trim();
  if (!value) return '';
  if (/^(https?:)?\/\//i.test(value) || value.startsWith('/')) return value;
  const cleaned = value.replace(/^\.?\/*/, '').replace(/^assets\//i, '');
  if (!cleaned.includes('/')) return `img/Albun/${cleaned}`;
  if (/^albun\//i.test(cleaned)) return `img/Albun/${cleaned.slice(6)}`;
  if (/^img\/albun\//i.test(cleaned)) return `img/Albun/${cleaned.slice(10)}`;
  return cleaned;
}

function canonicalAlbumKey(rawPath) {
  const normalized = normalizeAlbumPath(rawPath);
  if (!normalized) return '';
  try {
    return decodeURIComponent(normalized).toLowerCase();
  } catch {
    return normalized.toLowerCase();
  }
}

function cleanFilenameTitle(filename) {
  const base = String(filename || '').replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').trim();
  return base || 'Recuerdo del álbum';
}

function timestampToMs(value) {
  if (typeof value?.toMillis === 'function') return value.toMillis();
  if (typeof value?.toDate === 'function') return value.toDate().getTime();
  if (value instanceof Date) return value.getTime();
  return 0;
}

function dateKeyFromTimestamp(value) {
  const ms = timestampToMs(value);
  if (!ms) return 'sin-fecha';
  const date = new Date(ms);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;
}

function formatMonthYearLabel(key) {
  if (key === 'sin-fecha') return 'Sin fecha';
  const [year, month] = key.split('-').map(Number);
  const label = monthYearFormatter.format(new Date(year, month - 1, 15));
  return label.charAt(0).toUpperCase() + label.slice(1);
}

async function crawlLocalDirectory(dirUrl, rootPrefix = 'img/Albun', subPrefix = '', depth = 0) {
  if (depth > 4) return [];
  const response = await fetch(dirUrl, { cache: 'no-store' });
  if (!response.ok) return [];
  const html = await response.text();
  const doc = new DOMParser().parseFromString(html, 'text/html');
  const fileNames = new Set();
  const subDirs = new Set();

  Array.from(doc.querySelectorAll('a[href]')).forEach((anchor) => {
    const rawHref = anchor.getAttribute('href') || '';
    if (!rawHref || rawHref.startsWith('?') || rawHref.startsWith('/') || rawHref.includes('..')) return;
    const cleanHref = rawHref.split(/[?#]/)[0];
    if (!cleanHref) return;
    if (cleanHref.endsWith('/')) {
      const folderName = cleanHref.replace(/\/+$/, '');
      if (folderName && !folderName.startsWith('.')) subDirs.add(folderName);
      return;
    }
    try {
      const decoded = decodeURIComponent(cleanHref);
      if (decoded && !decoded.startsWith('.') && mediaExtensionPattern.test(decoded)) {
        fileNames.add(decoded);
      }
    } catch {
      // Ignora enlaces mal formados.
    }
  });

  const files = await Promise.all([...fileNames].map(async (name) => {
    let timestampMs = 0;
    try {
      const head = await fetch(new URL(encodeURIComponent(name), dirUrl), { method: 'HEAD', cache: 'no-store' });
      const lastModified = head.headers.get('last-modified');
      const parsed = lastModified ? Date.parse(lastModified) : NaN;
      if (Number.isFinite(parsed)) timestampMs = parsed;
    } catch {
      timestampMs = 0;
    }
    const relativePath = subPrefix ? `${subPrefix}/${name}` : name;
    return {
      name,
      path: `${rootPrefix}/${relativePath}`,
      mediaType: isVideoMedia(name) ? 'video' : 'image',
      timestampMs
    };
  }));

  const nestedResults = await Promise.all([...subDirs].map((folderName) => {
    let decodedFolder = folderName;
    try { decodedFolder = decodeURIComponent(folderName); } catch { /* keep raw */ }
    const nextPrefix = subPrefix ? `${subPrefix}/${decodedFolder}` : decodedFolder;
    const nextUrl = new URL(`${encodeURIComponent(decodedFolder)}/`, dirUrl);
    return crawlLocalDirectory(nextUrl, rootPrefix, nextPrefix, depth + 1);
  }));

  return [...files, ...nestedResults.flat()];
}

async function listAlbumFolderMedia() {
  const user = await waitForAuthUser();
  if (user) {
    try {
      const idToken = await user.getIdToken();
      const endpoint = new URL('../../api/list-album-media.php', import.meta.url);
      const response = await fetch(endpoint, {
        headers: { Authorization: `Bearer ${idToken}`, Accept: 'application/json' },
        cache: 'no-store'
      });
      const contentType = response.headers.get('content-type') || '';
      if (response.ok && contentType.includes('application/json')) {
        const payload = await response.json();
        if (Array.isArray(payload.files)) return payload.files;
      }
    } catch {
      // Continúa al respaldo de carpeta local si PHP no está disponible.
    }
  }

  try {
    const [albumFiles, viajesFiles] = await Promise.all([
      crawlLocalDirectory(new URL('../img/Albun/', import.meta.url), 'img/Albun').catch(() => []),
      crawlLocalDirectory(new URL('../img/Viajes/', import.meta.url), 'img/Viajes').catch(() => [])
    ]);
    return [...albumFiles, ...viajesFiles];
  } catch {
    return [];
  }
}

function inferCategoryFromPath(path) {
  const normalized = normalizeAlbumPath(path);
  if (/^img\/Viajes\//i.test(normalized)) return 'Viajes';
  const cleaned = normalized.replace(/^img\/Albun\//i, '');
  const segments = cleaned.split('/').slice(0, -1);
  for (const segment of segments) {
    const matched = albumCategories.find((category) => normalize(category) === normalize(segment));
    if (matched) return matched;
  }
  return 'Momentos';
}

function updateSyncButtonBadge() {
  if (!syncLabel) return;
  const pendingCount = loadedPhotos.filter((photo) => photo.isLocalOnly).length;
  syncLabel.textContent = pendingCount > 0 ? `Sincronizar (${pendingCount})` : 'Sincronizar';
}

async function syncAlbumFolderToFirestore() {
  if (!syncButton) return;
  const user = await waitForAuthUser();
  if (!user) {
    showToast('Inicia sesión para sincronizar el álbum.', { tone: 'error' });
    return;
  }
  syncButton.disabled = true;
  syncButton.classList.add('is-syncing');
  if (syncLabel) syncLabel.textContent = 'Buscando…';

  try {
    const [firestorePhotos, folderFiles] = await Promise.all([
      getAlbumDocuments(),
      listAlbumFolderMedia()
    ]);

    const knownPaths = new Set(
      firestorePhotos
        .map((photo) => canonicalAlbumKey(photo.rutaImagen))
        .filter(Boolean)
    );

    const missingFiles = folderFiles.filter(
      (file) => !knownPaths.has(canonicalAlbumKey(file.path))
    );

    if (!missingFiles.length) {
      await loadGallery();
      showToast('Todo está sincronizado. No hay archivos nuevos en img/Albun.');
      return;
    }

    let createdCount = 0;
    let failedCount = 0;
    for (let index = 0; index < missingFiles.length; index += 1) {
      const file = missingFiles[index];
      if (syncLabel) syncLabel.textContent = `Sincronizando ${index + 1}/${missingFiles.length}…`;
      const path = normalizeAlbumPath(file.path);
      const ms = Number(file.timestampMs) || 0;
      try {
        await createAlbumDocument({
          titulo: cleanFilenameTitle(file.name),
          descripcion: '',
          categoria: inferCategoryFromPath(path),
          lugar: '',
          rutaImagen: path,
          tags: [],
          favorito: false,
          idUbicaciones: '',
          fecha: ms ? new Date(ms) : new Date()
        });
        createdCount += 1;
      } catch (error) {
        console.warn(`No se pudo sincronizar ${path} en Firestore.`, error);
        failedCount += 1;
      }
    }

    await loadGallery();
    if (failedCount === 0) {
      showToast(`Se ${createdCount === 1 ? 'sincronizó 1 archivo nuevo' : `sincronizaron ${createdCount} archivos nuevos`} en Firebase.`);
    } else {
      showToast(`Se sincronizaron ${createdCount} de ${missingFiles.length} archivos. Revisa tu conexión o permisos.`, { tone: 'error', duration: 4500 });
    }
  } catch (error) {
    console.error('Error al sincronizar img/Albun con Firestore.', error);
    showToast('No pudimos sincronizar la carpeta img/Albun. Revisa tu conexión e inténtalo de nuevo.', { tone: 'error', duration: 4500 });
  } finally {
    syncButton.disabled = false;
    syncButton.classList.remove('is-syncing');
    updateSyncButtonBadge();
  }
}

syncButton?.addEventListener('click', syncAlbumFolderToFirestore);

function cardMarkup(photo, index) {
  const title = photo.titulo || photo.categoria || 'Recuerdo sin título';
  const place = photo.lugar || (photo.isLocalOnly ? 'img/Albun' : (photo.categoria || 'Sin lugar'));
  const mediaSource = photo.mediaUrl || resolveAssetPath(photo.rutaImagen);
  const video = isVideoMedia(photo.rutaImagen);
  const mediaType = video ? 'video' : 'foto';
  const searchable = normalize(photo.categoria);
  const relatedLocation = locationNames.get(photo.idUbicaciones) || '';
  const formattedDate = formatDate(photo.fecha, 'Sin fecha');
  const dateKey = dateKeyFromTimestamp(photo.fecha);
  const createdByline = photo.isLocalOnly
    ? 'Archivo en img/Albun · edita para guardar'
    : `Creado por ${formatCreatorMetadata(photo.creadoPor, photo.creadoEn)}`;
  const mediaMarkup = mediaSource
    ? video
      ? `<video class="w-full h-auto object-cover rounded-sm border border-black/5 ${aspectRatios[index % aspectRatios.length]}" src="${escapeHtml(mediaSource)}" muted playsinline preload="metadata" aria-label="Video de ${escapeHtml(title)}"></video>`
      : `<img class="w-full h-auto object-cover rounded-sm border border-black/5 bg-[#eef1e5] ${aspectRatios[index % aspectRatios.length]}" alt="${escapeHtml(title)}" src="${escapeHtml(mediaSource)}" loading="${index < 4 ? 'eager' : 'lazy'}" decoding="async"/>`
    : `<div class="memory-image-placeholder ${aspectRatios[index % aspectRatios.length]}" role="img" aria-label="${escapeHtml(title)}: no hay imagen disponible"><span class="material-symbols-outlined" aria-hidden="true">image_not_supported</span></div>`;
  return `<div class="masonry-item" data-document-id="${escapeHtml(photo.id)}" data-media-src="${escapeHtml(mediaSource)}" data-media-type="${mediaType}" data-date-key="${escapeHtml(dateKey)}" data-timestamp="${timestampToMs(photo.fecha)}" data-categoria="${escapeHtml(searchable)}" data-categoria-label="${escapeHtml(photo.categoria || '')}" data-favorito="${photo.favorito ? 'true' : 'false'}" data-id-ubicaciones="${escapeHtml(photo.idUbicaciones || '')}" data-ubicacion-nombre="${escapeHtml(relatedLocation)}" data-titulo="${escapeHtml(title)}" data-lugar="${escapeHtml(photo.lugar || '')}" data-fecha="${escapeHtml(formattedDate)}" data-creador="${escapeHtml(photo.creadoPor || '')}" data-creacion="${escapeHtml(photo.isLocalOnly ? 'Archivo en img/Albun' : formatCreatorMetadata(photo.creadoPor, photo.creadoEn))}" data-ruta-imagen="${escapeHtml(photo.rutaImagen || '')}" data-tags="${escapeHtml(JSON.stringify(photo.tags || []))}" data-descripcion="${escapeHtml(photo.descripcion || '')}">
    <div class="polaroid">
      ${video ? '<span class="album-card-video-badge" aria-hidden="true"><span class="material-symbols-outlined">play_arrow</span>Video</span>' : ''}
      ${photo.favorito ? '<span class="album-card-favorite" aria-label="Recuerdo favorito" title="Favorito"><span class="material-symbols-outlined" aria-hidden="true">favorite</span></span>' : ''}
      <button class="memory-card__open" type="button" aria-label="Abrir ${escapeHtml(title)} en vista previa" ${mediaSource ? '' : 'disabled'}>
        ${mediaMarkup}
        <span class="memory-card__details">
          <span class="memory-card__title">${escapeHtml(title)}</span>
          <span class="memory-card__meta">
            <span class="font-label-caps text-label-caps flex items-center gap-1 text-[10px]"><span class="material-symbols-outlined text-[14px]" aria-hidden="true">location_on</span> ${escapeHtml(place)}</span>
            <span class="font-label-caps text-label-caps text-[10px]">${escapeHtml(formattedDate)}</span>
          </span>
          <span class="memory-card__creator">${escapeHtml(createdByline)}</span>
        </span>
      </button>
      <button class="album-card-edit" type="button" data-album-edit="${escapeHtml(photo.id)}" aria-label="${photo.isLocalOnly ? `Completar datos de ${escapeHtml(title)}` : `Editar ${escapeHtml(title)}`}" title="${photo.isLocalOnly ? `Completar datos de ${escapeHtml(title)}` : `Editar ${escapeHtml(title)}`}">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 20h9"/><path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L8 18l-4 1 1-4Z"/></svg>
      </button>
    </div>
  </div>`;
}

function hasActiveFilters() {
  return activeCategory !== 'todos'
    || activeMediaType !== 'todos'
    || onlyFavorites
    || Boolean(dateFilter?.value)
    || Boolean(locationFilter?.value);
}

function applyFilter() {
  const items = Array.from(container.querySelectorAll('.masonry-item'));
  const total = items.length;
  let visible = 0;
  items.forEach((item) => {
    const matchesCategory = activeCategory === 'todos'
      || normalize(item.dataset.categoriaLabel) === activeCategory;
    const matchesMediaType = activeMediaType === 'todos'
      || item.dataset.mediaType === activeMediaType;
    const matchesFavorite = !onlyFavorites || item.dataset.favorito === 'true';
    const matchesDate = !dateFilter?.value || item.dataset.dateKey === dateFilter.value;
    const matchesLocation = !locationFilter?.value || item.dataset.idUbicaciones === locationFilter.value;
    const matches = matchesCategory && matchesMediaType && matchesFavorite && matchesDate && matchesLocation;
    item.classList.toggle('hidden', !matches);
    if (matches) visible += 1;
  });

  if (resultsCount) {
    if (!total) resultsCount.textContent = 'Sin recuerdos cargados';
    else if (hasActiveFilters()) resultsCount.textContent = `Mostrando ${visible} de ${total} ${total === 1 ? 'recuerdo' : 'recuerdos'}`;
    else resultsCount.textContent = `${total} ${total === 1 ? 'recuerdo en el álbum' : 'recuerdos en el álbum'}`;
  }
  if (clearFiltersButton) clearFiltersButton.hidden = !hasActiveFilters();

  emptyState.hidden = visible > 0;
  if (!visible) {
    emptyState.textContent = total === 0
      ? 'Aún no hay fotos ni videos en el álbum. Sube el primer recuerdo o agrega archivos en assets/img/Albun.'
      : 'No hay recuerdos que coincidan con los filtros seleccionados.';
  }
}

function populateDateFilter(photos) {
  if (!dateFilter) return;
  const previousValue = dateFilter.value;
  const keys = [...new Set(photos.map((photo) => dateKeyFromTimestamp(photo.fecha)))];
  const datedKeys = keys.filter((key) => key !== 'sin-fecha').sort((a, b) => b.localeCompare(a));
  const hasUndated = keys.includes('sin-fecha');
  const options = [
    new Option('Todas las fechas', ''),
    ...datedKeys.map((key) => new Option(formatMonthYearLabel(key), key)),
    ...(hasUndated ? [new Option('Sin fecha', 'sin-fecha')] : [])
  ];
  dateFilter.replaceChildren(...options);
  if (previousValue && keys.includes(previousValue)) dateFilter.value = previousValue;
}

function renderPhotos() {
  const sorted = [...loadedPhotos].sort((first, second) => {
    const diff = timestampToMs(first.fecha) - timestampToMs(second.fecha);
    if (diff !== 0) return sortDirection === 'asc' ? diff : -diff;
    return (first.titulo || '').localeCompare(second.titulo || '', 'es');
  });

  if (!sorted.length) {
    container.replaceChildren();
    applyFilter();
    return;
  }

  container.innerHTML = sorted.map(cardMarkup).join('');
  container.querySelectorAll('.memory-card__open:not(:disabled)').forEach((button) => {
    button.addEventListener('click', () => window.openLightbox(button.closest('.masonry-item')));
  });
  container.querySelectorAll('img, video').forEach((image) => image.addEventListener('error', () => {
    const placeholder = document.createElement('div');
    placeholder.className = `memory-image-placeholder ${aspectRatios.find((ratio) => image.classList.contains(ratio)) || 'aspect-square'}`;
    placeholder.setAttribute('role', 'img');
    const label = image.getAttribute('aria-label') || image.alt || 'Archivo';
    placeholder.setAttribute('aria-label', `Archivo no disponible: ${label}`);
    const icon = document.createElement('span');
    icon.className = 'material-symbols-outlined';
    icon.textContent = 'image_not_supported';
    placeholder.append(icon);
    image.replaceWith(placeholder);
    const openButton = placeholder.closest('.memory-card__open');
    if (openButton) {
      openButton.disabled = true;
      openButton.setAttribute('aria-label', `El archivo de ${label} no está disponible`);
    }
  }, { once: true }));
  applyFilter();
}

function syncCategoryPills() {
  const filterContainer = document.getElementById('category-filters');
  filterContainer?.querySelectorAll('button[data-filter]').forEach((pill) => {
    const isSelected = normalize(pill.dataset.filter || pill.innerText) === activeCategory;
    pill.classList.toggle('bg-primary', isSelected);
    pill.classList.toggle('text-on-primary', isSelected);
    idlePill.forEach((cls) => pill.classList.toggle(cls, !isSelected));
    pill.setAttribute('aria-pressed', String(isSelected));
  });
}

function syncMediaTypePills() {
  mediaTypeFilters?.querySelectorAll('button[data-media-type]').forEach((button) => {
    button.setAttribute('aria-pressed', String(button.dataset.mediaType === activeMediaType));
  });
}

function wireFilters() {
  const filterContainer = document.getElementById('category-filters');
  if (filterContainer && !filterContainer.dataset.wired) {
    filterContainer.dataset.wired = 'true';
    filterContainer.addEventListener('click', (event) => {
      const pill = event.target.closest('button[data-filter]');
      if (!pill) return;
      activeCategory = normalize(pill.dataset.filter || pill.innerText);
      syncCategoryPills();
      applyFilter();
    });
  }

  mediaTypeFilters?.addEventListener('click', (event) => {
    const button = event.target.closest('button[data-media-type]');
    if (!button) return;
    activeMediaType = button.dataset.mediaType || 'todos';
    syncMediaTypePills();
    applyFilter();
  });

  favoriteFilter?.addEventListener('click', () => {
    onlyFavorites = !onlyFavorites;
    favoriteFilter.setAttribute('aria-pressed', String(onlyFavorites));
    applyFilter();
  });

  dateFilter?.addEventListener('change', () => applyFilter());
  dateSort?.addEventListener('change', () => {
    sortDirection = dateSort.value === 'asc' ? 'asc' : 'desc';
    renderPhotos();
  });
  locationFilter?.addEventListener('change', () => applyFilter());

  clearFiltersButton?.addEventListener('click', () => {
    activeCategory = 'todos';
    activeMediaType = 'todos';
    onlyFavorites = false;
    if (dateFilter) dateFilter.value = '';
    if (locationFilter) locationFilter.value = '';
    syncCategoryPills();
    syncMediaTypePills();
    favoriteFilter?.setAttribute('aria-pressed', 'false');
    applyFilter();
  });
}

wireFilters();

function setFeedback(element, text, state = '') {
  element.textContent = text;
  element.dataset.state = state;
}

function parseLocalDate(value) {
  const [year, month, day] = value.split('-').map(Number);
  return new Date(year, month - 1, day, 12);
}

async function loadLocationOptions() {
  saveButton.disabled = true;
  try {
    const locations = await getAlbumLocationReferences();
    locationNames.clear();
    locations.forEach((location) => locationNames.set(location.id, location.nombre));
    const placeholder = new Option('Sin relación', '', true, false);
    locationSelect.replaceChildren(placeholder, ...locations.map((location) => {
      const option = document.createElement('option');
      option.value = location.id;
      option.textContent = location.nombre;
      return option;
    }));
    locationSelect.disabled = false;
    if (locations.length) {
      locationStatus.textContent = 'Si aplica, puedes vincular una ubicación guardada.';
      locationFilter.replaceChildren(new Option('Todas las ubicaciones', ''));
      locationFilter.append(...locations.map((location) => new Option(location.nombre, location.id)));
      if (requestedLocationId && locationNames.has(requestedLocationId)) {
        locationFilter.value = requestedLocationId;
      }
      saveButton.disabled = false;
    } else {
      locationStatus.textContent = 'No hay ubicaciones guardadas; puedes continuar sin vincular una.';
      locationFilter.replaceChildren(new Option('Todas las ubicaciones', ''));
      saveButton.disabled = false;
    }
  } catch (error) {
    console.warn('No se pudieron cargar los IDs de Ubicaciones para el formulario.', error);
    locationSelect.replaceChildren(new Option('Sin relación', '', true, false));
    locationSelect.disabled = false;
    locationStatus.textContent = 'No pudimos cargar las ubicaciones; puedes guardar sin vincular una.';
    locationFilter.replaceChildren(new Option('Todas las ubicaciones', ''));
    saveButton.disabled = false;
  }
}

function resetAlbumForm() {
  form.reset();
  Array.from(form.elements.Categoria.options).forEach((option) => {
    if (option.value && !albumCategories.includes(option.value)) option.remove();
  });
  editingPhoto = null;
  selectedMapPlace = null;
  selectedMediaFile = null;
  albumMediaInput.value = '';
  albumCameraInput.value = '';
  clearMediaPreview(albumMediaPreview);
  albumMediaStatus.textContent = '';
  placeSearchStatus.textContent = '';
  placeSearchResults.replaceChildren();
  placeSearchResults.hidden = true;
  saveButton.textContent = 'Guardar recuerdo';
  if (deleteButton) deleteButton.hidden = true;
  document.getElementById('album-dialog-title').textContent = 'Agregar al álbum';
  document.querySelector('.album-form__eyebrow').textContent = 'Nuevo recuerdo';
  setFeedback(feedback, '');
}

addButton.addEventListener('click', () => {
  resetAlbumForm();
  pageFeedback.hidden = true;
  dialog.showModal();
  form.elements.Categoria.focus();
});
document.getElementById('album-add-close').addEventListener('click', () => dialog.close());
document.getElementById('album-add-cancel').addEventListener('click', () => dialog.close());
dialog.addEventListener('close', resetAlbumForm);
dialog.addEventListener('click', (event) => { if (event.target === dialog) dialog.close(); });
const locationOptionsReady = loadLocationOptions();

document.getElementById('album-camera-open').addEventListener('click', () => albumCameraInput.click());

async function handleAlbumMediaSelection(event) {
  const sourceInput = event.currentTarget;
  const file = sourceInput.files?.[0] || null;
  if (!file) return;
  const validationError = validateMediaFile(file);
  if (validationError) {
    selectedMediaFile = null;
    albumMediaInput.value = '';
    albumCameraInput.value = '';
    albumMediaStatus.textContent = validationError;
    sourceInput.focus();
    return;
  }
  selectedMediaFile = file;
  (sourceInput === albumMediaInput ? albumCameraInput : albumMediaInput).value = '';
  albumMediaStatus.textContent = 'Vista previa del archivo seleccionado.';
  await showMediaPreview(albumMediaPreview, { file, alt: file.name });
}

albumMediaInput.addEventListener('change', handleAlbumMediaSelection);
albumCameraInput.addEventListener('change', handleAlbumMediaSelection);

container.addEventListener('click', async (event) => {
  const editButton = event.target.closest('[data-album-edit]');
  if (!editButton) return;
  event.preventDefault();
  event.stopPropagation();
  const photo = photosById.get(editButton.dataset.albumEdit);
  if (!photo) return;
  await locationOptionsReady;
  resetAlbumForm();
  editingPhoto = photo;
  pageFeedback.hidden = true;
  if (photo.categoria && !Array.from(form.elements.Categoria.options).some((option) => option.value === photo.categoria)) {
    form.elements.Categoria.add(new Option(photo.categoria, photo.categoria));
  }
  if (form.elements.Titulo) form.elements.Titulo.value = photo.titulo || '';
  if (form.elements.Descripcion) form.elements.Descripcion.value = photo.descripcion || '';
  form.elements.Categoria.value = photo.categoria || 'Momentos';
  placeSearchInput.value = photo.isLocalOnly ? '' : (photo.lugar || '');
  form.elements.RutaImagen.value = photo.rutaImagen || '';
  albumMediaInput.value = '';
  albumCameraInput.value = '';
  albumMediaStatus.textContent = photo.isLocalOnly
    ? 'Archivo en img/Albun. Al guardar se creará el registro en el álbum sin volver a subir el archivo.'
    : (photo.rutaImagen ? 'Archivo actual en img/Albun. Elige otro solo si quieres reemplazarlo.' : 'Selecciona una imagen o video para este recuerdo.');
  await showMediaPreview(albumMediaPreview, { path: photo.rutaImagen, alt: `Archivo de ${photo.titulo || photo.categoria || 'este recuerdo'}` });
  form.elements.Tags.value = (photo.tags || []).join(', ');
  form.elements.Fecha.value = photo.fecha?.toDate
    ? (() => {
      const date = photo.fecha.toDate();
      return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
    })()
    : '';
  if (photo.idUbicaciones && !Array.from(locationSelect.options).some((option) => option.value === photo.idUbicaciones)) {
    locationSelect.add(new Option(locationNames.get(photo.idUbicaciones) || 'Ubicación actual', photo.idUbicaciones));
  }
  locationSelect.value = photo.idUbicaciones || '';
  if (form.elements.Favorito) form.elements.Favorito.checked = Boolean(photo.favorito);
  if (deleteButton) deleteButton.hidden = Boolean(photo.isLocalOnly) || !canDelete;
  locationStatus.textContent = 'Conserva la ubicación o selecciona otra para cambiarla.';
  saveButton.textContent = photo.isLocalOnly ? 'Registrar en el álbum' : 'Guardar cambios';
  document.getElementById('album-dialog-title').textContent = photo.isLocalOnly ? 'Registrar recuerdo del álbum' : 'Editar recuerdo';
  document.querySelector('.album-form__eyebrow').textContent = photo.isLocalOnly ? 'Archivo cargado en el servidor' : 'Actualizar recuerdo';
  dialog.showModal();
  (form.elements.Titulo || form.elements.Categoria).focus();
});

placeSearchInput.addEventListener('input', () => {
  selectedMapPlace = null;
  placeSearchStatus.textContent = '';
  placeSearchResults.replaceChildren();
  placeSearchResults.hidden = true;
});

placeSearchButton.addEventListener('click', async () => {
  const query = placeSearchInput.value.trim();
  if (query.length < 3) {
    placeSearchStatus.textContent = 'Escribe al menos tres caracteres para buscar.';
    placeSearchInput.focus();
    return;
  }
  const key = query.toLocaleLowerCase('es-CO');
  placeSearchButton.disabled = true;
  placeSearchButton.textContent = 'Buscando…';
  placeSearchStatus.textContent = 'Buscando el lugar en el mapa…';
  try {
    let results = geocodingCache.get(key);
    if (!results) {
      const wait = Math.max(0, 1000 - (performance.now() - lastGeocodingRequest));
      if (lastGeocodingRequest) await new Promise((resolve) => setTimeout(resolve, wait));
      const url = new URL('https://nominatim.openstreetmap.org/search');
      url.searchParams.set('q', query);
      url.searchParams.set('format', 'jsonv2');
      url.searchParams.set('limit', '5');
      url.searchParams.set('accept-language', 'es');
      lastGeocodingRequest = performance.now();
      const response = await fetch(url, { headers: { Accept: 'application/json' } });
      if (!response.ok) throw new Error(`Geocoding HTTP ${response.status}`);
      results = await response.json();
      geocodingCache.set(key, results);
    }
    placeSearchResults.replaceChildren();
    results.forEach((result) => {
      const item = document.createElement('li');
      const option = document.createElement('button');
      option.type = 'button';
      option.textContent = result.display_name;
      option.addEventListener('click', () => {
        selectedMapPlace = result;
        placeSearchInput.value = result.display_name;
        placeSearchStatus.textContent = 'Lugar seleccionado del mapa.';
        placeSearchResults.replaceChildren();
        placeSearchResults.hidden = true;
      });
      item.append(option);
      placeSearchResults.append(item);
    });
    placeSearchResults.hidden = !results.length;
    placeSearchStatus.textContent = results.length
      ? `Selecciona uno de los ${results.length} resultados.`
      : 'No encontramos coincidencias. Prueba con una dirección más específica.';
  } catch (error) {
    console.error('No se pudo buscar el lugar en OpenStreetMap.', error);
    placeSearchStatus.textContent = 'No pudimos consultar el mapa. Revisa tu conexión e inténtalo de nuevo.';
  } finally {
    placeSearchButton.disabled = false;
    placeSearchButton.textContent = 'Buscar';
  }
});

deleteButton?.addEventListener('click', async () => {
  if (!canDelete || !editingPhoto || editingPhoto.isLocalOnly) return;
  const targetPhoto = editingPhoto;
  const label = targetPhoto.titulo || targetPhoto.categoria || 'este recuerdo';
  dialog.close();
  const confirmed = await confirmDialog({
    title: '¿Eliminar este recuerdo?',
    description: `“${label}” se quitará del álbum. Esta acción no se puede deshacer.`,
    confirmLabel: 'Eliminar recuerdo',
    cancelLabel: 'Conservar'
  });
  if (!confirmed) return;
  try {
    await deleteAlbumDocument(targetPhoto.id);
    await loadGallery();
    showToast('Recuerdo eliminado del álbum.');
    addButton.focus();
  } catch (error) {
    console.error('No se pudo eliminar el recuerdo de Albun.', error);
    showToast(error?.code === 'permission-denied'
      ? 'Tu cuenta no tiene permiso para eliminar recuerdos.'
      : 'No pudimos eliminar el recuerdo. Inténtalo de nuevo.', { tone: 'error', duration: 4200 });
  }
});

form.addEventListener('submit', async (event) => {
  event.preventDefault();
  const data = new FormData(form);
  const placeName = String(data.get('Lugar') || '').trim();
  const tags = String(data.get('Tags') || '').split(',').map((tag) => tag.trim()).filter(Boolean);
  const currentMediaPath = normalizeAlbumPath(data.get('RutaImagen'));
  if (!selectedMediaFile && !currentMediaPath) {
    setFeedback(feedback, 'Selecciona una imagen o un video para el recuerdo.', 'error');
    albumMediaInput.focus();
    return;
  }
  const rawDate = String(data.get('Fecha') || '').trim();
  const parsedDate = rawDate ? parseLocalDate(rawDate) : null;
  const previousPhoto = editingPhoto;
  const wasEditingFirestore = Boolean(previousPhoto && !previousPhoto.isLocalOnly);
  const wasRegisteringServerFile = Boolean(previousPhoto && previousPhoto.isLocalOnly);
  const entry = {
    titulo: String(data.get('Titulo') || '').trim(),
    descripcion: String(data.get('Descripcion') || '').trim(),
    categoria: String(data.get('Categoria')).trim(),
    lugar: selectedMapPlace?.display_name || placeName,
    rutaImagen: currentMediaPath,
    tags,
    favorito: data.get('Favorito') === 'on',
    idUbicaciones: String(data.get('id_ubicaciones') || '').trim(),
    fecha: parsedDate
  };
  saveButton.disabled = true;
  setFeedback(feedback, 'Guardando tu recuerdo…');
  try {
    if (selectedMediaFile) {
      setFeedback(feedback, 'Subiendo archivo…');
      const uploaded = await uploadMediaFile(selectedMediaFile, 'Albun', (progress) => {
        setFeedback(feedback, `Subiendo archivo: ${Math.round(progress * 100)}%`);
      });
      entry.rutaImagen = normalizeAlbumPath(uploaded.path);
    }

    const mediaUrl = await resolveMediaUrl(entry.rutaImagen).catch(() => resolveAssetPath(entry.rutaImagen));
    const wrappedDate = parsedDate ? { toDate: () => parsedDate, toMillis: () => parsedDate.getTime() } : null;

    if (wasEditingFirestore) {
      await updateAlbumDocument(previousPhoto.id, entry);
      const updatedRecord = {
        ...previousPhoto,
        ...entry,
        isLocalOnly: false,
        fecha: wrappedDate,
        mediaUrl
      };
      loadedPhotos = loadedPhotos.map((item) => item.id === previousPhoto.id ? updatedRecord : item);
    } else {
      const created = await createAlbumDocument(entry);
      const newRecord = {
        id: created.id,
        ...entry,
        isLocalOnly: false,
        fecha: wrappedDate,
        creadoPor: created.creadoPor,
        creadoEn: created.creadoEn,
        mediaUrl
      };
      if (wasRegisteringServerFile) {
        loadedPhotos = loadedPhotos.map((item) => item.id === previousPhoto.id ? newRecord : item);
      } else {
        const entryKey = canonicalAlbumKey(entry.rutaImagen);
        loadedPhotos = [
          newRecord,
          ...loadedPhotos.filter((item) => !(item.isLocalOnly && canonicalAlbumKey(item.rutaImagen) === entryKey))
        ];
      }
    }

    photosById.clear();
    loadedPhotos.forEach((photo) => photosById.set(photo.id, photo));
    dialog.close();
    populateDateFilter(loadedPhotos);
    renderPhotos();
    updateSyncButtonBadge();
    pageFeedback.hidden = true;
    showToast(
      wasEditingFirestore
        ? 'Cambios guardados en el álbum.'
        : wasRegisteringServerFile
          ? 'Recuerdo registrado en el álbum.'
          : 'Tu recuerdo ya está en el álbum.'
    );
    addButton.focus();
  } catch (error) {
    console.error(wasEditingFirestore ? 'No se pudo actualizar el recuerdo en Albun.' : 'No se pudo guardar el recuerdo en Albun.', error);
    const message = error?.code === 'permission-denied'
      ? `Tu cuenta no tiene permiso para ${wasEditingFirestore ? 'editar' : 'agregar'} recuerdos. Contacta al administrador si necesitas acceso.`
      : error?.code === 'unauthenticated'
        ? 'Tu sesión venció. Inicia sesión de nuevo e inténtalo.'
        : error?.isHostingerUploadError
          ? error.message
          : `No pudimos ${wasEditingFirestore ? 'guardar los cambios' : 'guardar tu recuerdo'}. Revisa tu conexión e inténtalo de nuevo.`;
    setFeedback(feedback, message, 'error');
  } finally {
    saveButton.disabled = false;
  }
});

export async function loadGallery() {
  if (!container) return;
  try {
    await locationOptionsReady;
    const [firestorePhotos, folderFiles] = await Promise.all([
      getAlbumDocuments().catch((error) => {
        console.warn('No se pudo cargar Albun desde Firestore.', error);
        return [];
      }),
      listAlbumFolderMedia()
    ]);

    const roleState = await getUserRole();
    canWrite = roleState.canWrite;
    canDelete = roleState.canDelete;
    if (addButton) addButton.hidden = !canWrite;
    if (syncButton) syncButton.hidden = !canWrite;
    const normalizedFirestore = firestorePhotos.map((photo) => ({
      ...photo,
      isLocalOnly: false,
      rutaImagen: normalizeAlbumPath(photo.rutaImagen)
    }));

    const knownPaths = new Set(
      normalizedFirestore
        .map((photo) => canonicalAlbumKey(photo.rutaImagen))
        .filter(Boolean)
    );

    const extraFolderPhotos = folderFiles
      .filter((file) => !knownPaths.has(canonicalAlbumKey(file.path)))
      .map((file) => {
        const path = normalizeAlbumPath(file.path);
        const ms = Number(file.timestampMs) || 0;
        return {
          id: `local:${path}`,
          isLocalOnly: true,
          titulo: cleanFilenameTitle(file.name),
          descripcion: '',
          categoria: inferCategoryFromPath(path),
          lugar: '',
          rutaImagen: path,
          fecha: ms ? { toDate: () => new Date(ms), toMillis: () => ms } : null,
          tags: [],
          favorito: false,
          idUbicaciones: '',
          creadoPor: '',
          creadoEn: null
        };
      });

    const combined = [...normalizedFirestore, ...extraFolderPhotos];
    await Promise.all(combined.map(async (photo) => {
      try { photo.mediaUrl = await resolveMediaUrl(photo.rutaImagen); }
      catch { photo.mediaUrl = resolveAssetPath(photo.rutaImagen); }
    }));

    loadedPhotos = combined;
    photosById.clear();
    loadedPhotos.forEach((photo) => photosById.set(photo.id, photo));

    populateDateFilter(loadedPhotos);
    renderPhotos();
    updateSyncButtonBadge();
  } catch (error) {
    console.warn('No se pudo cargar Albun.', error);
    emptyState.hidden = false;
    emptyState.textContent = 'No pudimos cargar el álbum. Revisa tu conexión e inténtalo de nuevo.';
  }
}

loadGallery();
