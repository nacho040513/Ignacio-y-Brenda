import { waitForAuthUser } from './firebase-client.js?v=20261201';
import { getAlbumDocuments, getTimelineDocuments } from './firestore-collections.js?v=20261201v3';
import { formatDate } from './firestore-fields.js?v=20261201';
import { resolveAssetPath } from './dom-utils.js?v=20261201c';
import { isVideoMedia, resolveMediaUrl } from './media-storage.js?v=20261201v3';

const section = document.getElementById('home-memory-spotlight');
const card = document.getElementById('home-spotlight-card');
const shuffleButton = document.getElementById('home-spotlight-shuffle');
const dialog = document.getElementById('home-spotlight-dialog');
const dialogCard = document.getElementById('home-spotlight-dialog-card');
const dialogClose = document.getElementById('home-spotlight-dialog-close');
const dialogShuffle = document.getElementById('home-spotlight-dialog-shuffle');
const dialogLink = document.getElementById('home-spotlight-dialog-link');

const MOBILE_QUERY = '(max-width: 700px)';
const POPUP_SEEN_KEY = 'home-spotlight-popup-seen';
const INTERNAL_NON_LOGIN_PAGES = /\/pages\/(timeline|lugares|album|blogcito|futuro|perfiles|adviento|ingresos)\.html/i;
const RAW_FILENAME_TITLE_RE = /^([0-9a-f]{6,}[\s_-]+[0-9a-f0-9\s_-]{6,}|(img|dsc|vid|mov|pxl|wa)[\s_-]*\d[\w\s-]*)$/i;

let memories = [];
let currentIndex = -1;
let renderToken = 0;
const brokenMediaKeys = new Set();
const verifiedMediaUrls = new Set();
const cardAnimations = new WeakMap();
const shuffleAnimations = new WeakMap();
const prefersReducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

