// Screen 5: the audiobook. Uses $, show, run and showError from quick.js.
const ab = window.gaz.audio;
let abInfo = null;
const own = {}; // chapter number → { file, seconds }
let copyRec = null; // { file, seconds } — the copied voice's recording

const sentenceFor = (name) => `My name is ${name.trim() || '___'}. I agree that Gaz Books may use my voice to read ${abInfo ? abInfo.title : 'this book'}.`;
const mins = (m) => (m >= 60 ? `${Math.floor(m / 60)} h ${m % 60} min` : `${m} min`);

// Any sound file (WhatsApp voice note, MP3, M4A, WAV…) → plain samples, using the window's own audio decoder.
async function decode(blob) {
  const buf = await blob.arrayBuffer();
  const ctx = new AudioContext();
  try {
    const a = await ctx.decodeAudioData(buf);
    const x = new Float32Array(a.length);
    for (let c = 0; c < a.numberOfChannels; c++) { const d = a.getChannelData(c); for (let i = 0; i < x.length; i++) x[i] += d[i] / a.numberOfChannels; }
    return { samples: x, rate: a.sampleRate };
  } catch { throw new Error('That sound file could not be opened. Try an MP3, M4A, WAV or a WhatsApp voice note.'); } finally { ctx.close(); }
}
async function keep(blob, label) { const d = await decode(blob); return ab.saveRecording(d.samples, d.rate, label); }

// Record from the microphone. Returns a function that stops and gives the Blob.
async function startRecording() {
  const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: true, channelCount: 1 } })
    .catch(() => { throw new Error('No microphone was found, or Windows blocked it. Check Settings > Privacy > Microphone.'); });
  const rec = new MediaRecorder(stream);
  const parts = [];
  rec.ondataavailable = (e) => parts.push(e.data);
  rec.start();
  return () => new Promise((res) => { rec.onstop = () => { stream.getTracks().forEach((t) => t.stop()); res(new Blob(parts, { type: rec.mimeType })); }; rec.stop(); });
}

async function openAudiobook() {
  abInfo = await run(() => ab.info());
  if (!abInfo) return;
  $('abSum').textContent = `"${abInfo.title}": about ${abInfo.words.toLocaleString()} words, so about ${mins(Math.round(abInfo.words / 150))} of listening for each language.`;
  drawLangs(); drawCopies(); drawChapters(); timeGuess();
  $('cpPassage').textContent = `"${abInfo.passage}"`;
  $('cpSentence').textContent = `"${sentenceFor($('cpName').value)}"`;
  show(5);
}

function voiceOptions(l) {
  const o = l.voices.map((v) => `<option value="voice:${v.id}">${v.name} (${v.who})</option>`);
  if (l.canCopy) for (const c of abInfo.copies) o.push(`<option value="copy:${c.id}">${c.name} (copied voice)</option>`);
  return o.join('');
}
function drawLangs() {
  const box = $('abLangs'); box.innerHTML = '';
  abInfo.langs.forEach((l, i) => {
    const row = document.createElement('label'); row.className = 'ab-lang';
    const can = l.voices.length || (l.canCopy && abInfo.copies.length);
    row.innerHTML = `<input type="checkbox" ${i === 0 && can ? 'checked' : ''} ${can ? '' : 'disabled'}><span></span>${can ? `<select>${voiceOptions(l)}</select><button class="ghost" title="Listen">▶</button>` : '<span class="none">No free voice speaks this language yet. You can still use your own recordings.</span><span></span>'}`;
    row.querySelector('span').textContent = l.name;
    row.dataset.code = l.code;
    const btn = row.querySelector('button');
    if (btn) btn.onclick = (e) => { e.preventDefault(); listen(l.code, row.querySelector('select').value, btn); };
    row.querySelector('input').onchange = timeGuess;
    box.appendChild(row);
  });
}
const howOf = (v) => { const [kind, id] = String(v).split(':'); return kind === 'copy' ? { kind: 'copy', copy: id } : { kind: 'voice', voice: id }; };
async function listen(code, value, btn) {
  btn.disabled = true; btn.textContent = '…';
  const url = await run(() => ab.sample(code, howOf(value)));
  btn.disabled = false; btn.textContent = '▶';
  if (url) new Audio(url).play();
}

