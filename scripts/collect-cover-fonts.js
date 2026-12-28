// Copies GazBook's cover fonts (free, SIL Open Font License, from the
// @fontsource packages on npm) into fonts/cover/ with a list file, so the
// design card from Gemini can name any of them and every language's cover
// uses exactly that font.
//   cd <folder with the @fontsource packages installed> && node <repo>/scripts/collect-cover-fonts.js <repo>/fonts/cover
const fs = require('fs');
const path = require('path');

const out = process.argv[2];
const SUBSETS = ['latin', 'latin-ext', 'cyrillic', 'cyrillic-ext'];
// family: [package, kind, weights ("700" or "400i")]
const FONTS = {
  'Playfair Display': ['playfair-display', 'elegant serif', ['400', '700', '900', '400i', '700i']],
  'Cinzel': ['cinzel', 'classical capitals', ['400', '700', '900']],
  'Cormorant Garamond': ['cormorant-garamond', 'refined serif', ['500', '700', '500i']],
  'EB Garamond': ['eb-garamond', 'classic book serif', ['500', '700', '500i']],
  'Libre Baskerville': ['libre-baskerville', 'traditional serif', ['400', '700', '400i']],
  'DM Serif Display': ['dm-serif-display', 'high-contrast display serif', ['400', '400i']],
  'Bodoni Moda': ['bodoni-moda', 'fashion serif', ['500', '800', '500i']],
  'Abril Fatface': ['abril-fatface', 'heavy display serif', ['400']],
  'Merriweather': ['merriweather', 'sturdy serif', ['400', '700', '900', '400i']],
  'Lora': ['lora', 'warm serif', ['400', '700', '400i']],
  'Marcellus': ['marcellus', 'carved capitals', ['400']],
  'Bebas Neue': ['bebas-neue', 'tall condensed sans', ['400']],
  'Anton': ['anton', 'heavy condensed sans', ['400']],
  'Oswald': ['oswald', 'condensed sans', ['400', '600', '700']],
  'Archivo Black': ['archivo-black', 'heavy sans', ['400']],
  'Montserrat': ['montserrat', 'modern geometric sans', ['300', '500', '700', '900']],
  'Poppins': ['poppins', 'friendly geometric sans', ['300', '600', '800']],
  'Raleway': ['raleway', 'light elegant sans', ['300', '500', '800']],
  'Josefin Sans': ['josefin-sans', 'vintage geometric sans', ['300', '600', '700']],
  'League Spartan': ['league-spartan', 'bold geometric sans', ['500', '800']],
  'Great Vibes': ['great-vibes', 'flowing script', ['400']],
  'Dancing Script': ['dancing-script', 'casual script', ['500', '700']],
  // 2026-12-26: more fonts for the front and back cover editors
  'Crimson Pro': ['crimson-pro', 'book serif', ['400', '700', '400i']],
  'Spectral': ['spectral', 'literary serif', ['400', '700', '400i']],
  'Alegreya': ['alegreya', 'calligraphic serif', ['400', '700', '400i']],
  'Cardo': ['cardo', 'scholarly serif', ['400', '700', '400i']],
  'Old Standard TT': ['old-standard-tt', 'Victorian serif', ['400', '700', '400i']],
  'Libre Caslon Text': ['libre-caslon-text', 'classic Caslon serif', ['400', '700', '400i']],
  'Vollkorn': ['vollkorn', 'dark book serif', ['400', '700', '900', '400i']],
  'Noto Serif': ['noto-serif', 'plain serif', ['400', '700', '400i']],
  'Fraunces': ['fraunces', 'soft display serif', ['400', '700', '900', '400i']],
  'Playfair Display SC': ['playfair-display-sc', 'elegant small capitals', ['400', '700', '900']],
  'Prata': ['prata', 'didone display serif', ['400']],
  'Yeseva One': ['yeseva-one', 'feminine display serif', ['400']],
  'Gloock': ['gloock', 'bold contrast serif', ['400']],
  'Rozha One': ['rozha-one', 'heavy contrast serif', ['400']],
  'Gilda Display': ['gilda-display', 'delicate display serif', ['400']],
  'Forum': ['forum', 'Roman capitals', ['400']],
  'Italiana': ['italiana', 'thin fashion capitals', ['400']],
  'Cinzel Decorative': ['cinzel-decorative', 'ornate classical capitals', ['400', '700', '900']],
  'Ultra': ['ultra', 'heavy slab serif', ['400']],
  'Alfa Slab One': ['alfa-slab-one', 'bold slab serif', ['400']],
  'Rye': ['rye', 'Wild West', ['400']],
  'Uncial Antiqua': ['uncial-antiqua', 'Celtic', ['400']],
  'UnifrakturMaguntia': ['unifrakturmaguntia', 'gothic blackletter', ['400']],
  'Grenze Gotisch': ['grenze-gotisch', 'gothic', ['400', '700', '900']],
  'IM Fell English': ['im-fell-english', 'old printed book', ['400', '400i']],
  'Pirata One': ['pirata-one', 'pirate blackletter', ['400']],
  'Almendra': ['almendra', 'fantasy book', ['400', '700', '400i']],
  'MedievalSharp': ['medievalsharp', 'medieval', ['400']],
  'New Rocker': ['new-rocker', 'dark fantasy', ['400']],
  'Creepster': ['creepster', 'horror', ['400']],
  'Nosifer': ['nosifer', 'dripping horror', ['400']],
  'Eater': ['eater', 'scary', ['400']],
  'Special Elite': ['special-elite', 'typewriter', ['400']],
  'Lato': ['lato', 'clean sans', ['300', '400', '700', '900']],
  'Open Sans': ['open-sans', 'plain sans', ['400', '600', '800']],
  'Nunito': ['nunito', 'rounded sans', ['400', '700', '900']],
  'Work Sans': ['work-sans', 'modern sans', ['300', '500', '800']],
  'Lexend': ['lexend', 'easy-read sans', ['300', '500', '800']],
  'Archivo': ['archivo', 'strong sans', ['400', '700', '900']],
  'Space Grotesk': ['space-grotesk', 'tech sans', ['400', '700']],
  'Syne': ['syne', 'artistic sans', ['400', '800']],
  'Quicksand': ['quicksand', 'soft rounded sans', ['400', '700']],
  'Comfortaa': ['comfortaa', 'round friendly sans', ['400', '700']],
  'Barlow Condensed': ['barlow-condensed', 'narrow sans', ['400', '700', '900']],
  'Fjalla One': ['fjalla-one', 'narrow headline sans', ['400']],
  'Teko': ['teko', 'sporty condensed', ['400', '600']],
  'Big Shoulders Display': ['big-shoulders-display', 'city condensed', ['400', '800']],
  'Staatliches': ['staatliches', 'poster capitals', ['400']],
  'Bowlby One': ['bowlby-one', 'chunky poster', ['400']],
  'Righteous': ['righteous', 'retro', ['400']],
  'Bungee': ['bungee', 'street sign', ['400']],
  'Bangers': ['bangers', 'comic book', ['400']],
  'Fredoka': ['fredoka', 'children\'s rounded', ['400', '700']],
  'Baloo 2': ['baloo-2', 'children\'s bold', ['500', '800']],
  'Chewy': ['chewy', 'children\'s fun', ['400']],
  'Luckiest Guy': ['luckiest-guy', 'cartoon', ['400']],
  'Bubblegum Sans': ['bubblegum-sans', 'playful', ['400']],
  'Sniglet': ['sniglet', 'bubbly', ['400', '800']],
  'Pacifico': ['pacifico', 'surf script', ['400']],
  'Lobster': ['lobster', 'bold script', ['400']],
  'Allura': ['allura', 'wedding script', ['400']],
  'Parisienne': ['parisienne', 'French script', ['400']],
  'Sacramento': ['sacramento', 'thin script', ['400']],
  'Satisfy': ['satisfy', 'brush script', ['400']],
  'Alex Brush': ['alex-brush', 'elegant script', ['400']],
  'Pinyon Script': ['pinyon-script', 'formal script', ['400']],
  'Tangerine': ['tangerine', 'calligraphy', ['400', '700']],
  'Yellowtail': ['yellowtail', 'retro script', ['400']],
  'Kaushan Script': ['kaushan-script', 'bold brush script', ['400']],
  'Caveat': ['caveat', 'handwriting', ['400', '700']],
  'Amatic SC': ['amatic-sc', 'hand-drawn capitals', ['400', '700']],
  'Permanent Marker': ['permanent-marker', 'marker pen', ['400']],
  'Shadows Into Light': ['shadows-into-light', 'neat handwriting', ['400']],
};

