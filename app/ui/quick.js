// The one-click screens: 1 your book, 2 languages, 3 ready (with the Gemini cover step).
const $ = (id) => document.getElementById(id);
const q = window.gaz.quick;
const TRIMS = { '5x8': '5 × 8 in', '5.5x8.5': '5.5 × 8.5 in', '6x9': '6 × 9 in (most popular)', '7x10': '7 × 10 in', '8.5x11': '8.5 × 11 in (workbooks)' };
let book = null;
let photo = null;
let languages = [];
let result = null;
let settings = {};
let kit = null; // the author's own marketing kit, as GazBook read it

const clean = (m) => String(m || '').replace(/^Error invoking remote method '[^']+': (Error: )?/, '');
function showError(m) { $('error').textContent = clean(m); $('error').classList.toggle('hidden', !m); }
function show(n) {
  for (const i of [1, 2, 3, 4, 5]) {
    $(`s${i}`).classList.toggle('hidden', i !== n);
    if ($(`dot${i}`)) $(`dot${i}`).className = `dot${i === Math.min(n, 4) ? ' on' : i < n ? ' done' : ''}`;
  }
  window.scrollTo(0, 0);
}
function dropZone(el, onFile, onClick) {
  el.onclick = onClick;
  el.onkeydown = (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onClick(); } };
  el.ondragover = (e) => { e.preventDefault(); el.classList.add('over'); };
  el.ondragleave = () => el.classList.remove('over');
  el.ondrop = (e) => { e.preventDefault(); el.classList.remove('over'); const f = e.dataTransfer.files[0]; if (f) onFile(f); };
}
async function run(fn) { showError(''); try { return await fn(); } catch (e) { showError(e.message); return null; } }

// ---------------------------------------------------------------- screen 1

async function init() {
  settings = await window.gaz.getSettings();
  for (const [v, t] of Object.entries(TRIMS)) $('trim').add(new Option(t, v, v === '6x9', v === (settings.trim || '6x9')));
  languages = await q.languages().catch(() => []);
}
function gotBook(s) {
  if (!s) return;
  book = s;
  $('bookFound').classList.remove('hidden');
  $('bookDrop').classList.add('hidden');
  $('fTitle').textContent = s.title || 'Untitled';
  $('fBy').textContent = s.author ? `, by ${s.author}` : '';
  $('fSub').textContent = s.subtitle ? `Subtitle: ${s.subtitle}` : '';
  if (!s.title) $('fTitle').textContent = '(no title found: type it below)';
  $('fInfo').textContent = `${s.words.toLocaleString()} words, ${s.chapters.length} chapter${s.chapters.length === 1 ? '' : 's'} (${s.file})`;
  $('title').value = s.title || ''; $('author').value = s.author || ''; $('subtitle').value = s.subtitle || '';
  $('aboutAuthor').value = s.aboutAuthorText || '';
  $('aboutBook').value = s.aboutBook || '';
  setPhoto(s.photo);
  if (kit) gotKit(kit); // a kit put in before the book
}
function setPhoto(p) {
  photo = p || null;
  $('photoImg').classList.toggle('hidden', !p);
  $('photoHint').classList.toggle('hidden', !!p);
  if (p) $('photoImg').src = p.photo;
  $('photoWarn').textContent = (p && p.small) || '';
  $('photoWarn').classList.toggle('hidden', !(p && p.small));
}
dropZone($('bookDrop'), (f) => run(() => q.dropBook(f)).then(gotBook), () => run(() => q.pickBook()).then(gotBook));
dropZone($('photoDrop'), (f) => run(() => q.dropPhoto(f)).then((p) => p && setPhoto(p)), () => run(() => q.pickPhoto()).then((p) => p && setPhoto(p)));
// ---- the author's marketing kit
function gotKit(k) {
  kit = k || null;
  $('kitFound').classList.toggle('hidden', !kit);
  $('kitDrop').classList.toggle('hidden', !!kit);
  $('aboutBookBox').classList.toggle('hidden', !!(kit && kit.description));
  if (!kit) return;
  $('kitHas').textContent = kit.has.length ? `✓ GazBook will use, exactly as you wrote them: ${kit.has.join(', ')}.`
    : '✓ Your kit is in. GazBook will give your file(s) back exactly as they are, and translated the same way for other languages.';
  $('kitMissing').textContent = !kit.has.length ? 'GazBook did not find headings such as "Description", "Keywords" or "Categories" in it, so it will also make its own listing for Amazon.'
    : kit.missing.length ? `GazBook will make the rest for you: ${kit.missing.join(', ')}.` : 'Your kit is complete. GazBook will not change any of it.';
  $('kitFiles').textContent = `From: ${kit.files.join(', ')}`;
  // fill empty boxes from the kit (the author can still change them)
  if (kit.title && (!$('title').value.trim() || (book && $('title').value === (book.title || '')))) { $('title').value = kit.title; $('title').oninput(); }
  if (kit.subtitle && !$('subtitle').value.trim()) { $('subtitle').value = kit.subtitle; $('subtitle').oninput(); }
  if (kit.bio && !$('aboutAuthor').value.trim()) $('aboutAuthor').value = kit.bio;
}
// a problem with the kit is shown right in the kit box, where the author is looking
async function runKit(fn) {
  showError(''); $('kitError').classList.add('hidden');
  try { const k = await fn(); if (k) gotKit(k); return k; } catch (e) {
    $('kitError').textContent = clean(e.message); $('kitError').classList.remove('hidden');
    $('kitError').scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    return null;
  }
}
dropZone($('kitDrop'), () => {}, () => runKit(() => q.pickKit()));
$('kitDrop').ondrop = (e) => { e.preventDefault(); $('kitDrop').classList.remove('over'); if (e.dataTransfer.files.length) runKit(() => q.dropKit(e.dataTransfer.files)); };
$('kitAdd').onclick = () => runKit(() => q.pickKit());
$('kitClear').onclick = () => runKit(() => q.clearKit()).then(() => gotKit(null));
$('title').oninput = () => { $('fTitle').textContent = $('title').value; };
$('author').oninput = () => { $('fBy').textContent = $('author').value ? `, by ${$('author').value}` : ''; };
$('subtitle').oninput = () => { $('fSub').textContent = $('subtitle').value ? `Subtitle: ${$('subtitle').value}` : ''; };
$('next1').onclick = () => {
  // a book needs its title on the cover and the spine
  if (!$('title').value.trim()) { $('title').focus(); showError('Type your book\'s title first. It goes on the front cover and the spine.'); return; }
  if (!$('author').value.trim()) { $('author').focus(); showError('Type the author\'s name first.'); return; }
  showError('');
  showLanguages(); show(2);
};

