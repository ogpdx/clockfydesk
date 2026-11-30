/* =====================================================================
   Clockfy Desk – cliente simplificado para a API compatível com Clockify
   Autenticação: header X-Api-Key | Base padrão: /api (proxy)
   ===================================================================== */

const STORAGE = { key: 'cfd_apiKey', base: 'cfd_baseUrl', ws: 'cfd_workspace' };
const DEFAULT_BASE = '/api'; // proxy (Netlify ou serve.js). Alternativa: URL direta da API

const state = {
  apiKey: localStorage.getItem(STORAGE.key) || '',
  baseUrl: localStorage.getItem(STORAGE.base) || DEFAULT_BASE,
  user: null,
  workspaceId: null,
  projects: [],
  projectById: {},
  tags: [],
  tagById: {},
  entries: [],
  running: null,
  tickHandle: null,
  syncHandle: null,
};

const $ = (id) => document.getElementById(id);

/* ----------------------------- API ----------------------------- */
async function api(path, { method = 'GET', body } = {}) {
  const res = await fetch(state.baseUrl.replace(/\/$/, '') + path, {
    method,
    headers: { 'X-Api-Key': state.apiKey, 'Content-Type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (!res.ok) {
    const txt = await res.text().catch(() => '');
    throw new Error(`HTTP ${res.status} ${txt.slice(0, 160)}`);
  }
  return res.status === 204 ? null : res.json().catch(() => null);
}

const ws = () => `/workspaces/${state.workspaceId}`;

const Api = {
  me: () => api('/user'),
  workspaces: () => api('/workspaces'),
  projects: () => api(`${ws()}/projects?archived=false&page-size=500`),
  tasks: (pid) => api(`${ws()}/projects/${pid}/tasks?page-size=500`),
  tags: () => api(`${ws()}/tags?archived=false&page-size=500`),
  entries: (startIso) =>
    api(`${ws()}/user/${state.user.id}/time-entries?start=${encodeURIComponent(startIso)}&page-size=500`),
  running: () => api(`${ws()}/user/${state.user.id}/time-entries?in-progress=true`),
  create: (payload) => api(`${ws()}/time-entries`, { method: 'POST', body: payload }),
  stop: (endIso) => api(`${ws()}/user/${state.user.id}/time-entries`, { method: 'PATCH', body: { end: endIso } }),
  remove: (id) => api(`${ws()}/time-entries/${id}`, { method: 'DELETE' }),
};

/* --------------------------- Helpers --------------------------- */
// Clockify espera yyyy-MM-ddTHH:mm:ssZ (sem milissegundos)
const iso = (d) => new Date(d).toISOString().replace(/\.\d{3}Z$/, 'Z');

function startOfWeek(d = new Date()) {
  const x = new Date(d);
  const diff = (x.getDay() + 6) % 7; // segunda-feira
  x.setDate(x.getDate() - diff);
  x.setHours(0, 0, 0, 0);
  return x;
}
const sameDay = (a, b) => a.toDateString() === b.toDateString();

function durMs(e) {
  const s = new Date(e.timeInterval.start).getTime();
  const end = e.timeInterval.end ? new Date(e.timeInterval.end).getTime() : Date.now();
  return Math.max(0, end - s);
}
function fmtClock(ms) {
  const t = Math.floor(ms / 1000);
  const h = String(Math.floor(t / 3600)).padStart(2, '0');
  const m = String(Math.floor((t % 3600) / 60)).padStart(2, '0');
  const s = String(t % 60).padStart(2, '0');
  return `${h}:${m}:${s}`;
}
function fmtHM(ms) {
  const t = Math.floor(ms / 60000);
  return `${Math.floor(t / 60)}h ${String(t % 60).padStart(2, '0')}m`;
}
const fmtTime = (d) => new Date(d).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
function fmtDay(d) {
  const today = new Date();
  const y = new Date(); y.setDate(y.getDate() - 1);
  if (sameDay(d, today)) return 'Hoje';
  if (sameDay(d, y)) return 'Ontem';
  return d.toLocaleDateString('pt-BR', { weekday: 'long', day: '2-digit', month: '2-digit' });
}
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

function toast(msg, isErr = false) {
  const t = $('toast');
  t.textContent = msg;
  t.className = 'toast' + (isErr ? ' err' : '');
  clearTimeout(t._h);
  t._h = setTimeout(() => t.classList.add('hidden'), 3500);
}

/* --------------------------- Login ----------------------------- */
function showLogin(err) {
  $('appView').classList.add('hidden');
  $('loginView').classList.remove('hidden');
  $('baseUrlInput').value = state.baseUrl;
  $('apiKeyInput').value = state.apiKey;
  if (err) { $('loginError').textContent = err; $('loginError').classList.remove('hidden'); }
}

$('loginForm').addEventListener('submit', async (ev) => {
  ev.preventDefault();
  state.apiKey = $('apiKeyInput').value.trim();
  state.baseUrl = $('baseUrlInput').value.trim() || DEFAULT_BASE;
  $('loginBtn').disabled = true;
  $('loginError').classList.add('hidden');
  try {
    await boot();
    localStorage.setItem(STORAGE.key, state.apiKey);
    localStorage.setItem(STORAGE.base, state.baseUrl);
  } catch (e) {
    showLogin('Não foi possível conectar: ' + e.message);
  } finally {
    $('loginBtn').disabled = false;
  }
});

$('logoutBtn').addEventListener('click', () => {
  if (!confirm('Desconectar e remover a chave salva?')) return;
  localStorage.removeItem(STORAGE.key);
  state.apiKey = '';
  clearInterval(state.tickHandle); clearInterval(state.syncHandle);
  document.title = 'Clockfy Desk';
  showLogin();
});

/* ---------------------------- Boot ----------------------------- */
async function boot() {
  state.user = await Api.me();
  const list = await Api.workspaces().catch(() => []);
  const saved = localStorage.getItem(STORAGE.ws);
  state.workspaceId =
    (list || []).find((w) => w.id === saved)?.id ||
    state.user.activeWorkspace || state.user.defaultWorkspace || list?.[0]?.id;

  $('workspaceSelect').innerHTML = (list || [])
    .map((w) => `<option value="${w.id}" ${w.id === state.workspaceId ? 'selected' : ''}>${esc(w.name)}</option>`)
    .join('');
  $('workspaceSelect').classList.toggle('hidden', (list || []).length < 2);
  $('userName').textContent = state.user.name || state.user.email || '';

  $('loginView').classList.add('hidden');
  $('appView').classList.remove('hidden');

  await loadCatalog();
  await refresh();

  clearInterval(state.tickHandle);
  state.tickHandle = setInterval(tick, 1000);
  clearInterval(state.syncHandle);
  state.syncHandle = setInterval(() => refresh().catch(() => {}), 60000); // sincroniza com o web
}

$('workspaceSelect').addEventListener('change', async (e) => {
  state.workspaceId = e.target.value;
  localStorage.setItem(STORAGE.ws, state.workspaceId);
  await loadCatalog();
  await refresh();
});

async function loadCatalog() {
  const [projects, tags] = await Promise.all([Api.projects().catch(() => []), Api.tags().catch(() => [])]);
  state.projects = projects || [];
  state.tags = tags || [];
  state.projectById = Object.fromEntries(state.projects.map((p) => [p.id, p]));
  state.tagById = Object.fromEntries(state.tags.map((t) => [t.id, t]));

  $('projectSelect').innerHTML =
    '<option value="">Sem projeto</option>' +
    state.projects
      .sort((a, b) => a.name.localeCompare(b.name))
      .map((p) => `<option value="${p.id}">${esc(p.name)}${p.clientName ? ' · ' + esc(p.clientName) : ''}</option>`)
      .join('');
  $('tagSelect').innerHTML =
    '<option value="">Sem tag</option>' +
    state.tags.map((t) => `<option value="${t.id}">${esc(t.name)}</option>`).join('');
  $('tagSelect').classList.toggle('hidden', state.tags.length === 0);
  $('taskSelect').classList.add('hidden');
}

$('projectSelect').addEventListener('change', async (e) => {
  await loadTasks(e.target.value);
  const p = state.projectById[e.target.value];
  if (p) $('billableChk').checked = !!p.billable;
});

async function loadTasks(projectId, selected = '') {
  const sel = $('taskSelect');
  if (!projectId) { sel.classList.add('hidden'); sel.value = ''; return; }
  const tasks = (await Api.tasks(projectId).catch(() => [])) || [];
  sel.innerHTML =
    '<option value="">Sem tarefa</option>' +
    tasks.filter((t) => t.status !== 'DONE')
      .map((t) => `<option value="${t.id}" ${t.id === selected ? 'selected' : ''}>${esc(t.name)}</option>`).join('');
  sel.classList.toggle('hidden', tasks.length === 0);
}

/* --------------------------- Refresh --------------------------- */
async function refresh() {
  const [entries, running] = await Promise.all([
    Api.entries(iso(startOfWeek())),
    Api.running().catch(() => []),
  ]);
  state.entries = (entries || []).filter((e) => e.timeInterval?.start);
  state.running = (running || [])[0] || state.entries.find((e) => !e.timeInterval.end) || null;
  renderTimer();
  renderEntries();
}
$('refreshBtn').addEventListener('click', () => refresh().then(() => toast('Atualizado')).catch((e) => toast(e.message, true)));

/* ---------------------------- Timer ---------------------------- */
function currentForm() {
  const tag = $('tagSelect').value;
  return {
    description: $('descInput').value.trim(),
    projectId: $('projectSelect').value || null,
    taskId: $('taskSelect').classList.contains('hidden') ? null : $('taskSelect').value || null,
    tagIds: tag ? [tag] : [],
    billable: $('billableChk').checked,
  };
}

async function fillForm(e) {
  $('descInput').value = e.description || '';
  $('projectSelect').value = e.projectId || '';
  await loadTasks(e.projectId, e.taskId);
  $('tagSelect').value = e.tagIds?.[0] || '';
  $('billableChk').checked = !!e.billable;
}

function renderTimer() {
  const r = state.running;
  $('timerCard').classList.toggle('running', !!r);
  $('timerBtn').textContent = r ? '■ Parar' : '▶ Iniciar';
  $('timerBtn').classList.toggle('stop', !!r);
  if (r && document.activeElement !== $('descInput')) fillForm(r);
  tick();
}

function tick() {
  const r = state.running;
  const ms = r ? durMs(r) : 0;
  $('clock').textContent = fmtClock(ms);
  // Título da janela mostra o timer (aparece na barra de tarefas)
  document.title = r ? `${fmtClock(ms)} · ${r.description || 'Sem descrição'}` : 'Clockfy Desk';
  renderTotals();
}

async function startTimer(payload) {
  if (state.running) await Api.stop(iso(new Date()));
  state.running = await Api.create({ ...payload, start: iso(new Date()) });
  toast('Timer iniciado');
  await refresh();
}

$('timerBtn').addEventListener('click', async () => {
  $('timerBtn').disabled = true;
  try {
    if (state.running) {
      await Api.stop(iso(new Date()));
      state.running = null;
      $('descInput').value = '';
      toast('Timer parado');
      await refresh();
    } else {
      await startTimer(currentForm());
    }
  } catch (e) {
    toast('Erro: ' + e.message, true);
  } finally {
    $('timerBtn').disabled = false;
  }
});

$('descInput').addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && !state.running) $('timerBtn').click();
});

