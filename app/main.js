// GazBook desktop app (Windows). The window is plain HTML in app/ui; all the
// book work happens here in the main process using the engine in src/.
const { app, BrowserWindow, ipcMain, dialog, shell, safeStorage } = require('electron');
const fs = require('fs');
const path = require('path');
const JSZip = require('jszip');
const { readBook, buildAll, safeName } = require('../src/engine');
const { googleLanguages, googleFreeLanguages, translateStrings } = require('../src/translate');
const { offlineTranslate, offlineLanguages } = require('./offline-main');
const { TRIM_SIZES } = require('../src/kdp');
const license = require('../src/license');
const { AccountClient, checkAccountForm } = require('../src/account');

let win;
let current = null; // { book, file }

// kept encrypted on disk (the account token too)
const SECRET_KEYS = ['googleKey', 'claudeKey', 'geminiKey', 'pexelsKey', 'accountToken'];
const settingsFile = () => path.join(app.getPath('userData'), 'settings.json');
function loadSettings() {
  try {
    const s = JSON.parse(fs.readFileSync(settingsFile(), 'utf8'));
    for (const k of SECRET_KEYS) {
      if (s[k] && s[`${k}Enc`] && safeStorage.isEncryptionAvailable()) s[k] = safeStorage.decryptString(Buffer.from(s[k], 'base64'));
      delete s[`${k}Enc`];
    }
    return s;
  } catch { return {}; }
}
function saveSettings(s) {
  const out = { ...s };
  for (const k of SECRET_KEYS) {
    if (out[k] && safeStorage.isEncryptionAvailable()) { out[k] = safeStorage.encryptString(out[k]).toString('base64'); out[`${k}Enc`] = true; }
  }
  fs.mkdirSync(path.dirname(settingsFile()), { recursive: true });
  fs.writeFileSync(settingsFile(), JSON.stringify(out, null, 2));
}

async function openBook(file) {
  const { book, summary } = await readBook(fs.readFileSync(file), file);
  current = { book, file };
  return { ...summary, file: path.basename(file) };
}

function createWindow() {
  win = new BrowserWindow({
    width: 1100, height: 820, minWidth: 820, minHeight: 600,
    title: 'GazBook', backgroundColor: '#f6f3ee',
    icon: path.join(__dirname, 'icon.png'),
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false },
  });
  win.setMenuBarVisibility(false);
  // everyone signs in with a Gaz account first; then the one-click screens
  // ("More tools" in there opens the full studio, index.html)
  if (!signedIn()) return showAccount();
  win.loadFile(path.join(__dirname, 'ui', 'quick.html'));
  checkAccount();
}

// ---------- the Gaz account (src/account.js) ----------

const account = new AccountClient({
  machine: () => {
    const s = loadSettings();
    if (!s.machine) { s.machine = require('crypto').randomBytes(12).toString('hex'); saveSettings(s); }
    return s.machine;
  },
});
let accountNote = '';
const signedIn = () => !!loadSettings().accountToken;
function showAccount(note = '') {
  accountNote = note;
  win.loadFile(path.join(__dirname, 'ui', 'account.html'));
}
function signOut(note = '') {
  const s = loadSettings();
  delete s.accountToken;
  saveSettings(s);
  showAccount(note);
}
// Is the account still signed in? (a new password on the website signs every
// computer out). Without internet the app carries on.
async function checkAccount() {
  const r = await account.call('check', { token: loadSettings().accountToken });
  if (r.signedOut) signOut('Please sign in again.');
  else if (r.ok && r.account) saveSettings({ ...loadSettings(), accountEmail: r.account.email, accountName: r.account.name });
}

