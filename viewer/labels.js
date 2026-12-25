// labels.js: names over the rooms and the level numerals beside the section.
// Plain elements moved by transform. When names would collide, the more
// important one stays: chosen, hovered, rooms before passages, big before small.

import * as THREE from 'three';
import { FOOT, LEVELS, TIERS, tier } from '../layout.js';
import { label, russian, say } from './lang.js';
import { places } from './materials.js';

export class Labels {
  constructor(host, onLevel) {
    this.box = document.createElement('div');
    this.box.id = 'labels';
    host.append(this.box);
    this.items = places.map(r => {
      const el = document.createElement('div');
      el.className = `name ${r.origin ?? 'way'}`;
      el.setAttribute('aria-hidden', 'true');          // the room list says the same
      this.box.append(el);
      return { r, el, w: 0, h: 0, rank: (r.origin ? 1e5 : 0) + r.area };
    });
    this.numerals = LEVELS.map(L => {
      const el = document.createElement('button');
      el.type = 'button';
      el.className = 'numeral';
      el.tabIndex = -1;
      el.setAttribute('aria-hidden', 'true');
      el.textContent = L.label;
      el.addEventListener('click', () => onLevel(L.id));
      this.box.append(el);
      const ts = TIERS.filter(t => t.level === L.id);
      return { el, L, top: ts[0], low: ts[ts.length - 1] };
    });
    this.rename();
  }

  /** Write the names in the language that is on. */
  rename() {
    for (const it of this.items) { it.el.textContent = label(it.r); it.w = 0; }
    for (const n of this.numerals) n.el.title = say('levels', n.L);
  }

  measure() { for (const it of this.items) { it.w = it.el.offsetWidth; it.h = it.el.offsetHeight; } }

  /** s: { on, chosen, hovered, shown (Set of tiers), offsets, cutZ (or null), open (looking into a tier), numerals,
   *  bay (half the width of the opening round the lift tree, or null): one Atrium will do, beside it, and the
   *  conservatory has its name above, so that none covers the trunk */
  draw(camera, w, h, s) {
    if (!this.items[0].w) this.measure();
    const p = new THREE.Vector3(), q = new THREE.Vector3(), taken = [];
    const onCut = s.cutZ !== null && camera.position.z > s.cutZ;
    const px = v => { v.project(camera); v.x = (v.x + 1) * w / 2; v.y = (1 - v.y) * h / 2; return v; };
    const slack = russian() ? 1.2 : 1;                 // Russian names are longer: a plate may stand a little beyond its room
    let named = false;                                 // the one Atrium beside the open tree
    const order = this.items.map(it => ({ it, rank: it.r.id === s.chosen ? 1e9 : it.r.id === s.hovered ? 1e8 : it.rank })).sort((a, b) => b.rank - a.rank);
    for (const { it, rank } of order) {
      const { r, el } = it, special = rank >= 1e8;
      let on = s.shown.has(r.tier) && (s.on || special) && (onCut ? r.z0 < s.cutZ && r.z1 >= s.cutZ : s.open || special);
      const beside = s.bay && onCut && Math.abs(r.cx) < 1 && r.tier !== 'T4';
      if (beside && !special && named) on = false;
      if (on) {
        const y = r.floorY + s.offsets[r.tier];
        if (onCut) p.set(r.cx, y - Math.min(2, r.floorY - tier(r.tier).slabBottom) / 2, s.cutZ);     // on the face of the slab
        else p.set(r.cx, y + (r.d < 8 ? r.h - 1 : 1), r.cz);           // a narrow passage shows only its upper part
        const size = onCut ? r.w : Math.sqrt(r.w * r.d) * 1.25;
        const scale = h / (2 * Math.tan(camera.fov * Math.PI / 360) * Math.max(0.1, camera.position.distanceTo(p)));
        const above = beside && r.tier === 'T0', free = c => !taken.some(t => c[0] < t[2] && c[2] > t[0] && c[1] < t[3] && c[3] > t[1]);
        const frame = () => [p.x - it.w / 2 - 2, p.y - it.h / 2 - 1, p.x + it.w / 2 + 2, p.y + it.h / 2 + 1];
        if (above) p.y = y + r.h + 1.5;
        const at = p.clone();
        px(p);
        let b = frame();
        if (beside && !above) {
          for (const side of [1, -1]) {
            px(p.copy(at).setX(side * s.bay));
            p.x += side * (it.w / 2 + 6);
            b = frame();
            if (free(b)) break;
          }
        }
        on = p.z < 1 && b[2] > 0 && b[0] < w && b[3] > 0 && b[1] < h
          && (special || (size * scale * slack > it.w && free(b)));
        if (on && beside && !above) named = true;
        if (on) { taken.push(b); el.style.transform = `translate(${(p.x - it.w / 2).toFixed(1)}px, ${(p.y - it.h / 2).toFixed(1)}px)`; }
      }
      el.classList.toggle('on', on);
      el.classList.toggle('chosen', r.id === s.chosen);
      el.classList.toggle('hover', r.id === s.hovered && r.id !== s.chosen);
    }
    for (const n of this.numerals) {
      const on = s.numerals && camera.position.z > 0;
      if (on) {
        q.set(FOOT.x0 - 13, (n.top.ceilY + s.offsets[n.top.id] + n.low.floorY + s.offsets[n.low.id]) / 2, 0);
        px(q);
        n.el.style.transform = `translate(${(q.x - 23).toFixed(1)}px, ${(q.y - 29).toFixed(1)}px)`;
      }
      n.el.classList.toggle('on', on);
    }
  }
}
