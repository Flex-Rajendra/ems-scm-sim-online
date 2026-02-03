# EMS Supply Chain Simulation Trainer (Online Multi-User)

## Files
- `index.html` — UI
- `styles.css` — Theme / layout
- `app.js` — Client logic (WebSocket + simulation + charts)
- `server.js` — Node.js WebSocket + static hosting (rooms, roles, timer, leaderboard)
- `package.json` — Node dependencies (`ws`)

## Quick Start (Local)

### 1) Install Node.js
Install Node.js (LTS recommended).

### 2) Install dependencies
In this folder:

```bash
npm install
```

### 3) Start server

```bash
npm start
```

Server will run:
- Web: `http://localhost:8080`
- WebSocket: `ws://localhost:8080`

### 4) Open the app
Open in browser:

`http://localhost:8080`

## How to run a training session

1. Trainer clicks **Create Room (Host)** → share room code on Zoom/Teams
2. Participants enter **Room Code** and click **Join Room**
3. Trainer assigns roles (auto-assign fills available roles)
4. Trainer selects **Mode = Team**, **Level**, **Scenario**, sets horizon/timer
5. Trainer clicks **Start Session**
6. Each role updates levers and clicks **Commit Role Inputs**
7. Trainer clicks **Run/Submit** → results + leaderboard broadcast to all

## Notes
- MVP: simulation runs on host browser; server stores/broadcasts.
- Production: move simulation + scoring to server to prevent tampering.