// ---------------------------------------------------------------- screen 2

function showLanguages() {
  const box = $('langs');
  box.innerHTML = '';
  const wanted = new Set(['en', ...(settings.lastLanguages || [])]);
  for (const l of languages) {
    const lab = document.createElement('label');
    lab.className = 'lang';
    const note = l.code === 'en' ? 'your original' : !l.print ? (l.kdpPrint ? 'eBook (paperback later)' : 'eBook only on Amazon') : (l.ready ? 'ready' : 'first time: quick download');
    lab.innerHTML = `<input type="checkbox" value="${l.code}"><span class="flag">${l.flag}</span><span>${l.name}<small>${note}</small></span>`;
    const cb = lab.querySelector('input');
    cb.checked = wanted.has(l.code);
    lab.classList.toggle('on', cb.checked);
    cb.onchange = () => { lab.classList.toggle('on', cb.checked); estimate(); };
    box.append(lab);
  }
  $('ebookOnly').textContent = languages.some((l) => !l.kdpPrint) ? '"eBook only" languages (such as Arabic and Hindi): Amazon sells these as Kindle eBooks, not paperbacks.' : '';
  estimate();
}
const chosen = () => [...document.querySelectorAll('#langs input:checked')].map((c) => c.value);
function guess(n) {
  // measured: about 80 seconds of one processor core per language for a 50,000-word book
  const cores = Math.max(2, navigator.hardwareConcurrency || 4);
  return Math.round(4 + (n - 1) * ((book.words / 50000) * 80) / cores + n * 2);
}
function estimate() {
  const n = chosen().length;
  $('makeBtn').disabled = n === 0;
  $('makeBtn').textContent = n ? `Make my books (${n} language${n > 1 ? 's' : ''}, about ${guess(n)} seconds)` : 'Choose at least one language';
}
$('back2').onclick = () => show(1);

let started = 0;
q.onProgress((d) => {
  if (d.step) $('status').textContent = d.step;
  if (d.p >= 0) {
    $('barFill').style.width = `${Math.round(d.p * 100)}%`;
    const t = (Date.now() - started) / 1000;
    if (d.p > 0.05 && d.p < 1) $('timeLeft').textContent = `About ${Math.max(1, Math.round((t / d.p) * (1 - d.p)))} seconds left…`;
  }
});
$('makeBtn').onclick = async () => {
  const langs = chosen();
  $('makeBtn').disabled = true; $('back2').disabled = true;
  $('working').classList.remove('hidden');
  $('timeLeft').textContent = ''; $('barFill').style.width = '0';
  started = Date.now();
  const r = await run(() => q.make({
    languages: langs, trim: $('trim').value, title: $('title').value.trim(), author: $('author').value.trim(), subtitle: $('subtitle').value.trim(),
    aboutAuthor: { text: $('aboutAuthor').value.trim(), photo: photo && photo.photo, photoGrey: photo && photo.photoGrey },
    photoFile: photo && photo.file, aboutBook: $('aboutBook').value.trim(), isbns: $('isbns').value.trim(),
  }));
  $('makeBtn').disabled = false; $('back2').disabled = false;
  $('working').classList.add('hidden');
  if (r) { settings.lastLanguages = langs; done(r); }
};

