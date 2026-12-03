import { db } from './firebase-client.js?v=20261201';
import { addDoc, collection, doc, serverTimestamp, updateDoc } from 'https://www.gstatic.com/firebasejs/13.1.0/firebase-firestore.js';

export const INACTIVITY_LIMIT_MS = 15 * 60 * 1000;
export const INACTIVITY_WARNING_MS = 60 * 1000;
const HEARTBEAT_INTERVAL_MS = 45 * 1000;
const ACTIVITY_THROTTLE_MS = 5 * 1000;
const MAX_STORED_PAGES = 50;
const SESSION_STORAGE_KEY = 'p9f_active_session_v1';
const LAST_ACTIVITY_KEY = 'p9f_last_activity_v1';

export const PAGE_LABELS = {
  'inicio.html': 'Inicio',
  'timeline.html': 'Timeline',
  'lugares.html': 'Lugares',
  'album.html': 'Álbum',
  'blogcito.html': 'Blogcito',
  'futuro.html': 'Futuro',
  'adviento.html': 'Adviento',
  'perfiles.html': 'Nosotros',
  'ingresos.html': 'Ingresos'
};

export function getPageLabelFromFile(filename) {
  const key = String(filename || '').trim().toLowerCase();
  return PAGE_LABELS[key] || (key ? key.replace(/\.html$/i, '') : 'Inicio');
}

function readStorageJson(key) {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

function writeStorageJson(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Ignora restricciones de almacenamiento privado.
  }
}

function removeStorageKey(key) {
  try {
    localStorage.removeItem(key);
  } catch {
    // Ignora errores de limpieza.
  }
}

export function clearStoredSession() {
  removeStorageKey(SESSION_STORAGE_KEY);
  removeStorageKey(LAST_ACTIVITY_KEY);
}

function readLastActivityFor(uid) {
  const record = readStorageJson(LAST_ACTIVITY_KEY);
  if (!record || record.uid !== uid || !Number.isFinite(Number(record.at))) return null;
  return Number(record.at);
}

export function touchActivity(uid, timestamp = Date.now()) {
  if (!uid) return timestamp;
  writeStorageJson(LAST_ACTIVITY_KEY, { uid, at: timestamp });
  return timestamp;
}

export function hasExpiredByInactivity(user) {
  if (!user?.uid) return false;
  const lastAt = readLastActivityFor(user.uid);
  if (lastAt === null) return false;
  return (Date.now() - lastAt) >= INACTIVITY_LIMIT_MS;
}

async function getPublicIp() {
  const controller = new AbortController();
  const timeout = window.setTimeout(() => controller.abort(), 3000);
  try {
    const response = await fetch('https://api.ipify.org?format=json', {
      cache: 'no-store',
      headers: { Accept: 'application/json' },
      signal: controller.signal
    });
    if (!response.ok) throw new Error(`IP lookup returned ${response.status}`);
    const result = await response.json();
    return typeof result.ip === 'string' ? result.ip : 'No disponible';
  } catch (error) {
    console.warn('No se pudo consultar la IP pública del acceso.', error);
    return 'No disponible';
  } finally {
    window.clearTimeout(timeout);
  }
}

function getDeviceDetails() {
  const userAgent = navigator.userAgent || 'No disponible';
  const isTablet = /iPad|Tablet|PlayBook|Silk/i.test(userAgent)
    || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const tipo = isTablet ? 'tableta' : /Mobi|Android|iPhone|iPod/i.test(userAgent) ? 'móvil' : 'escritorio';
  const plataforma = navigator.userAgentData?.platform || navigator.platform || 'No disponible';
  const navegador = /Edg\//.test(userAgent) ? 'Microsoft Edge'
    : /OPR\//.test(userAgent) ? 'Opera'
      : /Firefox\//.test(userAgent) ? 'Firefox'
        : /Chrome\//.test(userAgent) ? 'Chrome'
          : /Safari\//.test(userAgent) ? 'Safari'
            : 'Otro';

  return { tipo, plataforma, navegador, userAgent };
}

