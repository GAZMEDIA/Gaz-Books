// Paperback cover maker. Uses the same sums as Amazon KDP's cover calculator
// (https://kdp.amazon.com/cover-calculator): full cover = back + spine + front
// + 0.125" bleed all round, spine = pages x paper thickness.
// The cover is laid out as HTML; the app prints it to an exact-size PDF.
const path = require('path');
const { pathToFileURL } = require('url');
const { TRIM_SIZES } = require('./kdp');

const BLEED = 0.125;
const PAPER = {
  white: { name: 'Black ink, white paper', inch: 0.002252 },
  cream: { name: 'Black ink, cream paper', inch: 0.0025 },
  'color-standard': { name: 'Standard colour, white paper', inch: 0.002252 },
  'color-premium': { name: 'Premium colour, white paper', inch: 0.002347 },
};
const SPINE_TEXT_MIN_PAGES = 79; // KDP: spine text only for books over 79 pages
const BARCODE = { w: 2, h: 1.2 };
// KDP rejects spine text closer than 0.375 in to the top or bottom edge. Keep
// it 0.375 in inside the trim plus a little extra, so printers never cut it.
const SPINE_EDGE = 0.375;
const SPINE_SAFE = BLEED + SPINE_EDGE + 0.05; // from the page edge (bleed included)

function coverSize({ trim = '6x9', pages = 200, paper = 'white' }) {
  const [tw, th] = TRIM_SIZES[trim] || TRIM_SIZES['6x9'];
  const p = PAPER[paper] || PAPER.white;
  const n = Math.max(24, Math.round(pages / 2) * 2); // KDP counts an even number of pages
  const spine = n * p.inch;
  const width = BLEED + tw + spine + tw + BLEED;
  const height = BLEED + th + BLEED;
  const r = (x) => Math.round(x * 1000) / 1000;
  return {
    trim, trimW: tw, trimH: th, pages: n, paper, paperName: p.name,
    spine: r(spine), width: r(width), height: r(height), bleed: BLEED,
    spineText: n >= SPINE_TEXT_MIN_PAGES,
    back: { x: 0, w: BLEED + tw },
    spineBox: { x: BLEED + tw, w: spine },
    front: { x: BLEED + tw + spine, w: tw + BLEED },
    // Pixels needed for a sharp print at 300 DPI.
    px: { w: Math.ceil(width * 300), h: Math.ceil(height * 300), frontW: Math.ceil((tw + BLEED) * 300) },
  };
}

// KDP US print cost and royalty for black-ink paperbacks (estimate; KDP shows the exact figure).
function printEstimate({ trim = '6x9', pages = 200, listPrice = 0 }) {
  const [tw, th] = TRIM_SIZES[trim] || TRIM_SIZES['6x9'];
  const large = tw > 6.12 || th > 9;
  const cost = pages <= 108 ? (large ? 2.84 : 2.30) : 1.00 + pages * (large ? 0.017 : 0.012);
  const rate = listPrice >= 9.99 ? 0.6 : 0.5;
  const royalty = listPrice ? Math.max(0, listPrice * rate - cost) : 0;
  const r2 = (x) => Math.round(x * 100) / 100;
  return { printCost: r2(cost), royaltyRate: rate, royalty: r2(royalty), minPrice: r2(cost / 0.6) };
}

const esc = (s) => String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const paras = (s) => String(s || '').split(/\n\s*\n|\n/).map((p) => p.trim()).filter(Boolean).map((p) => `<p>${esc(p)}</p>`).join('');

const STYLES = {
  classic: { title: 'Abril', body: 'Crimson', titleCase: 'none', spacing: '0' },
  modern: { title: 'Bebas', body: 'Noto', titleCase: 'uppercase', spacing: '0.03em' },
  elegant: { title: 'Crimson', body: 'Crimson', titleCase: 'uppercase', spacing: '0.12em' },
};

