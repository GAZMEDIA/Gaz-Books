// Safe titles in every language.
//
// A title is a few words with no sentence around it, so a small translator
// often guesses wrong, and sometimes rudely ("A King in the Baggage!" once
// came out in Italian as "Un re nel culo!"). Titles are on the cover and the
// store page, so each one is:
//   1. translated by Google's free translator when there is internet (it knows
//      idioms far better), otherwise by the on-computer one;
//   2. never allowed to contain a rude word;
//   3. translated back into the book's language and compared with the
//      original, so a wrong meaning is caught and shown to the author.
// The author sees every title with what it means in English and can type
// their own before the books are finished.
//
// The whole translated book is also searched for rude words, and every hit is
// listed in "Check these translations.txt" in that language's folder.

// Whole words (lower case). A word ending in * matches any ending.
const RUDE = {
  en: 'ass arse arsehole asshole shit shitty fuck* bitch* bastard* crap cunt dick piss* wank* bollocks',
  it: 'culo culi cazzo cazzi cazzat* merda merde stronz* puttan* figa coglion* fott* incul* vaffanculo minchia scopare sborr*',
  pt: 'cu porra caralho merda merdas foda* fode* foder* fodido puta putas buceta bosta cacete piroca porcaria porcarias babaca viado cuzão',
  es: 'culo culos mierda joder jodid* coño puta putas polla carajo cabrón cabrones gilipollas follar pendej* chingar chingad*',
  fr: 'merde putain pute cul con conne connard* connasse salope bite foutre chier enculé* nique niquer bordel couille*',
  de: 'scheiße scheisse scheiß* arsch* fick* hure* fotze kacke wichs* titten miststück verpiss*',
  nl: 'kut lul shit klootzak hoer hoeren neuk* kak reet pik tering godverdomme kloot* sukkel trut',
  da: 'lort fanden pis* kusse pik røv',
  sv: 'skit fan kuk fitta hora knulla röv',
  no: 'dritt faen kuk fitte hore knulle ræv',
  pl: 'kurwa chuj pierdol* jebać jebany dupa gówno',
};
const rudeCache = {};
function rudeList(lang) {
  const code = String(lang || '').toLowerCase().split(/[-_]/)[0];
  if (!rudeCache[code]) {
    rudeCache[code] = `${RUDE[code] || ''} ${RUDE.en}`.trim().split(/\s+/).map((w) => (w.endsWith('*')
      ? new RegExp(`(^|[^\\p{L}])(${w.slice(0, -1)}\\p{L}*)`, 'iu')
      : new RegExp(`(^|[^\\p{L}])(${w})(?![\\p{L}])`, 'iu')));
  }
  return rudeCache[code];
}

// The first rude word in the text, or ''.
function rudeWord(text, lang) {
  for (const re of rudeList(lang)) { const m = re.exec(String(text || '')); if (m) return m[2]; }
  return '';
}

// ---------------------------------------------------------------- same meaning?

const STOP = new Set(('a an the of in on at to for and or but with from by as is are be was were will shall '
  + 'my your his her its our their this that these those it i you he she we they me us them not no '
  + 'into out up over under than then so do does did has have had can may must one').split(' '));
const stem = (w) => w.replace(/(ings?|edly|ed|es|s|ly|ness|ment)$/, '').slice(0, 6);
const words = (t) => String(t || '').toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '')
  .split(/[^\p{L}\p{N}]+/u).filter((w) => w && !STOP.has(w)).map(stem);
// A few words that mean the same in titles (back-translations often pick the other one).
const SAME = [['baggag', 'luggag', 'suitcas', 'bag'], ['beginn', 'start', 'fresh'], ['bargain', 'negoti', 'deal'],
  ['stretch', 'reach', 'extend'], ['becom', 'turn', 'grow'], ['littl', 'small', 'least', 'smalle'], ['wisdom', 'wise'],
  ['walk', 'journe', 'path'], ['strateg', 'tactic'], ['uncomm', 'unusua', 'extrao', 'rare'], ['lifest', 'life'], ['signat', 'mark']];