function computeDurationSeconds(session, endMs = Date.now()) {
  const startMs = Number(session?.startedAtMs) || endMs;
  const seconds = Math.round((endMs - startMs) / 1000);
  return Math.max(0, Math.min(86400, seconds));
}

export async function recordLoginAccess(user, initialPage = '') {
  if (!user?.uid) return null;
  const ip = await getPublicIp();
  const now = Date.now();
  const initialPages = initialPage ? [initialPage] : [];
  const basePayload = {
    uid: user.uid,
    usuario: user.displayName || user.email || 'Usuario sin correo',
    correo: user.email || '',
    fecha: serverTimestamp(),
    dispositivo: getDeviceDetails(),
    ip
  };
  const enrichedPayload = {
    ...basePayload,
    duracionSegundos: 0,
    paginasVisitadas: initialPages,
    totalPaginasVisitadas: initialPages.length,
    ultimaPagina: initialPage || '',
    ultimaActividad: serverTimestamp(),
    estadoSesion: 'activa',
    cerradoEn: null
  };

  let reference;
  try {
    reference = await addDoc(collection(db, 'Ingresos'), enrichedPayload);
  } catch (error) {
    if (error?.code === 'permission-denied') {
      reference = await addDoc(collection(db, 'Ingresos'), basePayload);
    } else {
      throw error;
    }
  }

  writeStorageJson(SESSION_STORAGE_KEY, {
    docId: reference.id,
    uid: user.uid,
    startedAtMs: now,
    pages: initialPages,
    totalVisits: initialPages.length,
    lastPage: initialPage || ''
  });
  touchActivity(user.uid, now);
  return reference.id;
}

let activeHeartbeatTimer = 0;
let sessionUpdatePermissionWarned = false;
let trackingListenersAttached = false;

async function syncStoredSession(reason = 'activa', { includeClosedAt = false } = {}) {
  const session = readStorageJson(SESSION_STORAGE_KEY);
  if (!session?.docId) return;
  const now = Date.now();
  const durationSeconds = computeDurationSeconds(session, now);
  const pages = Array.isArray(session.pages) ? session.pages.slice(0, MAX_STORED_PAGES) : [];
  const totalVisits = Math.max(pages.length, Math.min(500, Number(session.totalVisits) || pages.length));
  const payload = {
    duracionSegundos: durationSeconds,
    paginasVisitadas: pages,
    totalPaginasVisitadas: totalVisits,
    ultimaPagina: String(session.lastPage || '').slice(0, 60),
    ultimaActividad: serverTimestamp(),
    estadoSesion: reason
  };
  if (includeClosedAt) {
    payload.cerradoEn = serverTimestamp();
  }
  try {
    await updateDoc(doc(db, 'Ingresos', session.docId), payload);
  } catch (error) {
    if (error?.code === 'permission-denied') {
      if (!sessionUpdatePermissionWarned) {
        sessionUpdatePermissionWarned = true;
        console.warn('Publica firebase/firestore.rules para guardar duración y páginas visitadas en Ingresos.');
      }
      return;
    }
    console.warn('No se pudieron actualizar las métricas de sesión en Ingresos.', error);
  }
}

export async function startSessionTracking(user, currentFile) {
  if (!user?.uid) return;
  const pageLabel = getPageLabelFromFile(currentFile);
  let session = readStorageJson(SESSION_STORAGE_KEY);

  if (!session?.docId || session.uid !== user.uid) {
    try {
      await recordLoginAccess(user, pageLabel);
      session = readStorageJson(SESSION_STORAGE_KEY);
    } catch (error) {
      console.warn('No se pudo inicializar el registro de sesión en Ingresos.', error);
      return;
    }
  } else {
    const pages = Array.isArray(session.pages) ? [...session.pages] : [];
    if (pageLabel && !pages.includes(pageLabel) && pages.length < MAX_STORED_PAGES) {
      pages.push(pageLabel);
    }
    session = {
      ...session,
      pages,
      totalVisits: Math.min(500, (Number(session.totalVisits) || 0) + 1),
      lastPage: pageLabel
    };
    writeStorageJson(SESSION_STORAGE_KEY, session);
    await syncStoredSession('activa');
  }

  if (activeHeartbeatTimer) window.clearInterval(activeHeartbeatTimer);
  activeHeartbeatTimer = window.setInterval(() => {
    if (document.visibilityState === 'visible') {
      syncStoredSession('activa');
    }
  }, HEARTBEAT_INTERVAL_MS);

  if (!trackingListenersAttached) {
    trackingListenersAttached = true;
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'hidden') {
        syncStoredSession('activa');
      }
    });
    window.addEventListener('pagehide', () => {
      syncStoredSession('activa');
    });
  }
}

