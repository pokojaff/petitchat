import { startHero } from "./hero.js";

const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
const root = document.documentElement;
root.classList.add("js");
const theme = () => (root.dataset.theme === "dark" ? "dark" : "light");
const redrawers = [];

// Runs a 2D canvas animation only while it is on screen and motion is allowed.
function animateCanvas(canvas, draw) {
  const context = canvas.getContext("2d");
  let width = 0;
  let height = 0;
  let visible = false;
  let running = false;
  let frame = 0;
  let last = 0;
  let time = 0;

  function resize() {
    const ratio = Math.min(window.devicePixelRatio || 1, 2);
    width = canvas.clientWidth;
    height = canvas.clientHeight;
    canvas.width = Math.round(width * ratio);
    canvas.height = Math.round(height * ratio);
    context.setTransform(ratio, 0, 0, ratio, 0, 0);
  }
  function paint(dt) {
    time += dt;
    context.clearRect(0, 0, width, height);
    draw(context, width, height, time, dt);
  }
  function loop(now) {
    const dt = Math.min((now - last) / 1000, 0.05);
    last = now;
    paint(dt);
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
  }
  resize();
  time = 3;
  paint(0);
  new ResizeObserver(() => { resize(); if (!running) paint(0); }).observe(canvas);
  new IntersectionObserver(([entry]) => { visible = entry.isIntersecting; update(); }).observe(canvas);
  document.addEventListener("visibilitychange", update);
  reducedMotion.addEventListener("change", update);
  redrawers.push(() => { if (!running) paint(0); });
}

function mix(a, b, t) {
  return [0, 1, 2].map((i) => Math.round(a[i] + (b[i] - a[i]) * t));
}
const palette = {
  light: { violet: [123, 77, 255], teal: [23, 165, 150] },
  dark: { violet: [155, 108, 255], teal: [111, 211, 199] },
};
const colorAt = (t) => mix(palette[theme()].violet, palette[theme()].teal, t);

