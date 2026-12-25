// panels.js: the room list, the room card and the people panel, all written
// from layout.js. Text goes in as text, never as markup.

import { LEVELS, TIERS, ROOMS, PASSAGES, POPULATION, roomsOnTier, tier } from '../layout.js';
import { plain, say, searchText, t as text } from './lang.js';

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

let opened = '';                                       // what the list was last scrolled to

export function buildTree({ focus, select, hover }) {
  const tree = $('tree');
  tree.replaceChildren();
  opened = '';
  for (const L of LEVELS) {
    const ts = tiersOf(L.id), one = ts.length === 1;
    const count = t => el('small', { textContent: text('rooms', roomsOnTier(t.id).length) });
    const head = el('button', { type: 'button', id: `level-${L.id}`, onclick: () => focus(one ? ts[0].id : L.id) }, el('b', { textContent: L.label }), say('levels', L), ...(one ? [count(ts[0])] : []));
    head.setAttribute('aria-label', text('level', L.label, say('levels', L)));
    const box = el('div', { className: 'level', id: `box-${L.id}` }, head, el('p', { className: 'blurb', textContent: say('levels', L, 'blurb'), hidden: true }));
    for (const t of ts) {
      const list = el('ul', { hidden: true });
      list.setAttribute('aria-label', text('roomsOn', say('tiers', t)));
      const row = (r, way) => {
        const b = el('button', { type: 'button', id: `room-${r.id}`, onclick: () => select(r.id, true) }, el('span', { className: `key ${r.origin ?? 'passage'}` }), say('rooms', r));
        b.addEventListener('pointerenter', e => { if (e.pointerType === 'mouse') hover(r.id); });
        b.addEventListener('pointerleave', () => hover(null));
        const li = el('li', { className: way ? 'way' : '' }, b);
        li.dataset.find = searchText(r, t);
        list.append(li);
      };
      for (const r of roomsOnTier(t.id)) row(r, false);
      for (const p of PASSAGES.filter(p => p.tier === t.id)) row(p, true);
      const sec = el('div', { className: 'tier', id: `tier-${t.id}` });
      if (!one) sec.append(el('button', { type: 'button', id: `pick-${t.id}`, onclick: () => focus(t.id) }, el('span', { textContent: say('tiers', t) }), count(t)));
      sec.append(list);
      box.append(sec);
    }
    tree.append(box);
  }
  tree.append(el('p', { className: 'none', id: 'none', textContent: text('none'), hidden: true }));
}

/** Shows which tier is open and which room is chosen; while a search runs, shows what matches. */
export function drawTree({ focus, room, query }) {
  const q = plain(query.trim()), r = placeById[room];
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
  $('card-level').textContent = text('level', L.label, t.name === L.name ? say('levels', L) : `${say('levels', L)}: ${say('tiers', t, 'within') ?? t.name.toLowerCase()}`);
  $('card-name').textContent = say('rooms', r);

  const facts = [[text('size'), text('metres', r.w, r.d, r.h)]];
  if (r.origin) facts.push([text('holds'), r.cap ? text('people', r.cap) : text('unknown')]);
  $('card-facts').replaceChildren(...facts.map(([a, b]) => el('div', {}, el('dt', { textContent: a }), el('dd', { textContent: b }))));

  const o = $('card-origin'), parts = [], write = f => parts.push([text(f), r[f] && say('rooms', r, f)]);
  o.className = r.origin ?? 'way';
  if (r.origin === 'picture') {
    o.replaceChildren(el('span', { className: 'key picture' }), text(r.status === 'seen' ? 'seen' : 'guess'));
    write('shows'); write('reading');
  } else if (r.origin === 'added') {
    o.replaceChildren(el('span', { className: 'key added' }), text('added'));
    write('why');
  } else o.replaceChildren(text('way'));
  if (r.model) write('model');
  $('card-text').replaceChildren(...parts.filter(x => x[1]).flatMap(([h, p]) => [el('h3', { textContent: h }), el('p', { textContent: p })]));
  $('card').scrollTop = 0;
}

// ---------------------------------------------------------------- people

export function buildPeople() {
  const n = x => x.toLocaleString(document.documentElement.lang);
  $('people-total').textContent = text('total', POPULATION.total);
  const most = Math.max(...POPULATION.groups.map(g => g.count));
  $('people-list').replaceChildren(...[...POPULATION.groups].sort((a, b) => b.count - a.count).map(g => {
    const bar = el('i');
    bar.style.setProperty('--k', `${100 * g.count / most}%`);
    return el('li', {}, el('div', {}, el('span', { textContent: say('groups', g) }), el('span', { textContent: n(g.count) })), bar, el('small', { textContent: say('groups', g, 'housed') }));
  }));
  const beds = SLEEPING.reduce((s, id) => s + (placeById[id]?.cap ?? 0), 0);
  $('people-beds').textContent = text('beds', beds);
}