const canon = (w) => { const g = SAME.find((s) => s.some((x) => w.startsWith(x) || x.startsWith(w))); return g ? g[0] : w; };

// How much of the original's meaning came back (0 to 1). Titles with no
// content words (e.g. "I Am") count as a match.
function sameMeaning(original, back) {
  const a = [...new Set(words(original).map(canon))];
  if (!a.length) return 1;
  const b = new Set(words(back).map(canon));
  return a.filter((w) => b.has(w)).length / a.length;
}

// ---------------------------------------------------------------- Google, for titles only

// Google's free translator answers on a few addresses. If one is busy (it
// says "too many requests" when a lot was translated from one computer), the
// next is tried at once, then all of them again after a short wait.
const WAYS = [
  async (q, sl, tl) => { // the one Google's own pages use
    const r = await fetch(`https://translate.googleapis.com/translate_a/single?client=gtx&dt=t&sl=${sl}&tl=${tl}`, {
      method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8' }, body: new URLSearchParams({ q }).toString() });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    return ((await r.json())[0] || []).map((x) => x[0] || '').join('');
  },
  ...['gtx', 'dict-chrome-ex'].map((client) => async (q, sl, tl) => { // the ones browser add-ons use
    const r = await fetch(`https://translate.googleapis.com/translate_a/t?client=${client}&sl=${sl}&tl=${tl}&q=${encodeURIComponent(q)}`);
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    const j = await r.json();
    const v = Array.isArray(j) ? j[0] : j;
    return Array.isArray(v) ? String(v[0] || '') : String(v || '');
  }),
];
const pause = (ms) => new Promise((res) => setTimeout(res, ms));
async function googleOne(q, tl, sl, ways = WAYS) {
  let last;
  for (let round = 0; round < 3; round++) {
    for (const way of ways) {
      try { const out = (await way(q, sl || 'auto', tl)).trim(); if (out) return out; } catch (e) { last = e; }
    }
    await pause(1500 * (round + 1));
  }
  throw new Error(`Google's translator did not answer (${last ? last.message : 'no reply'})`);
}
// Titles one by one (they are short, and one bad answer can't spoil the others).
async function googleTitles(texts, tl, sl) {
  const out = [];
  for (const t of texts) { out.push(await googleOne(t, tl, sl)); await pause(150); }
  return out;
}

// ---------------------------------------------------------------- translate titles

// strings: titles (plain text). Returns [{ text, back, problem }] in the same order.
//   problem: '' (fine), 'rude', 'meaning', 'unchecked'
// t: { online(texts, target, source) → texts, offline(texts, source, target) → texts, target, source }
async function checkedTitles(strings, t) {
  const src = t.source || 'en';
  const list = strings.map((s) => String(s || '').trim());
  const idx = list.map((s, i) => (s ? i : -1)).filter((i) => i >= 0);
  const out = list.map(() => ({ text: '', back: '', problem: '' }));
  if (!idx.length) return out;
  const todo = idx.map((i) => list[i]);
  const tryIt = async (fn) => { try { const r = await fn(); return Array.isArray(r) && r.length === todo.length ? r.map((x) => String(x || '').trim()) : null; } catch { return null; } };
  const google = t.online ? await tryIt(() => t.online(todo, t.target, src)) : null;
  const local = t.offline ? await tryIt(() => t.offline(todo, src, t.target)) : null;
  // back into the book's language, to see what each one really says
  const backOf = async (texts) => (t.online && texts ? tryIt(() => t.online(texts, src, t.target)) : null);
  const gBack = await backOf(google);
  let lBack = null;
  idx.forEach((i, k) => {
    const orig = todo[k];
    const cands = [];
    if (google && google[k]) cands.push({ text: google[k], back: gBack ? gBack[k] : '' });
    if (local && local[k]) cands.push({ text: local[k], back: null, local: true });
    out[i] = { text: orig, back: orig, problem: 'rude', cands, orig };
  });
  // the on-computer ones are checked too, but only where Google's answer wasn't good
  const needLocal = idx.filter((i) => !out[i].cands.some((c) => c.back && !rudeWord(c.text, t.target) && sameMeaning(out[i].orig, c.back) >= 0.6));
  if (needLocal.length && local) {
    lBack = await backOf(needLocal.map((i) => out[i].cands.find((c) => c.local)?.text || out[i].orig));
    needLocal.forEach((i, k) => { const c = out[i].cands.find((x) => x.local); if (c && lBack) c.back = lBack[k]; });
  }
  for (const i of idx) {
    const { cands, orig } = out[i];
    const clean = cands.filter((c) => !rudeWord(c.text, t.target) && !rudeWord(c.back || '', src));
    const good = clean.find((c) => c.back && sameMeaning(orig, c.back) >= 0.6);
    if (good) out[i] = { text: good.text, back: good.back, problem: '' };
    else if (clean.length) out[i] = { text: clean[0].text, back: clean[0].back || '', problem: clean[0].back ? 'meaning' : 'unchecked' };
    else out[i] = { text: orig, back: orig, problem: cands.length ? 'rude' : 'unchecked' }; // nothing safe: the original title stays
  }
  return out;
}

// What the author is told about one title.
function problemText(p, lang) {
  if (p === 'rude') return `The ${lang} translation had a rude word, so the original title was kept. Please type the right ${lang} title.`;
  if (p === 'meaning') return `The ${lang} translation may not mean the same. Please check it.`;
  if (p === 'unchecked') return 'Google\'s translator did not answer, so this title could not be double-checked. Press "Check the titles again", or check it yourself.';
  return '';
}

// ---------------------------------------------------------------- the whole book

// Paragraphs of the translated book that hold a rude word the original doesn't.
// orig/tr: books (same shape); returns [{ chapter, original, translated, word }]
function rudeLines(orig, tr, lang, source = 'en') {
  const { plain } = require('./read');
  const hits = [];
  const chs = tr.chapters || [];
  chs.forEach((ch, c) => {
    const och = (orig.chapters || [])[c] || { blocks: [] };
    const check = (o, t) => {
      const w = rudeWord(t, lang);
      if (w && !rudeWord(o, source)) hits.push({ chapter: ch.title || `Chapter ${c + 1}`, original: o, translated: t, word: w });
    };
    check(och.title || '', ch.title || '');
    (ch.blocks || []).forEach((b, k) => {
      if (!b.runs) return;
      const ob = (och.blocks || [])[k];
      check(ob && ob.runs ? plain(ob.runs) : '', plain(b.runs));
    });
  });
  return hits;
}

// The "Check these translations.txt" file: '' when there is nothing to check.
function checkFile({ language, titles = [], lines = [] }) {
  const bad = titles.filter((x) => x.problem);
  if (!bad.length && !lines.length) return '';
  const out = [`Check these ${language} translations before you publish`, ''];
  if (bad.length) {
    out.push('TITLES');
    for (const x of bad) out.push(`${x.what}: ${x.text}`, `  Original: ${x.original}`, `  Means: ${x.back || '(could not check)'}`, `  ${problemText(x.problem, language)}`, '');
  }
  if (lines.length) {
    out.push('RUDE WORDS IN THE TEXT', 'These lines have a rude word that is not in your original. Ask a speaker of the language to check them.', '');
    for (const h of lines) out.push(`${h.chapter}: "${h.word}"`, `  ${h.translated}`, `  Original: ${h.original}`, '');
  }
  return `${out.join('\n').trim()}\n`;
}

module.exports = { googleTitles, googleOne, WAYS, rudeWord, sameMeaning, checkedTitles, problemText, rudeLines, checkFile, RUDE };
