// Audiobooks, main-process side: voice samples, recordings, copied voices
// (with spoken permission) and the long reading job. The engine is
// src/audiobook; the voices run in their own process.
const { app, ipcMain, shell, clipboard, BrowserWindow, nativeImage } = require('electron');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const AB = require('../src/audiobook');

module.exports = function audiobookMain({ getWin, getLast, loadSettings, saveSettings }) {
  const root = () => path.join(app.getPath('userData'), 'voices');
  const recDir = () => { const d = path.join(app.getPath('userData'), 'audiobook-recordings'); fs.mkdirSync(d, { recursive: true }); return d; };
  const send = (d) => { const w = getWin(); if (w && !w.isDestroyed()) w.webContents.send('ab-progress', d); };
  // In the installed app the engine sits in app.asar; its native parts are unpacked beside it.
  let reader = null;
  const getReader = () => { if (!reader || reader.dead) reader = new AB.Reader(root()); return reader; };
  let stop = false;
  let running = false;
  const copies = () => (loadSettings().voiceCopies || {});
  const saveCopies = (c) => { const s = loadSettings(); s.voiceCopies = c; saveSettings(s); };
  const source = () => { const r = getLast(); const e = r && (r.editions.find((x) => x.code === r.source) || r.editions[0]); return e && { ...e, title: AB.titleOf(e), author: AB.authorOf(e) }; };

  ipcMain.handle('ab-info', () => {
    const r = getLast();
    if (!r) return null;
    const src = source();
    const title = src.title;
    if (!title) throw new Error('Type the book title on the "Check before printing" screen first: it goes in the permission sentence and the audiobook.');
    const all = copies();
    return {
      title, author: src.author, source: src.code,
      langs: r.editions.map((e) => ({ code: e.code, name: e.name, voices: AB.voices.voicesFor(e.code), canCopy: /^en/i.test(e.code) })),
      chapters: AB.text.readableChapters(src.book).map((c) => ({ n: c.n, title: c.title, minutes: Math.max(1, Math.round(AB.text.words(c.pieces) / 150)) })),
      words: AB.text.words(AB.text.readableChapters(src.book).flatMap((c) => c.pieces)),
      copies: Object.entries(all).filter(([, c]) => c.permission && AB.consent.norm(c.permission.title) === AB.consent.norm(title)).map(([id, c]) => ({ id, name: c.name, gender: c.gender })),
      passage: AB.consent.PASSAGE,
      have: Object.fromEntries(Object.keys(AB.voices.MODELS).map((k) => [k, AB.voices.haveModel(root(), k)])),
      folder: path.join(r.folder, 'Audiobook'),
    };
  });

  const download = async (keys) => { for (const k of keys) await AB.voices.getModel(root(), k, (p) => send({ step: `Downloading ${p.name} (once only)`, p: p.got / p.total })); send({ step: '', p: 0 }); };

  // A few seconds in a voice, to choose by ear.
  ipcMain.handle('ab-sample', async (_e, lang, how) => {
    const src = getLast() && getLast().editions.find((e) => e.code === lang);
    const first = src ? AB.text.readableChapters(src.book)[0] : null;
    const text = first ? first.pieces.map((p) => p.text).find((t) => t.split(/\s+/).length > 8) || first.pieces[0].text : 'Hello. This is how your audiobook will sound.';
    if (how.kind === 'copy') {
      await download(['pocket', 'clean']);
      const c = copies()[how.copy]; if (!c) throw new Error('That copied voice was not found.');
      const ref = await AB.prepareCopy(getReader(), c.file);
      const r = await getReader().say(text.slice(0, 300), { ref });
      return `data:audio/wav;base64,${AB.sound.wav(r.samples, r.rate).toString('base64')}`;
    }
    await download(['kokoro']);
    const r = await getReader().say(text.slice(0, 300), { voice: how.voice });
    return `data:audio/wav;base64,${AB.sound.wav(r.samples, r.rate).toString('base64')}`;
  });

  // A recording made or opened in the window (already turned into plain samples there).
  ipcMain.handle('ab-save-recording', (_e, samples, rate, label) => {
    const file = path.join(recDir(), `${String(label || 'recording').replace(/[^\w-]+/g, '_')}-${Date.now()}.wav`);
    fs.writeFileSync(file, AB.sound.wav(Float32Array.from(samples), rate));
    return { file, seconds: samples.length / rate };
  });

  // A copied voice: the recording must start with the permission sentence.
  ipcMain.handle('ab-add-copy', async (_e, { name, gender, file, agreed }) => {
    if (!agreed) throw new Error('Please tick the box to say the person in the recording agreed.');
    if (!String(name || '').trim()) throw new Error('Please type the name of the person whose voice it is.');
    await download(['listen', 'clean', 'pocket']);
    const title = source().title;
    const chk = await AB.checkPermission(getReader(), file, { name, title });
    if (!chk.ok) return { ok: false, heard: chk.heard, why: chk.why };
    const id = crypto.randomUUID().slice(0, 8);
    const keep = path.join(recDir(), `voice-${id}.wav`);
    fs.copyFileSync(file, keep);
    const all = copies();
    all[id] = { name: name.trim(), gender: gender === 'm' ? 'm' : 'f', file: keep, permission: { heard: chk.heard, date: new Date().toISOString().slice(0, 10), title } };
    saveCopies(all);
    return { ok: true, id, heard: chk.heard };
  });
  ipcMain.handle('ab-remove-copy', (_e, id) => { const all = copies(); if (all[id]) { fs.rmSync(all[id].file, { force: true }); delete all[id]; saveCopies(all); } return true; });

  ipcMain.handle('ab-ask-text', (_e, name) => {
    const s = source();
    const text = AB.consent.request({ name, title: s.title, from: s.author });
    clipboard.writeText(text);
    return text;
  });

  // The square cover stores want: the Kindle cover in the middle of a blurred copy of itself.
  async function squareCover(jpg, out) {
    const img = nativeImage.createFromPath(jpg);
    if (img.isEmpty()) return;
    const data = img.toDataURL();
    const w = new BrowserWindow({ show: false, width: 400, height: 400, webPreferences: { offscreen: true, sandbox: true } });
    try {
      await w.loadURL('data:text/html,<!doctype html><body></body>');
      const url = await w.webContents.executeJavaScript(`new Promise((res, rej) => { const i = new Image(); i.onload = () => {
        const S = 2400, c = document.createElement('canvas'); c.width = c.height = S; const g = c.getContext('2d');
        g.filter = 'blur(60px) brightness(.55)'; const k = Math.max(S / i.width, S / i.height); g.drawImage(i, (S - i.width * k) / 2, (S - i.height * k) / 2, i.width * k, i.height * k);
        g.filter = 'none'; const h = S * 0.92, ww = h * i.width / i.height; g.shadowColor = 'rgba(0,0,0,.6)'; g.shadowBlur = 50;
        g.drawImage(i, (S - ww) / 2, (S - h) / 2, ww, h); res(c.toDataURL('image/jpeg', 0.92)); }; i.onerror = rej; i.src = ${JSON.stringify(data)}; })`);
      fs.writeFileSync(out, Buffer.from(url.split(',')[1], 'base64'));
    } finally { w.destroy(); }
  }

  ipcMain.handle('ab-start', async (_e, plan) => {
    const r = getLast();
    if (!r) throw new Error('Make your books first.');
    if (running) throw new Error('The audiobook is already being made.');
    running = true; stop = false;
    const s = loadSettings(); s.audiobook = { voices: plan.voices, speed: plan.speed }; saveSettings(s);
    plan.copies = copies();
    try {
      const out = await AB.makeAudiobook(r, plan, { root: root(), squareCover, reader: getReader(), onProgress: send, stopped: () => stop });
      send({ step: 'Done', p: 1, done: true });
      return out;
    } finally { running = false; }
  });
  ipcMain.handle('ab-stop', () => { stop = true; return true; });
  ipcMain.handle('ab-folder', () => { const r = getLast(); return r ? shell.openPath(path.join(r.folder, 'Audiobook')) : null; });

  app.on('will-quit', () => { if (reader) reader.close(); });
};
