// One click: a manuscript in, every chosen language out, in one folder and
// one zip. For each language: paperback PDF, Kindle EPUB, Word file, Kindle
// cover JPG, paperback cover PDF, Amazon listing and an upload guide. Plus
// the cover-picture prompt for Gemini. All on this computer, no keys.
//
// Translations run one language after another on every core, and each
// language is formatted while the next one translates.
const fs = require('fs');
const path = require('path');
const JSZip = require('jszip');
const { buildAll, safeName, authorChapter, ABOUT_AUTHOR_RE } = require('./engine');
const { translateBook, translateStrings, runsToHtml, htmlToRuns } = require('./translate');
const { plain } = require('./read');
const titleCheck = require('./title-check');
const { kdpLanguage } = require('./kdp-languages');
const kit = require('./kit-offline');
const { writeGooglePlay } = require('./googleplay');
const { writeKobo } = require('./kobo');
const ideas = require('./book-ideas');
const coverDesign = require('./cover-design');
const { suggestGenres } = require('./genres');
const mk = require('./marketing-kit');

// Titles go through Google's free translator when there is internet (far better
// with idioms than the small on-computer one), then are checked: see src/title-check.js.
const online = () => !process.env.GAZBOOK_NO_ONLINE;
const asHtml = (list) => list.map((t) => runsToHtml([{ text: t }]));
const asText = (list) => list.map((h) => plain(htmlToRuns(h)));
function titleTools(target, source, deps) {
  return {
    target, source,
    online: deps.online || (online() ? titleCheck.googleTitles : null),
    offline: deps.offline ? async (texts, src, tgt) => asText(await deps.offline(asHtml(texts), src, tgt)) : null,
  };
}

// Translates the book's title, subtitle and chapter titles safely, puts them in
// the translated book b, and returns what was checked (for the author).
async function safeTitles(book, b, code, source, deps) {
  const what = []; const list = [];
  if (book.title) { what.push(['Title', (v) => { b.title = v; }]); list.push(book.title); }
  if (book.subtitle) { what.push(['Subtitle', (v) => { b.subtitle = v; }]); list.push(book.subtitle); }
  book.chapters.forEach((ch, i) => { if (ch.title && b.chapters[i]) { what.push([`Chapter title`, (v) => { b.chapters[i].title = v; }]); list.push(ch.title); } });
  // the book's title and subtitle are checked with Google; chapter titles (there can be dozens) are only kept
  // free of rude words, so Google isn't asked too often and stays willing to answer for the book titles
  const main = what.filter((w) => w[0] !== 'Chapter title').length;
  const tools = titleTools(code, source, deps);
  const got = [...await titleCheck.checkedTitles(list.slice(0, main), tools),
    ...await titleCheck.checkedTitles(list.slice(main), { ...tools, online: null })].map((g, k) => (k >= main && g.problem === 'unchecked' ? { ...g, problem: '' } : g));
  return got.map((g, k) => { what[k][1](g.text); return { what: what[k][0], original: list[k], text: g.text, back: g.back, problem: g.problem }; });
}

// The first two or three sentences (about 55 words): the bio on the back cover.
function shortBio(text) {
  const s = String(text || '').replace(/\s+/g, ' ').trim().split(/(?<=[.!?])\s+/);
  let out = '';
  for (const x of s) {
    if (out && (out + x).split(' ').length > 55) break;
    out = out ? `${out} ${x}` : x;
  }
  return out;
}

const LOOKS = { // built-in cover colours by kind of book (used until the author adds a picture)
  faith: { bg: '#14254a', ink: '#f5e7c4', style: 'elegant' },
  romance: { bg: '#5a1f35', ink: '#ffe9ef', style: 'classic' },
  thriller: { bg: '#0d1117', ink: '#f2f2f2', style: 'modern' },
  fantasy: { bg: '#1f1640', ink: '#f3e6ff', style: 'classic' },
  business: { bg: '#0f2f4f', ink: '#ffffff', style: 'modern' },
  selfhelp: { bg: '#e8572a', ink: '#ffffff', style: 'modern' },
  children: { bg: '#2c7fb8', ink: '#ffffff', style: 'classic' },
  memoir: { bg: '#3b2f2a', ink: '#f6ecdf', style: 'elegant' },
  health: { bg: '#1f5e45', ink: '#ffffff', style: 'modern' },
  fiction: { bg: '#22313f', ink: '#fdf6e3', style: 'classic' },
};