function drawCopies() {
  $('cpList').innerHTML = '';
  for (const c of abInfo.copies) {
    const li = document.createElement('li');
    li.innerHTML = '<span>✓</span><b></b><span class="hint">permission heard and saved</span><button class="link">Remove</button>';
    li.querySelector('b').textContent = c.name;
    li.querySelector('button').onclick = async () => { await ab.removeCopy(c.id); abInfo = await ab.info(); drawLangs(); drawCopies(); };
    $('cpList').appendChild(li);
  }
}
function copyReady() { $('cpAdd').disabled = !(copyRec && $('cpAgree').checked && $('cpName').value.trim()); }
$('cpName').oninput = () => { $('cpSentence').textContent = `"${sentenceFor($('cpName').value)}"`; copyReady(); };
$('cpAgree').onchange = copyReady;
let stopCopyRec = null;
$('cpRec').onclick = () => run(async () => {
  if (stopCopyRec) {
    const blob = await stopCopyRec(); stopCopyRec = null;
    $('cpRec').textContent = '🎙 Record again'; $('cpRec').classList.remove('recording');
    copyRec = await keep(blob, 'voice-sample');
    $('cpRecInfo').textContent = `Recorded ${Math.round(copyRec.seconds)} seconds.${copyRec.seconds < 15 ? ' That is short: 20 to 40 seconds copies the voice better.' : ''}`;
    copyReady(); return;
  }
  if (!$('cpName').value.trim()) throw new Error('Type the person\'s name first, so the permission sentence has it.');
  stopCopyRec = await startRecording();
  $('cpRec').textContent = '⏹ Stop recording'; $('cpRec').classList.add('recording');
  $('cpRecInfo').textContent = 'Recording… Read the permission sentence, then the passage, then press Stop.';
});
$('cpFile').onclick = () => $('cpFileIn').click();
$('cpFileIn').onchange = () => run(async () => {
  const f = $('cpFileIn').files[0]; if (!f) return;
  copyRec = await keep(f, 'voice-note');
  $('cpRecInfo').textContent = `"${f.name}": ${Math.round(copyRec.seconds)} seconds.`;
  $('cpFileIn').value = ''; copyReady();
});
$('cpAsk').onclick = () => run(async () => {
  await ab.askText($('cpName').value.trim());
  $('cpRecInfo').textContent = 'The message is copied. Paste it into WhatsApp or an email and send it. When their voice note comes back, press "Use a voice note or recording".';
});
$('cpAdd').onclick = () => run(async () => {
  $('cpAdd').disabled = true; $('cpStatus').textContent = 'Listening to the recording… (the first time, Gaz Books downloads the voice-copying files once)';
  const r = await ab.addCopy({ name: $('cpName').value.trim(), gender: $('cpGender').value, file: copyRec.file, agreed: $('cpAgree').checked }).finally(copyReady);
  if (!r.ok) { $('cpStatus').textContent = `The permission sentence was not found: ${r.why.join(', ')}. Gaz Books heard: "${r.heard || 'nothing'}". Please record it again, starting with the sentence.`; return; }
  $('cpStatus').textContent = `Permission heard ✓ The voice of ${$('cpName').value.trim()} is ready. Choose it in step 1.`;
  copyRec = null; $('cpAgree').checked = false; $('cpRecInfo').textContent = ''; copyReady();
  abInfo = await ab.info(); drawLangs(); drawCopies();
});

