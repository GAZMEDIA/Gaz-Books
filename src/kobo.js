// The "Kobo Writing Life" folder: every language edition ready for Kobo
// (kobowritinglife.com). Kobo has no public upload API and no book list, so
// GazBook prepares one folder per language with everything Kobo's "Create new
// eBook" pages ask for, in their order, and the author uploads.
// Kobo's pages: kobowritinglife.zendesk.com/hc/en-us/articles/360058975732
//   1 Describe your eBook (details, 3 categories, cover .jpg/.png up to 5 MB)
//   2 Add eBook content (.epub)   3 Rights and distribution   4 Price   5 Publish
const fs = require('fs');
const path = require('path');

const KWL = 'https://www.kobo.com/writinglife';
const isbnOk = (s) => /^97[89]\d{10}$/.test(String(s || '').replace(/[-\s]/g, ''));

// editions: from quick.js; isbns: { en: '978…' } (eBook ISBNs, optional; Kobo gives a free one when empty)
// categories: the author's own (from their marketing kit) or GazBook's; genres: [{ code, name }] (BISAC)
function writeKobo(folder, editions, { isbns = {}, categories = [], genres = [], series = '', fromKit = false } = {}) {
  const kobo = path.join(folder, 'Kobo Writing Life');
  fs.rmSync(kobo, { recursive: true, force: true });
  fs.mkdirSync(kobo, { recursive: true });
  const find = (e, end) => e.files.find((f) => f.endsWith(end));
  // Kobo asks for 3 subject categories: the author's own first, then the closest subjects
  const cats = [...categories, ...genres.map((g) => g.name).filter(Boolean)].filter((c, i, a) => a.indexOf(c) === i).slice(0, 3);
  for (const e of editions) {
    const dir = path.join(kobo, e.name);
    fs.mkdirSync(dir, { recursive: true });
    const epub = find(e, 'Kindle.epub');
    if (epub) fs.copyFileSync(epub, path.join(dir, `${e.base} - ${e.name}.epub`));
    const cover = find(e, 'Kindle cover.jpg');
    let bigCover = false;
    if (cover) {
      fs.copyFileSync(cover, path.join(dir, `${e.base} - ${e.name} - cover.jpg`));
      bigCover = fs.statSync(cover).size > 5 * 1024 * 1024;
    }
    // the author's marketing kit for this language, exactly as it came (or translated the same way)
    for (const f of e.files.filter((x) => path.basename(x).startsWith('Marketing kit'))) fs.copyFileSync(f, path.join(dir, path.basename(f)));
    const isbn = isbnOk(isbns[e.code]) ? String(isbns[e.code]).replace(/[-\s]/g, '') : '';
    fs.writeFileSync(path.join(dir, 'Book details (copy into Kobo).txt'), [
      `KOBO WRITING LIFE — ${e.name.toUpperCase()}`,
      '(Copy each part into the matching box on the "Describe your eBook" page)',
      '',
      `eBook title: ${e.title}`,
      e.subtitle ? `eBook subtitle: ${e.subtitle}` : null,
      series ? `Series name: ${series.replace(/,?\s*(book|volume|vol\.?|part)\s+\w+\s*$/i, '').trim()}` : null,
      series && /\b(book|volume|vol\.?|part)\s+(\w+)\s*$/i.test(series) ? `Series number: ${series.match(/\b(?:book|volume|vol\.?|part)\s+(\w+)\s*$/i)[1]}` : null,
      `Author: ${e.author}`,
      `Publisher name: ${e.author} (or your publishing name)`,
      `eBook language: ${e.name}`,
      isbn ? `eISBN: ${isbn}` : 'eISBN: leave empty (Kobo gives the book a free one)',
      'Public domain: No',
      '',
      'SYNOPSIS',
      e.words.amazonDesc || e.words.desc,
      '',
      cats.length ? `CATEGORIES (choose these ${cats.length}${fromKit ? ', from your marketing kit' : ''}; pick the closest names in Kobo's list)` : null,
      ...cats.map((c, i) => `${i + 1}. ${c}`),
      cats.length ? '' : null,
      'COVER: the .jpg in this folder.' + (bigCover ? ' It is over 5 MB: open it in Paint and save it again as JPG to make it smaller.' : ''),
      'BOOK FILE: the .epub in this folder.',
      fromKit ? 'YOUR MARKETING KIT for this language is in this folder too.' : null,
      '',
      e.words.bio ? 'ABOUT THE AUTHOR (for your Kobo author page)' : null,
      e.words.bio || null,
    ].filter((l) => l !== null).join('\n'));
  }
  fs.writeFileSync(path.join(kobo, 'How to put your books on Kobo.txt'), guide(editions));
  return kobo;
}

function guide(editions) {
  return [
    'HOW TO PUT YOUR BOOKS ON KOBO',
    '',
    `Go to ${KWL} and sign in (or create your free Kobo Writing Life account).`,
    'The first time only: add your payment and tax details (Kobo asks for them before you can set prices).',
    '',
    `Do this for each language folder (${editions.map((e) => e.name).join(', ')}), about 3 minutes each:`,
    '1. Click "eBooks", then "Create new eBook".',
    '2. DESCRIBE YOUR EBOOK: copy the details from "Book details (copy into Kobo).txt": title, subtitle, author, publisher, language, synopsis and the 3 categories. Add the cover .jpg from the folder. Click "Save and continue".',
    '3. ADD EBOOK CONTENT: upload the .epub file from the folder. Click "Next". (Do not click "Edit this eBook" afterwards.)',
    '4. RIGHTS AND DISTRIBUTION: the usual choices are worldwide rights "Yes" and DRM off. Kobo Plus and OverDrive (libraries) are optional extra sales.',
    '5. SET THE PRICE: type your price, then "Add all currencies" to fill in the other countries.',
    '6. Click "Publish". Kobo checks the book; it usually goes on sale within a few days.',
    '',
    'These books were translated with AI tools. If Kobo asks about AI-generated content, answer YES for the translations (and for the cover picture if you made it with AI).',
    'Before you publish a translation, ask someone who reads that language well to read it.',
  ].join('\n');
}

module.exports = { writeKobo, KWL };
