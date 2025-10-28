const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('api', {
  toggleNetwork: () => ipcRenderer.invoke('net:toggle'),
  getNetwork: () => ipcRenderer.invoke('net:get'),
  onNetwork: (cb) => ipcRenderer.on('net:state', (_, s) => cb(s)),

  discoverStart: () => ipcRenderer.invoke('node:discover:start'),
  discoverStop: () => ipcRenderer.invoke('node:discover:stop'),
  onDiscovered: (cb) => ipcRenderer.on('node:discovered', (_, n) => cb(n)),

  connectNode: (node) => ipcRenderer.invoke('node:connect', node),
  disconnectNode: (id) => ipcRenderer.invoke('node:disconnect', id),
  onNodePresence: (cb) => ipcRenderer.on('node:presence', (_, p) => cb(p)),
  onNodeStatus: (cb) => ipcRenderer.on('node:status', (_, s) => cb(s)),
  setMyStatus: (status) => ipcRenderer.invoke('me:status', status),

  sendChat: (toId, text) => ipcRenderer.invoke('chat:send', { toId, text }),
  onChat: (cb) => ipcRenderer.on('chat:recv', (_, m) => cb(m)),

  // WebRTC signaling (relayed via main)
  rtcSignalSend: (toId, data) => ipcRenderer.invoke('rtc:signal:send', { toId, data }),
  onRtcSignal: (cb) => ipcRenderer.on('rtc:signal:recv', (_, p) => cb(p)),

  log: (msg) => ipcRenderer.invoke('log:add', msg)
});
