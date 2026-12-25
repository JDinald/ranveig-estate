// picture.js: how a frame gets onto the screen. The scene is drawn in linear
// light into a buffer; bloom is added; the last pass draws the outline of the
// cut, brings what is brighter than white back without changing its hue, and
// converts to sRGB. There is no tone mapping: baked colours arrive as they are.

import * as THREE from 'three';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { FullScreenQuad } from 'three/addons/postprocessing/Pass.js';
import { makeEnvironment, shared } from './materials.js';

// The sky of Callisto-1, drawn by one box round the camera: a violet-blue night, stars, and the banded giant it circles.
// Lit from the side the ground of the exterior is lit from (-x, up, +z), a little more from the front to show its belts.
const SKY = /* glsl */`
  varying vec3 vDir;
  uniform float uStars;                                // 0: only the plain dark behind the section, 1: stars and planet
  const vec3 PLANET = vec3(-0.6929, 0.1994, -0.6929);  // where it hangs, unit length
  const float SIZE = 0.170;                            // sine of its angular radius
  float hash(vec3 p) { p = fract(p * vec3(443.897, 441.423, 437.195)); p += dot(p, p.yzx + 19.19); return fract((p.x + p.y) * p.z); }
  float stars(vec3 d, float grid, float few) {
    vec3 g = d * grid, cell = floor(g);
    float h = hash(cell), near = length(fract(g) - 0.5);
    return step(few, h) * smoothstep(0.42, 0.05, near) * (0.15 + 0.85 * fract(h * 913.7));
  }
  float belt(float v, float at, float wide) { return smoothstep(wide, wide * 0.72, abs(v - at)); }
  void main() {
    vec3 d = normalize(vDir);
    vec3 plain = mix(vec3(0.0052, 0.0044, 0.0078), vec3(0.0130, 0.0098, 0.0260), smoothstep(-0.25, 0.9, d.y));
    if (uStars <= 0.0) { gl_FragColor = vec4(plain, 1.0); return; }
    // darkest above, a violet haze along the horizon, broad and faint clouds of far stars
    vec3 c = mix(vec3(0.030, 0.022, 0.062), vec3(0.0065, 0.0060, 0.0190), smoothstep(0.0, 0.55, d.y));
    c = mix(vec3(0.0060, 0.0050, 0.0100), c, smoothstep(-0.22, 0.02, d.y));
    float way = dot(d, normalize(vec3(0.42, 0.78, -0.46))) + 0.05 * sin(d.x * 9.0) + 0.03 * sin(d.z * 17.0 + 1.0), up = smoothstep(-0.02, 0.16, d.y);
    c += vec3(0.020, 0.018, 0.046) * exp(-way * way * 26.0) * up;
    c += vec3(0.75, 0.82, 1.0) * up * (stars(d, 330.0, 0.988) + 0.7 * stars(d, 190.0, 0.9945) + 0.5 * exp(-way * way * 40.0) * stars(d, 420.0, 0.975));

    float along = dot(d, PLANET), off = sqrt(max(0.0, 1.0 - along * along)) / SIZE;      // 1 at the limb
    if (along > 0.0 && off < 1.6) {
      vec3 L = normalize(vec3(-0.66, 0.26, 0.70));
      vec3 n = (d - PLANET * along) / SIZE;            // across the disc
      float inside = smoothstep(1.004, 0.992, off);
      n = normalize(n - PLANET * sqrt(max(0.0, 1.0 - min(off, 1.0) * min(off, 1.0))));    // its surface, toward us
      vec3 axis = normalize(vec3(0.30, 0.92, 0.12)), east = normalize(cross(axis, PLANET));
      float v = dot(n, axis), l = dot(n, east);
      v += 0.012 * sin(l * 13.0 + v * 21.0) + 0.006 * sin(l * 31.0 - v * 40.0);            // the edges of the belts wave
      vec3 body = mix(vec3(0.105, 0.085, 0.235), vec3(0.165, 0.150, 0.360), smoothstep(-0.9, 0.8, v));
      body = mix(body, vec3(0.255, 0.250, 0.480), belt(v, 0.60, 0.085));
      body = mix(body, vec3(0.075, 0.060, 0.185), belt(v, 0.40, 0.070));
      body = mix(body, vec3(0.560, 0.330, 0.190), belt(v, 0.17, 0.105));                   // the warm belt
      body = mix(body, vec3(0.720, 0.500, 0.300), belt(v, 0.19, 0.032));
      body = mix(body, vec3(0.090, 0.070, 0.210), belt(v, -0.06, 0.060));
      body = mix(body, vec3(0.360, 0.205, 0.200), belt(v, -0.33, 0.070));                  // and a fainter one
      body = mix(body, vec3(0.070, 0.055, 0.170), belt(v, -0.58, 0.090));
      float eye = length(vec2((l - 0.36) * 0.62, v + 0.06)) / 0.075;                       // one long storm
      body = mix(body, vec3(0.640, 0.430, 0.290), smoothstep(1.0, 0.8, eye));
      body = mix(body, vec3(0.330, 0.170, 0.180), smoothstep(0.62, 0.45, eye));
      float lamp = dot(n, L), day = smoothstep(-0.30, 0.62, lamp), limb = pow(clamp(off, 0.0, 1.0), 9.0);
      vec3 ball = body * (0.045 + 0.95 * day) + vec3(0.05, 0.26, 0.33) * limb * smoothstep(-0.45, 0.5, lamp);
      vec3 air = vec3(0.030, 0.150, 0.200) * exp(-max(0.0, off - 1.0) * 13.0) * smoothstep(-0.45, 0.6, lamp);
      c = mix(c + air, ball, inside);
    }
    gl_FragColor = vec4(mix(plain, c, uStars), 1.0);
  }`;

