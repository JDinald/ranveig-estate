// camera.js: one camera rig for mouse, touch and keyboard, with two ways to move:
//   orbit  turn around a point, zoom toward the pointer, pan (plan view: drag pans)
//   walk   stand in a room and look around; wheel, pinch and keys take steps
// Everything sets `goal`; `step()` moves `now` toward it and says whether anything changed.

import * as THREE from 'three';

const clamp = THREE.MathUtils.clamp, TURN = Math.PI * 2;
const ease = t => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);
const KEYS = ['x', 'y', 'z', 'theta', 'phi', 'r', 'fov', 'ox', 'oy'];

export class Rig {
  constructor(camera, canvas, { bounds, onUser, onTap, onHover }) {
    Object.assign(this, { camera, canvas, bounds, onUser, onTap, onHover });
    this.now = { x: 0, y: -30, z: 0, theta: 0, phi: 1.5, r: 260, fov: 26, ox: 0, oy: 0 };
    this.goal = { ...this.now };
    this.mode = 'orbit';
    this.flat = false;                 // plan view: one finger or left button pans
    this.walkBox = null;
    this.flight = null;
    this.untouched = true;
    this.still = matchMedia('(prefers-reduced-motion: reduce)');
    this.w = this.h = 1;
    this.listen();
  }

  resize(w, h) { this.w = w; this.h = h; this.put(); }

  /** Smooth move to a pose { x, y, z, theta, phi, r, fov, ox, oy }. */
  flyTo(pose, instant = false) {
    const to = { ...this.goal, ...pose };
    to.theta = this.now.theta + ((((to.theta - this.now.theta + Math.PI) % TURN) + TURN) % TURN) - Math.PI;
    this.goal = to;
    this.untouched = true;
    if (instant || this.still.matches) { this.now = { ...to }; this.flight = null; this.put(); this.jumped = true; } else this.flight = { from: { ...this.now }, t: 0 };
  }

  /** Shift the present view without a flight: the spread slider carries the camera along. */
  nudge(dy, scale) { for (const p of [this.goal, this.now]) { p.y += dy; p.r *= scale; } this.jumped = true; }

  step(dt) {
    if (this.flight) {
      const f = this.flight;
      f.t = Math.min(1, f.t + dt / 0.9);
      const k = ease(f.t);
      for (const key of KEYS) this.now[key] = f.from[key] + (this.goal[key] - f.from[key]) * k;
      this.now.r = (f.from.r ** 0.4 + (this.goal.r ** 0.4 - f.from.r ** 0.4) * k) ** 2.5;
      if (f.t >= 1) { this.flight = null; this.now = { ...this.goal }; }
      this.put();
      return true;
    }
    if (this.held) this.holdKeys(Math.min(dt, 0.1));
    const k = this.still.matches ? 1 : 1 - Math.exp(-dt * 16);
    let moved = this.jumped;
    this.jumped = false;
    for (const key of KEYS) {
      const d = this.goal[key] - this.now[key], eps = key === 'theta' || key === 'phi' ? 1e-5 : 1e-4 * Math.max(1, this.now.r * 0.1);
      if (Math.abs(d) < eps) { if (d) { this.now[key] = this.goal[key]; moved = true; } } else { this.now[key] += d * k; moved = true; }
    }
    if (moved) this.put();
    return !!moved;
  }

  put() {
    const c = this.camera, n = this.now;
    c.fov = n.fov;
    c.aspect = this.w / this.h;
    c.setViewOffset(this.w, this.h, n.ox, n.oy, this.w, this.h);      // also updates the projection
    const dir = new THREE.Vector3().setFromSphericalCoords(1, clamp(n.phi, 1e-4, Math.PI - 1e-4), n.theta);
    c.position.copy(dir).multiplyScalar(n.r).add(new THREE.Vector3(n.x, n.y, n.z));
    c.lookAt(c.position.clone().sub(dir));
    c.updateMatrixWorld();
  }

  // ---------------------------------------------------------------- what the user does

  touched() { this.flight = null; this.untouched = false; this.goal = { ...this.goal }; this.onUser?.(); }
  begin() { if (this.flight) { this.flight = null; this.goal = { ...this.now }; } this.untouched = false; this.onUser?.(); }

