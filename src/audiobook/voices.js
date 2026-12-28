// The voices that read an audiobook, and the files they need.
// Everything runs on the author's own PC, free: the files are downloaded once
// (from the sherpa-onnx releases on GitHub) into GazBook's own folder.
//   Ready-made voices: Kokoro 82M v1.0 (Apache-2.0)        ~130 MB
//   Copy a voice:      Kyutai Pocket TTS (CC-BY-4.0)         ~190 MB  (English)
//   Listening check:   Moonshine tiny, English (MIT)        ~110 MB
//   Clean-up:          GTCRN speech denoiser (MIT)            ~1 MB
const fs = require('fs');
const path = require('path');

const REL = 'https://github.com/k2-fsa/sherpa-onnx/releases/download';
const MODELS = {
  kokoro: { name: 'Ready-made voices', url: `${REL}/tts-models/kokoro-int8-multi-lang-v1_0.tar.bz2`, dir: 'kokoro-int8-multi-lang-v1_0', check: 'model.int8.onnx', mb: 132 },
  pocket: { name: 'Voice copying', url: `${REL}/tts-models/sherpa-onnx-pocket-tts-int8-2026-01-26.tar.bz2`, dir: 'sherpa-onnx-pocket-tts-int8-2026-01-26', check: 'lm_main.int8.onnx', mb: 190 },
  listen: { name: 'Listening check', url: `${REL}/asr-models/sherpa-onnx-moonshine-tiny-en-int8.tar.bz2`, dir: 'sherpa-onnx-moonshine-tiny-en-int8', check: 'tokens.txt', mb: 108 },
  clean: { name: 'Sound clean-up', url: `${REL}/speech-enhancement-models/gtcrn_simple.onnx`, file: 'gtcrn_simple.onnx', mb: 1 },
};

// Kokoro speaker numbers (from the model's own list) for each language.
// lang: the espeak language that turns words into sounds.
const LANGS = {
  en: { lang: 'en-us', lexicon: 'lexicon-us-en.txt' },
  'en-gb': { lang: 'en', lexicon: 'lexicon-gb-en.txt' },
  es: { lang: 'es' }, fr: { lang: 'fr' }, it: { lang: 'it' }, pt: { lang: 'pt-br' }, hi: { lang: 'hi' },
  ja: { lang: 'ja' }, zh: { lang: 'cmn', lexicon: 'lexicon-zh.txt' },
};
const VOICES = [
  { id: 'grace', name: 'Grace', who: 'woman, American, warm', sid: 3, lang: 'en', gender: 'f' },
  { id: 'bella', name: 'Bella', who: 'woman, American, bright', sid: 2, lang: 'en', gender: 'f' },
  { id: 'michael', name: 'Michael', who: 'man, American, calm', sid: 16, lang: 'en', gender: 'm' },
  { id: 'onyx', name: 'Onyx', who: 'man, American, deep', sid: 17, lang: 'en', gender: 'm' },
  { id: 'emma', name: 'Emma', who: 'woman, British', sid: 21, lang: 'en-gb', gender: 'f' },
  { id: 'george', name: 'George', who: 'man, British', sid: 26, lang: 'en-gb', gender: 'm' },
  { id: 'lewis', name: 'Lewis', who: 'man, British, older', sid: 27, lang: 'en-gb', gender: 'm' },
  { id: 'dora', name: 'Dora', who: 'woman, Spanish', sid: 28, lang: 'es', gender: 'f' },
  { id: 'alex', name: 'Alex', who: 'man, Spanish', sid: 29, lang: 'es', gender: 'm' },
  { id: 'siwis', name: 'Siwis', who: 'woman, French', sid: 30, lang: 'fr', gender: 'f' },
  { id: 'sara', name: 'Sara', who: 'woman, Italian', sid: 35, lang: 'it', gender: 'f' },
  { id: 'nicola', name: 'Nicola', who: 'man, Italian', sid: 36, lang: 'it', gender: 'm' },
  { id: 'pdora', name: 'Dora', who: 'woman, Portuguese (Brazil)', sid: 42, lang: 'pt', gender: 'f' },
  { id: 'palex', name: 'Alex', who: 'man, Portuguese (Brazil)', sid: 43, lang: 'pt', gender: 'm' },
  { id: 'alpha', name: 'Alpha', who: 'woman, Hindi', sid: 31, lang: 'hi', gender: 'f' },
  { id: 'omega', name: 'Omega', who: 'man, Hindi', sid: 33, lang: 'hi', gender: 'm' },
  { id: 'jalpha', name: 'Alpha', who: 'woman, Japanese', sid: 37, lang: 'ja', gender: 'f' },
  { id: 'kumo', name: 'Kumo', who: 'man, Japanese', sid: 41, lang: 'ja', gender: 'm' },
  { id: 'xiaoxiao', name: 'Xiaoxiao', who: 'woman, Chinese', sid: 47, lang: 'zh', gender: 'f' },
  { id: 'yunxi', name: 'Yunxi', who: 'man, Chinese', sid: 50, lang: 'zh', gender: 'm' },
];

