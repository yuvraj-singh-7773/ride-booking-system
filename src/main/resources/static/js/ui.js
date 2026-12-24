export const $ = id => document.getElementById(id);
export const icon = name => '<svg class="icon" aria-hidden="true"><use href="#i-' + name + '"/></svg>';
export const escapeHtml = value => String(value ?? '').replace(/[&<>"']/g, char => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
})[char]);

export function toast(message, error = false) {
  const element = document.createElement('div');
  element.className = 'toast' + (error ? ' error' : '');
  element.textContent = message;
  $('toasts').append(element);
  setTimeout(() => element.remove(), 4500);
}

const events = [];
let restCount = 0, socketCount = 0, restCode = '';
function renderLog() {
  const filter = $('log-filter').value;
  $('rest-chip').textContent = 'REST' + (restCode ? ' ' + restCode : '') + ' · ' + restCount;
  $('socket-chip').textContent = 'STOMP · ' + socketCount;
  $('log-count').textContent = events.length + (events.length === 1 ? ' event' : ' events');
  const visible = events.filter(event => filter === 'all' || event.kind === filter || (filter === 'error' && event.error));
  $('log-entries').innerHTML = visible.length ? visible.map(event =>
    '<details class="log-entry' + (event.error ? ' error' : '') + '"><summary><span>' +
    escapeHtml(event.time) + '</span><strong>' + escapeHtml(event.title) + '</strong></summary><pre>' +
    escapeHtml(JSON.stringify(event.payload, null, 2)) + '</pre></details>'
  ).join('') : '<p class="detail-line">No matching events.</p>';
}
export function logEvent(kind, title, payload, error = false) {
  if (kind === 'rest') {
    restCount++;
    restCode = title.match(/ · (\d{3}) · /)?.[1] || 'ERR';
  }
  if (kind === 'socket') socketCount++;
  events.unshift({kind, title, payload, error, time: new Date().toLocaleTimeString()});
  if (events.length > 150) events.pop();
  renderLog();
}
export function initLog() {
  $('log-filter').addEventListener('change', renderLog);
  $('clear-log').addEventListener('click', () => {
    events.length = 0;
    restCount = 0; socketCount = 0; restCode = '';
    renderLog();
  });
  renderLog();
}
export function parsePoint(text) {
  const parts = String(text).split(',').map(part => part.trim());
  if (parts.length !== 2 || parts.some(part => part === '')) throw new Error('Enter coordinates as latitude, longitude.');
  const [lat, lng] = parts.map(Number);
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 85 || Math.abs(lng) > 180) {
    throw new Error('Coordinates must be valid latitude and longitude values (latitude within ±85°).');
  }
  return [lng, lat];
}
export const pointText = point => point[1].toFixed(4) + ', ' + point[0].toFixed(4);
