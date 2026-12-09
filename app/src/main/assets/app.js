'use strict';

// File extension -> [highlight.js language, tree badge, badge colour]
const TYPES = {
  cs: ['csharp', 'C#', '#a77bf3'], csx: ['csharp', 'C#', '#a77bf3'],
  ts: ['typescript', 'TS', '#3b8eea'], tsx: ['typescript', 'TS', '#3b8eea'],
  js: ['javascript', 'JS', '#d9b72b'], jsx: ['javascript', 'JS', '#d9b72b'],
  mjs: ['javascript', 'JS', '#d9b72b'], cjs: ['javascript', 'JS', '#d9b72b'],
  html: ['xml', '<>', '#e8703a'], htm: ['xml', '<>', '#e8703a'],
  cshtml: ['xml', '<>', '#a77bf3'], razor: ['xml', '<>', '#a77bf3'],
  vue: ['xml', '<>', '#42b883'], svelte: ['xml', '<>', '#e8703a'],
  xml: ['xml', '<>', '#8a9a5b'], xaml: ['xml', '<>', '#8a9a5b'], svg: ['xml', '<>', '#8a9a5b'],
  csproj: ['xml', '<>', '#8a9a5b'], config: ['xml', '<>', '#8a9a5b'],
  css: ['css', '#', '#42a5f5'], scss: ['scss', '#', '#d6689a'], less: ['less', '#', '#6f8fd6'],
  json: ['json', '{}', '#cbaa3c'], md: ['markdown', 'M↓', '#519aba'],
  yml: ['yaml', 'Y', '#c76b9a'], yaml: ['yaml', 'Y', '#c76b9a'],
  java: ['java', 'J', '#e06c4f'], kt: ['kotlin', 'KT', '#a77bf3'], kts: ['kotlin', 'KT', '#a77bf3'],
  gradle: ['gradle', 'G', '#4fa89b'], dart: ['dart', 'D', '#40c4c0'], swift: ['swift', 'SW', '#e8703a'],
  py: ['python', 'PY', '#4b8bbe'], php: ['php', 'PHP', '#8892bf'], rb: ['ruby', 'RB', '#d9534f'],
  go: ['go', 'GO', '#29beb0'], rs: ['rust', 'RS', '#d08a5a'],
  c: ['c', 'C', '#6f9fd8'], h: ['c', 'H', '#a77bf3'], cpp: ['cpp', 'C+', '#6f9fd8'], hpp: ['cpp', 'H+', '#a77bf3'],
  sql: ['sql', 'DB', '#d68fb0'], sh: ['bash', '$', '#89c05a'], ps1: ['powershell', 'PS', '#3b8eea'],
  ini: ['ini', '⚙', '#9aa0a6'], toml: ['ini', '⚙', '#9aa0a6'], properties: ['ini', '⚙', '#9aa0a6'],
  vb: ['vbnet', 'VB', '#6f8fd6'], lua: ['lua', 'LU', '#6f8fd6'], r: ['r', 'R', '#4b8bbe'],
};
const THEMES = { dark: ['#181818', false], light: ['#e8e8e8', true], dusk: ['#231d2f', false] };
const MAX_HIGHLIGHT = 400000; // characters; larger files are shown uncoloured
const MAX_LINES = 20000;

const $ = id => document.getElementById(id);
const viewer = $('viewer');

function load(key, fallback) {
  try { const v = localStorage.getItem(key); return v === null ? fallback : JSON.parse(v); }
  catch (e) { return fallback; }
}
function save(key, value) {
  try { localStorage.setItem(key, JSON.stringify(value)); } catch (e) { /* storage unavailable */ }
}

const state = {
  theme: load('theme', 'dark'),
  size: load('size', 14),
  wrap: load('wrap', false),
  root: null,
  tabs: [],       // {id, name, text, top, left}
  active: null,
};

// ---- native calls ----------------------------------------------------------
const pending = new Map();
let nextRequest = 1;
function call(method, docId) {
  return new Promise((resolve, reject) => {
    const id = nextRequest++;
    pending.set(id, { resolve, reject });
    Native[method](id, docId);
  });
}

// ---- helpers ---------------------------------------------------------------
function el(tag, className, text) {
  const e = document.createElement(tag);
  if (className) e.className = className;
  if (text !== undefined) e.textContent = text;
  return e;
}
let toastTimer;
function toast(message) {
  $('toast').textContent = message;
  $('toast').hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { $('toast').hidden = true; }, 2500);
}
function typeOf(name) {
  const lower = name.toLowerCase();
  if (lower === 'dockerfile') return ['dockerfile', '🐳', '#3b8eea'];
  if (lower === 'makefile') return ['makefile', 'MK', '#89c05a'];
  const ext = lower.slice(lower.lastIndexOf('.') + 1);
  return Object.prototype.hasOwnProperty.call(TYPES, ext) ? TYPES[ext] : ['plaintext', '≡', ''];
}
const narrow = () => window.matchMedia('(max-width:599px)').matches;
const showSidebar = show => document.body.classList.toggle('no-sidebar', !show);
const sidebarShown = () => !document.body.classList.contains('no-sidebar');