/* ----------------------- Lançamento manual ---------------------- */
$('manualToggle').addEventListener('click', () => {
  const box = $('manualBox');
  box.classList.toggle('hidden');
  if (!box.classList.contains('hidden')) {
    const now = new Date();
    $('manualDate').value = now.toLocaleDateString('sv-SE'); // yyyy-mm-dd local
    $('manualEnd').value = now.toTimeString().slice(0, 5);
    now.setHours(now.getHours() - 1);
    $('manualStart').value = now.toTimeString().slice(0, 5);
  }
});

$('manualSave').addEventListener('click', async () => {
  const d = $('manualDate').value, s = $('manualStart').value, en = $('manualEnd').value;
  if (!d || !s || !en) return toast('Preencha data, início e fim', true);
  const start = new Date(`${d}T${s}:00`), end = new Date(`${d}T${en}:00`);
  if (end <= start) return toast('O fim deve ser após o início', true);
  try {
    await Api.create({ ...currentForm(), start: iso(start), end: iso(end) });
    toast('Lançamento salvo');
    $('manualBox').classList.add('hidden');
    if (!state.running) $('descInput').value = '';
    await refresh();
  } catch (e) {
    toast('Erro: ' + e.message, true);
  }
});

/* --------------------------- Listagem --------------------------- */
function renderTotals() {
  const today = new Date();
  let day = 0, week = 0;
  for (const e of state.entries) {
    const isRun = state.running && e.id === state.running.id;
    const ms = isRun ? durMs(state.running) : durMs(e);
    week += ms;
    if (sameDay(new Date(e.timeInterval.start), today)) day += ms;
  }
  if (state.running && !state.entries.some((e) => e.id === state.running.id)) {
    week += durMs(state.running); day += durMs(state.running);
  }
  $('todayTotal').textContent = fmtHM(day);
  $('weekTotal').textContent = fmtHM(week);
  $('weekCount').textContent = state.entries.length;
}