  turn(dx, dy) {
    const g = this.goal;
    if (this.mode === 'walk') {
      const s = g.fov * Math.PI / 180 / this.h;
      g.theta += dx * s;
      g.phi = clamp(g.phi + dy * s, 0.35, 2.7);
    } else {
      g.theta -= dx * 4.2 / this.h;
      g.phi = clamp(g.phi - dy * 4.2 / this.h, 0.02, 1.95);
    }
  }

  pan(dx, dy) {
    const g = this.goal;
    if (this.mode === 'walk') return this.walk(-dx * 0.02, dy * 0.02);
    const s = 2 * Math.tan(g.fov * Math.PI / 360) * g.r / this.h, e = this.camera.matrixWorld.elements;
    g.x += (-e[0] * dx + e[4] * dy) * s;
    g.y += (-e[1] * dx + e[5] * dy) * s;
    g.z += (-e[2] * dx + e[6] * dy) * s;
    this.keep();
  }

  zoom(k, px = this.w / 2, py = this.h / 2) {
    const g = this.goal;
    if (this.mode === 'walk') return this.walk(0, (1 - k) * 6);
    const r = clamp(g.r * k, 5, 520);
    // hold the point under the pointer where it is
    const s = 2 * Math.tan(g.fov * Math.PI / 360) * (g.r - r) / this.h, e = this.camera.matrixWorld.elements;
    const dx = px - this.w / 2 + g.ox, dy = py - this.h / 2 + g.oy;
    g.x += (e[0] * dx - e[4] * dy) * s;
    g.y += (e[1] * dx - e[5] * dy) * s;
    g.z += (e[2] * dx - e[6] * dy) * s;
    g.r = r;
    this.keep();
  }

  walk(side, ahead) {
    const g = this.goal, b = this.walkBox, s = Math.sin(g.theta), c = Math.cos(g.theta);
    g.x = clamp(g.x + side * c - ahead * s, b.x0, b.x1);
    g.z = clamp(g.z - side * s - ahead * c, b.z0, b.z1);
    g.y += (b.eye - g.y) * Math.min(1, Math.hypot(side, ahead) / 4);
  }

  keep() {
    const g = this.goal, b = this.bounds();
    g.x = clamp(g.x, b.min.x, b.max.x); g.y = clamp(g.y, b.min.y, b.max.y); g.z = clamp(g.z, b.min.z, b.max.z);
  }

  holdKeys(dt) {
    const k = this.held, x = (k.has('ArrowRight') || k.has('d') ? 1 : 0) - (k.has('ArrowLeft') || k.has('a') ? 1 : 0);
    const y = (k.has('ArrowUp') || k.has('w') ? 1 : 0) - (k.has('ArrowDown') || k.has('s') ? 1 : 0);
    if (this.mode === 'walk') {
      if (k.has('ArrowLeft') || k.has('ArrowRight')) this.goal.theta -= x * dt * 1.4; else this.walk(x * dt * 5, 0);
      this.walk(0, y * dt * 5);
    } else if (this.shift) this.turn(-x * dt * 320, y * dt * 320);
    else this.pan(-x * dt * 420, y * dt * 420);
  }

