import {CONFIG} from './config.js';
import {$, icon, escapeHtml, toast, initLog, parsePoint, pointText} from './ui.js';
import {request} from './api.js';
import {connectSocket, selectSocketDriver, sendAcceptance} from './socket.js';
import {initMap, setPicking, setMapTheme, updateMap, fitMap} from './map.js';

let passengers = [], drivers = [], selectedDriver = null, activeBooking = null;
let pollTimer, movementTimer, movementBase, movementStep = 0, moving = false;
let profileKind = 'passenger', bookingPollBusy = false;
const incoming = new Map();
const accepting = new Set();

function setBusy(button, busy) {
  button.disabled = busy;
  button.setAttribute('aria-busy', String(busy));
}
async function run(button, action) {
  setBusy(button, true);
  try { await action(); } catch (error) { toast(error.message, true); }
  finally { setBusy(button, false); }
}
function optionList(select, items, preferred) {
  const previous = preferred == null ? select.value : String(preferred);
  select.innerHTML = items.length
    ? items.map(item => '<option value="' + Number(item.id) + '">#' + Number(item.id) + ' · ' + escapeHtml(item.name) + '</option>').join('')
    : '<option value="">No profiles yet</option>';
  if (items.some(item => String(item.id) === previous)) select.value = previous;
}
async function loadProfiles() {
  const results = await Promise.allSettled([request('GET', '/api/passengers'), request('GET', '/api/drivers')]);
  if (results[0].status === 'fulfilled') {
    passengers = results[0].value;
    optionList($('passenger'), passengers);
  } else {
    $('passenger').innerHTML = '<option value="">Service unavailable</option>';
    toast(results[0].reason.message, true);
  }
  if (results[1].status === 'fulfilled') {
    drivers = results[1].value;
    optionList($('driver'), drivers);
    selectDriver();
  } else {
    $('driver').innerHTML = '<option value="">Service unavailable</option>';
    toast(results[1].reason.message, true);
  }
}
function selectDriver() {
  stopMovement();
  selectedDriver = drivers.find(driver => String(driver.id) === $('driver').value) || null;
  $('available').disabled = !selectedDriver;
  $('available').checked = Boolean(selectedDriver?.isAvailable);
  $('movement').disabled = !selectedDriver || !selectedDriver.isAvailable;
  $('save-gps').disabled = !selectedDriver;
  $('driver-profile').textContent = selectedDriver
    ? (selectedDriver.vehicleModel || 'Vehicle not set') + ' · ' + (selectedDriver.isAvailable ? 'Available' : 'Unavailable')
    : 'Select or create a driver to manage GPS.';
  selectSocketDriver(selectedDriver?.isAvailable ? selectedDriver.id : null);
  incoming.clear();
  renderIncoming();
  updateMap({gps: null});
}
function setMode(mode) {
  $('workspace').dataset.mode = mode;
  document.querySelectorAll('[data-mode]').forEach(button => {
    if (button.tagName !== 'BUTTON') return;
    button.classList.toggle('active', button.dataset.mode === mode);
    button.setAttribute('aria-pressed', String(button.dataset.mode === mode));
  });
  setPicking(null);
  $('pick-pickup').hidden = mode === 'driver';
  $('pick-dropoff').hidden = mode === 'driver';
  if (mode === 'driver') {
    updateMap({pickup: null, dropoff: null});
    try { updateMap({gps: selectedDriver ? parsePoint($('gps').value) : null}, true); } catch { /* No valid GPS yet. */ }
  } else {
    updateMap({gps: null});
    syncPoints(true);
  }
}
function syncPoints(fit = false) {
  let pickup = null, dropoff = null;
  try { pickup = parsePoint($('pickup').value); } catch { /* Keep invalid input off the map. */ }
  try { dropoff = parsePoint($('dropoff').value); } catch { /* Dropoff may be an address. */ }
  updateMap({pickup, dropoff}, fit);
}
function renderBooking(booking) {
  activeBooking = booking;
  $('booking-id').textContent = 'Booking #' + booking.id;
  const stages = ['PENDING', 'CONFIRMED', 'IN_PROGRESS', 'COMPLETED'];
  const index = stages.indexOf(booking.status);
  [...$('stepper').children].forEach((el, i) => {
    el.classList.toggle('done', index > i);
    el.classList.toggle('current', index === i);
  });
  const driver = drivers.find(item => item.id === booking.driverId);
  const details = booking.status === 'CANCELLED' ? 'Ride cancelled.'
    : booking.driverId ? 'Driver #' + booking.driverId + ' · ' + (booking.driverName || '') +
      (driver?.vehicleModel ? ' · ' + driver.vehicleModel : '')
    : 'Waiting for a driver to accept.';
  $('ride-details').textContent = booking.status.replace('_', ' ') + ' · ' + details;
  if (!['COMPLETED', 'CANCELLED'].includes(booking.status)) {
    const cancel = document.createElement('button');
    cancel.className = 'small-button';
    cancel.textContent = 'Cancel ride';
    cancel.addEventListener('click', () => {
      if (!confirm('Cancel booking #' + booking.id + '?')) return;
      run(cancel, async () => {
        renderBooking(await request('PATCH', '/api/bookings/' + booking.id + '/status?status=CANCELLED'));
        toast('Ride cancelled');
      });
    });
    $('ride-details').append(document.createTextNode(' '), cancel);
  }
  clearTimeout(pollTimer);
  if (!['COMPLETED', 'CANCELLED'].includes(booking.status)) pollTimer = setTimeout(pollBooking, CONFIG.bookingPollMs);
}
async function pollBooking() {
  if (!activeBooking || bookingPollBusy) return;
  const id = activeBooking.id;
  bookingPollBusy = true;
  try {
    const booking = await request('GET', '/api/bookings/' + id);
    if (activeBooking?.id === id) renderBooking(booking);
  } catch {
    if (activeBooking?.id === id) {
      $('ride-details').textContent = 'Status unavailable. Retrying…';
      pollTimer = setTimeout(pollBooking, CONFIG.bookingPollMs);
    }
  } finally { bookingPollBusy = false; }
}
async function findDrivers() {
  const [longitude, latitude] = parsePoint($('pickup').value);
  const radius = Number($('radius').value);
  if (!Number.isFinite(radius) || radius <= 0) throw new Error('Enter a positive search radius.');
  const list = await request('POST', '/api/v1/location/nearbyDrivers', {latitude, longitude, radius});
  $('nearby-count').textContent = list.length + ' found';
  $('nearby-list').innerHTML = list.length ? list.map(driver =>
    '<div class="driver-row">' + icon('car') + '<strong>Driver #' + escapeHtml(driver.driverId) +
    '</strong><span class="mono">' + escapeHtml(pointText([driver.longitude, driver.latitude])) + '</span></div>'
  ).join('') : 'No saved driver locations in this radius.';
  updateMap({drivers: list}, true);
}
async function createBooking() {
  if (!$('passenger').value) throw new Error('Select or create a passenger first.');
  const [longitude, latitude] = parsePoint($('pickup').value);
  const booking = await request('POST', '/api/bookings', {
    passengerId: Number($('passenger').value), driverId: null,
    pickupLocation: pointText([longitude, latitude]),
    pickupLocationLatitude: latitude, pickupLocationLongitude: longitude,
    dropoffLocation: $('dropoff').value.trim(), fare: Number($('fare').value), scheduledPickupTime: null
  });
  renderBooking(booking);
  toast('Booking #' + booking.id + ' created');
  try { await findDrivers(); } catch (error) { toast(error.message, true); }
}
function driverPayload(driver, available) {
  return {name: driver.name, email: driver.email, phoneNumber: driver.phoneNumber,
    licenseNumber: driver.licenseNumber, vehicleModel: driver.vehicleModel,
    vehiclePlateNumber: driver.vehiclePlateNumber, isAvailable: available};
}
async function changeAvailability() {
  if (!selectedDriver) return;
  const driver = selectedDriver, available = $('available').checked;
  $('available').disabled = true;
  try {
    const updated = await request('PUT', '/api/drivers/' + driver.id, driverPayload(driver, available));
    drivers = drivers.map(item => item.id === updated.id ? updated : item);
    selectDriver();
    toast(available ? 'Driver marked available. Save GPS to appear in nearby searches.' :
      'Driver marked unavailable. Saved GPS remains in Redis.');
  } catch (error) { $('available').checked = Boolean(driver.isAvailable); toast(error.message, true); }
  finally { $('available').disabled = !selectedDriver; }
}
async function saveGps(point = parsePoint($('gps').value)) {
  if (!selectedDriver) throw new Error('Select or create a driver first.');
  await request('POST', '/api/v1/location/driverLocation', {
    driverId: String(selectedDriver.id), latitude: point[1], longitude: point[0]
  });
  updateMap({gps: point}, true);
}
function stopMovement() {
  clearInterval(movementTimer);
  movementTimer = null;
  $('movement').checked = false;
}
async function movementTick() {
  if (moving || !selectedDriver || !movementBase) return;
  moving = true;
  try {
    movementStep++;
    const point = [movementBase[0] + Math.sin(movementStep / 5) * .002,
      movementBase[1] + Math.sin(movementStep / 8) * .0015];
    await saveGps(point);
    $('gps').value = pointText(point);
  } catch (error) { stopMovement(); toast(error.message, true); }
  finally { moving = false; }
}
function renderIncoming() {
  const root = $('requests');
  if (!incoming.size) {
    root.className = 'empty-request';
    root.innerHTML = '<span class="empty-icon">' + icon('radio') +
      '</span><strong>Waiting for a ride</strong><p>Available drivers receive requests here in real time.</p>';
    return;
  }
  root.className = '';
  root.innerHTML = [...incoming.values()].map(ride =>
    '<div class="request-card"><div class="subheading"><strong>Booking #' + Number(ride.bookingId) +
    '</strong><span class="tag" data-countdown="' + Number(ride.bookingId) + '"></span></div><p>Pickup ' +
    escapeHtml(ride.pickUpLocationLatitude) + ', ' + escapeHtml(ride.pickUpLocationLongitude) +
    '</p><div class="button-row"><button class="primary-button" data-accept="' + Number(ride.bookingId) +
    '">Accept ride</button><button class="secondary-button" data-dismiss="' + Number(ride.bookingId) +
    '" title="Dismiss this request locally">Decline</button></div></div>'
  ).join('');
  updateCountdowns();
}
function updateCountdowns() {
  document.querySelectorAll('[data-countdown]').forEach(el => {
    const ride = incoming.get(Number(el.dataset.countdown));
    if (!ride) return;
    const seconds = Math.max(0, Math.ceil((ride.received + 30000 - Date.now()) / 1000));
    el.textContent = seconds ? '00:' + String(seconds).padStart(2, '0') : 'Awaiting response';
  });
}
function receiveRide(payload) {
  if (!selectedDriver || !selectedDriver.isAvailable || !Number.isInteger(payload.bookingId)) return;
  incoming.set(payload.bookingId, {...payload, received: Date.now()});
  renderIncoming();
  toast('Incoming booking #' + payload.bookingId);
}
async function acceptRide(id, button) {
  if (!selectedDriver || accepting.has(id)) return;
  const driverId = selectedDriver.id;
  accepting.add(id);
  try {
    sendAcceptance(driverId, id);
    toast('Acceptance sent. Checking booking status…');
    for (let attempt = 0; attempt < 6; attempt++) {
      await new Promise(resolve => setTimeout(resolve, 1000));
      const booking = await request('GET', '/api/bookings/' + id);
      if (booking.driverId === driverId && booking.status !== 'PENDING') {
        incoming.delete(id);
        renderIncoming();
        if (activeBooking?.id === id) renderBooking(booking);
        const updated = await request('GET', '/api/drivers/' + driverId);
        drivers = drivers.map(item => item.id === driverId ? updated : item);
        if (selectedDriver?.id === driverId) selectDriver();
        toast('Booking #' + id + ' confirmed');
        return;
      }
      if (booking.status !== 'PENDING' || booking.driverId) {
        incoming.delete(id); renderIncoming();
        throw new Error(booking.driverId && booking.driverId !== driverId
          ? 'This booking was assigned to another driver.' : 'This booking is no longer available.');
      }
    }
    throw new Error('Acceptance was not confirmed. Check the event log and booking status.');
  } finally { accepting.delete(id); }
}
let incomingPollBusy = false;
async function refreshIncoming() {
  if (incomingPollBusy || !incoming.size) return;
  incomingPollBusy = true;
  try {
    const ids = [...incoming.keys()].filter(id => !accepting.has(id));
    const results = await Promise.allSettled(ids.map(id => request('GET', '/api/bookings/' + id)));
    let changed = false;
    results.forEach((result, index) => {
      const id = ids[index];
      if (result.status === 'fulfilled' && !accepting.has(id) &&
          (result.value.status !== 'PENDING' || result.value.driverId)) {
        changed = incoming.delete(id) || changed;
      }
    });
    if (changed) renderIncoming();
  } finally { incomingPollBusy = false; }
}
function openProfile(kind) {
  profileKind = kind;
  $('dialog-title').textContent = 'Create ' + kind;
  const fields = [['name', 'Name', 'text'], ['email', 'Email', 'email'], ['phoneNumber', 'Phone number', 'tel']];
  if (kind === 'driver') fields.push(['licenseNumber', 'License number', 'text'],
    ['vehicleModel', 'Vehicle model', 'text', true], ['vehiclePlateNumber', 'Vehicle plate', 'text', true]);
  $('profile-fields').innerHTML = fields.map(([name, label, type, optional]) =>
    '<label for="profile-' + name + '">' + label + (optional ? ' · optional' : '') +
    '</label><input id="profile-' + name + '" name="' + name + '" type="' + type + '" ' +
    (optional ? '' : 'required') + '>'
  ).join('');
  $('profile-form').reset();
  $('profile-dialog').showModal();
}
async function createProfile() {
  const data = Object.fromEntries(new FormData($('profile-form')));
  if (profileKind === 'driver') data.isAvailable = true;
  const result = await request('POST', '/api/' + (profileKind === 'driver' ? 'drivers' : 'passengers'), data);
  if (profileKind === 'driver') {
    drivers.push(result); optionList($('driver'), drivers, result.id); selectDriver();
  } else {
    passengers.push(result); optionList($('passenger'), passengers, result.id);
  }
  $('profile-dialog').close();
  toast('Created ' + profileKind + ' #' + result.id);
}

