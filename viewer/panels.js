// panels.js: the room list, the room card and the people panel, all written
// from layout.js. Text goes in as text, never as markup.

import { LEVELS, TIERS, ROOMS, PASSAGES, POPULATION, roomsOnTier, tier } from '../layout.js';

export const $ = id => document.getElementById(id);
const placeById = Object.fromEntries([...ROOMS, ...PASSAGES].map(r => [r.id, r]));
const levelById = Object.fromEntries(LEVELS.map(l => [l.id, l]));
export const tiersOf = level => TIERS.filter(t => t.level === level);

/** Rooms people sleep in, as in tools/layout-json.mjs. The numbers come from layout.js. */
const SLEEPING = ['family-suites', 'specialists-south', 'specialists-north', 'dormitory', 'workers-south', 'workers-west', 'workers-north',
  'servants-dormitory', 'convict-block', 'einherjar-barracks', 'guard-hall', 'barracks', 'bedchamber'];

export function el(tag, props = {}, ...children) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) if (k in e) e[k] = v; else e.setAttribute(k, v);
  e.append(...children);
  return e;
}

// ---------------------------------------------------------------- room list

export function buildTree({ focus, select, hover }) {
  const tree = $('tree');
  for (const L of LEVELS) {
    const ts = tiersOf(L.id), one = ts.length === 1;
    const count = t => el('small', { textContent: `${roomsOnTier(t.id).length} rooms` });
    const head = el('button', { type: 'button', id: `level-${L.id}`, onclick: () => focus(one ? ts[0].id : L.id) }, el('b', { textContent: L.label }), L.name, ...(one ? [count(ts[0])] : []));
    head.setAttribute('aria-label', `Level ${L.label}, ${L.name}`);
    const box = el('div', { className: 'level', id: `box-${L.id}` }, head, el('p', { className: 'blurb', textContent: L.blurb, hidden: true }));
    for (const t of ts) {
      const list = el('ul', { hidden: true });
      list.setAttribute('aria-label', `Rooms on ${t.name}`);
      const row = (r, way) => {
        const b = el('button', { type: 'button', id: `room-${r.id}`, onclick: () => select(r.id, true) }, el('span', { className: `key ${r.origin ?? 'passage'}` }), r.name);
        b.addEventListener('pointerenter', e => { if (e.pointerType === 'mouse') hover(r.id); });
        b.addEventListener('pointerleave', () => hover(null));
        const li = el('li', { className: way ? 'way' : '' }, b);
        li.dataset.find = `${r.name} ${r.id.replace(/-/g, ' ')} ${t.name}`.toLowerCase();
        list.append(li);
      };
      for (const r of roomsOnTier(t.id)) row(r, false);
      for (const p of PASSAGES.filter(p => p.tier === t.id)) row(p, true);
      const sec = el('div', { className: 'tier', id: `tier-${t.id}` });
      if (!one) sec.append(el('button', { type: 'button', id: `pick-${t.id}`, onclick: () => focus(t.id) }, t.name, count(t)));
      sec.append(list);
      box.append(sec);
    }
    tree.append(box);
  }
  tree.append(el('p', { className: 'none', id: 'none', textContent: 'No room has that name.', hidden: true }));
}

