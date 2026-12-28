// A book chapter → the pieces a voice reads, with the pauses between them.
const SKIP_RE = /^(contents|table of contents|copyright|also by|index|sommaire|table des matières|índice|indice|inhalt|inhaltsverzeichnis)$/i;
const plain = (runs) => (runs || []).map((r) => r.text).join('');

function tidy(t) {
  return String(t || '')
    .replace(/https?:\/\/\S+/g, '')
    .replace(/\[\d+\]|\(\d+\)(?=\s|$)/g, '') // footnote marks
    .replace(/[*_#~^|<>{}\\]/g, ' ')
    .replace(/\s*[—–]\s*/g, ', ')
    .replace(/\.{3,}|…/g, '... ')
    .replace(/\s+/g, ' ')
    .trim();
}

// Sentences, joined back up to about max characters so each piece sounds natural.
function sentences(text, max = 260) {
  const parts = tidy(text).match(/[^.!?。！？]+[.!?。！？]+["'”’)\]]*\s*|[^.!?。！？]+$/g) || [];
  const out = [];
  for (let s of parts.map((x) => x.trim()).filter(Boolean)) {
    while (s.length > max * 1.6) { // a very long sentence: cut at a comma or space
      let cut = s.lastIndexOf(', ', max); if (cut < max / 3) cut = s.lastIndexOf(' ', max); if (cut < 1) cut = max;
      out.push(s.slice(0, cut + 1).trim()); s = s.slice(cut + 1).trim();
    }
    if (out.length && out[out.length - 1].length + s.length < max) out[out.length - 1] += ` ${s}`;
    else out.push(s);
  }
  return out;
}

// pieces: [{ text, pause }] (pause = seconds of silence after it)
function chapterPieces(ch) {
  const pieces = [];
  const say = (text, pause) => { for (const s of sentences(text)) pieces.push({ text: s, pause: 0.35 }); if (pieces.length) pieces[pieces.length - 1].pause = pause; };
  if (ch.title) say(ch.title, 1.4);
  for (const b of ch.blocks || []) {
    if (b.type === 'break') { if (pieces.length) pieces[pieces.length - 1].pause = 1.6; continue; }
    if (b.type === 'img') continue;
    const t = plain(b.runs);
    if (!t.trim()) continue;
    say(t, b.type === 'h2' ? 1.1 : 0.75);
  }
  return pieces;
}

// The chapters worth reading aloud, numbered for the file names.
function readableChapters(book) {
  return (book.chapters || [])
    .filter((c) => !SKIP_RE.test(String(c.title || '').trim()))
    .map((c, i) => ({ n: i + 1, title: tidy(c.title) || `Part ${i + 1}`, pieces: chapterPieces(c), aboutAuthor: !!c.aboutAuthor }))
    .filter((c) => c.pieces.some((p) => p.text.length > 1));
}

const words = (pieces) => pieces.reduce((n, p) => n + p.text.split(/\s+/).length, 0);

module.exports = { tidy, sentences, chapterPieces, readableChapters, words };