// A small neural network with signals flowing from inputs to outputs.
function neuralNetwork() {
  const layers = [4, 6, 6, 5, 3];
  const signals = [];
  const glow = layers.map((count) => new Array(count).fill(0));
  let spawn = 0;

  function nodes(width, height) {
    const padX = 34;
    const padY = 30;
    return layers.map((count, layer) => Array.from({ length: count }, (_, index) => ({
      x: padX + (width - padX * 2) * (layer / (layers.length - 1)),
      y: padY + (height - padY * 2) * ((index + 0.5) / count),
    })));
  }
  function addSignal(layer, from) {
    const to = Math.floor(Math.random() * layers[layer + 1]);
    signals.push({ layer, from, to, t: 0, speed: 0.8 + Math.random() * 0.7 });
  }

  return (ctx, width, height, time, dt) => {
    const points = nodes(width, height);
    ctx.lineWidth = 1;
    for (let layer = 0; layer < layers.length - 1; layer += 1) {
      for (const a of points[layer]) {
        for (const b of points[layer + 1]) {
          ctx.strokeStyle = theme() === "dark" ? "rgba(190, 170, 255, 0.09)" : "rgba(110, 80, 200, 0.12)";
          ctx.beginPath();
          ctx.moveTo(a.x, a.y);
          ctx.lineTo(b.x, b.y);
          ctx.stroke();
        }
      }
    }
    spawn -= dt;
    if (spawn <= 0 || signals.length === 0) {
      spawn = 0.12;
      addSignal(0, Math.floor(Math.random() * layers[0]));
    }
    for (let i = signals.length - 1; i >= 0; i -= 1) {
      const signal = signals[i];
      signal.t += dt * signal.speed;
      const a = points[signal.layer][signal.from];
      const b = points[signal.layer + 1][signal.to];
      if (signal.t >= 1) {
        glow[signal.layer + 1][signal.to] = 1;
        signals.splice(i, 1);
        if (signal.layer + 1 < layers.length - 1 && Math.random() < 0.85) {
          addSignal(signal.layer + 1, signal.to);
          if (Math.random() < 0.35) addSignal(signal.layer + 1, signal.to);
        }
        continue;
      }
      const [r, g, bl] = colorAt((signal.layer + signal.t) / (layers.length - 1));
      const x = a.x + (b.x - a.x) * signal.t;
      const y = a.y + (b.y - a.y) * signal.t;
      const tail = Math.max(signal.t - 0.22, 0);
      const gradient = ctx.createLinearGradient(a.x + (b.x - a.x) * tail, a.y + (b.y - a.y) * tail, x, y);
      gradient.addColorStop(0, `rgba(${r},${g},${bl},0)`);
      gradient.addColorStop(1, `rgba(${r},${g},${bl},0.95)`);
      ctx.strokeStyle = gradient;
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(a.x + (b.x - a.x) * tail, a.y + (b.y - a.y) * tail);
      ctx.lineTo(x, y);
      ctx.stroke();
      ctx.fillStyle = `rgba(${r},${g},${bl},1)`;
      ctx.beginPath();
      ctx.arc(x, y, 1.8, 0, Math.PI * 2);
      ctx.fill();
    }
    points.forEach((column, layer) => {
      const [r, g, b] = colorAt(layer / (layers.length - 1));
      column.forEach((point, index) => {
        glow[layer][index] = Math.max(glow[layer][index] - dt * 1.6, 0);
        const lit = glow[layer][index] + (layer === 0 ? 0.35 + 0.25 * Math.sin(time * 2 + index) : 0);
        if (lit > 0.02) {
          ctx.fillStyle = `rgba(${r},${g},${b},${0.22 * lit})`;
          ctx.beginPath();
          ctx.arc(point.x, point.y, 12 * lit + 4, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.fillStyle = theme() === "dark" ? "#14121d" : "#ffffff";
        ctx.strokeStyle = `rgba(${r},${g},${b},${0.55 + 0.45 * Math.min(lit, 1)})`;
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.arc(point.x, point.y, 4.5, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      });
    });
  };
}

// Soft flowing curves for the contact section.
function flowLines() {
  const count = 34;
  return (ctx, width, height, time) => {
    ctx.lineWidth = 1;
    for (let i = 0; i < count; i += 1) {
      const t = i / (count - 1);
      const [r, g, b] = colorAt(t);
      ctx.strokeStyle = `rgba(${r},${g},${b},${0.08 + 0.28 * Math.sin(t * Math.PI)})`;
      ctx.beginPath();
      const steps = 80;
      for (let s = 0; s <= steps; s += 1) {
        const u = s / steps;
        const x = u * width;
        const y = height * (0.5
          + 0.22 * Math.sin(u * 3.1 + time * 0.35 + t * 2.4)
          + 0.12 * Math.sin(u * 7.3 - time * 0.27 + t * 5.1)
          + (t - 0.5) * 0.42 * Math.cos(u * 2.2 + time * 0.2));
        if (s === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
      }
      ctx.stroke();
    }
  };
}

const heroCanvas = document.querySelector(".hero-canvas");
if (heroCanvas) {
  const hero = startHero(heroCanvas, { reducedMotion, theme });
  if (hero) redrawers.push(hero.redraw);
}

const neural = document.querySelector(".neural-canvas");
if (neural) animateCanvas(neural, neuralNetwork());

const flow = document.querySelector(".flow-canvas");
if (flow) animateCanvas(flow, flowLines());

const themeButton = document.querySelector(".theme-toggle");
const syncThemeButton = () => {
  const dark = theme() === "dark";
  themeButton.setAttribute("aria-pressed", String(dark));
  themeButton.setAttribute("aria-label", dark ? "Switch to light mode" : "Switch to dark mode");
  document.querySelector('meta[name="theme-color"]').content = dark ? "#0b0a10" : "#ffffff";
};
syncThemeButton();
themeButton.addEventListener("click", () => {
  root.dataset.theme = theme() === "dark" ? "light" : "dark";
  try { localStorage.setItem("theme", root.dataset.theme); } catch {}
  syncThemeButton();
  redrawers.forEach((redraw) => redraw());
});

const menuButton = document.querySelector(".menu-toggle");
const nav = document.getElementById("site-nav");
const setMenu = (open) => {
  menuButton.setAttribute("aria-expanded", String(open));
  menuButton.setAttribute("aria-label", open ? "Close menu" : "Open menu");
  document.body.classList.toggle("menu-open", open);
};
menuButton.addEventListener("click", () => setMenu(menuButton.getAttribute("aria-expanded") !== "true"));
nav.addEventListener("click", (event) => { if (event.target.closest("a")) setMenu(false); });
document.addEventListener("keydown", (event) => {
  if (event.key === "Escape" && document.body.classList.contains("menu-open")) { setMenu(false); menuButton.focus(); }
});
window.matchMedia("(min-width: 860px)").addEventListener("change", () => setMenu(false));

const header = document.querySelector(".site-header");
const onScroll = () => header.classList.toggle("is-scrolled", window.scrollY > 24);
onScroll();
window.addEventListener("scroll", onScroll, { passive: true });

const steps = document.querySelector(".steps");
if (steps) {
  const updateSteps = () => {
    const box = steps.getBoundingClientRect();
    const progress = (window.innerHeight * 0.6 - box.top) / box.height;
    steps.style.setProperty("--progress", Math.min(Math.max(progress, 0), 1).toFixed(3));
    steps.querySelectorAll(".step").forEach((step) => {
      step.classList.toggle("is-active", step.getBoundingClientRect().top < window.innerHeight * 0.6);
    });
  };
  updateSteps();
  window.addEventListener("scroll", updateSteps, { passive: true });
  window.addEventListener("resize", updateSteps);
}

const pipeline = document.querySelector(".pipeline");
if (pipeline) {
  const stages = [...pipeline.querySelectorAll(".pipeline-stage")];
  let step = 0;
  let timer = 0;
  const show = (count) => {
    stages.forEach((stage, index) => stage.classList.toggle("is-done", index < count));
    pipeline.style.setProperty("--beam", count <= 1 ? 0 : (count - 1) / (stages.length - 1));
  };
  const tick = () => {
    step += 1;
    if (step > stages.length + 3) {
      step = 0;
      pipeline.classList.add("is-resetting");
      show(0);
      setTimeout(() => pipeline.classList.remove("is-resetting"), 600);
    } else {
      show(Math.min(step, stages.length));
    }
  };
  const run = (on) => {
    clearInterval(timer);
    if (reducedMotion.matches) { show(stages.length); return; }
    if (on) timer = setInterval(tick, 850);
  };
  new IntersectionObserver(([entry]) => run(entry.isIntersecting)).observe(pipeline);
  reducedMotion.addEventListener("change", () => run(true));
}

const revealObserver = new IntersectionObserver((entries) => {
  for (const entry of entries) {
    if (entry.isIntersecting) {
      entry.target.classList.add("is-in");
      revealObserver.unobserve(entry.target);
    }
  }
}, { rootMargin: "0px 0px -8% 0px" });
document.querySelectorAll(".reveal").forEach((element) => revealObserver.observe(element));