let opened = '';
/** Shows which tier is open and which room is chosen; while a search runs, shows what matches. */
export function drawTree({ focus, room, query }) {
  const q = query.trim().toLowerCase(), r = placeById[room];
  const open = TIERS.some(t => t.id === focus) ? focus : r?.tier ?? null;
  let hits = 0;
  for (const L of LEVELS) {
    const ts = tiersOf(L.id), one = ts.length === 1;
    let inLevel = 0;
    for (const t of ts) {
      const ul = $(`tier-${t.id}`).querySelector('ul');
      let n = 0;
      for (const li of ul.children) { li.hidden = !!q && !q.split(/\s+/).every(w => li.dataset.find.includes(w)); if (!li.hidden) n++; }
      ul.hidden = q ? n === 0 : t.id !== open;
      $(`tier-${t.id}`).hidden = !!q && n === 0;
      if (!one) $(`pick-${t.id}`).setAttribute('aria-pressed', String(focus === t.id));
      inLevel += n;
    }
    $(`box-${L.id}`).hidden = !!q && inLevel === 0;
    $(`box-${L.id}`).classList.toggle('open', ts.some(t => t.id === open) || focus === L.id);
    $(`level-${L.id}`).setAttribute('aria-pressed', String(focus === L.id || (one && focus === ts[0].id)));
    $(`box-${L.id}`).querySelector('.blurb').hidden = !!q || !(focus === L.id || ts.some(t => t.id === focus));
    hits += inLevel;
  }
  $('none').hidden = !q || hits > 0;
  for (const b of $('tree').querySelectorAll('[aria-current]')) b.removeAttribute('aria-current');
  const b = r && $(`room-${r.id}`);
  b?.setAttribute('aria-current', 'true');
  const now = `${open}|${room}`;
  if (now !== opened && !q) {
    const row = b ?? (open && $(`tier-${open}`)), tree = $('tree');
    if (row?.offsetParent) {
      const a = row.getBoundingClientRect(), c = tree.getBoundingClientRect();
      if (a.top < c.top || a.bottom > c.bottom || !b) tree.scrollTop += a.top - c.top - (b ? c.height / 2 : 90);
    }
  }
  opened = now;
}

export const firstHit = () => $('tree').querySelector('.tier:not([hidden]) li:not([hidden]) button');

// ---------------------------------------------------------------- room card

export function drawCard(id) {
  const r = placeById[id];
  if (!r) return;
  const L = levelById[r.level], t = tier(r.tier);
  $('card-level').textContent = `Level ${L.label}, ${t.name === L.name ? L.name : `${L.name}: ${t.name.toLowerCase()}`}`;
  $('card-name').textContent = r.name;

  const facts = [['Size', `${r.w} × ${r.d} m, ${r.h} m high`]];
  if (r.origin) facts.push(['Holds', r.cap ? `${r.cap} people` : 'Not stated']);
  $('card-facts').replaceChildren(...facts.map(([a, b]) => el('div', {}, el('dt', { textContent: a }), el('dd', { textContent: b }))));

  const o = $('card-origin'), text = [];
  o.className = r.origin ?? 'way';
  if (r.origin === 'picture') {
    o.replaceChildren(el('span', { className: 'key picture' }), `From the GM's picture. ${r.status === 'seen' ? 'Status: seen, plain in the picture.' : 'Status: guess, its purpose is our reading.'}`);
    text.push(['The picture shows', r.shows], ['Our reading', r.reading]);
  } else if (r.origin === 'added') {
    o.replaceChildren(el('span', { className: 'key added' }), 'Added, not in the picture: for the GM to confirm');
    text.push(['Why it is here', r.why]);
  } else o.replaceChildren('A passage. It links the rooms of this tier.');
  if (r.model) text.push(['In this model', r.model]);
  $('card-text').replaceChildren(...text.filter(x => x[1]).flatMap(([h, p]) => [el('h3', { textContent: h }), el('p', { textContent: p })]));
  $('card').scrollTop = 0;
}

// ---------------------------------------------------------------- people

export function buildPeople() {
  const n = x => x.toLocaleString('en');
  $('people-total').textContent = `About ${n(POPULATION.total)} people`;
  const most = Math.max(...POPULATION.groups.map(g => g.count));
  $('people-list').replaceChildren(...[...POPULATION.groups].sort((a, b) => b.count - a.count).map(g => {
    const bar = el('i');
    bar.style.setProperty('--k', `${100 * g.count / most}%`);
    return el('li', {}, el('div', {}, el('span', { textContent: g.name }), el('span', { textContent: n(g.count) })), bar, el('small', { textContent: g.housed }));
  }));
  const beds = SLEEPING.reduce((s, id) => s + (placeById[id]?.cap ?? 0), 0);
  $('people-beds').textContent = `The rooms people sleep in are built for ${n(beds)}. The total comes from the campaign notes; how it splits is an assumption of this model.`;
}