  listen() {
    const c = this.canvas, down = new Map();
    let press = null, pinch = 0, mid = null;
    const local = e => { const b = c.getBoundingClientRect(); return { x: e.clientX - b.left, y: e.clientY - b.top }; };
    const two = () => { const [a, b] = [...down.values()]; return { d: Math.hypot(a.x - b.x, a.y - b.y), x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }; };

    c.addEventListener('pointerdown', e => {
      try { c.setPointerCapture(e.pointerId); } catch { /* a synthetic event has no pointer to capture */ }
      const p = local(e);
      down.set(e.pointerId, p);
      press = down.size === 1 && e.button === 0 ? { ...p, far: false } : null;
      if (down.size === 2) { const t = two(); pinch = t.d; mid = t; }
      this.onHover?.(null);
    });
    c.addEventListener('pointermove', e => {
      const p = local(e), was = down.get(e.pointerId);
      if (!was) { if (e.pointerType === 'mouse') this.onHover?.(p); return; }
      if (press && !press.far) {
        if (Math.hypot(p.x - press.x, p.y - press.y) < 5) return;
        press.far = true;
      }
      down.set(e.pointerId, p);
      this.begin();
      if (down.size === 1) {
        const slide = this.flat || e.shiftKey || e.buttons & 6;
        this[slide ? 'pan' : 'turn'](p.x - was.x, p.y - was.y);
      } else if (down.size === 2) {
        const t = two();
        this.pan(t.x - mid.x, t.y - mid.y);
        if (pinch > 0 && t.d > 0) this.zoom(pinch / t.d, t.x, t.y);
        pinch = t.d;
        mid = t;
      }
    });
    const up = e => {
      if (!down.delete(e.pointerId)) return;
      if (e.type === 'pointerup' && press && !press.far && e.button === 0) this.onTap?.(local(e));
      press = null;
    };
    c.addEventListener('pointerup', up);
    c.addEventListener('pointercancel', up);
    c.addEventListener('pointerleave', () => this.onHover?.(null));
    c.addEventListener('contextmenu', e => e.preventDefault());
    c.addEventListener('wheel', e => {
      e.preventDefault();
      this.begin();
      const p = local(e), d = e.deltaY * (e.deltaMode === 1 ? 24 : e.deltaMode === 2 ? 400 : 1);
      this.zoom(Math.exp(clamp(d, -240, 240) * 0.0013), p.x, p.y);
    }, { passive: false });
    c.addEventListener('keydown', e => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      this.shift = e.shiftKey;
      const key = e.key.length === 1 ? e.key.toLowerCase() : e.key;
      if ('+=-_'.includes(key)) { this.begin(); this.zoom('+='.includes(key) ? 0.86 : 1.16); } else if (/^Arrow|^[wasd]$/.test(key)) { this.begin(); (this.held ??= new Set()).add(key); } else return;
      e.preventDefault();
    });
    const drop = e => { this.held?.delete(e.key.length === 1 ? e.key.toLowerCase() : e.key); if (!this.held?.size) this.held = null; };
    c.addEventListener('keyup', drop);
    c.addEventListener('blur', () => { this.held = null; });
  }
}

/**
 * The pose that fits a box into the part of the page the interface leaves free.
 * dir: unit vector from the box to the camera. ins: insets { l, r, t, b } in pixels.
 */
export function fit(box, dir, fov, w, h, ins) {
  const tan = Math.tan(fov * Math.PI / 360);
  const tx = tan * (w - ins.l - ins.r) / h, ty = tan * (h - ins.t - ins.b) / h;
  const fwd = dir.clone().negate();
  const right = new THREE.Vector3().crossVectors(fwd, Math.abs(dir.y) > 0.999 ? new THREE.Vector3(0, 0, -1) : new THREE.Vector3(0, 1, 0)).normalize();
  const up = new THREE.Vector3().crossVectors(right, fwd), target = box.getCenter(new THREE.Vector3()), rel = new THREE.Vector3();
  const corners = [];
  for (const x of [box.min.x, box.max.x]) for (const y of [box.min.y, box.max.y]) for (const z of [box.min.z, box.max.z]) corners.push(new THREE.Vector3(x, y, z));
  let dist = 10;
  for (let pass = 0; pass < 4; pass++) {
    dist = 0;
    for (const c of corners) {
      rel.subVectors(c, target);
      dist = Math.max(dist, Math.max(Math.abs(rel.dot(right)) / tx, Math.abs(rel.dot(up)) / ty) - rel.dot(fwd));
    }
    // perspective makes the near side bigger: centre what is seen, not the box
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
    for (const c of corners) {
      rel.subVectors(c, target);
      const d = dist + rel.dot(fwd), px = rel.dot(right) / d, py = rel.dot(up) / d;
      x0 = Math.min(x0, px); x1 = Math.max(x1, px); y0 = Math.min(y0, py); y1 = Math.max(y1, py);
    }
    if (pass < 3) target.addScaledVector(right, (x0 + x1) / 2 * dist).addScaledVector(up, (y0 + y1) / 2 * dist);
  }
  const s = new THREE.Spherical().setFromVector3(dir);
  return { x: target.x, y: target.y, z: target.z, theta: s.theta, phi: s.phi, r: Math.max(dist * 1.03, 6), fov, ox: (ins.r - ins.l) / 2, oy: (ins.b - ins.t) / 2 };
}