// opts: { languages: ['en', 'fr', ...], source: 'en', trim, title, subtitle, author,
//         aboutAuthor: { text, photo, photoGrey }, aboutBook, folder,
//         cover: { image, bg, ink, style } (optional picture for the covers),
//         kit: the author's own marketing kit (src/marketing-kit.js readKit): every
//              part in it is used exactly as written; GazBook makes only the missing parts }
// deps: { offline(texts, src, tgt, onPart) -> html[]  (the on-computer translator),
//         renderCover(spec) -> { pdf, kindle } (optional; the app draws covers),
//         need(feature) (licence checks) }
async function makeEverything(book0, opts, deps, onProgress = () => {}) {
  const t0 = Date.now();
  const source = opts.source || 'en';
  const langs = [...new Set(opts.languages && opts.languages.length ? opts.languages : [source])];
  const book = JSON.parse(JSON.stringify(book0));
  if (opts.title) book.title = opts.title;
  if (opts.subtitle !== undefined) book.subtitle = opts.subtitle;
  if (opts.author) book.author = opts.author;
  const mkit = opts.kit || null;
  if (mkit && !opts.title && mkit.title) book.title = mkit.title;
  if (mkit && opts.subtitle === undefined && mkit.subtitle) book.subtitle = mkit.subtitle;
  let a = opts.aboutAuthor || {};
  if (mkit && mkit.bio && !a.text) a = { ...a, text: mkit.bio };
  if (a.text || a.photo) {
    book.chapters = book.chapters.filter((c) => !ABOUT_AUTHOR_RE.test(c.title || ''));
    book.chapters.push(authorChapter(a));
  }

  // the marketing words, worked out once from the original
  const genre = kit.detectGenre(book);
  // (from the author's marketing kit when they gave one: those parts exactly as written)
  const fullDesc = mkit && mkit.description ? mkit.description : kit.description(book, opts.aboutBook, genre);
  // the author's keywords exactly as written, one per box, in their order (none merged or changed)
  const asGiven = (keys) => ({ boxes: keys.slice(0, 7), extra: keys.slice(7) });
  const packed = mkit && mkit.keywords.length ? asGiven(mkit.keywords) : { boxes: kit.keywords(book, genre), extra: [] };
  const words = {
    desc: mkit && mkit.description ? mk.backBlurb(fullDesc) : fullDesc, // the back cover
    amazonDesc: fullDesc, // the Amazon listing
    keys: packed.boxes,
    extraKeys: packed.extra,
    quote: opts.tagline || (mkit && mkit.tagline) || '', // empty unless the author gives one (a line from the book is offered as a suggestion)
    bio: a.text || '',
    shortBio: shortBio(a.text),
  };
  const categories = mkit && mkit.categories.length ? mkit.categories : kit.GENRES[genre].categories;
  const kitKeys = mkit && mkit.keywords.length ? mkit.keywords : null;
  // the cover design request and the "words" request, both built from this book
  const g = kit.GENRES[genre];
  const designRequest = coverDesign.designRequest(book, { genre: g.name, mood: g.mood, look: g.look, images: ideas.findImages(book, 3),
    themes: ideas.themes(book, 5), trim: opts.trim || '6x9', cyrillic: langs.includes('uk') });
  // the author's own cover prompt, word for word, when the kit has one
  const prompt = mkit && mkit.coverPrompt ? mkit.coverPrompt : designRequest;
  // what "Copy my cover prompt" copies: the kit's prompt as written + GazBook's request for the design card
  const kitPromptFull = mkit && mkit.coverPrompt ? `${mkit.coverPrompt.trim()}\n\n${coverDesign.cardAddOn({ cyrillic: langs.includes('uk') })}` : '';
  const intro = kit.descriptionDraft(book, '', genre).split('\n\n').find((p) => p.split(' ').length > 15) || '';
  const wordsPrompt = ideas.wordsPrompt(book, genre, kit.GENRES[genre], { introExcerpt: intro.split(/\s+/).slice(0, 60).join(' ') });
  const look = { ...LOOKS[genre], ...(opts.cover || {}) };

  const folder = opts.folder;
  fs.mkdirSync(folder, { recursive: true });
  const promptFile = path.join(folder, 'Cover design request (paste into Gemini).txt');
  fs.writeFileSync(promptFile, `${designRequest}\n`);
  if (mkit && mkit.coverPrompt) fs.writeFileSync(path.join(folder, 'Cover prompt (from your marketing kit).txt'), `${mkit.coverPrompt}\n`);
  fs.writeFileSync(path.join(folder, 'Back cover words request (paste into Gemini).txt'), `${wordsPrompt}\n`);

  // translations: started one after another, each queued whole on the translator
  const tr = (target) => ({ engine: 'offline', target, language: (kdpLanguage(target) || {}).name || target, source, offline: deps.offline });
  // short words (descriptions, keywords, kit lines): the on-computer translator. Google's free
  // translator is kept for the titles: it refuses when one computer sends it too much.
  const trS = tr;
  const total = langs.length;
  const share = {};
  const report = (code, step, p) => {
    share[code] = p;
    const all = langs.reduce((n, c) => n + (share[c] || 0), 0) / total;
    onProgress({ step, p: all, seconds: (Date.now() - t0) / 1000 });
  };
  let chain = Promise.resolve();
  const translated = langs.map((code) => {
    if (code === source) return Promise.resolve({ book: { ...book, lang: source }, words });
    const job = chain.then(async () => {
      const name = (kdpLanguage(code) || {}).name || code;
      const b = await translateBook(book, tr(code), (p) => report(code, `Translating into ${name}`, p * 0.85));
      report(code, `Checking the ${name} titles`, 0.86);
      const titles = await safeTitles(book, b, code, source, deps);
      const rude = titleCheck.rudeLines(book, b, code, source);
      const allKeys = kitKeys || words.keys;
      const list = [words.desc, words.amazonDesc, allKeys.join('\n'), words.quote, words.bio, words.shortBio, (opts.backStyle && opts.backStyle.headingText) || 'About the author'];
      const [desc, amazonDesc, keys, quote, bio, sbio, heading] = await translateStrings(list, trS(code));
      const tk = keys.split('\n').map((k) => k.trim()).filter(Boolean);
      const p = kitKeys ? asGiven(tk) : { boxes: tk, extra: [] }; // the author's keywords, translated one by one, same order
      return { book: b, titles, rude, words: { desc, amazonDesc, keys: p.boxes, extraKeys: p.extra, quote, bio, shortBio: sbio, heading } };
    });
    chain = job.catch(() => {});
    return job;
  });

  // each language is formatted as soon as its translation is ready
  const editions = [];
  const notes = [];
  for (const [i, code] of langs.entries()) {
    const lang = kdpLanguage(code) || { code, name: code, print: true, kdpPrint: true };
    const { book: b, words: w, titles = [], rude = [] } = await translated[i];
    report(code, `Making the ${lang.name} books`, 0.9);
    const res = await buildAll(b, { trim: opts.trim || '6x9', lang: code, dropCaps: opts.dropCaps });
    const dir = path.join(folder, safeName(`${lang.name}`));
    fs.mkdirSync(dir, { recursive: true });
    const base = safeName(res.book.title);
    const files = [];
    const save = (name, buf) => { const p = path.join(dir, name); fs.writeFileSync(p, buf); files.push(p); return p; };
    for (const f of res.files) save(f.name.replace(/ \(\w+\)/, ''), f.buffer);
    const pdfMade = res.files.some((f) => f.kind === 'pdf');
    if (!pdfMade && lang.print) notes.push(`${lang.name}: no paperback PDF (${res.notes.join(' ')})`);
    const coverSpec = {
      trim: opts.trim || '6x9', pages: res.pageCount, paper: 'white', title: res.book.title, subtitle: res.book.subtitle || '',
      author: res.book.author || '', tagline: w.quote, blurb: w.desc.replace(/\n?Inside this book:[\s\S]*$/, '').trim() || w.desc,
      bio: w.shortBio, authorPhoto: a.photo || '', imageMode: 'front', ...look,
      back: { ...(opts.backStyle || {}) }, // the back cover's look (src/cover.js BACK_TEMPLATES)
      bioHeading: w.heading || (opts.backStyle && opts.backStyle.headingText) || '',
    };
    save(`${base} - Amazon listing.txt`, kit.listingText({ lang, title: res.book.title, subtitle: res.book.subtitle, author: res.book.author, desc: w.amazonDesc, keys: w.keys, extraKeys: w.extraKeys, categories, bio: w.bio, pages: res.pageCount, printMade: pdfMade, fromKit: !!mkit }));
    // the author's own marketing kit, as it came (translated line by line for other languages)
    if (mkit) {
      const translate = code === source ? null : (list) => translateStrings(list, trS(code));
      files.push(...await mk.writeKitFiles(mkit, dir, { language: lang.name, translate, plainOnly: !lang.print }));
    }
    // titles that may be wrong, and rude words in the text: listed for the author
    const check = titleCheck.checkFile({ language: lang.name, titles, lines: rude });
    if (check) save('Check these translations.txt', check);
    for (const x of titles.filter((t) => t.problem && t.what !== 'Chapter title')) notes.push(`${lang.name} ${x.what.toLowerCase()} "${x.text}": ${titleCheck.problemText(x.problem, lang.name)}`);
    const badChapters = titles.filter((t) => t.problem && t.what === 'Chapter title').length;
    if (badChapters || rude.length) notes.push(`${lang.name}: please check ${[badChapters && `${badChapters} chapter title${badChapters > 1 ? 's' : ''}`, rude.length && `${rude.length} line${rude.length > 1 ? 's' : ''} with a rude word`].filter(Boolean).join(' and ')} (see "Check these translations.txt" in the ${lang.name} folder).`);
    save('How to upload to Amazon.txt', kit.uploadGuide({ lang, trim: opts.trim || '6x9', pages: res.pageCount, printMade: pdfMade, aiCover: !!(opts.cover && opts.cover.image) }));
    const ed = { code, name: lang.name, dir, base, pages: res.pageCount, printMade: pdfMade, coverSpec, files,
      title: res.book.title, subtitle: res.book.subtitle || '', author: res.book.author || '', words: w, book: b, lang,
      titleCheck: titles.filter((t) => t.what !== 'Chapter title') };
    if (deps.renderCover) await drawCovers(ed, deps.renderCover);
    editions.push(ed);
    report(code, `${lang.name} ready`, 1);
  }
  // the zip and the Google Play folder are made by finish(), after "Check before printing"
  return { folder, zipPath: path.join(folder, `${safeName(book.title)}.zip`), editions, genre, isbns: opts.isbns || {}, prompt, kitPromptFull, designRequest, wordsPrompt, promptFile, notes, genres: suggestGenres(book, genre),
    trim: opts.trim || '6x9', source, aboutAuthor: a, suggestion: kit.pullQuote(book), seconds: (Date.now() - t0) / 1000,
    categories, fromKit: !!mkit, kitFound: mkit ? mk.found(mkit) : null, series: (mkit && mkit.series) || '' };
}

