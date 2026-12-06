// A light-weight WebGL scene: a slow flight through flowing curves, particles and
// wireframe objects. Plain WebGL keeps the download small (no 3D library).

const PERIOD = 260;
const FAR = 150;
const TAU = Math.PI * 2;

function rand(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ---------- matrices (column-major) ----------
function perspective(fovDeg, aspect, near, far) {
  const f = 1 / Math.tan((fovDeg * Math.PI) / 360);
  const nf = 1 / (near - far);
  return new Float32Array([f / aspect, 0, 0, 0, 0, f, 0, 0, 0, 0, (far + near) * nf, -1, 0, 0, 2 * far * near * nf, 0]);
}
function multiply(a, b) {
  const out = new Float32Array(16);
  for (let c = 0; c < 4; c += 1) {
    for (let r = 0; r < 4; r += 1) {
      out[c * 4 + r] = a[r] * b[c * 4] + a[4 + r] * b[c * 4 + 1] + a[8 + r] * b[c * 4 + 2] + a[12 + r] * b[c * 4 + 3];
    }
  }
  return out;
}
function rotation(x, y, z) {
  const [cx, sx, cy, sy, cz, sz] = [Math.cos(x), Math.sin(x), Math.cos(y), Math.sin(y), Math.cos(z), Math.sin(z)];
  // Rx * Ry * Rz
  return new Float32Array([
    cy * cz, cx * sz + sx * sy * cz, sx * sz - cx * sy * cz, 0,
    -cy * sz, cx * cz - sx * sy * sz, sx * cz + cx * sy * sz, 0,
    sy, -sx * cy, cx * cy, 0,
    0, 0, 0, 1,
  ]);
}
function model(position, rot, scale) {
  const m = rotation(rot[0], rot[1], rot[2]);
  for (let i = 0; i < 11; i += 1) if (i % 4 !== 3) m[i] *= scale;
  m[12] = position[0];
  m[13] = position[1];
  m[14] = position[2];
  return m;
}
function view(position, rot) {
  const r = rotation(rot[0], rot[1], rot[2]);
  const t = new Float32Array([r[0], r[4], r[8], 0, r[1], r[5], r[9], 0, r[2], r[6], r[10], 0, 0, 0, 0, 1]);
  const [px, py, pz] = position;
  t[12] = -(t[0] * px + t[4] * py + t[8] * pz);
  t[13] = -(t[1] * px + t[5] * py + t[9] * pz);
  t[14] = -(t[2] * px + t[6] * py + t[10] * pz);
  return t;
}

// ---------- wireframe shapes as line pairs ----------
function edgesByDistance(vertices) {
  let min = Infinity;
  for (let i = 0; i < vertices.length; i += 1) {
    for (let j = i + 1; j < vertices.length; j += 1) min = Math.min(min, Math.hypot(...vertices[i].map((v, k) => v - vertices[j][k])));
  }
  const lines = [];
  for (let i = 0; i < vertices.length; i += 1) {
    for (let j = i + 1; j < vertices.length; j += 1) {
      if (Math.hypot(...vertices[i].map((v, k) => v - vertices[j][k])) < min * 1.01) lines.push(...vertices[i], ...vertices[j]);
    }
  }
  return lines;
}
function normalize(vertices, radius = 1) {
  return vertices.map((v) => { const l = Math.hypot(...v); return v.map((c) => (c / l) * radius); });
}
const PHI = (1 + Math.sqrt(5)) / 2;
function icosahedronVertices() {
  const v = [];
  for (const a of [-1, 1]) for (const b of [-PHI, PHI]) v.push([0, a, b], [a, b, 0], [b, 0, a]);
  return normalize(v);
}
function geodesic() {
  const v = icosahedronVertices();
  const key = (p) => p.map((c) => c.toFixed(4)).join();
  const near = (a, b) => Math.hypot(...a.map((c, k) => c - b[k])) < 1.1;
  const edges = new Map();
  const add = (a, b) => { const k = [key(a), key(b)].sort().join("|"); if (!edges.has(k)) edges.set(k, [a, b]); };
  for (let i = 0; i < v.length; i += 1) for (let j = i + 1; j < v.length; j += 1) for (let k = j + 1; k < v.length; k += 1) {
    if (!near(v[i], v[j]) || !near(v[j], v[k]) || !near(v[i], v[k])) continue;
    const [ab, bc, ca] = normalize([[0, 1, 2].map((n) => v[i][n] + v[j][n]), [0, 1, 2].map((n) => v[j][n] + v[k][n]), [0, 1, 2].map((n) => v[k][n] + v[i][n])]);
    add(v[i], ab); add(ab, v[j]); add(v[j], bc); add(bc, v[k]); add(v[k], ca); add(ca, v[i]);
    add(ab, bc); add(bc, ca); add(ca, ab);
  }
  return [...edges.values()].flatMap(([a, b]) => [...a, ...b]);
}
function shapes() {
  const octahedron = edgesByDistance([[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]]);
  const cube = edgesByDistance([-1, 1].flatMap((x) => [-1, 1].flatMap((y) => [-1, 1].map((z) => [x * 0.62, y * 0.62, z * 0.62]))));
  const icosahedron = edgesByDistance(icosahedronVertices());
  const g = 1 / PHI;
  const dodeca = [];
  for (const x of [-1, 1]) for (const y of [-1, 1]) {
    for (const z of [-1, 1]) dodeca.push([x, y, z]);
    dodeca.push([0, x * g, y * PHI], [x * g, y * PHI, 0], [x * PHI, 0, y * g]);
  }
  const dodecahedron = edgesByDistance(normalize(dodeca));
  // Torus knot (2, 3) drawn as a wire tube.
  const knot = [];
  const point = (t) => { const r = 0.62 + 0.24 * Math.cos(3 * t); return [r * Math.cos(2 * t), r * Math.sin(2 * t), 0.24 * Math.sin(3 * t)]; };
  const strands = 5;
  const steps = 160;
  const tube = (t, s) => {
    const p = point(t);
    const q = point(t + 0.01);
    const tangent = normalize([q.map((c, i) => c - p[i])])[0];
    const side = normalize([[tangent[1], -tangent[0], 0]])[0];
    const up = [tangent[1] * side[2] - tangent[2] * side[1], tangent[2] * side[0] - tangent[0] * side[2], tangent[0] * side[1] - tangent[1] * side[0]];
    const a = (s / strands) * TAU;
    return p.map((c, i) => c + 0.11 * (Math.cos(a) * side[i] + Math.sin(a) * up[i]));
  };
  for (let s = 0; s < strands; s += 1) for (let i = 0; i < steps; i += 1) knot.push(...tube((i / steps) * TAU, s), ...tube(((i + 1) / steps) * TAU, s));
  for (let i = 0; i < steps; i += 8) for (let s = 0; s < strands; s += 1) knot.push(...tube((i / steps) * TAU, s), ...tube((i / steps) * TAU, s + 1));
  return [geodesic(), octahedron, knot, cube, dodecahedron, icosahedron];
}

// ---------- shaders ----------
const FADE = `
  uniform float uFar;
  float depthFade(float d) { return (1.0 - smoothstep(uFar * 0.3, uFar, d)) * smoothstep(0.5, 6.0, d); }
`;
const LINE_VS = `
  attribute vec3 aPos;
  attribute float aProgress;
  uniform mat4 uProj, uView, uModel;
  varying float vProgress, vFade;
  ${FADE}
  void main() {
    vec4 v = uView * uModel * vec4(aPos, 1.0);
    vProgress = aProgress;
    vFade = depthFade(-v.z);
    gl_Position = uProj * v;
  }
`;
const LINE_FS = `
  precision mediump float;
  uniform vec3 uColor, uHighlight;
  uniform float uTime, uSeed, uPulse, uBase, uStrength;
  varying float vProgress, vFade;
  void main() {
    float w = fract(vProgress * 7.0 + uTime * (0.05 + uSeed * 0.05) + uSeed);
    float pulse = uPulse * smoothstep(0.0, 0.11, w) * (1.0 - smoothstep(0.11, 0.2, w));
    gl_FragColor = vec4(mix(uColor, uHighlight, pulse * 0.6), (uBase + pulse * uStrength) * vFade);
  }
`;
const POINT_VS = `
  attribute vec3 aPos;
  attribute float aSeed, aHue;
  uniform mat4 uProj, uView;
  uniform float uTime, uRatio;
  uniform vec3 uViolet, uTeal;
  varying vec3 vColor;
  varying float vAlpha;
  ${FADE}
  void main() {
    vec4 v = uView * vec4(aPos, 1.0);
    float d = -v.z;
    vColor = mix(uViolet, uTeal, aHue);
    vAlpha = depthFade(d) * (0.55 + 0.45 * sin(uTime * (0.8 + aSeed * 2.2) + aSeed * 40.0));
    gl_PointSize = (1.2 + aSeed * 2.4) * uRatio * (34.0 / max(d, 1.0));
    gl_Position = uProj * v;
  }
`;
const POINT_FS = `
  precision mediump float;
  uniform float uAlpha;
  varying vec3 vColor;
  varying float vAlpha;
  void main() {
    float g = 1.0 - smoothstep(0.0, 0.5, length(gl_PointCoord - 0.5));
    gl_FragColor = vec4(vColor, g * g * vAlpha * uAlpha);
  }
`;

function compile(gl, vs, fs) {
  const program = gl.createProgram();
  for (const [type, source] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]]) {
    const shader = gl.createShader(type);
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(shader));
    gl.attachShader(program, shader);
  }
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(program));
  const uniforms = {};
  const count = gl.getProgramParameter(program, gl.ACTIVE_UNIFORMS);
  for (let i = 0; i < count; i += 1) {
    const { name } = gl.getActiveUniform(program, i);
    uniforms[name] = gl.getUniformLocation(program, name);
  }
  return { program, uniforms };
}
function buffer(gl, data) {
  const b = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, b);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(data), gl.STATIC_DRAW);
  return b;
}
function attribute(gl, program, name, buf, size) {
  const location = gl.getAttribLocation(program, name);
  if (location < 0) return;
  gl.bindBuffer(gl.ARRAY_BUFFER, buf);
  gl.enableVertexAttribArray(location);
  gl.vertexAttribPointer(location, size, gl.FLOAT, false, 0, 0);
}
function hex(color) {
  const n = parseInt(color.replace("#", ""), 16);
  return [(n >> 16) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}
const mixColor = (a, b, t) => a.map((c, i) => c + (b[i] - c) * t);

const THEMES = {
  light: { violet: hex("#7b4dff"), teal: hex("#17a596"), highlight: null, additive: false, streamBase: 0.3, streamStrength: 0.7, wire: 0.6, points: 1 },
  dark: { violet: hex("#9b6cff"), teal: hex("#6fd3c7"), highlight: [1, 1, 1], additive: true, streamBase: 0.17, streamStrength: 0.9, wire: 0.6, points: 1 },
};

export function startHero(canvas, { reducedMotion, theme }) {
  const gl = canvas.getContext("webgl", { antialias: true, alpha: true, premultipliedAlpha: false });
  if (!gl) return null;
  let lineProgram;
  let pointProgram;
  try {
    lineProgram = compile(gl, LINE_VS, LINE_FS);
    pointProgram = compile(gl, POINT_VS, POINT_FS);
  } catch {
    return null;
  }

  const random = rand(20261206);

  // Particles, repeated one period back so the loop is seamless.
  const pPos = [];
  const pSeed = [];
  const pHue = [];
  for (let i = 0; i < 2200; i += 1) {
    const angle = random() * TAU;
    const radius = 3 + Math.pow(random(), 0.7) * 38;
    const x = Math.cos(angle) * radius;
    const y = Math.sin(angle) * radius * 0.72;
    const z = -random() * PERIOD;
    const seed = random();
    const hue = random() < 0.55 ? random() * 0.25 : 0.75 + random() * 0.25;
    for (const offset of [0, -PERIOD]) { pPos.push(x, y, z + offset); pSeed.push(seed); pHue.push(hue); }
  }
  const particles = { pos: buffer(gl, pPos), seed: buffer(gl, pSeed), hue: buffer(gl, pHue), count: pPos.length / 3 };

  // Flowing curves.
  const sPos = [];
  const sProgress = [];
  const streams = [];
  const streamCount = 24;
  for (let i = 0; i < streamCount; i += 1) {
    const base = random() * TAU;
    const radius = 5 + random() * 20;
    const swing = 0.25 + random() * 0.9;
    const k1 = 1 + Math.floor(random() * 3);
    const k2 = 2 + Math.floor(random() * 4);
    const ph1 = random() * TAU;
    const ph2 = random() * TAU;
    const ellipse = 0.6 + random() * 0.3;
    const samples = 700;
    const first = sPos.length / 3;
    for (let s = 0; s <= samples; s += 1) {
      const z = -(s / samples) * PERIOD * 2;
      const u = (z / PERIOD) * TAU;
      const angle = base + swing * Math.sin(u * k1 + ph1);
      const r = radius * (1 + 0.22 * Math.sin(u * k2 + ph2));
      sPos.push(Math.cos(angle) * r, Math.sin(angle) * r * ellipse, z);
      sProgress.push((s / samples) * 2);
    }
    streams.push({ first, count: samples + 1, t: i / (streamCount - 1), seed: random() });
  }
  const streamBuffers = { pos: buffer(gl, sPos), progress: buffer(gl, sProgress) };

  // Wireframe objects.
  const geometries = shapes().map((lines) => ({ pos: buffer(gl, lines), progress: buffer(gl, new Array(lines.length / 3).fill(0)), count: lines.length / 3 }));
  const objects = [];
  const objectCount = 20;
  for (let i = 0; i < objectCount; i += 1) {
    const angle = random() * TAU;
    const radius = 4.5 + random() * 11;
    const scale = 1.1 + random() * 1.6;
    const position = [Math.cos(angle) * radius, Math.sin(angle) * radius * 0.65, -(i + random() * 0.6) * (PERIOD / objectCount)];
    const spin = [(random() - 0.5) * 0.5, (random() - 0.5) * 0.6, (random() - 0.5) * 0.3];
    const start = [random() * 3, random() * 3, random() * 3];
    const hue = random() < 0.5 ? 0 : 1;
    for (const offset of [0, -PERIOD]) {
      objects.push({ geometry: geometries[i % geometries.length], position: [position[0], position[1], position[2] + offset], spin, rot: [...start], scale, hue });
    }
  }

  const pointer = { x: 0, y: 0, tx: 0, ty: 0 };
  let travel = 40;
  let time = 12;
  let last = performance.now();
  let running = false;
  let visible = true;
  let frame = 0;
  let yaw = 0;
  let ratio = 1;
  let projection = perspective(62, 1, 0.1, 170);

  function resize() {
    ratio = Math.min(window.devicePixelRatio || 1, 2);
    const width = canvas.clientWidth;
    const height = canvas.clientHeight;
    canvas.width = Math.round(width * ratio);
    canvas.height = Math.round(height * ratio);
    gl.viewport(0, 0, canvas.width, canvas.height);
    const aspect = width / Math.max(height, 1);
    projection = perspective(aspect < 0.8 ? 74 : 62, aspect, 0.1, 170);
    // On wide screens, turn slightly left so the vanishing point sits beside the headline.
    yaw = aspect > 1.2 ? 0.4 : 0;
  }

  function draw(dt) {
    time += dt;
    travel = (travel + dt * 8) % PERIOD;
    pointer.x += (pointer.tx - pointer.x) * Math.min(dt * 2.2, 1);
    pointer.y += (pointer.ty - pointer.y) * Math.min(dt * 2.2, 1);
    const look = THEMES[theme()];
    const camera = view(
      [pointer.x * 3 + Math.sin(time * 0.21) * 1.4, -pointer.y * 2 + Math.cos(time * 0.17) * 0.9, -travel],
      [pointer.y * 0.08 - 0.04, yaw - pointer.x * 0.1, Math.sin(time * 0.12) * 0.05],
    );

    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.enable(gl.BLEND);
    if (look.additive) gl.blendFunc(gl.SRC_ALPHA, gl.ONE); else gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);

    for (let i = 0; i < 4; i += 1) gl.disableVertexAttribArray(i);
    const { program: lp, uniforms: lu } = lineProgram;
    gl.useProgram(lp);
    gl.uniformMatrix4fv(lu.uProj, false, projection);
    gl.uniformMatrix4fv(lu.uView, false, camera);
    gl.uniform1f(lu.uFar, FAR);
    gl.uniform1f(lu.uTime, time);

    gl.uniformMatrix4fv(lu.uModel, false, model([0, 0, 0], [0, 0, 0], 1));
    gl.uniform1f(lu.uPulse, 1);
    gl.uniform1f(lu.uBase, look.streamBase);
    gl.uniform1f(lu.uStrength, look.streamStrength);
    attribute(gl, lp, "aPos", streamBuffers.pos, 3);
    attribute(gl, lp, "aProgress", streamBuffers.progress, 1);
    for (const stream of streams) {
      const color = mixColor(look.violet, look.teal, stream.t);
      gl.uniform3fv(lu.uColor, color);
      gl.uniform3fv(lu.uHighlight, look.highlight || color);
      gl.uniform1f(lu.uSeed, stream.seed);
      gl.drawArrays(gl.LINE_STRIP, stream.first, stream.count);
    }

    gl.uniform1f(lu.uPulse, 0);
    gl.uniform1f(lu.uBase, look.wire);
    for (const object of objects) {
      object.rot[0] += object.spin[0] * dt;
      object.rot[1] += object.spin[1] * dt;
      object.rot[2] += object.spin[2] * dt;
      const color = object.hue ? look.teal : look.violet;
      gl.uniform3fv(lu.uColor, color);
      gl.uniform3fv(lu.uHighlight, color);
      gl.uniformMatrix4fv(lu.uModel, false, model(object.position, object.rot, object.scale));
      attribute(gl, lp, "aPos", object.geometry.pos, 3);
      attribute(gl, lp, "aProgress", object.geometry.progress, 1);
      gl.drawArrays(gl.LINES, 0, object.geometry.count);
    }

    for (let i = 0; i < 4; i += 1) gl.disableVertexAttribArray(i);
    const { program: pp, uniforms: pu } = pointProgram;
    gl.useProgram(pp);
    gl.uniformMatrix4fv(pu.uProj, false, projection);
    gl.uniformMatrix4fv(pu.uView, false, camera);
    gl.uniform1f(pu.uFar, FAR);
    gl.uniform1f(pu.uTime, time);
    gl.uniform1f(pu.uRatio, ratio);
    gl.uniform1f(pu.uAlpha, look.points);
    gl.uniform3fv(pu.uViolet, look.violet);
    gl.uniform3fv(pu.uTeal, look.teal);
    attribute(gl, pp, "aPos", particles.pos, 3);
    attribute(gl, pp, "aSeed", particles.seed, 1);
    attribute(gl, pp, "aHue", particles.hue, 1);
    gl.drawArrays(gl.POINTS, 0, particles.count);
  }

  function loop(now) {
    const dt = Math.min((now - last) / 1000, 0.05);
    last = now;
    draw(dt);
    frame = requestAnimationFrame(loop);
  }
  function update() {
    const shouldRun = visible && !document.hidden && !reducedMotion.matches;
    if (shouldRun && !running) {
      running = true;
      last = performance.now();
      frame = requestAnimationFrame(loop);
    } else if (!shouldRun && running) {
      running = false;
      cancelAnimationFrame(frame);
    }
    if (!running) draw(0);
  }

  resize();
  draw(0);
  canvas.classList.add("is-ready");
  new ResizeObserver(() => { resize(); if (!running) draw(0); }).observe(canvas);
  new IntersectionObserver(([entry]) => { visible = entry.isIntersecting; update(); }).observe(canvas);
  document.addEventListener("visibilitychange", update);
  reducedMotion.addEventListener("change", update);
  window.addEventListener("pointermove", (event) => {
    pointer.tx = Math.max(-1, Math.min(1, (event.clientX / window.innerWidth) * 2 - 1));
    pointer.ty = Math.max(-1, Math.min(1, (event.clientY / window.innerHeight) * 2 - 1));
  }, { passive: true });
  update();
  return { redraw: () => { if (!running) draw(0); } };
}
