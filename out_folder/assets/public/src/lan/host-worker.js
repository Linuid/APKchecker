// LAN Multiplayer: the host's room server, in a worker of the host's page (lan/host.js starts it),
// so a race being drawn or a track loading on the host never holds up the other players' messages.
// It loads the online server's rooms (server/online.js, through lan/room-loader.js), connects to
// the hub's /hub with the token (the hub is the device's own: lan/lan.js) and passes the hub's
// frames to them (lan/room-host.js). Every second it tells the hub what to broadcast on the LAN:
// the room, as the room list shows it (null: none yet).
//   page -> worker  { t: 'start', hub: 'ws://127.0.0.1:41730/hub?token=...', base: the page's address }
//   worker -> page  { t: 'ready' } (the hub has it), or { t: 'error', message } (it couldn't start,
//                   or the hub went: the players with it)
import { VERSION } from '../version.js';
import { RoomHost } from './room-host.js';
import { loadOnline } from './room-loader.js';

const BEACON_EVERY = 1000;           // ms

self.addEventListener('message', async ({ data }) => {
  if (data?.t !== 'start') return;
  try {
    const Online = await loadOnline({ base: data.base });
    const online = new Online({ root: '' });
    const hub = new WebSocket(data.hub);
    hub.binaryType = 'arraybuffer';
    const host = new RoomHost(online, (frame) => {
      if (hub.readyState === WebSocket.OPEN) hub.send(frame);
    }, { app: VERSION });
    let beacons = 0;
    hub.addEventListener('message', (e) => {
      if (typeof e.data !== 'string') host.frame(e.data);
    });
    hub.addEventListener('open', () => {
      beacons = setInterval(() => hub.send(JSON.stringify({ beacon: host.beacon() })), BEACON_EVERY);
      self.postMessage({ t: 'ready' });
    });
    hub.addEventListener('close', () => {
      clearInterval(beacons);
      host.closeAll();
      self.postMessage({ t: 'error', message: 'The LAN hub closed.' });
    });
  } catch (error) {
    self.postMessage({ t: 'error', message: error.message });
  }
});