ipcMain.handle('account-info', () => {
  const s = loadSettings();
  const note = accountNote;
  accountNote = '';
  return { email: s.accountEmail || s.email || '', known: !!s.accountEmail, note, signedIn: !!s.accountToken, name: s.accountName || '' };
});
ipcMain.handle('account-call', async (_e, action, d = {}) => {
  if (!['register', 'login', 'forgot', 'reset'].includes(action)) return { error: 'Unknown action' };
  const problem = action === 'forgot' ? checkAccountForm('login', { ...d, password: 'x' }) : checkAccountForm(action, d);
  if (problem) return { error: problem };
  const email = String(d.email || '').trim().toLowerCase();
  const r = await account.call(action, { name: d.name, email, phone: d.phone, church: d.church, code: d.code, password: d.password });
  if (r.error) return { error: r.error };
  if (action === 'forgot') return { ok: true, message: r.message };
  const a = r.account || {};
  const s = loadSettings();
  // the plan code goes with the same email, unless one is in already
  saveSettings({ ...s, accountToken: r.token, accountEmail: a.email || email, accountName: a.name || d.name || '', email: s.code ? s.email : (a.email || email) });
  win.loadFile(path.join(__dirname, 'ui', 'quick.html'));
  return { ok: true };
});
ipcMain.handle('account-sign-out', () => signOut());

// The free week starts the first time the app opens.
function licenseNow() {
  const s = loadSettings();
  if (!s.firstRun) { s.firstRun = new Date().toISOString().slice(0, 10); saveSettings(s); }
  return license.licenseState(s);
}
const need = (feature) => license.need(licenseNow(), feature);

ipcMain.handle('info', () => ({ version: app.getVersion(), trims: Object.keys(TRIM_SIZES) }));
ipcMain.handle('license-get', () => ({ ...licenseNow(), email: loadSettings().email || '', buyUrl: license.BUY_URL }));
ipcMain.handle('license-set', (_e, { email, code }) => {
  const plan = license.readCode(email, code);
  if (!plan) throw new Error('That code does not work with this email. Check both, or copy the code again from your email.');
  if (plan.ends < new Date().toISOString().slice(0, 10)) throw new Error(`That code ended on ${plan.ends}. Buy or renew a plan to get a new one.`);
  saveSettings({ ...loadSettings(), email: email.trim().toLowerCase(), code: code.trim() });
  return licenseNow();
});
ipcMain.handle('settings-get', () => loadSettings());
ipcMain.handle('settings-set', (_e, s) => { saveSettings({ ...loadSettings(), ...s }); return true; });

ipcMain.handle('pick-book', async () => {
  const r = await dialog.showOpenDialog(win, {
    title: 'Choose your book', properties: ['openFile'],
    filters: [{ name: 'Books', extensions: ['docx', 'pdf', 'txt', 'md'] }],
  });
  if (r.canceled || !r.filePaths[0]) return null;
  return openBook(r.filePaths[0]);
});
ipcMain.handle('open-book-path', (_e, file) => openBook(file));

ipcMain.handle('pick-cover', async () => {
  const r = await dialog.showOpenDialog(win, { title: 'Choose your Kindle cover picture', properties: ['openFile'], filters: [{ name: 'Pictures', extensions: ['jpg', 'jpeg', 'png'] }] });
  if (r.canceled || !r.filePaths[0]) return null;
  const f = r.filePaths[0];
  const type = /\.png$/i.test(f) ? 'png' : 'jpeg';
  return `data:image/${type};base64,${fs.readFileSync(f).toString('base64')}`;
});

ipcMain.handle('languages', async (_e, engine, key) => (engine === 'gfree' ? googleFreeLanguages()
  : engine === 'offline' ? offlineLanguages() : googleLanguages(key)));

// GazBook's built-in AI (off unless turned on in Settings): used when Gemini is offline, busy or not set up.
const localAi = require('./local-ai');
const modelDir = () => process.env.GAZBOOK_MODEL_DIR || path.join(app.getPath('userData'), 'models', 'ai');
function aiKeys(s = loadSettings()) {
  const keys = { geminiKey: s.geminiKey, claudeKey: s.claudeKey };
  if (s.localAi === true) keys.local = (o) => localAi.localJson(modelDir(), o, (msg) => win && win.webContents.send('progress', { step: msg, p: 0 }));
  return keys;
}

