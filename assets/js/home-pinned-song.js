import { db, waitForAuthUser } from './firebase-client.js?v=20261201';
import { collection, getDocs, query, where } from 'https://www.gstatic.com/firebasejs/13.1.0/firebase-firestore.js';
import { formatDate } from './firestore-fields.js?v=20261201';

const section = document.getElementById('home-pinned-song');
const metaEl = document.getElementById('home-pinned-song-meta');
const playerEl = document.getElementById('home-pinned-song-player');
const titleEl = document.getElementById('home-pinned-song-title');
const dedicationEl = document.getElementById('home-pinned-song-dedication');
const externalEl = document.getElementById('home-pinned-song-external');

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

function timestampMs(value) {
  if (typeof value?.toMillis === 'function') return value.toMillis();
  if (typeof value?.toDate === 'function') return value.toDate().getTime();
  if (value instanceof Date) return value.getTime();
  return 0;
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

async function loadPinnedSong() {
  if (!section || !playerEl) return;
  try {
    const user = await waitForAuthUser();
    if (!user) return;

    const pinnedQuery = query(collection(db, 'Canciones'), where('Anclada', '==', true));
    const snapshot = await getDocs(pinnedQuery);
    const pinnedSongs = snapshot.docs
      .map((document) => {
        const data = document.data();
        const spotify = parseSpotifyLink(data.LinkSpotify);
        if (!spotify) return null;
        return {
          id: document.id,
          spotify,
          titulo: String(data.Titulo || '').trim(),
          dedicatoria: String(data.Dedicatoria || '').trim(),
          de: ['Ignacio', 'Brenda', 'Ambos'].includes(data.De) ? data.De : 'Ambos',
          fecha: data.Fecha || null,
          creadoEn: data.CreadoEn || null
        };
      })
      .filter(Boolean)
      .sort((a, b) => timestampMs(b.fecha) - timestampMs(a.fecha) || timestampMs(b.creadoEn) - timestampMs(a.creadoEn));

    const song = pinnedSongs[0];
    if (!song) {
      section.hidden = true;
      return;
    }

    const titleText = songHeading(song);
    const iframe = document.createElement('iframe');
    iframe.src = song.spotify.embedUrl;
    iframe.height = song.spotify.type === 'track' ? '152' : '352';
    iframe.title = `Spotify: ${titleText}`;
    iframe.allow = 'autoplay; clipboard-write; encrypted-media; fullscreen; picture-in-picture';
    iframe.loading = 'lazy';

    playerEl.replaceChildren(iframe);
    if (metaEl) metaEl.textContent = `${senderLabel(song.de)} · ${formatDate(song.fecha, 'Sin fecha')}`;
    if (titleEl) titleEl.textContent = titleText;
    if (dedicationEl) {
      dedicationEl.textContent = song.dedicatoria ? `“${song.dedicatoria}”` : '';
      dedicationEl.hidden = !song.dedicatoria;
    }
    if (externalEl) externalEl.href = song.spotify.canonicalUrl;
    section.hidden = false;
  } catch (error) {
    console.warn('No se pudo cargar la canción anclada en Inicio.', error);
    section.hidden = true;
  }
}

loadPinnedSong();