// The last stage: every language ready for Google Play and Kobo too, and everything in one zip.
async function finish(res) {
  writeGooglePlay(res.folder, res.editions, { genre: res.genre, genres: res.genres, isbns: res.isbns });
  writeKobo(res.folder, res.editions, { isbns: res.isbns, categories: res.fromKit ? res.categories : [], genres: res.genres, series: res.series, fromKit: res.fromKit });
  fs.rmSync(res.zipPath, { force: true });
  res.zipPath = await zipAll(res.folder, path.basename(res.zipPath, '.zip'));
  res.finished = true;
  return res;
}

// What is still empty on the back cover, in plain words.
function blanks(res) {
  const b = backCover(res);
  const out = [];
  if (!b.desc) out.push('The book description is empty (it goes on the back cover and on Amazon).');
  if (!b.bio) out.push('"About the author" is empty (back cover and the last page of the book).');
  if (!b.photo) out.push('There is no author photo.');
  if (!b.tagline) out.push('The line at the top of the back cover is empty (you can leave this one out).');
  return out;
}

const blurbOf = (desc) => String(desc || '').replace(/\n?Inside this book:[\s\S]*$/, '').trim() || String(desc || '');

// What the back cover says now (in the original language), for the "Check your back cover" editor.
function backCover(res) {
  const e = res.editions.find((x) => x.code === res.source) || res.editions[0];
  return { title: e.title, subtitle: e.subtitle, author: e.author,
    tagline: e.words.quote, desc: blurbOf(e.words.desc), bio: e.words.bio, photo: res.aboutAuthor.photo || '', suggestion: res.suggestion || '',
    style: { ...((e.coverSpec && e.coverSpec.back) || {}) } };
}

