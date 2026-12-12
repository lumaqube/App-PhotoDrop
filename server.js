'use strict';
// PhotoDrop: a small local server for the booth PC.
//  - Phones (same Wi-Fi) open /m?t=<token> from the QR code and send photos.
//  - The booth screen (this PC only, http://localhost:<port>/) lists them,
//    puts them in a template and prints.
const http = require('node:http');
const fs = require('node:fs');
const fsp = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const crypto = require('node:crypto');
const net = require('node:net');
const util = require('node:util');
const { spawn, execFile } = require('node:child_process');
const QRCode = require('qrcode');

// Running as PhotoDrop.exe (Node single executable): the pages are inside the exe,
// and everything the operator may change (config, templates, data) sits next to it.
let sea = null;
try { sea = require('node:sea'); if (!sea.isSea()) sea = null; } catch { sea = null; }

const ROOT = sea ? path.dirname(process.execPath) : __dirname;
const PUBLIC = path.join(ROOT, 'public');
const TEMPLATES = path.join(ROOT, 'templates');
const DATA = path.join(ROOT, 'data');
const INBOX = path.join(DATA, 'inbox');
const OUTPUT = path.join(DATA, 'output');
const CONFIG_PATH = path.join(ROOT, 'config.json');
const LOG_PATH = path.join(DATA, 'photodrop.log');

// The exe has no console window: what it would print goes to data\photodrop.log.
if (sea) {
  try {
    fs.mkdirSync(DATA, { recursive: true });
    if (fs.existsSync(LOG_PATH) && fs.statSync(LOG_PATH).size > 2 * 1048576) fs.renameSync(LOG_PATH, LOG_PATH + '.old');
  } catch { /* read-only folder: no log */ }
  const write = (level, args) => {
    const line = `${new Date().toLocaleString('sv')} ${level} ${util.format(...args)}\n`;
    try { fs.appendFileSync(LOG_PATH, line); } catch { /* no log */ }
  };
  console.log = (...a) => write('INFO ', a);
  console.warn = (...a) => write('WARN ', a);
  console.error = (...a) => write('ERROR', a);
}

const DEFAULTS = {
  port: 3960,
  publicHost: '',          // empty = this PC's LAN address (auto)
  eventTitle: 'PhotoDrop',
  tokenMinutes: 30,        // how long a QR code keeps working
  maxUploadMB: 15,
  keepHours: 24,           // photos in the inbox are deleted after this
  printMode: 'browser',    // 'browser' (print dialog / --kiosk-printing) or 'hotfolder'
  hotFolder: '',           // e.g. the booth software's hot folder
  qboothFolder: '',        // QBooth Automation Studio's Source Folder: "Send to QBooth AI" copies photos there; empty = to-qbooth next to the exe
  qboothResultFolder: '',  // suggested Result Folder for Automation (PhotoDrop only creates it); empty = results next to the exe
  qboothTemplate: '',      // the AI Online template (.qso) Automation runs; empty = PhotoDrop-AI.qso next to the exe
  qboothDir: 'C:\\QBooth', // QBooth's own folder: the model list is read from its settings\cloud_ai_models.json
  wifiSsid: '',            // optional: a QR code to join the guest Wi-Fi
  wifiPassword: '',
  openBooth: true,         // open the booth screen (Edge, full screen) on start
  kioskPrinting: true,     // with it, Edge prints to the default printer without a dialog
  pin: '1234',             // operator PIN for the admin area (digits)
  phoneHidden: [],         // templates (file names without .json) not offered on the phone; 'ai' = the AI template
};

function loadConfig() {
  if (!fs.existsSync(CONFIG_PATH)) {
    fs.writeFileSync(CONFIG_PATH, JSON.stringify(DEFAULTS, null, 2));
  }
  try {
    // strip a BOM (Notepad / PowerShell may add one)
    const own = JSON.parse(fs.readFileSync(CONFIG_PATH, 'utf8').replace(/^﻿/, ''));
    const merged = { ...DEFAULTS, ...own };
    // A setting added in a newer version is written into the file, so the
    // operator can see and change it (e.g. the PIN).
    if (Object.keys(DEFAULTS).some(k => !(k in own))) {
      try { fs.writeFileSync(CONFIG_PATH, JSON.stringify(merged, null, 2)); } catch { /* read-only folder */ }
    }
    return merged;
  } catch (e) {
    console.error('config.json is not valid JSON, using defaults:', e.message);
    return { ...DEFAULTS };
  }
}
const config = loadConfig();

// Admin changes (e.g. which templates the phone shows) are written back into
// config.json; the rest of the file stays as the operator wrote it.
function saveConfig(patch) {
  let own = {};
  try { own = JSON.parse(fs.readFileSync(CONFIG_PATH, 'utf8').replace(/^\uFEFF/, '')); } catch { own = { ...config }; }
  Object.assign(own, patch);
  const tmp = CONFIG_PATH + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(own, null, 2));
  fs.renameSync(tmp, CONFIG_PATH);
  Object.assign(config, patch);
}
const portOf = c => Number(process.env.PHOTODROP_PORT || c.port);
let PORT = portOf(config);

fs.mkdirSync(INBOX, { recursive: true });
fs.mkdirSync(OUTPUT, { recursive: true });

// First start of the exe: put the sample templates next to it, so they can be edited.
if (sea && !fs.existsSync(TEMPLATES)) {
  fs.mkdirSync(TEMPLATES, { recursive: true });
  for (const t of JSON.parse(sea.getAsset('templates.json', 'utf8'))) {
    fs.writeFileSync(path.join(TEMPLATES, t.file), t.content);
  }
}
fs.mkdirSync(TEMPLATES, { recursive: true });

async function readPage(name) {
  return sea ? Buffer.from(sea.getAsset(name)) : fsp.readFile(path.join(PUBLIC, name));
}

// Restart: read config.json again (port, PIN, folders...). Everyone has to
// enter the PIN again.
function reloadConfig() {
  const fresh = loadConfig();
  for (const k of Object.keys(config)) delete config[k];
  Object.assign(config, fresh);
  PORT = portOf(config);
  PIN = pinOf(config);
  opKeys.clear();
}
async function servePage(res, name, type = 'text/html; charset=utf-8') {
  try {
    send(res, 200, await readPage(name), type);
  } catch {
    send(res, 404, { error: 'not found' });
  }
}

// ---------- helpers ----------
function lanAddress() {
  if (config.publicHost) return config.publicHost;
  const all = [];
  for (const [name, list] of Object.entries(os.networkInterfaces())) {
    for (const a of list || []) {
      if (a.family !== 'IPv4' || a.internal || a.address.startsWith('169.254.')) continue;
      all.push({ name, address: a.address });
    }
  }
  // Prefer the Windows Mobile hotspot (192.168.137.x), then Wi-Fi, then anything private.
  const pick = all.find(a => a.address.startsWith('192.168.137.'))
    || all.find(a => /wi-?fi|wlan/i.test(a.name))
    || all.find(a => /^(192\.168|10\.|172\.(1[6-9]|2\d|3[01]))/.test(a.address))
    || all[0];
  return pick ? pick.address : 'localhost';
}

function isLocal(req) {
  const a = req.socket.remoteAddress || '';
  return a === '127.0.0.1' || a === '::1' || a === '::ffff:127.0.0.1';
}

function send(res, status, body, type = 'application/json; charset=utf-8', extra = {}) {
  const data = typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body);
  res.writeHead(status, { 'Content-Type': type, 'Cache-Control': 'no-store', ...extra });
  res.end(data);
}

function readBody(req, limit) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', c => {
      size += c.length;
      if (size > limit) { reject(Object.assign(new Error('too large'), { status: 413 })); req.destroy(); return; }
      chunks.push(c);
    });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

