// Copy a finished front cover exactly, in any language.
// Gemini gives two pictures: the finished cover (with the words) and the same
// picture with no words. Comparing the two shows where every word is, how big
// it is and its colour. Drawing the book's English words in each of GazBook's
// fonts and comparing their shapes picks the font. The result (a "measured"
// design) puts each language's words in the same places, at the same size,
// in the same font and colour (src/cover.js measuredFront).
//
// The work runs in a hidden page (canvas), see pageHtml(); main process: app/cover-main.js measure().
const path = require('path');
const { pathToFileURL } = require('url');

// @font-face rules for the fonts GazBook offers Gemini (latin letters are enough to compare shapes)
function matchFonts() {
  const { fonts } = require('./cover-design');
  const f = fonts();
  const fams = Object.entries(f.families).filter(([, v]) => !v.extra).map(([k]) => k);
  const css = []; const list = {};
  for (const face of f.faces) {
    if (!fams.includes(face.family)) continue;
    if (face.range && !/U\+20-7E/.test(face.range)) continue; // only the basic latin file
    const file = face.abs || path.join(__dirname, '..', 'fonts', 'cover', face.file);
    css.push(`@font-face{font-family:"${face.family}";font-style:${face.style};font-weight:${face.weight};src:url("${pathToFileURL(file).href}")}`);
    (list[face.family] = list[face.family] || []).push({ weight: face.weight, style: face.style });
  }
  return { css: css.join('\n'), list };
}

function pageHtml() {
  const { css, list } = matchFonts();
  return `<!doctype html><html><head><meta charset="utf-8"><style>${css}</style></head><body>
<script>window.FONTS = ${JSON.stringify(list)};</script>
<script>${PAGE_SCRIPT}</script></body></html>`;
}

