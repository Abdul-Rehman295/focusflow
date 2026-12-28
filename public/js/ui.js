// Small shared helpers: escaping, icons, toasts, dialogs, confetti, charts.
import { state } from './store.js';

export const $ = (selector, root = document) => root.querySelector(selector);
export const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];
export const esc = (value) => String(value ?? '').replace(/[&<>"']/g, (c) => (
  { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const PATHS = {
  home: '<path d="M4 11l8-7 8 7v9h-5v-6H9v6H4z"/>',
  board: '<rect x="3" y="4" width="5" height="16" rx="1"/><rect x="10" y="4" width="5" height="11" rx="1"/><rect x="17" y="4" width="4" height="14" rx="1"/>',
  habit: '<circle cx="12" cy="12" r="9"/><path d="M8 12l3 3 5-6"/>',
  focus: '<circle cx="12" cy="13" r="8"/><path d="M12 9v4l3 2M9 2h6"/>',
  cal: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/>',
  chart: '<path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/>',
  journal: '<path d="M6 3h12v18H6a2 2 0 01-2-2V5a2 2 0 012-2zM8 8h6M8 12h6"/>',
  gear: '<path d="M4 8h10M18 8h2M4 16h2M10 16h10"/><circle cx="16" cy="8" r="2"/><circle cx="8" cy="16" r="2"/>',
  play: '<path d="M7 5l12 7-12 7z"/>',
  stop: '<rect x="6" y="6" width="12" height="12" rx="1"/>',
  check: '<path d="M4 12l5 5L20 6"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  dots: '<path d="M5 12h.01M12 12h.01M19 12h.01" stroke-width="3.5"/>',
  x: '<path d="M6 6l12 12M18 6L6 18"/>',
  left: '<path d="M15 5l-7 7 7 7"/>',
  right: '<path d="M9 5l7 7-7 7"/>',
};
export const icon = (name) => `<svg class="i" viewBox="0 0 24 24" aria-hidden="true">${PATHS[name]}</svg>`;

export const empty = (title, text, action = '') => `
  <div class="empty">
    <svg viewBox="0 0 120 80" aria-hidden="true"><circle cx="92" cy="20" r="10" class="a"/>
      <rect x="22" y="22" width="62" height="46" rx="8"/><path d="M34 38h38M34 50h26"/><path class="a" d="M10 68h100"/></svg>
    <h3>${esc(title)}</h3><p>${esc(text)}</p>${action}
  </div>`;

let toastTimer;
export function toast(message) {
  const el = $('#toast');
  el.textContent = message;
  el.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { el.hidden = true; }, 4000);
}

export function notify(title, body) {
  toast(`${title}. ${body}`);
  if ('Notification' in window && Notification.permission === 'granted') new Notification(title, { body });
}

export function celebrate(big = false) {
  if (!state.user?.prefs.gamification || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const layer = document.createElement('div');
  layer.className = 'confetti';
  layer.setAttribute('aria-hidden', 'true');
  const colors = ['#f6d03f', '#ea72b8', '#4f9cff', '#35c48f', '#ffa45c', '#a393ee'];
  for (let i = 0; i < (big ? 90 : 28); i += 1) {
    const piece = document.createElement('i');
    piece.style.cssText = `left:${Math.random() * 100}%;background:${colors[i % colors.length]};animation-delay:${Math.random() * 0.25}s;--drift:${(Math.random() - 0.5) * 160}px`;
    layer.append(piece);
  }
  document.body.append(layer);
  setTimeout(() => layer.remove(), 2200);
}

/** Opens the shared <dialog>. The browser handles focus trapping and Escape. */
export function openDialog(html) {
  const dialog = $('#dialog');
  dialog.innerHTML = `<button type="button" class="icon-btn close" data-act="close" aria-label="Close">${icon('x')}</button>${html}`;
  if (!dialog.open) dialog.showModal();
  return dialog;
}
export const closeDialog = () => $('#dialog').close();

/** Two-step confirmation on the button itself. */
export function confirmed(button, label = 'Click again to confirm') {
  if (button.dataset.sure) return true;
  button.dataset.sure = '1';
  button.textContent = label;
  return false;
}

export const ring = (ratio, label, sub) => {
  const r = 42;
  const c = 2 * Math.PI * r;
  return `<div class="ring"><svg viewBox="0 0 100 100" role="img" aria-label="${esc(`${sub}: ${label}`)}">
    <circle cx="50" cy="50" r="${r}" class="bg"/><circle cx="50" cy="50" r="${r}" class="fg" stroke-dasharray="${c * Math.min(1, ratio)} ${c}"/></svg>
    <div><b>${esc(label)}</b><span>${esc(sub)}</span></div></div>`;
};

export const bars = (items, format = String) => {
  const max = Math.max(1, ...items.map((i) => i.value));
  return `<div class="bars">${items.map((i) => `<div title="${esc(`${i.title}: ${format(i.value)}`)}">
    <span class="bar-track"><i style="height:${(i.value / max) * 100}%"></i></span><small>${esc(i.label)}</small>
    <span class="sr">${esc(`${i.title}: ${format(i.value)}`)}</span></div>`).join('')}</div>`;
};

export const progress = (ratio, color) => `<div class="progress"><i style="width:${Math.min(100, ratio * 100)}%${color ? `;background:${color}` : ''}"></i></div>`;