// ---------------------------------------------------------------- the back cover's look
// Ready-made back covers. The author picks one, then can change any part in
// the editing panel (sizes, bold, italic, heading, alignment, photo, text box,
// colour). Sizes are in points; 0 means "the usual size for this book size".
const BACK_TEMPLATES = {
  classic: { name: 'Classic', about: 'Description and author together in one box, easy to read.',
    descPt: 0, bioPt: 0, bioBold: false, bioItalic: false, heading: false, align: 'justify', photo: 'm', photoShape: 'round', box: 'auto', layout: 'one' },
  bold: { name: 'Bold', about: 'Bigger words, the author in bold under an "About the author" heading.',
    descPt: 1, bioPt: 1, bioBold: true, bioItalic: false, heading: true, align: 'justify', photo: 'm', photoShape: 'round', box: 'auto', layout: 'one' },
  centred: { name: 'Centred', about: 'Everything centred, a large photo above the author\'s words.',
    descPt: 0, bioPt: 0, bioBold: false, bioItalic: false, heading: true, align: 'center', photo: 'l', photoShape: 'round', box: 'auto', layout: 'one' },
  light: { name: 'Light panel', about: 'A cream panel with dark words: clear on any picture.',
    descPt: 0, bioPt: 0, bioBold: false, bioItalic: false, heading: true, align: 'justify', photo: 'm', photoShape: 'square', box: 'light', layout: 'one' },
  spotlight: { name: 'Author spotlight', about: 'The author gets a panel of their own, with a large photo.',
    descPt: 0, bioPt: 0.5, bioBold: false, bioItalic: false, heading: true, align: 'justify', photo: 'l', photoShape: 'round', box: 'auto', layout: 'two' },
  minimal: { name: 'Minimal', about: 'No box, a big top line, words straight on the cover.',
    descPt: 0, bioPt: 0, bioBold: false, bioItalic: false, heading: false, align: 'left', photo: 's', photoShape: 'round', box: 'none', layout: 'one', bigTag: true },
  elegant: { name: 'Elegant', about: 'Centred, a thin double frame, spaced capital heading and a fine line.',
    descPt: 0, bioPt: 0, heading: true, caps: true, align: 'center', photo: 'm', photoShape: 'round', box: 'auto', frame: 'double', divider: true, font: 'book' },
  modern: { name: 'Modern', about: 'Clean plain letters, square photo and a coloured bar.',
    descPt: 0, bioPt: 0, heading: true, caps: true, align: 'left', photo: 'm', photoShape: 'square', box: 'dark', font: 'clean', accent: '#e8731a', frame: 'bar' },
  magazine: { name: 'Magazine', about: 'A big first paragraph, a line, then the author in a side panel.',
    descPt: 0, bioPt: 0, heading: true, align: 'justify', photo: 'l', photoShape: 'round', box: 'auto', layout: 'two', lead: true, divider: true },
  framed: { name: 'Framed', about: 'A dark box with a thin frame around the words.',
    descPt: 0, bioPt: 0, heading: true, align: 'justify', photo: 'm', photoShape: 'round', box: 'dark', frame: 'line' },
  faith: { name: 'Faith', about: 'Centred, warm gold heading and lines, gentle italic author words.',
    descPt: 0.5, bioPt: 0, bioItalic: true, heading: true, align: 'center', photo: 'm', photoShape: 'round', box: 'auto', accent: '#d9b45a', divider: true, frame: 'corners' },
  children: { name: "Children's", about: 'Big friendly words, a large photo and a soft cream box.',
    descPt: 1.5, bioPt: 1, bioBold: true, heading: true, align: 'left', photo: 'l', photoShape: 'round', box: 'light', rounded: true, font: 'clean' },
  thriller: { name: 'Thriller', about: 'Tall capital top line, red accent, dark box, sharp edges.',
    descPt: 0, bioPt: 0, heading: true, caps: true, align: 'left', photo: 'm', photoShape: 'square', box: 'dark', accent: '#d23b2f', bigTag: true, frame: 'bar', tagFont: 'tall' },
  romance: { name: 'Romance', about: 'Soft rose accent, centred, gentle corners and italic author words.',
    descPt: 0, bioPt: 0, bioItalic: true, heading: true, align: 'center', photo: 'm', photoShape: 'round', box: 'auto', accent: '#f0a6b8', frame: 'corners', rounded: true },
  business: { name: 'Business', about: 'Plain and clear for non-fiction: left aligned, blue bar, square photo.',
    descPt: 0, bioPt: 0, heading: true, caps: true, align: 'left', photo: 's', photoShape: 'square', box: 'light', accent: '#1f5fa8', frame: 'bar', font: 'clean', divider: true },
  gold: { name: 'Gold edge', about: 'A gold frame and gold heading on a dark box: rich and classic.',
    descPt: 0, bioPt: 0, bioBold: false, heading: true, caps: true, align: 'justify', photo: 'm', photoShape: 'round', box: 'dark', accent: '#d4af37', frame: 'double' },
  big: { name: 'Easy to read', about: 'The largest words for older readers, nothing fancy.',
    descPt: 2, bioPt: 2, heading: true, align: 'left', photo: 'm', photoShape: 'round', box: 'dark', font: 'clean' },
};
const BACK_DEFAULTS = { descPt: 0, bioPt: 0, bioBold: false, bioItalic: false, heading: false, caps: false, align: 'justify', photo: 'm', photoShape: 'round', box: 'auto', layout: 'one',
  bigTag: false, frame: 'none', divider: false, lead: false, font: 'book', accent: '', rounded: false, tagFont: '',
  bodyFont: '', lineGap: 0, tagPt: 0, moveDown: 0, width: 100, bioGap: 0 };
for (const k of Object.keys(BACK_TEMPLATES)) BACK_TEMPLATES[k] = { ...BACK_DEFAULTS, ...BACK_TEMPLATES[k] };
const BACK_KEYS = ['descPt', 'bioPt', 'bioBold', 'bioItalic', 'heading', 'headingText', 'align', 'photo', 'photoShape', 'box', 'ink', 'layout', 'bigTag',
  'caps', 'frame', 'divider', 'lead', 'font', 'accent', 'rounded', 'tagFont',
  'bodyFont', 'lineGap', 'tagPt', 'moveDown', 'width', 'bioGap'];

