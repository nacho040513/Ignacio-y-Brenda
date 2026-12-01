let toastHost = null;
let toastTimer = null;
let toastElement = null;
let confirmElement = null;

function ensureToastHost() {
  if (toastHost && toastHost.isConnected) return toastHost;
  toastHost = document.createElement('div');
  toastHost.className = 'app-toast-host';
  toastHost.setAttribute('aria-live', 'polite');
  toastHost.setAttribute('role', 'status');
  document.body.append(toastHost);
  return toastHost;
}

export function showToast(message, { tone = 'success', duration = 3400 } = {}) {
  if (!message) return;
  const host = ensureToastHost();
  if (!toastElement || !toastElement.isConnected) {
    toastElement = document.createElement('div');
    toastElement.className = 'app-toast';
    toastElement.addEventListener('pointerenter', () => {
      if (toastTimer) { window.clearTimeout(toastTimer); toastTimer = null; }
    });
    toastElement.addEventListener('pointerleave', () => {
      toastTimer = window.setTimeout(hideToast, 1800);
    });
    host.replaceChildren(toastElement);
  }
  toastElement.textContent = message;
  toastElement.dataset.tone = tone;
  if (toastTimer) window.clearTimeout(toastTimer);
  requestAnimationFrame(() => {
    toastElement.classList.add('is-visible');
  });
  toastTimer = window.setTimeout(hideToast, duration);
}

function hideToast() {
  if (!toastElement) return;
  toastElement.classList.remove('is-visible');
  toastTimer = null;
}

function ensureConfirmDialog() {
  if (confirmElement && confirmElement.isConnected) return confirmElement;
  const dialog = document.createElement('dialog');
  dialog.className = 'app-confirm-dialog';
  dialog.innerHTML = `
    <form method="dialog" class="app-confirm-dialog__form">
      <h2 class="app-confirm-dialog__title"></h2>
      <p class="app-confirm-dialog__description"></p>
      <div class="app-confirm-dialog__actions">
        <button class="app-confirm-dialog__cancel" type="submit" value="cancel">Conservar</button>
        <button class="app-confirm-dialog__confirm" type="submit" value="confirm">Eliminar</button>
      </div>
    </form>`;
  dialog.addEventListener('click', (event) => {
    if (event.target === dialog) dialog.close('cancel');
  });
  document.body.append(dialog);
  confirmElement = dialog;
  return dialog;
}

export async function confirmDialog({
  title = '¿Confirmar acción?',
  description = 'Esta acción no se puede deshacer.',
  confirmLabel = 'Eliminar',
  cancelLabel = 'Cancelar',
  destructive = true
} = {}) {
  const dialog = ensureConfirmDialog();
  dialog.querySelector('.app-confirm-dialog__title').textContent = title;
  dialog.querySelector('.app-confirm-dialog__description').textContent = description;
  const confirmButton = dialog.querySelector('.app-confirm-dialog__confirm');
  const cancelButton = dialog.querySelector('.app-confirm-dialog__cancel');
  confirmButton.textContent = confirmLabel;
  cancelButton.textContent = cancelLabel;
  confirmButton.dataset.destructive = String(destructive);
  dialog.returnValue = 'cancel';
  dialog.showModal();
  await new Promise((resolve) => dialog.addEventListener('close', resolve, { once: true }));
  return dialog.returnValue === 'confirm';
}
