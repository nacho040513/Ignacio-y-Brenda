import { db } from './firebase-client.js?v=20261201';
import { collection, deleteDoc, doc, getDocs } from 'https://www.gstatic.com/firebasejs/13.1.0/firebase-firestore.js';
import { confirmDialog, showToast } from './ui-feedback.js?v=20261201';
import { getUserRole } from './user-role.js?v=20261201z';

const PAGE_SIZE = 25;
const TIME_ZONE = 'America/Bogota';

const deniedCard = document.getElementById('access-denied-card');
const dashboardContent = document.getElementById('access-dashboard-content');
const feedback = document.getElementById('ingresos-feedback');
const refreshBtn = document.getElementById('ingresos-refresh');
const exportBtn = document.getElementById('ingresos-export');

const kpiTotal = document.getElementById('kpi-total');
const kpiTotalSub = document.getElementById('kpi-total-sub');
const kpiDuration = document.getElementById('kpi-duration');
const kpiDurationSub = document.getElementById('kpi-duration-sub');
const kpiPages = document.getElementById('kpi-pages');
const kpiPagesSub = document.getElementById('kpi-pages-sub');
const kpiLatest = document.getElementById('kpi-latest');
const kpiLatestSub = document.getElementById('kpi-latest-sub');
const kpiUnique = document.getElementById('kpi-unique');
const kpiUniqueSub = document.getElementById('kpi-unique-sub');
const kpiDevice = document.getElementById('kpi-device');
const kpiDeviceSub = document.getElementById('kpi-device-sub');

const breakdownSection = document.getElementById('ingresos-breakdown');
const deviceLegend = document.getElementById('ingresos-device-legend');
const deviceBar = document.getElementById('ingresos-device-bar');
const browserChips = document.getElementById('ingresos-browser-chips');
const pagesNote = document.getElementById('ingresos-pages-note');
const pagesBars = document.getElementById('ingresos-pages-bars');

const presetsContainer = document.getElementById('ingresos-date-presets');
const searchInput = document.getElementById('ingresos-search');
const userFilter = document.getElementById('ingresos-user-filter');
const pageFilter = document.getElementById('ingresos-page-filter');
const deviceFilter = document.getElementById('ingresos-device-filter');
const browserFilter = document.getElementById('ingresos-browser-filter');
const statusFilter = document.getElementById('ingresos-status-filter');
const dateFromInput = document.getElementById('ingresos-date-from');
const dateToInput = document.getElementById('ingresos-date-to');
const sortSelect = document.getElementById('ingresos-sort');
const countLabel = document.getElementById('ingresos-count');
const clearBtn = document.getElementById('ingresos-clear');

const tbody = document.getElementById('ingresos-tbody');
const paginationNav = document.getElementById('ingresos-pagination');
const pageInfo = document.getElementById('ingresos-page-info');
const prevBtn = document.getElementById('ingresos-prev');
const nextBtn = document.getElementById('ingresos-next');

const detailDialog = document.getElementById('ingresos-detail-dialog');
const detailList = document.getElementById('ingresos-detail-list');
const detailDeleteBtn = document.getElementById('ingresos-detail-delete');

let allRecords = [];
let filteredRecords = [];
let currentPage = 1;
let activePreset = 'all';
let activeDetailRecord = null;
let isAdmin = false;

const dateFormatter = new Intl.DateTimeFormat('es-CO', {
  timeZone: TIME_ZONE,
  day: '2-digit',
  month: 'short',
  year: 'numeric'
});
const timeFormatter = new Intl.DateTimeFormat('es-CO', {
  timeZone: TIME_ZONE,
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hour12: true
});
const isoDateFormatter = new Intl.DateTimeFormat('en-CA', {
  timeZone: TIME_ZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit'
});

const STATUS_META = {
  activa: { label: 'Activa', tone: 'active' },
  cerrada: { label: 'Cerrada', tone: 'closed' },
  inactividad: { label: 'Por inactividad', tone: 'timeout' },
  'sin-datos': { label: 'Sin medición', tone: 'none' }
};

function setFeedback(message, isError = false) {
  if (!feedback) return;
  feedback.textContent = message;
  feedback.dataset.state = isError ? 'error' : 'success';
  feedback.hidden = !message;
}

function normalizeText(value) {
  return String(value || '').trim().toLocaleLowerCase('es-CO').normalize('NFD').replace(/[\u0300-\u036f]/g, '');
}

