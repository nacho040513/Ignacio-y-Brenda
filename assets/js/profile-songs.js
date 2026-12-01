import { auth, db, waitForAuthUser } from './firebase-client.js?v=20261201';
import { addDoc, collection, deleteDoc, doc, getDocs, serverTimestamp, Timestamp, updateDoc, writeBatch } from 'https://www.gstatic.com/firebasejs/13.1.0/firebase-firestore.js';
import { formatDate, formatCreatorMetadata } from './firestore-fields.js?v=20261201';
import { confirmDialog, showToast } from './ui-feedback.js?v=20261201';
import { getUserRole } from './user-role.js?v=20261201z';

const songsRef = collection(db, 'Canciones');
const openButton = document.getElementById('profile-song-open');
const dialog = document.getElementById('profile-song-dialog');
const form = document.getElementById('profile-song-form');
const formTitle = document.getElementById('profile-song-form-title');
const formFeedback = document.getElementById('profile-song-form-feedback');
const saveButton = document.getElementById('profile-song-save');
const previewBox = document.getElementById('profile-song-preview');
const sectionFeedback = document.getElementById('profile-songs-feedback');
const statusMessage = document.getElementById('profile-songs-status');
const stage = document.getElementById('profile-song-stage');
const stagePlayer = document.getElementById('profile-song-player');
const stageInfo = stage?.querySelector('.profile-song-stage__info') || null;
const stageMeta = document.getElementById('profile-song-stage-meta');
const stageBadge = document.getElementById('profile-song-stage-badge');
const stageTitle = document.getElementById('profile-song-stage-title');
const stageDedication = document.getElementById('profile-song-stage-dedication');
const stageLink = document.getElementById('profile-song-stage-link');
const stageBackPin = document.getElementById('profile-song-stage-back-pin');
const stagePinButton = document.getElementById('profile-song-stage-pin');
const stageDeleteButton = document.getElementById('profile-song-stage-delete');
const stageActions = document.getElementById('profile-song-stage-actions');
const accordion = document.getElementById('profile-songs-accordion');
const accordionToggle = document.getElementById('profile-songs-accordion-toggle');
const accordionLabel = document.getElementById('profile-songs-accordion-label');
const accordionPanel = document.getElementById('profile-songs-accordion-panel');
const list = document.getElementById('profile-songs-list');

const songs = new Map();
let canWrite = false;
let canDelete = false;
let activeSongId = null;
let editingSongId = null;
let accordionOpen = false;
let stageRenderedEmbedKey = '';
let lastStageSongId = null;
let lastStagePinned = false;
let stageInfoAnim = null;
let stageBadgeAnim = null;
const prefersReducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

function animateStageInfo() {
  if (!stageInfo || typeof stageInfo.animate !== 'function') return;
  stageInfoAnim?.cancel();
  if (prefersReducedMotion()) {
    stageInfoAnim = stageInfo.animate([{ opacity: 0.3 }, { opacity: 1 }], { duration: 140, easing: 'ease-out' });
    return;
  }
  stageInfoAnim = stageInfo.animate(
    [
      { opacity: 0, transform: 'translateY(5px)' },
      { opacity: 1, transform: 'translateY(0)' }
    ],
    { duration: 200, easing: 'cubic-bezier(0.23, 1, 0.32, 1)' }
  );
}

function animateStageBadge() {
  if (!stageBadge || stageBadge.hidden || typeof stageBadge.animate !== 'function') return;
  stageBadgeAnim?.cancel();
  if (prefersReducedMotion()) {
    stageBadgeAnim = stageBadge.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 140, easing: 'ease-out' });
    return;
  }
  stageBadgeAnim = stageBadge.animate(
    [
      { opacity: 0, transform: 'scale(0.94)' },
      { opacity: 1, transform: 'scale(1)' }
    ],
    { duration: 180, easing: 'cubic-bezier(0.23, 1, 0.32, 1)' }
  );
}

function setFeedback(element, message, isError = false) {
  if (!element) return;
  element.textContent = message;
  element.dataset.state = isError ? 'error' : 'success';
  element.hidden = !message;
}

function setStatusMessage(message) {
  if (!statusMessage) return;
  statusMessage.textContent = message;
  statusMessage.hidden = !message;
}

