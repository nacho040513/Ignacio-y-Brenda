import { auth } from './firebase-client.js?v=20261201';
import { onAuthStateChanged, signOut } from 'https://www.gstatic.com/firebasejs/13.1.0/firebase-auth.js';
import { getUserRole } from './user-role.js?v=20261201z';
import {
  finalizeSessionMetrics,
  hasExpiredByInactivity,
  startInactivityMonitor,
  startSessionTracking
} from './access-logs.js?v=20261202s1';
import './ambient-hearts.js?v=20261201';

const pages = [
  { file: 'pages/inicio.html', label: 'Inicio', primary: true, subtitle: 'Portada y momentos clave', icon: '<path d="M3 10.8 12 3l9 7.8v9.7a.5.5 0 0 1-.5.5h-5.8v-6h-5.4v6H3.5a.5.5 0 0 1-.5-.5z"/>' },
  { file: 'pages/timeline.html', label: 'Timeline', primary: true, subtitle: 'Nuestra línea de tiempo', icon: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3.5 2"/>' },
  { file: 'pages/lugares.html', label: 'Lugares', primary: true, subtitle: 'Mapa de sitios especiales', icon: '<path d="M20 10c0 5-8 11-8 11S4 15 4 10a8 8 0 1 1 16 0Z"/><circle cx="12" cy="10" r="2.5"/>' },
  { file: 'pages/album.html', label: 'Álbum', primary: true, subtitle: 'Fotos y videos guardados', icon: '<rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="8.5" cy="9" r="1.5"/><path d="m21 15-5-5L5 20"/>' },
  { file: 'pages/blogcito.html', label: 'Blogcito', primary: false, subtitle: 'Videoteca mensual en YouTube', icon: '<path d="M12 3v2m0 14v2M3 12h2m14 0h2M5.64 5.64l1.42 1.42m9.88 9.88 1.42 1.42m0-12.72-1.42 1.42m-9.88 9.88-1.42 1.42"/><circle cx="12" cy="12" r="4.2"/><circle cx="12" cy="12" r="1.4"/>' },
  { file: 'pages/futuro.html', label: 'Futuro', primary: false, subtitle: 'Metas y lista de sueños', icon: '<path d="M5 21V4m0 1c5-4 9 4 14 0v11c-5 4-9-4-14 0"/>' },
  { file: 'pages/adviento.html', label: 'Adviento', primary: false, subtitle: 'Sorpresas del 1 al 24 de diciembre', icon: '<rect x="3" y="8" width="18" height="4" rx="1"/><path d="M12 8v13"/><path d="M19 12v7a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2v-7"/><path d="M7.5 8a2.5 2.5 0 0 1 0-5C10 3 12 8 12 8"/><path d="M16.5 8a2.5 2.5 0 0 0 0-5C14 3 12 8 12 8"/>' },
  { file: 'pages/perfiles.html', label: 'Nosotros', primary: false, subtitle: 'Perfiles, favoritos y preguntas', icon: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20v-1a6.5 6.5 0 0 1 13 0v1z"/><path d="M16 5.2a3.5 3.5 0 0 1 0 6.6M18 14a5.5 5.5 0 0 1 3.5 5v1"/>' },
  { file: 'pages/ingresos.html', label: 'Ingresos', primary: false, adminOnly: true, subtitle: 'KPIs y registro de accesos (Admin)', icon: '<path d="M4 19h16"/><path d="M7 15v-5"/><path d="M12 15V7"/><path d="M17 15v-3"/>' }
];
const moreIcon = '<circle cx="5" cy="12" r="1.7"/><circle cx="12" cy="12" r="1.7"/><circle cx="19" cy="12" r="1.7"/>';

const isInsidePages = /\/pages\//.test(window.location.pathname);
const currentFile = window.location.pathname.split('/').pop() || 'index.html';
const isLoginPage = currentFile === 'login.html';
const linkFor = (file) => isInsidePages ? `../${file}` : file;
const loginUrl = linkFor('pages/login.html');

let isSigningOut = false;

async function performLogout({ reason = 'cerrada', onBeforeRedirect } = {}) {
  if (isSigningOut) return;
  isSigningOut = true;
  onBeforeRedirect?.();
  try {
    await finalizeSessionMetrics(reason);
  } catch {
    // Continúa cerrando sesión aunque falle la red.
  }
  try {
    await signOut(auth);
  } catch {
    // Redirige igualmente a login.
  }
  const targetUrl = reason === 'inactividad'
    ? `${loginUrl}?motivo=inactividad`
    : loginUrl;
  window.location.replace(targetUrl);
}

function renderNavigation(user, roleState) {
  const email = String(user.email || 'Sesión activa').replace(/[&<>"']/g, (character) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[character]);
  const roleLabel = roleState?.isAdmin ? 'Admin' : roleState?.isEditor ? 'Editor' : 'Lectura';
  const roleTone = roleState?.isAdmin ? 'admin' : roleState?.isEditor ? 'editor' : 'viewer';
  const visiblePages = pages.filter((page) => !page.adminOnly || roleState?.isAdmin);
  const primaryPages = visiblePages.filter((page) => page.primary);
  const secondaryPages = visiblePages.filter((page) => !page.primary);
  const isSecondaryCurrent = secondaryPages.some(({ file }) => currentFile === file.split('/').pop());

  const links = visiblePages.map(({ file, label }) => {
    const current = currentFile === file.split('/').pop();
    return `<a href="${linkFor(file)}"${current ? ' aria-current="page"' : ''}>${label}</a>`;
  }).join('');
  const tabletLinks = visiblePages.map(({ file, label, icon }) => {
    const current = currentFile === file.split('/').pop();
    return `<a href="${linkFor(file)}"${current ? ' aria-current="page"' : ''}><svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">${icon}</svg><span>${label}</span></a>`;
  }).join('');
  const mobileBarLinks = primaryPages.map(({ file, label, icon }) => {
    const current = currentFile === file.split('/').pop();
    return `<a href="${linkFor(file)}"${current ? ' aria-current="page"' : ''}><svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">${icon}</svg><span>${label}</span></a>`;
  }).join('');
  const sheetLinks = secondaryPages.map(({ file, label, subtitle, icon }) => {
    const current = currentFile === file.split('/').pop();
    return `<a class="site-navigation__sheet-link" href="${linkFor(file)}"${current ? ' aria-current="page"' : ''}><span class="site-navigation__sheet-icon"><svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">${icon}</svg></span><span class="site-navigation__sheet-copy"><strong>${label}</strong><span>${subtitle}</span></span></a>`;
  }).join('');

  const navigation = document.createElement('header');
  navigation.className = 'site-navigation';
  navigation.innerHTML = `
    <div class="site-navigation__bar">
      <a class="site-navigation__brand" href="${linkFor('pages/inicio.html')}">Ignacio &amp; Brenda</a>
      <nav class="site-navigation__links" aria-label="Navegación principal">${links}</nav>
      <div class="site-navigation__session"><span class="site-navigation__role" data-role="${roleTone}">${roleLabel}</span><span class="site-navigation__email" title="${email}">${email}</span><button class="site-navigation__logout" type="button" aria-label="Cerrar sesión" title="Cerrar sesión"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M10 17l5-5-5-5M15 12H3m9-9h6a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-6"/></svg></button></div>
      <button class="site-navigation__toggle" type="button" aria-expanded="false" aria-controls="site-navigation-menu">Menú <span aria-hidden="true">☰</span></button>
    </div>
    <nav class="site-navigation__tablet-links" id="site-navigation-menu" aria-label="Navegación rápida">${tabletLinks}</nav>`;

  const mobileDock = document.createElement('div');
  mobileDock.className = 'site-navigation-mobile';
  mobileDock.innerHTML = `
    <nav class="site-navigation__mobile-links" aria-label="Navegación principal móvil">
      ${mobileBarLinks}
      <button class="site-navigation__more-button" type="button" aria-expanded="false" aria-controls="site-navigation-sheet"${isSecondaryCurrent ? ' data-active="true"' : ''}><svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">${moreIcon}</svg><span>Más</span></button>
    </nav>
    <div class="site-navigation__sheet-backdrop" hidden></div>
    <section class="site-navigation__sheet" id="site-navigation-sheet" role="dialog" aria-modal="false" aria-label="Más secciones" hidden>
      <div class="site-navigation__sheet-handle" aria-hidden="true"></div>
      <div class="site-navigation__sheet-header">
        <h2>Más secciones</h2>
        <button class="site-navigation__sheet-close" type="button" aria-label="Cerrar menú">×</button>
      </div>
      <nav class="site-navigation__sheet-links" aria-label="Secciones adicionales">${sheetLinks}</nav>
      <div class="site-navigation__sheet-footer">
        <div class="site-navigation__sheet-user"><span class="site-navigation__role" data-role="${roleTone}">${roleLabel}</span><span class="site-navigation__sheet-email" title="${email}">${email}</span></div>
        <button class="site-navigation__sheet-logout" type="button">Cerrar sesión</button>
      </div>
    </section>
    <div class="site-mobile-loader" id="site-mobile-loader" role="status" aria-live="polite" aria-label="Cargando página — Estás, estoy" hidden>
      <div class="site-mobile-loader__card">
        <span class="site-mobile-loader__heart-wrap" aria-hidden="true">
          <span class="site-mobile-loader__pulse"></span>
          <svg class="site-mobile-loader__heart" viewBox="0 0 32 30" focusable="false">
            <path d="M16 27.6C15.5 27.6 15 27.4 14.6 27.1C9.5 22.7 2 16.4 2 9.7C2 5.2 5.5 1.8 9.9 1.8C12.4 1.8 14.7 3 16 4.9C17.3 3 19.6 1.8 22.1 1.8C26.5 1.8 30 5.2 30 9.7C30 16.4 22.5 22.7 17.4 27.1C17 27.4 16.5 27.6 16 27.6Z"/>
          </svg>
        </span>
        <span class="site-mobile-loader__motto">Estás, estoy</span>
      </div>
    </div>
    <dialog class="site-inactivity-dialog" id="site-inactivity-dialog" aria-labelledby="site-inactivity-title">
      <div class="site-inactivity-dialog__body">
        <p class="site-inactivity-dialog__eyebrow">Sesión por expirar</p>
        <h2 id="site-inactivity-title">¿Sigues por aquí?</h2>
        <p class="site-inactivity-dialog__copy">Por seguridad, tu sesión se cerrará por inactividad en <strong id="site-inactivity-countdown">60 s</strong>.</p>
        <div class="site-inactivity-dialog__actions">
          <button class="site-inactivity-dialog__logout" id="site-inactivity-logout" type="button">Cerrar sesión</button>
          <button class="site-inactivity-dialog__stay" id="site-inactivity-stay" type="button">Seguir aquí</button>
        </div>
      </div>
    </dialog>`;

  document.querySelectorAll('body > header, body > nav').forEach((element) => {
    element.classList.add('legacy-navigation');
    element.setAttribute('aria-hidden', 'true');
  });
  document.body.classList.add('has-site-navigation');
  document.body.prepend(navigation);
  document.body.append(mobileDock);

  const toggle = navigation.querySelector('.site-navigation__toggle');
  const moreButton = mobileDock.querySelector('.site-navigation__more-button');
  const sheet = mobileDock.querySelector('.site-navigation__sheet');
  const backdrop = mobileDock.querySelector('.site-navigation__sheet-backdrop');
  const sheetClose = mobileDock.querySelector('.site-navigation__sheet-close');
  const mobileLoader = mobileDock.querySelector('#site-mobile-loader');
  const inactivityDialog = mobileDock.querySelector('#site-inactivity-dialog');
  const inactivityCountdown = mobileDock.querySelector('#site-inactivity-countdown');
  const inactivityStayBtn = mobileDock.querySelector('#site-inactivity-stay');
  const inactivityLogoutBtn = mobileDock.querySelector('#site-inactivity-logout');
  const isMobileViewport = () => window.matchMedia('(max-width: 700px)').matches;
  let loaderSafetyTimer = null;

  const showMobileLoader = () => {
    if (!mobileLoader || !isMobileViewport()) return;
    window.clearTimeout(loaderSafetyTimer);
    mobileLoader.hidden = false;
    requestAnimationFrame(() => mobileLoader.classList.add('is-visible'));
    loaderSafetyTimer = window.setTimeout(hideMobileLoader, 8000);
  };

  const hideMobileLoader = () => {
    window.clearTimeout(loaderSafetyTimer);
    loaderSafetyTimer = null;
    if (!mobileLoader) return;
    mobileLoader.classList.remove('is-visible');
    mobileLoader.hidden = true;
  };

  window.addEventListener('pageshow', hideMobileLoader);
  document.addEventListener('click', (event) => {
    if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    if (!isMobileViewport()) return;
    const link = event.target.closest('a[href]');
    if (!link) return;
    if (link.hasAttribute('download')) return;
    const target = (link.getAttribute('target') || '').trim().toLowerCase();
    if (target && target !== '_self') return;
    const rawHref = (link.getAttribute('href') || '').trim();
    if (!rawHref || rawHref.startsWith('#') || /^(mailto|tel|javascript):/i.test(rawHref)) return;
    try {
      const dest = new URL(link.href, window.location.href);
      if (dest.origin !== window.location.origin) return;
      if (dest.pathname === window.location.pathname && dest.search === window.location.search) return;
      showMobileLoader();
    } catch {
      // Ignora URLs mal formadas.
    }
  });

  const setSheetOpen = (open) => {
    moreButton.setAttribute('aria-expanded', String(open));
    if (open) {
      sheet.hidden = false;
      backdrop.hidden = false;
      requestAnimationFrame(() => {
        mobileDock.classList.add('is-sheet-open');
      });
    } else {
      mobileDock.classList.remove('is-sheet-open');
      window.setTimeout(() => {
        if (!mobileDock.classList.contains('is-sheet-open')) {
          sheet.hidden = true;
          backdrop.hidden = true;
        }
      }, 220);
    }
  };

  toggle.addEventListener('click', () => {
    const open = navigation.classList.toggle('is-open');
    toggle.setAttribute('aria-expanded', String(open));
  });
  navigation.querySelectorAll('.site-navigation__tablet-links a').forEach((link) => {
    link.addEventListener('click', () => navigation.classList.remove('is-open'));
  });
  moreButton.addEventListener('click', () => setSheetOpen(!mobileDock.classList.contains('is-sheet-open')));
  backdrop.addEventListener('click', () => setSheetOpen(false));
  sheetClose.addEventListener('click', () => {
    setSheetOpen(false);
    moreButton.focus();
  });
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && mobileDock.classList.contains('is-sheet-open')) {
      setSheetOpen(false);
      moreButton.focus();
    }
  });

  const handleLogout = () => performLogout({ reason: 'cerrada', onBeforeRedirect: showMobileLoader });
  navigation.querySelector('.site-navigation__logout').addEventListener('click', handleLogout);
  mobileDock.querySelector('.site-navigation__sheet-logout').addEventListener('click', handleLogout);

  const inactivityMonitor = startInactivityMonitor({
    user,
    onWarning: (secondsLeft) => {
      if (inactivityCountdown) inactivityCountdown.textContent = `${secondsLeft} s`;
      if (inactivityDialog && !inactivityDialog.open) {
        inactivityDialog.showModal();
        inactivityStayBtn?.focus();
      }
    },
    onActive: () => {
      if (inactivityDialog?.open) inactivityDialog.close();
    },
    onTimeout: () => {
      if (inactivityDialog?.open) inactivityDialog.close();
      performLogout({ reason: 'inactividad', onBeforeRedirect: showMobileLoader });
    }
  });

  inactivityStayBtn?.addEventListener('click', () => {
    inactivityMonitor.keepAlive();
  });
  inactivityLogoutBtn?.addEventListener('click', () => {
    if (inactivityDialog?.open) inactivityDialog.close();
    performLogout({ reason: 'cerrada', onBeforeRedirect: showMobileLoader });
  });
  inactivityDialog?.addEventListener('cancel', (event) => {
    event.preventDefault();
    inactivityMonitor.keepAlive();
  });
}

let firstAuthState = true;
let resolveInitialAuth;
const initialAuthState = new Promise((resolve) => { resolveInitialAuth = resolve; });
onAuthStateChanged(auth, (currentUser) => {
  if (firstAuthState) {
    firstAuthState = false;
    resolveInitialAuth(currentUser);
    return;
  }
  if (!currentUser && !isLoginPage && !isSigningOut) window.location.replace(loginUrl);
  if (currentUser && isLoginPage) window.location.replace(new URLSearchParams(location.search).get('next') || 'inicio.html');
}, () => {
  if (firstAuthState) {
    firstAuthState = false;
    resolveInitialAuth(null);
  }
});
const user = await initialAuthState;

if (isLoginPage) {
  if (user) window.location.replace(new URLSearchParams(location.search).get('next') || 'inicio.html');
  else document.documentElement.classList.remove('auth-pending');
} else if (!user) {
  const next = `${window.location.pathname.split('/').pop()}${window.location.search}`;
  window.location.replace(`${loginUrl}?next=${encodeURIComponent(next)}`);
} else if (hasExpiredByInactivity(user)) {
  await performLogout({ reason: 'inactividad' });
} else {
  const roleState = await getUserRole();
  renderNavigation(user, roleState);
  startSessionTracking(user, currentFile);
  document.documentElement.classList.remove('auth-pending');
}
