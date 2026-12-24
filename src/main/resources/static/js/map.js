import {CONFIG} from './config.js';
import {$, pointText} from './ui.js';

let map, ready = false, grid = false, picking = null, onPick = () => {};
let points = {pickup: null, dropoff: null, gps: null, drivers: []};
let route = null, routeKey = '', routeTimer, routeRequest;
let badge = null, generation = 0;
const markers = new Map();
let visibilityFrame = 0;
let gridBounds = [-74.04, 40.69, -73.95, 40.78];

const carSvg = '<svg class="car-heading" viewBox="0 0 28 42" aria-hidden="true">' +
  '<rect x="2" y="8" width="4" height="8" rx="1" fill="#777"/><rect x="22" y="8" width="4" height="8" rx="1" fill="#777"/>' +
  '<rect x="2" y="28" width="4" height="8" rx="1" fill="#777"/><rect x="22" y="28" width="4" height="8" rx="1" fill="#777"/>' +
  '<path d="M8 2 Q14 0 20 2 Q24 5 24 12 L24 32 Q23 39 19 40 L9 40 Q5 39 4 32 L4 12 Q4 5 8 2Z" fill="#D4D4D4" stroke="#111" stroke-width="1.5"/>' +
  '<path d="M8 10 Q14 7 20 10 L19 16 Q14 14 9 16Z" fill="#555"/>' +
  '<path d="M9 29 Q14 31 19 29 L20 34 Q14 37 8 34Z" fill="#555"/>' +
  '<path d="M7 17 L9 18 L9 27 L7 29Z M21 17 L19 18 L19 27 L21 29Z" fill="#777"/>' +
  '<path d="M9 5 L12 4 M16 4 L19 5" stroke="#aaa" stroke-width="1.5" stroke-linecap="round"/></svg>';