function toDate(value) {
  if (!value) return null;
  if (typeof value?.toDate === 'function') return value.toDate();
  if (value instanceof Date) return value;
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

function bogotaDateKey(date) {
  if (!date) return '';
  return isoDateFormatter.format(date);
}

function bogotaOffsetDateKey(daysAgo) {
  const now = new Date();
  const target = new Date(now.getTime() - daysAgo * 86400000);
  return isoDateFormatter.format(target);
}

function formatDuration(seconds) {
  if (seconds === null || seconds === undefined || !Number.isFinite(seconds)) return '—';
  const total = Math.max(0, Math.round(seconds));
  if (total < 60) return `${total}s`;
  const hours = Math.floor(total / 3600);
  const mins = Math.floor((total % 3600) / 60);
  const secs = total % 60;
  if (hours > 0) return mins > 0 ? `${hours}h ${mins}m` : `${hours}h`;
  return secs > 0 ? `${mins}m ${secs}s` : `${mins}m`;
}

function normalizeDeviceType(rawType) {
  const norm = normalizeText(rawType);
  if (norm === 'movil' || norm === 'mobile') return 'móvil';
  if (norm === 'tableta' || norm === 'tablet') return 'tableta';
  if (norm === 'escritorio' || norm === 'desktop') return 'escritorio';
  return rawType ? String(rawType).trim().toLowerCase() : 'desconocido';
}

function deviceIcon(type) {
  if (type === 'móvil') return 'smartphone';
  if (type === 'tableta') return 'tablet';
  return 'desktop_windows';
}

function normalizeSessionStatus(rawStatus, hasSessionTracking) {
  const key = String(rawStatus || '').trim().toLowerCase();
  if (key === 'activa' || key === 'cerrada' || key === 'inactividad') return key;
  return hasSessionTracking ? 'activa' : 'sin-datos';
}

function mapAccessDoc(document) {
  const data = document.data() || {};
  const device = data.dispositivo && typeof data.dispositivo === 'object' ? data.dispositivo : {};
  const dateObj = toDate(data.fecha);
  const lastActivityObj = toDate(data.ultimaActividad);
  const closedAtObj = toDate(data.cerradoEn);
  const correo = String(data.correo || '').trim();
  const usuario = String(data.usuario || correo || 'Sin usuario').trim();
  const tipo = normalizeDeviceType(device.tipo);
  const navegador = String(device.navegador || 'Otro').trim() || 'Otro';
  const plataforma = String(device.plataforma || 'No disponible').trim() || 'No disponible';
  const userAgent = String(device.userAgent || 'No disponible').trim() || 'No disponible';
  const ip = String(data.ip || 'No disponible').trim() || 'No disponible';

  const hasDuration = typeof data.duracionSegundos === 'number' && Number.isFinite(data.duracionSegundos);
  const duracionSegundos = hasDuration ? Math.max(0, Math.round(data.duracionSegundos)) : null;
  const paginasVisitadas = Array.isArray(data.paginasVisitadas)
    ? data.paginasVisitadas.map((page) => String(page || '').trim()).filter(Boolean)
    : [];
  const totalPaginasVisitadas = typeof data.totalPaginasVisitadas === 'number' && Number.isFinite(data.totalPaginasVisitadas)
    ? Math.max(paginasVisitadas.length, Math.round(data.totalPaginasVisitadas))
    : paginasVisitadas.length;
  const ultimaPagina = String(data.ultimaPagina || paginasVisitadas[paginasVisitadas.length - 1] || '').trim();
  const hasSessionTracking = hasDuration || paginasVisitadas.length > 0 || Boolean(data.estadoSesion);
  const estadoSesion = normalizeSessionStatus(data.estadoSesion, hasSessionTracking);

  return {
    id: document.id,
    uid: String(data.uid || ''),
    usuario,
    correo,
    dateObj,
    timestampMs: dateObj ? dateObj.getTime() : 0,
    dateKey: bogotaDateKey(dateObj),
    dateLabel: dateObj ? dateFormatter.format(dateObj) : 'Sin fecha',
    timeLabel: dateObj ? timeFormatter.format(dateObj) : '—',
    lastActivityLabel: lastActivityObj ? `${dateFormatter.format(lastActivityObj)} · ${timeFormatter.format(lastActivityObj)}` : '—',
    closedAtLabel: closedAtObj ? `${dateFormatter.format(closedAtObj)} · ${timeFormatter.format(closedAtObj)}` : '—',
    duracionSegundos,
    duracionLabel: hasDuration ? formatDuration(duracionSegundos) : 'Sin medir',
    paginasVisitadas,
    totalPaginasVisitadas,
    ultimaPagina,
    estadoSesion,
    hasSessionTracking,
    tipo,
    navegador,
    plataforma,
    userAgent,
    ip,
    searchHaystack: normalizeText([
      usuario, correo, ip, tipo, navegador, plataforma, userAgent,
      estadoSesion, ultimaPagina, ...paginasVisitadas
    ].join(' '))
  };
}

function populateSelectOptions() {
  const prevUser = userFilter.value;
  const prevBrowser = browserFilter.value;
  const prevPage = pageFilter?.value || '';

  const uniqueEmails = [...new Set(allRecords.map((r) => r.correo || r.usuario).filter(Boolean))]
    .sort((a, b) => a.localeCompare(b, 'es'));
  userFilter.replaceChildren(
    new Option('Todos los usuarios', ''),
    ...uniqueEmails.map((email) => new Option(email, email))
  );
  if (uniqueEmails.includes(prevUser)) userFilter.value = prevUser;

  const uniqueBrowsers = [...new Set(allRecords.map((r) => r.navegador).filter(Boolean))]
    .sort((a, b) => a.localeCompare(b, 'es'));
  browserFilter.replaceChildren(
    new Option('Todos', ''),
    ...uniqueBrowsers.map((browser) => new Option(browser, browser))
  );
  if (uniqueBrowsers.includes(prevBrowser)) browserFilter.value = prevBrowser;

  if (pageFilter) {
    const uniquePages = [...new Set(allRecords.flatMap((r) => r.paginasVisitadas).filter(Boolean))]
      .sort((a, b) => a.localeCompare(b, 'es'));
    pageFilter.replaceChildren(
      new Option('Todas las páginas', ''),
      ...uniquePages.map((page) => new Option(page, page))
    );
    if (uniquePages.includes(prevPage)) pageFilter.value = prevPage;
  }
}

function hasActiveFilters() {
  return Boolean(
    searchInput.value.trim()
    || userFilter.value
    || pageFilter?.value
    || deviceFilter.value
    || browserFilter.value
    || statusFilter?.value
    || dateFromInput.value
    || dateToInput.value
  );
}

function syncPresetButtons() {
  presetsContainer?.querySelectorAll('button[data-preset]').forEach((button) => {
    button.setAttribute('aria-pressed', String(button.dataset.preset === activePreset));
  });
}

function updateKpis(records) {
  const totalAll = allRecords.length;
  const total = records.length;
  const todayKey = bogotaDateKey(new Date());
  const todayCount = records.filter((r) => r.dateKey === todayKey).length;

  kpiTotal.textContent = String(total);
  kpiTotalSub.textContent = hasActiveFilters()
    ? `de ${totalAll} totales · Hoy: ${todayCount}`
    : `Hoy: ${todayCount} ${todayCount === 1 ? 'acceso' : 'accesos'}`;

  const measuredDuration = records.filter((r) => r.duracionSegundos !== null);
  if (measuredDuration.length > 0) {
    const totalSeconds = measuredDuration.reduce((sum, r) => sum + r.duracionSegundos, 0);
    const avgSeconds = Math.round(totalSeconds / measuredDuration.length);
    const inactivityCount = records.filter((r) => r.estadoSesion === 'inactividad').length;
    kpiDuration.textContent = formatDuration(avgSeconds);
    kpiDurationSub.textContent = inactivityCount > 0
      ? `Total: ${formatDuration(totalSeconds)} · ${inactivityCount} por inactividad`
      : `Total: ${formatDuration(totalSeconds)} (${measuredDuration.length} ${measuredDuration.length === 1 ? 'sesión' : 'sesiones'})`;
  } else {
    kpiDuration.textContent = '—';
    kpiDurationSub.textContent = 'Sin sesiones medidas todavía';
  }

  const pageCounts = new Map();
  const measuredPages = records.filter((r) => r.paginasVisitadas.length > 0 || r.totalPaginasVisitadas > 0);
  measuredPages.forEach((record) => {
    record.paginasVisitadas.forEach((page) => {
      pageCounts.set(page, (pageCounts.get(page) || 0) + 1);
    });
  });
  const rankedPages = [...pageCounts.entries()].sort((a, b) => b[1] - a[1]);

  if (measuredPages.length > 0) {
    const totalVisits = measuredPages.reduce((sum, r) => sum + Math.max(r.paginasVisitadas.length, r.totalPaginasVisitadas), 0);
    const avgPages = (totalVisits / measuredPages.length).toFixed(1);
    const topPage = rankedPages[0];
    kpiPages.textContent = `${avgPages} págs.`;
    kpiPagesSub.textContent = topPage
      ? `Más visitada: ${topPage[0]} (${topPage[1]})`
      : `${measuredPages.length} sesiones con recorrido`;
  } else {
    kpiPages.textContent = '—';
    kpiPagesSub.textContent = 'Sin recorridos registrados todavía';
  }

  const sortedByNewest = [...records].sort((a, b) => b.timestampMs - a.timestampMs);
  const latest = sortedByNewest[0];
  if (latest) {
    kpiLatest.textContent = `${latest.dateLabel} · ${latest.timeLabel}`;
    kpiLatestSub.textContent = `${latest.correo || latest.usuario} · ${latest.tipo}`;
  } else {
    kpiLatest.textContent = '—';
    kpiLatestSub.textContent = 'Sin registros en este filtro';
  }

  const uniqueUsers = new Map();
  const uniqueIps = new Set();
  const deviceCounts = { 'móvil': 0, escritorio: 0, tableta: 0 };
  const browserCounts = new Map();

  records.forEach((record) => {
    const userKey = record.correo || record.usuario;
    if (userKey) uniqueUsers.set(userKey, (uniqueUsers.get(userKey) || 0) + 1);
    if (record.ip && record.ip !== 'No disponible') uniqueIps.add(record.ip);
    if (Object.hasOwn(deviceCounts, record.tipo)) deviceCounts[record.tipo] += 1;
    browserCounts.set(record.navegador, (browserCounts.get(record.navegador) || 0) + 1);
  });

  kpiUnique.textContent = `${uniqueUsers.size} / ${uniqueIps.size}`;
  const topUser = [...uniqueUsers.entries()].sort((a, b) => b[1] - a[1])[0];
  kpiUniqueSub.textContent = topUser
    ? `Más activo: ${topUser[0]} (${topUser[1]})`
    : 'Cuentas únicas / IPs únicas';

  const deviceRanking = [
    ['Móvil', deviceCounts['móvil']],
    ['Escritorio', deviceCounts.escritorio],
    ['Tableta', deviceCounts.tableta]
  ].sort((a, b) => b[1] - a[1]);

  if (total > 0 && deviceRanking[0][1] > 0) {
    const pct = Math.round((deviceRanking[0][1] / total) * 100);
    kpiDevice.textContent = `${deviceRanking[0][0]} · ${pct}%`;
    kpiDeviceSub.textContent = `${deviceCounts['móvil']} móvil · ${deviceCounts.escritorio} escritorio · ${deviceCounts.tableta} tableta`;
  } else {
    kpiDevice.textContent = '—';
    kpiDeviceSub.textContent = 'Sin datos de dispositivos';
  }

  if (total > 0) {
    breakdownSection.hidden = false;
    const segments = [
      { key: 'mobile', label: 'Móvil', count: deviceCounts['móvil'] },
      { key: 'desktop', label: 'Escritorio', count: deviceCounts.escritorio },
      { key: 'tablet', label: 'Tableta', count: deviceCounts.tableta }
    ];
    deviceLegend.replaceChildren(...segments.map(({ key, label, count }) => {
      const pct = Math.round((count / total) * 100);
      const item = document.createElement('span');
      item.className = 'access-legend-item';
      const dot = document.createElement('span');
      dot.className = `access-legend-dot access-legend-dot--${key}`;
      const text = document.createElement('span');
      text.textContent = `${label}: ${count} (${pct}%)`;
      item.append(dot, text);
      return item;
    }));
    deviceBar.replaceChildren(...segments
      .filter((seg) => seg.count > 0)
      .map(({ key, count }) => {
        const seg = document.createElement('span');
        seg.className = `access-breakdown__seg access-breakdown__seg--${key}`;
        seg.style.width = `${(count / total) * 100}%`;
        return seg;
      }));
    const sortedBrowsers = [...browserCounts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 6);
    browserChips.replaceChildren(...sortedBrowsers.map(([name, count]) => {
      const chip = document.createElement('span');
      chip.className = 'access-browser-chip';
      chip.textContent = `${name} · ${count}`;
      return chip;
    }));

    if (pagesNote) {
      pagesNote.textContent = measuredPages.length > 0
        ? `${measuredPages.length} ${measuredPages.length === 1 ? 'sesión con recorrido' : 'sesiones con recorrido'}`
        : 'Se llenará con nuevas sesiones';
    }
    if (pagesBars) {
      pagesBars.replaceChildren();
      if (rankedPages.length > 0) {
        const maxCount = rankedPages[0][1];
        rankedPages.slice(0, 6).forEach(([pageName, count]) => {
          const li = document.createElement('li');
          li.className = 'access-page-bar';
          const row = document.createElement('div');
          row.className = 'access-page-bar__row';
          const nameSpan = document.createElement('span');
          nameSpan.className = 'access-page-bar__name';
          nameSpan.textContent = pageName;
          const countSpan = document.createElement('span');
          countSpan.className = 'access-page-bar__count';
          countSpan.textContent = `${count} ${count === 1 ? 'sesión' : 'sesiones'}`;
          row.append(nameSpan, countSpan);
          const track = document.createElement('div');
          track.className = 'access-page-bar__track';
          const fill = document.createElement('span');
          fill.className = 'access-page-bar__fill';
          fill.style.transform = `scaleX(${(count / maxCount).toFixed(4)})`;
          track.append(fill);
          li.append(row, track);
          pagesBars.append(li);
        });
      } else {
        const emptyLi = document.createElement('li');
        emptyLi.className = 'access-page-bar__empty';
        emptyLi.textContent = 'Aún no hay recorridos de páginas guardados en estos registros.';
        pagesBars.append(emptyLi);
      }
    }
  } else {
    breakdownSection.hidden = true;
  }
}

function renderTable() {
  const total = filteredRecords.length;
  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  if (currentPage > totalPages) currentPage = totalPages;

  if (exportBtn) exportBtn.disabled = total === 0;
  if (clearBtn) clearBtn.hidden = !hasActiveFilters();
  if (countLabel) {
    countLabel.textContent = total === 0
      ? 'No hay ingresos que coincidan con los filtros.'
      : `Mostrando ${total} ${total === 1 ? 'ingreso' : 'ingresos'}${hasActiveFilters() ? ` de ${allRecords.length}` : ''}`;
  }

  tbody.replaceChildren();
  if (!total) {
    const row = document.createElement('tr');
    const cell = document.createElement('td');
    cell.colSpan = 7;
    cell.className = 'access-table__empty';
    cell.textContent = allRecords.length === 0
      ? 'Todavía no hay registros en la colección Ingresos.'
      : 'Ningún registro coincide con los filtros seleccionados.';
    row.append(cell);
    tbody.append(row);
    paginationNav.hidden = true;
    return;
  }

  const start = (currentPage - 1) * PAGE_SIZE;
  const slice = filteredRecords.slice(start, start + PAGE_SIZE);

  slice.forEach((record) => {
    const tr = document.createElement('tr');

    const dateTd = document.createElement('td');
    dateTd.dataset.label = 'Fecha';
    const dateCell = document.createElement('div');
    dateCell.className = 'access-date-cell';
    const dateStrong = document.createElement('strong');
    dateStrong.textContent = record.dateLabel;
    const timeSpan = document.createElement('span');
    timeSpan.textContent = record.timeLabel;
    dateCell.append(dateStrong, timeSpan);
    dateTd.append(dateCell);

    const userTd = document.createElement('td');
    userTd.dataset.label = 'Usuario';
    const userCell = document.createElement('div');
    userCell.className = 'access-user-cell';
    const userStrong = document.createElement('strong');
    userStrong.textContent = record.correo || record.usuario;
    userCell.append(userStrong);
    if (record.usuario && record.usuario !== record.correo) {
      const userSub = document.createElement('span');
      userSub.textContent = record.usuario;
      userCell.append(userSub);
    }
    userTd.append(userCell);

    const sessionTd = document.createElement('td');
    sessionTd.dataset.label = 'Sesión';
    const sessionCell = document.createElement('div');
    sessionCell.className = 'access-session-cell';
    const durationStrong = document.createElement('strong');
    durationStrong.textContent = record.duracionLabel;
    const statusMeta = STATUS_META[record.estadoSesion] || STATUS_META['sin-datos'];
    const statusPill = document.createElement('span');
    statusPill.className = 'access-status-pill';
    statusPill.dataset.tone = statusMeta.tone;
    statusPill.textContent = statusMeta.label;
    sessionCell.append(durationStrong, statusPill);
    sessionTd.append(sessionCell);

    const pagesTd = document.createElement('td');
    pagesTd.dataset.label = 'Páginas';
    const pagesWrap = document.createElement('div');
    pagesWrap.className = 'access-pages-cell';
    if (record.paginasVisitadas.length > 0) {
      record.paginasVisitadas.slice(0, 3).forEach((pageName) => {
        const chip = document.createElement('span');
        chip.className = 'access-page-chip';
        chip.textContent = pageName;
        pagesWrap.append(chip);
      });
      if (record.paginasVisitadas.length > 3) {
        const more = document.createElement('span');
        more.className = 'access-page-chip access-page-chip--more';
        more.textContent = `+${record.paginasVisitadas.length - 3}`;
        pagesWrap.append(more);
      }
    } else {
      const emptyPages = document.createElement('span');
      emptyPages.className = 'access-muted-dash';
      emptyPages.textContent = '—';
      pagesWrap.append(emptyPages);
    }
    pagesTd.append(pagesWrap);

    const deviceTd = document.createElement('td');
    deviceTd.dataset.label = 'Dispositivo';
    const deviceWrap = document.createElement('div');
    const pill = document.createElement('span');
    pill.className = 'access-device-pill';
    pill.dataset.type = record.tipo;
    const icon = document.createElement('span');
    icon.className = 'material-symbols-outlined';
    icon.setAttribute('aria-hidden', 'true');
    icon.textContent = deviceIcon(record.tipo);
    const pillText = document.createElement('span');
    pillText.textContent = record.tipo;
    pill.append(icon, pillText);
    const platform = document.createElement('span');
    platform.className = 'access-platform';
    platform.textContent = `${record.navegador} · ${record.plataforma}`;
    deviceWrap.append(pill, platform);
    deviceTd.append(deviceWrap);

    const ipTd = document.createElement('td');
    ipTd.dataset.label = 'IP';
    const ipCode = document.createElement('code');
    ipCode.className = 'access-ip';
    ipCode.textContent = record.ip;
    ipTd.append(ipCode);

    const actionTd = document.createElement('td');
    actionTd.dataset.label = 'Detalle';
    actionTd.className = 'access-table__col-actions';
    const detailBtn = document.createElement('button');
    detailBtn.type = 'button';
    detailBtn.className = 'access-row-btn';
    detailBtn.setAttribute('aria-label', `Ver detalle del acceso de ${record.correo || record.usuario}`);
    detailBtn.title = 'Ver detalle';
    const infoIcon = document.createElement('span');
    infoIcon.className = 'material-symbols-outlined';
    infoIcon.setAttribute('aria-hidden', 'true');
    infoIcon.textContent = 'visibility';
    detailBtn.append(infoIcon);
    detailBtn.addEventListener('click', () => openDetailModal(record));
    actionTd.append(detailBtn);

    tr.append(dateTd, userTd, sessionTd, pagesTd, deviceTd, ipTd, actionTd);
    tbody.append(tr);
  });

  if (totalPages > 1) {
    paginationNav.hidden = false;
    pageInfo.textContent = `Página ${currentPage} de ${totalPages} · Mostrando ${start + 1}–${Math.min(start + PAGE_SIZE, total)} de ${total}`;
    prevBtn.disabled = currentPage <= 1;
    nextBtn.disabled = currentPage >= totalPages;
  } else {
    paginationNav.hidden = true;
  }
}

function applyFilters({ resetPage = true } = {}) {
  const queryText = normalizeText(searchInput.value);
  const chosenUser = userFilter.value;
  const chosenPage = pageFilter?.value || '';
  const chosenDevice = deviceFilter.value;
  const chosenBrowser = browserFilter.value;
  const chosenStatus = statusFilter?.value || '';
  const fromKey = dateFromInput.value;
  const toKey = dateToInput.value;
  const sortMode = sortSelect.value;

  filteredRecords = allRecords
    .filter((record) => {
      if (queryText && !record.searchHaystack.includes(queryText)) return false;
      if (chosenUser && (record.correo || record.usuario) !== chosenUser) return false;
      if (chosenPage && !record.paginasVisitadas.includes(chosenPage)) return false;
      if (chosenDevice && record.tipo !== chosenDevice) return false;
      if (chosenBrowser && record.navegador !== chosenBrowser) return false;
      if (chosenStatus && record.estadoSesion !== chosenStatus) return false;
      if (fromKey && (!record.dateKey || record.dateKey < fromKey)) return false;
      if (toKey && (!record.dateKey || record.dateKey > toKey)) return false;
      return true;
    })
    .sort((a, b) => {
      if (sortMode === 'duration-desc') {
        const diff = (b.duracionSegundos ?? -1) - (a.duracionSegundos ?? -1);
        return diff !== 0 ? diff : b.timestampMs - a.timestampMs;
      }
      if (sortMode === 'pages-desc') {
        const diff = b.paginasVisitadas.length - a.paginasVisitadas.length;
        return diff !== 0 ? diff : b.timestampMs - a.timestampMs;
      }
      const direction = sortMode === 'asc' ? 1 : -1;
      return (a.timestampMs - b.timestampMs) * direction;
    });

  if (resetPage) currentPage = 1;
  updateKpis(filteredRecords);
  renderTable();
}

function openDetailModal(record) {
  if (!detailDialog || !detailList) return;
  activeDetailRecord = record;
  const statusMeta = STATUS_META[record.estadoSesion] || STATUS_META['sin-datos'];
  const rows = [
    ['Fecha y hora', `${record.dateLabel} · ${record.timeLabel}`],
    ['Usuario', record.usuario],
    ['Correo', record.correo || '—'],
    ['Duración en sesión', record.duracionLabel],
    ['Estado de sesión', statusMeta.label],
    ['Última actividad', record.lastActivityLabel],
    ['Cerrado en', record.closedAtLabel],
    ['Páginas visitadas', record.paginasVisitadas.length ? record.paginasVisitadas : 'Sin registro de páginas', false, true],
    ['Visitas totales', record.totalPaginasVisitadas > 0 ? `${record.totalPaginasVisitadas} ${record.totalPaginasVisitadas === 1 ? 'visita' : 'visitas'}` : '—'],
    ['Última página', record.ultimaPagina || '—'],
    ['Dispositivo', `${record.tipo} (${record.plataforma})`],
    ['Navegador', record.navegador],
    ['IP pública', record.ip, true],
    ['UID', record.uid || '—', true],
    ['User-Agent', record.userAgent, true]
  ];
  detailList.replaceChildren(...rows.map(([label, value, isCode, isPages]) => {
    const wrap = document.createElement('div');
    const dt = document.createElement('dt');
    dt.textContent = label;
    const dd = document.createElement('dd');
    if (isPages && Array.isArray(value)) {
      const list = document.createElement('div');
      list.className = 'access-pages-cell';
      value.forEach((pageName) => {
        const chip = document.createElement('span');
        chip.className = 'access-page-chip';
        chip.textContent = pageName;
        list.append(chip);
      });
      dd.append(list);
    } else if (isCode) {
      const code = document.createElement('code');
      code.textContent = String(value);
      dd.append(code);
    } else {
      dd.textContent = String(value);
    }
    wrap.append(dt, dd);
    return wrap;
  }));
  if (!detailDialog.open) detailDialog.showModal();
}

function exportCsv() {
  if (!filteredRecords.length) return;
  const escapeCsv = (value) => `"${String(value ?? '').replace(/"/g, '""')}"`;
  const headers = [
    'Fecha', 'Hora', 'Usuario', 'Correo', 'DuracionSegundos', 'Duracion',
    'EstadoSesion', 'TotalPaginasVisitadas', 'PaginasVisitadas', 'UltimaPagina',
    'Dispositivo', 'Plataforma', 'Navegador', 'IP', 'UID', 'UserAgent'
  ];
  const lines = [
    headers.map(escapeCsv).join(','),
    ...filteredRecords.map((r) => [
      r.dateKey || r.dateLabel,
      r.timeLabel,
      r.usuario,
      r.correo,
      r.duracionSegundos ?? '',
      r.duracionLabel,
      r.estadoSesion,
      r.totalPaginasVisitadas,
      r.paginasVisitadas.join(' | '),
      r.ultimaPagina,
      r.tipo,
      r.plataforma,
      r.navegador,
      r.ip,
      r.uid,
      r.userAgent
    ].map(escapeCsv).join(','))
  ];
  const blob = new Blob([`\uFEFF${lines.join('\r\n')}`], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `ingresos-${bogotaDateKey(new Date()) || 'export'}.csv`;
  document.body.append(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  showToast(`CSV exportado (${filteredRecords.length} registros).`);
}

async function loadIngresos() {
  if (!isAdmin) return;
  refreshBtn.disabled = true;
  setFeedback('');
  tbody.innerHTML = '<tr><td colspan="7" class="access-table__empty">Cargando ingresos…</td></tr>';
  try {
    const snapshot = await getDocs(collection(db, 'Ingresos'));
    allRecords = snapshot.docs.map(mapAccessDoc);
    populateSelectOptions();
    applyFilters({ resetPage: true });
  } catch (error) {
    console.warn('No se pudo cargar la colección Ingresos.', error);
    allRecords = [];
    filteredRecords = [];
    updateKpis([]);
    renderTable();
    setFeedback(
      error?.code === 'permission-denied'
        ? 'Firestore bloqueó la lectura de Ingresos. Publica las reglas actualizadas de firebase/firestore.rules y verifica que tu documento en usuarios use tu UID o correo como ID con rol "admin".'
        : 'No pudimos cargar los ingresos. Revisa tu conexión e inténtalo de nuevo.',
      true
    );
  } finally {
    refreshBtn.disabled = false;
  }
}

presetsContainer?.addEventListener('click', (event) => {
  const button = event.target.closest('button[data-preset]');
  if (!button) return;
  activePreset = button.dataset.preset;
  syncPresetButtons();
  const today = bogotaDateKey(new Date());
  if (activePreset === 'all') {
    dateFromInput.value = '';
    dateToInput.value = '';
  } else if (activePreset === 'today') {
    dateFromInput.value = today;
    dateToInput.value = today;
  } else if (activePreset === '7d') {
    dateFromInput.value = bogotaOffsetDateKey(6);
    dateToInput.value = today;
  } else if (activePreset === '30d') {
    dateFromInput.value = bogotaOffsetDateKey(29);
    dateToInput.value = today;
  }
  applyFilters({ resetPage: true });
});

[dateFromInput, dateToInput].forEach((input) => {
  input?.addEventListener('change', () => {
    activePreset = (!dateFromInput.value && !dateToInput.value) ? 'all' : 'custom';
    syncPresetButtons();
    applyFilters({ resetPage: true });
  });
});

searchInput?.addEventListener('input', () => applyFilters({ resetPage: true }));
[userFilter, pageFilter, deviceFilter, browserFilter, statusFilter, sortSelect].forEach((select) => {
  select?.addEventListener('change', () => applyFilters({ resetPage: true }));
});

clearBtn?.addEventListener('click', () => {
  searchInput.value = '';
  userFilter.value = '';
  if (pageFilter) pageFilter.value = '';
  deviceFilter.value = '';
  browserFilter.value = '';
  if (statusFilter) statusFilter.value = '';
  dateFromInput.value = '';
  dateToInput.value = '';
  sortSelect.value = 'desc';
  activePreset = 'all';
  syncPresetButtons();
  applyFilters({ resetPage: true });
});

prevBtn?.addEventListener('click', () => {
  if (currentPage <= 1) return;
  currentPage -= 1;
  renderTable();
});
nextBtn?.addEventListener('click', () => {
  currentPage += 1;
  renderTable();
});

refreshBtn?.addEventListener('click', loadIngresos);
exportBtn?.addEventListener('click', exportCsv);

document.querySelectorAll('#ingresos-detail-close, #ingresos-detail-ok').forEach((button) => {
  button.addEventListener('click', () => detailDialog?.close());
});
detailDialog?.addEventListener('click', (event) => {
  if (event.target === detailDialog) detailDialog.close();
});

detailDeleteBtn?.addEventListener('click', async () => {
  if (!isAdmin || !activeDetailRecord) return;
  const target = activeDetailRecord;
  detailDialog?.close();
  const confirmed = await confirmDialog({
    title: '¿Eliminar este registro de ingreso?',
    description: `Se quitará el acceso de ${target.correo || target.usuario} (${target.dateLabel} · ${target.timeLabel}).`,
    confirmLabel: 'Eliminar registro',
    cancelLabel: 'Conservar'
  });
  if (!confirmed) return;
  try {
    await deleteDoc(doc(db, 'Ingresos', target.id));
    allRecords = allRecords.filter((item) => item.id !== target.id);
    populateSelectOptions();
    applyFilters({ resetPage: false });
    showToast('Registro de ingreso eliminado.');
  } catch (error) {
    console.error('No se pudo eliminar el registro de Ingresos.', error);
    showToast(
      error?.code === 'permission-denied'
        ? 'Firestore rechazó la eliminación. Publica las reglas actualizadas de Ingresos.'
        : 'No pudimos eliminar el registro. Inténtalo de nuevo.',
      { tone: 'error', duration: 4200 }
    );
  }
});

async function init() {
  const roleState = await getUserRole();
  isAdmin = roleState.isAdmin;
  if (!isAdmin) {
    if (dashboardContent) dashboardContent.hidden = true;
    if (deniedCard) deniedCard.hidden = false;
    return;
  }
  if (deniedCard) deniedCard.hidden = true;
  if (dashboardContent) dashboardContent.hidden = false;
  await loadIngresos();
}

init();
