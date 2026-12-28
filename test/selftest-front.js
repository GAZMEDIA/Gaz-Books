// Drives the cover editors (front words, spine, back look) like a person would:
//   electron test/selftest-audiobook.js <voices folder> <outdir>
// Makes a short English book, opens "Make an audiobook", adds a copied voice
// from a recording that starts with the permission sentence (and one that
// doesn't), then makes the audiobook with a ready-made voice, a copied voice
// and the author's own recording for one chapter. Screenshots land in <outdir>.
const { app, dialog } = require('electron');
const path = require('path');
const fs = require('fs');
const [out] = process.argv.slice(-1);
fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(out, { recursive: true });
app.setPath('userData', path.join(out, 'userdata'));
app.setPath('documents', path.join(out, 'documents'));
fs.mkdirSync(path.join(out, 'userdata'), { recursive: true });
const title = 'The Lamp on the Hill';
const book = path.join(out, 'lamp.md');
fs.writeFileSync(book, `# ${title}\n\nby Ada Okafor\n\n## Chapter One\n\nThe lamp on the hill had burned for a hundred years. Every evening the keeper climbed the stone steps and lit it, and every evening the town below looked up and felt safe.\n\nOne night the keeper did not come.\n\n## Chapter Two\n\nAmara found the old man asleep by his fire. She took the matches from his table and climbed the hill herself. When the light came on, the whole town cheered, and nobody ever knew it was a girl of twelve who had lit it.\n`);
dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [book] });
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  require('./signed-in')(app.getPath('userData'));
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
        await js(`bTitle.value = ${JSON.stringify(title)}; bAuthor.value = 'Ada Okafor'; bDesc.value = 'A girl lights the lamp on the hill when the keeper does not come.'; bBio.value = 'Ada Okafor writes stories for children.'; dirty = true; 0`);
        await js("bUpdate.click()");
        await until("/Done/.test(bStatus.innerText) || document.getElementById('error').innerText", 180);
        await shot('1-check.png');
        // front: the title in Cinzel, bigger, gold, moved down; author at the top; spine in Cinzel
        await js("fFont.value = 'Cinzel'; fFont.dispatchEvent(new Event('change')); fSize.value = 140; fSize.dispatchEvent(new Event('input')); fColour.value = '#f2d388'; fColour.dispatchEvent(new Event('input')); fNudge.value = 0.5; fNudge.dispatchEvent(new Event('input'));");
        await js("document.querySelector('#fTabs [data-k=author]').click(); fPos.value = 'top'; fPos.dispatchEvent(new Event('change')); fFont.value = 'Montserrat'; fFont.dispatchEvent(new Event('change'));");
        await js("document.querySelector('#fTabs [data-k=spine]').click(); fFont.value = 'Cinzel'; fFont.dispatchEvent(new Event('change')); fColour.value = '#f2d388'; fColour.dispatchEvent(new Event('input'));");
        await wait(3000);
        console.log('FRONT', await js('JSON.stringify(front)'), 'preview', await js("frontImg.src.length"));
        await js("fApply.click()");
        await until("/Done/.test(fStatus.innerText) || document.getElementById('error').innerText", 120);
        console.log('APPLIED', await js('fStatus.innerText'), await err());
        // back: Lora, line spacing, moved down, narrower
        await js("lBodyFont.value = 'Lora'; lBodyFont.dispatchEvent(new Event('change')); lDown.value = 1; lDown.dispatchEvent(new Event('input')); lWidth.value = 80; lWidth.dispatchEvent(new Event('input')); lLine.value = 1.6; lLine.dispatchEvent(new Event('input'));");
        await wait(3000);
        console.log('BACK', await js('JSON.stringify(lookStyle())'));
        await js("lApply.click()");
        await until("/Done/.test(lStatus.innerText) || document.getElementById('error').innerText", 180);
        console.log('BACK APPLIED', await js('lStatus.innerText'), await err());
        fs.writeFileSync(path.join(out, 'wrap.png'), Buffer.from((await js('wrapImg.src')).split(',')[1], 'base64'));
        await shot('2-edited.png');
      } catch (e) { console.log('FAIL', e.stack || e); }
      app.exit(0);
    });
  });
})();
