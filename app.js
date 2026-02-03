/* =====================================================
   EMS Supply Chain Simulation Trainer (Online Team Play)
   Front-end (index.html + styles.css + app.js)

   Features:
   - Online rooms via WebSocket (create/join/leave)
   - Host/Trainer controls scenario, level, timer, run/submit
   - Team mode: each role edits ONLY its levers (host can edit all)
   - Individual mode: player can run own simulation; leaderboard is per room
   - KPIs: OTIF, DIO (FG+RM), Bullwhip
   - Level 3 timer with server-synced countdown + auto-submit

   NOTE: For training MVP, simulation runs in browser.
         For production-grade anti-cheat, move simulate()+score() to server.
   ===================================================== */

// ---------------- Scenario library (compact; 30 scenarios) ----------------
const SCENARIOS = [
  { id:'S01', name:'Stable Demand, Late Ordering', levels:['l1','l2'], tags:['planning','fundamentals'], brief:'Ordering/release is late → pipeline gap. Learn cadence and backlog.' , defaults:{ horizon:12, dioCap:65 }, events:[{week:2, type:'receipt_shift', shiftWeeks:1, visible:true }]},
  { id:'S02', name:'Customer Pull-in Spike', levels:['l1','l2','l3'], tags:['demand','bullwhip'], brief:'Demand spike for 2 weeks. Recover OTIF without DIO ballooning.', defaults:{ horizon:12, dioCap:65 }, events:[{week:4, type:'demand_mult', mult:1.4, duration:2, visible:true }]},
  { id:'S03', name:'Demand Drop + Excess', levels:['l1','l2'], tags:['demand','dio'], brief:'Demand drops. Prevent DIO explosion and avoid over-correction.', defaults:{ horizon:12, dioCap:70 }, events:[{week:4, type:'demand_mult', mult:0.7, duration:4, visible:true }]},
  { id:'S04', name:'Supplier Lead Time Increase', levels:['l2','l3'], tags:['supply','mdm'], brief:'Lead time increases. Fix master data and adjust policy.', defaults:{ horizon:14, dioCap:60 }, events:[{week:3, type:'lt_change', lt:6, visible:true }]},
  { id:'S05', name:'MOQ Trap', levels:['l2','l3'], tags:['mdm','moq','dio'], brief:'MOQ jumps. Control bullwhip and DIO under governance delays.', defaults:{ horizon:12, dioCap:60 }, events:[{week:2, type:'moq_change', moq:800, visible:true }]},
  { id:'S06', name:'Transit Variability', levels:['l1','l2','l3'], tags:['logistics','variability'], brief:'Transit becomes variable. Balance buffers vs premium freight.', defaults:{ horizon:12, dioCap:60 }, events:[{week:3, type:'variability', var:'high', visible:true }]},
  { id:'S07', name:'Factory Capacity Reduction', levels:['l2','l3'], tags:['factory','capacity'], brief:'Capacity drops. Use overtime & prioritization correctly.', defaults:{ horizon:12, dioCap:60 }, events:[{week:4, type:'cap_drop', cap:90, duration:3, visible:true }]},
  { id:'S08', name:'Yield Degradation', levels:['l2','l3'], tags:['factory','yield'], brief:'Yield drops. Output declines and RM burns faster.', defaults:{ horizon:12, dioCap:60 }, events:[{week:3, type:'yield_drop', yield:92, duration:4, visible:true }]},
  { id:'S09', name:'Reactive Planning (Bullwhip)', levels:['l2','l3'], tags:['planning','bullwhip'], brief:'Reactive ordering amplifies variance. Switch to policy-based stability.', defaults:{ horizon:12, dioCap:60 }, events:[{week:2, type:'force_planning_mode', mode:'reactive', visible:true }]},
  { id:'S10', name:'MDM Approval Delay', levels:['l2','l3'], tags:['governance','mdm'], brief:'Approvals add delay. Plan earlier and stabilize.', defaults:{ horizon:12, dioCap:60 }, events:[{week:3, type:'approval_delay', weeks:2, visible:true }]},
  { id:'S11', name:'Supplier Reliability Collapse', levels:['l3'], tags:['risk','supply'], brief:'Supplier OTD drops. Build survival plan without cost/DIO blow-up.', defaults:{ horizon:16, dioCap:60 }, events:[{week:4, type:'otd_drop', otd:70, visible:true }]},
  { id:'S12', name:'Critical Component Constraint', levels:['l3'], tags:['shortage','allocation'], brief:'Weekly RM supply cap creates shortage. Allocation strategy becomes key.', defaults:{ horizon:16, dioCap:60 }, events:[{week:3, type:'supply_cap', cap:50, duration:8, visible:true }]},
  { id:'S13', name:'Premium Freight Cost Trap', levels:['l3'], tags:['logistics','cost'], brief:'Premium freight is tempting. Optimize minimum-cost OTIF recovery.', defaults:{ horizon:16, dioCap:60 }, events:[{week:3, type:'variability', var:'medium', visible:true }]},
  { id:'S14', name:'Positive Forecast Bias', levels:['l3'], tags:['planning','dio'], brief:'Over-forecast silently inflates DIO. Detect and correct.', defaults:{ horizon:16, dioCap:60 }, events:[{week:2, type:'forecast_bias', bias:15, visible:true }]},
  { id:'S15', name:'Negative Forecast Bias', levels:['l3'], tags:['planning','otif'], brief:'Under-forecast creates chronic OTIF loss. Choose buffers vs overtime.', defaults:{ horizon:16, dioCap:60 }, events:[{week:2, type:'forecast_bias', bias:-15, visible:true }]},
  { id:'S16', name:'ECO Cutover + Obsolescence', levels:['l3'], tags:['mdm','lifecycle'], brief:'ECO cutoff makes old RM obsolete. Run-down & stop-buys discipline.', defaults:{ horizon:16, dioCap:60 }, events:[{week:5, type:'eco_cutoff', cutoffWeek:7, visible:true }]},
  { id:'S17', name:'Wrong LT Master (Hidden)', levels:['l3'], tags:['mdm','masterdata'], brief:'Actual LT changes but system assumes old LT. Diagnose and correct.', defaults:{ horizon:16, dioCap:60 }, events:[{week:3, type:'lt_change', lt:6, visible:false }]},
  { id:'S18', name:'Two Customers Allocation War', levels:['l3'], tags:['customer','allocation'], brief:'Shortage + penalty customer. Allocation impacts score and business.', defaults:{ horizon:16, dioCap:60 }, events:[{week:4, type:'supply_cap', cap:70, duration:4, visible:true }]},
  { id:'S19', name:'Capacity + Yield Double Hit', levels:['l3'], tags:['factory','multi'], brief:'Capacity and yield drop together. Choose recovery sequence.', defaults:{ horizon:16, dioCap:60 }, events:[{week:4, type:'cap_drop', cap:90, duration:3, visible:true },{week:4, type:'yield_drop', yield:93, duration:4, visible:true }]},
  { id:'S20', name:'Price Break vs DIO', levels:['l3'], tags:['procurement','finance'], brief:'Discount tempts big buy. Avoid DIO and write-off traps.', defaults:{ horizon:16, dioCap:60 }, events:[{week:3, type:'price_break', threshold:2000, discountPct:10, visible:true }]},
  { id:'S21', name:'Pull-in + Supplier Delay', levels:['l3'], tags:['multi','demand','supply'], brief:'Demand spike plus LT increase. Stabilize orders and bridge gaps.', defaults:{ horizon:16, dioCap:60 }, events:[{week:4,type:'demand_mult',mult:1.4,duration:2,visible:true},{week:5,type:'lt_change',lt:6,visible:true }]},
  { id:'S22', name:'Demand Drop + MOQ + Approvals', levels:['l3'], tags:['multi','dio','governance'], brief:'Demand drop while MOQ increases and approvals slow. Stop DIO explosion.', defaults:{ horizon:16, dioCap:55 }, events:[{week:3,type:'moq_change',moq:800,visible:true},{week:3,type:'approval_delay',weeks:2,visible:true},{week:4,type:'demand_mult',mult:0.7,duration:4,visible:true}]},
  { id:'S23', name:'ECO + Excess + Wrong LT', levels:['l3'], tags:['multi','mdm','lifecycle'], brief:'ECO cutoff + over-forecast + hidden LT change. Fix truth, run-down.', defaults:{ horizon:16, dioCap:55 }, events:[{week:2,type:'forecast_bias',bias:15,visible:true},{week:3,type:'lt_change',lt:6,visible:false},{week:5,type:'eco_cutoff',cutoffWeek:7,visible:true}]},
  { id:'S24', name:'Customs Hold + Variability', levels:['l3'], tags:['logistics','multi'], brief:'Customs delays + variability. Premium freight cannot fix bottleneck alone.', defaults:{ horizon:16, dioCap:60 }, events:[{week:3,type:'variability',var:'high',visible:true},{week:4,type:'customs',weeks:2,duration:3,visible:true}]},
  { id:'S25', name:'Line Stop Threat + Shortage', levels:['l3'], tags:['factory','line-stop','multi'], brief:'RM shortage threatens line stop penalty. Prevent stop with minimal cost.', defaults:{ horizon:16, dioCap:60 }, events:[{week:4,type:'supply_cap',cap:50,duration:4,visible:true},{week:5,type:'line_stop_rule',rmThreshold:35,visible:true}]},
  { id:'S26', name:'Bullwhip Explosion + Noise', levels:['l3'], tags:['planning','bullwhip','multi'], brief:'Demand noise + reactive planning. Achieve stability target.', defaults:{ horizon:16, dioCap:60 }, events:[{week:2,type:'demand_noise',pct:25,visible:true},{week:2,type:'force_planning_mode',mode:'reactive',visible:true}]},
  { id:'S27', name:'Dual Source Delay + Supplier Fail', levels:['l3'], tags:['risk','governance','multi'], brief:'Supplier fails while dual source approval takes time. Survive the gap.', defaults:{ horizon:16, dioCap:60 }, events:[{week:3,type:'otd_drop',otd:70,visible:true},{week:3,type:'dual_source_delay',weeks:3,visible:true}]},
  { id:'S28', name:'Capacity + Changeover + Penalty Customer', levels:['l3'], tags:['factory','customer','multi'], brief:'Tight capacity and high changeovers. Prioritize penalty customer.', defaults:{ horizon:16, dioCap:60 }, events:[{week:4,type:'cap_drop',cap:95,duration:5,visible:true},{week:4,type:'changeover',loss:'high',visible:true}]},
  { id:'S29', name:'Excess + Obsolescence + New Ramp', levels:['l3'], tags:['lifecycle','planning','multi'], brief:'Old excess faces cutoff while new ramp under-forecast creates shortage.', defaults:{ horizon:16, dioCap:60 }, events:[{week:2,type:'excess_rm',add:200,visible:true},{week:6,type:'eco_cutoff',cutoffWeek:8,visible:true},{week:4,type:'new_ramp',mult:1.2,duration:6,visible:true}]},
  { id:'S30', name:'Perfect Storm Capstone', levels:['l3'], tags:['capstone','multi','cost'], brief:'Demand pull-in + hidden LT shock + yield loss. Timed and scored.', defaults:{ horizon:16, dioCap:65 }, events:[{week:4,type:'demand_mult',mult:1.5,duration:2,visible:true},{week:5,type:'lt_change',lt:7,visible:false},{week:6,type:'yield_drop',yield:92,duration:4,visible:true}]}
];