// ---- file tree -------------------------------------------------------------
const expanded = new Set();

async function renderChildren(folderId, container, depth) {
  container.replaceChildren(el('div', 'note', 'Loading…'));
  let items;
  try {
    items = JSON.parse(await call('list', folderId));
  } catch (e) {
    container.replaceChildren(el('div', 'note', e.message));
    return;
  }
  items.sort((a, b) => (b.dir - a.dir) || a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }));
  container.replaceChildren();
  if (!items.length) container.append(el('div', 'note', 'Empty folder'));
  for (const item of items) addRow(item, container, depth);
}

function addRow(item, container, depth) {
  const row = el('button', 'row');
  row.style.paddingLeft = (8 + depth * 14) + 'px';
  row.dataset.id = item.id;
  const chev = el('span', 'chev', item.dir ? '▶' : '');
  const type = item.dir ? null : typeOf(item.name);
  const icon = el('span', 'icon', item.dir ? '📁' : type[1]);
  if (type) icon.style.color = type[2];
  row.append(chev, icon, el('span', '', item.name));
  container.append(row);

  if (!item.dir) {
    row.classList.toggle('active', item.id === state.active);
    row.onclick = () => openFile(item);
    return;
  }
  const children = el('div');
  container.append(children);
  const setOpen = open => {
    chev.textContent = open ? '▼' : '▶';
    children.hidden = !open;
    if (open) {
      expanded.add(item.id);
      if (!children.hasChildNodes()) renderChildren(item.id, children, depth + 1);
    } else {
      expanded.delete(item.id);
    }
  };
  row.onclick = () => setOpen(children.hidden);
  children.hidden = true;
  if (expanded.has(item.id)) setOpen(true);
}

// ---- viewer ----------------------------------------------------------------
// Split highlighted HTML into lines, re-opening any span that crosses a line break.
function splitLines(html) {
  const lines = [], open = [];
  let line = '';
  for (const [token] of html.matchAll(/<[^>]+>|\n|[^<\n]+/g)) {
    if (token === '\n') {
      lines.push(line + '</span>'.repeat(open.length));
      line = open.join('');
    } else {
      if (token.startsWith('</')) open.pop();
      else if (token.startsWith('<')) open.push(token);
      line += token;
    }
  }
  lines.push(line + '</span>'.repeat(open.length));
  return lines;
}
const escapeHtml = s => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

function buildCode(tab) {
  const text = tab.text.replace(/\r\n?/g, '\n').replace(/\n$/, '');
  const language = typeOf(tab.name)[0];
  const colour = text.length <= MAX_HIGHLIGHT && hljs.getLanguage(language);
  const html = colour ? hljs.highlight(text, { language, ignoreIllegals: true }).value : escapeHtml(text);
  const lines = splitLines(html);
  const shown = lines.slice(0, MAX_LINES);
  const code = el('div', 'code');
  code.style.setProperty('--digits', String(shown.length).length);
  // Safe: highlight.js and escapeHtml both escape the file's own text.
  code.innerHTML = shown.map((l, i) =>
    `<div class="line" data-n="${i + 1}"><span class="src">${l || ' '}\n</span></div>`).join('');
  if (lines.length > MAX_LINES) code.append(el('div', 'note', `Only the first ${MAX_LINES} lines are shown.`));
  return code;
}

function showActive() {
  const tab = state.tabs.find(t => t.id === state.active);
  $('title').textContent = tab ? tab.name : 'CodeCubix';
  document.querySelectorAll('.row').forEach(r => r.classList.toggle('active', r.dataset.id === state.active));
  if (!tab) {
    const empty = el('div', 'empty');
    empty.append(el('div', '', state.root ? 'Pick a file from the explorer.' : 'Open a folder to browse your code.'));
    if (!state.root) {
      const open = el('button', '', 'Open folder');
      open.onclick = () => Native.pickFolder();
      empty.append(open);
    }
    viewer.replaceChildren(empty);
    return;
  }
  viewer.replaceChildren(buildCode(tab));
  viewer.scrollTop = tab.top;
  viewer.scrollLeft = tab.left;
}

function renderTabs() {
  $('tabs').replaceChildren(...state.tabs.map(tab => {
    const box = el('div', 'tab' + (tab.id === state.active ? ' active' : ''));
    const name = el('button', 'name', tab.name);
    name.onclick = () => activate(tab.id);
    const close = el('button', 'close', '×');
    close.setAttribute('aria-label', 'Close ' + tab.name);
    close.onclick = () => closeTab(tab.id);
    box.append(name, close);
    return box;
  }));
  const current = document.querySelector('.tab.active');
  if (current) current.scrollIntoView({ block: 'nearest', inline: 'nearest' });
}

function rememberScroll() {
  const tab = state.tabs.find(t => t.id === state.active);
  if (tab) { tab.top = viewer.scrollTop; tab.left = viewer.scrollLeft; }
}
function activate(id) {
  rememberScroll();
  state.active = id;
  renderTabs();
  showActive();
}
function closeTab(id) {
  rememberScroll();
  const i = state.tabs.findIndex(t => t.id === id);
  state.tabs.splice(i, 1);
  if (state.active === id) {
    const next = state.tabs[Math.min(i, state.tabs.length - 1)];
    state.active = next ? next.id : null;
    showActive();
  }
  renderTabs();
}

