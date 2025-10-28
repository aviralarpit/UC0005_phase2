// Access API exposed by preload
const api = window.api;

// State
const state = {
  nodes: new Map(), // nodeId -> { id, ip, port, status, connected, lastSeen, location }
  chats: new Map(), // nodeId -> [ { from, text, ts } ]
  selectedChat: null,
  map: null,
  markers: new Map(), // nodeId -> L.marker
  online: true
};

// UI refs
const nodeCountEl = document.getElementById('nodeCount');
const nodeListEl = document.getElementById('nodeList');
const networkToggleBtn = document.getElementById('networkToggle');
const networkStatusSpan = document.getElementById('networkStatus');
const addNodeBtn = document.getElementById('addNodeBtn');
const nodeModalOverlay = document.getElementById('nodeModalOverlay');
const closeNodeModal = document.getElementById('closeNodeModal');
const cancelNodeBtn = document.getElementById('cancelNodeBtn');
const connectNodeBtn = document.getElementById('connectNodeBtn');
const nodeIdInput = document.getElementById('nodeId');
const nodeIpInput = document.getElementById('nodeIp');
const nodePortInput = document.getElementById('nodePort');

const chatNodeSelect = document.getElementById('chatNodeSelect');
const chatMessages = document.getElementById('chatMessages');
const chatInputArea = document.getElementById('chatInputArea');
const chatInput = document.getElementById('chatInput');
const sendChatBtn = document.getElementById('sendChatBtn');

const statusBtns = document.querySelectorAll('.status-btn');
const centerMapBtn = document.getElementById('centerMapBtn');
const fullscreenBtn = document.getElementById('fullscreenBtn');

// Tabs
const tabBtns = document.querySelectorAll('.tab-btn');
const tabContents = document.querySelectorAll('.tab-content');

// Init
document.addEventListener('DOMContentLoaded', async () => {
  setupMap();
  wireEvents();
  await startDiscovery();
});

// Map init (Leaflet)
function setupMap() {
  state.map = L.map('map', { zoomControl: true }).setView([12.9716, 77.5946], 13);
  L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
    attribution: ''
  }).addTo(state.map);

  // Click behavior: open chat of nearest node within threshold
  state.map.on('click', (e) => {
    const pt = e.latlng;
    const near = findNearestNode(pt, 200); // meters
    if (near) {
      selectChat(near.id);
    }
  });
}

// Haversine utility and nearest node
function distMeters(a, b) {
  const toRad = (x) => x * Math.PI / 180;
  const R = 6371e3;
  const dLat = toRad(b.lat - a.lat);
  const dLon = toRad(b.lon - a.lon);
  const lat1 = toRad(a.lat);
  const lat2 = toRad(b.lat);
  const h = Math.sin(dLat/2)**2 + Math.cos(lat1)*Math.cos(lat2)*Math.sin(dLon/2)**2;
  return 2 * R * Math.asin(Math.sqrt(h));
}
function findNearestNode(latlng, maxMeters=200){
  let best = null, bestD = Infinity;
  for (const n of state.nodes.values()) {
    if (!n.location) continue;
    const d = distMeters({lat: latlng.lat, lon: latlng.lng}, n.location);
    if (d < bestD) { bestD = d; best = n; }
  }
  return bestD <= maxMeters ? best : null;
}

