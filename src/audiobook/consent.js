// Spoken permission before a voice is copied. The voice owner says the
// sentence in the recording itself; GazBook listens and checks it is there.
const sentence = ({ name, title }) => `My name is ${String(name || '').trim() || '___'}. I agree that Gaz Books may use my voice to read ${String(title || '').trim() || 'this book'}.`;

// A short passage to read after the sentence: about 25 seconds, with many
// different sounds, so the copied voice comes out well.
const PASSAGE = 'When the sunlight strikes raindrops in the air, they act as a prism and form a rainbow. ' +
  'The rainbow is a division of white light into many beautiful colours. These take the shape of a long round arch, ' +
  'with its path high above, and its two ends apparently beyond the horizon. Some people look for the pot of gold at one end, ' +
  'but nobody has ever found it. Others think of it as a sign of hope, a promise that the storm is over.';

// The message to send someone who is far away (WhatsApp or email).
const request = ({ name, title, from }) => [
  `Hello${name ? ` ${name}` : ''}, ${from ? `${from} would` : 'I would'} like to use your voice to read the audiobook of "${title}".`,
  'If you agree, please send me a voice note (WhatsApp is fine), in a quiet room, saying these words:',
  '',
  `"${sentence({ name, title })}"`,
  '',
  'Then read this short passage in your normal reading voice:',
  '',
  `"${PASSAGE}"`,
  '',
  'Thank you!',
].join('\n');

const norm = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim();
const SMALL = new Set(['the', 'a', 'an', 'of', 'in', 'on', 'and', 'to', 'for', 'at', 'by', 'with', 'my', 'is']);

// heard: what the listener heard. Returns { ok, found: {agree, voice, book, name}, why }
function check(heard, { name, title }) {
  const h = norm(heard);
  const words = new Set(h.split(' '));
  const agree = /\bagree|\bconsent|\bpermission/.test(h);
  const voice = /\bvoice/.test(h);
  const tw = norm(title).split(' ').filter((w) => w.length > 1 && !SMALL.has(w));
  const book = tw.length ? tw.filter((w) => words.has(w) || h.includes(w)).length / tw.length >= 0.5 : true;
  const nw = norm(name).split(' ').filter((w) => w.length > 1);
  const nameOk = !nw.length || nw.some((w) => words.has(w) || h.includes(w.slice(0, 4))) || /\bmy name is\b/.test(h);
  const found = { agree, voice, book, name: nameOk };
  const why = [];
  if (!agree) why.push('the words "I agree" were not heard');
  if (!voice) why.push('"my voice" was not heard');
  if (!book) why.push('the book\'s title was not heard');
  if (!nameOk) why.push('the person\'s name was not heard');
  return { ok: agree && voice && book && nameOk, found, why };
}

module.exports = { sentence, PASSAGE, request, check, norm };