// The look to use: the template, with every part the author changed on top.
// Sizes come back in points for this book size.
function backLook(back = {}, trimW = 6) {
  const t = BACK_TEMPLATES[back.template] || BACK_TEMPLATES.classic;
  const out = { template: BACK_TEMPLATES[back.template] ? back.template : 'classic', ...t, headingText: 'About the author', ink: '' };
  for (const k of BACK_KEYS) if (back[k] !== undefined && back[k] !== null && back[k] !== '') out[k] = back[k];
  const base = trimW < 5.6 ? 10.5 : 11.5;
  // a size under 6 is a change from the usual size (the template's); 6 and up is the size itself
  const pt = (v, usual) => (Number(v) >= 6 ? Number(v) : usual + (Number(v) || 0));
  out.descPt = Math.min(16, pt(out.descPt, base));
  out.bioPt = Math.min(16, pt(out.bioPt, base - 0.5));
  return out;
}

function backCss(L, { ink, wrap, img, st, s }) {
  const photo = { s: 0.65, m: 0.9, l: 1.2 }[L.photo] || 0.9;
  const radius = L.photoShape === 'square' ? '0.06in' : '50%';
  const colour = L.ink || (L.box === 'light' ? '#24201c' : ink);
  const box = { light: 'rgba(253,249,240,.93)', dark: 'rgba(0,0,0,.55)', none: 'transparent' }[L.box] || (wrap && img ? 'rgba(0,0,0,.42)' : 'transparent');
  const centred = L.align === 'center';
  return `
.back .box{background:${box};color:${colour}}
.back .blurb p{font-size:${L.descPt}pt;text-align:${L.align}}
.back .tag{text-align:${centred ? 'center' : 'left'}${L.bigTag ? `;font-size:${Math.min(0.34, s.trimW * 0.058)}in` : ''}}
.back .bio{font-size:${L.bioPt}pt;font-style:${L.bioItalic ? 'italic' : 'normal'};font-weight:${L.bioBold ? 700 : 400};opacity:1;text-align:${L.align}}
.back .bio p{margin-bottom:0.06in}
.back .bio h4{font-family:${st.title},serif;font-weight:normal;font-style:normal;font-size:${(L.bioPt + 2.5).toFixed(1)}pt;margin:0 0 0.08in;letter-spacing:.04em;text-align:${centred ? 'center' : 'left'}}
.back .bio .ap{width:${photo}in;height:${photo}in;border-radius:${radius};border-color:${colour}${centred ? ';float:none;display:block;margin:0 auto 0.12in' : ''}}
${L.layout === 'two' ? `.back .bio{margin-top:0.26in;padding:0.18in 0.2in;border-left:0.06in solid ${colour};background:${L.box === 'light' ? 'rgba(0,0,0,.05)' : 'rgba(255,255,255,.08)'};border-radius:0.04in}` : ''}
${L.box === 'none' ? '.back .box{padding-left:0;padding-right:0}' : ''}
${extraCss(L, colour, st)}`;
}

// The newer parts of a look: letters, frames, lines, colour accent.
function extraCss(L, colour, st) {
  const acc = L.accent || colour;
  const font = { clean: 'Noto', serif: 'Noto', book: '' }[L.font] || '';
  const out = [];
  if (font) out.push(`.back .blurb,.back .bio{font-family:${font},serif}`);
  if (L.font === 'clean') out.push('.back .blurb p,.back .bio{line-height:1.42;letter-spacing:.005em}');
  out.push(`.back .bio h4{color:${acc}${L.caps ? ';text-transform:uppercase;letter-spacing:.16em;font-size:' + (L.bioPt + 1).toFixed(1) + 'pt' : ''}${L.font === 'clean' && L.caps ? ';font-family:Bebas,sans-serif;font-size:' + (L.bioPt + 4).toFixed(1) + 'pt;letter-spacing:.08em' : ''}}`);
  if (L.accent) out.push(`.back .tag{color:${acc}}.back .bio .ap{border-color:${acc}}`);
  if (L.tagFont === 'tall') out.push('.back .tag{font-family:Bebas,sans-serif;text-transform:uppercase;letter-spacing:.03em;line-height:1}');
  if (L.rounded) out.push('.back .box{border-radius:0.18in}');
  if (L.frame === 'line') out.push(`.back .box{border:0.012in solid ${acc}}`);
  if (L.frame === 'double') out.push(`.back .box{border:0.035in double ${acc};outline:0.01in solid ${acc};outline-offset:-0.09in}`);
  if (L.frame === 'bar') out.push(`.back .box{border-top:0.07in solid ${acc}}`);
  if (L.frame === 'corners') out.push(`.back .box{background-image:linear-gradient(${acc},${acc}),linear-gradient(${acc},${acc}),linear-gradient(${acc},${acc}),linear-gradient(${acc},${acc}),linear-gradient(${acc},${acc}),linear-gradient(${acc},${acc}),linear-gradient(${acc},${acc}),linear-gradient(${acc},${acc});background-repeat:no-repeat;background-size:0.45in 0.015in,0.015in 0.45in,0.45in 0.015in,0.015in 0.45in,0.45in 0.015in,0.015in 0.45in,0.45in 0.015in,0.015in 0.45in;background-position:0.08in 0.08in,0.08in 0.08in,calc(100% - 0.08in) 0.08in,calc(100% - 0.08in) 0.08in,0.08in calc(100% - 0.08in),0.08in calc(100% - 0.08in),calc(100% - 0.08in) calc(100% - 0.08in),calc(100% - 0.08in) calc(100% - 0.08in)}`);
  if (L.divider) out.push(`.back .bio{border-top:0.012in solid ${acc};padding-top:0.16in}${L.align === 'center' ? '' : ''}`);
  // the author's own fine tuning: any font, line spacing, top-line size, where the box sits and how wide it is
  if (L.bodyFont) out.push(`.back .blurb,.back .bio{font-family:"${L.bodyFont}",${font || 'Crimson'},serif}`);
  if (Number(L.lineGap)) out.push(`.back .blurb p,.back .bio{line-height:${Number(L.lineGap)}}`);
  if (Number(L.tagPt)) out.push(`.back .tag{font-size:${Number(L.tagPt)}pt}`);
  if (Number(L.moveDown)) out.push(`.back .box{margin-top:${Number(L.moveDown)}in;max-height:calc(var(--boxh) - ${Number(L.moveDown)}in)}`);
  if (Number(L.width) && Number(L.width) < 100) out.push(`.back .box{right:auto;width:calc((100% - ${0.25 + BLEED + 0.25}in) * ${Number(L.width) / 100})${L.align === 'center' ? ';left:0;right:0;margin-left:auto;margin-right:auto' : ''}}`);
  if (Number(L.bioGap)) out.push(`.back .bio{margin-top:${Number(L.bioGap)}in}`);
  if (L.lead) out.push(`.back .blurb p:first-child{font-size:${(L.descPt + 2.5).toFixed(1)}pt;font-style:italic;line-height:1.25;text-align:left}`);
  return out.join('\n');
}