// The author changed the back cover: translate the new words for every language,
// redo each book's About the Author page, and redraw every cover.
// vals: { title, subtitle, author, tagline, desc, bio, photo, photoGrey }
async function updateBack(res, vals, deps, onProgress = () => {}) {
  res.aboutAuthor = { text: vals.bio || '', photo: vals.photo || '', photoGrey: vals.photoGrey || vals.photo || '' };
  const src = res.editions.find((x) => x.code === res.source) || res.editions[0];
  const title = vals.title || src.title;
  const subtitle = vals.subtitle !== undefined ? vals.subtitle : src.subtitle;
  const author = vals.author || src.author;
  const namesChanged = title !== src.title || subtitle !== src.subtitle;
  // the back cover's look, the same in every language; its "About the author" heading is translated
  const style = vals.style ? { ...vals.style } : null;
  const heading = (style && style.headingText) || 'About the author';
  const list = [vals.desc || '', vals.tagline || '', vals.bio || '', shortBio(vals.bio), heading];
  let n = 0;
  for (const ed of res.editions) {
    onProgress({ step: `Updating ${ed.name}`, p: n++ / res.editions.length });
    const tr = { engine: 'offline', target: ed.code, language: ed.name, source: res.source, offline: deps.offline };
    const own = ed.code === res.source;
    const [desc, quote, bio, sbio, head] = own || !list.some(Boolean) ? list : await translateStrings(list, tr);
    Object.assign(ed.words, { desc, quote, bio, shortBio: sbio });
    if (!res.fromKit) ed.words.amazonDesc = desc; // a kit's Amazon description stays exactly as the author wrote it
    // the cover words: the author's name is the same everywhere; title and subtitle are translated
    if (own) Object.assign(ed, { title, subtitle });
    else if (namesChanged) {
      const [t, st] = await titleCheck.checkedTitles([title, subtitle || ''], titleTools(ed.code, res.source, deps));
      Object.assign(ed, { title: t.text || title, subtitle: st.text });
      ed.titleCheck = [{ what: 'Title', original: title, ...t }, ...(subtitle ? [{ what: 'Subtitle', original: subtitle, ...st }] : [])];
    }
    ed.author = author;
    Object.assign(ed.book, { title: ed.title, subtitle: ed.subtitle, author });
    const newBase = safeName(ed.title);
    if (newBase !== ed.base) { // new title: the files get the new name
      ed.files = ed.files.map((f) => {
        const name = path.basename(f);
        if (!name.startsWith(`${ed.base} - `)) return f;
        const to = path.join(ed.dir, newBase + name.slice(ed.base.length));
        if (fs.existsSync(f)) fs.renameSync(f, to);
        return to;
      });
      ed.base = newBase;
    }
    // the About the Author page inside the books
    const b = ed.book;
    b.chapters = b.chapters.filter((c) => !c.aboutAuthor);
    if (bio || vals.photo) b.chapters.push(authorChapter({ text: bio, photo: vals.photo, photoGrey: vals.photoGrey }));
    const built = await buildAll(b, { trim: res.trim, lang: ed.code });
    for (const f of built.files) {
      const p = path.join(ed.dir, f.name.replace(/ \(\w+\)/, ''));
      fs.writeFileSync(p, f.buffer);
      if (!ed.files.includes(p)) ed.files.push(p);
    }
    if (built.pageCount !== ed.pages) { // a new page count means a new spine: the old cover file goes
      const old = path.join(ed.dir, `${ed.base} - paperback cover ${res.trim} ${ed.pages}p.pdf`);
      fs.rmSync(old, { force: true });
      ed.files = ed.files.filter((f) => f !== old);
      ed.pages = built.pageCount;
    }
    fs.writeFileSync(path.join(ed.dir, `${ed.base} - Amazon listing.txt`), kit.listingText({ lang: ed.lang, title: ed.title, subtitle: ed.subtitle, author: ed.author, desc: ed.words.amazonDesc || desc, keys: ed.words.keys, extraKeys: ed.words.extraKeys || [], categories: res.categories || kit.GENRES[res.genre].categories, bio, pages: ed.pages, printMade: ed.printMade, fromKit: !!res.fromKit }));
    Object.assign(ed.coverSpec, { title: ed.title, subtitle: ed.subtitle, author, tagline: quote, blurb: blurbOf(desc), bio: sbio, authorPhoto: vals.photo || '', pages: ed.pages });
    if (style) Object.assign(ed.coverSpec, { back: style, bioHeading: head || heading });
    if (deps.renderCover) await drawCovers(ed, deps.renderCover);
  }
  if (namesChanged) { // the zip takes the new title too
    fs.rmSync(res.zipPath, { force: true });
    res.zipPath = path.join(res.folder, `${safeName(title)}.zip`);
  }
  onProgress({ step: 'Cover updated', p: 1 });
  return res;
}

