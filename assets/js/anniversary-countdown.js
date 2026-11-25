const target = new Date('2027-01-09T00:00:00-05:00');
const countdownUnits = document.getElementById('anniversary-countdown-units');
const status = document.getElementById('anniversary-countdown-status');
const formatter = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'America/Bogota', year: 'numeric', month: '2-digit', day: '2-digit'
});
let timer;

function bogotaDateKey(date) {
  return Object.fromEntries(formatter.formatToParts(date)
    .filter(({ type }) => type !== 'literal')
    .map(({ type, value }) => [type, value]));
}

function setValue(id, value) {
  const element = document.getElementById(id);
  if (element) element.textContent = String(value).padStart(2, '0');
}

function updateCountdown() {
  const remaining = target.getTime() - Date.now();
  if (remaining <= 0) {
    countdownUnits.hidden = true;
    const today = bogotaDateKey(new Date());
    status.textContent = today.year === '2027' && today.month === '01' && today.day === '09'
      ? '¡Hoy celebramos nuestro primer año juntos!'
      : 'Nuestro primer aniversario llegó el 9 de enero de 2027.';
    window.clearInterval(timer);
    return;
  }

  const seconds = Math.floor(remaining / 1000);
  setValue('anniversary-days', Math.floor(seconds / 86_400));
  setValue('anniversary-hours', Math.floor((seconds % 86_400) / 3_600));
  setValue('anniversary-minutes', Math.floor((seconds % 3_600) / 60));
  setValue('anniversary-seconds', seconds % 60);
  status.textContent = 'Cada día nos acerca a nuestro primer aniversario.';
}

updateCountdown();
if (target.getTime() > Date.now()) timer = window.setInterval(updateCountdown, 1000);