// A book language code (en, fr, pt-BR, de…) → the voice language, or null when no free voice speaks it.
function voiceLang(code) {
  const c = String(code || '').toLowerCase();
  if (c === 'en-gb') return 'en-gb';
  const base = c.split(/[-_]/)[0];
  return LANGS[base] ? base : null;
}
// Voices that can read a book in this language (English books can use British voices too).
function voicesFor(code) {
  const l = voiceLang(code);
  if (!l) return [];
  return VOICES.filter((v) => v.lang === l || (l.startsWith('en') && v.lang.startsWith('en')));
}
// The first voice of the same kind (woman/man) for a language, when the chosen one can't speak it.
function standIn(code, gender) {
  const list = voicesFor(code);
  return list.find((v) => v.gender === gender) || list[0] || null;
}
const voiceById = (id) => VOICES.find((v) => v.id === id) || null;

function modelPath(root, key) {
  const m = MODELS[key];
  return path.join(root, m.dir || m.file);
}
function haveModel(root, key) {
  const m = MODELS[key];
  return fs.existsSync(m.dir ? path.join(root, m.dir, m.check) : path.join(root, m.file));
}

// Downloads one model into root (once). onProgress({ key, name, got, total })
async function getModel(root, key, onProgress = () => {}) {
  if (haveModel(root, key)) return modelPath(root, key);
  const m = MODELS[key];
  fs.mkdirSync(root, { recursive: true });
  const tmp = path.join(root, `${key}.download`);
  const res = await fetch(m.url, { redirect: 'follow' });
  if (!res.ok) throw new Error(`Could not download ${m.name} (${res.status}). Check the internet and try again.`);
  const total = Number(res.headers.get('content-length')) || m.mb * 1e6;
  const out = fs.createWriteStream(tmp);
  let got = 0;
  for await (const chunk of res.body) {
    got += chunk.length;
    if (!out.write(chunk)) await new Promise((r) => out.once('drain', r));
    onProgress({ key, name: m.name, got, total });
  }
  await new Promise((r, j) => out.end((e) => (e ? j(e) : r())));
  if (m.file) { fs.renameSync(tmp, path.join(root, m.file)); return modelPath(root, key); }
  await untar(tmp, root);
  fs.rmSync(tmp, { force: true });
  if (!haveModel(root, key)) throw new Error(`${m.name} did not unpack properly. Please try again.`);
  return modelPath(root, key);
}

// .tar.bz2 → folder. Windows 10 and 11 have tar.exe built in (it reads .bz2);
// elsewhere the system tar does.
function untar(file, dest) {
  const { execFile } = require('child_process');
  const tar = process.platform === 'win32' ? path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'tar.exe') : 'tar';
  return new Promise((resolve, reject) => execFile(tar, ['-xjf', file, '-C', dest], { windowsHide: true, maxBuffer: 1e7 }, (e) => (e ? reject(new Error(`Could not unpack the voice files: ${e.message}`)) : resolve())));
}

module.exports = { MODELS, LANGS, VOICES, voiceLang, voicesFor, standIn, voiceById, modelPath, haveModel, getModel };