// The author typed their own title for some languages (the "Titles in each
// language" box): rename that language's files, remake its books and covers.
// list: [{ code, title, subtitle }]
async function setTitles(res, list, deps, onProgress = () => {}) {
  const todo = list.map((x) => ({ ...x, ed: res.editions.find((e) => e.code === x.code) }))
    .filter((x) => x.ed && x.ed.code !== res.source && String(x.title || '').trim()
      && (x.title.trim() !== x.ed.title || String(x.subtitle || '').trim() !== (x.ed.subtitle || '')));
  let n = 0;
  for (const { ed, title, subtitle } of todo) {
    onProgress({ step: `Changing the ${ed.name} title`, p: n++ / todo.length });
    Object.assign(ed, { title: title.trim(), subtitle: String(subtitle || '').trim() });
    ed.titleCheck = [{ what: 'Title', original: (res.editions.find((e) => e.code === res.source) || {}).title || '', text: ed.title, back: '', problem: '', own: true }];
    Object.assign(ed.book, { title: ed.title, subtitle: ed.subtitle });
    const newBase = safeName(ed.title);
    if (newBase !== ed.base) {
      ed.files = ed.files.map((f) => {
        const name = path.basename(f);
        if (!name.startsWith(`${ed.base} - `)) return f;
        const to = path.join(ed.dir, newBase + name.slice(ed.base.length));
        if (fs.existsSync(f)) fs.renameSync(f, to);
        return to;
      });
      ed.base = newBase;
    }
    const built = await buildAll(ed.book, { trim: res.trim, lang: ed.code });
    for (const f of built.files) {
      const p = path.join(ed.dir, f.name.replace(/ \(\w+\)/, ''));
      fs.writeFileSync(p, f.buffer);
      if (!ed.files.includes(p)) ed.files.push(p);
    }
    fs.writeFileSync(path.join(ed.dir, `${ed.base} - Amazon listing.txt`), kit.listingText({ lang: ed.lang, title: ed.title, subtitle: ed.subtitle, author: ed.author, desc: ed.words.amazonDesc || ed.words.desc, keys: ed.words.keys, extraKeys: ed.words.extraKeys || [], categories: res.categories || kit.GENRES[res.genre].categories, bio: ed.words.bio, pages: ed.pages, printMade: ed.printMade, fromKit: !!res.fromKit }));
    Object.assign(ed.coverSpec, { title: ed.title, subtitle: ed.subtitle });
    if (deps.renderCover) await drawCovers(ed, deps.renderCover);
    // the title problem is fixed: take it off the list of things to check
    res.notes = (res.notes || []).filter((t) => !t.startsWith(`${ed.name} title `) && !t.startsWith(`${ed.name} subtitle `));
  }
  onProgress({ step: 'Titles changed', p: 1 });
  return res;
}