// ---------------------------------------------------------------- screen 3: check before printing

function done(r) {
  result = r;
  $('madeInfo').textContent = `${r.editions.length} language${r.editions.length > 1 ? 's' : ''} made in ${Math.round(r.seconds)} seconds. Check the cover and the back, then press "Finish my books".`;
  if (r.kindleCover) $('coverNow').src = r.kindleCover;
  showBack(r.back); showWrap(r); showBlanks();
  $('copied').classList.add('hidden'); $('geminiTip').classList.add('hidden'); $('noGemini').classList.add('hidden'); $('picWarn').classList.add('hidden');
  $('bStatus').textContent = ''; $('wordsCopied').classList.add('hidden');
  $('card').value = r.card || ''; $('understood').textContent = r.understood ? `GazBook read: ${r.understood}` : ''; $('applyCard').classList.toggle('hidden', !r.restored);
  if (r.restored) { // this book's design from last time, already on every language's cover
    $('picWarn').textContent = r.warn || `Your cover design from last time is already on all ${r.editions.length} language${r.editions.length > 1 ? 's' : ''}. To change it, put in a new picture or design card.`;
    $('picWarn').className = r.warn ? 'warn' : 'success';
  }
  loadIdeas();
  $('kitCover').classList.toggle('hidden', !r.kitPrompt);
  $('kitCopied').classList.add('hidden');
  show(3);
}
$('back3').onclick = () => show(2);

// What is still empty, at the top and beside each box.
function emptyList() {
  const out = [];
  if (!$('bTitle').value.trim()) out.push('The book title is empty (front cover and spine).');
  if (!$('bAuthor').value.trim()) out.push('The author\'s name is empty (front cover and spine).');
  if (!$('bDesc').value.trim()) out.push('The book description is empty (back cover and Amazon).');
  if (!$('bBio').value.trim()) out.push('"About the author" is empty (back cover and the last page of the book).');
  if (!backPhoto) out.push('There is no author photo.');
  if (!$('bTag').value.trim()) out.push('The line at the top of the back cover is empty (optional).');
  return out;
}
function showBlanks() {
  for (const id of ['bTitle', 'bAuthor', 'bTag', 'bDesc', 'bBio']) {
    const empty = !$(id).value.trim();
    $(id).classList.toggle('missing', empty);
    document.querySelector(`.empty[data-for=${id}]`).classList.toggle('hidden', !empty);
  }
  $('bPhotoDrop').classList.toggle('missing', !backPhoto);
  const list = emptyList();
  $('blanks').classList.toggle('hidden', !list.length);
  $('blanks').innerHTML = list.length ? `<b>⚠ Still empty — fill these in before you finish:</b><ul>${list.map((x) => `<li>${x}</li>`).join('')}</ul>` : '';
}
for (const id of ['bTitle', 'bAuthor', 'bSub', 'bTag', 'bDesc', 'bBio']) $(id).addEventListener('input', () => { dirty = true; showBlanks(); });