fs.mkdirSync(out, { recursive: true });
const list = [];
const families = {};
for (const [family, [pkg, kind, weights]] of Object.entries(FONTS)) {
  const dir = path.dirname(require.resolve(`@fontsource/${pkg}/package.json`, { paths: [process.cwd()] }));
  const subsetsFound = new Set();
  for (const w of weights) {
    const italic = w.endsWith('i');
    const weight = parseInt(w, 10);
    const css = path.join(dir, `${weight}${italic ? '-italic' : ''}.css`);
    if (!fs.existsSync(css)) { console.warn(`missing ${family} ${w}`); continue; }
    const text = fs.readFileSync(css, 'utf8');
    for (const m of text.matchAll(/@font-face\s*\{([^}]*)\}/g)) { // fontsource 5 and 6 layouts
      const src = /url\(\.\/files\/([^)]+\.woff2)\)/.exec(m[1]);
      if (!src) continue;
      const sub = new RegExp(`^${pkg}-(.+)-\\d+-(normal|italic)\\.woff2$`).exec(src[1]);
      const subset = sub ? sub[1] : '';
      if (!SUBSETS.includes(subset)) continue;
      const range = /unicode-range:\s*([^;]+);/.exec(m[1]);
      fs.copyFileSync(path.join(dir, 'files', src[1]), path.join(out, src[1]));
      list.push({ family, weight, style: italic ? 'italic' : 'normal', file: src[1], range: range ? range[1].trim() : '' });
      subsetsFound.add(subset);
    }
  }
  families[family] = { kind, weights, cyrillic: subsetsFound.has('cyrillic') };
}
fs.writeFileSync(path.join(out, 'fonts.json'), JSON.stringify({ families, faces: list }, null, 1));
fs.writeFileSync(path.join(out, 'LICENSE.txt'), `These fonts are free to use, print and sell with, under the SIL Open Font License 1.1 (https://openfontlicense.org)
or, for Chewy, Luckiest Guy, Permanent Marker, Satisfy, Special Elite, Ultra and Yellowtail, the Apache License 2.0.
They come from the Fontsource project (https://fontsource.org), which packages Google Fonts.
${Object.keys(FONTS).join(', ')}.
`);
const bytes = fs.readdirSync(out).reduce((n, f) => n + fs.statSync(path.join(out, f)).size, 0);
console.log(`${Object.keys(families).length} families, ${list.length} font files, ${(bytes / 1e6).toFixed(1)} MB`);
console.log('with Cyrillic (Ukrainian):', Object.entries(families).filter(([, v]) => v.cyrillic).map(([k]) => k).join(', '));