// The words of a design card (see src/cover-design.js) as CSS.
function designCss(D, s) {
  const W = s.trimW;
  const sizes = { title: { small: 0.075, medium: 0.095, large: 0.12, huge: 0.15 }, sub: { small: 0.036, medium: 0.046, large: 0.056, huge: 0.066 }, author: { small: 0.036, medium: 0.046, large: 0.06, huge: 0.07 } };
  const spacing = { tight: '-0.01em', normal: '0.01em', wide: '0.14em' };
  const cases = { upper: 'uppercase', lower: 'lowercase', title: 'none', normal: 'none' };
  const effect = (e) => ({
    shadow: 'text-shadow:0 0.02in 0.09in rgba(0,0,0,.6)',
    glow: `text-shadow:0 0 0.12in ${e.colour}aa,0 0.02in 0.08in rgba(0,0,0,.5)`,
    outline: '-webkit-text-stroke:0.012in rgba(0,0,0,.7);paint-order:stroke fill;text-shadow:0 0.02in 0.06in rgba(0,0,0,.45)',
    none: 'text-shadow:none',
  }[e.effect] || 'text-shadow:0 0.02in 0.09in rgba(0,0,0,.6)');
  const rule = (sel, e, kind) => `${sel}{font-family:"${e.font}",serif;font-weight:${e.weight};font-style:${e.style};color:${e.colour};font-size:${((sizes[kind][e.size] || sizes[kind].medium) * W * (Number(e.scale) || 1)).toFixed(3)}in;position:relative;top:${Number(e.nudge) || 0}in;letter-spacing:${spacing[e.spacing] || spacing.normal};text-transform:${cases[e.case] || 'none'};text-align:${e.align || 'center'};line-height:1.05;${effect(e)}}`;
  return [
    `.lay{position:absolute;left:0.35in;right:${BLEED + 0.35}in;top:${BLEED + 0.5}in;bottom:${BLEED + 0.45}in;display:flex;flex-direction:column;overflow:hidden}`,
    '.g-top,.g-bot{flex:0 0 auto}.g-mid{flex:1 1 auto;display:flex;flex-direction:column;justify-content:center;min-height:0}',
    rule('.lay h1', D.title, 'title'), '.lay h1{font-size-adjust:none}',
    D.subtitle ? rule('.lay h2', D.subtitle, 'sub') : '', '.lay h2{margin-top:0.16in;line-height:1.2}',
    rule('.lay .da', D.author, 'author'), '.lay .da{margin:0.1in 0}',
    D.shade ? '.front .shade{display:block}' : '',
    D.spine ? `.spine .w{font-family:"${D.spine.font}",serif;font-weight:${D.spine.weight || 400};font-style:${D.spine.style || 'normal'};color:${D.spine.colour};letter-spacing:${spacing[D.spine.spacing] || '0.08em'};text-transform:${cases[D.spine.case] || 'uppercase'}}` : '',
  ].join('\n');
}