function drawChapters() {
  const ol = $('abChapters'); ol.innerHTML = '';
  for (const c of abInfo.chapters) {
    const li = document.createElement('li');
    li.innerHTML = '<div class="ab-ch"><span></span><button class="ghost rec">🎙 Record</button><button class="ghost file">📁 Use a file</button><button class="link clear hidden">Use the voice</button></div>';
    li.querySelector('span').textContent = `${c.title} (about ${c.minutes} min)`;
    const fileIn = document.createElement('input'); fileIn.type = 'file'; fileIn.accept = 'audio/*,.opus,.ogg,.m4a,.mp3,.wav'; fileIn.className = 'hidden'; li.appendChild(fileIn);
    const mark = () => {
      li.querySelector('span').textContent = `${c.title} — ${own[c.n] ? `your recording (${mins(Math.max(1, Math.round(own[c.n].seconds / 60)))})` : `computer voice (about ${c.minutes} min)`}`;
      li.querySelector('.clear').classList.toggle('hidden', !own[c.n]);
    };
    let stopper = null;
    li.querySelector('.rec').onclick = () => run(async () => {
      const b = li.querySelector('.rec');
      if (stopper) { const blob = await stopper(); stopper = null; b.textContent = '🎙 Record again'; b.classList.remove('recording'); own[c.n] = await keep(blob, `chapter-${c.n}`); mark(); return; }
      stopper = await startRecording(); b.textContent = '⏹ Stop'; b.classList.add('recording');
    });
    li.querySelector('.file').onclick = () => fileIn.click();
    fileIn.onchange = () => run(async () => { const f = fileIn.files[0]; if (f) { own[c.n] = await keep(f, `chapter-${c.n}`); mark(); } fileIn.value = ''; });
    li.querySelector('.clear').onclick = () => { delete own[c.n]; mark(); };
    mark(); ol.appendChild(li);
  }
}

function abChosen() { return [...document.querySelectorAll('.ab-lang')].filter((r) => r.querySelector('input').checked); }
function timeGuess() {
  const n = abChosen().length;
  const m = Math.round(abInfo.words / 150);
  $('abTime').textContent = n ? `${n} language${n > 1 ? 's' : ''}. On a normal computer, reading takes about as long as listening: roughly ${mins(m * n)} in all (copied voices can take longer, because Gaz Books listens back to every line). You can stop and carry on later, and you can keep using the computer.` : 'Tick at least one language in step 1.';
}
$('abSpeed').oninput = () => { const v = Number($('abSpeed').value); $('abSpeedOut').textContent = v === 1 ? 'normal' : v < 1 ? 'slower' : 'faster'; };

$('abStart').onclick = () => run(async () => {
  const rows = abChosen();
  if (!rows.length) throw new Error('Tick at least one language in step 1.');
  const voices = {}; for (const r of rows) { const s = r.querySelector('select'); if (s) voices[r.dataset.code] = howOf(s.value); }
  const src = abInfo.source || abInfo.langs[0].code;
  const plan = { langs: rows.map((r) => r.dataset.code), voices, speed: Number($('abSpeed').value), chapters: { [src]: Object.fromEntries(Object.entries(own).map(([n, o]) => [n, { kind: 'own', file: o.file }])) } };
  $('abStart').disabled = true; $('abStop').classList.remove('hidden'); $('abWorking').classList.remove('hidden'); $('abDone').classList.add('hidden');
  try {
    const out = await ab.start(plan);
    $('abDone').innerHTML = `<b>Your audiobook is ready! 🎉</b><br>${out.report.map((l) => l.replace(/</g, '&lt;')).join('<br>')}`;
    $('abDone').classList.remove('hidden'); $('abFolder').classList.remove('hidden');
  } finally { $('abStart').disabled = false; $('abStop').classList.add('hidden'); $('abWorking').classList.add('hidden'); $('abStart').textContent = 'Start again (finished chapters are kept)'; }
});
$('abStop').onclick = () => { ab.stop(); $('abStatus').textContent = 'Stopping after this line…'; };
$('abFolder').onclick = () => ab.folder();
ab.onProgress((d) => {
  if (!d.step) return;
  $('abWorking').classList.remove('hidden');
  $('abBar').style.width = `${Math.round((d.p || 0) * 100)}%`;
  $('abStatus').textContent = `${d.step}${d.minutesLeft ? ` — about ${mins(d.minutesLeft)} left` : ''}`;
});
$('abOpen').onclick = openAudiobook;
$('back5').onclick = () => show(4);
