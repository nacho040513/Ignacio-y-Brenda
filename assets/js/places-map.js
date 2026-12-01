import { db, auth, waitForAuthUser } from './firebase-client.js?v=20261201';
import { addDoc, collection, deleteDoc, doc, GeoPoint, getDocs, serverTimestamp, Timestamp, updateDoc } from 'https://www.gstatic.com/firebasejs/13.1.0/firebase-firestore.js';
import { fieldReader, readText, formatCreatorMetadata } from './firestore-fields.js?v=20261201';
import { clearMediaPreview, isVideoMedia, resolveMediaUrl, showMediaPreview, uploadMediaFile, validateMediaFile } from './media-storage.js?v=20261201';
import { confirmDialog, showToast } from './ui-feedback.js?v=20261201';
import { getUserRole } from './user-role.js?v=20261201z';

const markerColors = { visitado: '#52621c', favorito: '#bd8713', pendiente: '#8c8e82' };
const placeDialog = document.querySelector('#place-dialog');
const placeDialogTitle = document.querySelector('#place-dialog-title');
const placeDeleteButton = document.querySelector('#place-dialog-delete');
const pickBanner = document.querySelector('#place-pick-banner');
const pickCancelButton = document.querySelector('#place-pick-cancel');
const pickOnMapButton = document.querySelector('#place-pick-on-map');
const form = document.querySelector('#place-form');
const editor = document.querySelector('#place-editor');
const access = document.querySelector('#place-access');
const message = document.querySelector('#place-message');
const addPlaceToggle = document.querySelector('#add-place-toggle');
let isPickingOnMap = false;
const locationSearch = document.querySelector('#place-search');
const locationSearchButton = document.querySelector('#place-search-button');
const locationStatus = document.querySelector('#place-search-status');
const locationResults = document.querySelector('#place-location-results');
const mediaInput = document.querySelector('#place-media-input');
const cameraInput = document.querySelector('#place-camera-input');
const mediaPreview = document.querySelector('#place-media-preview');
const mediaStatus = document.querySelector('#place-media-status');
const notice = document.querySelector('#place-notice');
const noticeTitle = document.querySelector('#place-notice-title');
const noticeMessage = document.querySelector('#place-notice-message');
const noticeIcon = document.querySelector('#place-notice-icon');
const noticeCache = new Map();
const placeList = document.querySelector('#place-list');
const statusFilters = document.querySelector('#place-status-filters');
const tourToggle = document.querySelector('#place-tour-toggle');
const tourLabel = document.querySelector('#place-tour-label');
const tourBar = document.querySelector('#place-tour-bar');
const tourStatus = document.querySelector('#place-tour-status');
const tourPrev = document.querySelector('#place-tour-prev');
const tourPause = document.querySelector('#place-tour-pause');
const tourNext = document.querySelector('#place-tour-next');
const tourStop = document.querySelector('#place-tour-stop');
const mapContainer = document.getElementById('real-map');
const geocodingEndpoint = 'https://nominatim.openstreetmap.org/search';
const requestedPlaceId = new URLSearchParams(window.location.search).get('lugar') || '';
const prefersReducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;
let canWrite = false;
let canDelete = false;
let chosenMarker;
let selectedLocation = null;
let lastGeocodingRequest = 0;
let savedPlaces = [];
let activeStatusFilter = '';
let selectedMediaFile = null;
const placeMarkers = new Map();
let editingPlaceId = null;
let didFocusRequestedPlace = false;
let hasAnimatedMarkers = false;
let hasFittedInitialBounds = false;
let flightToken = 0;
let tourActive = false;
let tourPaused = false;
let tourPlaces = [];
let tourIndex = 0;
let tourTimer = null;
let tourPolyline = null;
let tourRouteAnim = null;

const map = L.map('real-map', { scrollWheelZoom: false }).setView([3.8, -74.4], 6);
L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
  maxZoom: 19,
  attribution: '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap contributors</a>'
}).addTo(map);

