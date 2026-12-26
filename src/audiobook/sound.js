// Sound work for audiobooks: one level, clean edges, MP3 out.
// Targets are the strictest store's (Audible/ACX), which Google Play and Kobo
// also accept: 44.1 kHz, mono, 192 kbps constant MP3; loudness -23 to -18 dB
// RMS; peaks no higher than -3 dB; a quiet floor; 0.5-1 s of room tone at the
// start and 1-5 s at the end.
const fs = require('fs');
const RATE = 44100;
const db = (x) => 20 * Math.log10(Math.max(1e-9, x));
const lin = (d) => Math.pow(10, d / 20);

// Resample (windowed sinc, good enough for speech).
function resample(x, from, to = RATE) {
  if (from === to) return Float32Array.from(x);
  const ratio = to / from, n = Math.floor(x.length * ratio), out = new Float32Array(n);
  const cut = Math.min(1, ratio) * 0.95, taps = 16;
  for (let i = 0; i < n; i++) {
    const c = i / ratio, c0 = Math.floor(c);
    let s = 0, w = 0;
    for (let k = c0 - taps + 1; k <= c0 + taps; k++) {
      if (k < 0 || k >= x.length) continue;
      const t = (c - k) * cut;
      const sinc = t === 0 ? 1 : Math.sin(Math.PI * t) / (Math.PI * t);
      const win = 0.5 + 0.5 * Math.cos((Math.PI * (c - k)) / (taps + 1));
      const h = sinc * win; s += x[k] * h; w += h;
    }
    out[i] = w ? s / w : 0;
  }
  return out;
}

// Rumble and hum below ~80 Hz out (a simple high-pass).
function highPass(x, rate = RATE, hz = 80) {
  const rc = 1 / (2 * Math.PI * hz), dt = 1 / rate, a = rc / (rc + dt);
  const y = new Float32Array(x.length);
  let px = 0, py = 0;
  for (let i = 0; i < x.length; i++) { py = a * (py + x[i] - px); px = x[i]; y[i] = py; }
  return y;
}

// Loudness of each 20 ms window, in dB.
function frames(x, rate = RATE) {
  const n = Math.floor(rate * 0.02), out = [];
  for (let i = 0; i + n <= x.length; i += n) { let s = 0; for (let k = i; k < i + n; k++) s += x[k] * x[k]; out.push(db(Math.sqrt(s / n))); }
  return { n, levels: out };
}

// Cut silence at both ends; shorten any silence longer than maxGap seconds.
function tighten(x, rate = RATE, { maxGap = 1.6, keepGap = 1.1 } = {}) {
  const { n, levels } = frames(x, rate);
  if (!levels.length) return x;
  const speech = levels.map((l) => l > Math.max(-48, Math.max(...levels) - 40));
  let a = speech.indexOf(true), b = speech.lastIndexOf(true);
  if (a < 0) return new Float32Array(0);
  a = Math.max(0, a - 3); b = Math.min(levels.length - 1, b + 6);
  const keep = [];
  for (let f = a; f <= b;) {
    if (speech[f]) { keep.push(f++); continue; }
    let e = f; while (e <= b && !speech[e]) e++;
    const len = e - f, max = (len * 0.02 > maxGap ? keepGap : maxGap) / 0.02;
    for (let k = 0; k < Math.min(len, max); k++) keep.push(f + (k < max / 2 ? k : len - (Math.min(len, max) - k)));
    f = e;
  }
  const out = new Float32Array(keep.length * n);
  keep.forEach((f, i) => out.set(x.subarray(f * n, f * n + n), i * n));
  return out;
}

// Quiet parts between words pushed down so the floor is low (own recordings).
function gate(x, rate = RATE, floorDb = -50) {
  const { n, levels } = frames(x, rate);
  const y = Float32Array.from(x);
  let g = 1;
  for (let f = 0; f < levels.length; f++) {
    const want = levels[f] < floorDb ? 0.15 : 1;
    for (let k = f * n; k < f * n + n; k++) { g += (want - g) * (want < g ? 0.002 : 0.02); y[k] *= g; }
  }
  return y;
}

function rms(x) { let s = 0; for (let i = 0; i < x.length; i++) s += x[i] * x[i]; return Math.sqrt(s / Math.max(1, x.length)); }
function peak(x) { let p = 0; for (let i = 0; i < x.length; i++) { const a = Math.abs(x[i]); if (a > p) p = a; } return p; }

// Peaks held under ceiling (look-ahead limiter, 5 ms).
function limit(x, rate = RATE, ceiling = lin(-3.2)) {
  const look = Math.floor(rate * 0.005), y = new Float32Array(x.length);
  let g = 1;
  for (let i = 0; i < x.length; i++) {
    let p = 0;
    for (let k = i; k < Math.min(x.length, i + look); k += 4) { const a = Math.abs(x[k]); if (a > p) p = a; }
    const want = p * g > ceiling ? ceiling / p : 1;
    g = want < g ? want : g + (1 - g) * 0.0005;
    y[i] = Math.max(-ceiling, Math.min(ceiling, x[i] * g));
  }
  return y;
}

// One level for every chapter: about -20 dB RMS, peaks under -3 dB.
function level(x, rate = RATE, target = -20) {
  let y = x;
  for (let i = 0; i < 3; i++) {
    const now = db(rms(y));
    if (Math.abs(now - target) < 0.4) break;
    const g = lin(target - now);
    y = limit(y.map((v) => v * g), rate);
  }
  return y;
}