// "Check the titles again": the languages whose title couldn't be checked (or
// looked wrong) are translated and checked again, now that Google answers.
async function recheckTitles(res, deps, onProgress = () => {}) {
  const src = res.editions.find((e) => e.code === res.source) || res.editions[0];
  const todo = res.editions.filter((e) => e.code !== res.source && (e.titleCheck || []).some((x) => x.problem && !x.own));
  const changed = [];
  let n = 0;
  for (const ed of todo) {
    onProgress({ step: `Checking the ${ed.name} title`, p: n++ / todo.length });
    const [t, st] = await titleCheck.checkedTitles([src.title, src.subtitle || ''], titleTools(ed.code, res.source, deps));
    ed.titleCheck = [{ what: 'Title', original: src.title, ...t }, ...(src.subtitle ? [{ what: 'Subtitle', original: src.subtitle, ...st }] : [])];
    changed.push({ code: ed.code, title: t.text || ed.title, subtitle: src.subtitle ? st.text : ed.subtitle });
  }
  // the new titles go on the books and covers (setTitles marks them as typed, so put the checks back after)
  const keep = Object.fromEntries(todo.map((e) => [e.code, e.titleCheck]));
  await setTitles(res, changed, deps, onProgress);
  for (const ed of todo) {
    ed.titleCheck = keep[ed.code];
    if (!ed.titleCheck.some((x) => x.problem)) res.notes = (res.notes || []).filter((t) => !t.startsWith(`${ed.name} title `) && !t.startsWith(`${ed.name} subtitle `));
  }
  onProgress({ step: 'Titles checked', p: 1 });
  return res;
}