// ------------------------------------------------------------------ in the page
const PAGE_SCRIPT = String.raw`
const W = 900; // the pictures are compared at this width
function load(src) { return new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => rej(new Error('That picture could not be opened.')); i.src = src; }); }
function pixels(img, w, h) { // drawn like CSS "cover": fills w x h, centred
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const g = c.getContext('2d');
  const s = Math.max(w / img.naturalWidth, h / img.naturalHeight);
  const dw = img.naturalWidth * s; const dh = img.naturalHeight * s;
  g.drawImage(img, (w - dw) / 2, (h - dh) / 2, dw, dh);
  return g.getImageData(0, 0, w, h).data;
}
function blur(d, w, h) { // 3x3 box blur of RGB, so JPEG noise does not count as words
  const o = new Float32Array(w * h * 3);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) for (let c = 0; c < 3; c++) {
    let s = 0; let n = 0;
    for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) { const xx = x + i; const yy = y + j; if (xx < 0 || yy < 0 || xx >= w || yy >= h) continue; s += d[(yy * w + xx) * 4 + c]; n++; }
    o[(y * w + x) * 3 + c] = s / n;
  }
  return o;
}
const hex = (c) => '#' + c.map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join('');
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
function median(list) { if (!list.length) return [255, 255, 255]; const m = (k) => list.map((p) => p[k]).sort((a, b) => a - b)[list.length >> 1]; return [m(0), m(1), m(2)]; }

// the words drawn in one font, as a mask the size of the box
const cv = document.createElement('canvas'); const cg = cv.getContext('2d', { willReadFrequently: true });
function inkOf(text, font, spacingPx) {
  cg.font = font; cg.letterSpacing = (spacingPx || 0) + 'px';
  const m = cg.measureText(text);
  return { left: m.actualBoundingBoxLeft, right: m.actualBoundingBoxRight, asc: m.actualBoundingBoxAscent, desc: m.actualBoundingBoxDescent, fa: m.fontBoundingBoxAscent, fd: m.fontBoundingBoxDescent };
}
function render(text, font, spacingPx, bw, bh, ink) {
  cv.width = bw; cv.height = bh;
  cg.font = font; cg.letterSpacing = (spacingPx || 0) + 'px'; cg.fillStyle = '#fff'; cg.textBaseline = 'alphabetic';
  const iw = ink.left + ink.right; const ih = ink.asc + ink.desc;
  cg.setTransform(bw / iw, 0, 0, bh / ih, 0, 0);
  cg.fillText(text, ink.left, ink.asc);
  cg.setTransform(1, 0, 0, 1, 0, 0);
  const d = cg.getImageData(0, 0, bw, bh).data; const out = new Uint8Array(bw * bh);
  for (let i = 0; i < out.length; i++) out[i] = d[i * 4 + 3] > 110 ? 1 : 0;
  return out;
}
function grow(a, w, h) { const o = new Uint8Array(a.length); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = y * w + x; o[i] = a[i] || (x > 0 && a[i - 1]) || (x < w - 1 && a[i + 1]) || (y > 0 && a[i - w]) || (y < h - 1 && a[i + w]) ? 1 : 0; } return o; }
// shape likeness with one pixel of give: each drawing's letters must lie on the other's
function iou(a, b, w, h) {
  const ga = grow(a, w, h); const gb = grow(b, w, h);
  let na = 0; let nb = 0; let ia = 0; let ib = 0;
  for (let k = 0; k < a.length; k++) { if (a[k]) { na++; if (gb[k]) ia++; } if (b[k]) { nb++; if (ga[k]) ib++; } }
  return na + nb ? (ia + ib) / (na + nb) : 0;
}

// How well one font draws these lines: the shapes must match and the width must come out right.
function score(lines, family, weight, style, upper) {
  let total = 0; const per = [];
  for (const L of lines) {
    const text = upper ? L.text.toUpperCase() : L.text;
    const font = style + ' ' + weight + ' 100px "' + family + '"';
    const ink0 = inkOf(text, font, 0);
    const h0 = ink0.asc + ink0.desc; if (!h0) return { s: 0 };
    const size = 100 * L.h / h0; // font size (analysis pixels) that gives the measured height
    const w0 = (ink0.left + ink0.right) * size / 100;
    const gaps = Math.max(1, [...text].length - 1);
    let sp = (L.w - w0) / gaps; // letter spacing that gives the measured width
    if (sp < -0.04 * size || sp > 0.45 * size) sp = Math.max(-0.04 * size, Math.min(0.45 * size, sp));
    const ink = inkOf(text, font, sp * 100 / size);
    const r = render(text, font, sp * 100 / size, L.w, L.h, ink);
    const wDiff = Math.abs(((ink.left + ink.right) * size / 100) - L.w) / L.w; // width left over after spacing
    const s = iou(r, L.mask, L.w, L.h) * Math.max(0, 1 - wDiff * 2) * (1 - Math.min(0.25, Math.abs(sp / size)));
    total += s * L.w * L.h; per.push({ size, sp, ink });
  }
  return { s: total / lines.reduce((n, L) => n + L.w * L.h, 0), per };
}
// how slanted the letters are (0 = upright, about 0.2 = italic): the shear that makes the strokes most upright
function slant(lines) {
  let bestK = 0; let bestV = -1;
  for (let k = -0.1; k <= 0.36; k += 0.02) {
    let v = 0;
    for (const L of lines) {
      const col = new Float32Array(L.w + L.h);
      for (let y = 0; y < L.h; y++) for (let x = 0; x < L.w; x++) if (L.mask[y * L.w + x]) col[Math.round(x + k * (y - L.h))+ L.h] += 1;
      for (const c of col) v += c * c;
    }
    if (v > bestV) { bestV = v; bestK = k; }
  }
  return bestK;
}
function bestFont(lines, tryUpper) {
  let best = { s: -1 };
  const italic = slant(lines) >= 0.1;
  for (const [family, faces] of Object.entries(window.FONTS)) for (const f of faces) for (const upper of tryUpper) {
    if ((f.style === 'italic') !== italic) continue; // slanted letters: italic fonts only, and upright: upright only
    const r = score(lines, family, f.weight, f.style, upper);
    if (r.s > best.s) best = { ...r, family, weight: f.weight, style: f.style, upper };
  }
  return best;
}
// the words of a block split over n lines, the split whose widths look most like the picture's
function splits(words, n) {
  if (n === 1) return [[words.join(' ')]];
  const out = [];
  for (let i = 1; i <= words.length - n + 1; i++) for (const rest of splits(words.slice(i), n - 1)) out.push([words.slice(0, i).join(' '), ...rest]);
  return out;
}

window.measureCover = async function (input) {
  const [A, B] = await Promise.all([load(input.ready), load(input.plain)]);
  const H = Math.round(W * A.naturalHeight / A.naturalWidth);
  const fa = pixels(A, W, H); const fb = pixels(B, W, H);
  const ba = blur(fa, W, H); const bb = blur(fb, W, H);
  const diff = new Float32Array(W * H); const mask = new Uint8Array(W * H);
  for (let i = 0; i < W * H; i++) { diff[i] = Math.max(Math.abs(ba[i * 3] - bb[i * 3]), Math.abs(ba[i * 3 + 1] - bb[i * 3 + 1]), Math.abs(ba[i * 3 + 2] - bb[i * 3 + 2])); }
  // how different the two pictures are where there are no words (a redrawn picture differs a little everywhere)
  const sorted = Array.from(diff).sort((a, b) => a - b);
  const T = Math.max(40, sorted[Math.floor(sorted.length * 0.6)] * 3);
  for (let i = 0; i < W * H; i++) mask[i] = diff[i] > T ? 1 : 0;
  // remove specks
  const clean = new Uint8Array(W * H);
  for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) {
    const i = y * W + x; if (!mask[i]) continue;
    let n = 0; for (let j = -1; j <= 1; j++) for (let k = -1; k <= 1; k++) n += mask[i + j * W + k];
    if (n >= 4) clean[i] = 1;
  }
  // lines of words: rows that have word pixels
  const rowN = new Array(H).fill(0);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) rowN[y] += clean[y * W + x];
  const bands = [];
  for (let y = 0; y < H; y++) {
    if (rowN[y] < 2) continue;
    const last = bands[bands.length - 1];
    if (last && y - last.y1 <= 2) last.y1 = y; else bands.push({ y0: y, y1: y });
  }
  const parts = [];
  for (const b of bands) {
    const h = b.y1 - b.y0 + 1;
    let x0 = W; let x1 = -1; let n = 0;
    for (let y = b.y0; y <= b.y1; y++) for (let x = 0; x < W; x++) if (clean[y * W + x]) { n++; if (x < x0) x0 = x; if (x > x1) x1 = x; }
    const w = x1 - x0 + 1;
    if (n < 25 || w < 6) continue; // a speck
    // colours: the middle of the letters, and their edge
    // the letters' colour: the pixels that changed most; their edge: pixels on the border of the changed area
    const all = []; const edge = [];
    for (let y = b.y0; y <= b.y1; y++) for (let x = x0; x <= x1; x++) {
      const i = y * W + x; if (!clean[i]) continue;
      const px = [fa[i * 4], fa[i * 4 + 1], fa[i * 4 + 2]];
      all.push([diff[i], px]);
      if (!(clean[i - 1] && clean[i + 1] && clean[i - W] && clean[i + W])) edge.push(px);
    }
    all.sort((p, q) => q[0] - p[0]);
    const fillC = median(all.slice(0, Math.max(10, Math.round(all.length * 0.3))).map((q) => q[1]));
    const chr = (c) => Math.max(...c) - Math.min(...c);
    const edgeC = median(edge.sort((p, q) => chr(q) - chr(p)).slice(0, Math.max(5, Math.round(edge.length * 0.3)))); // the most coloured edge pixels
    const bgs = [];
    for (let y = b.y0; y <= b.y1; y++) for (let x = x0; x <= x1; x++) { const i = y * W + x; if (clean[i]) bgs.push([fb[i * 4], fb[i * 4 + 1], fb[i * 4 + 2]]); }
    const bgC = median(bgs);
    const part = { y0: b.y0, y1: b.y1, x0, x1, w, h, n, fill: fillC, edge: edgeC, bg: bgC, density: n / (w * h) };
    part.rule = h <= Math.max(4, H * 0.006) && part.density > 0.55 && w > h * 8; // a thin line (decoration)
    // the letters themselves: pixels close to the letters' colour (not their glow, shadow or outline)
    const near = Math.max(45, dist(fillC, bgC) * 0.45);
    part.mask = new Uint8Array(w * h);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const i = (b.y0 + y) * W + x0 + x;
      part.mask[y * w + x] = clean[i] && dist([fa[i * 4], fa[i * 4 + 1], fa[i * 4 + 2]], fillC) < near ? 1 : 0;
    }
    // the ring just outside the letters: an outline shows here
    const ring = [];
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      if (part.mask[y * w + x]) continue;
      let by = false;
      for (let j = -2; j <= 2 && !by; j++) for (let k = -2; k <= 2; k++) { const yy = y + j; const xx = x + k; if (yy >= 0 && xx >= 0 && yy < h && xx < w && part.mask[yy * w + xx]) { by = true; break; } }
      if (by) { const i = (b.y0 + y) * W + x0 + x; ring.push([fa[i * 4], fa[i * 4 + 1], fa[i * 4 + 2]]); }
    }
    if (ring.length > 20) part.edge = median(ring.sort((p, q) => chr(q) - chr(p)).slice(0, Math.round(ring.length / 3)));
    parts.push(part);
  }
  if (!parts.some((p) => !p.rule)) return null;
  // lines of the same size close together make one block (a title over 3 lines)
  const blocks = [];
  for (const p of parts.filter((q) => !q.rule)) {
    const last = blocks[blocks.length - 1]; const prev = last && last.lines[last.lines.length - 1];
    if (prev && Math.abs(p.h - prev.h) / Math.max(p.h, prev.h) < 0.3 && p.y0 - prev.y1 < prev.h * 0.9) last.lines.push(p);
    else blocks.push({ lines: [p] });
  }
  for (const b of blocks) { b.hMax = Math.max(...b.lines.map((l) => l.h)); b.y0 = b.lines[0].y0; b.y1 = b.lines[b.lines.length - 1].y1; }
  // which block is which: the biggest letters are the title; the author's name is short and on its own line
  const t = input.texts;
  const words = (s) => String(s || '').trim().split(/\s+/).filter(Boolean);
  const remaining = [...blocks];
  const take = (b) => remaining.splice(remaining.indexOf(b), 1)[0];
  const title = take(remaining.slice().sort((a, b) => b.hMax - a.hMax)[0]);
  const out = { w: W, h: H, aspect: A.naturalWidth / A.naturalHeight, elements: {}, rules: [] };
  const describe = (name, block, text) => {
    if (!block) return null;
    const ws = words(text);
    const n = Math.min(block.lines.length, ws.length);
    const lines = block.lines.slice(0, n);
    // the split of the words over the lines whose widths fit best (measured in a plain font first)
    let options = splits(ws, n);
    if (options.length > 60) options = options.slice(0, 60);
    const est = (s) => { const k = inkOf(s, '600 100px "Montserrat"', 0); return (k.left + k.right) / (k.asc + k.desc); };
    const pick = options.map((o) => ({ o, e: o.reduce((e, s, i) => e + Math.abs(Math.log(est(s.toUpperCase()) / (lines[i].w / lines[i].h))), 0) })).sort((a, b) => a.e - b.e).slice(0, 3);
    const upperFirst = /[A-Z]/.test(text) && text === text.toUpperCase();
    let best = { s: -1 };
    for (const p of pick) {
      const L = lines.map((l, i) => ({ text: p.o[i], w: l.w, h: l.h, mask: l.mask }));
      // capitals? small letters reach below the line (g, p) and the line heights differ; try both
      const r = bestFont(L, upperFirst ? [true] : [true, false]);
      if (r.s > best.s) best = { ...r, split: p.o };
    }
    const first = lines[0]; const lastL = lines[lines.length - 1];
    const size = best.per ? best.per.reduce((s, q) => s + q.size, 0) / best.per.length : first.h * 1.4;
    const sp = best.per ? best.per.reduce((s, q) => s + q.sp, 0) / best.per.length : 0;
    const ink = best.per ? best.per[0].ink : null;
    const gap = lines.length > 1 ? (lastL.y0 - first.y0) / (lines.length - 1) : size * 1.15; // line to line
    const cx = lines.reduce((s, l) => s + (l.x0 + l.x1) / 2, 0) / lines.length;
    const left = Math.min(...lines.map((l) => l.x0)); const right = Math.max(...lines.map((l) => l.x1));
    const align = lines.length > 1 && Math.max(...lines.map((l) => Math.abs(l.x0 - left))) < 3 && Math.max(...lines.map((l) => Math.abs((l.x0 + l.x1) / 2 - cx))) > 6 ? 'left'
      : Math.abs(cx - W / 2) < W * 0.06 ? 'center' : (cx < W / 2 ? 'left' : 'right');
    const fill = median(lines.map((l) => l.fill)); const edge = median(lines.map((l) => l.edge));
    // an outline: the letters' edge has a colour of its own (not just the letters fading into the picture)
    const bg = median(lines.map((l) => l.bg));
    const chroma = (c) => Math.max(...c) - Math.min(...c);
    const mid = [0, 1, 2].map((k) => (fill[k] + bg[k]) / 2);
    const outline = chroma(edge) - Math.max(chroma(fill), chroma(bg)) > 40 && dist(edge, fill) > 60 && dist(edge, mid) > 30 ? hex(edge) : '';
    return { s: best.s, el: {
      font: best.family, weight: best.weight, style: best.style, case: best.upper ? 'upper' : 'normal', fit: Math.round(best.s * 100) / 100,
      colour: hex(fill), outline, // fractions of the picture's width / height
      size: size / W, spacing: sp / size, lineGap: gap / size,
      top: first.y0 / H, bottom: lastL.y1 / H, inkTop: ink ? ink.asc / 100 : 0.72, // ink above the baseline, per 1 of font size
      fa: ink ? ink.fa / 100 : 0.9, fd: ink ? ink.fd / 100 : 0.25,
      cx: cx / W, left: left / W, right: right / W, width: (right - left) / W, align, lines: lines.length, split: best.split,
    } };
  };
  const put = (name, r) => { if (r) out.elements[name] = r.el; };
  put('title', describe('title', title, t.title));
  // the author's name and the subtitle: each goes to the block its words fit best
  const tryAll = (name, text) => {
    if (!text || !remaining.length) return;
    let best = null;
    for (const b of remaining.slice(0, 4)) { const r = describe(name, b, text); if (r && (!best || r.s > best.r.s)) best = { r, b }; }
    if (best) { take(best.b); put(name, best.r); }
  };
  tryAll('author', t.author);
  tryAll('subtitle', t.subtitle);
  for (const p of parts.filter((q) => q.rule)) out.rules.push({ top: p.y0 / H, height: p.h / H, left: p.x0 / W, width: p.w / W, colour: hex(p.fill) });
  return out;
};
`;

module.exports = { pageHtml, PAGE_SCRIPT };
