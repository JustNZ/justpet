// Shared empty/error surfaces. Keep untrusted error text out of markup contexts.
import { esc } from './core.js';
import { icon } from './icons.js';
import { t } from './i18n.js';

function pageError(tab, error) {
  return `<div class="card app-error" role="status">${icon('alert')}<h3>${esc(t('page.loadError'))}</h3><p class="mut">${esc(error)}</p><button class="act" data-action="goto-tab" data-tab="${esc(tab)}">${esc(t('device.retry'))}</button></div>`;
}
export { pageError };