initLog();
$('rest-address').textContent = CONFIG.restUrl;
$('socket-address').textContent = CONFIG.socketUrl;
document.querySelectorAll('button[data-mode]').forEach(button => button.addEventListener('click', () => setMode(button.dataset.mode)));
$('theme-toggle').addEventListener('click', () => {
  const light = document.documentElement.dataset.theme !== 'light';
  document.documentElement.dataset.theme = light ? 'light' : 'dark';
  $('theme-toggle').setAttribute('aria-label', light ? 'Toggle dark theme' : 'Toggle light theme');
  setMapTheme(light);
});
$('pick-pickup').addEventListener('click', () => setPicking('pickup'));
$('pick-dropoff').addEventListener('click', () => setPicking('dropoff'));
$('pick-gps').addEventListener('click', () => { setPicking('GPS'); $('map-frame').scrollIntoView({behavior: 'smooth', block: 'center'}); });
$('fit-map').addEventListener('click', fitMap);
for (const id of ['pickup', 'dropoff']) $(id).addEventListener('change', () => syncPoints(true));
$('gps').addEventListener('change', () => {
  try { updateMap({gps: parsePoint($('gps').value)}, true); } catch { /* Validate on save. */ }
});
$('driver').addEventListener('change', selectDriver);
$('available').addEventListener('change', changeAvailability);
$('save-gps').addEventListener('click', event => run(event.currentTarget, async () => {
  await saveGps(); toast('GPS saved to Redis');
}));
$('movement').addEventListener('change', () => {
  if (!$('movement').checked) { stopMovement(); return; }
  try {
    movementBase = parsePoint($('gps').value); movementStep = 0;
    movementTick(); movementTimer = setInterval(movementTick, CONFIG.movementMs);
  } catch (error) { stopMovement(); toast(error.message, true); }
});
$('booking-form').addEventListener('submit', event => {
  event.preventDefault(); run($('request-ride'), createBooking);
});
$('search-drivers').addEventListener('click', event => run(event.currentTarget, findDrivers));
$('requests').addEventListener('click', event => {
  const accept = event.target.closest('[data-accept]'), dismiss = event.target.closest('[data-dismiss]');
  if (accept) run(accept, () => acceptRide(Number(accept.dataset.accept), accept));
  if (dismiss) { incoming.delete(Number(dismiss.dataset.dismiss)); renderIncoming(); toast('Request declined locally'); }
});
document.querySelectorAll('[data-create]').forEach(button => button.addEventListener('click', () => openProfile(button.dataset.create)));
$('close-dialog').addEventListener('click', () => $('profile-dialog').close());
$('profile-form').addEventListener('submit', event => {
  event.preventDefault(); run(event.currentTarget.querySelector('[type=submit]'), createProfile);
});
setInterval(updateCountdowns, 1000);
setInterval(refreshIncoming, CONFIG.bookingPollMs);
connectSocket(receiveRide);
syncPoints();
initMap((kind, point) => {
  if (kind === 'GPS') { $('gps').value = pointText(point); updateMap({gps: point}); }
  else { $(kind).value = pointText(point); syncPoints(); }
});
loadProfiles();
