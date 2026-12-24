const runtime = await fetch('/api/console-config')
  .then(response => response.ok ? response.json() : {})
  .catch(() => ({}));

export const CONFIG = {
  restUrl: window.location.origin,
  socketUrl: runtime.socketUrl || (window.location.port === '8085'
    ? 'http://' + window.location.hostname + ':8082/ws-uber'
    : window.location.origin + '/ws-uber'),
  mapStyles: [
    'https://tiles.openfreemap.org/styles/dark',
    'https://tiles.openfreemap.org/styles/fiord',
    'https://tiles.openfreemap.org/styles/liberty'
  ],
  lightMapStyle: 'https://tiles.openfreemap.org/styles/liberty',
  bookingPollMs: 4000,
  movementMs: 5000
};
