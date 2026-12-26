// Audiobooks: every language edition read aloud, one MP3 per chapter, ready
// for Google Play Books and Kobo. Each chapter can be read by
//   - a ready-made voice (free, on this PC)          { kind: 'voice', voice: 'grace' }
//   - a copied voice (with spoken permission)         { kind: 'copy', copy: '<id>' }
//   - the author's own recording                      { kind: 'own', file: '<wav made by GazBook>' }
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { fork } = require('child_process');
const V = require('./voices');
const T = require('./text');
const S = require('./sound');
const C = require('./consent');

const titleOf = (e) => e.title || (e.coverSpec && e.coverSpec.title) || (e.book && e.book.title) || '';
const authorOf = (e) => e.author || (e.coverSpec && e.coverSpec.author) || (e.book && e.book.author) || '';
const safe = (s) => String(s || '').replace(/[<>:"/\\|?*\x00-\x1f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80) || 'Untitled';

// The voice process. One at a time; it stays open while a book is read.
class Reader {
  constructor(root, { execPath = process.execPath, env = {} } = {}) {
    this.root = root; this.n = 0; this.wait = new Map();
    this.p = fork(path.join(__dirname, 'worker.js').replace(/app\.asar([\\/])/, 'app.asar.unpacked$1'), [], { serialization: 'advanced', env: { ...process.env, ELECTRON_RUN_AS_NODE: '1', ...env }, execPath, stdio: ['ignore', 'ignore', 'pipe', 'ipc'] });
    this.err = '';
    this.p.stderr.on('data', (d) => { this.err = (this.err + d).slice(-2000); });
    this.ready = new Promise((res, rej) => {
      this.p.once('error', rej);
      this.p.on('message', (m) => {
        if (m.ready) return res();
        const w = this.wait.get(m.id); if (!w) return;
        this.wait.delete(m.id);
        if (m.ok) w.res(m); else w.rej(new Error(m.error));
      });
      this.p.once('exit', (code) => {
        const e = new Error(`The voice engine stopped (${code}). ${this.err.split('\n').filter((l) => !/Skip unknown|OOV/.test(l)).slice(-3).join(' ')}`);
        rej(e); for (const w of this.wait.values()) w.rej(e); this.wait.clear(); this.dead = true;
      });
    });
  }
  async ask(cmd, o) {
    await this.ready;
    if (this.dead) throw new Error('The voice engine has stopped.');
    const id = ++this.n;
    return new Promise((res, rej) => { this.wait.set(id, { res, rej }); this.p.send({ cmd, id, root: this.root, ...o }); });
  }
  say(text, { voice, ref, speed }) { return this.ask('say', { text, voice, ref, speed }); }
  listen(samples, rate) { return this.ask('listen', { samples, rate }); }
  clean(samples, rate) { return this.ask('clean', { samples, rate }); }
  close() { try { this.p.kill(); } catch {} }
}

// How close what was heard is to what should have been said (0..1).
function closeness(said, heard) {
  const a = C.norm(said).split(' ').filter(Boolean), b = C.norm(heard).split(' ').filter(Boolean);
  if (!a.length) return 1;
  const bag = new Map(); for (const w of b) bag.set(w, (bag.get(w) || 0) + 1);
  let hit = 0; for (const w of a) if (bag.get(w)) { hit++; bag.set(w, bag.get(w) - 1); }
  const recall = hit / a.length, extra = Math.max(0, b.length - a.length) / a.length;
  return Math.max(0, recall - extra * 0.7);
}

// One piece of text in a voice, as 44.1 kHz samples. A copied voice is
// listened back and read again (up to twice) if it got the words wrong.
async function speak(reader, text, how, ctx) {
  const ref = how.kind === 'copy' ? ctx.refs[how.copy] : null;
  let best = null;
  for (let tryNo = 0; tryNo < (ref && ctx.check ? 3 : 1); tryNo++) {
    const r = await reader.say(text, { voice: how.voice, ref, speed: ctx.speed || 1 });
    let score = 1;
    if (ref && ctx.check && text.split(/\s+/).length >= 5) score = closeness(text, (await reader.listen(r.samples, r.rate)).text);
    if (!best || score > best.score) best = { ...r, score };
    if (score >= 0.8) break;
  }
  if (best.score < 0.8) ctx.doubtful.push(text);
  return S.fade(S.tighten(S.resample(best.samples, best.rate), S.RATE, { maxGap: 1.2, keepGap: 0.8 }));
}

// The author's own recording for a chapter: cleaned and levelled.
async function ownTrack(reader, file) {
  const w = S.readWav(fs.readFileSync(file));
  let x = w.samples, rate = w.sampleRate;
  try { const c = await reader.clean(x, rate); x = c.samples; rate = c.rate; } catch { /* keep it as recorded */ }
  return S.gate(S.tighten(S.highPass(S.resample(x, rate))));
}

// A copied voice's sample → the reference the voice engine uses (cleaned, 30 s at most).
async function prepareCopy(reader, wavFile, opts = {}) {
  const w = S.readWav(fs.readFileSync(wavFile));
  let x = w.samples, rate = w.sampleRate;
  if (opts.clean) { try { const c = await reader.clean(x, rate); x = c.samples; rate = c.rate; } catch {} }
  x = S.tighten(S.resample(x, rate, 24000), 24000, { maxGap: 1.0, keepGap: 0.6 });
  return { samples: x.subarray(0, 24000 * 30), rate: 24000 };
}

// Checks a permission recording. Returns { ok, heard, why }.
async function checkPermission(reader, wavFile, who) {
  const w = S.readWav(fs.readFileSync(wavFile));
  const first = w.samples.subarray(0, w.sampleRate * 40); // the sentence comes first
  const { text } = await reader.listen(first, w.sampleRate);
  return { heard: text, ...C.check(text, who) };
}

// res: the result of quick.make (folder, editions); plan:
// { langs: ['en', …], narrator, speed, check: true,
//   voices: { en: { kind:'voice', voice:'grace' } | { kind:'copy', copy:'id' } },
//   chapters: { en: { 3: { kind:'own', file } } },
//   copies: { id: { name, file (wav), permission: { heard, date, title } } } }
async function makeAudiobook(res, plan, { root, squareCover, onProgress = () => {}, stopped = () => false, reader: given } = {}) {
  const out = path.join(res.folder, 'Audiobook');
  fs.mkdirSync(out, { recursive: true });
  const need = new Set(['kokoro']);
  const kinds = Object.values(plan.voices || {}).map((h) => h.kind);
  if (kinds.includes('copy')) { need.add('pocket'); need.add('clean'); if (plan.check !== false) need.add('listen'); }
  if (Object.values(plan.chapters || {}).some((m) => Object.values(m).some((h) => h.kind === 'own'))) need.add('clean');
  for (const key of need) await V.getModel(root, key, (p) => onProgress({ step: `Downloading ${p.name} (once only)`, p: p.got / p.total }));
  const reader = given || new Reader(root);
  const ctx = { refs: {}, speed: plan.speed || 1, check: plan.check !== false, doubtful: [] };
  const report = [];
  try {
    for (const [id, c] of Object.entries(plan.copies || {})) if (kinds.includes('copy')) ctx.refs[id] = await prepareCopy(reader, c.file);
    const eds = res.editions.filter((e) => (plan.langs || [res.source]).includes(e.code));
    let li = 0;
    for (const e0 of eds) {
      const e = { ...e0, title: titleOf(e0), author: authorOf(e0) };
      const dir = path.join(out, e.name);
      fs.mkdirSync(dir, { recursive: true });
      let how = { ...(plan.voices && plan.voices[e.code]) };
      if (how.kind === 'copy' && !/^en/i.test(e.code)) how = { kind: 'voice', voice: (V.standIn(e.code, plan.copies[how.copy].gender || 'f') || {}).id }; // copied voices speak English
      if (how.kind !== 'copy' && !(V.voicesFor(e.code).some((v) => v.id === how.voice))) how = { kind: 'voice', voice: (V.voicesFor(e.code)[0] || {}).id };
      const own = (plan.chapters && plan.chapters[e.code]) || {};
      const chapters = T.readableChapters(e.book);
      const canRead = !!how.voice || how.kind === 'copy';
      if (!canRead && !Object.keys(own).length) { report.push(`${e.name}: no free voice speaks this language yet, so it was skipped. You can use your own recordings for it.`); li++; continue; }
      const narrator = how.kind === 'copy' ? plan.copies[how.copy].name : how.kind === 'voice' ? '' : plan.narrator || '';
      const credits = [
        { n: 0, file: '00 - Opening credits', pieces: [{ text: `${e.title}.`, pause: 0.6 }, ...(e.subtitle ? [{ text: `${e.subtitle}.`, pause: 0.6 }] : []), { text: `Written by ${e.author}.`, pause: 0.5 }, ...(narrator ? [{ text: `Narrated by ${narrator}.`, pause: 0.5 }] : [])] },
      ];
      const closing = { n: chapters.length + 1, file: `${String(chapters.length + 1).padStart(2, '0')} - Closing credits`, pieces: [{ text: `This has been ${e.title}, written by ${e.author}.`, pause: 0.5 }, { text: 'The end.', pause: 0.5 }] };
      const list = [...(/^en/i.test(e.code) ? credits : []), ...chapters.map((c) => ({ ...c, file: `${String(c.n).padStart(2, '0')} - ${safe(c.title)}` })), ...(/^en/i.test(e.code) ? [closing] : [])];
      const total = list.reduce((n, c) => n + T.words(c.pieces), 0) || 1;
      let done = 0;
      const t0 = Date.now();
      let spoken = 0;
      for (const c of list) {
        if (stopped()) throw new Error('Stopped. Press Start again to carry on where it stopped.');
        const file = path.join(dir, `${c.file}.mp3`);
        const ownRec = own[c.n];
        const key = crypto.createHash('sha1').update(JSON.stringify([c.pieces, ownRec ? ownRec.file + (fs.existsSync(ownRec.file) ? fs.statSync(ownRec.file).mtimeMs : '') : how, ctx.speed])).digest('hex').slice(0, 12);
        const mark = path.join(dir, '.made', `${c.file}.${key}`);
        if (fs.existsSync(file) && fs.existsSync(mark)) { done += T.words(c.pieces); continue; } // made before: carry on after it
        let track;
        if (ownRec) {
          onProgress({ step: `${e.name}: cleaning your recording of "${c.title || c.file}"`, p: (li + done / total) / eds.length });
          track = S.join([{ samples: await ownTrack(reader, ownRec.file), pause: 0 }]);
        } else if (canRead) {
          const parts = [];
          for (const p of c.pieces) {
            if (stopped()) throw new Error('Stopped. Press Start again to carry on where it stopped.');
            const left = spoken ? ((Date.now() - t0) / spoken) * (total - done) : 0;
            onProgress({ step: `${e.name}: reading "${c.title || c.file}"`, p: (li + done / total) / eds.length, minutesLeft: left ? Math.ceil(left / 60000) : null });
            parts.push({ samples: await speak(reader, p.text, how, ctx), pause: p.pause });
            const w = p.text.split(/\s+/).length; done += w; spoken += w;
          }
          track = S.join(parts);
        } else continue;
        const lv = S.level(track);
        const info = S.writeMp3(file, lv, { title: c.title || c.file.replace(/^\d+ - /, ''), artist: e.author, album: e.title, track: String(c.n) });
        fs.mkdirSync(path.dirname(mark), { recursive: true });
        for (const old of fs.readdirSync(path.dirname(mark)).filter((f) => f.startsWith(`${c.file}.`))) fs.rmSync(path.join(path.dirname(mark), old), { force: true });
        fs.writeFileSync(mark, JSON.stringify(info));
      }
      // cover, details, guide, permission records
      const kcover = e.files.find((f) => f.endsWith('Kindle cover.jpg'));
      if (kcover && squareCover) await squareCover(kcover, path.join(dir, `${safe(e.base)} - audiobook cover.jpg`)).catch(() => {});
      const seconds = fs.readdirSync(dir).filter((f) => f.endsWith('.mp3')).reduce((n, f) => n + (JSON.parse(readMark(dir, f) || '{}').seconds || 0), 0);
      fs.writeFileSync(path.join(dir, 'Audiobook details.txt'), details(e, { how, narrator, seconds, plan }));
      fs.writeFileSync(path.join(dir, 'How to upload the audiobook.txt'), guide(e, { how, narrator }));
      if (how.kind === 'copy') {
        const pr = path.join(dir, 'Permission records'); fs.mkdirSync(pr, { recursive: true });
        const c = plan.copies[how.copy];
        fs.copyFileSync(c.file, path.join(pr, `${safe(c.name)} - permission recording.wav`));
        fs.writeFileSync(path.join(pr, `${safe(c.name)} - permission.txt`), [`Voice owner: ${c.name}`, `Date recorded: ${(c.permission && c.permission.date) || ''}`, `Book: ${(c.permission && c.permission.title) || e.title}`, `Sentence asked for: ${C.sentence({ name: c.name, title: (c.permission && c.permission.title) || e.title })}`, `What GazBook heard: ${(c.permission && c.permission.heard) || ''}`].join('\n'));
      }
      li++;
      report.push(`${e.name}: ${Math.round(seconds / 60)} minutes in ${fs.readdirSync(dir).filter((f) => f.endsWith('.mp3')).length} files.`);
    }
  } finally { if (!given) reader.close(); }
  if (ctx.doubtful.length) {
    fs.writeFileSync(path.join(out, 'Please listen to these lines.txt'), ['The copied voice may have said these lines wrongly. Please listen to them:', '', ...ctx.doubtful].join('\n'));
    report.push(`${ctx.doubtful.length} lines may need a listen (see "Please listen to these lines.txt").`);
  }
  return { folder: out, report };
}

function readMark(dir, mp3) {
  const d = path.join(dir, '.made');
  if (!fs.existsSync(d)) return null;
  const f = fs.readdirSync(d).find((x) => x.startsWith(`${mp3.replace(/\.mp3$/, '')}.`));
  return f ? fs.readFileSync(path.join(d, f), 'utf8') : null;
}

const hm = (s) => `${Math.floor(s / 3600)} h ${Math.round((s % 3600) / 60)} min`;
function details(e, { how, narrator, seconds }) {
  const computer = how.kind !== 'own';
  return [
    `AUDIOBOOK — ${e.name.toUpperCase()}`, '',
    `Title: ${e.title}`, e.subtitle ? `Subtitle: ${e.subtitle}` : null, `Author: ${e.author}`,
    `Narrator: ${narrator || (how.kind === 'voice' ? `Computer voice (${(V.voiceById(how.voice) || {}).name || ''})` : e.author)}`,
    `Language: ${e.name}`, `Running time: ${hm(seconds)}`, '',
    computer ? 'IMPORTANT: this audiobook is read by a computer voice (or a copied voice). Tick the box for "digital voice" / "AI narration" when the store asks.' : null,
    '', 'Description:', (e.words && (e.words.desc || '')) || '',
    '', 'Files: one MP3 per chapter, in order (00, 01, 02 …). 44.1 kHz, mono, 192 kbps, about -20 dB loudness, peaks under -3 dB.',
    how.kind === 'copy' ? 'Voice made with Kyutai Pocket TTS (CC BY 4.0).' : how.kind === 'voice' ? 'Voice made with Kokoro (Apache 2.0).' : null,
  ].filter((l) => l !== null).join('\n');
}
function guide(e, { how }) {
  const computer = how.kind !== 'own';
  return [
    `HOW TO UPLOAD THE ${e.name.toUpperCase()} AUDIOBOOK`, '',
    'GOOGLE PLAY BOOKS',
    '1. Go to play.google.com/books/publish and sign in.',
    '2. Click "Add book", choose "Audiobook", and type the details from "Audiobook details.txt".',
    '3. Under "Content", upload every MP3 file in this folder, in number order.',
    '4. Upload the square audiobook cover (the JPG in this folder).',
    computer ? '5. Say the narration is a digital (computer) voice when asked.' : '5. Type the narrator\'s name.',
    '6. Set the price, then click "Publish".', '',
    'KOBO WRITING LIFE',
    '1. Go to kobo.com/writinglife and sign in.',
    '2. Click "Create new audiobook" and type the details from "Audiobook details.txt".',
    '3. Upload the MP3 files in number order, and the square cover.',
    computer ? '4. Say the audiobook uses a digital (computer) voice.' : '4. Type the narrator\'s name.',
    '5. Set the price and publish.', '',
    computer ? 'AUDIBLE (ACX) only accepts human voices. If every chapter is your own recording, you can upload it there too.' : 'AUDIBLE (ACX): these files meet ACX\'s sound rules, so you can upload them at acx.com too.',
  ].join('\n');
}

module.exports = { titleOf, authorOf, Reader, makeAudiobook, checkPermission, prepareCopy, closeness, safe, voices: V, consent: C, text: T, sound: S };
