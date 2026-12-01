import { waitForAuthUser } from './firebase-client.js?v=20261201';
import { getAlbumDocuments, getTimelineDocuments } from './firestore-collections.js?v=20261201';
import { formatDate } from './firestore-fields.js?v=20261201';
import { resolveAssetPath } from './dom-utils.js?v=20261201';
import { isVideoMedia, resolveMediaUrl } from './media-storage.js?v=20261201';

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
const INTERNAL_NON_LOGIN_PAGES = /\/pages\/(timeline|lugares|album|blogcito|futuro|perfiles)\.html/i;

let memories = [];
let currentIndex = -1;
const cardAnimations = new WeakMap();
const shuffleAnimations = new WeakMap();
const prefersReducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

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

function buildMemoryMedia(item, resolvedSource) {
  if (!resolvedSource) return null;
  const mediaWrap = document.createElement('div');
  mediaWrap.className = 'home-spotlight__media';
  const media = document.createElement(isVideoMedia(item.mediaPath) ? 'video' : 'img');
  if (media instanceof HTMLVideoElement) {
    media.muted = true;
    media.playsInline = true;
    media.controls = true;
    media.preload = 'metadata';
  } else {
    media.alt = item.title;
    media.loading = 'lazy';
    media.decoding = 'async';
  }
  media.src = resolvedSource;
  media.addEventListener('error', () => mediaWrap.remove(), { once: true });
  mediaWrap.append(media);
  return mediaWrap;
}

function populateContainer(container, item, resolvedSource, { includeInlineLink = true } = {}) {
  if (!container) return;
  container.replaceChildren();
  const mediaWrap = buildMemoryMedia(item, resolvedSource);
  if (mediaWrap) container.append(mediaWrap);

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

async function renderMemory(index, { animateInline = true, animateDialog = false } = {}) {
  const item = memories[index];
  if (!item || !card) return;
  currentIndex = index;

  let resolvedSource = '';
  if (item.mediaPath) {
    resolvedSource = await resolveMediaUrl(item.mediaPath).catch(() => resolveAssetPath(item.mediaPath));
  }

  populateContainer(card, item, resolvedSource, { includeInlineLink: true });
  if (animateInline) animateElementSwap(card);

  if (dialogCard) {
    populateContainer(dialogCard, item, resolvedSource, { includeInlineLink: false });
    if (animateDialog) animateElementSwap(dialogCard);
  }
  if (dialogLink) {
    dialogLink.href = item.href;
    dialogLink.textContent = item.linkLabel;
  }
}

function pickNextIndex() {
  if (memories.length <= 1) return 0;
  let next = currentIndex;
  while (next === currentIndex) {
    next = Math.floor(Math.random() * memories.length);
  }
  return next;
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
      .filter((doc) => doc.rutaImagen)
      .map((doc) => ({
        title: doc.titulo || doc.categoria || 'Recuerdo del álbum',
        description: doc.descripcion || '',
        place: doc.lugar || '',
        dateLabel: formatDate(doc.fecha, ''),
        mediaPath: doc.rutaImagen,
        sourceLabel: 'Del álbum',
        href: doc.idUbicaciones ? `album.html?ubicacion=${encodeURIComponent(doc.idUbicaciones)}` : 'album.html',
        linkLabel: 'Abrir en el álbum'
      }));

    const timelineItems = timelineDocs
      .filter((doc) => doc.titulo || doc.descripcion)
      .map((doc) => ({
        title: doc.titulo || 'Momento especial',
        description: doc.descripcion || '',
        place: doc.lugar || '',
        dateLabel: formatDate(doc.fecha, ''),
        mediaPath: doc.rutaImagen || '',
        sourceLabel: 'De nuestra historia',
        href: 'timeline.html',
        linkLabel: 'Ver en la línea de tiempo'
      }));

    memories = [...albumItems, ...timelineItems];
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
