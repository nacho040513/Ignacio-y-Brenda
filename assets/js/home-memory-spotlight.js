import { getAlbumDocuments, getTimelineDocuments } from './firestore-collections.js?v=20261201';
import { formatDate } from './firestore-fields.js?v=20261201';
import { resolveAssetPath } from './dom-utils.js?v=20261201';
import { isVideoMedia, resolveMediaUrl } from './media-storage.js?v=20261201';

const section = document.getElementById('home-memory-spotlight');
const card = document.getElementById('home-spotlight-card');
const shuffleButton = document.getElementById('home-spotlight-shuffle');

let memories = [];
let currentIndex = -1;

async function renderMemory(index) {
  const item = memories[index];
  if (!item || !card) return;
  currentIndex = index;

  card.replaceChildren();

  if (item.mediaPath) {
    const mediaWrap = document.createElement('div');
    mediaWrap.className = 'home-spotlight__media';
    const source = await resolveMediaUrl(item.mediaPath).catch(() => resolveAssetPath(item.mediaPath));
    if (source) {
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
      media.src = source;
      media.addEventListener('error', () => mediaWrap.remove(), { once: true });
      mediaWrap.append(media);
      card.append(mediaWrap);
    }
  }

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

  const link = document.createElement('a');
  link.className = 'home-spotlight__link';
  link.href = item.href;
  link.textContent = item.linkLabel;
  body.append(link);

  card.append(body);
}

function pickNextIndex() {
  if (memories.length <= 1) return 0;
  let next = currentIndex;
  while (next === currentIndex) {
    next = Math.floor(Math.random() * memories.length);
  }
  return next;
}

shuffleButton?.addEventListener('click', () => {
  if (!memories.length) return;
  renderMemory(pickNextIndex());
});

async function loadSpotlight() {
  if (!section || !card) return;
  try {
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

    if (shuffleButton) shuffleButton.hidden = memories.length <= 1;
    section.hidden = false;
    await renderMemory(Math.floor(Math.random() * memories.length));
  } catch (error) {
    console.warn('No se pudo cargar el recuerdo al azar en Inicio.', error);
  }
}

loadSpotlight();