// ---- the cover design request and the words request, built from this book
let prompts = null;
async function loadIdeas() { prompts = await q.prompt(); }
const chosenIdea = () => prompts && prompts.design;
$('copyPrompt').onclick = async () => {
  await q.copy(chosenIdea());
  $('copied').classList.remove('hidden');
};
$('copyWords').onclick = async () => { await q.copy(prompts && prompts.words); $('wordsCopied').classList.remove('hidden'); };
$('wordsGemini').onclick = async () => {
  const r = await run(() => q.gemini(undefined, prompts && prompts.words));
  $('wordsCopied').classList.remove('hidden');
  if (r && r.opened === null) { $('noGemini').classList.remove('hidden'); $('noGemini').scrollIntoView({ block: 'center' }); }
};
let geminiText = null;
async function gemini(how) {
  const r = await run(() => q.gemini(how, geminiText || chosenIdea()));
  if (!r) return;
  $('copied').classList.remove('hidden');
  if (r.opened === 'app' || r.opened === 'web') { $('geminiTip').classList.remove('hidden'); $('noGemini').classList.add('hidden'); }
  else if (r.opened === null) $('noGemini').classList.remove('hidden');
}
$('openGemini').onclick = () => gemini();
$('getGemini').onclick = () => gemini('get');
$('webGemini').onclick = () => gemini('web');
async function picture(fn) {
  $('picWarn').classList.add('hidden');
  const busy = '<b>Making every cover with your design…</b>';
  const was = [$('picDrop').innerHTML, $('readyDrop').innerHTML];
  $('picDrop').innerHTML = busy; $('readyDrop').innerHTML = busy;
  const r = await run(fn);
  [$('picDrop').innerHTML, $('readyDrop').innerHTML] = was;
  if (!r) return;
  $('understood').textContent = r.understood ? `GazBook read: ${r.understood}` : '';
  if (r.card && !$('card').value.trim()) $('card').value = r.card; // found on the clipboard
  $('applyCard').classList.remove('hidden');
  result = r;
  if (r.kindleCover) $('coverNow').src = r.kindleCover;
  showWrap(r);
  $('picWarn').textContent = r.warn || `Done! The covers for all ${r.editions.length} language${r.editions.length > 1 ? 's' : ''} now use ${r.understood ? 'the same design' : 'your picture'}.`;
  $('picWarn').className = r.warn ? 'warn' : 'success';
}
dropZone($('picDrop'), (f) => picture(() => q.dropPicture(f, $('card').value)), () => picture(() => q.pickPicture($('card').value)));
dropZone($('readyDrop'), (f) => picture(() => q.dropPicture(f, $('card').value, true)), () => picture(() => q.pickPicture($('card').value, true)));
$('copyKitPrompt').onclick = () => run(() => q.copy(result && result.kitPrompt)).then(() => $('kitCopied').classList.remove('hidden'));
$('applyCard').onclick = () => picture(() => q.applyDesign($('card').value));