// Joins pieces with silences: [{ samples, pause }] → one track.
function join(parts, rate = RATE, { head = 0.8, tail = 2.5 } = {}) {
  const len = parts.reduce((n, p) => n + p.samples.length + Math.round((p.pause || 0) * rate), 0) + Math.round((head + tail) * rate);
  const out = new Float32Array(len);
  let at = Math.round(head * rate);
  for (const p of parts) { out.set(p.samples, at); at += p.samples.length + Math.round((p.pause || 0) * rate); }
  return out;
}

// Gentle fade at the edges of a piece so joins don't click.
function fade(x, rate = RATE, ms = 8) {
  const n = Math.min(Math.floor(rate * ms / 1000), Math.floor(x.length / 2));
  for (let i = 0; i < n; i++) { const g = i / n; x[i] *= g; x[x.length - 1 - i] *= g; }
  return x;
}

let lame = null;
function lamejs() {
  if (!lame) lame = new Function(fs.readFileSync(require.resolve('@breezystack/lamejs'), 'utf8') + ';return lamejs;')();
  return lame;
}
// Float samples (44.1 kHz mono) → MP3 file, 192 kbps constant.
function writeMp3(file, x, { title, artist, album, track } = {}) {
  const enc = new (lamejs().Mp3Encoder)(1, RATE, 192);
  const pcm = new Int16Array(x.length);
  for (let i = 0; i < x.length; i++) pcm[i] = Math.max(-32768, Math.min(32767, Math.round(x[i] * 32767)));
  const chunks = [id3({ title, artist, album, track })];
  for (let i = 0; i < pcm.length; i += 1152) { const b = enc.encodeBuffer(pcm.subarray(i, i + 1152)); if (b.length) chunks.push(Buffer.from(b)); }
  const end = enc.flush(); if (end.length) chunks.push(Buffer.from(end));
  fs.writeFileSync(file, Buffer.concat(chunks));
  return { seconds: x.length / RATE, rmsDb: db(rms(x)), peakDb: db(peak(x)) };
}

// A small ID3v2.3 tag so players show the book and chapter names.
function id3(t = {}) {
  const frame = (id, text) => {
    if (!text) return Buffer.alloc(0);
    const body = Buffer.concat([Buffer.from([1, 0xff, 0xfe]), Buffer.from(String(text), 'utf16le')]);
    const h = Buffer.alloc(10); h.write(id, 0, 'latin1'); h.writeUInt32BE(body.length, 4);
    return Buffer.concat([h, body]);
  };
  const frames = Buffer.concat([frame('TIT2', t.title), frame('TPE1', t.artist), frame('TALB', t.album), frame('TRCK', t.track), frame('TCON', 'Audiobook')]);
  const size = frames.length, h = Buffer.from('ID3\x03\x00\x00\x00\x00\x00\x00', 'latin1');
  h[6] = (size >> 21) & 0x7f; h[7] = (size >> 14) & 0x7f; h[8] = (size >> 7) & 0x7f; h[9] = size & 0x7f;
  return Buffer.concat([h, frames]);
}

// WAV (16-bit or float) → { samples, sampleRate } mono.
function readWav(buf) {
  let p = 12, fmt = null, data = null;
  while (p + 8 <= buf.length) {
    const id = buf.toString('latin1', p, p + 4), len = buf.readUInt32LE(p + 4);
    if (id === 'fmt ') fmt = { tag: buf.readUInt16LE(p + 8), ch: buf.readUInt16LE(p + 10), rate: buf.readUInt32LE(p + 12), bits: buf.readUInt16LE(p + 22) };
    if (id === 'data') data = buf.subarray(p + 8, p + 8 + len);
    p += 8 + len + (len & 1);
  }
  if (!fmt || !data) throw new Error('This WAV file could not be read.');
  const step = fmt.bits / 8, frames = Math.floor(data.length / (step * fmt.ch)), out = new Float32Array(frames);
  for (let i = 0; i < frames; i++) {
    let s = 0;
    for (let c = 0; c < fmt.ch; c++) {
      const o = (i * fmt.ch + c) * step;
      s += fmt.tag === 3 ? data.readFloatLE(o) : fmt.bits === 16 ? data.readInt16LE(o) / 32768 : fmt.bits === 24 ? data.readIntLE(o, 3) / 8388608 : fmt.bits === 32 ? data.readInt32LE(o) / 2147483648 : (data[o] - 128) / 128;
    }
    out[i] = s / fmt.ch;
  }
  return { samples: out, sampleRate: fmt.rate };
}
function wav(x, rate) {
  const b = Buffer.alloc(44 + x.length * 2);
  b.write('RIFF', 0, 'latin1'); b.writeUInt32LE(36 + x.length * 2, 4); b.write('WAVEfmt ', 8, 'latin1');
  b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22); b.writeUInt32LE(rate, 24); b.writeUInt32LE(rate * 2, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34);
  b.write('data', 36, 'latin1'); b.writeUInt32LE(x.length * 2, 40);
  for (let i = 0; i < x.length; i++) b.writeInt16LE(Math.max(-32768, Math.min(32767, Math.round(x[i] * 32767))), 44 + i * 2);
  return b;
}

module.exports = { RATE, db, resample, highPass, tighten, gate, level, limit, join, fade, writeMp3, readWav, wav, rms, peak };