// spec: { size, title, subtitle, author, tagline, blurb, bio, authorPhoto (data URL), image (file path or data URL),
//         imageMode: 'wrap' | 'front', bg, ink, style, guides,
//         design (from a Gemini design card: fonts, colours, places; src/cover-design.js),
//         frontReady (the picture is a finished front cover with its own words: nothing is written on it) }
function coverHtml(spec) {
  const s = spec.size;
  const st = STYLES[spec.style] || STYLES.classic;
  const D = frontDesign(spec, st);
  const fontDir = path.join(__dirname, '..', 'fonts');
  const font = (name, file) => `@font-face{font-family:${name};src:url("${pathToFileURL(path.join(fontDir, file)).href}")}`;
  const img = spec.image ? (spec.image.startsWith('data:') ? spec.image : pathToFileURL(spec.image).href) : '';
  const bg = (D && D.back.bg) || spec.bg || '#1d2433';
  const ink = (D && D.back.ink) || spec.ink || '#ffffff';
  const wrap = spec.imageMode !== 'front';
  const safe = BLEED + 0.25; // keep words well inside the trim
  const look = backLook(spec.back, s.trimW);
  const spineWords = s.spineText ? `${esc(spec.title)}<span class="sep"></span>${esc(spec.author)}` : '';
  const guides = spec.guides ? `
<div class="g" style="left:${BLEED}in;top:${BLEED}in;right:${BLEED}in;bottom:${BLEED}in;border:1px dashed #f0f"></div>
<div class="g" style="left:${s.spineBox.x}in;width:${s.spine}in;top:0;bottom:0;border-left:1px dashed #0ff;border-right:1px dashed #0ff"></div>
<div class="g" style="left:${s.spineBox.x}in;width:${s.spine}in;top:${SPINE_SAFE}in;bottom:${SPINE_SAFE}in;border:1px dotted #ff0"></div>
<div class="g" style="left:${safe}in;top:${safe}in;width:${s.trimW - 0.5}in;bottom:${safe}in;border:1px dotted #ff0"></div>
<div class="g" style="left:${s.front.x + 0.25}in;top:${safe}in;width:${s.trimW - 0.5}in;bottom:${safe}in;border:1px dotted #ff0"></div>` : '';

  return `<!doctype html><html><head><meta charset="utf-8"><style>
${font('Abril', 'AbrilFatface-Regular.ttf')}${font('Bebas', 'BebasNeue-Regular.ttf')}
${font('Crimson', 'CrimsonText-Regular.ttf')}@font-face{font-family:Crimson;font-style:italic;src:url("${pathToFileURL(path.join(fontDir, 'CrimsonText-Italic.ttf')).href}")}
${font('Noto', 'NotoSerif-Regular.ttf')}
${require('./cover-design').fontFaceCss(D, (f) => pathToFileURL(f).href, [...(look.bodyFont ? [look.bodyFont] : []), ...(spec.measured ? Object.values(measuredElements(spec)).map((e) => e.font) : [])])}
@page{size:${s.width}in ${s.height}in;margin:0}
*{box-sizing:border-box;margin:0;padding:0}
html,body{width:${s.width}in;height:${s.height}in;overflow:hidden;-webkit-print-color-adjust:exact;print-color-adjust:exact}
body{position:relative;background:${bg};color:${ink};font-family:${st.body},serif}
.art{position:absolute;top:0;bottom:0;background:url("${img}") center/cover no-repeat}
.panel{position:absolute;top:0;bottom:0}
.front .shade{position:absolute;inset:0;background:linear-gradient(180deg,rgba(0,0,0,.55) 0%,rgba(0,0,0,0) 38%,rgba(0,0,0,0) 62%,rgba(0,0,0,.6) 100%)}
.front .t{position:absolute;left:0.4in;right:${BLEED + 0.4}in;top:${BLEED + 0.7}in;text-align:center}
.front h1{font-family:${st.title},serif;font-weight:normal;font-size:${Math.min(0.62, s.trimW * 0.105)}in;line-height:1.05;text-transform:${st.titleCase};letter-spacing:${st.spacing};text-shadow:0 0.02in 0.08in rgba(0,0,0,.5)}
.front h2{font-style:italic;font-weight:normal;font-size:${Math.min(0.24, s.trimW * 0.042)}in;margin-top:0.18in;text-shadow:0 0.01in 0.05in rgba(0,0,0,.6)}
.front .a{position:absolute;left:0.4in;right:${BLEED + 0.4}in;bottom:${BLEED + 0.6}in;text-align:center;font-family:${st.title},serif;font-size:${Math.min(0.3, s.trimW * 0.05)}in;letter-spacing:.14em;text-transform:uppercase;text-shadow:0 0.01in 0.05in rgba(0,0,0,.6)}
.spine .in{position:absolute;left:0;right:0;top:${SPINE_SAFE}in;bottom:${SPINE_SAFE}in;display:flex;align-items:center;justify-content:center;overflow:hidden}
.spine .w{writing-mode:vertical-rl;white-space:nowrap;font-family:${st.title},serif;font-size:${(Math.max(0.08, Math.min(0.3, (s.spine - 0.125) * 0.62)) * (D && D.spine && Number(D.spine.scale) || 1)).toFixed(3)}in;letter-spacing:.08em;text-transform:uppercase}
.spine .sep{display:inline-block;height:0.35in}
.back .box{--boxh:${(s.height - safe - (BLEED + 0.25 + BARCODE.h + 0.2)).toFixed(3)}in;position:absolute;left:${safe}in;right:${0.25}in;top:${safe}in;max-height:var(--boxh);overflow:hidden;background:${wrap && img ? 'rgba(0,0,0,.42)' : 'transparent'};padding:0.28in 0.3in;border-radius:0.04in}
.back .tag{font-family:${st.title},serif;font-size:${Math.min(0.26, s.trimW * 0.045)}in;line-height:1.15;margin-bottom:0.16in;text-transform:${st.titleCase === 'uppercase' ? 'uppercase' : 'none'}}
.back .blurb p{font-size:${s.trimW < 5.6 ? 10.5 : 11.5}pt;line-height:1.38;margin-bottom:0.09in;text-align:justify}
.back .bio{margin-top:0.18in;font-style:italic;font-size:${s.trimW < 5.6 ? 9 : 10}pt;line-height:1.35;opacity:.9;overflow:hidden}
.back .bio .ap{float:left;width:0.85in;height:0.85in;object-fit:cover;border-radius:50%;margin:0.02in 0.16in 0.06in 0;border:0.03in solid ${ink}}
.barcode{position:absolute;right:0.25in;bottom:${BLEED + 0.25}in;width:${BARCODE.w}in;height:${BARCODE.h}in;background:#fff;color:#999;font:8pt sans-serif;display:flex;align-items:center;justify-content:center}
.g{position:absolute;pointer-events:none}
${D ? designCss(D, s) : ''}
${backCss(look, { ink, wrap, img, st, s })}
${D && !D.spine ? `.spine .w{font-family:"${D.title.font}",serif;font-weight:${D.title.weight};color:${D.back.accent || D.title.colour}}` : ''}
${D ? `
.back .tag{font-family:"${D.title.font}",serif;font-weight:${D.title.weight};color:${D.back.accent || D.title.colour};text-transform:none}` : ''}
</style></head><body>
${img && wrap ? `<div class="art" style="left:0;right:0"></div>` : ''}
${img && !wrap ? `<div class="art" style="left:${s.front.x}in;width:${s.front.w}in"></div>` : ''}
<div class="panel back" style="left:0;width:${s.back.w}in">
  <div class="box">${spec.tagline ? `<div class="tag">${esc(spec.tagline)}</div>` : ''}<div class="blurb">${paras(spec.blurb)}</div>${spec.bio || spec.authorPhoto ? `<div class="bio">${spec.authorPhoto ? `<img class="ap" src="${spec.authorPhoto}" alt="">` : ''}${look.heading && spec.bio ? `<h4>${esc(spec.bioHeading || look.headingText)}</h4>` : ''}${paras(spec.bio)}</div>` : ''}</div>
  <div class="barcode">${spec.guides ? 'Barcode area (KDP adds it)' : ''}</div>
</div>
<div class="panel spine" style="left:${s.spineBox.x}in;width:${s.spine}in">${spineWords ? `<div class="in"><div class="w">${spineWords}</div></div>` : ''}</div>
<div class="panel front" style="left:${s.front.x}in;width:${s.front.w}in">
${spec.frontReady && img ? '' : spec.measured && img ? measuredFront(spec, s) : D ? `${img ? '<div class="shade" style="display:none"></div>' : ''}${designedFront(spec, D)}` : `  ${img ? '<div class="shade"></div>' : ''}
  <div class="t"><h1>${esc(spec.title)}</h1>${spec.subtitle ? `<h2>${esc(spec.subtitle)}</h2>` : ''}</div>
  <div class="a">${esc(spec.author)}</div>`}
</div>
${guides}
<script>
// Longer languages (German runs about 30% longer than English): shrink the
// words a little at a time until they fit, so nothing is ever cut off.
(function () {
  function shrink(el, sel, ok, min) {
    if (!el) return;
    var parts = sel ? el.querySelectorAll(sel) : [el];
    for (var k = 0; k < 40 && !ok(); k++) {
      for (var i = 0; i < parts.length; i++) {
        var fs = parseFloat(getComputedStyle(parts[i]).fontSize);
        parts[i].style.fontSize = (fs * 0.95) + 'px';
      }
      if (parts.length && parseFloat(getComputedStyle(parts[0]).fontSize) < min) break;
    }
  }
  function fit() {
    var box = document.querySelector('.back .box');
    shrink(box, '.tag, .blurb p, .bio p, .bio h4', function () { return box.scrollHeight <= box.clientHeight + 1; }, 8);
    var h1 = document.querySelector('.front h1');
    var lh = h1 && parseFloat(getComputedStyle(h1).lineHeight);
    shrink(h1, '', function () { return h1.scrollWidth <= h1.clientWidth + 1 && h1.offsetHeight <= lh * 4.2; }, 14);
    var lay = document.querySelector('.lay');
    if (lay) { // a Gemini design: everything must fit on the front
      var au = lay.querySelector('.da');
      shrink(au, '', function () { return au.scrollWidth <= au.clientWidth + 1; }, 8);
      shrink(lay, 'h1, h2', function () { return lay.scrollHeight <= lay.clientHeight + 1; }, 10);
    }
    // a copied cover (measured): longer words wrap like the original; if they get too tall or too wide, smaller
    var ms = document.querySelectorAll('.front .m');
    for (var q = 0; q < ms.length; q++) (function (m) {
      var maxH = parseFloat(m.getAttribute('data-maxh')) * 96;
      shrink(m, '', function () { return m.scrollWidth <= m.clientWidth + 1 && (!maxH || m.offsetHeight <= maxH + 1); }, 6);
    })(ms[q]);
    var sp = document.querySelector('.spine .w');
    // the spine words must stay inside the safe box (0.375 in from top and bottom)
    shrink(sp, '', function () { return sp.scrollHeight <= sp.parentNode.clientHeight; }, 4);
  }
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(fit); else window.addEventListener('load', fit);
})();
</script>
</body></html>`;
}

