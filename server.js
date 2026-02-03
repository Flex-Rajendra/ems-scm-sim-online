/**
 * =====================================================
 * EMS Supply Chain Simulation Trainer - WebSocket Server
 * -----------------------------------------------------
 * - Rooms (create/join/leave)
 * - Host controls scenario/level/mode/timer
 * - Team roles and lever synchronization
 * - Server-synced timer (Level 3) with auto-submit trigger
 * - Leaderboard storage per room
 *
 * NOTE (MVP): Simulation runs on host browser. Server just stores and broadcasts.
 * For production: move simulation + scoring to server and validate submissions.
 * =====================================================
 */

const http = require('http');
const path = require('path');
const fs = require('fs');
const WebSocket = require('ws');

const PORT = process.env.PORT || 8080;

// Simple static server for index.html, styles.css, app.js
const server = http.createServer((req, res) => {
  let filePath = '.' + (req.url === '/' ? '/index.html' : req.url);
  const ext = path.extname(filePath).toLowerCase();

  const mime = {
    '.html': 'text/html',
    '.css': 'text/css',
    '.js': 'application/javascript',
    '.json': 'application/json'
  };

  fs.readFile(filePath, (err, content) => {
    if (err) {
      res.writeHead(404);
      res.end('Not found');
      return;
    }
    res.writeHead(200, { 'Content-Type': mime[ext] || 'text/plain' });
    res.end(content);
  });
});

const wss = new WebSocket.Server({ server });

// ---------------- In-memory store ----------------
const rooms = new Map(); // roomId -> room

function randRoomId(){
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let out = '';
  for(let i=0;i<6;i++) out += chars[Math.floor(Math.random()*chars.length)];
  return out;
}

function nowIso(){ return new Date().toISOString(); }

function defaultLevers(){
  return {
    customer: { serviceTier: 'standard', pullInPct: 0 },
    planning: { planningMode: 'smoothed', safetyStockLevel: 'medium', forecastBiasPct: 0, frozenHorizonWeeks: 0, allocationRule: 'none' },
    mdm: { moq: 200, leadTimeWeeks: 4, approvalDelayWeeks: 0, dualSourceToggle: false },
    procurement: { orderFrequency: 'weekly', expedite: false, expediteRmUnits: 100, bufferBuyUnits: 0, splitSourcingPct: 0 },
    logistics: { premiumFreight: false, premiumRmUnits: 100, lanePriority: 'standard' },
    factory: { overtimePct: 0, yieldRecovery: false, buildMixPriority: 'balanced' }
  };
}

function newRoom(hostClientId, hostName){
  const id = randRoomId();
  return {
    id,
    hostClientId,
    level: 'l1',
    mode: 'individual',
    scenarioId: 'S01',
    horizonWeeks: 12,
    timerMinutes: 15,
    lockRoles: true,
    participants: [ { clientId: hostClientId, name: hostName, role: 'host', joinedAt: nowIso() } ],
    leversByRole: defaultLevers(),
    committedRoles: {},
    timer: { enabled:false, remainingSec:0, running:false },
    leaderboard: [],
    lastResults: null,
    createdAt: nowIso(),
    updatedAt: nowIso()
  };
}

function broadcast(roomId, payload){
  const room = rooms.get(roomId);
  if(!room) return;
  const msg = JSON.stringify(payload);
  for(const client of wss.clients){
    if(client.readyState === WebSocket.OPEN && client.roomId === roomId){
      client.send(msg);
    }
  }
}

function send(ws, payload){
  if(ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(payload));
}

function roomState(room){
  return {
    id: room.id,
    level: room.level,
    mode: room.mode,
    scenarioId: room.scenarioId,
    horizonWeeks: room.horizonWeeks,
    timerMinutes: room.timerMinutes,
    lockRoles: room.lockRoles,
    participants: room.participants,
    leversByRole: room.leversByRole,
    committedRoles: room.committedRoles,
    timer: room.timer,
    leaderboard: room.leaderboard,
    lastResults: room.lastResults
  };
}

function syncRoom(room){
  room.updatedAt = nowIso();
  broadcast(room.id, { type:'room_state', roomState: roomState(room) });
}

function assignRole(room, clientId, role){
  const p = room.participants.find(x => x.clientId === clientId);
  if(p){
    p.role = role;
    room.updatedAt = nowIso();
    broadcast(room.id, { type:'role_assigned', clientId, role });
    syncRoom(room);
  }
}

