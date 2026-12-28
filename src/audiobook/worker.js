// Runs the voices in their own process so GazBook stays responsive while a
// book is read aloud (hours of work). Started by reader.js with fork().
const path = require('path');
const os = require('os');
const V = require('./voices');

let sherpa = null;
const engines = {};
const threads = Math.max(1, Math.min(8, os.cpus().length - 1));
const load = () => (sherpa = sherpa || require('sherpa-onnx-node'));

function kokoro(root, lang) {
  const key = `kokoro:${lang}`;
  if (engines[key]) return engines[key];
  const d = V.modelPath(root, 'kokoro') + path.sep;
  const L = V.LANGS[lang] || V.LANGS.en;
  const lexicon = [L.lexicon || 'lexicon-us-en.txt'].map((f) => d + f).join(',');
  for (const k of Object.keys(engines)) if (k.startsWith('kokoro:')) delete engines[k]; // one language at a time (memory)
  engines[key] = new (load().OfflineTts)({ model: { kokoro: { model: d + 'model.int8.onnx', voices: d + 'voices.bin', tokens: d + 'tokens.txt', dataDir: d + 'espeak-ng-data', lexicon, lang: L.lang }, numThreads: threads }, maxNumSentences: 1 });
  return engines[key];
}
function pocket(root) {
  if (engines.pocket) return engines.pocket;
  const d = V.modelPath(root, 'pocket') + path.sep;
  engines.pocket = new (load().OfflineTts)({ model: { pocket: { lmFlow: d + 'lm_flow.int8.onnx', lmMain: d + 'lm_main.int8.onnx', encoder: d + 'encoder.onnx', decoder: d + 'decoder.int8.onnx', textConditioner: d + 'text_conditioner.onnx', vocabJson: d + 'vocab.json', tokenScoresJson: d + 'token_scores.json', voiceEmbeddingCacheCapacity: 4 }, numThreads: threads } });
  return engines.pocket;
}
function listener(root) {
  if (engines.listen) return engines.listen;
  const d = V.modelPath(root, 'listen') + path.sep;
  engines.listen = new (load().OfflineRecognizer)({ featConfig: { sampleRate: 16000, featureDim: 80 }, modelConfig: { moonshine: { preprocessor: d + 'preprocess.onnx', encoder: d + 'encode.int8.onnx', uncachedDecoder: d + 'uncached_decode.int8.onnx', cachedDecoder: d + 'cached_decode.int8.onnx' }, tokens: d + 'tokens.txt', numThreads: threads } });
  return engines.listen;
}
function cleaner(root) {
  if (engines.clean) return engines.clean;
  engines.clean = new (load().OfflineSpeechDenoiser)({ model: { gtcrn: { model: V.modelPath(root, 'clean') }, numThreads: threads } });
  return engines.clean;
}

const jobs = {
  say({ root, voice, text, speed = 1, ref }) {
    if (ref) {
      const a = pocket(root).generate({ text, sid: 0, speed, enableExternalBuffer: false, generationConfig: { referenceAudio: ref.samples, referenceSampleRate: ref.rate, extra: {} } });
      return { samples: a.samples, rate: a.sampleRate };
    }
    const v = V.voiceById(voice) || V.VOICES[0];
    const a = kokoro(root, v.lang).generate({ text, sid: v.sid, speed, enableExternalBuffer: false });
    return { samples: a.samples, rate: a.sampleRate };
  },
  listen({ root, samples, rate }) {
    const rec = listener(root);
    const S = require('./sound');
    const x = rate === 16000 ? samples : S.resample(samples, rate, 16000);
    const out = [];
    for (let i = 0; i < x.length; i += 16000 * 25) { // 25-second slices (the listener prefers short bits)
      const s = rec.createStream();
      s.acceptWaveform({ samples: x.subarray(i, i + 16000 * 25), sampleRate: 16000 });
      rec.decode(s);
      out.push(rec.getResult(s).text.trim());
    }
    return { text: out.join(' ').trim() };
  },
  clean({ root, samples, rate }) {
    const d = cleaner(root);
    const a = d.run({ samples, sampleRate: rate, enableExternalBuffer: false });
    return { samples: a.samples, rate: a.sampleRate };
  },
};

process.on('message', async (m) => {
  try {
    const r = jobs[m.cmd](m);
    process.send({ id: m.id, ok: true, ...r });
  } catch (e) {
    process.send({ id: m.id, ok: false, error: e.message || String(e) });
  }
});
process.send({ ready: true });