// The front words placed as the design card says: top, middle or bottom.
// The front's words as a design (see designCss): a Gemini design card, the
// author's own changes from the front editor (spec.front), or both.
// spec.front: { title, subtitle, author, spine: { font, weight, style, colour, scale, nudge,
//   position, align, case, spacing, effect } } (any part may be left out), shade: true/false
const STYLE_FONTS = { Abril: 'Abril Fatface', Bebas: 'Bebas Neue', Crimson: 'Cormorant Garamond', Noto: 'Merriweather' };
function defaultDesign(spec, st) {
  const ink = spec.ink || '#ffffff';
  const titleFont = STYLE_FONTS[st.title] || 'Playfair Display';
  return {
    title: { font: titleFont, weight: 400, style: 'normal', colour: ink, position: 'top', align: 'center', case: st.titleCase === 'uppercase' ? 'upper' : 'normal', size: 'large', spacing: st.spacing && st.spacing !== '0' ? 'wide' : 'normal', effect: 'shadow' },
    subtitle: { font: 'EB Garamond', weight: 500, style: 'italic', colour: ink, position: 'top', align: 'center', case: 'normal', size: 'small', spacing: 'normal', effect: 'shadow' },
    author: { font: titleFont, weight: 400, style: 'normal', colour: ink, position: 'bottom', align: 'center', case: 'upper', size: 'medium', spacing: 'wide', effect: 'shadow' },
    back: { bg: spec.bg || '', ink: spec.ink || '', accent: '' },
    shade: true,
  };
}
function frontDesign(spec, st) {
  const f = spec.front && Object.keys(spec.front).length ? spec.front : null;
  if (!f) return spec.design || null;
  const base = spec.design || defaultDesign(spec, st);
  const D = { ...base, back: { ...base.back } };
  for (const k of ['title', 'subtitle', 'author']) D[k] = { ...(base[k] || base.title), ...(f[k] || {}) };
  if (f.spine) D.spine = { font: D.title.font, weight: D.title.weight, colour: D.back.accent || D.title.colour, ...f.spine };
  if (f.shade !== undefined) D.shade = !!f.shade;
  return D;
}