// Wire UI and IPC
function wireEvents() {
  networkToggleBtn.addEventListener('click', async () => {
    const res = await api.toggleNetwork();
    state.online = res.online;
    networkStatusSpan.textContent = `Network: ${state.online ? 'ON' : 'OFF'}`;
  });

  api.onNetwork((s) => {
    state.online = s.online;
    networkStatusSpan.textContent = `Network: ${state.online ? 'ON' : 'OFF'}`;
  });

  // Discovery events
  api.onDiscovered((node) => {
    upsertNode(node);
  });

  // Presence/status updates
  api.onNodePresence((p) => {
    const n = state.nodes.get(p.id);
    if (!n) return;
    n.connected = p.connected;
    upsertNode(n);
  });
  api.onNodeStatus((s) => {
    const n = state.nodes.get(s.id) || { id: s.id };
    Object.assign(n, { status: s.status, location: s.location });
    upsertNode(n);
  });

  // Chat
  api.onChat((m) => {
    const peer = m.fromId === 'me' ? m.toId : m.fromId;
    if (!state.chats.has(peer)) state.chats.set(peer, []);
    state.chats.get(peer).push({ from: m.fromId, text: m.text, ts: m.ts });
    if (state.selectedChat === peer) renderChat(peer);
  });

  // Tabs
  tabBtns.forEach(btn => btn.addEventListener('click', () => {
    tabBtns.forEach(b => b.classList.remove('active'));
    tabContents.forEach(c => c.classList.remove('active'));
    btn.classList.add('active');
    document.querySelector(`.tab-content[data-tab="${btn.dataset.tab}"]`).classList.add('active');
  }));

  // Status controls
  statusBtns.forEach(b => b.addEventListener('click', async () => {
    const s = b.dataset.status;
    await api.setMyStatus(s);
    // Optional: reflect locally or broadcast
  }));

  // Center map
  centerMapBtn.addEventListener('click', () => {
    state.map.flyTo([12.9716, 77.5946], 13, { duration: 0.6 });
  });

  // Fullscreen
  fullscreenBtn.addEventListener('click', () => {
    const el = document.querySelector('.map-container');
    if (!document.fullscreenElement) el.requestFullscreen();
    else document.exitFullscreen();
  });

  // Modal controls
  addNodeBtn.addEventListener('click', () => nodeModalOverlay.style.display = 'flex');
  closeNodeModal.addEventListener('click', () => nodeModalOverlay.style.display = 'none');
  cancelNodeBtn.addEventListener('click', () => nodeModalOverlay.style.display = 'none');
  connectNodeBtn.addEventListener('click', async () => {
    const id = nodeIdInput.value.trim();
    const ip = nodeIpInput.value.trim();
    const port = Number(nodePortInput.value || 8080);
    if (!id || !ip) return;

    await api.connectNode({ id, ip, port });
    nodeModalOverlay.style.display = 'none';
    nodeIdInput.value = '';
    nodeIpInput.value = '';
    nodePortInput.value = '8080';
  });

  // Chat actions
  chatNodeSelect.addEventListener('change', () => {
    const id = chatNodeSelect.value;
    if (!id) return;
    selectChat(id);
  });

  sendChatBtn.addEventListener('click', async () => {
    const txt = chatInput.value.trim();
    if (!txt || !state.selectedChat) return;
    await api.sendChat(state.selectedChat, txt);
    chatInput.value = '';
  });
  chatInput.addEventListener('keydown', async (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      sendChatBtn.click();
    }
  });
}

// Discovery
async function startDiscovery(){
  await api.discoverStart();
}

// Upsert node and refresh UI/map
function upsertNode(node){
  const prev = state.nodes.get(node.id) || {};
  const merged = { ...prev, ...node };
  state.nodes.set(merged.id, merged);
  renderNodes();
  updateMarker(merged);
  updateNodeSelect();
}

// Render node list
function renderNodes(){
  nodeCountEl.textContent = Array.from(state.nodes.values()).filter(n => n.connected).length;
  nodeListEl.innerHTML = '';
  if (state.nodes.size === 0) {
    const empty = document.createElement('div');
    empty.className = 'no-nodes';
    empty.innerHTML = '<i class="fas fa-search"></i><p>No nodes found</p>';
    nodeListEl.appendChild(empty);
    return;
  }
  for (const n of state.nodes.values()){
    const item = document.createElement('div');
    item.className = 'node-item';
    item.dataset.id = n.id;
    item.addEventListener('click', () => {
      focusNodeOnMap(n.id);
      selectChat(n.id);
    });

    const left = document.createElement('div');
    left.className = 'node-left';
    const dot = document.createElement('span');
    dot.className = 'presence-dot' + (n.connected ? ' online' : '');
    const title = document.createElement('div');
    title.innerHTML = `<div class="node-name">${n.id}</div><div class="node-meta">${n.ip || ''}${n.lastSeen ? ' · ' + new Date(n.lastSeen).toLocaleTimeString() : ''}</div>`;
    left.appendChild(dot);
    left.appendChild(title);

    const right = document.createElement('div');
    const chip = document.createElement('span');
    chip.className = 'status-chip ' + (n.status || 'active');
    chip.textContent = (n.status || 'active').charAt(0).toUpperCase() + (n.status || 'active').slice(1);
    right.appendChild(chip);

    item.appendChild(left);
    item.appendChild(right);
    nodeListEl.appendChild(item);
  }
}