function escapeHtml(value = '') {
  return String(value).replace(/[&<>'"]/g, (character) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', "'": '&#39;', '"': '&quot;' })[character]);
}
function formatDate(timestamp) {
  return timestamp?.toDate ? new Intl.DateTimeFormat('es-CO', { dateStyle: 'long' }).format(timestamp.toDate()) : 'Sin fecha';
}
function resolvePlaceImage(path) {
  const source = String(path || '').trim();
  if (!source) return '';
  if (/^(https?:)?\/\//i.test(source) || source.startsWith('/')) return source;
  return `../assets/${source.replace(/^\.?\/*/, '').replace(/^assets\//i, '')}`;
}
function mapDocument(document) {
  const data = document.data();
  const field = fieldReader(data);
  const point = field('ubicacion');
  if (!point || typeof point.latitude !== 'number' || typeof point.longitude !== 'number') return null;
  const date = field('fecha', null);
  return {
    id: document.id,
    name: readText(field, 'nombre', 'Lugar sin nombre'),
    coordinates: [point.latitude, point.longitude],
    status: readText(field, 'estado', 'Pendiente').toLowerCase(),
    date: formatDate(date),
    dateSort: date?.toDate ? date.toDate().getTime() : Number.POSITIVE_INFINITY,
    creadoPor: readText(field, 'creadopor'),
    creadoEn: field('creadoen', null),
    description: readText(field, 'descripcion'),
    image: readText(field, 'imagen')
  };
}
function addMarker(place, index = 0, animateEntrance = false) {
  const color = markerColors[place.status] || markerColors.pendiente;
  const stagger = `${Math.min(index, 8) * 35}ms`;
  const markerClass = animateEntrance ? 'memory-marker is-entering' : 'memory-marker';
  const icon = L.divIcon({
    className: 'memory-marker-wrapper',
    html: `<span class="${markerClass}" style="--marker-color:${color};--marker-stagger:${stagger}" aria-hidden="true"><b>♥</b></span>`,
    iconSize: [34, 34],
    iconAnchor: [17, 32],
    popupAnchor: [0, -30]
  });
  const mediaMarkup = place.image
    ? `<div class="map-popup__media" data-media-path="${escapeHtml(place.image)}"><div class="map-popup__image-placeholder">Cargando foto o video…</div></div>`
    : '<div class="map-popup__image-placeholder">Este lugar no tiene una imagen guardada.</div>';
  const coordinates = `${place.coordinates[0].toFixed(5)}, ${place.coordinates[1].toFixed(5)}`;
  const albumHref = place.id ? `album.html?ubicacion=${encodeURIComponent(place.id)}` : 'album.html';
  const popup = `<article class="map-popup">${mediaMarkup}<p class="map-popup__status">${escapeHtml(place.status)}</p><h2>${escapeHtml(place.name)}</h2><p class="map-popup__byline">Creado por ${escapeHtml(formatCreatorMetadata(place.creadoPor, place.creadoEn))}</p><dl class="map-popup__data"><div><dt>Fecha</dt><dd>${escapeHtml(place.date)}</dd></div><div><dt>Coordenadas</dt><dd>${escapeHtml(coordinates)}</dd></div><div><dt>Descripción</dt><dd>${escapeHtml(place.description || 'Sin descripción')}</dd></div></dl><a href="${albumHref}">Ver recuerdos de este lugar</a></article>`;
  const marker = L.marker(place.coordinates, { icon, title: place.name }).addTo(map).bindPopup(popup);
  marker.on('popupopen', async ({ popup: openedPopup }) => {
    marker.setZIndexOffset(400);
    marker.getElement()?.querySelector('.memory-marker')?.classList.add('is-active');
    const mediaContainer = openedPopup.getElement()?.querySelector('.map-popup__media');
    if (!mediaContainer || mediaContainer.dataset.loaded === 'true') return;
    mediaContainer.dataset.loaded = 'true';
    try {
      const source = await resolveMediaUrl(mediaContainer.dataset.mediaPath);
      const media = document.createElement(isVideoMedia(mediaContainer.dataset.mediaPath) ? 'video' : 'img');
      media.className = isVideoMedia(mediaContainer.dataset.mediaPath) ? 'map-popup__video' : 'map-popup__image';
      if (media instanceof HTMLVideoElement) {
        media.controls = true;
        media.playsInline = true;
        media.preload = 'metadata';
      } else {
        media.alt = `Recuerdo de ${place.name}`;
        media.loading = 'lazy';
      }
      media.src = source;
      media.addEventListener('error', () => {
        const placeholder = document.createElement('div');
        placeholder.className = 'map-popup__image-placeholder';
        placeholder.textContent = 'No se pudo mostrar el archivo de este lugar.';
        mediaContainer.replaceChildren(placeholder);
      }, { once: true });
      mediaContainer.replaceChildren(media);
    } catch (error) {
      console.warn('No se pudo mostrar el archivo del lugar.', error);
      mediaContainer.replaceChildren(Object.assign(document.createElement('div'), {
        className: 'map-popup__image-placeholder',
        textContent: 'No se pudo mostrar el archivo de este lugar.'
      }));
    }
  });
  marker.on('popupclose', () => {
    marker.setZIndexOffset(0);
    marker.getElement()?.querySelector('.memory-marker')?.classList.remove('is-active');
  });
  if (place.id) placeMarkers.set(place.id, marker);
  return marker;
}
function renderPlaceList(places, message = '') {
  placeList.replaceChildren();
  if (!places.length) {
    const item = document.createElement('li');
    item.className = 'place-list__empty';
    item.textContent = message || 'Todavía no hay lugares guardados. Cuando agregues uno, aparecerá aquí.';
    placeList.append(item);
    return;
  }
  for (const place of places) {
    const item = document.createElement('li');
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'place-list__button';
    button.setAttribute('aria-label', `Mostrar ${place.name} en el mapa`);
    const name = document.createElement('strong');
    name.textContent = place.name;
    const detail = document.createElement('span');
    detail.textContent = `${place.status} · ${place.date}`;
    const createdByline = document.createElement('span');
    createdByline.className = 'place-list__creator';
    createdByline.textContent = `Creado por ${formatCreatorMetadata(place.creadoPor, place.creadoEn)}`;
    button.append(name, detail, createdByline);
    button.addEventListener('click', () => showPlaceOnMap(place.id));
    item.append(button);
    if (canWrite) {
      const edit = document.createElement('button');
      edit.type = 'button';
      edit.className = 'place-list__edit';
      edit.setAttribute('aria-label', `Editar ${place.name}`);
      edit.title = `Editar ${place.name}`;
      const pencil = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
      pencil.setAttribute('viewBox', '0 0 24 24');
      pencil.setAttribute('fill', 'none');
      pencil.setAttribute('stroke', 'currentColor');
      pencil.setAttribute('stroke-width', '1.8');
      pencil.setAttribute('stroke-linecap', 'round');
      pencil.setAttribute('stroke-linejoin', 'round');
      pencil.setAttribute('aria-hidden', 'true');
      pencil.innerHTML = '<path d="M12 20h9"/><path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L8 18l-4 1 1-4Z"/>';
      edit.append(pencil);
      edit.addEventListener('click', () => beginEditPlace(place));
      item.append(edit);
      item.classList.add('place-list__item--editable');
    }
    placeList.append(item);
  }
}

function showPlaceOnMap(id, { scroll = true, duration = 0.75 } = {}) {
  const marker = placeMarkers.get(id);
  if (!marker) return;
  if (scroll) {
    mapContainer?.scrollIntoView({ behavior: prefersReducedMotion() ? 'auto' : 'smooth', block: 'nearest' });
  }
  const latLng = marker.getLatLng();
  const targetZoom = Math.max(map.getZoom(), 13);
  flightToken += 1;
  const currentToken = flightToken;
  map.stop();

  const alreadyNear = map.getCenter().distanceTo(latLng) < 40 && Math.abs(map.getZoom() - targetZoom) < 0.2;
  if (prefersReducedMotion() || alreadyNear) {
    map.setView(latLng, targetZoom, { animate: false });
    marker.openPopup();
    return;
  }

  map.once('moveend', () => {
    if (flightToken !== currentToken) return;
    marker.openPopup();
  });
  map.flyTo(latLng, targetZoom, { duration, easeLinearity: 0.25 });
}

function clearTourTimer() {
  if (tourTimer) {
    window.clearTimeout(tourTimer);
    tourTimer = null;
  }
}

function removeTourRoute() {
  tourRouteAnim?.cancel();
  tourRouteAnim = null;
  if (tourPolyline) {
    tourPolyline.remove();
    tourPolyline = null;
  }
}

function updateTourControls() {
  if (tourToggle) {
    tourToggle.setAttribute('aria-pressed', String(tourActive));
  }
  if (tourLabel) {
    tourLabel.textContent = tourActive ? 'En recorrido' : 'Recorrido';
  }
  if (tourBar) {
    tourBar.hidden = !tourActive;
  }
  if (tourPause) {
    tourPause.textContent = tourPaused ? 'Continuar' : 'Pausar';
  }
}

function scheduleNextTourStop() {
  clearTourTimer();
  if (!tourActive || tourPaused || tourPlaces.length < 2) return;
  tourTimer = window.setTimeout(() => {
    if (!tourActive || tourPaused) return;
    visitTourStep((tourIndex + 1) % tourPlaces.length);
  }, 4500);
}

function visitTourStep(index) {
  if (!tourActive || !tourPlaces.length) return;
  tourIndex = ((index % tourPlaces.length) + tourPlaces.length) % tourPlaces.length;
  const place = tourPlaces[tourIndex];
  if (tourStatus) {
    tourStatus.textContent = `${tourIndex + 1} / ${tourPlaces.length} · ${place.name} (${place.date})`;
  }
  showPlaceOnMap(place.id, { scroll: false, duration: 0.85 });
  scheduleNextTourStop();
}

function drawTourRoute(places) {
  removeTourRoute();
  const coords = places.map((place) => place.coordinates);
  if (coords.length < 2) return;
  tourPolyline = L.polyline(coords, {
    color: '#bd8713',
    weight: 2.6,
    opacity: 0.82,
    lineCap: 'round',
    lineJoin: 'round',
    interactive: false,
    renderer: L.svg()
  }).addTo(map);
  const path = tourPolyline.getElement();
  if (!path) return;
  if (prefersReducedMotion() || typeof path.getTotalLength !== 'function' || typeof path.animate !== 'function') {
    path.style.strokeDasharray = '6 7';
    if (typeof path.animate === 'function') {
      tourRouteAnim = path.animate([{ opacity: 0 }, { opacity: 0.82 }], { duration: 180, easing: 'ease-out' });
    }
    return;
  }
  const length = path.getTotalLength();
  if (!length) {
    path.style.strokeDasharray = '6 7';
    return;
  }
  path.style.strokeDasharray = `${length}`;
  path.style.strokeDashoffset = `${length}`;
  tourRouteAnim = path.animate(
    [{ strokeDashoffset: length }, { strokeDashoffset: 0 }],
    { duration: 900, easing: 'cubic-bezier(0.23, 1, 0.32, 1)', fill: 'forwards' }
  );
  tourRouteAnim.onfinish = () => {
    tourRouteAnim?.cancel();
    tourRouteAnim = null;
    path.style.strokeDasharray = '6 7';
    path.style.strokeDashoffset = '0';
  };
}

function startTour() {
  const visible = filteredPlaces();
  if (visible.length < 2) return;
  tourActive = true;
  tourPaused = false;
  tourPlaces = visible;
  tourIndex = 0;
  updateTourControls();
  drawTourRoute(tourPlaces);
  mapContainer?.scrollIntoView({ behavior: prefersReducedMotion() ? 'auto' : 'smooth', block: 'nearest' });
  visitTourStep(0);
}

function stopTour({ refit = false } = {}) {
  clearTourTimer();
  removeTourRoute();
  tourActive = false;
  tourPaused = false;
  tourPlaces = [];
  tourIndex = 0;
  updateTourControls();
  if (refit) {
    const markers = [...placeMarkers.values()];
    if (markers.length > 1) {
      const bounds = L.featureGroup(markers).getBounds();
      if (prefersReducedMotion()) map.fitBounds(bounds, { padding: [42, 42], maxZoom: 11, animate: false });
      else map.flyToBounds(bounds, { padding: [42, 42], maxZoom: 11, duration: 0.65 });
    }
  }
}

function pauseTour() {
  if (!tourActive || tourPaused) return;
  tourPaused = true;
  clearTourTimer();
  updateTourControls();
}

function updatePlaceCounts(places) {
  const counts = { visitado: 0, favorito: 0, pendiente: 0 };
  places.forEach(({ status }) => {
    if (Object.hasOwn(counts, status)) counts[status] += 1;
  });
  const labels = { visitado: 'visitados', favorito: 'favoritos', pendiente: 'pendientes' };
  Object.entries(counts).forEach(([status, count]) => {
    const counter = document.getElementById(`place-count-${status}`);
    if (!counter) return;
    counter.textContent = String(count);
    counter.setAttribute('aria-label', `${count} ${labels[status]}`);
  });
}

function filteredPlaces() {
  return activeStatusFilter
    ? savedPlaces.filter((place) => place.status === activeStatusFilter)
    : savedPlaces;
}

function displayPlaces() {
  if (tourActive) stopTour({ refit: false });
  savedPlaces.sort((first, second) => first.dateSort - second.dateSort || first.name.localeCompare(second.name, 'es'));
  updatePlaceCounts(savedPlaces);
  placeMarkers.forEach((marker) => marker.remove());
  placeMarkers.clear();
  const visible = filteredPlaces();
  const animateEntrance = !hasAnimatedMarkers;
  const markers = visible.map((place, index) => addMarker(place, index, animateEntrance));
  if (markers.length) hasAnimatedMarkers = true;
  if (tourToggle) tourToggle.hidden = visible.length < 2;
  renderPlaceList(
    visible,
    activeStatusFilter ? 'No hay lugares con este estado todavía.' : ''
  );
  if (requestedPlaceId && !didFocusRequestedPlace && placeMarkers.has(requestedPlaceId)) {
    didFocusRequestedPlace = true;
    hasFittedInitialBounds = true;
    showPlaceOnMap(requestedPlaceId, { scroll: false });
    return;
  }
  const animateBounds = hasFittedInitialBounds && !prefersReducedMotion();
  hasFittedInitialBounds = true;
  if (markers.length > 1) {
    const bounds = L.featureGroup(markers).getBounds();
    if (animateBounds) map.flyToBounds(bounds, { padding: [42, 42], maxZoom: 11, duration: 0.65 });
    else map.fitBounds(bounds, { padding: [42, 42], maxZoom: 11, animate: false });
  } else if (markers.length === 1) {
    if (animateBounds) map.flyTo(markers[0].getLatLng(), 12, { duration: 0.65, easeLinearity: 0.25 });
    else map.setView(markers[0].getLatLng(), 12, { animate: false });
  }
}

map.on('dragstart', () => {
  flightToken += 1;
  if (tourActive && !tourPaused) pauseTour();
});

tourToggle?.addEventListener('click', () => {
  if (tourActive) stopTour({ refit: true });
  else startTour();
});
tourPrev?.addEventListener('click', () => {
  if (!tourActive) return;
  visitTourStep(tourIndex - 1);
});
tourNext?.addEventListener('click', () => {
  if (!tourActive) return;
  visitTourStep(tourIndex + 1);
});
tourPause?.addEventListener('click', () => {
  if (!tourActive) return;
  tourPaused = !tourPaused;
  updateTourControls();
  if (tourPaused) clearTourTimer();
  else scheduleNextTourStop();
});
tourStop?.addEventListener('click', () => stopTour({ refit: true }));

statusFilters?.addEventListener('click', (event) => {
  const button = event.target.closest('button[data-status-filter]');
  if (!button) return;
  const chosen = button.dataset.statusFilter;
  activeStatusFilter = activeStatusFilter === chosen ? '' : chosen;
  statusFilters.querySelectorAll('button[data-status-filter]').forEach((item) => {
    item.setAttribute('aria-pressed', String(item.dataset.statusFilter === activeStatusFilter));
  });
  displayPlaces();
});

map.on('click', (event) => {
  if (!canWrite || !isPickingOnMap) return;
  const { lat, lng } = event.latlng;
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return;
  const label = `${lat.toFixed(5)}, ${lng.toFixed(5)}`;
  selectedLocation = { lat, lng, label };
  form.latitud.value = lat;
  form.longitud.value = lng;
  locationSearch.value = label;
  locationStatus.textContent = `Punto elegido en el mapa · ${label}`;
  locationResults.replaceChildren();
  locationResults.hidden = true;
  if (chosenMarker) chosenMarker.remove();
  chosenMarker = L.marker([lat, lng]).addTo(map);
  isPickingOnMap = false;
  if (pickBanner) pickBanner.hidden = true;
  if (placeDialog && !placeDialog.open) placeDialog.showModal();
});

function localDateTimeValue(date) {
  const pad = (value) => String(value).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function resetPlaceForm() {
  form.reset();
  setMessage('');
  selectedMediaFile = null;
  clearMediaPreview(mediaPreview);
  mediaStatus.textContent = '';
  editingPlaceId = null;
  selectedLocation = null;
  isPickingOnMap = false;
  if (pickBanner) pickBanner.hidden = true;
  if (chosenMarker) { chosenMarker.remove(); chosenMarker = undefined; }
  locationStatus.textContent = '';
  locationResults.replaceChildren();
  locationResults.hidden = true;
  if (placeDialogTitle) placeDialogTitle.textContent = 'Nuevo lugar';
  if (placeDeleteButton) placeDeleteButton.hidden = true;
  form.querySelector('[type="submit"]').textContent = 'Guardar lugar';
}

async function beginEditPlace(place) {
  resetPlaceForm();
  editingPlaceId = place.id;
  if (placeDialogTitle) placeDialogTitle.textContent = 'Editar lugar';
  form.elements.nombre.value = place.name;
  form.elements.estado.value = place.status.charAt(0).toUpperCase() + place.status.slice(1);
  form.elements.fecha.value = place.dateSort === Number.POSITIVE_INFINITY
    ? ''
    : localDateTimeValue(new Date(place.dateSort));
  form.elements.descripcion.value = place.description;
  form.elements.imagen.value = place.image;
  selectedMediaFile = null;
  mediaInput.value = '';
  mediaStatus.textContent = place.image ? 'Archivo actual. Elige otro solo si quieres reemplazarlo.' : 'Selecciona una imagen o video para este lugar.';
  await showMediaPreview(mediaPreview, { path: place.image, alt: `Archivo de ${place.name}` });
  form.elements.latitud.value = place.coordinates[0];
  form.elements.longitud.value = place.coordinates[1];
  locationSearch.value = `${place.coordinates[0].toFixed(5)}, ${place.coordinates[1].toFixed(5)}`;
  selectedLocation = { lat: place.coordinates[0], lng: place.coordinates[1], label: locationSearch.value };
  locationStatus.textContent = 'Ubicación actual. Busca otra si quieres cambiarla.';
  chosenMarker = L.marker(place.coordinates).addTo(map);
  map.setView(place.coordinates, Math.max(map.getZoom(), 14));
  form.querySelector('[type="submit"]').textContent = 'Guardar cambios';
  if (placeDeleteButton) placeDeleteButton.hidden = !canDelete;
  if (placeDialog && !placeDialog.open) placeDialog.showModal();
  form.elements.nombre.focus();
}
async function loadPlaces() {
  try {
    const user = await waitForAuthUser();
    if (!user) return;
    const snapshot = await getDocs(collection(db, 'Ubicaciones'));
    savedPlaces = snapshot.docs.map(mapDocument).filter(Boolean);
    displayPlaces();
  } catch (error) {
    console.warn('No se pudo cargar Ubicaciones desde Firestore.', error);
    updatePlaceCounts([]);
    renderPlaceList([], 'No pudimos cargar los lugares. Revisa la conexión y vuelve a intentarlo.');
  }
}
function setMessage(text, type = '') {
  message.textContent = text;
  message.className = `place-editor__message ${type}`;
}

function showNotice(title, text, type = 'success') {
  noticeTitle.textContent = title;
  noticeMessage.textContent = text;
  noticeIcon.textContent = type === 'success' ? '✓' : '!';
  notice.dataset.type = type;
  notice.showModal();
}

document.querySelector('#place-notice-close').addEventListener('click', () => notice.close());
notice.addEventListener('click', (event) => {
  if (event.target === notice) notice.close();
});

function selectLocation(place) {
  const lat = Number(place.lat);
  const lng = Number(place.lon);
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return;
  selectedLocation = { lat, lng, label: place.display_name };
  form.latitud.value = lat;
  form.longitud.value = lng;
  locationSearch.value = place.display_name;
  locationStatus.textContent = `Ubicación seleccionada · ${lat.toFixed(5)}, ${lng.toFixed(5)}`;
  locationResults.replaceChildren();
  locationResults.hidden = true;
  if (chosenMarker) chosenMarker.remove();
  chosenMarker = L.marker([lat, lng]).addTo(map);
  if (prefersReducedMotion()) map.setView([lat, lng], Math.max(map.getZoom(), 14), { animate: false });
  else map.flyTo([lat, lng], Math.max(map.getZoom(), 14), { duration: 0.65, easeLinearity: 0.25 });
}

function renderLocationResults(places) {
  locationResults.replaceChildren();
  for (const place of places) {
    const item = document.createElement('li');
    const choice = document.createElement('button');
    choice.type = 'button';
    choice.textContent = place.display_name;
    choice.addEventListener('click', () => selectLocation(place));
    item.append(choice);
    locationResults.append(item);
  }
  locationResults.hidden = places.length === 0;
}

locationSearch.addEventListener('input', () => {
  selectedLocation = null;
  form.latitud.value = '';
  form.longitud.value = '';
  locationStatus.textContent = '';
  locationResults.replaceChildren();
  locationResults.hidden = true;
  if (chosenMarker) { chosenMarker.remove(); chosenMarker = undefined; }
});

locationSearchButton.addEventListener('click', async () => {
  const search = locationSearch.value.trim();
  if (search.length < 3) {
    locationStatus.textContent = 'Escribe al menos tres caracteres para buscar.';
    locationSearch.focus();
    return;
  }
  const cacheKey = search.toLocaleLowerCase('es-CO');
  locationSearchButton.disabled = true;
  locationSearchButton.textContent = 'Buscando…';
  locationStatus.textContent = 'Buscando lugares en el mapa…';
  try {
    let places = noticeCache.get(cacheKey);
    if (!places) {
      const wait = Math.max(0, 1000 - (performance.now() - lastGeocodingRequest));
      if (lastGeocodingRequest) await new Promise((resolve) => setTimeout(resolve, wait));
      const url = new URL(geocodingEndpoint);
      url.searchParams.set('q', search);
      url.searchParams.set('format', 'jsonv2');
      url.searchParams.set('limit', '5');
      url.searchParams.set('accept-language', 'es');
      lastGeocodingRequest = performance.now();
      const response = await fetch(url, { headers: { Accept: 'application/json' } });
      if (!response.ok) throw new Error(`Geocoding HTTP ${response.status}`);
      places = await response.json();
      noticeCache.set(cacheKey, places);
    }
    renderLocationResults(places);
    locationStatus.textContent = places.length
      ? `Encontramos ${places.length} resultado${places.length === 1 ? '' : 's'}. Selecciona el lugar correcto.`
      : 'No encontramos coincidencias. Prueba con otro nombre o agrega la ciudad.';
  } catch (error) {
    console.error('No se pudo buscar la ubicación.', error);
    locationStatus.textContent = 'No pudimos consultar el mapa. Revisa tu conexión e inténtalo de nuevo.';
  } finally {
    locationSearchButton.disabled = false;
    locationSearchButton.textContent = 'Buscar';
  }
});

addPlaceToggle.addEventListener('click', () => {
  resetPlaceForm();
  if (placeDialog && !placeDialog.open) placeDialog.showModal();
  form.elements.nombre.focus();
});

document.querySelectorAll('#place-dialog-close, #place-dialog-cancel').forEach((button) => {
  button.addEventListener('click', () => {
    resetPlaceForm();
    placeDialog?.close();
  });
});

placeDialog?.addEventListener('click', (event) => {
  if (event.target === placeDialog) {
    resetPlaceForm();
    placeDialog.close();
  }
});

pickOnMapButton?.addEventListener('click', () => {
  isPickingOnMap = true;
  if (pickBanner) pickBanner.hidden = false;
  placeDialog?.close();
  document.getElementById('real-map')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
});

pickCancelButton?.addEventListener('click', () => {
  isPickingOnMap = false;
  if (pickBanner) pickBanner.hidden = true;
  if (placeDialog && !placeDialog.open) placeDialog.showModal();
});

document.querySelector('#place-camera-open').addEventListener('click', () => cameraInput.click());

async function handlePlaceMediaSelection(event) {
  const sourceInput = event.currentTarget;
  const file = sourceInput.files?.[0] || null;
  if (!file) return;
  const validationError = validateMediaFile(file);
  if (validationError) {
    selectedMediaFile = null;
    mediaInput.value = '';
    cameraInput.value = '';
    mediaStatus.textContent = validationError;
    sourceInput.focus();
    return;
  }
  selectedMediaFile = file;
  (sourceInput === mediaInput ? cameraInput : mediaInput).value = '';
  mediaStatus.textContent = 'Vista previa del archivo seleccionado.';
  await showMediaPreview(mediaPreview, { file, alt: file.name });
}

mediaInput.addEventListener('change', handlePlaceMediaSelection);
cameraInput.addEventListener('change', handlePlaceMediaSelection);

form.addEventListener('submit', async (event) => {
  event.preventDefault();
  if (!canWrite) return;
  if (!selectedLocation) {
    locationStatus.textContent = 'Busca la ubicación y selecciona uno de los resultados antes de guardar.';
    locationSearch.focus();
    return;
  }
  const submit = form.querySelector('button[type="submit"]');
  const fields = form.elements;
  const lat = Number(fields.latitud.value);
  const lng = Number(fields.longitud.value);
  const date = new Date(fields.fecha.value);
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || Number.isNaN(date.getTime())) {
    setMessage('Revisa las coordenadas y la fecha.', 'error');
    return;
  }
  if (!selectedMediaFile && !fields.imagen.value.trim()) {
    mediaStatus.textContent = 'Selecciona una imagen o un video para el lugar.';
    mediaInput.focus();
    return;
  }
  submit.disabled = true;
  setMessage('Guardando lugar…');
  try {
    if (selectedMediaFile) {
      setMessage('Subiendo archivo…');
      const uploaded = await uploadMediaFile(selectedMediaFile, 'Ubicaciones', (progress) => {
        setMessage(`Subiendo archivo: ${Math.round(progress * 100)}%`);
      });
      fields.imagen.value = uploaded.path;
    }
    const place = {
      Nombre: fields.nombre.value.trim(),
      Ubicacion: new GeoPoint(lat, lng),
      Estado: fields.estado.value,
      Fecha: Timestamp.fromDate(date),
      Descripción: fields.descripcion.value.trim(),
      Imagen: fields.imagen.value.trim()
    };
    const placeId = editingPlaceId;
    const previousPlace = placeId ? savedPlaces.find((item) => item.id === placeId) : null;
    let savedId = placeId;
    if (placeId) {
      await updateDoc(doc(db, 'Ubicaciones', placeId), place);
    } else {
      place.CreadoPor = auth.currentUser?.email || '';
      place.CreadoEn = serverTimestamp();
      const reference = await addDoc(collection(db, 'Ubicaciones'), place);
      savedId = reference.id;
    }
    const savedPlace = {
      id: savedId,
      name: place.Nombre,
      coordinates: [lat, lng],
      status: place.Estado.toLowerCase(),
      date: formatDate(place.Fecha),
      dateSort: place.Fecha.toDate().getTime(),
      creadoPor: previousPlace?.creadoPor || auth.currentUser?.email || '',
      creadoEn: previousPlace?.creadoEn || new Date(),
      description: place.Descripción,
      image: place.Imagen
    };
    const wasEditing = Boolean(placeId);
    if (wasEditing) savedPlaces = savedPlaces.map((item) => item.id === placeId ? savedPlace : item);
    else savedPlaces.push(savedPlace);
    resetPlaceForm();
    placeDialog?.close();
    displayPlaces();
    showPlaceOnMap(savedId);
    setMessage(wasEditing ? 'Cambios guardados.' : 'Lugar agregado al mapa.', 'success');
    showNotice(
      wasEditing ? 'Lugar actualizado' : 'Lugar guardado',
      wasEditing ? `${place.Nombre} se actualizó correctamente.` : `${place.Nombre} se agregó correctamente al mapa.`,
      'success'
    );
  } catch (error) {
    console.error(error);
    const editing = Boolean(editingPlaceId);
    const action = editing ? 'actualizar' : 'agregar';
    const errorText = error.code === 'permission-denied'
      ? `Tu cuenta no tiene permiso para ${action} lugares. Contacta al administrador si necesitas acceso.`
      : error.code === 'unauthenticated'
        ? 'Tu sesión venció. Inicia sesión de nuevo e inténtalo.'
        : error.isHostingerUploadError
          ? error.message
          : 'No pudimos guardar el lugar. Revisa tu conexión e inténtalo de nuevo.';
    setMessage(errorText, 'error');
    showNotice(editing ? 'No pudimos actualizar el lugar' : 'No pudimos agregar el lugar', errorText, 'error');
  } finally {
    submit.disabled = false;
  }
});
placeDeleteButton?.addEventListener('click', async () => {
  if (!canDelete || !editingPlaceId) return;
  const targetId = editingPlaceId;
  const targetPlace = savedPlaces.find((item) => item.id === targetId);
  const label = targetPlace?.name || 'este lugar';
  placeDialog?.close();
  const confirmed = await confirmDialog({
    title: '¿Eliminar este lugar?',
    description: `“${label}” se quitará del mapa de recuerdos. Esta acción no se puede deshacer.`,
    confirmLabel: 'Eliminar lugar',
    cancelLabel: 'Conservar'
  });
  if (!confirmed) return;
  try {
    await deleteDoc(doc(db, 'Ubicaciones', targetId));
    savedPlaces = savedPlaces.filter((item) => item.id !== targetId);
    resetPlaceForm();
    displayPlaces();
    showToast('Lugar eliminado del mapa.');
  } catch (error) {
    console.error('No se pudo eliminar el lugar de Ubicaciones.', error);
    showToast(
      error?.code === 'permission-denied'
        ? 'Tu cuenta no tiene permiso para eliminar lugares.'
        : 'No pudimos eliminar el lugar. Inténtalo de nuevo.',
      { tone: 'error', duration: 4200 }
    );
  }
});

async function initPlacesRole() {
  try {
    const roleState = await getUserRole();
    canWrite = roleState.canWrite;
    canDelete = roleState.canDelete;
    if (canWrite) {
      editor.hidden = false;
      access.hidden = true;
      renderPlaceList(filteredPlaces(), activeStatusFilter ? 'No hay lugares con este estado todavía.' : '');
    } else {
      access.hidden = false;
    }
  } catch (error) {
    console.warn('No se pudo validar el rol de usuario en Lugares.', error);
    access.hidden = false;
  }
}

initPlacesRole();
loadPlaces();