function designedFront(spec, D) {
  const titleBlock = `<div class="tb"><h1>${esc(spec.title)}</h1>${spec.subtitle ? `<h2>${esc(spec.subtitle)}</h2>` : ''}</div>`;
  const author = spec.author ? `<div class="da">${esc(spec.author)}</div>` : '';
  const tp = D.title.position || 'top';
  const ap = D.author.position === 'top' ? 'top' : 'bottom';
  const top = (ap === 'top' ? author : '') + (tp === 'top' ? titleBlock : '');
  const mid = tp === 'middle' ? titleBlock : '';
  const bot = (tp === 'bottom' ? titleBlock : '') + (ap === 'bottom' ? author : '');
  return `  <div class="lay"><div class="g-top">${top}</div><div class="g-mid">${mid}</div><div class="g-bot">${bot}</div></div>`;
}

// A cover copied from a finished front cover (src/cover-measure.js): each language's
// words in the same place, size, font, colour and spacing as the original.
// The front editor's changes (spec.front) still apply on top.
function measuredElements(spec) {
  const M = spec.measured; const f = spec.front || {};
  const out = {};
  for (const [k, e0] of Object.entries(M.elements || {})) {
    const c = f[k] || {};
    out[k] = { ...e0, ...(c.font ? { font: c.font } : {}), ...(c.weight ? { weight: c.weight } : {}), ...(c.style ? { style: c.style } : {}), ...(c.colour ? { colour: c.colour } : {}),
      ...(c.case ? { case: c.case } : {}), scale: Number(c.scale) || 1, nudge: Number(c.nudge) || 0 };
  }
  return out;
}
function measuredFront(spec, s) {
  const M = spec.measured;
  const fw = s.front.w; const fh = s.height;
  // where the picture sits on the front (drawn like CSS "cover", centred)
  const sc = Math.max(fw / M.aspect, fh); const dw = M.aspect * sc; const dh = sc;
  const ox = (fw - dw) / 2; const oy = (fh - dh) / 2;
  const X = (fx) => ox + fx * dw; const Y = (fy) => oy + fy * dh;
  const els = measuredElements(spec);
  const texts = { title: spec.title, subtitle: spec.subtitle, author: spec.author };
  const safeL = 0.3; const safeR = s.trimW - 0.3; // inside the trim, away from the spine fold
  const order = [...Object.entries(els).map(([k, e]) => ({ k, top: Y(e.top), bottom: Y(e.bottom) })), ...(M.rules || []).map((r) => ({ k: 'rule', top: Y(r.top), bottom: Y(r.top + r.height) }))].sort((a, b) => a.top - b.top);
  const parts = [];
  for (const [k, e] of Object.entries(els)) {
    const text = texts[k];
    if (!text) continue;
    const S = e.size * dw * e.scale; // font size, inches
    const L = (e.lines > 1 ? e.lineGap : 1.15) * S;
    const off = (L - (e.fa + e.fd) * S) / 2 + e.fa * S - e.inkTop * S; // line box top to the top of the capitals
    const multi = e.lines > 1;
    const cx = X(e.cx);
    const half = Math.min(cx - safeL, safeR - cx);
    const width = multi ? Math.min(2 * half, Math.max(e.width * dw * 1.08, S * 3)) : 2 * half;
    const left = e.align === 'left' ? Math.max(safeL, X(e.left)) : e.align === 'right' ? Math.max(safeL, X(e.right) - width) : cx - width / 2;
    const i = order.findIndex((o) => o.k === k);
    const below = order[i + 1]; const above = order[i - 1];
    const fromBottom = e.top > 0.55; // low on the cover: extra lines grow upwards
    const room = fromBottom ? (Y(e.bottom) - (above ? above.bottom + 0.12 : 0.4)) : ((below ? below.top - 0.12 : fh - 0.45) - Y(e.top));
    const maxH = multi ? Math.max(room, (Y(e.bottom) - Y(e.top)) * 1.1) + off : 0;
    const pos = fromBottom ? `bottom:${(fh - (Y(e.bottom) + (L - (e.fa + e.fd) * S) / 2 + e.fd * S) - e.nudge).toFixed(3)}in` : `top:${(Y(e.top) - off + e.nudge).toFixed(3)}in`;
    const stroke = e.outline ? `-webkit-text-stroke:${(S * 0.05).toFixed(3)}in ${e.outline};paint-order:stroke fill;` : '';
    parts.push(`<div class="m m-${k}" data-maxh="${maxH.toFixed(3)}" style="position:absolute;${pos};left:${left.toFixed(3)}in;width:${width.toFixed(3)}in;font-family:'${e.font}',serif;font-weight:${e.weight};font-style:${e.style};font-size:${S.toFixed(3)}in;line-height:${(L / S).toFixed(3)};letter-spacing:${e.spacing.toFixed(3)}em;color:${e.colour};text-align:${e.align};text-transform:${e.case === 'upper' ? 'uppercase' : 'none'};white-space:${multi ? 'normal' : 'nowrap'};overflow:visible;${stroke}text-shadow:0 ${(S * 0.03).toFixed(3)}in ${(S * 0.12).toFixed(3)}in rgba(0,0,0,.45)">${esc(text)}</div>`);
  }
  for (const r of M.rules || []) parts.push(`<div style="position:absolute;left:${X(r.left).toFixed(3)}in;top:${Y(r.top).toFixed(3)}in;width:${(r.width * dw).toFixed(3)}in;height:${Math.max(0.01, r.height * dh).toFixed(3)}in;background:${r.colour}"></div>`);
  return parts.join('\n');
}
// The measured design as a design card (for the spine, the back cover's line and the front editor).
function measuredDesign(M, back = {}) {
  const el = (e, dflt) => (e ? { font: e.font, weight: e.weight, style: e.style, colour: e.colour, position: e.top < 0.34 ? 'top' : e.top > 0.6 ? 'bottom' : 'middle', align: e.align, case: e.case, size: 'large', spacing: e.spacing > 0.06 ? 'wide' : 'normal', effect: e.outline ? 'outline' : 'shadow', fontKnown: true } : dflt);
  const title = el(M.elements.title, null);
  if (!title) return null;
  const accent = (M.elements.subtitle && M.elements.subtitle.colour !== title.colour ? M.elements.subtitle.colour : '') || ((M.rules || [])[0] || {}).colour || '';
  return { title, subtitle: el(M.elements.subtitle, null), author: el(M.elements.author, { ...title, position: 'bottom' }), back: { bg: back.bg || '', ink: back.ink || '', accent: back.accent || accent } };
}

