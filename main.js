const { app, BrowserWindow, ipcMain } = require('electron');
const path = require('path');
// For real networking, add ws/dgram and implement actual sockets.
// const dgram = require('dgram');
// const WebSocket = require('ws');

let mainWindow;
let simulatedOnline = true;

// In-memory registries
const nodes = new Map(); // nodeId -> { id, ip, port, status, lastSeen, connected, location }
const connections = new Map(); // nodeId -> connection (mock)
let discoveryTimer = null;
let myStatus = 'active';

// Demo seeds
const demoPeers = [
  { id: 'Unit_A1', ip: '192.168.0.21', port: 8080, status: 'active', location: { lat: 12.9716, lon: 77.5946 } },
  { id: 'Unit_B3', ip: '192.168.0.23', port: 8080, status: 'alert', location: { lat: 12.978, lon: 77.6012 } },
  { id: 'Unit_C2', ip: '192.168.0.24', port: 8080, status: 'critical', location: { lat: 12.9662, lon: 77.5921 } }
];

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1200,
    height: 800,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false
    }
  });
  mainWindow.loadFile('index.html');
}

app.whenReady().then(() => {
  createWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});

// Network toggle
ipcMain.handle('net:toggle', () => {
  simulatedOnline = !simulatedOnline;
  mainWindow.webContents.send('net:state', { online: simulatedOnline });
  return { online: simulatedOnline };
});
ipcMain.handle('net:get', () => ({ online: simulatedOnline }));

// Logging
ipcMain.handle('log:add', (_e, msg) => {
  console.log('[LOG]', msg);
});

// Discovery (simulated)
ipcMain.handle('node:discover:start', () => {
  if (discoveryTimer) return true;
  // Simulate discovering peers over time
  let idx = 0;
  discoveryTimer = setInterval(() => {
    if (!simulatedOnline) return;
    if (idx >= demoPeers.length) return;

    const n = demoPeers[idx++];
    const now = new Date().toISOString();
    const node = {
      id: n.id, ip: n.ip, port: n.port, status: n.status, lastSeen: now,
      connected: false, location: n.location
    };
    nodes.set(node.id, node);
    mainWindow.webContents.send('node:discovered', node);
  }, 1400);
  return true;
});
ipcMain.handle('node:discover:stop', () => {
  if (discoveryTimer) clearInterval(discoveryTimer);
  discoveryTimer = null;
  return true;
});

// Connect/disconnect (simulated)
ipcMain.handle('node:connect', (_e, node) => {
  const record = nodes.get(node.id) || { ...node, lastSeen: new Date().toISOString() };
  record.connected = true;
  nodes.set(record.id, record);
  connections.set(record.id, { mock: true, since: Date.now() });

  // Notify presence + status
  mainWindow.webContents.send('node:presence', { id: record.id, connected: true });
  mainWindow.webContents.send('node:status', { id: record.id, status: record.status, location: record.location });

  // Simulate periodic heartbeat updating lastSeen and location jitter
  record._hb = setInterval(() => {
    if (!record.connected) return;
    record.lastSeen = new Date().toISOString();
    if (record.location) {
      // Slight random walk
      record.location.lat += (Math.random() - 0.5) * 0.0008;
      record.location.lon += (Math.random() - 0.5) * 0.0008;
    }
    mainWindow.webContents.send('node:status', { id: record.id, status: record.status, location: record.location });
  }, 3500);

  return { ok: true, node: record };
});

ipcMain.handle('node:disconnect', (_e, id) => {
  const rec = nodes.get(id);
  if (rec && rec._hb) clearInterval(rec._hb);
  if (rec) rec.connected = false;
  connections.delete(id);
  mainWindow.webContents.send('node:presence', { id, connected: false });
  return { ok: true };
});

// My status
ipcMain.handle('me:status', (_e, status) => {
  myStatus = status;
  // Optionally broadcast to peers
  return { ok: true };
});

// Chat routing (simulated per-connection)
ipcMain.handle('chat:send', (_e, { toId, text }) => {
  const rec = nodes.get(toId);
  if (!rec || !rec.connected || !simulatedOnline) {
    // Could queue offline
    setTimeout(() => {
      mainWindow.webContents.send('chat:recv', {
        fromId: toId,
        toId: 'me',
        text: '[AutoReply] Node temporarily unreachable.',
        ts: new Date().toISOString()
      });
    }, 300);
    return { queued: true };
  }

  // Echo back as if the node responded
  setTimeout(() => {
    mainWindow.webContents.send('chat:recv', {
      fromId: 'me',
      toId,
      text,
      ts: new Date().toISOString()
    });
  }, 120);

  setTimeout(() => {
    mainWindow.webContents.send('chat:recv', {
      fromId: toId,
      toId: 'me',
      text: 'Acknowledged.',
      ts: new Date().toISOString()
    });
  }, 700);

  return { delivered: true };
});

// WebRTC signaling relay (demo loopback)
ipcMain.handle('rtc:signal:send', (_e, { toId, data }) => {
  // In production, forward to actual target over socket.
  // Here, simply reflect it back tagged with toId for demo.
  setTimeout(() => {
    mainWindow.webContents.send('rtc:signal:recv', { fromId: toId, data });
  }, 200);
  return { ok: true };
});
