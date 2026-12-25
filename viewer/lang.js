// lang.js: the two languages. Which one is on is decided in index.html before the first paint and stands in
// <html lang>; a change arrives here as the event `lang`. English is the source: rooms and tiers in layout.js, fixed
// texts in index.html, the rest below. Russian is in ru.js under the same ids.

import { RU } from './ru.js';

const root = document.documentElement;
export const russian = () => root.lang === 'ru';

const EN = {
  title: 'House Ranveig: main estate',
  rooms: n => `${n} rooms`,
  level: (label, name) => `Level ${label}, ${name}`,
  roomsOn: name => `Rooms on ${name}`,
  none: 'No room has that name.',
  size: 'Size', metres: (w, d, h) => `${w} × ${d} m, ${h} m high`,
  holds: 'Holds', people: n => `${n} people`, unknown: 'Not stated',
  seen: "From the GM's picture. Status: seen, plain in the picture.",
  guess: "From the GM's picture. Status: guess, its purpose is our reading.",
  added: 'Added, not in the picture: for the GM to confirm',
  way: 'A passage. It links the rooms of this tier.',
  shows: 'The picture shows', reading: 'Our reading', why: 'Why it is here', model: 'In this model',
  total: n => `About ${n.toLocaleString('en')} people`,
  beds: n => `The rooms people sleep in are built for ${n.toLocaleString('en')}. The total comes from the campaign notes; how it splits is an assumption of this model.`,
  licence: 'Licence: ',
  stepIn: 'Step inside', stepOut: 'Step out',
  undo: 'Undo', close: 'Close',
  chooseFirst: 'Choose a room first, then step inside it.',
  cutRests: 'The cut rests while you stand inside. It comes back as it was when you step out.',
  frontRooms: 'Front rooms', middle: 'Middle', back: 'Back',
  legendPicture: n => `From the GM's picture (${n} rooms)`, legendAdded: n => `Added, for the GM to confirm (${n})`,
  hintTouch: 'Drag to turn, pinch to zoom, two fingers to move. Tap a room to read about it.',
  hintMouse: 'Drag to turn, wheel to zoom, right-drag to move. Click a room to read about it.',
  canvas: 'The model. Arrow keys move, Shift with arrow keys turns, plus and minus zoom. The room list beside it has the same rooms.',
  glowOff: 'the glow is off', lessSharp: 'the picture is less sharp', lessSmooth: 'moving parts run less smoothly',
  slow: list => `This device draws the model slowly, so ${list.join(' and ')}.`,
  noWebgl: 'This model needs WebGL 2, and this browser has it switched off or does not have it. The room list still works as a list.',
  lost: 'The graphics card dropped the model. Reload the page to bring it back.',
  broken: 'The model could not be opened. Reload the page to try again.',
  progress: (done, all, got, total) => `Loading the estate: ${done} of ${all} parts, ${got}${total ? ` of ${total}` : ''} MB`,
  notLoaded: list => `Did not load: ${list.join(', ')}`,
  stalled: 'Nothing has arrived for half a minute. What is still missing appears when it comes.',
  allMissing: 'The model files did not load, so only the room list works. Reload the page to try again.',
  leftOut: list => `Left out, because the file did not load: ${list.join(', ')}. Reload the page to try again.`,
};

/** A text by its id; the ones with numbers or names in them take these as arguments. */
export function t(id, ...args) {
  const x = (russian() ? RU.ui[id] : null) ?? EN[id];
  return typeof x === 'function' ? x(...args) : x;
}

/** Passages of all tiers share their texts: T4-south-gallery-w is a south-gallery. */
const passage = id => id.replace(/^T\d[ab]?-/, '').replace(/-[we]$/, '');
const entry = (kind, id) => RU[kind][id] ?? (kind === 'rooms' ? RU.passages[passage(id)] : undefined);

/** One field of a thing with an id, in the language that is on. kind: rooms (passages too), tiers, levels, groups, parts, credits. */
export const say = (kind, thing, field = 'name') => (russian() ? entry(kind, thing.id)?.[field] : undefined) ?? thing[field];
/** The name that stands in the model. */
export const label = r => (russian() ? entry('rooms', r.id)?.label : undefined) ?? say('rooms', r);

/** What the search looks through: names in both languages when Russian is on, and ё counts as е. */
export const plain = s => s.toLowerCase().replace(/ё/g, 'е').replace(/\u00a0/g, ' ');
export const searchText = (r, tier) => plain([say('rooms', r), r.name, r.id.replace(/-/g, ' '), say('tiers', tier), r.id === 'power-plant' ? 'reactor' : '', (russian() && entry('rooms', r.id)?.find) || ''].join(' '));

const english = new Map();
/** The fixed texts of index.html, marked there with data-t (text), data-t-label (aria-label) and data-t-hint (placeholder). */
export function translatePage() {
  for (const [mark, get, set] of [
    ['data-t', e => e.textContent, (e, x) => { e.textContent = x; }],
    ['data-t-label', e => e.getAttribute('aria-label'), (e, x) => e.setAttribute('aria-label', x)],
    ['data-t-hint', e => e.placeholder, (e, x) => { e.placeholder = x; }],
  ]) for (const e of document.querySelectorAll(`[${mark}]`)) {
    const id = e.getAttribute(mark);
    if (!english.has(id)) english.set(id, get(e));
    set(e, (russian() ? RU.page[id] : null) ?? english.get(id));
  }
}

export const onLang = then => addEventListener('lang', then);