async function translatedCover(spec, b, pages, tr) {
  const [tagline, blurb, bio, subtitle] = await translateStrings([spec.tagline, spec.blurb, spec.bio, spec.subtitle], tr);
  const { pdf, kindle } = await renderCover({ ...spec, title: b.title, subtitle, tagline, blurb, bio, pages });
  const base = `${safeName(b.title)} (${tr.target})`;
  return {
    kindle: `data:image/jpeg;base64,${kindle.toString('base64')}`,
    files: [
      { name: `${base} - paperback cover ${spec.trim} ${pages}p.pdf`, buffer: pdf, kind: 'coverpdf' },
      { name: `${base} - Kindle cover.jpg`, buffer: kindle, kind: 'coverjpg' },
    ],
  };
}

ipcMain.handle('build', async (_e, opts) => {
  if (!current) throw new Error('Choose your book first.');
  need('format');
  const s = loadSettings();
  const progress = (step, p) => win.webContents.send('progress', { step, p });
  // one build per language; Studio can add more languages to one go
  const jobs = [opts];
  const langs = [];
  if (opts.translate) {
    const wanted = [opts.translate, ...(opts.translate.more || [])];
    need('translate');
    if (wanted.length > 1) need('many');
    jobs.length = 0;
    for (const t of wanted) {
      const tr = { engine: t.engine, target: t.target, language: t.language, source: opts.source || 'en', googleKey: s.googleKey, claudeKey: s.claudeKey, geminiKey: s.geminiKey };
      if (tr.engine === 'google' && !s.googleKey) throw new Error('Add your Google Translate key in Settings first, or choose "Google free".');
      if (tr.engine === 'claude' && !s.claudeKey) throw new Error('Add your Claude key in Settings first.');
      if (tr.engine === 'gemini' && !s.geminiKey) throw new Error('Add your free Gemini key in Settings first (click "Get my free Gemini key").');
      if (tr.engine === 'claude' || tr.engine === 'gemini') need('ai');
      // the on-computer translator; also the backup when Google free can't be reached (offline)
      tr.offline = (texts, src, tgt, onPart) => offlineTranslate(texts, src, tgt, { onStatus: (msg) => progress(msg, 0), onProgress: onPart });
      langs.push(tr);
      const job = { ...opts, translate: tr };
      // the cover in this language too: same design, translated words, spine fitted to the new page count
      if (opts.coverSpec) {
        need('cover');
        job.makeCover = (b, pages) => translatedCover(opts.coverSpec, b, pages, tr);
      }
      jobs.push(job);
    }
  }
  let results = [];
  let kitFolder = '';
  if (opts.kit) {
    // the complete Amazon kit: original + every translation, checked, with covers and listing
    need('ai'); need('cover');
    const keys = aiKeys(s);
    if (!keys.geminiKey && !keys.claudeKey && !keys.local) throw new Error('The complete Amazon kit needs an AI: add your free Gemini key in Settings, or turn on GazBook\'s built-in AI there.');
    const kit = await makeKit(current.book, opts, langs, { settings: s, keys, progress });
    results = kit.results;
    kitFolder = `${safeName(kit.title)} - Amazon kit`;
  } else {
    for (const [i, job] of jobs.entries()) {
      const tag = jobs.length > 1 ? ` ${job.translate.language} (${i + 1} of ${jobs.length})` : '';
      results.push(await buildAll(current.book, job, (step, p) => progress(step + tag, p)));
    }
  }
  const r = await dialog.showOpenDialog(win, {
    title: `Where should I save your ${results.reduce((n, res) => n + res.files.length, 0)} book files?`, buttonLabel: 'Save here',
    defaultPath: s.lastFolder || app.getPath('documents'), properties: ['openDirectory', 'createDirectory'],
  });
  if (r.canceled || !r.filePaths[0]) return { canceled: true };
  const folder = r.filePaths[0];
  saveSettings({ ...loadSettings(), lastFolder: folder });
  const saved = results.flatMap((res) => res.files.map((f) => {
    const dir = kitFolder ? path.join(folder, kitFolder, safeName(res.folder)) : folder;
    fs.mkdirSync(dir, { recursive: true });
    const p = path.join(dir, f.name);
    fs.writeFileSync(p, f.buffer);
    return { name: f.name, path: p, kind: f.kind, group: kitFolder ? res.folder : '' };
  }));
  if (kitFolder) {
    // the whole kit in one zip too, with a folder per language
    progress('Packing everything into one zip file', 1);
    const zip = new JSZip();
    for (const res of results) for (const f of res.files) zip.file(`${kitFolder}/${safeName(res.folder)}/${f.name}`, f.buffer);
    const zipPath = path.join(folder, `${kitFolder}.zip`);
    fs.writeFileSync(zipPath, await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE', compressionOptions: { level: 6 } }));
    saved.unshift({ name: path.basename(zipPath), path: zipPath, kind: 'zip', group: '' });
  }
  return { folder: kitFolder ? path.join(folder, kitFolder) : folder, saved, pageCount: results[0].pageCount, notes: [...new Set(results.flatMap((res) => res.notes))] };
});

const { renderCover, saveAsJpeg, previewCover, measureCover } = require('./cover-main')({ getWin: () => win, getBook: () => current && current.book, loadSettings, saveSettings, need, aiKeys });
ipcMain.handle('local-ai-ready', () => localAi.isDownloaded(modelDir()));

const { makeKit } = require('./kit-main')({ renderCover, saveAsJpeg });
const quick = require('./quick-main')({ getWin: () => win, loadSettings, saveSettings, need, renderCover, saveAsJpeg, previewCover, measureCover });
require('./audiobook-main')({ getWin: () => win, getLast: quick.getLast, loadSettings, saveSettings });
ipcMain.handle('open-studio', () => (signedIn() ? win.loadFile(path.join(__dirname, 'ui', 'index.html')) : showAccount()));
ipcMain.handle('open-quick', () => (signedIn() ? win.loadFile(path.join(__dirname, 'ui', 'quick.html')) : showAccount()));
app.on('before-quit', () => require('../src/fast-translate').stopWorker());
require('../src/ai').setAiCache(path.join(app.getPath('userData'), 'ai-cache'));
require('../src/cover-design').setUserFontDir(path.join(app.getPath('userData'), 'my-fonts'));

ipcMain.handle('open-path', (_e, p) => shell.openPath(p));
ipcMain.handle('show-in-folder', (_e, p) => shell.showItemInFolder(p));
ipcMain.handle('gemini-key-page', () => shell.openExternal(require('../src/gemini').GEMINI_KEY_URL));
ipcMain.handle('open-link', (_e, url) => { if (/^https:\/\//.test(url)) shell.openExternal(url); });

// CI check of the installed app: gazbook.exe --selftest-local-ai
if (process.argv.includes('--selftest-local-ai')) {
  app.whenReady().then(async () => {
    try {
      const r = await localAi.localJson(modelDir(), { system: 'You answer in JSON.', prompt: 'Give three Amazon keywords for a book about growing tomatoes.', schema: { type: 'object', properties: { keywords: { type: 'array', items: { type: 'string' } } }, required: ['keywords'] }, maxTokens: 200 }, (m) => console.log(m));
      console.log('LOCAL AI OK', JSON.stringify(r));
      app.exit(r.keywords?.length ? 0 : 1);
    } catch (e) { console.error('LOCAL AI FAILED', e); app.exit(1); }
  });
} else {
  app.whenReady().then(() => { createWindow(); require('./updater').startUpdates(() => win); });
}
app.on('window-all-closed', () => app.quit());