function parseSpotifyLink(rawValue) {
  const input = String(rawValue || '').trim();
  if (!input) return null;

  const uriMatch = input.match(/^spotify:(track|album|playlist):([A-Za-z0-9]{22})$/i);
  if (uriMatch) {
    const type = uriMatch[1].toLowerCase();
    const id = uriMatch[2];
    return {
      type,
      id,
      canonicalUrl: `https://open.spotify.com/${type}/${id}`,
      embedUrl: `https://open.spotify.com/embed/${type}/${id}?utm_source=generator&theme=0`
    };
  }

  try {
    const url = new URL(input);
    const host = url.hostname.toLowerCase();
    if (!['open.spotify.com', 'play.spotify.com'].includes(host)) return null;
    const segments = url.pathname.split('/').filter(Boolean);
    const filtered = segments.filter((segment) => !/^intl-[a-z-]+$/i.test(segment) && segment.toLowerCase() !== 'embed');
    const [rawType, id] = filtered;
    const type = String(rawType || '').toLowerCase();
    if (!['track', 'album', 'playlist'].includes(type) || !/^[A-Za-z0-9]{22}$/.test(id || '')) return null;
    return {
      type,
      id,
      canonicalUrl: `https://open.spotify.com/${type}/${id}`,
      embedUrl: `https://open.spotify.com/embed/${type}/${id}?utm_source=generator&theme=0`
    };
  } catch {
    return null;
  }
}

function todayLocalDate() {
  const formatter = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Bogota',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  });
  return formatter.format(new Date());
}

function parseLocalDate(value) {
  const [year, month, day] = String(value || '').split('-').map(Number);
  if (!year || !month || !day) return null;
  return new Date(year, month - 1, day, 12);
}

