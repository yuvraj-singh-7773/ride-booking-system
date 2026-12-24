// Change these two addresses to point the console at another environment.
export const CONFIG = {
  restUrl: window.location.port === '8085' ? window.location.origin : 'http://' + window.location.hostname + ':8085',
  socketUrl: 'http://' + window.location.hostname + ':8082/ws-uber',
  mapStyles: [
    'https://tiles.openfreemap.org/styles/dark',
    'https://tiles.openfreemap.org/styles/fiord',
    'https://tiles.openfreemap.org/styles/liberty'
  ],
  lightMapStyle: 'https://tiles.openfreemap.org/styles/liberty',
  bookingPollMs: 4000,
  movementMs: 5000
};