// Each translated title, what it means back in the original language, and any problem.
function titleList(res) {
  return res.editions.filter((e) => e.code !== res.source).map((e) => {
    const t = (e.titleCheck || []).find((x) => x.what === 'Title') || {};
    const st = (e.titleCheck || []).find((x) => x.what === 'Subtitle') || {};
    const problem = t.problem || st.problem || '';
    return { code: e.code, name: e.name, title: e.title, subtitle: e.subtitle || '', back: [t.back, st.back].filter(Boolean).join(': '),
      own: !!t.own, problem, warning: titleCheck.problemText(t.problem || st.problem, e.name) };
  });
}

// The two covers of one language: Kindle (front, JPG) and paperback (whole wrap, PDF).
async function drawCovers(ed, renderCover, extra = {}) {
  const spec = { ...ed.coverSpec, ...extra };
  const { pdf, kindle } = await renderCover(spec);
  const k = path.join(ed.dir, `${ed.base} - Kindle cover.jpg`);
  fs.writeFileSync(k, kindle);
  if (!ed.files.includes(k)) ed.files.push(k);
  if (ed.printMade) {
    const p = path.join(ed.dir, `${ed.base} - paperback cover ${spec.trim} ${ed.pages}p.pdf`);
    fs.writeFileSync(p, pdf);
    if (!ed.files.includes(p)) ed.files.push(p);
  }
  ed.coverSpec = spec;
}

// Everything in one zip, one folder per language.
async function zipAll(folder, name) {
  const zip = new JSZip();
  const root = safeName(name);
  const add = (dir, rel) => {
    for (const f of fs.readdirSync(dir)) {
      const p = path.join(dir, f);
      if (f.endsWith('.zip')) continue;
      if (fs.statSync(p).isDirectory()) add(p, `${rel}${f}/`); else zip.file(`${root}/${rel}${f}`, fs.readFileSync(p));
    }
  };
  add(folder, '');
  const zipPath = path.join(folder, `${root}.zip`);
  // PDFs, JPGs and EPUBs are already compressed: store them as they are (much faster)
  fs.writeFileSync(zipPath, await zip.generateAsync({ type: 'nodebuffer', compression: 'STORE' }));
  return zipPath;
}

module.exports = { makeEverything, drawCovers, zipAll, shortBio, LOOKS, backCover, updateBack, setTitles, recheckTitles, titleList, finish, blanks };
