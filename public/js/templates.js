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
      'app.js': `console.log('Aether blank canvas ready');\n`
    }
  }
];