export async function finalizeSessionMetrics(reason = 'cerrada') {
  if (activeHeartbeatTimer) {
    window.clearInterval(activeHeartbeatTimer);
    activeHeartbeatTimer = 0;
  }
  const normalizedReason = reason === 'inactividad' ? 'inactividad' : 'cerrada';
  const timeoutGuard = new Promise((resolve) => window.setTimeout(resolve, 2400));
  try {
    await Promise.race([
      syncStoredSession(normalizedReason, { includeClosedAt: true }),
      timeoutGuard
    ]);
  } finally {
    clearStoredSession();
  }
}

export function startInactivityMonitor({ user, onWarning, onActive, onTimeout }) {
  if (!user?.uid) return () => {};
  let lastTouchWrittenAt = 0;
  let warningVisible = false;
  let timedOut = false;

  const getLastActivity = () => readLastActivityFor(user.uid) ?? touchActivity(user.uid);
  if (readLastActivityFor(user.uid) === null) {
    touchActivity(user.uid);
  }

  const registerActivity = ({ force = false } = {}) => {
    if (timedOut) return;
    const now = Date.now();
    if (!force && now - lastTouchWrittenAt < ACTIVITY_THROTTLE_MS && !warningVisible) return;
    lastTouchWrittenAt = now;
    touchActivity(user.uid, now);
    if (warningVisible) {
      warningVisible = false;
      onActive?.();
    }
  };

  const evaluate = () => {
    if (timedOut) return;
    const elapsed = Date.now() - getLastActivity();
    const remainingMs = INACTIVITY_LIMIT_MS - elapsed;
    if (remainingMs <= 0) {
      timedOut = true;
      window.clearInterval(tickTimer);
      onTimeout?.();
      return;
    }
    if (remainingMs <= INACTIVITY_WARNING_MS) {
      warningVisible = true;
      onWarning?.(Math.max(1, Math.ceil(remainingMs / 1000)));
    } else if (warningVisible) {
      warningVisible = false;
      onActive?.();
    }
  };

  const passiveActivityHandler = () => {
    // Mientras el aviso esté abierto, el usuario confirma explícitamente con "Seguir aquí".
    if (warningVisible) return;
    registerActivity();
  };

  const activityEvents = ['pointerdown', 'keydown', 'scroll', 'touchstart', 'mousemove'];
  activityEvents.forEach((eventName) => {
    window.addEventListener(eventName, passiveActivityHandler, { passive: true });
  });

  const handleStorage = (event) => {
    if (event.key !== LAST_ACTIVITY_KEY) return;
    evaluate();
  };
  const handleVisibility = () => {
    if (document.visibilityState === 'visible') evaluate();
  };
  window.addEventListener('storage', handleStorage);
  document.addEventListener('visibilitychange', handleVisibility);

  const tickTimer = window.setInterval(evaluate, 1000);
  evaluate();

  return {
    keepAlive: () => registerActivity({ force: true }),
    stop: () => {
      window.clearInterval(tickTimer);
      activityEvents.forEach((eventName) => window.removeEventListener(eventName, passiveActivityHandler));
      window.removeEventListener('storage', handleStorage);
      document.removeEventListener('visibilitychange', handleVisibility);
    }
  };
}