function imageKind(buf) {
  if (buf.length > 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'jpg';
  if (buf.length > 8 && buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'png';
  return null;
}

function cleanName(s) {
  return String(s || '').replace(/[\u0000-\u001f\u007f<>]/g, '').trim().slice(0, 40);
}

function stamp(d = new Date()) {
  const p = n => String(n).padStart(2, '0');
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}_${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
}

// ---------- upload tokens (in the QR code) ----------
// A token works for tokenMinutes. A new one is made when the current one is half used,
// so a QR code on screen always has at least half its time left.
let tokens = [];
function currentToken() {
  const now = Date.now();
  const life = config.tokenMinutes * 60e3;
  tokens = tokens.filter(t => t.expires > now);
  let t = tokens[tokens.length - 1];
  if (!t || t.expires - now < life / 2) {
    t = { value: crypto.randomBytes(5).toString('hex'), expires: now + life };
    tokens.push(t);
  }
  return t;
}
function tokenValid(v) {
  return typeof v === 'string' && tokens.some(t => t.value === v && t.expires > Date.now());
}

// ---------- rate limit (per phone) ----------
const hits = new Map();
function allowUpload(ip) {
  const now = Date.now();
  const list = (hits.get(ip) || []).filter(t => now - t < 10 * 60e3);
  if (list.length >= 30) { hits.set(ip, list); return false; }
  list.push(now);
  hits.set(ip, list);
  return true;
}

// ---------- photos (inbox) ----------
const photos = new Map(); // id -> { id, name, createdAt, file }
function loadInbox() {
  for (const f of fs.readdirSync(INBOX)) {
    if (!f.endsWith('.json')) continue;
    try {
      const meta = JSON.parse(fs.readFileSync(path.join(INBOX, f), 'utf8'));
      if (['', 'error', 'done', 'processing'].some(d => fs.existsSync(path.join(INBOX, d, meta.file)))) photos.set(meta.id, meta);
    } catch { /* skip broken */ }
  }
}
loadInbox();

async function removePhoto(id) {
  const p = photos.get(id);
  if (!p) return false;
  photos.delete(id);
  for (const d of ['', 'error', 'done', 'processing']) await fsp.rm(path.join(INBOX, d, p.file), { force: true });
  await fsp.rm(path.join(INBOX, `${id}.json`), { force: true });
  broadcast('removed', { id });
  return true;
}

setInterval(() => {
  const limit = Date.now() - config.keepHours * 3600e3;
  for (const p of [...photos.values()]) if (p.createdAt < limit) removePhoto(p.id);
}, 10 * 60e3).unref();

// ---------- live updates for the booth screen ----------
const clients = new Set();
function broadcast(event, data) {
  const msg = `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
  for (const res of clients) res.write(msg);
}
setInterval(() => { for (const res of clients) res.write(': ping\n\n'); }, 25e3).unref();

// ---------- templates ----------
async function listTemplates() {
  const out = [];
  for (const f of (await fsp.readdir(TEMPLATES)).sort()) {
    if (!f.endsWith('.json')) continue;
    try {
      const t = JSON.parse(await fsp.readFile(path.join(TEMPLATES, f), 'utf8'));
      t.id = f.replace(/\.json$/, '');
      out.push(t);
    } catch (e) {
      console.error(`template ${f} skipped: ${e.message}`);
    }
  }
  return out;
}

// ---------- QBooth AI Online template (.qso) ----------
// A .qso is plain JSON (QBoothWPF OnlineStudioUtils). Automation Studio reloads
// it for every photo, so a save here applies to the next photo. Only the
// fields below are touched; everything else in the file is kept as it is.
const DEFAULT_MODEL = 'qbc_gpt-image-2.5-flare_i2i'; // Built-in GPT Image 2.5 Flare
const DEFAULT_QUALITY = 'Low';
const DEFAULT_AR = '2:3 Portrait';
const PROVIDER_QBOOTH_CLOUD = 3;

// QBooth Automation pointed at PhotoDrop's own inbox (instead of to-qbooth)
// takes every uploaded photo straight away, before the operator chose to send
// it, and leaves processing\ / done\ / error\ folders there. Spend no AI
// credit by surprise: warn on the booth screen.
const WATCH_DIRS = ['processing', 'done', 'error'];
const WATCH_IDLE_MS = 5 * 60 * 1000;
function inboxWatched() {
  const dirs = WATCH_DIRS.map(d => path.join(INBOX, d)).filter(d => fs.existsSync(d));
  if (!dirs.length) return false;
  // Leftovers from before the Source Folder was fixed: no activity for 5 min.
  // Put the photos back in the inbox and remove the folders. If Automation
  // still watches the inbox it makes them again, and the warning comes back.
  let newest = 0;
  for (const d of dirs) {
    try {
      newest = Math.max(newest, fs.statSync(d).mtimeMs);
      for (const f of fs.readdirSync(d)) newest = Math.max(newest, fs.statSync(path.join(d, f)).mtimeMs);
    } catch { newest = Date.now(); }
  }
  if (Date.now() - newest < WATCH_IDLE_MS) return true;
  for (const d of dirs) {
    try {
      for (const f of fs.readdirSync(d)) {
        const to = path.join(INBOX, f);
        if (!fs.existsSync(to)) fs.renameSync(path.join(d, f), to);
      }
      fs.rmdirSync(d);
    } catch (e) { console.error('inbox tidy:', e.message); return true; }
  }
  console.log('inbox: old QBooth Automation folders tidied');
  return false;
}
// The photo file, also when Automation moved it out of the inbox.
function photoFileOf(meta) {
  for (const d of ['', 'error', 'done', 'processing']) {
    const f = path.join(INBOX, d, meta.file);
    if (fs.existsSync(f)) return f;
  }
  return null;
}

// Where "Send to QBooth AI" puts the photo = Automation's Source Folder.
function qboothFolder() {
  return config.qboothFolder || path.join(ROOT, 'to-qbooth');
}
function resultFolder() {
  return config.qboothResultFolder || path.join(ROOT, 'results');
}
// A folder the operator may give Automation: absolute, not PhotoDrop's own data.
function folderProblem(f) {
  if (!f) return '';
  if (!path.isAbsolute(f) || /[<>"|?*]/.test(f.slice(2))) return 'folder_bad';
  const a = path.resolve(f).toLowerCase(), d = path.resolve(DATA).toLowerCase();
  if (a === d || a.startsWith(d + path.sep)) return 'folder_data';
  if (a === path.resolve(ROOT).toLowerCase()) return 'folder_root';
  return '';
}

// Windows' own folder picker, on the booth PC (the booth page is local only).
let picking = false;
function pickFolder(start, title) {
  return new Promise(resolve => {
    if (picking) return resolve(null);
    picking = true;
    const ps = [
      '[Console]::OutputEncoding = [Text.Encoding]::UTF8',
      'Add-Type -AssemblyName System.Windows.Forms',
      '$o = New-Object System.Windows.Forms.Form',
      '$o.TopMost = $true',
      '$d = New-Object System.Windows.Forms.FolderBrowserDialog',
      '$d.Description = $env:PD_TITLE',
      '$d.ShowNewFolderButton = $true',
      'if ($env:PD_START -and (Test-Path -LiteralPath $env:PD_START)) { $d.SelectedPath = $env:PD_START }',
      "if ($d.ShowDialog($o) -eq 'OK') { [Console]::Out.Write($d.SelectedPath) }",
    ].join('\n');
    const enc = Buffer.from(ps, 'utf16le').toString('base64');
    execFile('powershell.exe', ['-NoProfile', '-STA', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', enc],
      { windowsHide: true, timeout: 10 * 60 * 1000, env: { ...process.env, PD_START: start || '', PD_TITLE: title || '' } },
      (err, out) => { picking = false; resolve(err ? null : String(out || '').trim()); });
  });
}

function templatePath() {
  return config.qboothTemplate || path.join(ROOT, 'PhotoDrop-AI.qso');
}

function arName(ratio) {
  const [w, h] = ratio.split(':').map(Number);
  if (!w || !h) return null;
  return `${w}:${h} ${w === h ? 'Square' : w > h ? 'Landscape' : 'Portrait'}`;
}

// QBooth's Built-in (Cloud AI) image models, the way its model picker groups them:
// rows sharing a group_code are one model with a Low / Medium / High choice.
const FALLBACK_MODELS = [{
  id: DEFAULT_MODEL, name: 'GPT Image 2.5 Flare',
  qualities: [{ quality: 'Low', tokens: 9 }, { quality: 'Medium', tokens: 11 }, { quality: 'High', tokens: 16 }],
  tokens: 9, ratios: ['1:1', '2:3', '3:2', '3:4', '4:3', '9:16', '16:9'].map(arName)
}];
function cloudModels() {
  let rows;
  try {
    const file = path.join(config.qboothDir, 'settings', 'cloud_ai_models.json');
    rows = JSON.parse(fs.readFileSync(file, 'utf8').replace(/^﻿/, '')).models || [];
  } catch {
    return { models: FALLBACK_MODELS, fromQBooth: false };
  }
  const rank = q => ({ low: 0, medium: 1, high: 2 })[String(q).toLowerCase()] ?? 3;
  const word = q => ({ low: 'Low', medium: 'Medium', high: 'High' })[String(q).toLowerCase()] || q || '';
  const out = [];
  const seen = new Set();
  for (const m of rows) {
    if (m.output !== 'image' || !m.supports_edit || !m.model_code) continue;
    const key = m.group_code || m.model_code;
    if (seen.has(key)) continue;
    seen.add(key);
    const group = m.group_code
      ? rows.filter(r => r.group_code === m.group_code && r.output === 'image').sort((a, b) => rank(a.quality) - rank(b.quality))
      : [m];
    out.push({
      id: `qbc_${key}_i2i`,
      name: (m.group_code && m.group_name) || m.display_name || key,
      qualities: m.group_code ? group.map(r => ({ quality: word(r.quality), tokens: r.token_price })) : [],
      tokens: group[0].token_price,
      ratios: (m.aspect_ratios || []).map(arName).filter(Boolean)
    });
  }
  return out.length ? { models: out, fromQBooth: true } : { models: FALLBACK_MODELS, fromQBooth: false };
}

function readQso(file) {
  return JSON.parse(fs.readFileSync(file, 'utf8').replace(/^﻿/, ''));
}

function newQso() {
  return {
    save_id: '', notes: 'Made with PhotoDrop',
    event_info: { caption: '', preview_image: [] },
    save_model: 'OL',
    model_online: {
      mAspectRatioStr: DEFAULT_AR,
      overlay: { overlay_source: 'global', overlay_image: { mOriFileName: '', mFileExt: '', mFileSizeKB: 0, mBase64: '' } },
      mServiceProvider: PROVIDER_QBOOTH_CLOUD, mModel: DEFAULT_MODEL,
      mPrompt: '', mPromptType: 0, mNegativePrompt: '',
      mBgOption: 'original',
      mGptModelSetting: { mQuality: DEFAULT_QUALITY, mInputFidelity: 'Low' }
    },
    chain_model: [], chain_status: false
  };
}

// What the editor shows.
function describeQso() {
  const file = templatePath();
  const exists = fs.existsSync(file);
  const warnings = [];
  let data = newQso();
  if (exists) {
    try { data = readQso(file); } catch (e) {
      return { file, exists, error: 'read_failed', detail: e.message };
    }
  }
  if (data.save_model !== 'OL' || !data.model_online) {
    return { file, exists, error: 'not_ol' };
  }
  const m = data.model_online;
  if (m.mPromptType === 1) warnings.push('dynamic');
  if ((data.chain_status && data.chain_model?.length) || 0) warnings.push('chain');
  if (m.mServiceProvider !== PROVIDER_QBOOTH_CLOUD) warnings.push('byok');
  const ov = m.overlay || {};
  return {
    file, exists, warnings,
    template: {
      model: m.mModel || DEFAULT_MODEL,
      quality: m.mGptModelSetting?.mQuality || DEFAULT_QUALITY,
      prompt: m.mPromptType === 1 ? '' : (m.mPrompt || ''),
      negative: m.mNegativePrompt || '',
      ar: m.mAspectRatioStr || 'Original',
      overlaySource: ov.overlay_source || 'global',
      overlayName: ov.overlay_image?.mOriFileName || '',
      hasOverlay: Boolean(ov.overlay_image?.mBase64),
      hasCover: Boolean(data.event_info?.preview_image?.some(p => p?.mBase64))
    },
    savedAt: exists ? fs.statSync(file).mtimeMs : 0
  };
}

// An error the page shows in its own language: { error: code, detail }.
function fail(code, detail) {
  const e = new Error(code);
  e.code = code;
  e.detail = detail;
  return e;
}

// ---------- operator PIN (AI Template tab) ----------
// The booth screen is the customer's screen too, so the AI Template editor is
// behind a PIN. The check is here, not only in the page: every /api/booth/ai
// call needs the key handed out by a correct PIN.
const pinOf = c => String(c.pin ?? '1234').replace(/\D/g, '') || '1234';
let PIN = pinOf(config);
const opKeys = new Map();              // key -> expires (ms)
const OP_KEY_MS = 30 * 60 * 1000;      // a key lives 30 min from its last use
let pinFails = 0;
let pinLockedUntil = 0;

function checkPin(pin) {
  const now = Date.now();
  if (now < pinLockedUntil) return { ok: false, wait: Math.ceil((pinLockedUntil - now) / 1000) };
  const a = Buffer.from(String(pin ?? ''));
  const b = Buffer.from(PIN);
  if (a.length === b.length && crypto.timingSafeEqual(a, b)) {
    pinFails = 0;
    const key = crypto.randomBytes(16).toString('hex');
    opKeys.set(key, now + OP_KEY_MS);
    return { ok: true, key };
  }
  // 5 wrong in a row = wait 60 s
  if (++pinFails >= 5) { pinFails = 0; pinLockedUntil = now + 60e3; return { ok: false, wait: 60 }; }
  return { ok: false };
}
function opKeyValid(req, url) {
  const key = req.headers['x-photodrop-key'] || url.searchParams.get('k') || '';
  const exp = opKeys.get(key);
  if (!exp || exp < Date.now()) { opKeys.delete(key); return false; }
  opKeys.set(key, Date.now() + OP_KEY_MS);
  return true;
}

function sleep(ms) { return new Promise(r => setTimeout(r, ms)); }

async function saveQso(body) {
  const file = templatePath();
  if (!/\.qso$/i.test(file)) throw fail('ext_qso');
  const data = fs.existsSync(file) ? readQso(file) : newQso();
  if (data.save_model !== 'OL' || !data.model_online) throw fail('not_ol');
  const m = data.model_online;

  const { models } = cloudModels();
  const model = models.find(x => x.id === body.model);
  if (model) {
    m.mModel = model.id;
    m.mServiceProvider = PROVIDER_QBOOTH_CLOUD;
    m.mGptModelSetting = { mInputFidelity: 'Low', ...(m.mGptModelSetting || {}) };
    if (model.qualities.length) {
      const q = model.qualities.find(x => x.quality === body.quality) || model.qualities[0];
      m.mGptModelSetting.mQuality = q.quality;
    }
  } else if (body.model !== m.mModel) {
    throw fail('unknown_model');
  }

  const ar = String(body.ar || 'Original');
  if (ar !== 'Original' && model && !model.ratios.includes(ar)) throw fail('ratio_unsupported', ar);
  m.mAspectRatioStr = ar;

  m.mPrompt = String(body.prompt || '').slice(0, 8000);
  m.mNegativePrompt = String(body.negative || '').slice(0, 4000);
  m.mPromptType = 0; // Automation refuses dynamic prompts (OnlineStudioRunner.DescribeFormFields)

  m.overlay = m.overlay || { overlay_source: 'global', overlay_image: {} };
  const src = ['global', 'none', 'self'].includes(body.overlaySource) ? body.overlaySource : 'global';
  if (src === 'self') {
    if (body.overlayPng) {
      const buf = Buffer.from(String(body.overlayPng), 'base64');
      if (imageKind(buf) !== 'png') throw fail('frame_png');
      m.overlay.overlay_image = {
        mOriFileName: cleanName(body.overlayName || 'frame.png').replace(/[\\/:*?"|]/g, '') || 'frame.png',
        mFileExt: 'png',
        mFileSizeKB: Math.round(buf.length / 10.24) / 100,
        mBase64: buf.toString('base64')
      };
    } else if (!m.overlay.overlay_image?.mBase64) {
      throw fail('frame_missing');
    }
  } else {
    // same as QBooth's own save: no embedded image unless the source is "self"
    m.overlay.overlay_image = { mOriFileName: '', mFileExt: '', mFileSizeKB: 0, mBase64: '' };
  }
  m.overlay.overlay_source = src;

  // Cover = the template's picture in QBooth's gallery and pickers
  // (event_info.preview_image). The page sends it already shrunk to 1600 px wide,
  // QBooth's own cap (ThumbnailCache.CoverMaxWidth).
  data.event_info = data.event_info || { caption: '', preview_image: [] };
  if (body.coverRemove) {
    data.event_info.preview_image = [];
  } else if (body.coverJpg) {
    const buf = Buffer.from(String(body.coverJpg), 'base64');
    if (imageKind(buf) !== 'jpg') throw fail('cover_image');
    data.event_info.preview_image = [{
      mOriFileName: 'cover.jpg', mFileExt: 'jpg',
      mFileSizeKB: Math.round(buf.length / 10.24) / 100,
      mBase64: buf.toString('base64')
    }];
  }

  data.save_model = 'OL';
  data.save_id = `OL_${Math.floor(Date.now() / 1000)}`;

  // Back up, then write next to it and swap in, so Automation never reads half a file.
  await fsp.mkdir(path.dirname(file), { recursive: true });
  if (fs.existsSync(file)) await fsp.copyFile(file, file + '.bak');
  const tmp = file + '.tmp';
  await fsp.writeFile(tmp, JSON.stringify(data, null, 2), 'utf8');
  for (let i = 0; ; i++) {
    try { await fsp.rename(tmp, file); break; } catch (e) {
      if (i >= 9) { await fsp.rm(tmp, { force: true }); throw fail('file_busy'); }
      await sleep(200); // Automation may be reading it right now
    }
  }
  console.log('AI template saved');
}

// ---------- static files ----------
const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.png': 'image/png', '.jpg': 'image/jpeg',
  '.svg': 'image/svg+xml', '.json': 'application/json; charset=utf-8'
};
async function serveFile(res, base, rel) {
  const file = path.resolve(base, '.' + path.sep + rel);
  if (!file.startsWith(base + path.sep)) return send(res, 404, { error: 'not found' });
  try {
    const data = await fsp.readFile(file);
    send(res, 200, data, TYPES[path.extname(file).toLowerCase()] || 'application/octet-stream');
  } catch {
    send(res, 404, { error: 'not found' });
  }
}

function uploadUrl() {
  return `http://${lanAddress()}:${PORT}/m?t=${currentToken().value}`;
}

// ---------- orders (what the phone sends) ----------
// The phone picks a frame (or the AI template) first, then takes the photos
// it needs. Every photo carries its order: one id for the set, its place in
// it, how many there are, and the frame. The booth shows them as one order.
function orderOf(q, id) {
  const order = /^[a-z0-9]{6,32}$/i.test(q.get('order') || '') ? q.get('order') : id;
  const n = Math.min(10, Math.max(1, parseInt(q.get('n'), 10) || 1));
  const idx = Math.min(n - 1, Math.max(0, parseInt(q.get('idx'), 10) || 0));
  const tpl = /^[\w.-]{1,80}$/.test(q.get('tpl') || '') ? q.get('tpl') : '';
  return { order, idx, n, tpl };
}

function aiTemplateInfo() {
  const file = templatePath();
  if (!fs.existsSync(file)) return null;
  try {
    const d = readQso(file);
    if (d.save_model !== 'OL' || !d.model_online) return null;
    return {
      caption: String(d.event_info?.caption || '').slice(0, 60),
      ratio: d.model_online.mAspectRatioStr || 'Original',
      cover: Boolean(d.event_info?.preview_image?.some(x => x?.mBase64))
    };
  } catch { return null; }
}

// all = for the admin list (every template, with a hidden flag)
async function phoneOptions(all = false) {
  const hidden = new Set(config.phoneHidden || []);
  const templates = (await listTemplates())
    .map(t => ({ ...t, hidden: hidden.has(t.id) }))
    .filter(t => all || !t.hidden);
  let ai = aiTemplateInfo();
  if (ai) ai = { ...ai, hidden: hidden.has('ai') };
  if (ai && ai.hidden && !all) ai = null;
  return { title: config.eventTitle, templates, ai, aiMissing: aiTemplateInfo() ? '' : 'template' };
}

// ---------- AI result: where it is, and its download link ----------
// QBooth Automation takes the photo from the Source Folder, moves it to done\
// (or error\) when it is finished, and with "Auto Upload Web QR" uploads the
// result and writes its link to <QBooth>\qr_manifest\web\<result name>.qr.
// With "Result File Format: Input Name" the result is called <prefix>_<our
// file name>, so the link is found by our file name. With "Auto" names there
// is no safe way to tell results apart: then no link, only "printed".
function qrManifestDir() {
  return path.join(config.qboothDir || 'C:\\QBooth', 'qr_manifest', 'web');
}
// Automation's own log pairs our file with its result, in every UI language:
//   "Processing : PhotoDrop_x.jpg"  then  "Process success, result : QIMG_OL_123.jpg"
//   or "Process error : <message>". Works with Result File Format Auto and Input Name.
// <QBooth>\log\automation\automation_yyyyMMdd.txt
const RESULT_FILE = /^[^\\/:*?"<>|\s]+\.(jpe?g|png|webp|gif|mp4|mov)$/i;
function automationLogFor(meta) {
  const dir = path.join(config.qboothDir || 'C:\\QBooth', 'log', 'automation');
  const day = t => { const d = new Date(t); return `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`; };
  const files = [...new Set([day(meta.qbSentAt || Date.now()), day(Date.now())])].map(d => path.join(dir, `automation_${d}.txt`));
  let lines = [];
  for (const f of files) {
    try {
      const st = fs.statSync(f);
      const fd = fs.openSync(f, 'r');
      const len = Math.min(st.size, 512 * 1024);
      const buf = Buffer.alloc(len);
      fs.readSync(fd, buf, 0, len, st.size - len);
      fs.closeSync(fd);
      lines = lines.concat(buf.toString('utf8').split(/\r?\n/));
    } catch { /* no log for that day */ }
  }
  const tail = ' : ' + meta.qbFile;
  let at = -1;
  for (let k = lines.length - 1; k >= 0; k--) if (lines[k].endsWith(tail)) { at = k; break; }
  if (at < 0) return null;
  // "13.16.32.343  Processing : x" -> when QBooth started on it
  let startedAt = 0;
  const m = /^(\d{2})[.:](\d{2})[.:](\d{2})/.exec(lines[at]);
  if (m) {
    const d = new Date(meta.qbSentAt || Date.now());
    d.setHours(+m[1], +m[2], +m[3], 0);
    if (d.getTime() < (meta.qbSentAt || 0) - 60e3) d.setDate(d.getDate() + 1);
    startedAt = d.getTime();
  }
  for (let k = at + 1; k < lines.length; k++) {
    const c = lines[k].lastIndexOf(' : ');
    if (c < 0) continue;
    const v = lines[k].slice(c + 3).trim();
    if (v === meta.qbFile) continue;
    return RESULT_FILE.test(v) ? { result: v } : { error: v.slice(0, 300) };
  }
  return { startedAt };
}
function readQrLink(file) {
  try {
    const url = fs.readFileSync(file, 'utf8').trim();
    return /^https?:\/\/\S+$/i.test(url) ? url : '';
  } catch { return ''; }
}
function saveMeta(meta) {
  fsp.writeFile(path.join(INBOX, `${meta.id}.json`), JSON.stringify(meta)).catch(() => {});
}
// The finished picture, when it is in PhotoDrop's Result Folder.
function aiResultFile(meta) {
  if (!meta.qbResult) return null;
  const f = path.join(resultFolder(), meta.qbResult);
  return fs.existsSync(f) ? f : null;
}
function aiStatusOf(meta) {
  if (!meta.qbFile) return { state: 'waiting' };
  const folder = qboothFolder();
  let state = 'processing';
  if (fs.existsSync(path.join(folder, meta.qbFile))) state = 'queued';
  else if (fs.existsSync(path.join(folder, 'error', meta.qbFile))) state = 'error';
  else if (fs.existsSync(path.join(folder, 'done', meta.qbFile))) state = 'done';
  if (meta.qbResult) state = 'done';

  let startedAt = 0;
  if (state !== 'queued' && !meta.qbResult && !meta.qbError) {
    const r = automationLogFor(meta);
    if (r?.startedAt) startedAt = r.startedAt;
    if (r?.result) { meta.qbResult = r.result; state = 'done'; saveMeta(meta); console.log(`AI result for ${meta.qbFile}: ${r.result}`); }
    else if (r?.error && state === 'error') { meta.qbError = r.error; saveMeta(meta); }
  }
  // Download link: <QBooth>\qr_manifest\web\<result name>.qr (Auto Upload Web QR).
  // Without a log entry, Input Name results carry our file name in theirs.
  if (!meta.qbUrl && (state === 'done' || state === 'processing')) {
    let url = '';
    if (meta.qbResult) url = readQrLink(path.join(qrManifestDir(), meta.qbResult.replace(/\.[^.]+$/, '') + '.qr'));
    if (!url) {
      const key = meta.qbFile.replace(/\.[^.]+$/, '').toLowerCase();
      try {
        const hit = fs.readdirSync(qrManifestDir()).find(f => f.toLowerCase().endsWith('.qr') && f.toLowerCase().includes(key));
        if (hit) url = readQrLink(path.join(qrManifestDir(), hit));
      } catch { /* no manifest folder yet */ }
    }
    if (url) { meta.qbUrl = url; saveMeta(meta); console.log(`AI result link found for ${meta.qbFile}`); }
  }
  const out = { state: meta.qbUrl ? 'ready' : state, since: meta.qbSentAt, image: Boolean(aiResultFile(meta)) };
  if (meta.qbUrl) out.url = meta.qbUrl;
  if (state === 'error' && meta.qbError) out.error = meta.qbError;
  // ms since QBooth started on it (server clock, so a phone's clock doesn't matter)
  if (state === 'processing' && startedAt) out.elapsed = Math.max(0, Date.now() - startedAt);
  return out;
}

function serveAiCover(res) {
  try {
    const img = readQso(templatePath()).event_info?.preview_image?.find(x => x?.mBase64);
    if (!img) return send(res, 404, { error: 'no cover' });
    const buf = Buffer.from(img.mBase64, 'base64');
    return send(res, 200, buf, imageKind(buf) === 'png' ? 'image/png' : 'image/jpeg');
  } catch {
    return send(res, 404, { error: 'no cover' });
  }
}

// ---------- routes ----------
async function handle(req, res) {
  const url = new URL(req.url, 'http://x');
  const p = url.pathname;
  const local = isLocal(req);

  // Phone side (anyone on the network)
  if (req.method === 'GET' && (p === '/icon.svg' || p === '/favicon.ico')) {
    return servePage(res, 'icon.svg', 'image/svg+xml');
  }
  if (req.method === 'GET' && p === '/i18n.js') {
    return servePage(res, 'i18n.js', 'text/javascript; charset=utf-8');
  }
  if (req.method === 'GET' && (p === '/m' || (p === '/' && !local))) {
    return servePage(res, 'mobile.html');
  }
  if (req.method === 'GET' && p === '/api/check') {
    return send(res, 200, { ok: tokenValid(url.searchParams.get('t')), title: config.eventTitle });
  }
  if (req.method === 'GET' && p === '/compose.js') {
    return servePage(res, 'compose.js', 'text/javascript; charset=utf-8');
  }
  // What the phone may choose from: the templates the admin left on, and the AI template.
  if (req.method === 'GET' && p === '/api/phone/options') {
    if (!tokenValid(url.searchParams.get('t'))) return send(res, 403, { error: 'expired' });
    return send(res, 200, await phoneOptions());
  }
  // A template's frame image (PNG) for the phone's preview. Images only, never the JSON.
  if (req.method === 'GET' && p.startsWith('/ptpl/')) {
    if (!tokenValid(url.searchParams.get('t'))) return send(res, 403, { error: 'expired' });
    const rel = decodeURIComponent(p.slice('/ptpl/'.length));
    if (!/\.(png|jpe?g|webp)$/i.test(rel)) return send(res, 404, { error: 'not found' });
    return serveFile(res, TEMPLATES, rel);
  }
  if (req.method === 'GET' && p === '/api/phone/ai-cover') {
    if (!tokenValid(url.searchParams.get('t'))) return send(res, 403, { error: 'expired' });
    return serveAiCover(res);
  }
  if (req.method === 'GET' && p === '/api/phone/order') {
    const id = url.searchParams.get('id') || '';
    if (!/^[a-f0-9]{16,32}$/i.test(id)) return send(res, 404, { error: 'not found' });
    const mine = [...photos.values()].filter(m => m.order === id).sort((a, b) => a.idx - b.idx);
    if (!mine.length) return send(res, 404, { error: 'not found' });
    if (mine[0].tpl === 'ai') {
      const st = aiStatusOf(mine[0]);
      delete st.error;                     // QBooth's message is for the operator, not the guest
      return send(res, 200, { ai: true, ...st });
    }
    return send(res, 200, { ai: false, state: mine.every(m => m.done) ? 'printed' : 'waiting' });
  }
  if (req.method === 'GET' && p === '/api/phone/ai-result') {
    // the order id (16 random hex chars) is the key, as for /api/phone/order
    const id = url.searchParams.get('id') || '';
    if (!/^[a-f0-9]{16,32}$/i.test(id)) return send(res, 404, { error: 'not found' });
    const meta = [...photos.values()].find(m => m.order === id && m.tpl === 'ai');
    const f = meta && aiResultFile(meta);
    if (!f) return send(res, 404, { error: 'not found' });
    return serveFile(res, path.dirname(f), path.basename(f));
  }
  if (req.method === 'POST' && p === '/api/upload') {
    if (!tokenValid(url.searchParams.get('t'))) return send(res, 403, { error: 'expired' });
    const ip = req.socket.remoteAddress || '?';
    if (!allowUpload(ip)) return send(res, 429, { error: 'too many' });
    let buf;
    try {
      buf = await readBody(req, config.maxUploadMB * 1024 * 1024);
    } catch (e) {
      return send(res, e.status || 400, { error: e.status === 413 ? 'too large' : 'bad upload' });
    }
    const kind = imageKind(buf);
    if (!kind) return send(res, 415, { error: 'not an image' });
    const id = `${stamp()}_${crypto.randomBytes(3).toString('hex')}`;
    const meta = { id, name: cleanName(url.searchParams.get('name')), createdAt: Date.now(), file: `${id}.${kind}`, ...orderOf(url.searchParams, id) };
    await fsp.writeFile(path.join(INBOX, meta.file), buf);
    await fsp.writeFile(path.join(INBOX, `${id}.json`), JSON.stringify(meta));
    photos.set(id, meta);
    broadcast('photo', meta);
    console.log(`photo received (${Math.round(buf.length / 1024)} KB)`);
    return send(res, 200, { ok: true });
  }

  // Everything below is the booth screen: this PC only.
  if (!local) return send(res, 404, { error: 'not found' });

  if (req.method === 'GET' && p === '/') return servePage(res, 'booth.html');
  if (req.method === 'GET' && p.startsWith('/templates/')) {
    return serveFile(res, TEMPLATES, decodeURIComponent(p.slice('/templates/'.length)));
  }
  if (req.method === 'GET' && p.startsWith('/photo/')) {
    const meta = photos.get(decodeURIComponent(p.slice('/photo/'.length)));
    if (!meta) return send(res, 404, { error: 'not found' });
    const f = photoFileOf(meta);
    if (!f) return send(res, 404, { error: 'not found' });
    return serveFile(res, path.dirname(f), meta.file);
  }
  if (req.method === 'GET' && p === '/api/booth/info') {
    const link = uploadUrl();
    const tok = currentToken();
    const info = {
      title: config.eventTitle,
      uploadUrl: link,
      qrSvg: await QRCode.toString(link, { type: 'svg', margin: 1, errorCorrectionLevel: 'M' }),
      tokenExpires: tok.expires,
      printMode: config.printMode,
      hotFolder: Boolean(config.hotFolder),
      qboothFolder: true,
      pinLength: PIN.length
    };
    if (config.wifiSsid) {
      const esc = s => String(s).replace(/([\\;,:"])/g, '\\$1');
      const wifi = `WIFI:T:${config.wifiPassword ? 'WPA' : 'nopass'};S:${esc(config.wifiSsid)};P:${esc(config.wifiPassword)};;`;
      info.wifiSsid = config.wifiSsid;
      info.wifiQrSvg = await QRCode.toString(wifi, { type: 'svg', margin: 1 });
    }
    info.inboxWatched = inboxWatched();
    info.inboxPath = INBOX;
    info.sourceFolder = qboothFolder();
    return send(res, 200, info);
  }
  if (req.method === 'GET' && p === '/api/booth/photos') {
    return send(res, 200, [...photos.values()].sort((a, b) => b.createdAt - a.createdAt));
  }
  if (req.method === 'GET' && p === '/api/booth/templates') {
    return send(res, 200, await listTemplates());
  }
  if (req.method === 'GET' && p === '/api/booth/events') {
    res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store', Connection: 'keep-alive' });
    res.write(': hello\n\n');
    clients.add(res);
    req.on('close', () => clients.delete(res));
    return;
  }
  if (req.method === 'DELETE' && p.startsWith('/api/booth/photos/')) {
    const ok = await removePhoto(decodeURIComponent(p.slice('/api/booth/photos/'.length)));
    return send(res, ok ? 200 : 404, { ok });
  }
  if (req.method === 'POST' && p === '/api/booth/unlock') {
    let pin = '';
    try { pin = JSON.parse((await readBody(req, 1024)).toString('utf8')).pin; } catch { /* bad body = wrong PIN */ }
    const r = checkPin(pin);
    return send(res, r.ok ? 200 : 403, r.ok ? { ok: true, key: r.key, pinLength: PIN.length } : { error: 'wrong_pin', wait: r.wait || 0 });
  }
  if (req.method === 'POST' && p === '/api/booth/lock') {
    opKeys.delete(req.headers['x-photodrop-key'] || '');
    return send(res, 200, { ok: true });
  }
  if (p.startsWith('/api/booth/server/') && req.method === 'POST') {
    if (!opKeyValid(req, url)) return send(res, 401, { error: 'locked' });
    if (p === '/api/booth/server/restart') {
      send(res, 200, { ok: true, port: portOf(loadConfig()) });
      setTimeout(() => command('restart'), 300);
      return;
    }
    if (p === '/api/booth/server/exit') {
      send(res, 200, { ok: true });
      setTimeout(() => command('exit'), 300);
      return;
    }
  }
  if (req.method === 'GET' && p === '/api/booth/phone-options') {
    return send(res, 200, await phoneOptions(true));
  }
  if (req.method === 'GET' && p === '/api/booth/qso-cover') return serveAiCover(res);
  if (req.method === 'GET' && p === '/api/booth/ai-result') {
    const meta = photos.get(url.searchParams.get('id') || '');
    const f = meta && aiResultFile(meta);
    if (!f) return send(res, 404, { error: 'not found' });
    return serveFile(res, path.dirname(f), path.basename(f));
  }
  if (req.method === 'GET' && p === '/api/booth/ai-status') {
    const meta = photos.get(url.searchParams.get('id') || '');
    if (!meta) return send(res, 404, { error: 'not found' });
    const st = aiStatusOf(meta);
    if (st.url) st.qrSvg = await QRCode.toString(st.url, { type: 'svg', margin: 1 });
    return send(res, 200, st);
  }
  if (req.method === 'POST' && p === '/api/booth/done') {
    // The operator printed / sent an order: it is shown as done.
    let ids;
    try { ids = JSON.parse((await readBody(req, 64 * 1024)).toString('utf8')).ids; } catch { ids = null; }
    if (!Array.isArray(ids)) return send(res, 400, { error: 'bad_data' });
    for (const id of ids.slice(0, 20)) {
      const meta = photos.get(String(id));
      if (!meta || meta.done) continue;
      meta.done = Date.now();
      await fsp.writeFile(path.join(INBOX, `${meta.id}.json`), JSON.stringify(meta));
      broadcast('done', { id: meta.id });
    }
    return send(res, 200, { ok: true });
  }
  if ((p.startsWith('/api/booth/ai') || p.startsWith('/api/booth/admin/')) && !opKeyValid(req, url)) {
    return send(res, 401, { error: 'locked' });
  }
  if (req.method === 'POST' && p === '/api/booth/admin/folders') {
    // Automation's Source Folder (where "Send to QBooth AI" puts photos) and
    // a Result Folder for it. '' = the default next to PhotoDrop.exe.
    let b;
    try { b = JSON.parse((await readBody(req, 16 * 1024)).toString('utf8')); } catch { b = null; }
    if (!b || typeof b.source !== 'string' || typeof b.result !== 'string') return send(res, 400, { error: 'bad_data' });
    const source = b.source.trim(), result = b.result.trim();
    const bad = folderProblem(source) || folderProblem(result);
    if (bad) return send(res, 400, { error: bad });
    const sAbs = path.resolve(source || path.join(ROOT, 'to-qbooth')).toLowerCase();
    const rAbs = path.resolve(result || path.join(ROOT, 'results')).toLowerCase();
    if (sAbs === rAbs || rAbs.startsWith(sAbs + path.sep) || sAbs.startsWith(rAbs + path.sep)) return send(res, 400, { error: 'folder_same' });
    try {
      fs.mkdirSync(source || path.join(ROOT, 'to-qbooth'), { recursive: true });
      fs.mkdirSync(result || path.join(ROOT, 'results'), { recursive: true });
    } catch (e) { return send(res, 400, { error: 'folder_create', detail: e.message }); }
    try { saveConfig({ qboothFolder: source, qboothResultFolder: result }); } catch (e) { return send(res, 500, { error: 'save_failed', detail: e.message }); }
    console.log(`folders saved (source ${source ? 'custom' : 'default'}, result ${result ? 'custom' : 'default'})`);
    broadcast('options', {});
    return send(res, 200, { ok: true, sourceFolder: qboothFolder(), resultFolder: resultFolder() });
  }
  if (req.method === 'POST' && p === '/api/booth/admin/pick-folder') {
    let b = {};
    try { b = JSON.parse((await readBody(req, 16 * 1024)).toString('utf8')) || {}; } catch { /* no start folder */ }
    const picked = await pickFolder(String(b.start || ''), String(b.title || '').slice(0, 120));
    if (picked === null) return send(res, 409, { error: 'picker_busy' });
    return send(res, 200, { path: picked });
  }
  if (req.method === 'POST' && p === '/api/booth/admin/phone') {
    let hidden;
    try { hidden = JSON.parse((await readBody(req, 64 * 1024)).toString('utf8')).hidden; } catch { hidden = null; }
    if (!Array.isArray(hidden)) return send(res, 400, { error: 'bad_data' });
    hidden = [...new Set(hidden.map(String).filter(h => /^[\w.-]{1,80}$/.test(h)))];
    try { saveConfig({ phoneHidden: hidden }); } catch (e) { return send(res, 500, { error: 'save_failed', detail: e.message }); }
    console.log(`phone templates: ${hidden.length} hidden`);
    broadcast('options', {});
    return send(res, 200, { ok: true });
  }
  if (p.startsWith('/api/booth/ai') && !opKeyValid(req, url)) {
    return send(res, 401, { error: 'locked' });
  }
  if (req.method === 'GET' && p === '/api/booth/ai') {
    const { models, fromQBooth } = cloudModels();
    return send(res, 200, { ...describeQso(), models, modelsFromQBooth: fromQBooth, sourceFolder: qboothFolder(), resultFolder: resultFolder(),
      sourceCustom: Boolean(config.qboothFolder), resultCustom: Boolean(config.qboothResultFolder) });
  }
  if (req.method === 'GET' && p === '/api/booth/ai/overlay') {
    try {
      const b64 = readQso(templatePath()).model_online?.overlay?.overlay_image?.mBase64;
      if (!b64) return send(res, 404, { error: 'no overlay' });
      return send(res, 200, Buffer.from(b64, 'base64'), 'image/png');
    } catch {
      return send(res, 404, { error: 'no overlay' });
    }
  }
  if (req.method === 'GET' && p === '/api/booth/ai/cover') return serveAiCover(res);
  if (req.method === 'POST' && p === '/api/booth/ai') {
    let body;
    try { body = JSON.parse((await readBody(req, 30 * 1024 * 1024)).toString('utf8')); } catch {
      return send(res, 400, { error: 'bad_data' });
    }
    try {
      await saveQso(body);
    } catch (e) {
      return send(res, 400, { error: e.code || 'save_failed', detail: e.code ? e.detail : e.message });
    }
    return send(res, 200, { ok: true, ...describeQso() });
  }
  if (req.method === 'POST' && p === '/api/booth/send-qbooth') {
    // Copy the chosen photos into QBooth Automation Studio's Source Folder.
    // Automation then runs its template (AI, frame...) on each and prints it.
    let ids;
    try { ids = JSON.parse((await readBody(req, 64 * 1024)).toString('utf8')).ids; } catch { ids = null; }
    if (!Array.isArray(ids) || ids.length === 0) return send(res, 400, { error: 'no photos' });
    const folder = qboothFolder();
    await fsp.mkdir(folder, { recursive: true });
    if (path.resolve(folder).toLowerCase() === path.resolve(INBOX).toLowerCase())
      return send(res, 409, { error: 'inbox_watched' });
    let sent = 0, missing = 0;
    for (const id of ids.slice(0, 20)) {
      const meta = photos.get(String(id));
      if (!meta) continue;
      const who = meta.name.replace(/[^\w-]/g, '').slice(0, 20);
      const name = `PhotoDrop_${meta.id}${who ? '_' + who : ''}.${meta.file.split('.').pop()}`;
      // write under a temp name, then rename, so Automation never picks up a half-written file
      const src = photoFileOf(meta);
      if (!src) { missing++; continue; }
      const tmp = path.join(folder, name + '.part');
      await fsp.copyFile(src, tmp);
      await fsp.rename(tmp, path.join(folder, name));
      meta.qbFile = name;
      meta.qbSentAt = Date.now();
      delete meta.qbUrl;
      await fsp.writeFile(path.join(INBOX, `${meta.id}.json`), JSON.stringify(meta));
      sent++;
    }
    console.log(`sent to QBooth Automation: ${sent} photo(s)${missing ? `, ${missing} missing` : ''}`);
    if (!sent && missing) return send(res, 409, { error: inboxWatched() ? 'inbox_watched' : 'photo_missing' });
    return send(res, 200, { ok: true, sent, inboxWatched: inboxWatched() });
  }
  if (req.method === 'POST' && p === '/api/booth/output') {
    // The booth sends the finished print (JPEG made in the browser).
    const buf = await readBody(req, 40 * 1024 * 1024);
    if (imageKind(buf) !== 'jpg') return send(res, 415, { error: 'not a jpeg' });
    const tpl = String(url.searchParams.get('template') || 'print').replace(/[^\w-]/g, '').slice(0, 30);
    const copies = Math.min(10, Math.max(1, Number(url.searchParams.get('copies')) || 1));
    const name = `PhotoDrop_${stamp()}_${tpl}.jpg`;
    await fsp.writeFile(path.join(OUTPUT, name), buf);
    let hot = 0;
    if (config.printMode === 'hotfolder' && config.hotFolder) {
      await fsp.mkdir(config.hotFolder, { recursive: true });
      for (let i = 1; i <= copies; i++) {
        const n = copies > 1 ? name.replace(/\.jpg$/, `_${i}.jpg`) : name;
        await fsp.writeFile(path.join(config.hotFolder, n), buf);
        hot++;
      }
    }
    console.log(`print saved: ${name}${hot ? ` (+${hot} to hot folder)` : ''}`);
    return send(res, 200, { ok: true, file: name, hotFolderCopies: hot });
  }
  return send(res, 404, { error: 'not found' });
}

// ---------- server: start / stop / restart ----------
// The exe has no console window. It lives in the tray (tray.ps1), whose menu
// shows the state and starts, stops and restarts the server without leaving.
let server = null;
let state = 'stopped';        // starting | running | stopping | stopped | error
let stateDetail = '';
let lifecycle = Promise.resolve();
const queue = fn => (lifecycle = lifecycle.then(fn, fn));

function setState(s, detail = '') {
  state = s;
  stateDetail = detail;
  trayStatus();
}

function startServer() {
  if (server) return Promise.resolve(true);
  setState('starting');
  // QBooth Automation's Source Folder has to exist before it can be chosen there.
  for (const f of [qboothFolder(), resultFolder()]) {
    try { fs.mkdirSync(f, { recursive: true }); } catch (e) { console.error('QBooth folder:', e.message); }
  }
  return new Promise(resolve => {
    const srv = http.createServer((req, res) => {
      handle(req, res).catch(err => {
        console.error(err);
        if (!res.headersSent) send(res, 500, { error: 'server error' });
      });
    });
    srv.once('error', err => {
      if (err.code === 'EADDRINUSE') {
        console.error(`port ${PORT} is in use by another program`);
        setState('error', 'port');
      } else {
        console.error('server could not start:', err);
        setState('error', err.code || 'error');
      }
      resolve(false);
    });
    srv.listen(PORT, '0.0.0.0', () => {
      server = srv;
      srv.on('error', err => console.error('server:', err));
      console.log(`PhotoDrop is running.`);
      console.log(`  Booth screen (this PC): http://localhost:${PORT}/`);
      console.log(`  Phones (same Wi-Fi):    http://${lanAddress()}:${PORT}/m`);
      console.log(`  Folder: ${ROOT}`);
      setState('running');
      resolve(true);
    });
  });
}

function stopServer() {
  if (!server) {
    setState('stopped');
    return Promise.resolve();
  }
  const srv = server;
  server = null;
  setState('stopping');
  for (const res of clients) { try { res.end(); } catch { /* gone */ } }
  clients.clear();
  return new Promise(resolve => {
    srv.close(() => resolve());
    srv.closeAllConnections();
  }).then(() => {
    console.log('server stopped');
    setState('stopped');
  });
}

async function restartServer() {
  await stopServer();
  reloadConfig();
  console.log('restart: config.json read again');
  return startServer();
}

// Open the booth screen: Edge full screen (kiosk). Alt+F4 closes it.
// On start only when config.openBooth; from the tray / a second start always.
function openBooth(manual = false) {
  // Only the exe opens it; `node server.js` (development) does not.
  if (!sea || process.env.PHOTODROP_NO_BROWSER || process.platform !== 'win32') return;
  if (!manual && !config.openBooth) return;
  const url = `http://localhost:${PORT}/`;
  const args = ['/c', 'start', '""', 'msedge', '--kiosk', url, '--edge-kiosk-type=fullscreen',
    '--no-first-run', `"--user-data-dir=${path.join(DATA, 'edge-profile')}"`];
  if (config.kioskPrinting) args.push('--kiosk-printing');
  spawn('cmd.exe', args, { detached: true, stdio: 'ignore', windowsHide: true, windowsVerbatimArguments: true }).unref();
}

let quitting = false;
async function command(cmd) {
  switch (cmd) {
    case 'open':
      if (state !== 'running') await queue(startServer);
      if (state === 'running') openBooth(true);
      else trayBalloon(trayText().cantStart, true);
      break;
    case 'start':
      await queue(startServer);
      if (state === 'error') trayBalloon(trayText().cantStart, true);
      break;
    case 'stop': await queue(stopServer); break;
    case 'restart':
      await queue(restartServer);
      if (state === 'error') trayBalloon(trayText().cantStart, true);
      break;
    case 'exit':
      if (quitting) return;
      quitting = true;
      console.log('exit');
      await queue(stopServer);
      traySend({ type: 'quit' });
      setTimeout(() => process.exit(0), 400);
      break;
  }
}

// ---------- tray ----------
const TRAY_TEXT = {
  en: {
    running: '● Server running · port {port}', stopped: '○ Server stopped', starting: '… Starting',
    stopping: '… Stopping', portBusy: '⚠ Port {port} is used by another program', error: '⚠ Server could not start',
    open: 'Open booth screen', start: 'Start server', stop: 'Stop server', restart: 'Restart server',
    folder: 'Open PhotoDrop folder', log: 'Open log', exit: 'Exit PhotoDrop',
    confirmExit: 'Exit PhotoDrop?\n\nPhones can no longer send photos until PhotoDrop is started again.',
    cantStart: 'The server could not start. Check the port in config.json, then choose Restart server.'
  },
  id: {
    running: '● Server jalan · port {port}', stopped: '○ Server mati', starting: '… Menyalakan',
    stopping: '… Mematikan', portBusy: '⚠ Port {port} dipakai program lain', error: '⚠ Server gagal jalan',
    open: 'Buka layar booth', start: 'Nyalakan server', stop: 'Matikan server', restart: 'Restart server',
    folder: 'Buka folder PhotoDrop', log: 'Buka log', exit: 'Keluar PhotoDrop',
    confirmExit: 'Keluar dari PhotoDrop?\n\nHP tidak bisa mengirim foto sampai PhotoDrop dijalankan lagi.',
    cantStart: 'Server gagal jalan. Cek port di config.json, lalu pilih Restart server.'
  },
  zh: {
    running: '● 服务器运行中 · 端口 {port}', stopped: '○ 服务器已停止', starting: '… 正在启动',
    stopping: '… 正在停止', portBusy: '⚠ 端口 {port} 被其他程序占用', error: '⚠ 服务器无法启动',
    open: '打开展台屏幕', start: '启动服务器', stop: '停止服务器', restart: '重启服务器',
    folder: '打开 PhotoDrop 文件夹', log: '打开日志', exit: '退出 PhotoDrop',
    confirmExit: '退出 PhotoDrop？\n\n在重新启动 PhotoDrop 之前，手机无法发送照片。',
    cantStart: '服务器无法启动。请检查 config.json 中的端口，然后选择“重启服务器”。'
  }
};
function trayText() {
  let loc = '';
  try { loc = Intl.DateTimeFormat().resolvedOptions().locale.toLowerCase(); } catch { /* en */ }
  return TRAY_TEXT[loc.startsWith('zh') ? 'zh' : (loc.startsWith('id') || loc.startsWith('in')) ? 'id' : 'en'];
}

let trayProc = null;
let trayRestarts = 0;
function traySend(msg) {
  if (trayProc && trayProc.stdin.writable) trayProc.stdin.write(JSON.stringify(msg) + '\n');
}
function trayBalloon(text, warn = false) { traySend({ type: 'balloon', text, warn }); }
function trayStatus() {
  if (!trayProc) return;
  const L = trayText();
  const status = ({
    running: L.running, stopped: L.stopped, starting: L.starting, stopping: L.stopping,
    error: stateDetail === 'port' ? L.portBusy : L.error
  })[state].replace('{port}', PORT);
  const busy = state === 'starting' || state === 'stopping';
  traySend({
    type: 'status', status, tip: `PhotoDrop · ${status.replace(/^\S+\s/, '')}`.slice(0, 63),
    running: state === 'running', busy,
    canStart: state === 'stopped' || state === 'error',
    canStop: state === 'running',
    canRestart: !busy
  });
}

function startTray() {
  if (quitting) return;
  // The script and the icon come out of the exe into data\ (or %TEMP% if the folder is read-only).
  let dir = DATA;
  try { fs.mkdirSync(dir, { recursive: true }); fs.accessSync(dir, fs.constants.W_OK); } catch { dir = os.tmpdir(); }
  const script = path.join(dir, 'tray.ps1');
  const icon = path.join(dir, 'tray.ico');
  try {
    fs.writeFileSync(script, '﻿' + sea.getAsset('tray.ps1', 'utf8'));   // BOM: PowerShell 5 reads it as UTF-8
    fs.writeFileSync(icon, Buffer.from(sea.getAsset('icon.ico')));
  } catch (e) {
    console.error('tray: could not write its files:', e.message);
    return;
  }
  const args = ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-STA', '-WindowStyle', 'Hidden',
    '-File', script, '-Icon', icon, '-Root', ROOT, '-Log', LOG_PATH];
  if (process.env.PHOTODROP_TRAY_HIDDEN) args.push('-Hidden', '1');   // tests: the tray runs, but is not shown
  const proc = spawn('powershell.exe', args, { windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] });
  trayProc = proc;
  proc.stdin.on('error', () => { /* tray gone */ });
  let buf = '';
  proc.stdout.on('data', d => {
    buf += d.toString('utf8');
    let i;
    while ((i = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, i).trim();
      buf = buf.slice(i + 1);
      if (line === 'ready') { console.log('tray ready'); trayRestarts = 0; }
      else if (line) command(line).catch(e => console.error(e));
    }
  });
  proc.stderr.on('data', d => console.error('tray:', d.toString('utf8').trim()));
  proc.on('exit', code => {
    if (trayProc === proc) trayProc = null;
    if (quitting) return;
    // Killed or crashed: bring it back a few times. The server keeps running either way.
    console.error(`tray closed (code ${code})`);
    if (trayRestarts++ < 3) setTimeout(startTray, 2000);
  });
  const L = trayText();
  traySend({ type: 'labels', ...L });
  trayStatus();
}

// ---------- start ----------
// One PhotoDrop per folder. Starting it again (double-click) asks the one that
// runs to show the booth screen, through a named pipe.
const PIPE = `\\\\.\\pipe\\PhotoDrop-${crypto.createHash('sha1').update(ROOT.toLowerCase()).digest('hex').slice(0, 12)}`;

function askRunning(cmd) {
  return new Promise(resolve => {
    const c = net.connect(PIPE, () => { c.write(cmd + '\n'); });
    let reply = '';
    c.on('data', d => { reply += d; });
    c.on('end', () => resolve(reply.trim() || 'ok'));
    c.on('error', () => resolve(null));
  });
}

function listenPipe() {
  return new Promise(resolve => {
    const pipe = net.createServer(c => {
      c.on('error', () => {});
      c.on('data', d => {
        const cmd = d.toString().trim();
        if (cmd === 'status') return c.end(JSON.stringify({ state, detail: stateDetail, port: PORT }));
        c.end('ok');
        if (['open', 'start', 'stop', 'restart', 'exit'].includes(cmd)) command(cmd).catch(e => console.error(e));
      });
    });
    pipe.once('error', () => resolve(false));     // another PhotoDrop got here first
    pipe.listen(PIPE, () => resolve(true));
  });
}

async function main() {
  if (!sea || process.platform !== 'win32') {
    // Development (`node server.js`): console, no tray. A busy port = already running.
    if (!(await startServer()) && stateDetail === 'port') {
      console.log(`Port ${PORT} is busy: is PhotoDrop already running?`);
      process.exit(1);
    }
    return;
  }
  // `PhotoDrop.exe --stop|--restart|--status|--exit` talks to the one that runs.
  const arg = (process.argv.find(a => /^--(open|start|stop|restart|exit|status)$/.test(a)) || '').slice(2);
  const reply = await askRunning(arg || 'open');
  if (reply !== null) process.exit(0);
  if (arg && arg !== 'open' && arg !== 'start') process.exit(1);   // nothing to stop / restart
  if (!(await listenPipe())) {
    await askRunning('open');
    process.exit(0);
  }
  console.log(`PhotoDrop started from ${ROOT}`);
  startTray();
  if (await queue(startServer)) openBooth();
  else trayBalloon(trayText().cantStart, true);
}

main().catch(e => { console.error(e); process.exit(1); });