// ---------------- Costs (shown in L3) ----------------
const COSTS = { fgCogs: 100, rmValue: 60, expeditePerRm: 8, premiumPerRm: 12, lineStopPerWeek: 25000 };

// ---------------- DOM helpers ----------------
const $ = (id) => document.getElementById(id);
const els = {
  // room
  playerName: $('playerName'),
  myRole: $('myRole'),
  roomCode: $('roomCode'),
  serverUrl: $('serverUrl'),
  btnCreateRoom: $('btnCreateRoom'),
  btnJoinRoom: $('btnJoinRoom'),
  btnLeaveRoom: $('btnLeaveRoom'),
  roomStatus: $('roomStatus'),
  participants: $('participants'),

  // host controls
  scenarioSelect: $('scenarioSelect'),
  horizonWeeks: $('horizonWeeks'),
  timerMinutes: $('timerMinutes'),
  lockRoles: $('lockRoles'),
  scenarioBrief: $('scenarioBrief'),
  chipRow: $('chipRow'),

  // header
  btnStart: $('btnStart'),
  btnRun: $('btnRun'),
  btnReset: $('btnReset'),
  timerBox: $('timerBox'),
  timerValue: $('timerValue'),

  // levers + charts
  leverWrap: $('leverWrap'),
  btnDefaults: $('btnDefaults'),
  btnBaseline: $('btnBaseline'),
  btnExport: $('btnExport'),

  // KPIs
  kpiOtif: $('kpiOtif'),
  kpiDio: $('kpiDio'),
  kpiBw: $('kpiBw'),
  kpiCost: $('kpiCost'),
  costCard: $('costCard'),

  // leaderboard
  leaderboard: $('leaderboard'),

  // charts
  chart1: $('chart1'),
  chart2: $('chart2'),
  chart3: $('chart3'),

  myInstructions: $('myInstructions')
};