export class Picture {
  constructor(host) {
    const r = this.renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance' });
    r.toneMapping = THREE.NoToneMapping;
    r.outputColorSpace = THREE.SRGBColorSpace;
    r.info.autoReset = false;
    host.append(r.domElement);
    this.canvas = r.domElement;
    this.ratio = Math.min(devicePixelRatio || 1, 2);
    this.bloomOn = true;
    this.info = { calls: 0, triangles: 0 };

    this.scene = new THREE.Scene();
    this.scene.environment = makeEnvironment(r);
    this.camera = new THREE.PerspectiveCamera(26, 1, 1, 3000);
    this.sky = new THREE.Mesh(new THREE.BoxGeometry(2, 2, 2), new THREE.ShaderMaterial({
      uniforms: { uStars: { value: 0 } }, side: THREE.BackSide, depthTest: false, depthWrite: false, fragmentShader: SKY,
      vertexShader: `varying vec3 vDir; void main() { vDir = position; vec4 p = projectionMatrix * vec4(mat3(viewMatrix) * position * 10.0, 1.0); gl_Position = p.xyww; }`,
    }));
    this.sky.frustumCulled = false;
    this.sky.renderOrder = -10;
    this.scene.add(this.sky);

    const samples = Math.min(4, r.capabilities.maxSamples || 0);
    this.target = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, samples });
    this.bloom = new UnrealBloomPass(new THREE.Vector2(4, 4), 0.32, 0.45, 1.0);
    const b = this.bloom.blendMaterial;                // add light, but leave the mark of the cut in alpha alone
    b.blending = THREE.CustomBlending;
    b.blendSrc = b.blendDst = THREE.OneFactor;
    b.blendSrcAlpha = THREE.ZeroFactor;
    b.blendDstAlpha = THREE.OneFactor;

    this.last = new THREE.ShaderMaterial({
      depthTest: false, depthWrite: false,
      uniforms: { t: { value: null }, px: { value: new THREE.Vector2() }, line: { value: new THREE.Color('#8d8296') }, fill: shared.uFill },
      vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
      fragmentShader: /* glsl */`
        varying vec2 vUv; uniform sampler2D t; uniform vec2 px; uniform vec3 line; uniform vec3 fill;
        vec4 at(float x, float y) { return texture2D(t, vUv + vec2(x, y) * px); }
        void main() {
          // alpha is 0 on the face of the cut and 1 elsewhere. Neighbours: x+, x-, y+, y-, at 1, 2 and 3 pixels
          vec4 s = at(0.0, 0.0), xp = at(1.0, 0.0), xm = at(-1.0, 0.0), yp = at(0.0, 1.0), ym = at(0.0, -1.0);
          vec4 one = vec4(xp.a, xm.a, yp.a, ym.a);
          vec4 two = vec4(at(2.0, 0.0).a, at(-2.0, 0.0).a, at(0.0, 2.0).a, at(0.0, -2.0).a);
          vec4 three = vec4(at(3.0, 0.0).a, at(-3.0, 0.0).a, at(0.0, 3.0).a, at(0.0, -3.0).a);
          vec3 c = s.rgb;
          float a = s.a;
          // a hairline of cut colour inside a room is a crack between two meshes: take the colour beside it
          float ax = xp.a * xm.a, ay = yp.a * ym.a, crack = (1.0 - a) * max(ax, ay);
          c = mix(c, ax > ay ? (xp.rgb + xm.rgb) * 0.5 : (yp.rgb + ym.rgb) * 0.5, crack);
          a = mix(a, 1.0, crack);
          // a slit in the face of the cut is a gap inside a slab, between its layers: close it
          vec4 low = 1.0 - min(one, min(two, three));
          float slit = max(low.x * low.y, low.z * low.w) * step(max(s.r, max(s.g, s.b)), 1.0);
          float closed = slit * a;
          c = mix(c, fill, closed);
          a *= 1.0 - slit;
          // a thin line where the cut meets open space, but not along slits
          vec4 open = min(one, three);
          float e = max(max(open.x, open.y), max(open.z, open.w));
          c = mix(c, line, clamp(1.0 - a, 0.0, 1.0) * clamp(e, 0.0, 1.0) * (1.0 - closed) * 0.75);
          float m = max(c.r, max(c.g, c.b));
          if (m > 1.0) c = mix(mix(c / m, min(c, vec3(1.0)), 0.65), vec3(1.0), 0.14 * (1.0 - exp(-(m - 1.0) * 0.45)));      // bright, yet a flame stays orange
          gl_FragColor = vec4(c, 1.0);
          #include <colorspace_fragment>
          gl_FragColor.rgb += (fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))) - 0.5) / 255.0;
        }`,
    });
    this.quad = new FullScreenQuad(this.last);
  }

  gpu() {
    const gl = this.renderer.getContext(), x = gl.getExtension('WEBGL_debug_renderer_info');
    return x ? gl.getParameter(x.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER);
  }

  resize(w, h) {
    this.w = w; this.h = h;
    this.renderer.setPixelRatio(this.ratio);
    this.renderer.setSize(w, h);
    const W = Math.max(1, Math.floor(w * this.ratio)), H = Math.max(1, Math.floor(h * this.ratio));
    this.target.setSize(W, H);
    this.bloom.setSize(W, H);
    const line = Math.max(1, this.ratio);
    this.last.uniforms.px.value.set(line / W, line / H);
  }

  setRatio(r) { this.ratio = r; this.resize(this.w, this.h); }

  /** Near and far as tight as the view allows: the pipeline keeps faces only 12 mm apart. */
  setDepth(box) {
    const c = this.camera, d = box.distanceToPoint(c.position);
    c.near = Math.max(0.1, d * 0.85);
    c.far = d + box.getSize(new THREE.Vector3()).length() + 60;
    c.updateProjectionMatrix();
  }

  render() {
    const r = this.renderer;
    r.info.reset();
    r.setRenderTarget(this.target);
    r.render(this.scene, this.camera);
    this.info.calls = r.info.render.calls;
    this.info.triangles = r.info.render.triangles;
    if (this.bloomOn) this.bloom.render(r, null, this.target, 0, false);
    this.last.uniforms.t.value = this.target.texture;
    r.setRenderTarget(null);
    this.quad.render(r);
  }
}