function renderEntries() {
  const done = state.entries.filter((e) => e.timeInterval.end);
  if (!done.length) {
    $('entries').innerHTML = '<div class="empty-state">Nenhum apontamento nesta semana ainda. Bora começar? ⏱</div>';
    return;
  }
  const groups = {};
  for (const e of done) {
    const k = new Date(e.timeInterval.start).toDateString();
    (groups[k] ||= []).push(e);
  }
  $('entries').innerHTML = Object.keys(groups)
    .sort((a, b) => new Date(b) - new Date(a))
    .map((k) => {
      const list = groups[k].sort((a, b) => new Date(b.timeInterval.start) - new Date(a.timeInterval.start));
      const total = list.reduce((acc, e) => acc + durMs(e), 0);
      return `<div class="day">
        <div class="day-head"><span>${fmtDay(new Date(k))}</span><b>${fmtHM(total)}</b></div>
        ${list.map(entryHtml).join('')}
      </div>`;
    })
    .join('');
}

function entryHtml(e) {
  const p = state.projectById[e.projectId];
  const tags = (e.tagIds || []).map((id) => state.tagById[id]).filter(Boolean);
  return `<div class="entry" data-id="${e.id}">
    <div class="info">
      <div class="title ${e.description ? '' : 'empty'}">${esc(e.description || 'Sem descrição')}</div>
      <div class="meta">
        ${p ? `<span class="pill" style="border-color:${esc(p.color || '#3a3a40')};color:${esc(p.color || '#f4f4f5')}">${esc(p.name)}</span>` : ''}
        ${tags.map((t) => `<span class="pill">#${esc(t.name)}</span>`).join('')}
        ${e.billable ? '<span class="pill">$</span>' : ''}
      </div>
    </div>
    <span class="range">${fmtTime(e.timeInterval.start)} – ${fmtTime(e.timeInterval.end)}</span>
    <span class="dur">${fmtClock(durMs(e))}</span>
    <div class="act">
      <button data-act="continue" title="Continuar">▶</button>
      <button data-act="delete" title="Excluir">🗑</button>
    </div>
  </div>`;
}

$('entries').addEventListener('click', async (ev) => {
  const btn = ev.target.closest('button[data-act]');
  if (!btn) return;
  const id = btn.closest('.entry').dataset.id;
  const e = state.entries.find((x) => x.id === id);
  if (!e) return;
  try {
    if (btn.dataset.act === 'continue') {
      await fillForm(e);
      await startTimer({ description: e.description, projectId: e.projectId, taskId: e.taskId, tagIds: e.tagIds || [], billable: e.billable });
    } else if (btn.dataset.act === 'delete') {
      if (!confirm('Excluir este apontamento?')) return;
      await Api.remove(id);
      toast('Apontamento excluído');
      await refresh();
    }
  } catch (err) {
    toast('Erro: ' + err.message, true);
  }
});

/* ---------------------------- Init ----------------------------- */
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});

(async () => {
  if (!state.apiKey) return showLogin();
  try { await boot(); } catch (e) { showLogin('Sessão inválida: ' + e.message); }
})();
