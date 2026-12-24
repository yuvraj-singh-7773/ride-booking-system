import {CONFIG} from './config.js';
import {$, logEvent} from './ui.js';

let client;
let subscription;
let selectedDriver = null;
let receive = () => {};
let everConnected = false;
let useSockJs = false;
let loadingSockJs = false;
function enableSockJsFallback() {
  if (loadingSockJs || useSockJs) return;
  loadingSockJs = true;
  const script = document.createElement('script');
  script.src = '/vendor/sockjs/sockjs.min.js';
  script.onload = () => { useSockJs = true; };
  script.onerror = () => { loadingSockJs = false; };
  document.head.append(script);
}
function status(state, label) {
  $('connection').className = 'connection ' + state;
  $('connection-text').textContent = label;
}
function subscribe() {
  if (subscription && client?.connected) {
    subscription.unsubscribe();
    logEvent('socket', 'STOMP OUT · UNSUBSCRIBE', {driverId: selectedDriver});
  }
  subscription = null;
  if (!client?.connected || selectedDriver == null) return;
  const destination = '/topic/new-ride/' + selectedDriver;
  subscription = client.subscribe(destination, frame => {
    let payload;
    try { payload = JSON.parse(frame.body); } catch { payload = frame.body; }
    logEvent('socket', 'STOMP IN · ' + destination, payload);
    if (payload && typeof payload === 'object') receive(payload);
  });
  logEvent('socket', 'STOMP OUT · SUBSCRIBE ' + destination, {destination});
}
export function selectSocketDriver(id) {
  selectedDriver = id == null || id === '' ? null : String(id);
  subscribe();
}
export function connectSocket(onRide) {
  receive = onRide;
  client = new StompJs.Client({
    // Spring exposes a raw WebSocket transport at the SockJS endpoint's /websocket path.
    webSocketFactory: () => useSockJs
      ? new SockJS(CONFIG.socketUrl)
      : new WebSocket(CONFIG.socketUrl.replace(/^http/, 'ws') + '/websocket'),
    reconnectDelay: 4000,
    connectionTimeout: 7000,
    heartbeatIncoming: 10000,
    heartbeatOutgoing: 10000,
    onConnect: () => {
      everConnected = true;
      status('connected', 'Connected');
      logEvent('socket', 'STOMP IN · CONNECTED', {url: CONFIG.socketUrl});
      subscribe();
    },
    onWebSocketClose: () => {
      subscription = null;
      status(everConnected ? 'reconnecting' : 'offline', everConnected ? 'Reconnecting' : 'Offline');
    },
    onStompError: frame => {
      logEvent('socket', 'STOMP IN · ERROR', {message: frame.headers.message, body: frame.body}, true);
      status('offline', 'Offline');
    },
    onWebSocketError: () => {
      status('offline', 'Offline');
      enableSockJsFallback();
    }
  });
  status('reconnecting', 'Connecting');
  client.activate();
}
export function sendAcceptance(driverId, bookingId) {
  if (!client?.connected) throw new Error('Socket is offline. Reconnect before accepting.');
  const destination = '/app/ride-acceptance';
  const payload = {driverId: Number(driverId), bookingId: Number(bookingId)};
  client.publish({destination, body: JSON.stringify(payload)});
  logEvent('socket', 'STOMP OUT · ' + destination, payload);
}
window.addEventListener('beforeunload', () => { if (client) client.deactivate(); });
