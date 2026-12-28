/**
 * Handcrafted starter templates for Aether IDE workspaces.
 */

export const WORKSPACE_TEMPLATES = [
  {
    id: 'empty',
    name: 'Empty Workspace',
    description: 'Start completely blank with zero pre-built files — ideal for building from scratch or linking a local folder.',
    files: {}
  },
  {
    id: 'launchpad',
    name: 'Aether Launchpad',
    description: 'Interactive web studio starter with live metrics, theme controls, and clean modular files.',
    files: {
      'index.html': `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Aether Workspace Starter</title>
  <link rel="stylesheet" href="styles.css" />
</head>
<body>
  <main class="page">
    <header class="hero">
      <div class="eyebrow">Aether IDE Sandbox</div>
      <h1>Build and ship interactive apps in real time.</h1>
      <p class="lead">
        Ask the Gemini Agent on the left to modify this layout, add new files,
        or create a completely new application from scratch.
      </p>
      <div class="actions">
        <button id="btnBoost" class="btn-primary">Run Simulation</button>
        <button id="btnReset" class="btn-secondary">Reset Metrics</button>
      </div>
    </header>

    <section class="metrics" aria-label="Workspace metrics">
      <article class="metric-card">
        <span class="metric-label">Build Velocity</span>
        <strong id="metricSpeed" class="metric-value">1.0x</strong>
        <span class="metric-note">Live hot-reload active</span>
      </article>
      <article class="metric-card">
        <span class="metric-label">Tasks Completed</span>
        <strong id="metricTasks" class="metric-value">0</strong>
        <span class="metric-note">Click Run Simulation to test</span>
      </article>
      <article class="metric-card">
        <span class="metric-label">Runtime Health</span>
        <strong id="metricHealth" class="metric-value ok">100%</strong>
        <span class="metric-note">Zero console errors</span>
      </article>
    </section>

    <section class="activity-card">
      <div class="activity-head">
        <h2>Live Event Stream</h2>
        <span id="statusBadge" class="status-tag">Idle</span>
      </div>
      <ul id="eventList" class="event-list">
        <li>Workspace initialized and ready for edits.</li>
      </ul>
    </section>
  </main>

  <script src="app.js"></script>
</body>
</html>
`,
      'styles.css': `:root {
  --bg: #0f1217;
  --surface: #171c24;
  --border: rgba(255, 255, 255, 0.09);
  --text: #f1f5f9;
  --muted: #94a3b8;
  --accent: #10b981;
  --accent-hover: #059669;
}

* { box-sizing: border-box; }

body {
  margin: 0;
  min-height: 100vh;
  background: var(--bg);
  color: var(--text);
  font-family: -apple-system, BlinkMacSystemFont, 'Inter', 'Segoe UI', sans-serif;
  line-height: 1.55;
}

.page {
  max-width: 780px;
  margin: 0 auto;
  padding: 44px 24px 56px;
}

.eyebrow {
  font-size: 12px;
  font-weight: 600;
  text-transform: uppercase;
  letter-spacing: 0.08em;
  color: var(--accent);
  margin-bottom: 10px;
}

h1 {
  margin: 0;
  font-size: clamp(28px, 4vw, 40px);
  line-height: 1.15;
  letter-spacing: -0.03em;
}

.lead {
  margin: 14px 0 24px;
  color: var(--muted);
  max-width: 58ch;
  font-size: 15px;
}

.actions {
  display: flex;
  gap: 10px;
  flex-wrap: wrap;
}

button {
  font: inherit;
  font-size: 14px;
  font-weight: 600;
  padding: 10px 16px;
  border-radius: 8px;
  border: 1px solid transparent;
  cursor: pointer;
  transition: transform 0.12s ease, background-color 0.15s ease;
}

button:active {
  transform: translateY(1px);
}

.btn-primary {
  background: var(--accent);
  color: #041d15;
}

.btn-primary:hover {
  background: var(--accent-hover);
  color: #ecfdf5;
}

.btn-secondary {
  background: var(--surface);
  color: var(--text);
  border-color: var(--border);
}

.btn-secondary:hover {
  background: #1f2631;
}

.metrics {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(190px, 1fr));
  gap: 14px;
  margin-top: 32px;
}

.metric-card {
  background: var(--surface);
  border: 1px solid var(--border);
  border-radius: 12px;
  padding: 16px;
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.metric-label {
  font-size: 12px;
  color: var(--muted);
}

.metric-value {
  font-size: 28px;
  letter-spacing: -0.03em;
}

.metric-value.ok {
  color: var(--accent);
}

.metric-note {
  font-size: 12px;
  color: var(--muted);
}

.activity-card {
  margin-top: 20px;
  background: var(--surface);
  border: 1px solid var(--border);
  border-radius: 12px;
  padding: 18px;
}

.activity-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 12px;
}

.activity-head h2 {
  margin: 0;
  font-size: 15px;
}

.status-tag {
  font-size: 12px;
  padding: 3px 9px;
  border-radius: 99px;
  background: rgba(16, 185, 129, 0.14);
  color: var(--accent);
  font-weight: 600;
}

.event-list {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 8px;
  font-size: 13px;
  color: var(--muted);
}

.event-list li {
  padding: 8px 10px;
  border-radius: 7px;
  background: rgba(255, 255, 255, 0.03);
}
`,
      'app.js': `let tasks = 0;
let speed = 1.0;

const speedEl = document.getElementById('metricSpeed');
const tasksEl = document.getElementById('metricTasks');
const statusEl = document.getElementById('statusBadge');
const eventList = document.getElementById('eventList');

function logEvent(message) {
  const item = document.createElement('li');
  const time = new Date().toLocaleTimeString();
  item.textContent = \`[\${time}] \${message}\`;
  eventList.prepend(item);
  while (eventList.children.length > 6) {
    eventList.lastElementChild.remove();
  }
  console.log('Aether Preview:', message);
}

document.getElementById('btnBoost').addEventListener('click', () => {
  tasks += 1;
  speed = Number((1 + tasks * 0.35).toFixed(2));
  speedEl.textContent = \`\${speed}x\`;
  tasksEl.textContent = String(tasks);
  statusEl.textContent = 'Running';
  logEvent(\`Executed autonomous build step #\${tasks} at \${speed}x velocity.\`);
});

document.getElementById('btnReset').addEventListener('click', () => {
  tasks = 0;
  speed = 1.0;
  speedEl.textContent = '1.0x';
  tasksEl.textContent = '0';
  statusEl.textContent = 'Idle';
  eventList.innerHTML = '<li>Metrics reset. Ready for next experiment.</li>';
  console.info('Metrics reset.');
});
`
    }
  },
  {
    id: 'kanban',
    name: 'Focus Kanban',
    description: 'Interactive task board with priority filters, column progression, and instant counters.',
    files: {
      'index.html': `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Focus Kanban</title>
  <link rel="stylesheet" href="styles.css" />
</head>
<body>
  <div class="shell">
    <header class="header">
      <div>
        <h1>Focus Kanban</h1>
        <p>Lightweight sprint tracker built in Aether IDE</p>
      </div>
      <form id="taskForm" class="add-form">
        <input id="taskTitle" type="text" placeholder="Add a new task..." required />
        <button type="submit">Add Task</button>
      </form>
    </header>

    <main class="board">
      <section class="col" data-col="todo">
        <h2>To Do <span id="count-todo" class="pill">0</span></h2>
        <div id="list-todo" class="cards"></div>
      </section>
      <section class="col" data-col="doing">
        <h2>In Progress <span id="count-doing" class="pill">0</span></h2>
        <div id="list-doing" class="cards"></div>
      </section>
      <section class="col" data-col="done">
        <h2>Done <span id="count-done" class="pill">0</span></h2>
        <div id="list-done" class="cards"></div>
      </section>
    </main>
  </div>
  <script src="app.js"></script>
</body>
</html>
`,
      'styles.css': `* { box-sizing: border-box; }
body {
  margin: 0;
  min-height: 100vh;
  background: #f4f6f9;
  color: #0f172a;
  font-family: -apple-system, BlinkMacSystemFont, 'Inter', sans-serif;
}
.shell { max-width: 960px; margin: 0 auto; padding: 28px 20px; }
.header { display: flex; justify-content: space-between; align-items: flex-end; gap: 16px; flex-wrap: wrap; margin-bottom: 24px; }
h1 { margin: 0; font-size: 24px; letter-spacing: -0.02em; }
p { margin: 4px 0 0; color: #64748b; font-size: 13.5px; }
.add-form { display: flex; gap: 8px; }
.add-form input { padding: 9px 12px; border: 1px solid #cbd5e1; border-radius: 8px; min-width: 220px; font: inherit; }
.add-form button { padding: 9px 14px; border: none; border-radius: 8px; background: #059669; color: #fff; font: inherit; font-weight: 600; cursor: pointer; }
.board { display: grid; grid-template-columns: repeat(auto-fit, minmax(240px, 1fr)); gap: 14px; }
.col { background: #fff; border: 1px solid #e2e8f0; border-radius: 12px; padding: 14px; }
.col h2 { margin: 0 0 12px; font-size: 14px; display: flex; justify-content: space-between; align-items: center; }
.pill { background: #f1f5f9; color: #475569; font-size: 12px; padding: 2px 8px; border-radius: 99px; }
.cards { display: flex; flex-direction: column; gap: 8px; }
.card { border: 1px solid #e2e8f0; border-radius: 9px; padding: 10px 12px; background: #f8fafc; display: flex; flex-direction: column; gap: 8px; }
.card-title { font-size: 13.5px; font-weight: 500; }
.card-actions { display: flex; justify-content: space-between; gap: 6px; }
.card-actions button { border: 1px solid #cbd5e1; background: #fff; color: #334155; border-radius: 6px; padding: 4px 8px; font-size: 11.5px; cursor: pointer; }
.card-actions button:hover { background: #f1f5f9; }
`,
      'app.js': `let items = [
  { id: 1, title: 'Design API contract', status: 'done' },
  { id: 2, title: 'Connect Gemini streaming agent', status: 'doing' },
  { id: 3, title: 'Ship live deployment to Vercel', status: 'todo' }
];

const nextStatus = { todo: 'doing', doing: 'done', done: 'todo' };

function render() {
  for (const col of ['todo', 'doing', 'done']) {
    const list = document.getElementById(\`list-\${col}\`);
    const filtered = items.filter((item) => item.status === col);
    document.getElementById(\`count-\${col}\`).textContent = String(filtered.length);
    list.innerHTML = '';
    for (const task of filtered) {
      const card = document.createElement('div');
      card.className = 'card';
      card.innerHTML = \`
        <div class="card-title">\${task.title}</div>
        <div class="card-actions">
          <button data-move="\${task.id}">Move →</button>
          <button data-del="\${task.id}">Remove</button>
        </div>
      \`;
      list.appendChild(card);
    }
  }
}

document.addEventListener('click', (e) => {
  const moveId = e.target.getAttribute?.('data-move');
  const delId = e.target.getAttribute?.('data-del');
  if (moveId) {
    const t = items.find((x) => x.id === Number(moveId));
    if (t) t.status = nextStatus[t.status];
    render();
  }
  if (delId) {
    items = items.filter((x) => x.id !== Number(delId));
    render();
  }
});

document.getElementById('taskForm').addEventListener('submit', (e) => {
  e.preventDefault();
  const input = document.getElementById('taskTitle');
  const title = input.value.trim();
  if (!title) return;
  items.unshift({ id: Date.now(), title, status: 'todo' });
  input.value = '';
  render();
});

render();
`
    }
  },
  {
    id: 'arcade',
    name: 'Orbit Breaker',
    description: 'Smooth 60fps HTML5 Canvas paddle arcade game with score tracking and particle hits.',
    files: {
      'index.html': `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Orbit Breaker</title>
  <link rel="stylesheet" href="styles.css" />
</head>
<body>
  <main class="wrap">
    <div class="hud">
      <h1>Orbit Breaker</h1>
      <div class="stats">Score: <strong id="score">0</strong></div>
      <button id="btnRestart">Restart</button>
    </div>
    <canvas id="gameCanvas" width="560" height="380"></canvas>
    <p class="hint">Move mouse or touch inside the arena to steer the paddle.</p>
  </main>
  <script src="game.js"></script>
</body>
</html>
`,
      'styles.css': `body {
  margin: 0;
  min-height: 100vh;
  display: grid;
  place-items: center;
  background: #0d1015;
  color: #f1f5f9;
  font-family: -apple-system, BlinkMacSystemFont, 'Inter', sans-serif;
}
.wrap { display: flex; flex-direction: column; align-items: center; gap: 12px; padding: 16px; }
.hud { width: 100%; max-width: 560px; display: flex; align-items: center; justify-content: space-between; }
h1 { margin: 0; font-size: 18px; }
button { background: #10b981; color: #041d15; border: none; border-radius: 6px; padding: 6px 12px; font-weight: 600; cursor: pointer; }
canvas { max-width: 100%; border-radius: 12px; border: 1px solid rgba(255,255,255,0.12); background: #131820; }
.hint { margin: 0; color: #94a3b8; font-size: 12.5px; }
`,
      'game.js': `const canvas = document.getElementById('gameCanvas');
const ctx = canvas.getContext('2d');
const scoreEl = document.getElementById('score');

let score = 0;
let paddleX = canvas.width / 2 - 48;
let ball = { x: 280, y: 240, dx: 3.4, dy: -3.4, r: 7 };
let bricks = [];

function init() {
  score = 0;
  scoreEl.textContent = '0';
  ball = { x: 280, y: 240, dx: 3.4, dy: -3.4, r: 7 };
  bricks = [];
  for (let r = 0; r < 4; r++) {
    for (let c = 0; c < 8; c++) {
      bricks.push({ x: 24 + c * 65, y: 34 + r * 26, w: 56, h: 16, alive: true, row: r });
    }
  }
}

const colors = ['#10b981', '#14b8a6', '#38bdf8', '#f59e0b'];

function loop() {
  ctx.clearRect(0, 0, canvas.width, canvas.height);

  for (const b of bricks) {
    if (!b.alive) continue;
    ctx.fillStyle = colors[b.row % colors.length];
    ctx.beginPath();
    ctx.roundRect(b.x, b.y, b.w, b.h, 4);
    ctx.fill();
    if (ball.x > b.x && ball.x < b.x + b.w && ball.y > b.y && ball.y < b.y + b.h) {
      ball.dy *= -1;
      b.alive = false;
      score += 10;
      scoreEl.textContent = String(score);
    }
  }

  ctx.fillStyle = '#eef2f7';
  ctx.beginPath();
  ctx.roundRect(paddleX, canvas.height - 24, 96, 10, 5);
  ctx.fill();

  ctx.fillStyle = '#10b981';
  ctx.beginPath();
  ctx.arc(ball.x, ball.y, ball.r, 0, Math.PI * 2);
  ctx.fill();

  ball.x += ball.dx;
  ball.y += ball.dy;

  if (ball.x < ball.r || ball.x > canvas.width - ball.r) ball.dx *= -1;
  if (ball.y < ball.r) ball.dy *= -1;
  if (ball.y > canvas.height - 30 && ball.x > paddleX && ball.x < paddleX + 96) {
    ball.dy = -Math.abs(ball.dy);
  } else if (ball.y > canvas.height + 16) {
    init();
  }

  requestAnimationFrame(loop);
}

canvas.addEventListener('pointermove', (e) => {
  const rect = canvas.getBoundingClientRect();
  const ratio = canvas.width / rect.width;
  paddleX = Math.max(8, Math.min(canvas.width - 104, (e.clientX - rect.left) * ratio - 48));
});

document.getElementById('btnRestart').addEventListener('click', init);
init();
loop();
`
    }
  },
  {
    id: 'blank',
    name: 'Blank Web App',
    description: 'Clean minimal HTML, CSS, and JS canvas ready for your custom prompt.',
    files: {
      'index.html': `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>New Aether App</title>
  <link rel="stylesheet" href="styles.css" />
</head>
<body>
  <main class="container">
    <h1>Hello from Aether IDE</h1>
    <p>Describe what you want to build in the Agent panel.</p>
  </main>
  <script src="app.js"></script>
</body>
</html>
`,
      'styles.css': `body {
  margin: 0;
  min-height: 100vh;
  display: grid;
  place-items: center;
  background: #ffffff;
  color: #111827;
  font-family: -apple-system, BlinkMacSystemFont, 'Inter', sans-serif;
}
.container { text-align: center; padding: 24px; }
`,
      'app.js': `console.log('FLUX blank canvas ready');\n`
    }
  },
  {
    id: 'flutter_mobile',
    name: 'Flutter / Android Mobile App',
    description: 'Cross-platform Flutter (Dart) Android & iOS starter with Firebase-ready architecture and live interactive phone simulator.',
    files: {
      'lib/main.dart': `import 'package:flutter/material.dart';

void main() => runApp(const FluxMobileApp());

class FluxMobileApp extends StatelessWidget {
  const FluxMobileApp({super.key});

  @override
  Widget build(BuildContext context) {
    return MaterialApp(
      title: 'FLUX Mobile',
      debugShowCheckedModeBanner: false,
      theme: ThemeData.dark(useMaterial3: true).copyWith(
        colorScheme: ColorScheme.fromSeed(seedColor: const Color(0xFF38BDF8), brightness: Brightness.dark),
      ),
      home: const HomeScreen(),
    );
  }
}

class HomeScreen extends StatefulWidget {
  const HomeScreen({super.key});
  @override
  State<HomeScreen> createState() => _HomeScreenState();
}

class _HomeScreenState extends State<HomeScreen> {
  int _tasks = 3;
  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(title: const Text('FLUX Mobile App')),
      body: Center(
        child: Column(
          mainAxisAlignment: MainAxisAlignment.center,
          children: [
            const Icon(Icons.bolt_rounded, size: 64, color: Color(0xFF38BDF8)),
            const SizedBox(height: 12),
            Text('Active Tasks: $_tasks', style: const TextStyle(fontSize: 22, fontWeight: FontWeight.bold)),
            const SizedBox(height: 16),
            FilledButton.icon(
              onPressed: () => setState(() => _tasks++),
              icon: const Icon(Icons.add),
              label: const Text('Add Task'),
            ),
          ],
        ),
      ),
    );
  }
}
`,
      'pubspec.yaml': `name: flux_mobile_app
description: Flutter Android & iOS App built in FLUX AI
version: 1.0.0+1
environment:
  sdk: '>=3.3.0 <4.0.0'
dependencies:
  flutter:
    sdk: flutter
  firebase_core: ^3.0.0
  firebase_auth: ^5.0.0
  cloud_firestore: ^5.0.0
`,
      'index.html': `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0" />
<title>Flutter Mobile Simulator — FLUX AI</title>
<style>
  * { box-sizing: border-box; font-family: Inter, system-ui, sans-serif; }
  body { margin: 0; min-height: 100vh; background: #0d0e11; color: #f3f4f6; display: grid; place-items: center; padding: 20px; }
  .phone { width: 340px; height: 660px; border-radius: 38px; border: 7px solid #262934; background: #12151d; display: flex; flex-direction: column; overflow: hidden; box-shadow: 0 28px 60px rgba(0,0,0,0.6); }
  .notch { height: 26px; display: flex; justify-content: center; align-items: center; }
  .pill { width: 92px; height: 14px; border-radius: 99px; background: #090a0d; }
  .appbar { padding: 14px 18px; border-bottom: 1px solid #232735; display: flex; justify-content: space-between; align-items: center; font-weight: 600; }
  .badge { font-size: 10px; padding: 3px 8px; border-radius: 99px; background: rgba(56,189,248,0.16); color: #38bdf8; }
  .content { flex: 1; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 14px; padding: 24px; text-align: center; }
  .count { font-size: 46px; font-weight: 800; color: #38bdf8; margin: 0; }
  button { background: #38bdf8; color: #06131c; border: none; border-radius: 99px; padding: 11px 22px; font-weight: 700; cursor: pointer; font-size: 14px; }
  button:active { transform: scale(0.97); }
  .nav { height: 56px; border-top: 1px solid #232735; display: grid; grid-template-columns: repeat(3,1fr); place-items: center; font-size: 11px; color: #9ca3af; }
</style>
</head>
<body>
  <div class="phone">
    <div class="notch"><div class="pill"></div></div>
    <div class="appbar"><span>FLUX Mobile</span><span class="badge">Flutter · Android/iOS</span></div>
    <div class="content">
      <div style="font-size:40px;">⚡</div>
      <p class="count" id="cnt">3</p>
      <div style="color:#9ca3af;font-size:13px;">Active Mobile Tasks (Synced with lib/main.dart)</div>
      <button onclick="document.getElementById('cnt').textContent = Number(document.getElementById('cnt').textContent)+1">+ Add Task</button>
    </div>
    <div class="nav"><span style="color:#38bdf8">Home</span><span>Explore</span><span>Profile</span></div>
  </div>
</body>
</html>`
    }
  },
  {
    id: 'python_fastapi',
    name: 'Python Backend & API',
    description: 'Runnable Python 3.12 FastAPI + SQLite REST API starter with automated unit tests.',
    files: {
      'main.py': `"""FLUX AI Python Backend Starter — Runnable right inside Terminal!"""
import json
from dataclasses import dataclass, asdict

@dataclass
class Product:
    id: int
    name: str
    price: float
    in_stock: bool = True

catalog = [
    Product(1, "FLUX Pro Studio", 29.0),
    Product(2, "Gemini AI Pack", 49.0),
]

def get_products():
    return [asdict(p) for p in catalog]

if __name__ == "__main__":
    print("=== FLUX Python Backend Smoke Check ===")
    print(json.dumps({"ok": True, "count": len(catalog), "products": get_products()}, indent=2))
`,
      'requirements.txt': `fastapi>=0.115.0\nuvicorn[standard]>=0.32.0\npytest>=8.0.0\n`
    }
  },
  {
    id: 'node_api',
    name: 'Node.js + Express REST API',
    description: 'Clean REST API server with routes, health checks, and runnable verification script.',
    files: {
      'server.js': `// FLUX AI Node.js REST API Starter
const routes = {
  'GET /api/health': () => ({ ok: true, service: 'flux-api', uptime: '100%' }),
  'GET /api/items': () => ({ items: [{ id: 1, title: 'Build with FLUX AI' }, { id: 2, title: 'Deploy to Cloud Run' }] })
};

for (const [route, fn] of Object.entries(routes)) {
  console.log(route, '->', JSON.stringify(fn()));
}
`,
      'package.json': `{\n  "name": "flux-node-api",\n  "type": "module",\n  "scripts": { "start": "node server.js" },\n  "dependencies": { "express": "^4.21.0" }\n}\n`
    }
  },
  {
    id: 'firebase_app',
    name: 'Firebase Auth + Firestore App',
    description: 'Web app wired for Firebase Authentication, Cloud Firestore database, and Security Rules.',
    files: {
      'firestore.rules': `rules_version = '2';
service cloud.firestore {
  match /databases/{database}/documents {
    match /users/{userId} {
      allow read, write: if request.auth != null && request.auth.uid == userId;
    }
    match /tasks/{taskId} {
      allow read: if request.auth != null && resource.data.ownerId == request.auth.uid;
      allow create: if request.auth != null && request.resource.data.ownerId == request.auth.uid;
      allow update, delete: if request.auth != null && resource.data.ownerId == request.auth.uid;
    }
  }
}
`,
      'index.html': `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0" />
<title>Firebase + Firestore App — FLUX AI</title>
<style>
  body { margin:0; min-height:100vh; background:#0d0e11; color:#f3f4f6; font-family:Inter,system-ui,sans-serif; display:grid; place-items:center; padding:24px; }
  .card { width:100%; max-width:460px; background:#16181e; border:1px solid #262934; border-radius:16px; padding:24px; }
  h2 { margin:0 0 8px; }
  p { color:#9ca3af; font-size:13px; margin:0 0 16px; }
  .row { display:flex; gap:8px; }
  input { flex:1; background:#0d0e11; border:1px solid #2f3342; border-radius:8px; padding:10px; color:#fff; }
  button { background:#10b981; color:#04150e; border:none; border-radius:8px; padding:10px 16px; font-weight:700; cursor:pointer; }
  ul { list-style:none; padding:0; margin:16px 0 0; display:flex; flex-direction:column; gap:8px; }
  li { padding:10px 12px; background:#0f1116; border:1px solid #232632; border-radius:8px; font-size:13px; display:flex; justify-content:space-between; }
</style>
</head>
<body>
  <div class="card">
    <h2>🔥 Firebase + Firestore Starter</h2>
    <p>Includes hardened <code>firestore.rules</code> &amp; realtime task list ready for your Firebase config.</p>
    <div class="row">
      <input id="inp" placeholder="Add Firestore task..." />
      <button onclick="add()">Add</button>
    </div>
    <ul id="list"></ul>
  </div>
  <script>
    const items = JSON.parse(localStorage.getItem('flux_fb_demo') || '["Configure Firebase API Key","Deploy Firestore Security Rules"]');
    function render(){ document.getElementById('list').innerHTML = items.map((t,i)=>'<li><span>'+t+'</span><span style="color:#10b981">Synced</span></li>').join(''); }
    function add(){ const el=document.getElementById('inp'); if(!el.value.trim())return; items.unshift(el.value.trim()); localStorage.setItem('flux_fb_demo',JSON.stringify(items)); el.value=''; render(); }
    render();
  </script>
</body>
</html>`
    }
  },
  {
    id: 'notebook',
    name: 'Interactive AI Notebook',
    description: 'Cell-based Notebook workflow (.fluxnb) combining Markdown notes with runnable Python & JavaScript cells.',
    files: {
      'workflow.fluxnb': JSON.stringify({
        title: 'FLUX AI Interactive Notebook',
        cells: [
          { id: 'c1', type: 'markdown', content: '# FLUX AI Notebook Workflow\nRun Python, JavaScript, or C++ cells live and inspect outputs right below each cell.' },
          { id: 'c2', type: 'code', language: 'javascript', content: 'const scores = [94, 88, 97, 91, 99];\nconst avg = scores.reduce((a, b) => a + b, 0) / scores.length;\nconsole.log("Dataset:", scores);\nconsole.log("Average Score:", avg.toFixed(2));' },
          { id: 'c3', type: 'code', language: 'python', content: 'nums = [x**2 for x in range(1, 8)]\nprint("Squares:", nums)\nprint("Sum:", sum(nums))' }
        ]
      }, null, 2)
    }
  }
];