// ---------------- State ----------------
let ws = null;
let client = {
  id: null,
  roomId: null,
  name: '',
  role: 'observer',
  isHost: false
};

let room = {
  id: null,
  level: 'l1',
  mode: 'individual',
  scenarioId: 'S01',
  horizonWeeks: 12,
  timerMinutes: 15,
  lockRoles: true,
  participants: [],
  leversByRole: {},
  committedRoles: {},
  timer: { enabled: false, remainingSec: 0, running: false },
  leaderboard: []
};

// Levers defaults
const defaultLevers = {
  customer: { serviceTier: 'standard', pullInPct: 0 },
  planning: { planningMode: 'smoothed', safetyStockLevel: 'medium', forecastBiasPct: 0, frozenHorizonWeeks: 0, allocationRule: 'none' },
  mdm: { moq: 200, leadTimeWeeks: 4, approvalDelayWeeks: 0, dualSourceToggle: false },
  procurement: { orderFrequency: 'weekly', expedite: false, expediteRmUnits: 100, bufferBuyUnits: 0, splitSourcingPct: 0 },
  logistics: { premiumFreight: false, premiumRmUnits: 100, lanePriority: 'standard' },
  factory: { overtimePct: 0, yieldRecovery: false, buildMixPriority: 'balanced' }
};

// Role UI config
const roleConfig = {
  customer: { title:'Customer', badge:'Demand side', fields:[
    { key:'serviceTier', label:'Service Tier', type:'select', options:['standard','premium'] },
    { key:'pullInPct', label:'Pull-in % (informational)', type:'number', min:0, max:50, step:5 }
  ]},
  planning: { title:'Planning', badge:'Policy & buffers', fields:[
    { key:'planningMode', label:'Planning Mode', type:'select', options:['reactive','smoothed','policy_rop_out'] },
    { key:'safetyStockLevel', label:'Safety Stock', type:'select', options:['low','medium','high'] },
    { key:'forecastBiasPct', label:'Forecast Bias %', type:'number', min:-20, max:20, step:1 },
    { key:'frozenHorizonWeeks', label:'Frozen Horizon (weeks)', type:'number', min:0, max:6, step:1 },
    { key:'allocationRule', label:'Allocation Rule', type:'select', options:['none','priority_customer_first','proportional'] }
  ]},
  mdm: { title:'MDM', badge:'Master data', fields:[
    { key:'moq', label:'MOQ (RM)', type:'number', min:50, max:2000, step:50 },
    { key:'leadTimeWeeks', label:'Supplier LT (weeks)', type:'number', min:1, max:12, step:1 },
    { key:'approvalDelayWeeks', label:'Approval Delay (weeks)', type:'number', min:0, max:4, step:1 },
    { key:'dualSourceToggle', label:'Dual Source Enabled', type:'select', options:['false','true'] }
  ]},
  procurement: { title:'Procurement', badge:'Ordering behavior', fields:[
    { key:'orderFrequency', label:'Order Frequency', type:'select', options:['weekly','monthly'] },
    { key:'bufferBuyUnits', label:'Buffer Buy (RM)', type:'number', min:0, max:1000, step:50 },
    { key:'expedite', label:'Use Expedite', type:'select', options:['false','true'] },
    { key:'expediteRmUnits', label:'Expedite Qty (RM)', type:'number', min:0, max:500, step:10 },
    { key:'splitSourcingPct', label:'Split Sourcing %', type:'number', min:0, max:80, step:10 }
  ]},
  logistics: { title:'Logistics', badge:'Inbound movement', fields:[
    { key:'premiumFreight', label:'Use Premium Freight', type:'select', options:['false','true'] },
    { key:'premiumRmUnits', label:'Premium Qty (RM)', type:'number', min:0, max:500, step:10 },
    { key:'lanePriority', label:'Lane Priority', type:'select', options:['standard','priority'] }
  ]},
  factory: { title:'Factory', badge:'Capacity & yield', fields:[
    { key:'overtimePct', label:'Overtime %', type:'number', min:0, max:25, step:5 },
    { key:'yieldRecovery', label:'Yield Recovery Action', type:'select', options:['false','true'] },
    { key:'buildMixPriority', label:'Build Mix Priority', type:'select', options:['balanced','priority_customer_first'] }
  ]}
};

// Enabled keys by level
const levelEnabled = {
  l1: { customer:['serviceTier'], planning:['safetyStockLevel'], mdm:[], procurement:[], logistics:[], factory:['overtimePct'] },
  l2: { customer:['serviceTier'], planning:['planningMode','safetyStockLevel','forecastBiasPct'], mdm:['moq','leadTimeWeeks','approvalDelayWeeks'], procurement:['orderFrequency','expedite','expediteRmUnits'], logistics:['premiumFreight','premiumRmUnits'], factory:['overtimePct','yieldRecovery'] },
  l3: { customer:['serviceTier'], planning:['planningMode','safetyStockLevel','forecastBiasPct','frozenHorizonWeeks','allocationRule'], mdm:['moq','leadTimeWeeks','approvalDelayWeeks','dualSourceToggle'], procurement:['orderFrequency','bufferBuyUnits','expedite','expediteRmUnits','splitSourcingPct'], logistics:['premiumFreight','premiumRmUnits','lanePriority'], factory:['overtimePct','yieldRecovery','buildMixPriority'] }
};