// Ready-to-copy prompts for any AI picture maker (or ideas for a photo search).
function imagePrompts({ title, genre, mood, setting, details, size }) {
  const ratio = size ? `${size.width.toFixed(2)} x ${size.height.toFixed(2)} inches (about ${size.px.w} x ${size.px.h} pixels)` : 'a wide landscape shape';
  const frontRatio = size ? `${(size.front.w).toFixed(2)} x ${size.height.toFixed(2)} inches (portrait, about ${size.px.frontW} x ${size.px.h} pixels)` : 'a tall portrait shape';
  const what = [setting, details].filter(Boolean).join(', ') || 'a scene from the story';
  const g = genre || 'novel';
  const m = mood || 'atmospheric';
  return {
    wrap: `Book cover artwork for a ${g} called "${title}". ${what}. Mood: ${m}. One continuous wide image that wraps around a paperback: the right half is the front cover with a strong focal point and calm empty sky at the top for the title; the left half is the back cover with soft, low-detail texture so text can sit on it; the middle strip is the spine. Rich colour, cinematic light, high detail, print quality. No text, no letters, no watermark. Shape: ${ratio}.`,
    front: `Front cover illustration for a ${g} book "${title}". ${what}. Mood: ${m}. Strong single focal point in the lower two thirds, quiet space in the top third for the title and at the bottom for the author name. Cinematic light, high detail, print quality. No text, no letters, no watermark. Shape: ${frontRatio}.`,
    back: `Soft background texture for the back cover of a ${g} book "${title}", matching: ${what}. Mood: ${m}. Low detail and gentle contrast so a paragraph of text stays easy to read. No text, no letters. Portrait shape.`,
    search: [setting, g, m].filter(Boolean).join(' ').trim() || title,
  };
}

module.exports = { frontDesign, defaultDesign, measuredDesign, BACK_TEMPLATES, backLook, coverSize, coverHtml, imagePrompts, printEstimate, PAPER, BLEED, BARCODE, SPINE_TEXT_MIN_PAGES, SPINE_EDGE, SPINE_SAFE };