function dateToInputValue(timestamp) {
  const date = timestamp?.toDate ? timestamp.toDate() : timestamp instanceof Date ? timestamp : null;
  if (!date || Number.isNaN(date.getTime())) return '';
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

function timestampMs(value) {
  if (typeof value?.toMillis === 'function') return value.toMillis();
  if (typeof value?.toDate === 'function') return value.toDate().getTime();
  if (value instanceof Date) return value.getTime();
  return 0;
}

function createSpotifyIframe(parsed, titleLabel) {
  const iframe = document.createElement('iframe');
  iframe.src = parsed.embedUrl;
  iframe.height = parsed.type === 'track' ? '152' : '352';
  iframe.title = titleLabel || 'Reproductor de Spotify';
  iframe.allow = 'autoplay; clipboard-write; encrypted-media; fullscreen; picture-in-picture';
  iframe.loading = 'lazy';
  return iframe;
}

function senderLabel(de) {
  if (de === 'Ignacio') return 'De Ignacio';
  if (de === 'Brenda') return 'De Brenda';
  return 'De los dos';
}

function songHeading(song) {
  if (song.titulo) return song.titulo;
  if (song.spotify.type === 'album') return 'Álbum dedicado';
  if (song.spotify.type === 'playlist') return 'Playlist dedicada';
  return 'Canción dedicada';
}

function createActionButton(action, label, icon, pinned = false) {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'profile-content-item__action';
  button.dataset.songAction = action;
  if (action === 'pin') {
    button.dataset.pinned = String(pinned);
    button.setAttribute('aria-pressed', String(pinned));
  }
  button.setAttribute('aria-label', label);
  button.title = label;
  const symbol = document.createElement('span');
  symbol.className = 'material-symbols-outlined';
  symbol.setAttribute('aria-hidden', 'true');
  symbol.textContent = icon;
  button.append(symbol);
  return button;
}

function sortedSongs() {
  return [...songs.values()].sort((a, b) => {
    if (a.anclada !== b.anclada) return a.anclada ? -1 : 1;
    const diff = timestampMs(b.fecha) - timestampMs(a.fecha);
    if (diff !== 0) return diff;
    return timestampMs(b.creadoEn) - timestampMs(a.creadoEn);
  });
}

function updateAccordionState(otherCount) {
  if (!accordion || !accordionToggle || !accordionPanel || !accordionLabel) return;
  if (otherCount <= 0) {
    accordion.hidden = true;
    accordionOpen = false;
    accordionToggle.setAttribute('aria-expanded', 'false');
    accordionPanel.dataset.open = 'false';
    accordionPanel.inert = true;
    return;
  }
  accordion.hidden = false;
  accordionToggle.setAttribute('aria-expanded', String(accordionOpen));
  accordionPanel.dataset.open = String(accordionOpen);
  accordionPanel.inert = !accordionOpen;
  if (accordionOpen) {
    accordionLabel.textContent = otherCount === 1 ? 'Ver menos (1 canción)' : `Ver menos (${otherCount} canciones)`;
  } else {
    accordionLabel.textContent = otherCount === 1 ? 'Ver 1 canción más' : `Ver más canciones (${otherCount})`;
  }
}

function renderStage(song, pinnedSong) {
  if (!song || !stage) {
    if (stage) stage.hidden = true;
    stagePlayer?.replaceChildren();
    stageRenderedEmbedKey = '';
    lastStageSongId = null;
    lastStagePinned = false;
    return;
  }
  const songChanged = Boolean(lastStageSongId && lastStageSongId !== song.id);
  const justPinned = Boolean(lastStageSongId && song.anclada && (!lastStagePinned || songChanged));
  activeSongId = song.id;
  stage.hidden = false;
  const titleText = songHeading(song);
  const embedKey = `${song.id}:${song.spotify.embedUrl}`;
  if (stageRenderedEmbedKey !== embedKey) {
    stagePlayer.replaceChildren(createSpotifyIframe(song.spotify, `Spotify: ${titleText}`));
    stageRenderedEmbedKey = embedKey;
  }
  stageMeta.textContent = `${senderLabel(song.de)} · ${formatDate(song.fecha, 'Sin fecha')}`;
  if (stageBadge) stageBadge.hidden = !song.anclada;
  stageTitle.textContent = titleText;
  stageDedication.textContent = `“${song.dedicatoria}”`;
  stageLink.href = song.spotify.canonicalUrl;

  if (stageBackPin) {
    stageBackPin.hidden = !(pinnedSong && pinnedSong.id !== song.id);
  }
  if (stagePinButton) {
    const pinLabel = song.anclada ? `Desanclar ${titleText}` : `Anclar ${titleText} como principal`;
    stagePinButton.dataset.pinned = String(Boolean(song.anclada));
    stagePinButton.setAttribute('aria-pressed', String(Boolean(song.anclada)));
    stagePinButton.setAttribute('aria-label', pinLabel);
    stagePinButton.title = pinLabel;
  }
  if (stageDeleteButton) {
    stageDeleteButton.hidden = !canDelete;
  }

  if (songChanged) animateStageInfo();
  if (justPinned) animateStageBadge();
  lastStageSongId = song.id;
  lastStagePinned = Boolean(song.anclada);
}

function renderSongs() {
  if (!list) return;
  const items = sortedSongs();
  list.replaceChildren();

  if (!items.length) {
    renderStage(null, null);
    updateAccordionState(0);
    setStatusMessage('Todavía no hay canciones dedicadas. Usa “Dedicar canción” para agregar la primera de Spotify.');
    return;
  }

  setStatusMessage('');
  const pinnedSong = items.find((item) => item.anclada) || null;
  const primarySong = pinnedSong || items[0];
  const activeSong = items.find((item) => item.id === activeSongId) || primarySong;
  renderStage(activeSong, pinnedSong);

  const otherSongs = items.filter((item) => item.id !== primarySong.id);
  updateAccordionState(otherSongs.length);

  otherSongs.forEach((song) => {
    const isPlaying = song.id === activeSong.id;
    const card = document.createElement('li');
    card.className = 'profile-song-card';
    card.dataset.songId = song.id;
    card.dataset.playing = String(isPlaying);

    const top = document.createElement('div');
    top.className = 'profile-song-card__top';
    const titleWrap = document.createElement('div');
    const heading = document.createElement('h4');
    heading.textContent = songHeading(song);
    const dateLine = document.createElement('p');
    dateLine.className = 'profile-song-card__date';
    dateLine.textContent = formatDate(song.fecha, 'Sin fecha');
    titleWrap.append(heading, dateLine);

    const pill = document.createElement('span');
    pill.className = 'profile-content-item__person';
    pill.textContent = senderLabel(song.de);
    top.append(titleWrap, pill);

    const dedication = document.createElement('p');
    dedication.className = 'profile-song-card__dedication';
    dedication.textContent = `“${song.dedicatoria}”`;

    const creator = document.createElement('span');
    creator.className = 'profile-song-card__creator';
    creator.textContent = `Guardado por ${formatCreatorMetadata(song.creadoPor, song.creadoEn)}`;

    const footer = document.createElement('div');
    footer.className = 'profile-song-card__footer';
    const playButton = document.createElement('button');
    playButton.type = 'button';
    playButton.className = 'profile-song-card__play';
    playButton.dataset.songAction = 'play';
    playButton.setAttribute('aria-current', String(isPlaying));
    const playIcon = document.createElement('span');
    playIcon.className = 'material-symbols-outlined';
    playIcon.setAttribute('aria-hidden', 'true');
    playIcon.textContent = isPlaying ? 'graphic_eq' : 'play_arrow';
    const playText = document.createElement('span');
    playText.textContent = isPlaying ? 'En el reproductor' : 'Reproducir';
    playButton.append(playIcon, playText);

    const actions = document.createElement('span');
    actions.className = 'profile-content-item__actions';
    actions.append(
      createActionButton('pin', `Anclar ${songHeading(song)} como principal`, 'push_pin', false),
      createActionButton('edit', `Editar ${songHeading(song)}`, 'edit')
    );
    if (canDelete) {
      actions.append(createActionButton('delete', `Eliminar ${songHeading(song)}`, 'delete'));
    }

    footer.append(playButton, actions);
    card.append(top, dedication, creator, footer);
    list.append(card);
  });
}

function updateLinkPreview() {
  if (!previewBox || !form) return;
  const parsed = parseSpotifyLink(form.elements.LinkSpotify.value);
  if (!parsed) {
    previewBox.replaceChildren();
    previewBox.hidden = true;
    return;
  }
  previewBox.replaceChildren(createSpotifyIframe(parsed, 'Vista previa de Spotify'));
  previewBox.hidden = false;
}

function openSongForm(record = null) {
  editingSongId = record?.id || null;
  form.reset();
  form.elements.LinkSpotify.value = record?.spotify?.canonicalUrl || '';
  form.elements.Titulo.value = record?.titulo || '';
  form.elements.De.value = record?.de || 'Ambos';
  form.elements.Fecha.value = record ? dateToInputValue(record.fecha) : todayLocalDate();
  form.elements.Dedicatoria.value = record?.dedicatoria || '';
  if (form.elements.Anclada) form.elements.Anclada.checked = Boolean(record?.anclada);
  formTitle.textContent = editingSongId ? 'Editar canción dedicada' : 'Nueva canción dedicada';
  saveButton.textContent = editingSongId ? 'Guardar cambios' : 'Guardar canción';
  setFeedback(formFeedback, '');
  updateLinkPreview();
  if (dialog && !dialog.open) dialog.showModal();
  form.elements.LinkSpotify.focus();
}

function closeSongForm() {
  editingSongId = null;
  if (dialog?.open) dialog.close();
  previewBox.replaceChildren();
  previewBox.hidden = true;
  setFeedback(formFeedback, '');
}

async function togglePinSong(song, triggerButton, scrollToStage = false) {
  if (!song) return;
  const nextPinned = !song.anclada;
  if (triggerButton) triggerButton.disabled = true;
  try {
    const batch = writeBatch(db);
    if (nextPinned) {
      songs.forEach((item) => {
        if (item.id !== song.id && item.anclada) {
          batch.update(doc(db, 'Canciones', item.id), { Anclada: false });
        }
      });
    }
    batch.update(doc(db, 'Canciones', song.id), { Anclada: nextPinned });
    await batch.commit();

    songs.forEach((item, id) => {
      if (id === song.id) {
        songs.set(id, { ...item, anclada: nextPinned });
      } else if (nextPinned && item.anclada) {
        songs.set(id, { ...item, anclada: false });
      }
    });
    if (nextPinned) activeSongId = song.id;
    setFeedback(sectionFeedback, '');
    renderSongs();
    showToast(nextPinned ? 'Canción anclada como principal.' : 'Canción desanclada.');
    if (nextPinned && scrollToStage) {
      stage?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
  } catch (error) {
    console.error('No se pudo actualizar el anclaje de la canción.', error);
    setFeedback(
      sectionFeedback,
      error.code === 'permission-denied'
        ? 'Publica las reglas actualizadas de firebase/firestore.rules para permitir anclar canciones.'
        : 'No pudimos actualizar la canción anclada. Inténtalo de nuevo.',
      true
    );
  } finally {
    if (triggerButton) triggerButton.disabled = false;
  }
}

async function deleteSong(song, triggerButton) {
  if (!song || !canDelete) return;
  const confirmed = await confirmDialog({
    title: '¿Eliminar esta canción?',
    description: `“${songHeading(song)}” y su dedicatoria se quitarán de Nuestra banda sonora.`,
    confirmLabel: 'Eliminar',
    cancelLabel: 'Conservar'
  });
  if (!confirmed) {
    triggerButton?.focus();
    return;
  }
  if (triggerButton) triggerButton.disabled = true;
  try {
    await deleteDoc(doc(db, 'Canciones', song.id));
    songs.delete(song.id);
    if (activeSongId === song.id) activeSongId = null;
    renderSongs();
    showToast('Canción eliminada.');
  } catch (error) {
    if (triggerButton) triggerButton.disabled = false;
    setFeedback(
      sectionFeedback,
      error.code === 'permission-denied'
        ? 'Tu cuenta no tiene permiso para eliminar esta canción.'
        : 'No pudimos eliminar la canción. Inténtalo de nuevo.',
      true
    );
  }
}

async function loadSongs() {
  if (!list) return;
  try {
    const user = await waitForAuthUser();
    if (!user) return;
    const [snapshot, roleState] = await Promise.all([getDocs(songsRef), getUserRole()]);
    canWrite = roleState.canWrite;
    canDelete = roleState.canDelete;
    if (openButton) openButton.hidden = !canWrite;
    songs.clear();
    snapshot.docs.forEach((document) => {
      const data = document.data();
      const spotify = parseSpotifyLink(data.LinkSpotify);
      if (!spotify) return;
      songs.set(document.id, {
        id: document.id,
        spotify,
        titulo: String(data.Titulo || '').trim(),
        dedicatoria: String(data.Dedicatoria || '').trim(),
        de: ['Ignacio', 'Brenda', 'Ambos'].includes(data.De) ? data.De : 'Ambos',
        fecha: data.Fecha || null,
        anclada: Boolean(data.Anclada),
        creadoPor: String(data.CreadoPor || ''),
        creadoEn: data.CreadoEn || null
      });
    });
    setFeedback(sectionFeedback, '');
    renderSongs();
  } catch (error) {
    console.warn('No se pudo cargar la colección Canciones.', error);
    renderStage(null, null);
    updateAccordionState(0);
    setStatusMessage(
      error.code === 'permission-denied'
        ? 'Aún falta publicar las reglas de la colección Canciones en Firebase.'
        : 'No pudimos cargar las canciones. Revisa tu conexión e inténtalo de nuevo.'
    );
    setFeedback(
      sectionFeedback,
      error.code === 'permission-denied'
        ? 'Publica las reglas actualizadas de firebase/firestore.rules para habilitar la colección Canciones.'
        : 'No pudimos cargar la banda sonora. Inténtalo de nuevo.',
      true
    );
  }
}

openButton?.addEventListener('click', () => openSongForm());
document.querySelectorAll('#profile-song-close, #profile-song-cancel').forEach((button) => {
  button.addEventListener('click', closeSongForm);
});
dialog?.addEventListener('click', (event) => {
  if (event.target === dialog) closeSongForm();
});
dialog?.addEventListener('close', () => {
  editingSongId = null;
  previewBox.replaceChildren();
  previewBox.hidden = true;
  setFeedback(formFeedback, '');
});
form?.elements.LinkSpotify.addEventListener('input', updateLinkPreview);

accordionToggle?.addEventListener('click', () => {
  accordionOpen = !accordionOpen;
  const otherCount = Math.max(0, songs.size - 1);
  updateAccordionState(otherCount);
});

stageBackPin?.addEventListener('click', () => {
  const pinnedSong = sortedSongs().find((item) => item.anclada);
  if (!pinnedSong) return;
  activeSongId = pinnedSong.id;
  renderSongs();
});

stageActions?.addEventListener('click', async (event) => {
  const button = event.target.closest('[data-stage-action]');
  if (!button) return;
  const song = songs.get(activeSongId);
  if (!song) return;

  const action = button.dataset.stageAction;
  if (action === 'pin') {
    await togglePinSong(song, button, false);
    return;
  }
  if (action === 'edit') {
    openSongForm(song);
    return;
  }
  if (action === 'delete') {
    await deleteSong(song, button);
  }
});

list?.addEventListener('click', async (event) => {
  const button = event.target.closest('[data-song-action]');
  if (!button) return;
  const card = button.closest('.profile-song-card');
  const song = songs.get(card?.dataset.songId);
  if (!song) return;

  const action = button.dataset.songAction;
  if (action === 'play') {
    activeSongId = song.id;
    renderSongs();
    stage?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    return;
  }

  if (action === 'pin') {
    await togglePinSong(song, button, true);
    return;
  }

  if (action === 'edit') {
    openSongForm(song);
    return;
  }

  if (action === 'delete') {
    await deleteSong(song, button);
  }
});

form?.addEventListener('submit', async (event) => {
  event.preventDefault();
  if (!form.reportValidity()) return;
  const user = auth.currentUser;
  if (!user?.email) {
    setFeedback(formFeedback, 'Tu sesión no está activa. Inicia sesión otra vez para guardar.', true);
    return;
  }

  const parsed = parseSpotifyLink(form.elements.LinkSpotify.value);
  if (!parsed) {
    setFeedback(formFeedback, 'Ese enlace no parece de Spotify. Pega un link de canción, álbum o playlist de open.spotify.com.', true);
    form.elements.LinkSpotify.focus();
    return;
  }

  const parsedDate = parseLocalDate(form.elements.Fecha.value);
  if (!parsedDate) {
    setFeedback(formFeedback, 'Elige una fecha válida para la dedicatoria.', true);
    form.elements.Fecha.focus();
    return;
  }

  const titulo = form.elements.Titulo.value.trim();
  const dedicatoria = form.elements.Dedicatoria.value.trim();
  const de = form.elements.De.value;
  const anclada = Boolean(form.elements.Anclada?.checked);

  const payload = {
    LinkSpotify: parsed.canonicalUrl,
    Dedicatoria: dedicatoria,
    De: de,
    Fecha: Timestamp.fromDate(parsedDate)
  };
  if (titulo) payload.Titulo = titulo;

  saveButton.disabled = true;
  setFeedback(formFeedback, editingSongId ? 'Guardando cambios…' : 'Guardando canción…');
  try {
    const wrappedDate = { toDate: () => parsedDate, toMillis: () => parsedDate.getTime() };
    if (editingSongId) {
      const prior = songs.get(editingSongId);
      const updatePayload = { ...payload };
      if (!titulo && prior?.titulo) updatePayload.Titulo = '';
      if (anclada) {
        updatePayload.Anclada = true;
      } else if (prior?.anclada) {
        updatePayload.Anclada = false;
      }

      if (anclada) {
        const batch = writeBatch(db);
        songs.forEach((item) => {
          if (item.id !== editingSongId && item.anclada) {
            batch.update(doc(db, 'Canciones', item.id), { Anclada: false });
          }
        });
        batch.update(doc(db, 'Canciones', editingSongId), updatePayload);
        await batch.commit();
        songs.forEach((item, id) => {
          if (id !== editingSongId && item.anclada) {
            songs.set(id, { ...item, anclada: false });
          }
        });
      } else {
        await updateDoc(doc(db, 'Canciones', editingSongId), updatePayload);
      }

      songs.set(editingSongId, {
        ...prior,
        spotify: parsed,
        titulo,
        dedicatoria,
        de,
        fecha: wrappedDate,
        anclada
      });
      activeSongId = editingSongId;
      showToast(anclada ? 'Canción actualizada y anclada.' : 'Canción actualizada.');
    } else {
      let newId;
      if (anclada) {
        const newRef = doc(songsRef);
        const batch = writeBatch(db);
        songs.forEach((item) => {
          if (item.anclada) {
            batch.update(doc(db, 'Canciones', item.id), { Anclada: false });
          }
        });
        batch.set(newRef, {
          ...payload,
          Anclada: true,
          CreadoPor: user.email,
          CreadoEn: serverTimestamp()
        });
        await batch.commit();
        newId = newRef.id;
        songs.forEach((item, id) => {
          if (item.anclada) {
            songs.set(id, { ...item, anclada: false });
          }
        });
      } else {
        const reference = await addDoc(songsRef, {
          ...payload,
          CreadoPor: user.email,
          CreadoEn: serverTimestamp()
        });
        newId = reference.id;
      }
      songs.set(newId, {
        id: newId,
        spotify: parsed,
        titulo,
        dedicatoria,
        de,
        fecha: wrappedDate,
        anclada,
        creadoPor: user.email,
        creadoEn: new Date()
      });
      activeSongId = newId;
      showToast(anclada ? 'Canción agregada y anclada como principal.' : 'Canción agregada a Nuestra banda sonora.');
    }
    closeSongForm();
    setFeedback(sectionFeedback, '');
    renderSongs();
  } catch (error) {
    console.error('No se pudo guardar la canción en Canciones.', error);
    setFeedback(
      formFeedback,
      error.code === 'permission-denied'
        ? 'Firestore rechazó el registro. Publica las reglas actualizadas de firebase/firestore.rules e inténtalo de nuevo.'
        : 'No pudimos guardar la canción. Revisa tu conexión e inténtalo de nuevo.',
      true
    );
  } finally {
    saveButton.disabled = false;
  }
});

loadSongs();