// ---------------- Utility ----------------
function escapeHtml(str){
  return String(str || '').replace(/[&<>"']/g, s => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[s]));
}
function clamp(x,a,b){ return Math.max(a, Math.min(b, x)); }
function mean(arr){ return arr.length ? arr.reduce((s,v)=>s+v,0)/arr.length : 0; }
function variance(arr){ if(arr.length<2) return 0; const m=mean(arr); return mean(arr.map(v=>(v-m)*(v-m))); }
function formatPct(x){ return `${x.toFixed(1)}%`; }
function formatNum(x){ return `${x.toFixed(1)}`; }
function formatMoney(x){ return `$${x.toFixed(0)}`; }

function getScenario(){
  return SCENARIOS.find(s => s.id === room.scenarioId) || SCENARIOS[0];
}

function setCostVisibility(){
  els.costCard.style.display = (room.level === 'l3') ? 'block' : 'none';
  els.timerBox.style.display = (room.level === 'l3') ? 'block' : 'none';
}

function updateHeaderButtons(){
  const connected = !!ws && ws.readyState === WebSocket.OPEN && !!client.roomId;
  const host = client.isHost;

  els.btnStart.disabled = !(connected && host);
  els.btnReset.disabled = !(connected && host);

  if(room.mode === 'team' && !host){
    els.btnRun.textContent = 'Commit Role Inputs';
    els.btnRun.disabled = !(connected && client.role !== 'observer');
  } else {
    els.btnRun.textContent = 'Run / Submit';
    els.btnRun.disabled = !(connected && host);
  }

  // side host controls
  els.scenarioSelect.disabled = !(connected && host);
  els.horizonWeeks.disabled = !(connected && host);
  els.timerMinutes.disabled = !(connected && host);
  els.lockRoles.disabled = !(connected && host);
  els.btnDefaults.disabled = !(connected && (host || room.mode==='individual'));
  els.btnBaseline.disabled = !(connected && (host || room.mode==='individual'));
  els.btnExport.disabled = !(connected && !!room.lastResults);
}

// ---------------- WebSocket client ----------------
function connectWS(){
  const url = (els.serverUrl.value || '').trim();
  if(!url){ alert('Enter Server URL'); return; }

  ws = new WebSocket(url);
  els.roomStatus.textContent = `Connecting to ${url} ...`;

  ws.onopen = () => {
    els.roomStatus.textContent = 'Connected. Create or join a room.';
    send({ type:'hello', name: (els.playerName.value||'').trim() || 'Player' });
  };

  ws.onmessage = (event) => {
    const msg = JSON.parse(event.data);
    handleServerMessage(msg);
  };

  ws.onclose = () => {
    els.roomStatus.textContent = 'Disconnected.';
    client.id = null; client.roomId = null; client.isHost = false; client.role = 'observer';
    room.id = null;
    renderParticipants();
    updateHeaderButtons();
  };

  ws.onerror = () => {
    els.roomStatus.textContent = 'WebSocket error. Check server URL and network.';
  };
}

function send(payload){
  if(!ws || ws.readyState !== WebSocket.OPEN) return;
  ws.send(JSON.stringify(payload));
}

function createRoom(){
  if(!ws || ws.readyState !== WebSocket.OPEN) connectWS();
  setTimeout(() => {
    const name = (els.playerName.value||'').trim() || 'Host';
    send({ type:'create_room', name });
  }, 200);
}

function joinRoom(){
  if(!ws || ws.readyState !== WebSocket.OPEN) connectWS();
  setTimeout(() => {
    const code = (els.roomCode.value||'').trim().toUpperCase();
    const name = (els.playerName.value||'').trim() || 'Player';
    if(!code){ alert('Enter Room Code'); return; }
    send({ type:'join_room', roomId: code, name });
  }, 200);
}

function leaveRoom(){
  send({ type:'leave_room' });
  client.roomId = null; client.isHost = false; client.role = 'observer';
  room.id = null;
  els.roomStatus.textContent = 'Left room.';
  renderParticipants();
  updateHeaderButtons();
}

function handleServerMessage(msg){
  switch(msg.type){
    case 'hello_ack':
      client.id = msg.clientId;
      break;

    case 'room_created':
      client.roomId = msg.roomId;
      client.isHost = true;
      client.role = 'host';
      els.roomCode.value = msg.roomId;
      els.myRole.value = 'host';
      els.btnLeaveRoom.disabled = false;
      els.roomStatus.textContent = `Room created: ${msg.roomId}. You are Host.`;
      // initialize room state
      applyRoomState(msg.roomState);
      break;

    case 'room_joined':
      client.roomId = msg.roomId;
      client.isHost = false;
      client.role = msg.assignedRole || 'observer';
      els.myRole.value = client.role;
      els.btnLeaveRoom.disabled = false;
      els.roomStatus.textContent = `Joined room: ${msg.roomId} as ${client.role}.`;
      applyRoomState(msg.roomState);
      break;

    case 'room_state':
      applyRoomState(msg.roomState);
      break;

    case 'role_assigned':
      if(msg.clientId === client.id){
        client.role = msg.role;
        els.myRole.value = client.role;
        els.roomStatus.textContent = `Role updated: ${client.role}`;
        renderLevers();
        updateHeaderButtons();
      }
      break;

    case 'timer_tick':
      // server authoritative timer
      room.timer = msg.timer;
      renderTimer();
      break;

    case 'results':
      room.lastResults = msg.results;
      renderKPIs(room.lastResults);
      renderCharts(room.lastResults);
      break;

    case 'leaderboard':
      room.leaderboard = msg.entries || [];
      renderLeaderboard();
      break;

    case 'error':
      alert(msg.message || 'Server error');
      break;

    default:
      break;
  }
}

function applyRoomState(s){
  if(!s) return;
  // apply core
  room.id = s.id;
  room.level = s.level;
  room.mode = s.mode;
  room.scenarioId = s.scenarioId;
  room.horizonWeeks = s.horizonWeeks;
  room.timerMinutes = s.timerMinutes;
  room.lockRoles = s.lockRoles;
  room.participants = s.participants || [];
  room.leversByRole = s.leversByRole || JSON.parse(JSON.stringify(defaultLevers));
  room.committedRoles = s.committedRoles || {};
  room.timer = s.timer || {enabled:false, remainingSec:0, running:false};
  room.leaderboard = s.leaderboard || [];
  room.lastResults = s.lastResults || null;

  // reflect UI
  setLevelUI(room.level);
  setModeUI(room.mode);
  els.scenarioSelect.value = room.scenarioId;
  els.horizonWeeks.value = room.horizonWeeks;
  els.timerMinutes.value = room.timerMinutes;
  els.lockRoles.checked = !!room.lockRoles;

  renderScenarioBrief();
  renderParticipants();
  renderLevers();
  setCostVisibility();
  renderTimer();
  renderLeaderboard();
  updateHeaderButtons();
}

// ---------------- Level & Mode UI ----------------
function setLevelUI(level){
  document.querySelectorAll('[data-level]').forEach(b => b.classList.toggle('active', b.dataset.level===level));
}
function setModeUI(mode){
  document.querySelectorAll('[data-mode]').forEach(b => b.classList.toggle('active', b.dataset.mode===mode));
}

function hostSetLevel(level){
  if(!client.isHost) return;
  send({ type:'set_level', level });
}
function hostSetMode(mode){
  if(!client.isHost) return;
  send({ type:'set_mode', mode });
}

// ---------------- Scenario UI ----------------
function renderScenarioList(){
  els.scenarioSelect.innerHTML = '';
  // host can still choose any scenario; clients follow room state
  SCENARIOS.forEach(s => {
    const opt = document.createElement('option');
    opt.value = s.id;
    opt.textContent = `${s.id} — ${s.name}`;
    els.scenarioSelect.appendChild(opt);
  });
  els.scenarioSelect.value = room.scenarioId;
}

function renderScenarioBrief(){
  const s = getScenario();
  els.scenarioBrief.textContent = s.brief;
  els.chipRow.innerHTML = '';
  s.tags.forEach(t => {
    const chip = document.createElement('span');
    chip.className = 'chip';
    chip.textContent = t;
    els.chipRow.appendChild(chip);
  });
}

function hostChangeScenario(){
  if(!client.isHost) return;
  const id = els.scenarioSelect.value;
  send({ type:'set_scenario', scenarioId: id });
}

function hostChangeHorizon(){
  if(!client.isHost) return;
  send({ type:'set_horizon', horizonWeeks: Number(els.horizonWeeks.value || 12) });
}

function hostChangeTimer(){
  if(!client.isHost) return;
  send({ type:'set_timer_minutes', timerMinutes: Number(els.timerMinutes.value || 15) });
}

function hostToggleLock(){
  if(!client.isHost) return;
  send({ type:'set_lock_roles', lockRoles: !!els.lockRoles.checked });
}

// ---------------- Participants / Roles ----------------
function renderParticipants(){
  if(!room.participants || !room.participants.length){
    els.participants.innerHTML = '<div class="hint">No participants yet.</div>';
    return;
  }
  const html = room.participants.map(p => {
    const isYou = p.clientId === client.id;
    return `
      <div class="p">
        <div class="name ${isYou ? 'you':''}">${escapeHtml(p.name)} ${isYou ? '(you)':''}</div>
        <div class="role">${escapeHtml(p.role)}</div>
      </div>
    `;
  }).join('');
  els.participants.innerHTML = html;
}

// ---------------- Levers rendering ----------------
function canEditRole(roleKey){
  if(client.isHost) return true;
  if(room.mode === 'individual') return true;
  if(room.mode === 'team'){
    if(!room.lockRoles) return true;
    return client.role === roleKey;
  }
  return false;
}

function renderLevers(){
  const enabled = levelEnabled[room.level] || levelEnabled.l1;
  els.leverWrap.innerHTML = '';

  Object.keys(roleConfig).forEach(roleKey => {
    const cfg = roleConfig[roleKey];
    const editable = canEditRole(roleKey);

    const card = document.createElement('div');
    card.className = 'role-card' + (!editable ? ' readonly' : '');

    const head = document.createElement('div');
    head.className = 'role-head';
    const committed = !!room.committedRoles[roleKey];
    const badgeTxt = committed ? `${cfg.badge} • committed` : cfg.badge;
    head.innerHTML = `<div class="role-title">${cfg.title}</div><div class="badge">${badgeTxt}</div>`;
    card.appendChild(head);

    const grid = document.createElement('div');
    grid.className = 'role-grid';
    const allowedKeys = new Set(enabled[roleKey] || []);

    cfg.fields.forEach(field => {
      if(!allowedKeys.has(field.key)) return;

      const wrap = document.createElement('label');
      wrap.className = 'field';
      wrap.innerHTML = `<span>${field.label}</span>`;

      let input;
      const id = `lever_${roleKey}_${field.key}`;

      if(field.type === 'select'){
        input = document.createElement('select');
        input.id = id;
        field.options.forEach(optVal => {
          const opt = document.createElement('option');
          opt.value = optVal;
          opt.textContent = optVal;
          input.appendChild(opt);
        });
      } else {
        input = document.createElement('input');
        input.id = id;
        input.type = 'number';
        input.min = field.min;
        input.max = field.max;
        input.step = field.step;
      }

      // current value from room state
      const current = (room.leversByRole?.[roleKey]?.[field.key] ?? defaultLevers[roleKey][field.key]);
      input.value = (typeof current === 'boolean') ? String(current) : current;

      if(!editable) input.disabled = true;

      input.addEventListener('change', () => {
        if(!canEditRole(roleKey)) return;
        let val = input.value;
        if(val === 'true' || val === 'false') val = (val === 'true');
        else if(input.tagName === 'INPUT') val = Number(val);
        // update local
        room.leversByRole[roleKey][field.key] = val;
        // send to server
        send({ type:'set_lever', role: roleKey, key: field.key, value: val });
      });

      wrap.appendChild(input);
      grid.appendChild(wrap);
    });

    card.appendChild(grid);
    els.leverWrap.appendChild(card);
  });

  // instructions
  if(room.mode === 'team' && !client.isHost){
    els.myInstructions.innerHTML = `<b>Instructions:</b> You are <b>${escapeHtml(client.role)}</b>. Update your levers and click <b>Commit Role Inputs</b>. Host runs the round.`;
  } else if(client.isHost){
    els.myInstructions.innerHTML = `<b>Host:</b> Assign roles, select scenario/level, then press <b>Start Session</b>. Run a round after teams commit. You can also unlock role panels if needed.`;
  } else {
    els.myInstructions.innerHTML = `<b>Instructions:</b> In Individual mode you can adjust levers freely, but only Host can submit to room leaderboard.`;
  }
}

// ---------------- KPI rendering ----------------
function renderKPIs(results){
  if(!results){
    els.kpiOtif.textContent='—'; els.kpiDio.textContent='—'; els.kpiBw.textContent='—'; els.kpiCost.textContent='—';
    return;
  }
  const s = results.summary;
  els.kpiOtif.textContent = formatPct(s.otifAvg);
  els.kpiDio.textContent = `${formatNum(s.dioAvg)} days`;
  els.kpiBw.textContent = formatNum(s.bwAvg);
  if(room.level === 'l3') els.kpiCost.textContent = formatMoney(s.totalCost);
  else els.kpiCost.textContent = '—';

  // simple color hints
  const dioCap = getScenario().defaults?.dioCap ?? 60;
  els.kpiOtif.style.color = (s.otifAvg >= 95 ? 'var(--good)' : s.otifAvg >= 90 ? 'var(--warn)' : 'var(--bad)');
  els.kpiDio.style.color = (s.dioAvg <= dioCap ? 'var(--good)' : s.dioAvg <= dioCap*1.15 ? 'var(--warn)' : 'var(--bad)');
  els.kpiBw.style.color = (s.bwAvg <= 2 ? 'var(--good)' : s.bwAvg <= 3 ? 'var(--warn)' : 'var(--bad)');
}

// ---------------- Leaderboard ----------------
function renderLeaderboard(){
  if(!room.leaderboard || !room.leaderboard.length){
    els.leaderboard.innerHTML = '<div class="hint">No submissions yet.</div>';
    return;
  }
  const rows = room.leaderboard.slice(0,10).map((e,i)=>`
    <tr>
      <td>${i+1}</td>
      <td>${escapeHtml(e.name)}</td>
      <td>${e.scenarioId}</td>
      <td><b>${e.score}</b></td>
      <td>${formatPct(e.otif)}</td>
      <td>${formatNum(e.dio)}</td>
      <td>${formatNum(e.bw)}</td>
      <td>${formatMoney(e.cost)}</td>
    </tr>
  `).join('');
  els.leaderboard.innerHTML = `
    <table>
      <thead>
        <tr>
          <th>#</th><th>Name</th><th>Scenario</th><th>Score</th><th>OTIF</th><th>DIO</th><th>Bullwhip</th><th>Cost</th>
        </tr>
      </thead>
      <tbody>${rows}</tbody>
    </table>
  `;
}

// ---------------- Timer rendering ----------------
function renderTimer(){
  if(room.level !== 'l3' || !room.timer){
    els.timerValue.textContent = '—';
    return;
  }
  const s = Math.max(0, room.timer.remainingSec || 0);
  const mm = String(Math.floor(s/60)).padStart(2,'0');
  const ss = String(s%60).padStart(2,'0');
  els.timerValue.textContent = `${mm}:${ss}`;
  els.timerValue.style.color = (s <= 60 ? 'var(--bad)' : s <= 180 ? 'var(--warn)' : 'var(--text)');
}

// ---------------- Simple canvas charts (same as MVP) ----------------
function drawLineChart(canvas, series, options={}){
  const ctx = canvas.getContext('2d');
  const w = canvas.width, h = canvas.height;
  ctx.clearRect(0,0,w,h);
  ctx.fillStyle = 'rgba(255,255,255,0.03)';
  ctx.fillRect(0,0,w,h);

  const padding=40;
  const innerW=w-padding*2;
  const innerH=h-padding*2;

  let min=Infinity,max=-Infinity;
  series.forEach(s=>s.data.forEach(v=>{min=Math.min(min,v);max=Math.max(max,v);}));
  if(!isFinite(min)||!isFinite(max)) return;
  if(max-min<1e-6){max=min+1;}

  const n=Math.max(...series.map(s=>s.data.length));

  ctx.strokeStyle='rgba(255,255,255,0.10)';
  ctx.lineWidth=1;
  for(let i=0;i<=4;i++){
    const y=padding+innerH*(i/4);
    ctx.beginPath(); ctx.moveTo(padding,y); ctx.lineTo(padding+innerW,y); ctx.stroke();
  }

  ctx.fillStyle='rgba(255,255,255,0.65)';
  ctx.font='12px Century Gothic, Segoe UI, Arial';
  ctx.fillText(options.yLabel||'', 10, 18);

  series.forEach(s=>{
    ctx.strokeStyle=s.color;
    ctx.lineWidth=2;
    ctx.beginPath();
    s.data.forEach((v,i)=>{
      const x=padding+(n<=1?0:innerW*(i/(n-1)));
      const y=padding+innerH*(1-(v-min)/(max-min));
      if(i===0) ctx.moveTo(x,y); else ctx.lineTo(x,y);
    });
    ctx.stroke();
  });

  let lx=padding;
  const ly=h-14;
  series.forEach(s=>{
    ctx.fillStyle=s.color; ctx.fillRect(lx,ly-10,10,10);
    ctx.fillStyle='rgba(255,255,255,0.80)';
    ctx.fillText(s.label, lx+14, ly-1);
    lx += 14 + ctx.measureText(s.label).width + 16;
  });
}

function renderCharts(results){
  if(!results) return;
  drawLineChart(els.chart1,[
    {label:'Demand', data: results.demandArr, color:'rgba(50,195,255,0.95)'},
    {label:'Shipments', data: results.shipArr, color:'rgba(50,213,131,0.95)'}
  ],{yLabel:'Units'});
  drawLineChart(els.chart2,[
    {label:'FG OH', data: results.fgArr, color:'rgba(246,195,67,0.95)'},
    {label:'RM OH', data: results.rmArr, color:'rgba(0,154,221,0.95)'}
  ],{yLabel:'Units'});
  drawLineChart(els.chart3,[
    {label:'Orders', data: results.orderArr, color:'rgba(255,107,107,0.95)'},
    {label:'Receipts', data: results.receiptArr, color:'rgba(50,213,131,0.95)'}
  ],{yLabel:'RM units'});
}

// ---------------- Simulation engine (same simplified EMS weekly loop) ----------------
function simulate({ scenario, level, horizonWeeks, levers, baseline=false }){
  let demandBase=100;
  let demandVarPct=0;

  let fg=200;
  let rm=300;
  let backlog=0;

  let supplierLT=4;
  let moq=200;
  let approvalDelay=0;
  let transitVar='low';
  let customsDelay=0;
  let capacity=120;
  let yieldPct=98;

  let costExp=0, costPrem=0, costStop=0;

  const receipts = Array(horizonWeeks+supplierLT+10).fill(0);
  if(2 <= receipts.length-1) receipts[2] += 200;

  const ordersHist=[], demandHist=[];

  const demandArr=[], shipArr=[], fgArr=[], rmArr=[], orderArr=[], receiptArr=[], otifArr=[], dioArr=[], bwArr=[];

  const lineStopThreshold = (level==='l3') ? 35 : -1;
  const activeEvents = scenario.events || [];

  function applyEvents(week){
    activeEvents.forEach(ev=>{
      if(ev.week!==week) return;
      switch(ev.type){
        case 'receipt_shift': {
          const shift = ev.shiftWeeks || 1;
          for(let w=week; w<receipts.length; w++){
            if(receipts[w]>0){
              const qty=receipts[w]; receipts[w]=0;
              const nw=Math.min(receipts.length-1, w+shift);
              receipts[nw]+=qty;
              break;
            }
          }
          break;
        }
        case 'lt_change': supplierLT = ev.lt; break;
        case 'moq_change': moq = ev.moq; break;
        case 'approval_delay': approvalDelay = ev.weeks; break;
        case 'variability': transitVar = ev.var; break;
        case 'customs': customsDelay = ev.weeks; break;
        case 'cap_drop': capacity = ev.cap; break;
        case 'yield_drop': yieldPct = ev.yield; break;
        case 'force_planning_mode': if(!baseline) levers.planning.planningMode = ev.mode; break;
        case 'forecast_bias': if(!baseline) levers.planning.forecastBiasPct = ev.bias; break;
        case 'demand_noise': demandVarPct = ev.pct; break;
        case 'excess_rm': rm += (ev.add||0); break;
        default: break;
      }
    });
  }

  function getDemand(week){
    let d=demandBase;
    activeEvents.forEach(ev=>{
      if(ev.type==='demand_mult' && week>=ev.week && week<ev.week+(ev.duration||1)) d*=ev.mult;
      if(ev.type==='new_ramp' && week>=ev.week && week<ev.week+(ev.duration||1)) d*=ev.mult;
    });
    if(demandVarPct>0){
      const swing=(Math.random()*2-1)*(demandVarPct/100);
      d*= (1+swing);
    }
    return Math.max(0,d);
  }

  function ssFactor(){
    const s = levers.planning.safetyStockLevel || 'medium';
    const map = { low:0.4, medium:0.8, high:1.2 };
    return map[s] ?? 0.8;
  }

  function targetRm(weeklyDemand, ltWeeks){
    const ss = weeklyDemand * ssFactor();
    return weeklyDemand*ltWeeks + ss + (levers.procurement.bufferBuyUnits||0);
  }

  function transitDelayWeeks(){
    if(transitVar==='low') return 1 + customsDelay;
    if(transitVar==='medium') return (Math.random()<0.7 ? 1 : 2) + customsDelay;
    const r=Math.random();
    const t=(r<0.5?1:r<0.85?2:3);
    return t + customsDelay;
  }

  function planOrderQty(week, weeklyDemand){
    const mode = levers.planning.planningMode || 'smoothed';
    const lt = levers.mdm.leadTimeWeeks || supplierLT;
    const moqLocal = levers.mdm.moq || moq;

    const pipelineQty = receipts.slice(week+1, week+lt+3).reduce((s,v)=>s+v,0);
    const invPos = rm + pipelineQty;
    const tgt = targetRm(weeklyDemand, lt);

    let order=0;
    if(mode==='reactive') order = Math.max(0, (weeklyDemand + backlog*0.4)*1.2 - invPos*0.25);
    else if(mode==='smoothed') order = Math.max(0, (tgt - invPos)*0.6);
    else order = Math.max(0, tgt - invPos);

    if(levers.procurement.orderFrequency==='monthly'){
      const isReleaseWeek = ((week-1)%4===0);
      if(!isReleaseWeek) order=0;
      else order*=1.25;
    }

    if(order>0 && moqLocal>0) order = Math.ceil(order/moqLocal)*moqLocal;
    return order;
  }

  for(let w=1; w<=horizonWeeks; w++){
    applyEvents(w);

    if(!baseline){
      supplierLT = levers.mdm.leadTimeWeeks || supplierLT;
      moq = levers.mdm.moq || moq;
      approvalDelay = levers.mdm.approvalDelayWeeks || approvalDelay;
    }

    const rec = receipts[w] || 0;
    rm += rec;

    const d = getDemand(w);

    const overtimePct = (!baseline ? (levers.factory.overtimePct||0) : 0);
    const capAdj = capacity * (1 + overtimePct/100);

    let effYield = yieldPct/100;
    if(!baseline && levers.factory.yieldRecovery) effYield = Math.min(0.995, effYield + 0.02);

    const maxByRm = rm * effYield;
    const output = Math.min(capAdj, maxByRm);
    const rmUsed = (effYield>0 ? output/effYield : output);
    rm = Math.max(0, rm - rmUsed);
    fg += output;

    const shipToCurrent = Math.min(fg, d);
    fg -= shipToCurrent;
    const remaining = fg;
    const shipToBacklog = Math.min(remaining, backlog);
    fg -= shipToBacklog;

    const shipped = shipToCurrent + shipToBacklog;
    const unmetCurrent = d - shipToCurrent;
    backlog = Math.max(0, backlog + unmetCurrent - shipToBacklog);

    const otif = (d>0) ? (shipToCurrent/d)*100 : 100;

    let order = planOrderQty(w, d);
    const capEv = activeEvents.find(ev => ev.type==='supply_cap' && w>=ev.week && w<ev.week+(ev.duration||999));
    if(capEv) order = Math.min(order, capEv.cap);

    const releaseDelay = approvalDelay;

    const expedite = (!baseline && !!levers.procurement.expedite);
    const expediteQty = (!baseline ? (levers.procurement.expediteRmUnits||0) : 0);
    const premium = (!baseline && !!levers.logistics.premiumFreight);
    const premiumQty = (!baseline ? (levers.logistics.premiumRmUnits||0) : 0);

    let normalOrder=order, expOrder=0, premOrder=0;
    if(expedite && expediteQty>0){
      expOrder = Math.min(expediteQty, normalOrder);
      normalOrder -= expOrder;
      costExp += expOrder * COSTS.expeditePerRm;
    }
    if(premium && premiumQty>0){
      premOrder = Math.min(premiumQty, normalOrder);
      normalOrder -= premOrder;
      costPrem += premOrder * COSTS.premiumPerRm;
    }

    const lt = supplierLT;
    const baseTransit = transitDelayWeeks();

    const normalArriveWeek = w + releaseDelay + lt + baseTransit;
    const premArriveWeek = w + releaseDelay + lt + Math.max(1, baseTransit-1);
    const expArriveWeek = w + releaseDelay + Math.max(1, lt-2) + Math.max(1, baseTransit-1);

    if(normalArriveWeek < receipts.length) receipts[normalArriveWeek] += normalOrder;
    if(premArriveWeek < receipts.length) receipts[premArriveWeek] += premOrder;
    if(expArriveWeek < receipts.length) receipts[expArriveWeek] += expOrder;

    if(level==='l3'){
      const ruleEv = activeEvents.find(ev=>ev.type==='line_stop_rule');
      const thr = ruleEv?.rmThreshold ?? lineStopThreshold;
      if(thr>0 && rm < thr) costStop += COSTS.lineStopPerWeek;
    }

    const invValueEnd = fg*COSTS.fgCogs + rm*COSTS.rmValue;
    const invValueBegin = (fgArr.length ? (fgArr[fgArr.length-1]*COSTS.fgCogs + rmArr[rmArr.length-1]*COSTS.rmValue) : (200*COSTS.fgCogs + 300*COSTS.rmValue));
    const avgInvValue = (invValueBegin + invValueEnd)/2;
    const weeklyShippedCogs = shipped*COSTS.fgCogs;
    const cogsPerDay = weeklyShippedCogs/7;
    const dio = (cogsPerDay>0) ? (avgInvValue / cogsPerDay) : (avgInvValue / (demandBase*COSTS.fgCogs/7));

    ordersHist.push(order);
    demandHist.push(d);
    const oWin = ordersHist.slice(Math.max(0, ordersHist.length-4));
    const dWin = demandHist.slice(Math.max(0, demandHist.length-4));
    const bw = variance(oWin) / Math.max(0.0001, variance(dWin));

    demandArr.push(d);
    shipArr.push(shipped);
    fgArr.push(fg);
    rmArr.push(rm);
    orderArr.push(order);
    receiptArr.push(rec);
    otifArr.push(otif);
    dioArr.push(dio);
    bwArr.push(bw);
  }

  const otifAvg = mean(otifArr);
  const dioAvg = mean(dioArr);
  const bwAvg = mean(bwArr);
  const totalCost = costExp + costPrem + costStop;

  return {
    horizonWeeks,
    demandArr, shipArr, fgArr, rmArr, orderArr, receiptArr,
    otifArr, dioArr, bwArr,
    summary: { otifAvg, dioAvg, bwAvg, totalCost, costExpedite: costExp, costPremium: costPrem, costLineStop: costStop }
  };
}

function computeScore(results){
  const otif = results.summary.otifAvg;
  const dio = results.summary.dioAvg;
  const bw = results.summary.bwAvg;
  const cost = results.summary.totalCost;

  const dioCap = getScenario().defaults?.dioCap ?? 60;

  const pOtif = 25 * clamp(otif/100, 0, 1);
  const pDio = 20 * clamp(dioCap / dio, 0, 1);
  const pBw = 15 * clamp(2 / Math.max(0.5, bw), 0, 1);

  let dq = 0;
  dq += 10 * clamp(1 - (cost/60000), 0, 1);
  dq += (bw <= 2.0 ? 10 : 5);
  dq += 10;

  return Math.round(pOtif + pDio + pBw + dq);
}

// ---------------- Host actions ----------------
function hostStartSession(){
  if(!client.isHost) return;
  send({ type:'start_session' });
}

function onRunButton(){
  if(!client.roomId) return;

  if(room.mode === 'team' && !client.isHost){
    // commit role inputs
    if(client.role === 'observer' || client.role === 'host'){
      alert('You are not assigned to a functional role. Ask host to assign you a role.');
      return;
    }
    send({ type:'commit_role', role: client.role });
    return;
  }

  if(!client.isHost){
    alert('Only Host can run/submit to room leaderboard.');
    return;
  }

  // Host runs simulation using latest room.leversByRole
  const scen = getScenario();
  const horizon = Number(room.horizonWeeks || scen.defaults?.horizon || 12);

  // Merge levers (team): already stored per role; just use the object
  const levers = JSON.parse(JSON.stringify(room.leversByRole || defaultLevers));

  const results = simulate({ scenario: scen, level: room.level, horizonWeeks: horizon, levers, baseline:false });
  const score = (room.level==='l1') ? null : computeScore(results);

  // send to server for broadcast
  send({
    type:'submit_results',
    payload: {
      scenarioId: room.scenarioId,
      level: room.level,
      mode: room.mode,
      horizonWeeks: horizon,
      name: (els.playerName.value||'Host').trim() || 'Host',
      summary: {
        score: score,
        otif: results.summary.otifAvg,
        dio: results.summary.dioAvg,
        bw: results.summary.bwAvg,
        cost: results.summary.totalCost
      },
      results
    }
  });
}

function hostReset(){
  if(!client.isHost) return;
  send({ type:'reset_room' });
}

function loadRecommendedDefaults(){
  const l = JSON.parse(JSON.stringify(room.leversByRole || defaultLevers));
  l.planning.planningMode = 'policy_rop_out';
  l.planning.safetyStockLevel = 'medium';
  l.planning.frozenHorizonWeeks = (room.level==='l3' ? 2 : 0);
  l.procurement.orderFrequency = 'weekly';
  l.procurement.bufferBuyUnits = (room.level==='l3' ? 100 : 0);
  l.factory.yieldRecovery = (room.level !== 'l1');
  l.factory.overtimePct = (room.level==='l1' ? 10 : 15);
  l.logistics.premiumFreight = false;
  l.procurement.expedite = false;

  // push to server for each role key/value (simple bulk)
  send({ type:'set_all_levers', leversByRole: l });
}

function runBaseline(){
  // baseline means defaults
  send({ type:'set_all_levers', leversByRole: JSON.parse(JSON.stringify(defaultLevers)) });
}

function exportCSV(){
  if(!room.lastResults){ alert('No results yet.'); return; }
  const r = room.lastResults;
  const rows=[];
  rows.push(['Week','Demand','Shipments','FG_OH','RM_OH','Orders_RM','Receipts_RM','OTIF%','DIO_days','Bullwhip'].join(','));
  for(let i=0;i<r.horizonWeeks;i++){
    rows.push([
      i+1,
      r.demandArr[i].toFixed(2),
      r.shipArr[i].toFixed(2),
      r.fgArr[i].toFixed(2),
      r.rmArr[i].toFixed(2),
      r.orderArr[i].toFixed(2),
      r.receiptArr[i].toFixed(2),
      r.otifArr[i].toFixed(2),
      r.dioArr[i].toFixed(2),
      r.bwArr[i].toFixed(2)
    ].join(','));
  }
  const blob = new Blob([rows.join('\n')], {type:'text/csv;charset=utf-8'});
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${room.scenarioId}_${room.level}_results.csv`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

// ---------------- Event wiring ----------------
// Level buttons
document.querySelectorAll('[data-level]').forEach(b => b.addEventListener('click', ()=> hostSetLevel(b.dataset.level)));
// Mode buttons
document.querySelectorAll('[data-mode]').forEach(b => b.addEventListener('click', ()=> hostSetMode(b.dataset.mode)));

els.btnCreateRoom.addEventListener('click', createRoom);
els.btnJoinRoom.addEventListener('click', joinRoom);
els.btnLeaveRoom.addEventListener('click', leaveRoom);

els.scenarioSelect.addEventListener('change', hostChangeScenario);
els.horizonWeeks.addEventListener('change', hostChangeHorizon);
els.timerMinutes.addEventListener('change', hostChangeTimer);
els.lockRoles.addEventListener('change', hostToggleLock);

els.btnStart.addEventListener('click', hostStartSession);
els.btnRun.addEventListener('click', onRunButton);
els.btnReset.addEventListener('click', hostReset);

els.btnDefaults.addEventListener('click', loadRecommendedDefaults);
els.btnBaseline.addEventListener('click', runBaseline);
els.btnExport.addEventListener('click', exportCSV);

// Initial boot
renderScenarioList();
renderScenarioBrief();
setCostVisibility();
updateHeaderButtons();

// Auto-connect for convenience
connectWS();