// ---------------- Timer loop (server authoritative) ----------------
setInterval(() => {
  for(const room of rooms.values()){
    if(room.level !== 'l3') continue;
    if(!room.timer.running) continue;

    room.timer.remainingSec = Math.max(0, (room.timer.remainingSec||0) - 1);

    broadcast(room.id, { type:'timer_tick', timer: room.timer });

    if(room.timer.remainingSec <= 0){
      room.timer.running = false;
      broadcast(room.id, { type:'timer_tick', timer: room.timer });
      // Auto-submit trigger: host should submit results from UI.
      // We broadcast an event that host can react to if you extend client.
      broadcast(room.id, { type:'event', name:'timer_elapsed' });
    }
  }
}, 1000);

// ---------------- WebSocket handling ----------------
wss.on('connection', (socket) => {
  socket.clientId = 'c_' + Math.random().toString(36).slice(2,10);
  socket.roomId = null;
  socket.name = 'Player';

  send(socket, { type:'hello_ack', clientId: socket.clientId });

  socket.on('message', (data) => {
    let msg;
    try { msg = JSON.parse(data.toString()); }
    catch { return send(socket, { type:'error', message:'Invalid JSON' }); }

    const type = msg.type;

    // basic
    if(type === 'hello'){
      socket.name = (msg.name || 'Player').toString().slice(0,40);
      return;
    }

    // create room
    if(type === 'create_room'){
      const name = (msg.name || socket.name || 'Host').toString().slice(0,40);
      const room = newRoom(socket.clientId, name);
      rooms.set(room.id, room);

      socket.roomId = room.id;
      send(socket, { type:'room_created', roomId: room.id, roomState: roomState(room) });
      return;
    }

    // join room
    if(type === 'join_room'){
      const roomId = (msg.roomId || '').toString().toUpperCase();
      const name = (msg.name || socket.name || 'Player').toString().slice(0,40);
      const room = rooms.get(roomId);
      if(!room) return send(socket, { type:'error', message:'Room not found' });

      socket.roomId = roomId;
      socket.name = name;

      // pick a default role (first available functional role else observer)
      const roles = ['planning','customer','mdm','procurement','logistics','factory'];
      const used = new Set(room.participants.map(p=>p.role));
      const assignedRole = roles.find(r=>!used.has(r)) || 'observer';

      room.participants.push({ clientId: socket.clientId, name, role: assignedRole, joinedAt: nowIso() });
      room.updatedAt = nowIso();

      send(socket, { type:'room_joined', roomId, assignedRole, roomState: roomState(room) });
      syncRoom(room);
      return;
    }

    // leave room
    if(type === 'leave_room'){
      const room = rooms.get(socket.roomId);
      if(room){
        room.participants = room.participants.filter(p => p.clientId !== socket.clientId);
        // if host left, pick a new host
        if(room.hostClientId === socket.clientId){
          const next = room.participants[0];
          if(next){
            room.hostClientId = next.clientId;
            assignRole(room, next.clientId, 'host');
          } else {
            rooms.delete(room.id);
          }
        }
        if(rooms.has(room.id)) syncRoom(room);
      }
      socket.roomId = null;
      return;
    }

    // require room
    const room = rooms.get(socket.roomId);
    if(!room) return send(socket, { type:'error', message:'Not in a room' });

    const isHost = room.hostClientId === socket.clientId;

    // host-only configuration
    if(type === 'set_level'){
      if(!isHost) return send(socket, { type:'error', message:'Host only' });
      room.level = msg.level;
      // timer reset when leaving L3
      if(room.level !== 'l3') room.timer = { enabled:false, remainingSec:0, running:false };
      syncRoom(room);
      return;
    }

    if(type === 'set_mode'){
      if(!isHost) return send(socket, { type:'error', message:'Host only' });
      room.mode = msg.mode;
      room.committedRoles = {};
      syncRoom(room);
      return;
    }

    if(type === 'set_scenario'){
      if(!isHost) return send(socket, { type:'error', message:'Host only' });
      room.scenarioId = msg.scenarioId;
      room.committedRoles = {};
      syncRoom(room);
      return;
    }

    if(type === 'set_horizon'){
      if(!isHost) return send(socket, { type:'error', message:'Host only' });
      room.horizonWeeks = Math.max(6, Math.min(20, Number(msg.horizonWeeks || 12)));
      syncRoom(room);
      return;
    }

    if(type === 'set_timer_minutes'){
      if(!isHost) return send(socket, { type:'error', message:'Host only' });
      room.timerMinutes = Math.max(5, Math.min(30, Number(msg.timerMinutes || 15)));
      syncRoom(room);
      return;
    }

    if(type === 'set_lock_roles'){
      if(!isHost) return send(socket, { type:'error', message:'Host only' });
      room.lockRoles = !!msg.lockRoles;
      syncRoom(room);
      return;
    }

    if(type === 'start_session'){
      if(!isHost) return send(socket, { type:'error', message:'Host only' });
      room.committedRoles = {};
      // L3 timer starts
      if(room.level === 'l3'){
        room.timer = { enabled:true, remainingSec: room.timerMinutes * 60, running:true };
      } else {
        room.timer = { enabled:false, remainingSec:0, running:false };
      }
      syncRoom(room);
      broadcast(room.id, { type:'timer_tick', timer: room.timer });
      return;
    }

    if(type === 'reset_room'){
      if(!isHost) return send(socket, { type:'error', message:'Host only' });
      room.leversByRole = defaultLevers();
      room.committedRoles = {};
      room.lastResults = null;
      room.timer = { enabled:false, remainingSec:0, running:false };
      room.leaderboard = [];
      syncRoom(room);
      broadcast(room.id, { type:'leaderboard', entries: [] });
      return;
    }

    // leverage updates: in team mode, enforce role lock (host can edit all)
    if(type === 'set_lever'){
      const { role, key, value } = msg;
      if(!role || !key) return;

      const participant = room.participants.find(p => p.clientId === socket.clientId);
      const myRole = participant ? participant.role : 'observer';

      if(!isHost && room.mode === 'team' && room.lockRoles && myRole !== role){
        return send(socket, { type:'error', message:'Role locked: you can only edit your assigned role.' });
      }

      if(!room.leversByRole[role]) room.leversByRole[role] = {};
      room.leversByRole[role][key] = value;
      room.committedRoles[role] = false;
      syncRoom(room);
      return;
    }

    if(type === 'set_all_levers'){
      if(!isHost) return send(socket, { type:'error', message:'Host only' });
      room.leversByRole = msg.leversByRole || defaultLevers();
      room.committedRoles = {};
      syncRoom(room);
      return;
    }

    if(type === 'commit_role'){
      const role = msg.role;
      const participant = room.participants.find(p => p.clientId === socket.clientId);
      const myRole = participant ? participant.role : 'observer';
      if(room.mode !== 'team') return;
      if(role !== myRole) return send(socket, { type:'error', message:'You can only commit your own role.' });
      if(myRole === 'host' || myRole === 'observer') return send(socket, { type:'error', message:'Not a functional role.' });
      room.committedRoles[myRole] = true;
      syncRoom(room);
      return;
    }

    // Results submission from host
    if(type === 'submit_results'){
      if(!isHost) return send(socket, { type:'error', message:'Host only' });
      const payload = msg.payload || {};
      room.lastResults = payload.results || null;

      // update leaderboard (keep last 20)
      if(payload.summary && payload.summary.score != null){
        room.leaderboard.unshift({
          name: payload.name || 'Team',
          scenarioId: payload.scenarioId || room.scenarioId,
          score: payload.summary.score,
          otif: payload.summary.otif,
          dio: payload.summary.dio,
          bw: payload.summary.bw,
          cost: payload.summary.cost,
          at: nowIso()
        });
        room.leaderboard = room.leaderboard.slice(0, 20);
      }

      room.committedRoles = {};
      syncRoom(room);
      if(room.lastResults) broadcast(room.id, { type:'results', results: room.lastResults });
      broadcast(room.id, { type:'leaderboard', entries: room.leaderboard });
      return;
    }

    return;
  });

  socket.on('close', () => {
    const room = rooms.get(socket.roomId);
    if(room){
      room.participants = room.participants.filter(p => p.clientId !== socket.clientId);
      if(room.hostClientId === socket.clientId){
        const next = room.participants[0];
        if(next){
          room.hostClientId = next.clientId;
          assignRole(room, next.clientId, 'host');
        } else {
          rooms.delete(room.id);
          return;
        }
      }
      syncRoom(room);
    }
  });
});

server.listen(PORT, () => {
  console.log(`Server running: http://localhost:${PORT}`);
  console.log(`WebSocket: ws://localhost:${PORT}`);
});