function normalizeAlbumPath(rawPath) {
  const value = String(rawPath || '').trim();
  if (!value) return '';
  if (/^(https?:)?\/\//i.test(value) || value.startsWith('/')) return value;
  const cleaned = value.replace(/^\.?\/*/, '').replace(/^assets\//i, '');
  if (!cleaned.includes('/')) return `img/Albun/${cleaned}`;
  if (/^albun\//i.test(cleaned)) return `img/Albun/${cleaned.slice(6)}`;
  if (/^img\/albun\//i.test(cleaned)) return `img/Albun/${cleaned.slice(10)}`;
  if (/^img\/viajes\//i.test(cleaned)) return `img/Viajes/${cleaned.slice(11)}`;
  if (/^img\/videos\//i.test(cleaned)) return `img/Videos/${cleaned.slice(11)}`;
  return cleaned;
}

function formatSpotlightTitle(rawTitle, fallback) {
  const clean = String(rawTitle || '').trim();
  if (!clean || RAW_FILENAME_TITLE_RE.test(clean)) {
    return fallback || 'Recuerdo especial';
  }
  return clean;
}

function probeImageUrl(url) {
  if (!url) return Promise.resolve(false);
  if (verifiedMediaUrls.has(url)) return Promise.resolve(true);
  return new Promise((resolve) => {
    const img = new Image();
    img.decoding = 'async';
    const done = (ok) => {
      if (ok) verifiedMediaUrls.add(url);
      resolve(ok);
    };
    img.addEventListener('load', () => done(true), { once: true });
    img.addEventListener('error', () => done(false), { once: true });
    img.src = url;
  });
}

function animateElementSwap(element) {
  if (!element || typeof element.animate !== 'function') return;
  cardAnimations.get(element)?.cancel();
  if (prefersReducedMotion()) {
    cardAnimations.set(
      element,
      element.animate([{ opacity: 0.25 }, { opacity: 1 }], { duration: 160, easing: 'ease-out' })
    );
    return;
  }
  cardAnimations.set(
    element,
    element.animate(
      [
        { opacity: 0, transform: 'translateY(6px) scale(0.985)' },
        { opacity: 1, transform: 'translateY(0) scale(1)' }
      ],
      { duration: 220, easing: 'cubic-bezier(0.23, 1, 0.32, 1)' }
    )
  );
}

function animateShuffleIcon(button) {
  const icon = button?.querySelector('.material-symbols-outlined');
  if (!icon || prefersReducedMotion() || typeof icon.animate !== 'function') return;
  shuffleAnimations.get(icon)?.cancel();
  shuffleAnimations.set(
    icon,
    icon.animate([{ transform: 'rotate(0deg)' }, { transform: 'rotate(180deg)' }], {
      duration: 200,
      easing: 'cubic-bezier(0.23, 1, 0.32, 1)'
    })
  );
}

function shouldAutoOpenMobilePopup() {
  if (!dialog || !window.matchMedia(MOBILE_QUERY).matches) return false;
  const navEntry = performance.getEntriesByType?.('navigation')?.[0];
  if (navEntry?.type === 'reload') return true;
  const alreadySeen = sessionStorage.getItem(POPUP_SEEN_KEY) === '1';
  if (!alreadySeen) return true;
  const referrer = document.referrer || '';
  if (INTERNAL_NON_LOGIN_PAGES.test(referrer)) return false;
  return true;
}

function buildMemoryMedia(item, resolvedSource, { onMediaError } = {}) {
  if (!resolvedSource) return null;
  const mediaWrap = document.createElement('div');
  mediaWrap.className = 'home-spotlight__media';
  const isVideo = isVideoMedia(item.mediaPath) || isVideoMedia(resolvedSource);
  const media = document.createElement(isVideo ? 'video' : 'img');
  if (media instanceof HTMLVideoElement) {
    media.muted = true;
    media.playsInline = true;
    media.controls = true;
    media.preload = 'metadata';
    media.src = resolvedSource.includes('#') ? resolvedSource : `${resolvedSource}#t=0.001`;
    media.addEventListener('error', () => {
      if (item.mediaPath) brokenMediaKeys.add(item.mediaPath);
      if (typeof onMediaError === 'function') onMediaError();
      else mediaWrap.remove();
    }, { once: true });
    mediaWrap.append(media);
  } else {
    media.alt = item.title;
    media.loading = 'eager';
    media.decoding = 'async';
    media.src = resolvedSource;
    media.addEventListener('error', () => {
      if (item.mediaPath) brokenMediaKeys.add(item.mediaPath);
      if (typeof onMediaError === 'function') onMediaError();
      else mediaWrap.remove();
    }, { once: true });
    const mediaLink = document.createElement('a');
    mediaLink.className = 'home-spotlight__media-link';
    mediaLink.href = item.href;
    mediaLink.setAttribute('aria-label', `${item.linkLabel}: ${item.title}`);
    mediaLink.append(media);
    mediaWrap.append(mediaLink);
  }
  return mediaWrap;
}

function populateContainer(container, item, resolvedSource, { includeInlineLink = true, onMediaError } = {}) {
  if (!container) return;
  container.replaceChildren();
  const mediaWrap = buildMemoryMedia(item, resolvedSource, { onMediaError });
  if (mediaWrap) container.append(mediaWrap);
  container.classList.toggle('home-spotlight__card--has-media', Boolean(mediaWrap));

  const body = document.createElement('div');
  body.className = 'home-spotlight__body';

  const meta = document.createElement('p');
  meta.className = 'home-spotlight__meta';
  meta.textContent = [item.sourceLabel, item.dateLabel, item.place].filter(Boolean).join(' · ');

  const heading = document.createElement('h3');
  heading.textContent = item.title;
  body.append(meta, heading);

  if (item.description) {
    const quote = document.createElement('p');
    quote.className = 'home-spotlight__quote';
    quote.textContent = `“${item.description}”`;
    body.append(quote);
  }

  if (includeInlineLink) {
    const link = document.createElement('a');
    link.className = 'home-spotlight__link';
    link.href = item.href;
    link.textContent = item.linkLabel;
    body.append(link);
  }

  container.append(body);
}

async function resolveItemMedia(item) {
  if (!item?.mediaPath) return '';
  return resolveMediaUrl(item.mediaPath).catch(() => resolveAssetPath(item.mediaPath));
}

function getCandidateOrder(preferredIndex) {
  const validIndices = [];
  for (let i = 0; i < memories.length; i += 1) {
    if (!memories[i].mediaPath || !brokenMediaKeys.has(memories[i].mediaPath)) {
      validIndices.push(i);
    }
  }
  const pool = validIndices.length ? validIndices : memories.map((_, i) => i);
  const ordered = [];
  if (Number.isInteger(preferredIndex) && pool.includes(preferredIndex)) {
    ordered.push(preferredIndex);
  }
  const rest = pool.filter((idx) => idx !== preferredIndex && idx !== currentIndex);
  for (let i = rest.length - 1; i > 0; i -= 1) {
    const swap = Math.floor(Math.random() * (i + 1));
    [rest[i], rest[swap]] = [rest[swap], rest[i]];
  }
  ordered.push(...rest);
  if (pool.includes(currentIndex) && !ordered.includes(currentIndex)) {
    ordered.push(currentIndex);
  }
  return ordered;
}

async function renderMemory(preferredIndex, { animateInline = true, animateDialog = false } = {}) {
  if (!memories.length || !card) return;
  const token = ++renderToken;
  const order = getCandidateOrder(preferredIndex);

  let chosenIndex = order[0];
  let chosenSource = '';
  const isLocalDev = /^(localhost|127\.0\.0\.1)$/i.test(window.location.hostname);
  const maxProbes = isLocalDev ? order.length : Math.min(order.length, 20);

  for (let attempt = 0; attempt < maxProbes; attempt += 1) {
    const idx = order[attempt];
    const candidate = memories[idx];
    const resolved = await resolveItemMedia(candidate);
    if (token !== renderToken) return;
    if (!candidate.mediaPath) {
      chosenIndex = idx;
      chosenSource = '';
      break;
    }
    if (isVideoMedia(candidate.mediaPath) || isVideoMedia(resolved)) {
      chosenIndex = idx;
      chosenSource = resolved;
      break;
    }
    const ok = await probeImageUrl(resolved);
    if (token !== renderToken) return;
    if (ok) {
      chosenIndex = idx;
      chosenSource = resolved;
      break;
    }
    brokenMediaKeys.add(candidate.mediaPath);
  }

  const item = memories[chosenIndex];
  if (!item) return;
  currentIndex = chosenIndex;

  let retried = false;
  const retryNext = () => {
    if (retried || token !== renderToken) return;
    retried = true;
    const remaining = memories.some((entry) => entry.mediaPath && !brokenMediaKeys.has(entry.mediaPath));
    if (remaining) {
      renderMemory(pickNextIndex(), { animateInline, animateDialog });
    }
  };

  populateContainer(card, item, chosenSource, { includeInlineLink: true, onMediaError: retryNext });
  if (animateInline) animateElementSwap(card);

  if (dialogCard) {
    populateContainer(dialogCard, item, chosenSource, { includeInlineLink: false, onMediaError: retryNext });
    if (animateDialog) animateElementSwap(dialogCard);
  }
  if (dialogLink) {
    dialogLink.href = item.href;
    dialogLink.textContent = item.linkLabel;
  }
}

function pickNextIndex() {
  const candidates = [];
  for (let i = 0; i < memories.length; i += 1) {
    if (i !== currentIndex && (!memories[i].mediaPath || !brokenMediaKeys.has(memories[i].mediaPath))) {
      candidates.push(i);
    }
  }
  if (!candidates.length) return currentIndex >= 0 ? currentIndex : 0;
  return candidates[Math.floor(Math.random() * candidates.length)];
}

function closeSpotlightDialog() {
  dialogCard?.querySelectorAll('video').forEach((video) => video.pause());
  if (dialog?.open) dialog.close();
}

shuffleButton?.addEventListener('click', () => {
  if (!memories.length) return;
  animateShuffleIcon(shuffleButton);
  renderMemory(pickNextIndex(), { animateInline: true, animateDialog: false });
});

dialogShuffle?.addEventListener('click', () => {
  if (!memories.length) return;
  animateShuffleIcon(dialogShuffle);
  renderMemory(pickNextIndex(), { animateInline: false, animateDialog: true });
});

dialogClose?.addEventListener('click', closeSpotlightDialog);
dialog?.addEventListener('click', (event) => {
  if (event.target === dialog) closeSpotlightDialog();
});
dialog?.addEventListener('close', () => {
  dialogCard?.querySelectorAll('video').forEach((video) => video.pause());
});

async function loadSpotlight() {
  if (!section || !card) return;
  try {
    const user = await waitForAuthUser();
    if (!user) return;

    const [albumDocs, timelineDocs] = await Promise.all([
      getAlbumDocuments().catch(() => []),
      getTimelineDocuments().catch(() => [])
    ]);

    const albumItems = albumDocs
      .map((doc) => {
        const mediaPath = normalizeAlbumPath(doc.rutaImagen);
        if (!mediaPath) return null;
        return {
          title: formatSpotlightTitle(doc.titulo, doc.lugar || doc.categoria || 'Recuerdo del álbum'),
          description: doc.descripcion || '',
          place: doc.lugar || '',
          dateLabel: formatDate(doc.fecha, ''),
          mediaPath,
          sourceLabel: 'Del álbum',
          href: doc.idUbicaciones ? `album.html?ubicacion=${encodeURIComponent(doc.idUbicaciones)}` : 'album.html',
          linkLabel: 'Abrir en el álbum'
        };
      })
      .filter(Boolean);

    const timelineItems = timelineDocs
      .filter((doc) => doc.titulo || doc.descripcion)
      .map((doc) => ({
        title: formatSpotlightTitle(doc.titulo, 'Momento especial'),
        description: doc.descripcion || '',
        place: doc.lugar || '',
        dateLabel: formatDate(doc.fecha, ''),
        mediaPath: normalizeAlbumPath(doc.rutaImagen || ''),
        sourceLabel: 'De nuestra historia',
        href: 'timeline.html',
        linkLabel: 'Ver en la línea de tiempo'
      }));

    const mediaMemories = [...albumItems, ...timelineItems.filter((item) => item.mediaPath)];
    memories = mediaMemories.length ? mediaMemories : timelineItems;
    if (!memories.length) return;

    const multiple = memories.length > 1;
    if (shuffleButton) shuffleButton.hidden = !multiple;
    if (dialogShuffle) dialogShuffle.hidden = !multiple;
    section.hidden = false;

    await renderMemory(Math.floor(Math.random() * memories.length), {
      animateInline: true,
      animateDialog: false
    });

    if (shouldAutoOpenMobilePopup() && !dialog.open) {
      sessionStorage.setItem(POPUP_SEEN_KEY, '1');
      dialog.showModal();
    }
  } catch (error) {
    console.warn('No se pudo cargar el recuerdo al azar en Inicio.', error);
  }
}

loadSpotlight();
