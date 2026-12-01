const countdownUnits = document.getElementById('anniversary-countdown-units');
const eyebrow = document.getElementById('anniversary-countdown-eyebrow');
const title = document.getElementById('anniversary-countdown-title');
const status = document.getElementById('anniversary-countdown-status');

const dateKeyFormatter = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'America/Bogota',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit'
});
const longDateFormatter = new Intl.DateTimeFormat('es-CO', {
  timeZone: 'America/Bogota',
  day: 'numeric',
  month: 'long',
  year: 'numeric'
});

function bogotaToday(now = new Date()) {
  const parts = Object.fromEntries(
    dateKeyFormatter.formatToParts(now)
      .filter(({ type }) => type !== 'literal')
      .map(({ type, value }) => [type, Number(value)])
  );
  return parts;
}

function anniversaryOrdinal(years) {
  if (years === 1) return 'primer aniversario';
  if (years === 2) return 'segundo aniversario';
  if (years === 3) return 'tercer aniversario';
  return `${years}.º aniversario`;
}

function annualMilestones(year) {
  const yearsTogether = Math.max(1, year - 2026);
  return [
    {
      month: 1,
      day: 9,
      eyebrow: `Se acerca nuestro ${anniversaryOrdinal(yearsTogether)}`,
      celebration: `¡Hoy celebramos nuestro ${anniversaryOrdinal(yearsTogether)}!`,
      status: `Cada día nos acerca a nuestro ${anniversaryOrdinal(yearsTogether)}.`
    },
    {
      month: 2,
      day: 19,
      eyebrow: 'Se acerca el cumpleaños de Brenda',
      celebration: '¡Feliz cumpleaños, Brenda! Hoy celebramos tu vida.',
      status: 'Pronto celebraremos el cumpleaños de Brenda.'
    },
    {
      month: 10,
      day: 26,
      eyebrow: 'Aniversario del día que nos conocimos',
      celebration: '¡Un año más desde aquel 26 de octubre en que nos conocimos!',
      status: 'Volviendo al día en que comenzó nuestra historia.'
    },
    {
      month: 11,
      day: 7,
      eyebrow: 'Se acerca el cumpleaños de Ignacio',
      celebration: '¡Feliz cumpleaños, Ignacio! Hoy celebramos tu vida.',
      status: 'Pronto celebraremos el cumpleaños de Ignacio.'
    }
  ];
}

function resolveCurrentMilestone(now = new Date()) {
  const today = bogotaToday(now);
  const candidates = [today.year, today.year + 1].flatMap((year) =>
    annualMilestones(year).map((item) => {
      const isoDate = `${year}-${String(item.month).padStart(2, '0')}-${String(item.day).padStart(2, '0')}`;
      return {
        ...item,
        year,
        isoDate,
        target: new Date(`${isoDate}T00:00:00-05:00`)
      };
    })
  );

  const todayEvent = candidates.find(
    (item) => item.year === today.year && item.month === today.month && item.day === today.day
  );
  if (todayEvent) return { ...todayEvent, isToday: true };

  const upcoming = candidates.find((item) => item.target.getTime() > now.getTime()) || candidates[0];
  return { ...upcoming, isToday: false };
}

function setValue(id, value) {
  const element = document.getElementById(id);
  if (element) element.textContent = String(value).padStart(2, '0');
}

function renderTitle(milestone) {
  if (!title) return;
  const timeEl = document.createElement('time');
  timeEl.dateTime = milestone.isoDate;
  timeEl.textContent = longDateFormatter.format(milestone.target);
  title.replaceChildren(timeEl);
}

let activeIsoDate = '';

function updateCountdown() {
  const now = new Date();
  const milestone = resolveCurrentMilestone(now);

  if (milestone.isoDate !== activeIsoDate) {
    activeIsoDate = milestone.isoDate;
    if (eyebrow) eyebrow.textContent = milestone.eyebrow;
    renderTitle(milestone);
  }

  if (milestone.isToday) {
    if (countdownUnits) countdownUnits.hidden = true;
    if (status) status.textContent = milestone.celebration;
    return;
  }

  if (countdownUnits) countdownUnits.hidden = false;
  const remaining = Math.max(0, milestone.target.getTime() - now.getTime());
  const seconds = Math.floor(remaining / 1000);
  setValue('anniversary-days', Math.floor(seconds / 86_400));
  setValue('anniversary-hours', Math.floor((seconds % 86_400) / 3_600));
  setValue('anniversary-minutes', Math.floor((seconds % 3_600) / 60));
  setValue('anniversary-seconds', seconds % 60);
  if (status) status.textContent = milestone.status;
}

updateCountdown();
window.setInterval(updateCountdown, 1000);