function bearing(from, to) {
  const rad = Math.PI / 180;
  const a = from.lat * rad, b = to[1] * rad, d = (to[0] - from.lng) * rad;
  return (Math.atan2(Math.sin(d) * Math.cos(b),
    Math.cos(a) * Math.sin(b) - Math.sin(a) * Math.cos(b) * Math.cos(d)) / rad + 360) % 360;
}
function markerElement(kind, label) {
  const el = document.createElement('div');
  el.className = 'map-marker ' + kind;
  el.title = label;
  const glyph = document.createElement('span');
  glyph.className = 'marker-glyph';
  if (kind === 'driver' || kind === 'gps') glyph.innerHTML = carSvg;
  el.append(glyph);
  if (kind === 'pickup' || kind === 'dropoff') {
    const text = document.createElement('span');
    text.className = 'marker-label';
    text.textContent = kind === 'pickup' ? 'Pickup' : 'Dropoff';
    el.append(text);
  }
  return el;
}
function allPoints() {
  const items = [];
  for (const kind of ['pickup', 'dropoff', 'gps']) {
    if (points[kind]) items.push({id: kind, kind, point: points[kind], label: kind + ' · ' + pointText(points[kind])});
  }
  for (const driver of points.drivers) {
    const point = [Number(driver.longitude), Number(driver.latitude)];
    if (point.every(Number.isFinite)) items.push({id: 'driver-' + driver.driverId, kind: 'driver', point, label: 'Driver #' + driver.driverId});
  }
  return items;
}
function lineData() {
  const coords = route?.geometry?.coordinates || (points.pickup && points.dropoff ? [points.pickup, points.dropoff] : []);
  return {type: 'FeatureCollection', features: coords.length > 1 ? [{
    type: 'Feature', properties: {}, geometry: {type: 'LineString', coordinates: coords}
  }] : []};
}
function routeMidpoint(coords) {
  const lengths = coords.slice(1).map((p, i) =>
    Math.hypot((p[0] - coords[i][0]) * Math.cos(p[1] * Math.PI / 180), p[1] - coords[i][1]));
  let half = lengths.reduce((sum, n) => sum + n, 0) / 2;
  for (let i = 0; i < lengths.length; i++) {
    if (half <= lengths[i] && lengths[i] > 0) {
      const t = half / lengths[i];
      return coords[i].map((n, j) => n + (coords[i + 1][j] - n) * t);
    }
    half -= lengths[i];
  }
  return coords[Math.floor(coords.length / 2)];
}
function renderRoute() {
  if (!map || !ready) return;
  map.getSource('ride-line')?.setData(lineData());
  if (badge) { badge.remove(); badge = null; }
  if (!route?.geometry?.coordinates?.length) return;
  const el = document.createElement('div');
  el.className = 'route-badge';
  el.textContent = Math.max(1, Math.ceil(route.duration / 60)) + ' min · ' + (route.distance / 1000).toFixed(1) + ' km';
  badge = new maplibregl.Marker({element: el}).setLngLat(routeMidpoint(route.geometry.coordinates)).addTo(map);
  scheduleCarVisibility();
}
function scheduleCarVisibility() {
  if (visibilityFrame || !map) return;
  visibilityFrame = requestAnimationFrame(() => {
    visibilityFrame = 0;
    if (!map) return;
    const obstacles = [...document.querySelectorAll('.panel, .topbar, .maplibregl-marker.pickup, .maplibregl-marker.dropoff, .route-badge, .log-panel')]
      .filter(el => el.getClientRects().length)
      .flatMap(el => [el, ...el.querySelectorAll('.marker-label')])
      .map(el => el.getBoundingClientRect());
    const occupied = [];
    const origin = map.getContainer().getBoundingClientRect();
    for (const [id, entry] of markers) {
      if (!id.startsWith('driver-') && id !== 'gps') continue;
      const p = map.project(entry.marker.getLngLat());
      const x = p.x + origin.left, y = p.y + origin.top;
      const hidden = x < 12 || y < 12 || x > window.innerWidth - 12 || y > window.innerHeight - 12 ||
        obstacles.some(r => x > r.left - 12 && x < r.right + 12 && y > r.top - 12 && y < r.bottom + 12) ||
        occupied.some(q => Math.hypot(x - q.x, y - q.y) < 22);
      entry.marker.getElement().style.visibility = hidden ? 'hidden' : '';
      if (!hidden) occupied.push({x, y});
    }
  });
}
function renderMarkers() {
  if (!map || !ready) return;
  const items = allPoints(), ids = new Set(items.map(item => item.id));
  for (const [id, entry] of markers) {
    if (!ids.has(id)) { entry.marker.remove(); markers.delete(id); }
  }
  for (const item of items) {
    let entry = markers.get(item.id);
    if (!entry) {
      const element = markerElement(item.kind, item.label);
      const marker = new maplibregl.Marker({element}).setLngLat(item.point).addTo(map);
      markers.set(item.id, {marker, point: item.point, token: 0, heading: 0});
      continue;
    }
    if (entry.point[0] === item.point[0] && entry.point[1] === item.point[1]) continue;
    const from = entry.marker.getLngLat(), start = performance.now(), token = ++entry.token;
    if (item.kind === 'driver' || item.kind === 'gps') {
      entry.heading = bearing(from, item.point);
      const car = entry.marker.getElement().querySelector('.car-heading');
      if (car) car.style.transform = 'rotate(' + entry.heading + 'deg)';
    }
    entry.point = item.point;
    function animate(now) {
      if (entry.token !== token || !markers.has(item.id)) return;
      const t = Math.min(1, (now - start) / 350);
      entry.marker.setLngLat([from.lng + (item.point[0] - from.lng) * t, from.lat + (item.point[1] - from.lat) * t]);
      scheduleCarVisibility();
      if (t < 1) requestAnimationFrame(animate);
    }
    requestAnimationFrame(animate);
  }
  scheduleCarVisibility();
}
function renderGrid() {
  const frame = $('map-fallback');
  frame.querySelectorAll('.map-marker,.grid-line,.route-badge').forEach(el => el.remove());
  const [west, south, east, north] = gridBounds;
  const project = p => [100 * (p[0] - west) / (east - west), 100 * (north - p[1]) / (north - south)];
  const coords = lineData().features[0]?.geometry.coordinates;
  if (coords) {
    const line = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    line.setAttribute('class', 'grid-line');
    line.setAttribute('viewBox', '0 0 100 100');
    line.setAttribute('preserveAspectRatio', 'none');
    const path = coords.map(p => project(p).join(',')).join(' ');
    line.innerHTML = '<polyline points="' + path + '" fill="none" stroke="#000" stroke-width="7" vector-effect="non-scaling-stroke"/>' +
      '<polyline points="' + path + '" fill="none" stroke="#fff" stroke-width="3.5" vector-effect="non-scaling-stroke"/>';
    frame.append(line);
    if (route) {
      const [x, y] = project(routeMidpoint(coords));
      const el = document.createElement('div');
      el.className = 'route-badge';
      el.style.left = x + '%'; el.style.top = y + '%';
      el.textContent = Math.max(1, Math.ceil(route.duration / 60)) + ' min · ' + (route.distance / 1000).toFixed(1) + ' km';
      frame.append(el);
    }
  }
  for (const item of allPoints()) {
    const [x, y] = project(item.point);
    const el = markerElement(item.kind, item.label);
    el.style.left = x + '%'; el.style.top = y + '%';
    frame.append(el);
  }
}
function fitGrid() {
  const coords = allPoints().map(item => item.point);
  if (!coords.length) return;
  const xs = coords.map(p => p[0]), ys = coords.map(p => p[1]);
  const cx = (Math.min(...xs) + Math.max(...xs)) / 2, cy = (Math.min(...ys) + Math.max(...ys)) / 2;
  const dx = Math.max((Math.max(...xs) - Math.min(...xs)) * .8, .008);
  const dy = Math.max((Math.max(...ys) - Math.min(...ys)) * .8, .008);
  gridBounds = [cx - dx, cy - dy, cx + dx, cy + dy];
  renderGrid();
}
function useGrid() {
  if (badge) { badge.remove(); badge = null; }
  if (map) { map.remove(); map = null; }
  markers.clear(); ready = false; grid = true;
  $('map').hidden = true;
  $('map-fallback').hidden = false;
  fitGrid();
}
function requestRoute() {
  const key = points.pickup && points.dropoff ? JSON.stringify([points.pickup, points.dropoff]) : '';
  if (key === routeKey) return;
  routeKey = key;
  clearTimeout(routeTimer);
  routeRequest?.abort();
  route = null;
  if (grid) renderGrid(); else renderRoute();
  if (!key || (points.pickup[0] === points.dropoff[0] && points.pickup[1] === points.dropoff[1])) return;
  routeTimer = setTimeout(async () => {
    const controller = new AbortController();
    routeRequest = controller;
    const timeout = setTimeout(() => controller.abort(), 8000);
    try {
      const coordinates = JSON.parse(key).map(p => p.join(',')).join(';');
      const response = await fetch('https://router.project-osrm.org/route/v1/driving/' + coordinates +
        '?overview=full&geometries=geojson', {signal: controller.signal});
      const data = await response.json();
      if (key !== routeKey || data.code !== 'Ok' || !data.routes?.[0]?.geometry?.coordinates?.length) return;
      route = data.routes[0];
      if (grid) renderGrid(); else renderRoute();
      fitMap();
    } catch { /* Keep the straight connection when routing is unavailable. */ }
    finally { clearTimeout(timeout); }
  }, 350);
}
export async function initMap(pick) {
  onPick = pick;
  $('map-frame').addEventListener('click', event => {
    if (!grid || !picking || event.target.closest('button')) return;
    const rect = $('map-frame').getBoundingClientRect();
    const [w, s, e, n] = gridBounds;
    finishPick([w + (event.clientX - rect.left) / rect.width * (e - w), n - (event.clientY - rect.top) / rect.height * (n - s)]);
  });
  await setMapTheme(false);
}
function finishPick(point) {
  if (!picking) return;
  const kind = picking;
  setPicking(null);
  onPick(kind, point);
}
export function setPicking(kind) {
  picking = kind;
  $('map-hint').hidden = !kind;
  $('map-hint').textContent = kind ? 'Click the map to set ' + kind : '';
  $('map-frame').style.cursor = kind ? 'crosshair' : '';
  for (const key of ['pickup', 'dropoff']) $('pick-' + key).classList.toggle('selected', key === kind);
}
export async function setMapTheme(light) {
  const current = ++generation;
  if (badge) { badge.remove(); badge = null; }
  if (map) { map.remove(); map = null; }
  markers.clear(); ready = false; grid = false;
  $('map').hidden = false; $('map-fallback').hidden = true;
  const styles = light ? [CONFIG.lightMapStyle] : CONFIG.mapStyles;
  let style;
  for (const url of styles) {
    try {
      const response = await fetch(url, {signal: AbortSignal.timeout(6000)});
      if (response.ok) { style = await response.json(); break; }
    } catch { /* Try the next public style. */ }
    if (current !== generation) return;
  }
  if (current !== generation) return;
  if (!style || !window.maplibregl) { useGrid(); return; }
  try {
    map = new maplibregl.Map({container: 'map', style, center: points.pickup || [-74.006, 40.7128], zoom: 12, attributionControl: false});
    map.addControl(new maplibregl.NavigationControl({showCompass: false}), 'bottom-right');
    map.addControl(new maplibregl.AttributionControl({compact: true}), 'bottom-right');
    let errors = 0;
    map.on('error', () => { if (++errors > 5 && !ready && current === generation) useGrid(); });
    map.on('click', event => { if (picking) finishPick([event.lngLat.lng, event.lngLat.lat]); });
    map.on('move', scheduleCarVisibility);
    map.on('load', () => {
      if (!map || current !== generation) return;
      ready = true;
      map.addSource('ride-line', {type: 'geojson', data: lineData()});
      map.addLayer({id: 'ride-line-casing', type: 'line', source: 'ride-line',
        layout: {'line-cap': 'round', 'line-join': 'round'}, paint: {'line-color': '#000000', 'line-width': 7}});
      map.addLayer({id: 'ride-line', type: 'line', source: 'ride-line',
        layout: {'line-cap': 'round', 'line-join': 'round'}, paint: {'line-color': '#FFFFFF', 'line-width': 3.5}});
      renderMarkers(); renderRoute(); fitMap();
    });
    setTimeout(() => { if (current === generation && !ready && map) useGrid(); }, 12000);
  } catch { useGrid(); }
}
export function updateMap(changes, fit = false) {
  points = {...points, ...changes};
  requestRoute();
  if (grid) { if (fit) fitGrid(); else renderGrid(); }
  else if (ready && map) { renderMarkers(); renderRoute(); if (fit) fitMap(); }
}
export function fitMap() {
  if (grid) { fitGrid(); return; }
  if (!map || !ready) return;
  const coords = points.pickup && points.dropoff
    ? [points.pickup, ...(route?.geometry?.coordinates || []), points.dropoff]
    : allPoints().map(item => item.point);
  if (!coords.length) return;
  const bounds = new maplibregl.LngLatBounds(coords[0], coords[0]);
  coords.forEach(point => bounds.extend(point));
  const mode = $('workspace').dataset.mode;
  const desktop = window.innerWidth >= 980;
  const padding = desktop ? (mode === 'split' ? {top: 90, bottom: 90, left: 340, right: 340}
    : {top: 90, bottom: 90, left: mode === 'driver' ? 35 : 340, right: mode === 'rider' ? 35 : 340})
    : {top: 110, bottom: Math.round(window.innerHeight * .65), left: 25, right: 25};
  map.fitBounds(bounds, {padding, maxZoom: 14, duration: 500});
}
document.querySelector('body').addEventListener('toggle', scheduleCarVisibility, true);
window.addEventListener('resize', () => { if (map) { map.resize(); scheduleCarVisibility(); } });