// Update chat dropdown
function updateNodeSelect(){
  const prev = chatNodeSelect.value;
  chatNodeSelect.innerHTML = '<option value="">Select Node to Chat</option>';
  for (const n of state.nodes.values()){
    if (!n.connected) continue;
    const opt = document.createElement('option');
    opt.value = n.id;
    opt.textContent = `${n.id} (${n.status || 'active'})`;
    chatNodeSelect.appendChild(opt);
  }
  if (prev && state.nodes.get(prev)?.connected) {
    chatNodeSelect.value = prev;
  }
  chatInputArea.style.display = chatNodeSelect.value ? 'block' : 'none';
}

// Select chat
function selectChat(nodeId){
  state.selectedChat = nodeId;
  chatNodeSelect.value = nodeId;
  renderChat(nodeId);
  chatInputArea.style.display = 'block';
  chatInput.focus();
}

// Render chat
function renderChat(nodeId){
  const msgs = state.chats.get(nodeId) || [];
  if (msgs.length === 0){
    chatMessages.innerHTML = '<div class="no-chat-selected"><i class="fas fa-comment-dots"></i><p>Say hi to start the conversation</p></div>';
    return;
  }
  chatMessages.innerHTML = '';
  for (const m of msgs){
    const wrap = document.createElement('div');
    wrap.className = 'message' + (m.from === 'me' ? ' you' : '');
    const bubble = document.createElement('div');
    bubble.className = 'bubble' + (m.from === 'me' ? ' you' : '');
    bubble.textContent = m.text;
    const meta = document.createElement('div');
    meta.className = 'meta';
    const ts = new Date(m.ts).toLocaleTimeString();
    meta.textContent = ts;
    wrap.appendChild(bubble);
    wrap.appendChild(meta);
    chatMessages.appendChild(wrap);
  }
  chatMessages.scrollTop = chatMessages.scrollHeight;
}

// Marker colors by status
function statusColor(status){
  switch ((status||'active').toLowerCase()){
    case 'alert': return '#f59e0b';
    case 'critical': return '#ef4444';
    case 'emergency': return '#e11d48';
    default: return '#21c55d';
  }
}

// Update or create marker
function updateMarker(node){
  if (!node.location) return;
  const key = node.id;
  const pos = [node.location.lat, node.location.lon];
  let m = state.markers.get(key);
  const color = statusColor(node.status);

  const icon = L.divIcon({
    className: '',
    html: `<div style="width:14px;height:14px;border:2px solid white;border-radius:50%;background:${color};box-shadow:0 0 10px ${color}88"></div>`,
    iconSize: [14,14],
    iconAnchor: [7,7]
  });

  if (!m){
    m = L.marker(pos, { icon }).addTo(state.map);
    m.on('click', () => {
      focusNodeOnMap(node.id);
      selectChat(node.id);
    });
    m.bindPopup(`<b>${node.id}</b><br>Status: ${node.status || 'active'}<br><button id="popup-chat-${node.id}">Open Chat</button>`);
    m.on('popupopen', () => {
      const btn = document.getElementById(`popup-chat-${node.id}`);
      if (btn) btn.onclick = () => selectChat(node.id);
    });
    state.markers.set(key, m);
  } else {
    m.setLatLng(pos);
    m.setIcon(icon);
    if (m.isPopupOpen()) m.setPopupContent(`<b>${node.id}</b><br>Status: ${node.status || 'active'}<br><button id="popup-chat-${node.id}">Open Chat</button>`);
  }
}

// Focus node on map with pulse
function focusNodeOnMap(nodeId){
  const n = state.nodes.get(nodeId);
  if (!n?.location) return;
  const m = state.markers.get(nodeId);
  state.map.flyTo([n.location.lat, n.location.lon], 15, { duration: 0.7 });
  if (!m) return;

  // Pulse highlight
  const el = m.getElement();
  if (!el) return;
  el.classList.add('marker-pulse');
  setTimeout(() => el.classList.remove('marker-pulse'), 1800);
}
