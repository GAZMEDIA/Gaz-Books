// Quick check: make a sample book, read it from .md, .docx and .pdf, and
// build all three outputs from each. Files land in test/out/.
const fs = require('fs');
const path = require('path');
const assert = require('assert');
const { readBook, buildAll } = require('../src/engine');

const dir = __dirname;
const out = path.join(dir, 'out');
fs.mkdirSync(out, { recursive: true });
require('./mksample');
process.env.GAZBOOK_NO_ONLINE = '1'; // no Google in the tests: stand-in translators only

(async () => {
  const expected = ['Chapter 1: The Storm', 'Chapter 2: Market Day', 'Chapter 3', 'Chapter 4: The Bell', 'Chapter 5: What the Water Took', 'Chapter 6', 'Chapter 7: Home'];
  const md = await readBook(fs.readFileSync(path.join(dir, 'sample.md')), 'sample.md');
  assert.deepStrictEqual(md.summary.chapters, expected);
  assert.strictEqual(md.summary.author, 'Jones Jnr');
  const r = await buildAll(md.book, { trim: '6x9' });
  for (const f of r.files) fs.writeFileSync(path.join(dir, `sample.${f.kind}`), f.buffer);
  for (const f of r.files) fs.writeFileSync(path.join(out, f.name), f.buffer);
  console.log(`md: ${r.pageCount} pages, ${r.files.length} files`);

  for (const ext of ['docx', 'pdf']) {
    const again = await readBook(fs.readFileSync(path.join(dir, `sample.${ext}`)), `sample.${ext}`);
    assert.deepStrictEqual(again.summary.chapters, expected, `${ext} chapters`);
    assert.strictEqual(again.summary.title, 'The River Remembers', `${ext} title`);
    assert.ok(Math.abs(again.summary.words - md.summary.words) < md.summary.words * 0.02, `${ext} words ${again.summary.words} vs ${md.summary.words}`);
    for (const trim of ['5x8', '8.5x11']) {
      const b = await buildAll(again.book, { trim });
      assert.strictEqual(b.files.length, 3);
      console.log(`${ext} -> ${trim}: ${b.pageCount} pages`);
    }
  }
  // Cover maths: same as Amazon's cover calculator.
  const { coverSize, printEstimate } = require('../src/cover');
  const c = coverSize({ trim: '6x9', pages: 240, paper: 'white' });
  assert.strictEqual(c.spine, 0.54);
  assert.strictEqual(c.width, 12.79);
  assert.strictEqual(c.height, 9.25);
  assert.strictEqual(coverSize({ trim: '5x8', pages: 300, paper: 'cream' }).width, 11);
  assert.strictEqual(coverSize({ trim: '6x9', pages: 60 }).spineText, false);
  assert.strictEqual(printEstimate({ trim: '6x9', pages: 240 }).printCost, 3.88);
  console.log('cover sizes ok');

  // Picture search, with a pretend Openverse.
  const realFetch = global.fetch;
  global.fetch = async (url) => ({
    ok: true, json: async () => ({ results: [
      { id: 'a', url: 'https://x/a.jpg', thumbnail: 'https://x/a-t.jpg', width: 5000, height: 3500, creator: 'Ada', license: 'by', license_version: '4.0', foreign_landing_url: 'https://x/a' },
      { id: 'b', url: 'https://x/b.jpg', width: 800, height: 600, license: 'cc0' },
    ] }),
  });
  const { searchImages } = require('../src/images');
  const found = await searchImages({ query: 'river', orientation: 'landscape', minPx: c.px });
  global.fetch = realFetch;
  assert.deepStrictEqual(found.map((f) => f.id), ['a']);
  assert.ok(found[0].needsCredit);
  console.log('picture search ok');

  // Plan codes: made like the website does (letter, end day, base58 signature).
  const crypto = require('crypto');
  const lic = require('../src/license');
  const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519');
  const pub = publicKey.export({ type: 'spki', format: 'pem' });
  const A = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
  // standard base58: each leading zero byte is a "1" (a signature starting with 0x00 happens 1 time in 256)
  const b58 = (buf) => { let n = BigInt(`0x${buf.toString('hex')}`); let o = ''; while (n > 0n) { o = A[Number(n % 58n)] + o; n /= 58n; } return '1'.repeat(buf.length - buf.toString('hex').replace(/^(00)*/, '').length / 2) + o; };
  const make = (email, L, ymd) => `${L}${ymd}-${b58(crypto.sign(null, Buffer.from(`gazbook-plan-v1|${email}|${L}|${ymd}`), privateKey)).match(/.{1,8}/g).join('-')}`;
  const code = make('jo@example.com', 'W', '20271027');
  assert.deepStrictEqual(lic.readCode(' Jo@Example.com ', code, pub).features, ['format', 'cover']);
  assert.strictEqual(lic.readCode('someone@else.com', code, pub), null);
  assert.strictEqual(lic.readCode('jo@example.com', code.replace('W', 'T'), pub), null);
  assert.strictEqual(lic.readCode('jo@example.com', make('jo@example.com', 'T', '20991231'), pub).forever, true);
  const day = Date.parse('2026-10-27T12:00:00Z');
  assert.strictEqual(lic.licenseState({ firstRun: '2026-10-25' }, day).daysLeft, 5);
  const locked = lic.licenseState({ firstRun: '2026-10-01' }, day);
  assert.strictEqual(locked.kind, 'locked');
  assert.throws(() => lic.need(locked, 'format'), /trial has ended/);
  assert.throws(() => lic.need({ kind: 'plan', features: ['format'] }, 'cover'), /Writer plan/);
  console.log('plan codes ok');

  // Amazon kit: metadata rules, description HTML, the marketing kit Word file
  const { checkMetadata, fileChecks } = require('../src/review');
  const { makeKitDocx, kitBlocks, descriptionHtml } = require('../src/kit-docx');
  const kws = ['river novel', 'free kindle books', 'bestseller fiction', ...Array.from({ length: 15 }, (_, i) => `keyword ${i}`)];
  const meta = checkMetadata({ description: 'A **great** read.', keywords: kws, categories: Array.from({ length: 9 }, (_, i) => `Books > Fiction > Kind ${i}`) }, { title: 'The River' });
  assert.strictEqual(meta.listing.keywords.length, 14);
  assert.ok(!meta.listing.keywords.some((k) => /free|bestseller/.test(k)));
  assert.strictEqual(meta.listing.categories.length, 7);
  assert.strictEqual(descriptionHtml('Hook.\n\n• **Fast** results\n• Clear steps\n\nBuy now.'), '<p>Hook.</p><ul><li><b>Fast</b> results</li><li>Clear steps</li></ul><p>Buy now.</p>');
  const kitDoc = await makeKitDocx(kitBlocks({ book: { title: 'The River', author: 'Ada' }, language: 'German', translated: true, files: [], listing: meta.listing,
    metaWarnings: meta.warnings, changes: [{ before: 'teh', after: 'the', why: 'typo' }, { before: 'teh', after: 'the', why: 'typo' }],
    fileChecks: fileChecks({ pageCount: 120, trim: '6x9', pdfMade: true, cover: true }) }));
  const xml = await (await require('jszip').loadAsync(kitDoc)).file('word/document.xml').async('string');
  assert.ok(xml.includes('2 times') && xml.includes('native German speaker') && xml.includes('Jesaja 61,3'));
  console.log('amazon kit ok');

  // The author's own marketing kit: every part used exactly as written, only missing parts made
  const mk = require('../src/marketing-kit');
  const { makeEverything } = require('../src/quick');
  const own = await mk.readKit([path.join(dir, 'kit', 'marketing-kit.txt')]);
  assert.strictEqual(own.title, 'The River Remembers');
  assert.strictEqual(own.series, 'The Delta Tales, Book Two');
  assert.strictEqual(own.subtitle, 'A Delta Tale of Water and Memory'); // read from the cover prompt
  assert.ok(own.description.startsWith('When the floods come early') && !/Word count/.test(own.description));
  assert.ok(own.coverPrompt.includes('lanterns on the water'));
  assert.strictEqual(own.keywords.length, 9);
  assert.ok(!own.keywords.some((k) => /^mix of/i.test(k)));
  assert.strictEqual(own.categories.length, 4);
  assert.deepStrictEqual(mk.found(own).missing, []);
  const packed = mk.packKeywords(own.keywords);
  assert.strictEqual(packed.boxes.length, 7);
  assert.ok(packed.boxes.every((b) => b.length <= 50));
  for (const k of own.keywords) assert.ok(packed.extra.includes(k) || k.split(' ').every((w) => packed.boxes.some((b) => b.split(' ').includes(w))), k);
  assert.ok(!/Inside this book/.test(mk.backBlurb(own.description)));
  const kitOut = path.join(out, 'kit-book');
  const made = await makeEverything(md.book, { languages: ['en', 'fr'], kit: own, folder: kitOut, aboutAuthor: {} },
    { offline: async (texts) => texts }); // a stand-in translator that copies the words
  const en = made.editions.find((e) => e.code === 'en');
  assert.strictEqual(en.title, 'The River Remembers');
  const listing = fs.readFileSync(path.join(en.dir, `${en.base} - Amazon listing.txt`), 'utf8');
  assert.ok(listing.includes(own.description), 'the description word for word');
  assert.ok(listing.includes('from your own marketing kit'));
  for (const c of own.categories) assert.ok(listing.includes(c), c);
  assert.ok(listing.includes('MORE CATEGORIES'));
  assert.ok(!en.coverSpec.blurb.includes('Inside this book'));
  assert.strictEqual(fs.readFileSync(path.join(kitOut, 'Cover prompt (from your marketing kit).txt'), 'utf8').trim(), own.coverPrompt);
  assert.strictEqual(made.prompt, own.coverPrompt);
  // "Copy my cover prompt": the kit's prompt word for word, then GazBook's request for the no-words picture and the design card
  assert.ok(made.kitPromptFull.startsWith(own.coverPrompt.trim()) && made.kitPromptFull.includes('GAZBOOK DESIGN CARD') && made.kitPromptFull.includes('WITHOUT words'.replace('WITHOUT words', 'ALL words removed')));
  // the card is found inside Gemini's whole answer (copied with its Copy button)
  const answer = 'Here is your cover!\n\n**GAZBOOK DESIGN CARD**\n**TITLE:** font=Cinzel; weight=700; colour=#D4AF37; position=middle\nAUTHOR: font=Lato; colour=#ffffff; position=bottom\nBACK: background=#101820; text=#ffffff; accent=#d4af37\nEnjoy!';
  const dz0 = require('../src/cover-design').readCard(answer);
  assert.ok(dz0 && dz0.title.font === 'Cinzel' && dz0.title.position === 'middle' && dz0.back.bg === '#101820');
  const fr = made.editions.find((e) => e.code === 'fr');
  assert.ok(fr.words.amazonDesc.includes('When the floods come early') && fr.words.keys.length === 7);
  // keywords exactly as written, one per box, in order; the rest listed as extra, none merged
  assert.deepStrictEqual([...en.words.keys, ...en.words.extraKeys], own.keywords);
  // the kit file itself comes back: unchanged in the original language, translated line by line in others
  const kitSrc = fs.readFileSync(path.join(dir, 'kit', 'marketing-kit.txt'), 'utf8');
  assert.strictEqual(fs.readFileSync(path.join(en.dir, 'Marketing kit - marketing-kit.txt'), 'utf8'), kitSrc);
  const frKit = path.join(fr.dir, `Marketing kit (${fr.name}) - marketing-kit.txt`);
  assert.ok(fs.existsSync(frKit) && fr.files.includes(frKit));
  assert.strictEqual(fs.readFileSync(frKit, 'utf8').split('\n').length, kitSrc.replace(/\r/g, '').split('\n').length);
  // a Word kit keeps its paragraphs and styles; only the words change (and list marks stay)
  const JSZipT = require('jszip');
  const dz = new JSZipT();
  dz.file('word/document.xml', '<w:document><w:body><w:p><w:pPr><w:pStyle w:val="Heading1"/></w:pPr><w:r><w:rPr><w:b/></w:rPr><w:t>Book </w:t></w:r><w:r><w:t>Description</w:t></w:r></w:p><w:p><w:r><w:t>• river &amp; rain</w:t></w:r></w:p><w:p/></w:body></w:document>');
  const shout = async (list) => list.map((x) => x.toUpperCase());
  const dx = await (await JSZipT.loadAsync(await mk.translateDocx(await dz.generateAsync({ type: 'nodebuffer' }), shout))).file('word/document.xml').async('string');
  assert.ok(dx.includes('<w:pStyle w:val="Heading1"/>') && dx.includes('<w:b/>') && dx.includes('>BOOK DESCRIPTION<') && dx.includes('>• RIVER &amp; RAIN<') && dx.includes('<w:p/>'), dx);
  const { coverHtml } = require('../src/cover');
  const ready = coverHtml({ ...en.coverSpec, size: require('../src/cover').coverSize({ trim: '6x9', pages: 120 }), image: 'data:image/jpeg;base64,AA', frontReady: true });
  assert.ok(!ready.includes('<h1>') && ready.includes('class="blurb"'));
  // the Kobo folder: one per language with the eBook, cover, the kit and the details in Kobo's order
  await require('../src/quick').finish(made);
  const koboEn = path.join(kitOut, 'Kobo Writing Life', en.name);
  const kd = fs.readFileSync(path.join(koboEn, 'Book details (copy into Kobo).txt'), 'utf8');
  assert.ok(kd.includes(`eBook title: ${en.title}`) && kd.includes(own.description) && kd.includes(own.categories[0]) && !kd.includes(own.categories[3]), kd);
  assert.ok(kd.includes('Series name: The Delta Tales') && kd.includes('Series number: Two'), kd);
  assert.ok(fs.existsSync(path.join(koboEn, 'Marketing kit - marketing-kit.txt')));
  assert.ok(fs.readdirSync(koboEn).some((f) => f.endsWith('.epub')));
  assert.ok(fs.existsSync(path.join(kitOut, 'Kobo Writing Life', fr.name, `Marketing kit (${fr.name}) - marketing-kit.txt`)));
  assert.ok(fs.existsSync(path.join(kitOut, 'Kobo Writing Life', 'How to put your books on Kobo.txt')));
  // a kit laid out in tables (Word): the keyword and category columns, not every cell; "About the Book" ends the description
  const tk = mk.parseKit(['A King: His Reign', '1. Amazon book description', 'Paste into the KDP "Description" box.', 'Are you a king?', '• Rise up.', '2. About the Book (90 words)', 'About it.',
    'A. 2 Amazon keywords', 'KDP gives you 7 keyword boxes.', '# | Keyword phrase | Search intent | KDP box', '1 | king in the baggage | title | 1', '2 | ruin and reign | subtitle | 1',
    'B. 2 Amazon categories', '# | Category path | Why it fits', '1 | Religion › Christian Living | fits', '2 | Self-Help › Motivational | fits'].join('\n'));
  assert.strictEqual(tk.description, 'Are you a king?\n\n• Rise up.');
  assert.deepStrictEqual(tk.keywords, ['king in the baggage', 'ruin and reign']);
  assert.deepStrictEqual(tk.categories, ['Religion › Christian Living', 'Self-Help › Motivational']);
  assert.deepStrictEqual(await mk.translateLines(['#', '1', '• rise'], async (l) => l.map((x) => x.toUpperCase())), ['#', '1', '• RISE']);
  console.log('marketing kit ok');

  // the back cover's look: ready-made designs, and the author's changes on top
  const cv = require('../src/cover');
  assert.ok(Object.keys(cv.BACK_TEMPLATES).length >= 17);
  assert.ok(cv.coverHtml({ size: cv.coverSize({ trim: '6x9', pages: 200 }), title: 'T', author: 'A', blurb: 'W', bio: 'B', back: { template: 'gold' } }).includes('double #d4af37'));
  const L0 = cv.backLook({}, 6);
  assert.strictEqual(L0.template, 'classic'); assert.strictEqual(L0.descPt, 11.5); assert.strictEqual(L0.bioPt, 11); assert.strictEqual(L0.bioItalic, false);
  const L1 = cv.backLook({ template: 'bold', bioPt: 14, ink: '#ffcc00' }, 6);
  assert.ok(L1.bioBold && L1.heading && L1.bioPt === 14 && L1.descPt === 12.5 && L1.ink === '#ffcc00');
  const spec0 = { size: cv.coverSize({ trim: '6x9', pages: 200 }), title: 'T', author: 'A', blurb: 'Words.', bio: 'Ada writes.' };
  const h1 = cv.coverHtml({ ...spec0, back: { template: 'bold' }, bioHeading: 'Über die Autorin' });
  assert.ok(h1.includes('<h4>Über die Autorin</h4>') && /\.back \.bio\{font-size:12pt;font-style:normal;font-weight:700/.test(h1));
  assert.ok(!cv.coverHtml({ ...spec0, back: { template: 'minimal' } }).includes('<h4>'));
  assert.ok(cv.coverHtml({ ...spec0, back: { template: 'light' } }).includes('rgba(253,249,240,.93)'));
  // the front editor: the author's changes on GazBook's own front, or on a Gemini design
  const fs0 = { size: cv.coverSize({ trim: '6x9', pages: 300 }), title: 'T', author: 'A', style: 'classic', ink: '#fff' };
  assert.strictEqual(cv.frontDesign(fs0, { title: 'Abril' }), null);
  const fd = cv.frontDesign({ ...fs0, front: { title: { font: 'Cinzel', scale: 1.4, nudge: 0.5 }, spine: { font: 'Lora', scale: 0.8 } } }, { title: 'Abril', titleCase: 'none' });
  assert.ok(fd.title.font === 'Cinzel' && fd.author.font === 'Abril Fatface' && fd.spine.font === 'Lora');
  const fh = cv.coverHtml({ ...fs0, front: { title: { font: 'Cinzel', scale: 1.4, nudge: 0.5 }, spine: { font: 'Lora', scale: 0.8 } }, back: { bodyFont: 'Lora', moveDown: 1, width: 80 } });
  assert.ok(fh.includes('font-family:"Cinzel"') && fh.includes('top:0.5in') && /cinzel-latin-\d+-normal\.woff2/.test(fh) && fh.includes('margin-top:1in') && fh.includes('* 0.8)'));
  // a cover copied from a finished front cover (measured): each language's words in the same place, font and colour
  const M = JSON.parse(fs.readFileSync(path.join(__dirname, 'measured-cover.json'), 'utf8'));
  const mh = cv.coverHtml({ ...fs0, title: 'Het kan niet beter buiten God zijn!', subtitle: '...Hij kan doen', author: 'Noble Nnakenyi', image: 'data:image/jpeg;base64,AA', imageMode: 'front', measured: M, design: cv.measuredDesign(M, { bg: '#111111' }) });
  assert.ok(mh.includes('class="m m-title"') && mh.includes("font-family:'Raleway'") && mh.includes("font-family:'Montserrat'") && mh.includes('font-style:italic') && mh.includes(M.rules[0].colour), 'measured front');
  assert.ok(mh.includes('font-family:"Raleway"'), 'the copied title font loaded');
  assert.ok(!cv.coverHtml({ ...fs0, image: 'data:image/jpeg;base64,AA', imageMode: 'front', measured: M, frontReady: true }).includes('class="m '), 'a finished cover keeps its own words');
  // the author's own font (e.g. from FontSpace) joins every font list and goes into the cover
  const cdz = require('../src/cover-design'); const myf = path.join(require('os').tmpdir(), `gb-myfonts-${process.pid}`);
  cdz.setUserFontDir(myf);
  assert.deepStrictEqual(cdz.addUserFont(path.join(__dirname, '..', 'fonts', 'CrimsonText-Bold.ttf')), { family: 'Crimson Text', weight: 700, style: 'normal' });
  assert.ok(cdz.fonts().faces.some((f) => f.abs && f.family === 'Crimson Text') && cv.coverHtml({ ...fs0, front: { title: { font: 'Crimson Text', weight: 700 } } }).includes('format("truetype")'));
  assert.throws(() => cdz.addUserFont(__filename), /\.ttf/);
  cdz.setUserFontDir(null); require('fs').rmSync(myf, { recursive: true, force: true });
  console.log('back cover looks ok');

  // audiobooks: text pieces, sound rules, spoken permission (no voice files needed)
  const AB = require('../src/audiobook');
  const chs = AB.text.readableChapters({ chapters: [{ title: 'Contents', blocks: [{ type: 'p', runs: [{ text: 'x' }] }] }, { title: 'One', blocks: [{ type: 'p', runs: [{ text: 'Hello there. See https://x.y now [1].' }] }, { type: 'break' }, { type: 'p', runs: [{ text: 'Bye.' }] }] }] });
  assert.strictEqual(chs.length, 1); assert.strictEqual(chs[0].pieces[0].text, 'One'); assert.ok(!/http|\[1\]/.test(chs[0].pieces[1].text)); assert.strictEqual(chs[0].pieces[1].pause, 1.6);
  const tone = new Float32Array(44100 * 2).map((_, i) => (i < 44100 ? Math.sin(i / 7) * 0.05 : 0));
  const lv = AB.sound.level(AB.sound.join([{ samples: tone, pause: 0 }]));
  assert.ok(Math.abs(AB.sound.db(AB.sound.rms(lv)) + 20) < 1 && AB.sound.db(AB.sound.peak(lv)) <= -3, 'audiobook loudness');
  assert.ok(AB.sound.tighten(new Float32Array(44100 * 5).map((_, i) => (i > 44100 && i < 88200 ? Math.sin(i / 5) * 0.3 : 0))).length < 44100 * 1.6);
  const who = { name: 'Inikori Jones Jnr', title: 'The Devil in the City of Light' };
  assert.ok(AB.consent.check('my name is in a corey jones junior i agree that gas books may use my voice to read the devil in the city of light', who).ok);
  assert.ok(!AB.consent.check('when the sunlight strikes raindrops in the air', who).ok);
  assert.ok(AB.closeness('the cat sat on the mat', 'the cat sat on the mat') === 1 && AB.closeness('the cat sat on the mat', 'a dog ran far away in town today now') < 0.3);
  assert.ok(AB.voices.voicesFor('fr').length === 1 && AB.voices.voicesFor('yo').length === 0 && AB.voices.voicesFor('en').length === 7);
  const id3 = require('fs').readFileSync; // MP3 out: 192 kbps, 44.1 kHz, ID3 tag
  const mp3 = path.join(require('os').tmpdir(), 'gb-ab-test.mp3');
  AB.sound.writeMp3(mp3, lv, { title: 'One', artist: 'A', album: 'B', track: '1' });
  const head = id3(mp3); assert.strictEqual(head.toString('latin1', 0, 3), 'ID3');
  console.log('audiobook parts ok');
  // safe titles: a rude word never reaches the cover, a wrong meaning is flagged, the author can type their own
  const tc = require('../src/title-check');
  assert.strictEqual(tc.rudeWord('Un re nel culo!', 'it'), 'culo');
  assert.strictEqual(tc.rudeWord('Il culto di Dio', 'it'), '');
  assert.strictEqual(tc.rudeWord('Con amor', 'es'), '');
  const fakeOn = async (t, tg) => t.map((x) => (tg === 'en' ? ({ 'Een kleintje moet een graf zijn': 'A little one must be a grave', 'Een kleine wordt duizend': 'A small one becomes a thousand', 'Un re nel bagaglio!': 'A king in the luggage!' }[x] || x)
    : ({ 'A Little One Shall Become a Thousand': 'Een kleintje moet een graf zijn', 'A King in the Baggage!': 'Un re nel bagaglio!' }[x] || x)));
  let tt = await tc.checkedTitles(['A Little One Shall Become a Thousand'], { target: 'nl', source: 'en', online: fakeOn, offline: async () => ['Een kleine wordt duizend'] });
  assert.deepStrictEqual([tt[0].text, tt[0].problem], ['Een kleine wordt duizend', ''], 'the wrong meaning is not used');
  tt = await tc.checkedTitles(['A King in the Baggage!'], { target: 'it', source: 'en', online: null, offline: async () => ['Un re nel culo!'] });
  assert.deepStrictEqual([tt[0].text, tt[0].problem], ['A King in the Baggage!', 'rude'], 'a rude title is never used');
  tt = await tc.checkedTitles(['A King in the Baggage!'], { target: 'it', source: 'en', online: fakeOn, offline: async () => ['Un re nel culo!'] });
  assert.deepStrictEqual([tt[0].text, tt[0].problem], ['Un re nel bagaglio!', '']);
  const rudeOut = path.join(out, 'rude-book');
  const rb = JSON.parse(JSON.stringify(md.book)); rb.title = 'A King in the Baggage!';
  const madeR = await makeEverything(rb, { languages: ['en', 'it'], folder: rudeOut, aboutAuthor: {} },
    { offline: async (texts) => texts.map((x) => (x.includes('King in the Baggage') ? 'Un re nel culo!' : x.replace(/ river /gi, ' merda '))) });
  const it = madeR.editions.find((e) => e.code === 'it');
  assert.strictEqual(it.title, 'A King in the Baggage!', 'the rude title was not put on the Italian book');
  assert.ok(madeR.notes.some((n) => n.includes('Italian title')), madeR.notes.join(' | '));
  const checkTxt = fs.readFileSync(path.join(it.dir, 'Check these translations.txt'), 'utf8');
  assert.ok(checkTxt.includes('RUDE WORDS IN THE TEXT') && checkTxt.includes('merda'));
  const { setTitles, titleList } = require('../src/quick');
  assert.strictEqual(titleList(madeR)[0].problem, 'rude');
  await setTitles(madeR, [{ code: 'it', title: 'Un re tra i bagagli!', subtitle: '' }], {});
  assert.strictEqual(it.title, 'Un re tra i bagagli!');
  assert.ok(it.files.some((f) => path.basename(f).startsWith('Un re tra i bagagli! - ') || path.basename(f).startsWith('Un re tra i bagagli - ')), it.files.map((f) => path.basename(f)).join(', '));
  assert.ok(!titleList(madeR)[0].problem && titleList(madeR)[0].own);
  assert.ok(!madeR.notes.some((n) => n.includes('Italian title')));
  // "Check the titles again" once Google answers
  const madeU = await makeEverything(rb, { languages: ['en', 'it'], folder: path.join(out, 'recheck-book'), aboutAuthor: {} },
    { offline: async (texts) => texts.map((x) => (x.includes('King in the Baggage') ? 'Un re nella porta' : x)) });
  assert.strictEqual(titleList(madeU)[0].problem, 'unchecked');
  await require('../src/quick').recheckTitles(madeU, { offline: async (t) => t, online: fakeOn });
  assert.deepStrictEqual([titleList(madeU)[0].title, titleList(madeU)[0].problem], ['Un re nel bagaglio!', '']);
  console.log('safe titles ok');
  console.log('All good.');
})().catch((e) => { console.error(e); process.exit(1); });