let latestOpen = 0;
async function openFile(item) {
  const mine = ++latestOpen;
  const root = state.root;
  if (!state.tabs.some(t => t.id === item.id)) {
    let text;
    try { text = await call('read', item.id); }
    catch (e) { toast(e.message); return; }
    if (mine !== latestOpen || root !== state.root) return; // a newer tap won
    state.tabs.push({ id: item.id, name: item.name, text, top: 0, left: 0 });
    if (state.tabs.length > 8) state.tabs.splice(state.tabs.findIndex(t => t.id !== state.active), 1);
  }
  activate(item.id);
  if (narrow()) showSidebar(false);
}

// ---- folder ----------------------------------------------------------------
function openFolder(folder) {
  state.root = folder;
  state.tabs = [];
  state.active = null;
  expanded.clear();
  $('folderName').textContent = folder ? folder.name : 'Explorer';
  $('tree').replaceChildren();
  if (folder) renderChildren(folder.id, $('tree'), 0);
  else $('tree').append(el('div', 'note', 'No folder open.'));
  renderTabs();
  showActive();
}

// Re-reads the tree and every open file, keeping expanded folders and tabs.
async function refresh() {
  if (!state.root) return;
  rememberScroll();
  renderChildren(state.root.id, $('tree'), 0);
  for (const tab of [...state.tabs]) {
    try { tab.text = await call('read', tab.id); }
    catch (e) { closeTab(tab.id); }
  }
  showActive();
}

// ---- settings --------------------------------------------------------------
function setTheme(name) {
  state.theme = Object.prototype.hasOwnProperty.call(THEMES, name) ? name : 'dark';
  document.documentElement.dataset.theme = state.theme;
  save('theme', state.theme);
  document.querySelectorAll('#themeMenu button').forEach(b => b.classList.toggle('on', b.dataset.set === state.theme));
  Native.setBars(...THEMES[state.theme]);
}
function setSize(px) {
  const size = Math.min(40, Math.max(8, px));
  // keep roughly the same place in the file
  const ratio = size / state.size;
  const top = viewer.scrollTop;
  state.size = size;
  viewer.style.setProperty('--size', size + 'px');
  viewer.scrollTop = top * ratio;
  save('size', size);
}
function setWrap(on) {
  state.wrap = on;
  viewer.classList.toggle('wrap', on);
  $('btnWrap').classList.toggle('on', on);
  save('wrap', on);
}

// Pinch to resize the font
let pinch = null;
const spread = t => Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY);
viewer.addEventListener('touchstart', e => {
  if (e.touches.length === 2) pinch = { distance: spread(e.touches), size: state.size };
}, { passive: true });
viewer.addEventListener('touchmove', e => {
  if (!pinch || e.touches.length !== 2) return;
  e.preventDefault();
  const size = Math.round(pinch.size * spread(e.touches) / pinch.distance);
  if (size !== state.size) setSize(size);
}, { passive: false });
viewer.addEventListener('touchend', e => { if (e.touches.length < 2) pinch = null; });
viewer.addEventListener('touchcancel', () => { pinch = null; });

$('btnMenu').onclick = () => showSidebar(!sidebarShown());
$('shade').onclick = () => showSidebar(false);
$('btnSmaller').onclick = () => { setSize(state.size - 1); toast(state.size + ' px'); };
$('btnBigger').onclick = () => { setSize(state.size + 1); toast(state.size + ' px'); };
$('btnWrap').onclick = () => { setWrap(!state.wrap); toast(state.wrap ? 'Word wrap on' : 'Word wrap off'); };
$('btnRotate').onclick = () => Native.toggleLandscape();
$('btnTheme').onclick = e => { e.stopPropagation(); $('themeMenu').hidden = !$('themeMenu').hidden; };
document.addEventListener('click', () => { $('themeMenu').hidden = true; });
document.querySelectorAll('#themeMenu button').forEach(b => { b.onclick = () => setTheme(b.dataset.set); });
$('btnOpen').onclick = () => Native.pickFolder();
$('btnRefresh').onclick = refresh;

// Entry points used by MainActivity
window.App = {
  onNative(id, ok, payload) {
    const request = pending.get(id);
    if (!request) return;
    pending.delete(id);
    if (ok) request.resolve(payload); else request.reject(new Error(payload));
  },
  openLastFolder() {
    const saved = Native.lastFolder();
    openFolder(saved ? JSON.parse(saved) : null);
    showSidebar(true);
  },
  back() {
    if (!$('themeMenu').hidden) { $('themeMenu').hidden = true; return true; }
    if (narrow() && sidebarShown()) { showSidebar(false); return true; }
    if (state.active) { closeTab(state.active); return true; }
    return false;
  },
};

setTheme(state.theme);
setSize(state.size);
setWrap(state.wrap);
App.openLastFolder();
