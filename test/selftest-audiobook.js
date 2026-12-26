// Drives the audiobook screen like a person would:
//   electron test/selftest-audiobook.js <voices folder> <outdir>
// Makes a short English book, opens "Make an audiobook", adds a copied voice
// from a recording that starts with the permission sentence (and one that
// doesn't), then makes the audiobook with a ready-made voice, a copied voice
// and the author's own recording for one chapter. Screenshots land in <outdir>.
const { app, dialog } = require('electron');
const path = require('path');
const fs = require('fs');
const [voices, out] = process.argv.slice(-2);
fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(out, { recursive: true });
app.setPath('userData', path.join(out, 'userdata'));
app.setPath('documents', path.join(out, 'documents'));
fs.mkdirSync(path.join(out, 'userdata'), { recursive: true });
fs.symlinkSync(path.resolve(voices), path.join(out, 'userdata', 'voices'));
const title = 'The Lamp on the Hill';
const book = path.join(out, 'lamp.md');
fs.writeFileSync(book, `# ${title}\n\nby Ada Okafor\n\n## Chapter One\n\nThe lamp on the hill had burned for a hundred years. Every evening the keeper climbed the stone steps and lit it, and every evening the town below looked up and felt safe.\n\nOne night the keeper did not come.\n\n## Chapter Two\n\nAmara found the old man asleep by his fire. She took the matches from his table and climbed the hill herself. When the light came on, the whole town cheered, and nobody ever knew it was a girl of twelve who had lit it.\n`);
dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [book] });
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  require('./signed-in')(app.getPath('userData'));
  // the recordings: made with a ready-made voice, as a stand-in for a person
  const AB = require('../src/audiobook');
  const r = new AB.Reader(path.resolve(voices));
  const speakTo = async (file, text) => { const a = await r.say(text, { voice: 'george' }); fs.writeFileSync(file, AB.sound.wav(a.samples, a.rate)); };
  await speakTo(path.join(out, 'consent.wav'), `${AB.consent.sentence({ name: 'Tunde Bello', title })} ${AB.consent.PASSAGE}`);
  await speakTo(path.join(out, 'no-consent.wav'), AB.consent.PASSAGE);
  await speakTo(path.join(out, 'own-chapter.wav'), 'Chapter Two. Amara found the old man asleep by his fire, and she climbed the hill herself.');
  r.close();
  require('../app/main.js');
  let driving = false;
  app.on('browser-window-created', (_e, win) => {
    if (driving) return;
    driving = true;
    win.webContents.on('console-message', (_e, _l, m) => console.log('PAGE', m));
    win.webContents.once('did-finish-load', async () => {
      const js = (c) => win.webContents.executeJavaScript(c);
      const until = async (c, s = 120) => { for (let i = 0; i < s * 2; i++) { if (await js(c)) return true; await wait(500); } return false; };
      const shot = async (name) => { const h = await js('document.documentElement.scrollHeight'); win.setContentSize(1100, Math.min(h, 3000)); await wait(600); fs.writeFileSync(path.join(out, name), (await win.webContents.capturePage()).toPNG()); };
      const err = () => js("document.getElementById('error').innerText");
      const load = (f, label) => js(`fetch(${JSON.stringify('file://' + path.join(out, f))}).then((r) => r.blob()).then((b) => keep(b, ${JSON.stringify(label)}))`);
      try {
        await wait(800);
        await js("document.getElementById('bookDrop').click()");
        await until("!document.getElementById('bookFound').classList.contains('hidden')", 20);
        await js("document.getElementById('next1').click()"); await wait(500);
        await js("document.getElementById('makeBtn').click()");
        await until("!document.getElementById('s3').classList.contains('hidden') || document.getElementById('error').innerText", 300);
        await js(`window.confirm = () => true; bTitle.value = ${JSON.stringify(title)}; bAuthor.value = 'Ada Okafor'; bDesc.value = 'A girl lights the lamp on the hill.'; bBio.value = 'Ada Okafor writes stories for children.'; 0`);
        await js("document.getElementById('finishBtn').click()");
        await until("!document.getElementById('s4').classList.contains('hidden') || document.getElementById('error').innerText", 120);
        await shot('1-ready.png');
        await js("document.getElementById('abOpen').click()");
        await until("!document.getElementById('s5').classList.contains('hidden')", 20);
        console.log('SUMMARY', await js("abSum.innerText"), '|', await js("abTime.innerText"));
        console.log('LANGS', await js("[...document.querySelectorAll('.ab-lang')].map((r) => r.innerText.replace(/\\s+/g, ' ')).join(' / ')"));
        const sample = await js("ab.sample('en', { kind: 'voice', voice: 'emma' }).then((u) => u.length)");
        console.log('SAMPLE bytes', sample);
        await shot('2-audiobook.png');
        // a recording without the permission sentence is refused
        await js("cpName.value = 'Tunde Bello'; cpName.dispatchEvent(new Event('input')); cpGender.value = 'm'; cpAgree.checked = true;");
        await js(`(async () => { copyRec = await fetch(${JSON.stringify('file://' + path.join(out, 'no-consent.wav'))}).then((r) => r.blob()).then((b) => keep(b, 'voice-note')); copyReady(); })()`);
        await js("cpAdd.click()");
        await until("/not found|ready/.test(cpStatus.innerText) || document.getElementById('error').innerText", 300);
        console.log('NO CONSENT ->', await js('cpStatus.innerText'), await err());
        await js(`(async () => { copyRec = await fetch(${JSON.stringify('file://' + path.join(out, 'consent.wav'))}).then((r) => r.blob()).then((b) => keep(b, 'voice-note')); cpAgree.checked = true; copyReady(); })()`);
        await wait(1500);
        await js("cpAdd.click()");
        await until("/✓/.test(cpStatus.innerText) || /not found/.test(cpStatus.innerText) && false || document.getElementById('error').innerText", 300);
        console.log('CONSENT ->', await js('cpStatus.innerText'), await err());
        await shot('3-copied.png');
        // own recording for chapter 2
        const n = await js("abInfo.chapters.map((c) => c.n + ':' + c.title).join(', ')");
        console.log('CHAPTERS', n);
        await js(`(async () => { own[2] = await fetch(${JSON.stringify('file://' + path.join(out, 'own-chapter.wav'))}).then((r) => r.blob()).then((b) => keep(b, 'chapter-2')); drawChapters(); })()`);
        await wait(1500);
        // English with the copied voice
        await js("const s = document.querySelector('.ab-lang select'); s.value = [...s.options].find((o) => o.value.startsWith('copy:')).value;");
        const t = Date.now();
        await js("abStart.click()");
        await wait(4000); await shot('4-working.png');
        await until("!abDone.classList.contains('hidden') || document.getElementById('error').innerText", 900);
        console.log('MADE in', ((Date.now() - t) / 1000).toFixed(1), 's', await js('abDone.innerText'), await err());
        await shot('5-done.png');
        const dir = path.join(app.getPath('documents'));
        const find = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? find(path.join(d, e.name)) : [path.join(d, e.name)]));
        console.log('FILES', find(dir).filter((f) => f.includes('Audiobook')).map((f) => path.relative(dir, f)).join('\n'));
      } catch (e) { console.log('FAIL', e.stack || e); }
      app.exit(0);
    });
  });
})();