// ---------------------------------------------------------------- back cover
let backPhoto = null;
let dirty = false;
// Titles in each language: what each one says, and anything to check
const esc = (t) => String(t || '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
function showTitles(r) {
  const list = r.titles || [];
  $('titlesCard').classList.toggle('hidden', !list.length);
  $('tCheck').classList.toggle('hidden', !list.some((t) => t.problem && !t.own));
  $('titleRows').innerHTML = list.map((t) => `<div class="trow${t.problem ? ' bad' : ''}" data-code="${esc(t.code)}">
    <b>${t.problem ? '⚠ ' : ''}${esc(t.name)}</b>
    <input class="tt" value="${esc(t.title)}" aria-label="${esc(t.name)} title">
    <input class="ts" value="${esc(t.subtitle)}" placeholder="Subtitle (optional)" aria-label="${esc(t.name)} subtitle">
    <span class="means">${t.own ? 'Typed by you.' : t.back ? `Means: “${esc(t.back)}”` : ''}</span>
    ${t.warning ? `<span class="tw">${esc(t.warning)}</span>` : ''}
  </div>`).join('');
}
$('tSave').onclick = async () => {
  const list = [...document.querySelectorAll('#titleRows .trow')].map((row) => ({ code: row.dataset.code, title: row.querySelector('.tt').value.trim(), subtitle: row.querySelector('.ts').value.trim() }));
  if (list.some((x) => !x.title)) { showError('A title box is empty. Type the title for every language.'); return; }
  $('tSave').disabled = true; $('tStatus').textContent = 'Changing the titles…';
  const r = await run(() => q.setTitles(list));
  $('tSave').disabled = false; $('tStatus').textContent = '';
  if (!r) return;
  result = r;
  showWrap(r);
  $('tStatus').textContent = 'Done: the books and covers use these titles now.';
};
$('tCheck').onclick = async () => {
  $('tCheck').disabled = true; $('tSave').disabled = true; $('tStatus').textContent = 'Asking Google to check the titles…';
  const r = await run(() => q.recheckTitles());
  $('tCheck').disabled = false; $('tSave').disabled = false; $('tStatus').textContent = '';
  if (!r) return;
  result = r;
  showWrap(r);
  const left = (r.titles || []).filter((t) => t.problem).length;
  $('tStatus').textContent = left ? `Checked. ${left} title${left > 1 ? 's' : ''} still need${left > 1 ? '' : 's'} your eye.` : 'Checked: every title means the same as yours.';
};
function showWrap(r) {
  showTitles(r);
  $('wrapImg').classList.toggle('hidden', !r.wrap);
  if (r.wrap) { $('wrapImg').src = r.wrap; $('lookImg').src = r.wrap; $('lookImg').classList.remove('hidden'); }
}
function showBack(b) {
  if (!b) return;
  $('bTitle').value = b.title || ''; $('bSub').value = b.subtitle || ''; $('bAuthor').value = b.author || '';
  $('bTag').value = b.tagline || ''; $('bDesc').value = b.desc || ''; $('bBio').value = b.bio || '';
  suggestion = b.suggestion || '';
  $('suggest').classList.toggle('hidden', !suggestion);
  backPhoto = b.photo ? { photo: b.photo, photoGrey: (photo && photo.photoGrey) || b.photo, file: photo && photo.file } : null;
  setBackPhoto();
  setLook(b.style || {});
  loadFront();
  dirty = false;
}
let suggestion = '';
$('suggest').onclick = () => { $('bTag').value = suggestion; dirty = true; showBlanks(); };
function setBackPhoto() {
  $('bPhotoImg').classList.toggle('hidden', !backPhoto);
  $('bPhotoHint').classList.toggle('hidden', !!backPhoto);
  if (backPhoto) $('bPhotoImg').src = backPhoto.photo;
  showBlanks();
}
const gotPhoto = (p) => { if (p) { backPhoto = p; dirty = true; setBackPhoto(); } };
dropZone($('bPhotoDrop'), (f) => run(() => q.dropPhoto(f)).then(gotPhoto), () => run(() => q.pickPhoto()).then(gotPhoto));

// Puts the words and photo on every language's cover and About the Author page.
async function applyBack() {
  $('bUpdate').disabled = true; $('finishBtn').disabled = true;
  $('bStatus').textContent = 'Updating every language…';
  const r = await run(() => q.updateBack({
    title: $('bTitle').value.trim(), subtitle: $('bSub').value.trim(), author: $('bAuthor').value.trim(),
    tagline: $('bTag').value.trim(), desc: $('bDesc').value.trim(), bio: $('bBio').value.trim(),
    photo: backPhoto && backPhoto.photo, photoGrey: backPhoto && backPhoto.photoGrey, photoFile: backPhoto && backPhoto.file,
    style: lookStyle(),
  }));
  $('bUpdate').disabled = false; $('finishBtn').disabled = false; $('bStatus').textContent = '';
  if (!r) return false;
  result = r; dirty = false;
  if (r.kindleCover) $('coverNow').src = r.kindleCover;
  showWrap(r);
  $('bStatus').textContent = 'Done: see the cover above. Every language is updated.';
  showError('');
  return true;
}
$('bUpdate').onclick = applyBack;

// ---------------------------------------------------------------- the back cover's look
// A ready-made design (template) plus the author's own changes. Every change is
// shown at once on the original's cover; "Use this look" puts it on every language.
let templates = [];
let look = { template: 'classic' };
const LOOK_IDS = { descPt: 'lDesc', bioPt: 'lBio' };
function usual(id) { const t = templates.find((x) => x.id === look.template) || templates[0] || {}; return t[id]; }
function baseSize() { return (result && result.trimW && result.trimW < 5.6) ? 10.5 : 11.5; }
function shown(k) { // the value the panel shows: the author's change, or the design's own
  if (look[k] !== undefined && look[k] !== '') return look[k];
  const u = usual(k);
  if (k === 'descPt') return baseSize() + (Number(u) || 0);
  if (k === 'bioPt') return baseSize() - 0.5 + (Number(u) || 0);
  return u;
}
function setLook(style) {
  look = { template: 'classic', ...style };
  drawLook();
}
function drawLook() {
  for (const b of document.querySelectorAll('.tpl')) b.classList.toggle('on', b.dataset.id === look.template);
  $('lDesc').value = shown('descPt'); $('lDescOut').textContent = `${shown('descPt')} pt`;
  $('lBio').value = shown('bioPt'); $('lBioOut').textContent = `${shown('bioPt')} pt`;
  $('lBold').checked = !!shown('bioBold'); $('lItalic').checked = !!shown('bioItalic');
  $('lHeading').checked = !!shown('heading'); $('lTwo').checked = shown('layout') === 'two';
  $('lHeadText').value = look.headingText || ''; $('lHeadText').disabled = !$('lHeading').checked;
  $('lAlign').value = shown('align') || 'justify'; $('lPhoto').value = shown('photo') || 'm';
  $('lShape').value = shown('photoShape') || 'round'; $('lBox').value = shown('box') || 'auto';
  $('lCaps').checked = !!shown('caps'); $('lDivider').checked = !!shown('divider');
  $('lLead').checked = !!shown('lead'); $('lRounded').checked = !!shown('rounded');
  $('lFont').value = shown('font') || 'book'; $('lFrame').value = shown('frame') || 'none';
  if (shown('accent')) $('lAccent').value = shown('accent');
  $('lAccentAuto').classList.toggle('hidden', !look.accent);
  const num = (k, d) => (Number(shown(k)) ? Number(shown(k)) : d);
  $('lBodyFont').value = shown('bodyFont') || '';
  $('lLine').value = num('lineGap', 1.38); $('lLineOut').textContent = Number($('lLine').value).toFixed(2);
  const tagUsual = Math.round(Math.min(0.26, ((result && result.trimW) || 6) * 0.045) * 72);
  $('lTag').value = num('tagPt', tagUsual); $('lTagOut').textContent = `${$('lTag').value} pt`;
  $('lDown').value = num('moveDown', 0); $('lDownOut').textContent = `${Number($('lDown').value).toFixed(1)} in`;
  $('lWidth').value = num('width', 100); $('lWidthOut').textContent = `${$('lWidth').value}%`;
  $('lGap').value = num('bioGap', 0.18); $('lGapOut').textContent = `${Number($('lGap').value).toFixed(2)} in`;
  if (look.ink) $('lInk').value = look.ink;
  $('lInkAuto').classList.toggle('hidden', !look.ink);
}
function lookStyle() { return { ...look }; }
let previewTimer = null;
function previewLook() {
  clearTimeout(previewTimer);
  previewTimer = setTimeout(async () => {
    $('lStatus').textContent = 'Drawing…';
    const img = await window.gaz.quick.previewBack(lookStyle(), { tagline: $('bTag').value.trim(), desc: $('bDesc').value.trim(), bio: $('bBio').value.trim(), photo: backPhoto && backPhoto.photo }).catch(() => '');
    $('lStatus').textContent = '';
    if (img) { $('lookImg').src = img; $('lookImg').classList.remove('hidden'); }
  }, 350);
}
function change(k, v) { look[k] = v; drawLook(); previewLook(); }
$('lDesc').oninput = () => change('descPt', Number($('lDesc').value));
$('lBio').oninput = () => change('bioPt', Number($('lBio').value));
$('lBold').onchange = () => change('bioBold', $('lBold').checked);
$('lItalic').onchange = () => change('bioItalic', $('lItalic').checked);
$('lHeading').onchange = () => change('heading', $('lHeading').checked);
$('lTwo').onchange = () => change('layout', $('lTwo').checked ? 'two' : 'one');
$('lHeadText').oninput = () => change('headingText', $('lHeadText').value);
$('lAlign').onchange = () => change('align', $('lAlign').value);
$('lPhoto').onchange = () => change('photo', $('lPhoto').value);
$('lShape').onchange = () => change('photoShape', $('lShape').value);
$('lBox').onchange = () => change('box', $('lBox').value);
$('lInk').oninput = () => change('ink', $('lInk').value);
$('lCaps').onchange = () => change('caps', $('lCaps').checked);
$('lDivider').onchange = () => change('divider', $('lDivider').checked);
$('lLead').onchange = () => change('lead', $('lLead').checked);
$('lRounded').onchange = () => change('rounded', $('lRounded').checked);
$('lFont').onchange = () => change('font', $('lFont').value);
$('lFrame').onchange = () => change('frame', $('lFrame').value);
$('lAccent').oninput = () => change('accent', $('lAccent').value);
$('lAccentAuto').onclick = () => change('accent', '');
$('lBodyFont').onchange = () => change('bodyFont', $('lBodyFont').value);
$('lLine').oninput = () => change('lineGap', Number($('lLine').value));
$('lTag').oninput = () => change('tagPt', Number($('lTag').value));
$('lDown').oninput = () => change('moveDown', Number($('lDown').value));
$('lWidth').oninput = () => change('width', Number($('lWidth').value));
$('lGap').oninput = () => change('bioGap', Number($('lGap').value));

// ---------------------------------------------------------------- the front cover's words (and the spine)
// Every change shows at once on the original's cover; "Use these words" redraws every language.
let fonts = {};
let front = {}; // only what the author changed: { title: { font, scale, … }, …, shade }
let frontBase = null; // the design as it is now (Gemini's card or GazBook's own)
let fPart = 'title';
const SIZE_OF = { small: 70, medium: 100, large: 130, huge: 160 };
function fShown(k) {
  const mine = front[fPart] || {};
  const base = (frontBase && (frontBase[fPart] || (fPart === 'spine' && { ...frontBase.title, colour: (frontBase.back && frontBase.back.accent) || frontBase.title.colour }))) || {};
  return mine[k] !== undefined ? mine[k] : base[k];
}
function weightsOf(font) { return [...new Set(((fonts[font] || {}).weights || ['400']).filter((w) => !/i$/.test(w)).map(Number))]; }
function drawFront() {
  for (const b of document.querySelectorAll('#fTabs .tab')) b.classList.toggle('on', b.dataset.k === fPart);
  for (const el of document.querySelectorAll('.fpos')) el.classList.toggle('hidden', fPart === 'spine' || (fPart === 'subtitle' && !$('bSub').value.trim()));
  const font = fShown('font') || 'Playfair Display';
  $('fFont').value = font;
  $('fWeight').innerHTML = weightsOf(font).map((w) => `<option value="${w}">${{ 100: 'Thin', 300: 'Light', 400: 'Regular', 500: 'Medium', 600: 'Semi-bold', 700: 'Bold', 800: 'Extra bold', 900: 'Black' }[w] || w}</option>`).join('');
  $('fWeight').value = String(fShown('weight') || weightsOf(font)[0]);
  const sc = front[fPart] && front[fPart].scale ? Math.round(front[fPart].scale * 100) : 100;
  $('fSize').value = sc; $('fSizeOut').textContent = `${sc}%`;
  $('fColour').value = fShown('colour') || '#ffffff';
  $('fPos').value = fShown('position') || (fPart === 'author' ? 'bottom' : 'top');
  $('fNudge').value = fShown('nudge') || 0; $('fNudgeOut').textContent = `${Number($('fNudge').value).toFixed(2)} in`;
  $('fAlign').value = fShown('align') || 'center';
  $('fCase').value = fShown('case') || 'normal';
  $('fSpacing').value = fShown('spacing') || 'normal';
  $('fEffect').value = fShown('effect') || 'shadow';
  $('fItalic').checked = fShown('style') === 'italic';
  $('fItalic').disabled = !((fonts[font] || {}).weights || []).some((w) => /i$/.test(w));
  $('fShade').checked = front.shade !== undefined ? !!front.shade : !!(frontBase && frontBase.shade);
}
let frontTimer = null;
function previewFront() {
  clearTimeout(frontTimer);
  frontTimer = setTimeout(async () => {
    $('fStatus').textContent = 'Drawing…';
    const img = await q.previewFront(front, lookStyle()).catch(() => '');
    $('fStatus').textContent = '';
    if (img) { $('frontImg').src = img; $('frontImg').classList.remove('hidden'); }
  }, 350);
}
function fSet(k, v) {
  front[fPart] = { ...(front[fPart] || {}), [k]: v };
  if (k === 'font') { const ws = weightsOf(v); const w = Number(fShown('weight')); if (!ws.includes(w)) front[fPart].weight = ws.sort((a, b) => Math.abs(a - w) - Math.abs(b - w) || b - a)[0]; }
  drawFront(); previewFront();
}
for (const b of document.querySelectorAll('#fTabs .tab')) b.onclick = () => { fPart = b.dataset.k; drawFront(); };
$('fFont').onchange = () => fSet('font', $('fFont').value);
$('fWeight').onchange = () => fSet('weight', Number($('fWeight').value));
$('fSize').oninput = () => fSet('scale', Number($('fSize').value) / 100);
$('fColour').oninput = () => fSet('colour', $('fColour').value);
$('fPos').onchange = () => fSet('position', $('fPos').value);
$('fNudge').oninput = () => fSet('nudge', Number($('fNudge').value));
$('fAlign').onchange = () => fSet('align', $('fAlign').value);
$('fCase').onchange = () => fSet('case', $('fCase').value);
$('fSpacing').onchange = () => fSet('spacing', $('fSpacing').value);
$('fEffect').onchange = () => fSet('effect', $('fEffect').value);
$('fItalic').onchange = () => fSet('style', $('fItalic').checked ? 'italic' : 'normal');
$('fShade').onchange = () => { front.shade = $('fShade').checked; drawFront(); previewFront(); };
$('fReset').onclick = () => { front = {}; drawFront(); previewFront(); };
$('fApply').onclick = async () => {
  $('fApply').disabled = true; $('fStatus').textContent = 'Redrawing every language…';
  const r = await run(() => q.applyFront(front));
  $('fApply').disabled = false;
  $('fStatus').textContent = r ? 'Done: every language now has these words.' : '';
  if (r && r.wrap) { $('wrapImg').src = r.wrap; $('frontImg').src = r.wrap; $('lookImg').src = r.wrap; }
};
async function loadFront() {
  const st = await q.frontState().catch(() => null);
  if (!st) return;
  frontBase = st.design; front = st.front || {};
  drawFront();
  if (result && result.wrap) { $('frontImg').src = result.wrap; $('frontImg').classList.remove('hidden'); }
}
function fontsLoaded(f) {
  fonts = f;
  // grouped by kind so 500 fonts are easy to look through
  const groups = {};
  for (const [n, v] of Object.entries(f)) { const g = v.own ? 'Your own fonts' : /script|hand|calligraph|brush|wedding|marker/i.test(v.kind) ? 'Script and handwriting' : /sans|condensed|narrow|poster|sporty|tech/i.test(v.kind) ? 'Sans (plain)' : /serif|book|capitals|Caslon|Victorian|didone|slab/i.test(v.kind) ? 'Serif (book style)' : /typewriter/i.test(v.kind) ? 'Typewriter' : 'Decorative and display'; (groups[g] = groups[g] || []).push([n, v]); }
  const order = ['Your own fonts', 'Serif (book style)', 'Sans (plain)', 'Decorative and display', 'Script and handwriting', 'Typewriter'];
  const opts = order.filter((g) => groups[g]).map((g) => `<optgroup label="${g}">${groups[g].sort((a, b) => a[0].localeCompare(b[0])).map(([n, v]) => `<option value="${n}">${n}${v.extra ? '' : ` (${v.kind})`}</option>`).join('')}</optgroup>`).join('');
  $('fFont').innerHTML = opts;
  const keep = $('lBodyFont').value;
  $('lBodyFont').innerHTML = `<option value="">The design's own</option>${opts}`;
  $('lBodyFont').value = keep;
  if (frontBase) drawFront();
}
q.coverFonts().then(fontsLoaded);
async function fontsAdded(added) {
  if (!added || !added.length) return;
  fontsLoaded(await q.coverFonts());
  $('fontMsg').textContent = `Added: ${[...new Set(added.map((a) => a.family))].join(', ')}. It is now in every font list.`;
  fSet('font', added[0].family);
}
dropZone($('fontDrop'), async (file) => fontsAdded(await run(() => q.dropFont([file]))), async () => fontsAdded(await run(() => q.addFont())));
$('lInkAuto').onclick = () => change('ink', '');
$('lReset').onclick = () => { look = { template: look.template }; drawLook(); previewLook(); };
$('lApply').onclick = async () => {
  $('lApply').disabled = true;
  const ok = await applyBack();
  $('lApply').disabled = false;
  $('lStatus').textContent = ok ? 'Done: every language now has this back cover.' : '';
  if (ok && result.wrap) { $('lookImg').src = result.wrap; $('lookImg').classList.remove('hidden'); }
};
window.gaz.quick.backTemplates().then((list) => {
  templates = list;
  $('tpls').innerHTML = '';
  for (const t of list) {
    const b = document.createElement('button');
    b.className = 'tpl'; b.dataset.id = t.id; b.setAttribute('role', 'radio');
    b.innerHTML = `<b></b><span></span>`; b.querySelector('b').textContent = t.name; b.querySelector('span').textContent = t.about;
    b.onclick = () => { look = { template: t.id }; drawLook(); previewLook(); };
    $('tpls').appendChild(b);
  }
  drawLook();
});

// ---------------------------------------------------------------- finish → screen 4

$('finishBtn').onclick = async () => {
  if (!$('bTitle').value.trim() || !$('bAuthor').value.trim()) { showError('Type the book title and the author\'s name: they go on the front cover and the spine.'); $(!$('bTitle').value.trim() ? 'bTitle' : 'bAuthor').focus(); return; }
  const list = emptyList().filter((x) => !/optional/.test(x));
  if (list.length && !confirm(`These are still empty:\n\n• ${list.join('\n• ')}\n\nFinish anyway? (Press Cancel to fill them in.)`)) return;
  if (dirty && !(await applyBack())) return;
  const unsure = ((result && result.titles) || []).filter((t) => t.problem);
  if (unsure.length && !confirm(`Please check these titles first:\n\n• ${unsure.map((t) => `${t.name}: ${t.title}`).join('\n• ')}\n\nFinish anyway? (Press Cancel to fix them in "Titles in each language".)`)) return;
  $('finishBtn').disabled = true; $('finishBtn').textContent = 'Finishing…';
  const r = await run(() => q.finish());
  $('finishBtn').disabled = false; $('finishBtn').textContent = 'Finish my books';
  if (!r) return;
  result = r;
  $('doneInfo').textContent = `${r.editions.length} language${r.editions.length > 1 ? 's' : ''}, everything in one folder and one zip file.`;
  $('editions').innerHTML = r.editions.map((e) => `<li><b>${e.name}</b>${e.printMade ? `Paperback (${e.pages} pages), ` : ''}Kindle eBook, Word, covers, Amazon listing</li>`).join('');
  $('notes').textContent = (r.notes || []).join(' ');
  $('notes').classList.toggle('hidden', !(r.notes || []).length);
  show(4);
};
$('openBtn').onclick = () => window.gaz.openPath(result.folder);
$('back4').onclick = () => show(3);
$('again').onclick = () => { book = null; result = null; $('bookFound').classList.add('hidden'); $('bookDrop').classList.remove('hidden'); show(1); };

$('gpSite').onclick = () => q.googlePlay('site');
$('gpFolder').onclick = () => q.googlePlay('folder');
$('koboSite').onclick = () => q.kobo('site');
$('koboFolder').onclick = () => q.kobo('folder');
$('studioBtn').onclick = () => window.gaz.openStudio();
// the Gaz account this computer is signed in with
window.gaz.accountInfo().then((a) => { $('accountBtn').textContent = a.email ? `👤 ${a.name || a.email}` : ''; });
$('accountBtn').onclick = () => { if (confirm('Sign out of your Gaz account on this computer? You will need your email and password to sign in again.')) window.gaz.signOut(); };

init();
