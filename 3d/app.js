import * as THREE from "three";
import { RoomEnvironment } from "./vendor/RoomEnvironment.js";
import { CONFIG } from "./config.js";
import { LAND } from "./land.js";

/* ====================================================================
   Helpers & text
   ==================================================================== */

const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const fmtIN = new Intl.NumberFormat("en-IN");
const fmtDate = (d) => d.toLocaleDateString("en-IN", { day: "numeric", month: "long", year: "numeric", timeZone: "Asia/Kolkata" });
const clamp01 = (k) => Math.min(1, Math.max(0, k));
const ease = (k) => (k < 0.5 ? 2 * k * k : 1 - (-2 * k + 2) ** 2 / 2);
const D2R = Math.PI / 180;
const R_EARTH_KM = 6371;

const metDate = new Date(CONFIG.metOn);
$$("[data-her]").forEach((el) => (el.textContent = CONFIG.herName));
$$("[data-me]").forEach((el) => (el.textContent = CONFIG.myName));
$$("[data-met]").forEach((el) => (el.textContent = fmtDate(metDate)));
$$("[data-today]").forEach((el) => (el.textContent = fmtDate(new Date())));
$("#special-line").textContent = CONFIG.specialLine;
document.title = `${CONFIG.herName}'s Valentine in 3D`;

/* ====================================================================
   HTML-in-Canvas: draw real HTML onto canvases that become 3D textures.
   Falls back to plain canvas drawing where the browser lacks it.
   ==================================================================== */

const screenCanvas = $("#screen-canvas");
const screenHtml = $("#screen-html");
const rxCanvas = $("#rx-canvas");
const rxHtml = $("#rx-html");

// Drawing is only allowed inside the canvas "paint" event, so detect the API here
// and switch to the fallback later if a paint ever fails.
let HIC = "drawElementImage" in CanvasRenderingContext2D.prototype && "requestPaint" in HTMLCanvasElement.prototype;
console.info("HTML-in-Canvas:", HIC ? "on" : "not supported, using canvas fallback");
function hicFailed(err) {
  if (!HIC) return;
  console.warn("HTML-in-Canvas paint failed, using canvas fallback:", err && err.message);
  HIC = false;
  screenState = "";
  drawRxFallback();
}

/* ====================================================================
   Audio
   ==================================================================== */

let actx = null, master = null, soundOn = true, musicPlaying = false, songEl = null;

function ensureAudio() {
  try {
    if (!actx) {
      const C = window.AudioContext || window.webkitAudioContext;
      if (!C) return;
      actx = new C();
      master = actx.createGain();
      master.gain.value = soundOn ? 1 : 0;
      master.connect(actx.destination);
    }
    if (actx.state === "suspended") actx.resume();
  } catch (e) { /* no audio */ }
}

function tone(freq, start, dur, type, gain) {
  if (!actx) return;
  const osc = actx.createOscillator();
  const g = actx.createGain();
  osc.type = type;
  osc.frequency.value = freq;
  g.gain.setValueAtTime(0, start);
  g.gain.linearRampToValueAtTime(gain, start + 0.01);
  g.gain.exponentialRampToValueAtTime(0.0001, start + dur);
  osc.connect(g).connect(master);
  osc.start(start);
  osc.stop(start + dur + 0.05);
}
const blip = (freq, vol = 0.04, dur = 0.09) => actx && soundOn && tone(freq, actx.currentTime + 0.005, dur, "sine", vol);

$("#sound").addEventListener("click", () => {
  soundOn = !soundOn;
  ensureAudio();
  if (master) master.gain.value = soundOn ? 1 : 0;
  if (songEl) songEl.muted = !soundOn;
  $("#sound").textContent = soundOn ? "🔊" : "🔇";
  $("#sound").setAttribute("aria-label", soundOn ? "Mute sound" : "Unmute sound");
});

/* ====================================================================
   ECG engine: one heartbeat, drawn on the top bar and the 3D monitor
   ==================================================================== */

const gauss = (p, mu, s) => Math.exp(-((p - mu) ** 2) / (2 * s * s));
const wave = (p) =>
  0.12 * gauss(p, 0.15, 0.025) - 0.12 * gauss(p, 0.27, 0.008) + 1.0 * gauss(p, 0.3, 0.01) -
  0.24 * gauss(p, 0.325, 0.01) + 0.28 * gauss(p, 0.52, 0.04);

class Sweep {
  constructor(canvas, opts) {
    this.canvas = canvas;
    this.ctx = canvas.getContext("2d");
    Object.assign(this, { color: "#2457a6", alarmColor: "#e5383b", width: 2, speed: 110, baseline: 0.62, amp: 0.5, gap: 16, glow: 0 }, opts);
    this.x = 0;
    this.last = null;
  }
  fitToCss() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const r = this.canvas.getBoundingClientRect();
    this.canvas.width = Math.max(1, Math.round(r.width * dpr));
    this.canvas.height = Math.max(1, Math.round(r.height * dpr));
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.w = r.width;
    this.h = r.height;
    this.x = 0;
    this.last = null;
  }
  setSize(w, h) {
    this.canvas.width = w;
    this.canvas.height = h;
    this.w = w;
    this.h = h;
    this.x = 0;
    this.last = null;
  }
  push(v, dt, alarm) {
    const ctx = this.ctx;
    const nx = this.x + this.speed * dt;
    const y = this.h * this.baseline - v * this.h * this.amp;
    if (nx > this.w) { this.x = 0; this.last = null; return; }
    ctx.clearRect(nx, 0, this.gap, this.h);
    if (this.last !== null) {
      const c = alarm ? this.alarmColor : this.color;
      ctx.strokeStyle = c;
      ctx.lineWidth = this.width;
      ctx.lineJoin = "round";
      ctx.shadowColor = c;
      ctx.shadowBlur = this.glow;
      ctx.beginPath();
      ctx.moveTo(this.x, this.last);
      ctx.lineTo(nx, y);
      ctx.stroke();
    }
    this.x = nx;
    this.last = y;
  }
}

const headerSweep = new Sweep($("#ecg"), { color: "#2457a6" });
headerSweep.fitToCss();

const screenEcgCanvas = document.createElement("canvas");
const screenSweep = new Sweep(screenEcgCanvas, { color: "#7fd0ff", alarmColor: "#ff5468", width: 4, speed: 220, glow: 10, gap: 26 });

const ecg = { phase: 0, hr: 72, targetHR: 72, running: false };
let alarm = false;
let beatImpulse = 0;
const beatListeners = [];

function onBeat() {
  const bh = $("#beat-heart");
  bh.classList.add("pulse");
  setTimeout(() => bh.classList.remove("pulse"), 110);
  beatImpulse = 1;
  beatListeners.forEach((f) => f());
  if (!musicPlaying && !alarm) blip(ecg.hr > 120 ? 1046 : 880, 0.03);
}

let lastAlarmBeep = 0;
function ecgTick(dt, now) {
  ecg.hr += (ecg.targetHR - ecg.hr) * Math.min(1, dt * 1.5);
  const n = Math.max(1, Math.ceil((dt * screenSweep.speed) / 3));
  for (let i = 0; i < n; i++) {
    const sdt = dt / n;
    let v = 0;
    if (ecg.running) {
      ecg.phase += (sdt * ecg.hr) / 60;
      if (ecg.phase >= 1) { ecg.phase -= 1; onBeat(); }
      v = wave(ecg.phase);
    }
    headerSweep.push(v, sdt, alarm);
    screenSweep.push(v, sdt, alarm);
  }
  if (ecg.running) $("#hr").textContent = Math.round(ecg.hr);
  if (alarm && actx && soundOn && now - lastAlarmBeep > 500) {
    lastAlarmBeep = now;
    tone(988, actx.currentTime + 0.01, 0.14, "square", 0.025);
    tone(784, actx.currentTime + 0.2, 0.14, "square", 0.025);
  }
}

const statusEl = $("#status");
let statusText = "STANDBY";
function setStatus(t) { statusText = t; statusEl.textContent = t; }
function setAlarm(on) {
  if (alarm === on) return;
  alarm = on;
  document.body.classList.toggle("alarm", on);
  if (on) { ecg.targetHR = 180; setStatus("⚠ CODE RED: WRONG BUTTON"); }
}

/* ====================================================================
   Three.js scene
   ==================================================================== */

let renderer;
try {
  renderer = new THREE.WebGLRenderer({ canvas: $("#scene"), antialias: true, powerPreference: "high-performance" });
} catch (e) {
  $("#no-webgl").classList.add("show");
  throw e;
}
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
renderer.setSize(window.innerWidth, window.innerHeight);

const BG = new THREE.Color("#fbf7f1");
const scene = new THREE.Scene();
scene.background = BG;
scene.fog = new THREE.Fog(BG, 20, 90);

const pmrem = new THREE.PMREMGenerator(renderer);
scene.environment = pmrem.fromScene(new RoomEnvironment(renderer), 0.04).texture;

scene.add(new THREE.HemisphereLight(0xffffff, 0xdfe7f5, 0.5));
const sun = new THREE.DirectionalLight(0xffffff, 1.1);
sun.position.set(6, 10, 12);
scene.add(sun);

const camera = new THREE.PerspectiveCamera(40, window.innerWidth / window.innerHeight, 0.1, 500);
camera.position.set(0, 0, 30);

const COLORS = { heart: new THREE.Color("#d62839"), blue: new THREE.Color("#2457a6"), blue2: new THREE.Color("#3f7fd0") };

/* ---------- small texture helpers ---------- */

function canvasTex(w, h, draw) {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  draw(c.getContext("2d"), w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = renderer.capabilities.getMaxAnisotropy();
  return t;
}
const dotTex = canvasTex(64, 64, (g) => {
  const grd = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  grd.addColorStop(0, "rgba(255,255,255,1)");
  grd.addColorStop(0.55, "rgba(255,255,255,1)");
  grd.addColorStop(1, "rgba(255,255,255,0)");
  g.fillStyle = grd;
  g.fillRect(0, 0, 64, 64);
});
const emojiTex = (e) => canvasTex(128, 128, (g) => {
  g.font = "96px 'Apple Color Emoji','Noto Color Emoji','Segoe UI Emoji',sans-serif";
  g.textAlign = "center";
  g.textBaseline = "middle";
  g.fillText(e, 64, 70);
});

/* ---------- the heart ---------- */

const heartGeo = (() => {
  const s = new THREE.Shape();
  s.moveTo(5, 5);
  s.bezierCurveTo(5, 5, 4, 0, 0, 0);
  s.bezierCurveTo(-6, 0, -6, 7, -6, 7);
  s.bezierCurveTo(-6, 11, -3, 15.4, 5, 19);
  s.bezierCurveTo(12, 15.4, 16, 11, 16, 7);
  s.bezierCurveTo(16, 7, 16, 0, 10, 0);
  s.bezierCurveTo(7, 0, 5, 5, 5, 5);
  const g = new THREE.ExtrudeGeometry(s, { depth: 3, bevelEnabled: true, bevelSegments: 10, steps: 1, bevelSize: 1.3, bevelThickness: 1.8, curveSegments: 40 });
  g.center();
  g.rotateZ(Math.PI);
  g.scale(1 / 11, 1 / 11, 1 / 11);
  g.computeVertexNormals();
  return g;
})();
const heartMat = new THREE.MeshPhysicalMaterial({ color: COLORS.heart, roughness: 0.28, metalness: 0.05, clearcoat: 1, clearcoatRoughness: 0.12 });
const smallHeartMat = new THREE.MeshPhysicalMaterial({ color: "#ff6b81", roughness: 0.35, clearcoat: 0.8 });

function makeOrbit(count, radius, scale, mat = smallHeartMat) {
  const mesh = new THREE.InstancedMesh(heartGeo, mat, count);
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), p = new THREE.Vector3(), sc = new THREE.Vector3(scale, scale, scale), e = new THREE.Euler();
  return {
    mesh,
    update(t) {
      for (let i = 0; i < count; i++) {
        const a = t * 0.35 + (i / count) * Math.PI * 2;
        p.set(Math.cos(a) * radius, Math.sin(a * 2 + i) * 0.7, Math.sin(a) * radius);
        e.set(0, -a + Math.PI / 2, Math.sin(t + i) * 0.3);
        q.setFromEuler(e);
        m.compose(p, q, sc);
        mesh.setMatrixAt(i, m);
      }
      mesh.instanceMatrix.needsUpdate = true;
    },
  };
}

/* ====================================================================
   Stations: one 3D centrepiece per step, spaced along a corridor
   ==================================================================== */

const STEP_NAMES = ["gate", "admission", "distance", "heartbeats", "vitals", "rx", "history", "openwhen", "question", "discharge"];
const GAP = 70;
const stations = {};

function addStation(name, build) {
  const index = STEP_NAMES.indexOf(name);
  const group = new THREE.Group();
  group.position.set(0, 0, -index * GAP);
  scene.add(group);
  const spin = new THREE.Group(); // the part the viewer can drag to rotate
  group.add(spin);
  const st = Object.assign({ name, index, group, spin, size: 3.5, t: 0, update() {}, enter() {}, focus: null }, build(spin, group));
  stations[name] = st;
  return st;
}

/* ---------- 0. Gate: a big glossy heart ---------- */
addStation("gate", (spin) => {
  const heart = new THREE.Mesh(heartGeo, heartMat);
  spin.add(heart);
  const orbit = makeOrbit(16, 3.3, 0.22);
  spin.add(orbit.mesh);
  return {
    size: 3.8,
    update(dt, t) {
      heart.rotation.y = Math.sin(t * 0.6) * 0.5;
      heart.scale.setScalar(1.7 * (1 + 0.08 * beatImpulse));
      heart.position.y = Math.sin(t * 1.2) * 0.12;
      orbit.update(t);
    },
  };
});

/* ---------- 1. Admission: an ECG line that turns into a heart ---------- */
addStation("admission", (spin) => {
  const paper = new THREE.Mesh(
    new THREE.PlaneGeometry(16.5, 5.2),
    new THREE.MeshStandardMaterial({
      roughness: 0.95,
      map: canvasTex(1024, 322, (g, w, h) => {
        g.fillStyle = "#fff6f5";
        g.fillRect(0, 0, w, h);
        for (let x = 0; x <= w; x += 16) { g.strokeStyle = x % 80 === 0 ? "rgba(214,40,57,0.28)" : "rgba(214,40,57,0.1)"; g.lineWidth = x % 80 === 0 ? 2 : 1; g.beginPath(); g.moveTo(x, 0); g.lineTo(x, h); g.stroke(); }
        for (let y = 0; y <= h; y += 16) { g.strokeStyle = y % 80 === 0 ? "rgba(214,40,57,0.28)" : "rgba(214,40,57,0.1)"; g.lineWidth = y % 80 === 0 ? 2 : 1; g.beginPath(); g.moveTo(0, y); g.lineTo(w, y); g.stroke(); }
      }),
    })
  );
  paper.position.z = -0.3;
  spin.add(paper);

  // Same path as the tour: flat line, a QRS spike, a heart, flat line.
  const pts = [[0, 80], [120, 80], [130, 72], [140, 80], [158, 80], [166, 90], [178, 8], [190, 104], [200, 80], [330, 80]];
  for (let k = 0; k <= 140; k++) {
    const t = Math.PI + (k / 140) * 2 * Math.PI;
    const x = 16 * Math.sin(t) ** 3;
    const y = 13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t);
    pts.push([360 + 2.3 * x, 80 - 2.3 * (y + 17)]);
  }
  pts.push([390, 80], [600, 80]);
  const toV = ([x, y]) => new THREE.Vector3((x - 300) / 40, (45 - y) / 40, 0);
  const path = new THREE.CurvePath();
  for (let i = 1; i < pts.length; i++) {
    const a = toV(pts[i - 1]), b = toV(pts[i]);
    if (a.distanceTo(b) > 1e-4) path.add(new THREE.LineCurve3(a, b));
  }
  const SEG = 900, RAD = 8;
  const tubeGeo = new THREE.TubeGeometry(path, SEG, 0.075, RAD, false);
  const tubeMat = new THREE.MeshStandardMaterial({ color: COLORS.blue.clone(), roughness: 0.35, metalness: 0.1, emissive: COLORS.blue.clone(), emissiveIntensity: 0.2 });
  const tube = new THREE.Mesh(tubeGeo, tubeMat);
  spin.add(tube);
  const tip = new THREE.Mesh(new THREE.SphereGeometry(0.17, 20, 16), new THREE.MeshBasicMaterial({ color: COLORS.heart }));
  spin.add(tip);
  const pop = new THREE.Mesh(heartGeo, heartMat);
  pop.position.set(toV([360, 46]).x, toV([360, 46]).y, 0.6);
  spin.add(pop);

  let p = 0, done = 0;
  return {
    size: 7.9,
    enter() { p = 0; done = 0; tubeMat.color.copy(COLORS.blue); tubeMat.emissive.copy(COLORS.blue); pop.scale.setScalar(0.0001); tip.visible = true; },
    update(dt, t) {
      if (p < 1) {
        p = Math.min(1, p + dt / 3.4);
        const k = ease(p);
        tubeGeo.setDrawRange(0, Math.floor(k * SEG) * RAD * 6);
        tip.position.copy(path.getPointAt(Math.max(0.0001, k)));
        if (p >= 1) tip.visible = false;
      } else {
        done = Math.min(1, done + dt / 1.2);
        tubeMat.color.lerpColors(COLORS.blue, COLORS.heart, done);
        tubeMat.emissive.lerpColors(COLORS.blue, COLORS.heart, done);
        const s = done < 1 ? 0.9 * Math.sin(done * Math.PI * 0.75) / Math.sin(Math.PI * 0.75) : 0.9;
        pop.scale.setScalar(Math.max(0.0001, s * (1 + 0.08 * beatImpulse)));
        pop.rotation.y = Math.sin(t * 1.4) * 0.6;
      }
    },
  };
});

/* ---------- 2. Distance: a dotted globe with an arc from me to her ---------- */
addStation("distance", (spin) => {
  const R = 5;
  const ll = (lat, lon, r = R) => {
    const phi = (90 - lat) * D2R, th = (lon + 180) * D2R;
    return new THREE.Vector3(-r * Math.sin(phi) * Math.cos(th), r * Math.cos(phi), r * Math.sin(phi) * Math.sin(th));
  };
  const globe = new THREE.Group();
  spin.add(globe);

  globe.add(new THREE.Mesh(new THREE.SphereGeometry(R, 64, 48), new THREE.MeshStandardMaterial({ color: "#f3f6fb", roughness: 0.8 })));
  spin.add(new THREE.Mesh(
    new THREE.SphereGeometry(R * 1.05, 48, 32),
    new THREE.MeshBasicMaterial({ color: "#cfdcf1", transparent: true, opacity: 0.35, side: THREE.BackSide, depthWrite: false })
  ));

  const pos = new Float32Array((LAND.length / 2) * 3);
  for (let i = 0; i < LAND.length; i += 2) {
    const v = ll(LAND[i] / 10, LAND[i + 1] / 10, R * 1.004);
    pos.set([v.x, v.y, v.z], (i / 2) * 3);
  }
  const landGeo = new THREE.BufferGeometry();
  landGeo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  globe.add(new THREE.Points(landGeo, new THREE.PointsMaterial({ color: COLORS.blue, size: 0.11, map: dotTex, transparent: true, alphaTest: 0.35 })));

  const gratMat = new THREE.LineBasicMaterial({ color: COLORS.blue, transparent: true, opacity: 0.12 });
  for (let lat = -60; lat <= 60; lat += 30) {
    const g = new THREE.BufferGeometry().setFromPoints(Array.from({ length: 121 }, (_, i) => ll(lat, i * 3, R * 1.002)));
    globe.add(new THREE.Line(g, gratMat));
  }
  for (let lon = 0; lon < 360; lon += 30) {
    const g = new THREE.BufferGeometry().setFromPoints(Array.from({ length: 61 }, (_, i) => ll(-90 + i * 3, lon, R * 1.002)));
    globe.add(new THREE.Line(g, gratMat));
  }

  const A = ll(CONFIG.me.lat, CONFIG.me.lon, R * 1.003);
  const B = ll(CONFIG.her.lat, CONFIG.her.lon, R * 1.003);
  const pin = (v, color) => {
    const g = new THREE.Group();
    g.position.copy(v);
    g.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), v.clone().normalize());
    g.add(new THREE.Mesh(new THREE.SphereGeometry(0.06, 16, 12), new THREE.MeshBasicMaterial({ color })));
    const ring = new THREE.Mesh(new THREE.RingGeometry(0.09, 0.12, 40), new THREE.MeshBasicMaterial({ color, transparent: true, side: THREE.DoubleSide }));
    g.add(ring);
    globe.add(g);
    return ring;
  };
  const rings = [pin(A, COLORS.blue), pin(B, COLORS.heart)];

  const angle = A.angleTo(B);
  const mid = A.clone().add(B).normalize().multiplyScalar(R * (1 + Math.max(0.08, angle * 0.6)));
  const arcCurve = new THREE.QuadraticBezierCurve3(A, mid, B);
  const ARC_SEG = 160;
  const arcGeo = new THREE.TubeGeometry(arcCurve, ARC_SEG, 0.028, 8, false);
  globe.add(new THREE.Mesh(arcGeo, new THREE.MeshBasicMaterial({ color: COLORS.heart })));
  const traveller = new THREE.Sprite(new THREE.SpriteMaterial({ map: emojiTex("💌") }));
  traveller.scale.setScalar(0.42);
  globe.add(traveller);

  // Turn the globe so the two cities face the camera, north up.
  const latC = (CONFIG.me.lat + CONFIG.her.lat) / 2, lonC = (CONFIG.me.lon + CONFIG.her.lon) / 2;
  const yaw = Math.PI / 2 - (lonC + 180) * D2R;
  const pitch = latC * D2R;

  const distanceKm = Math.round(R_EARTH_KM * angle);
  const kmEl = $("#km"), km2El = $("#km2"), second = $("#hearts-distance");
  const labelMe = $("#label-me"), labelHer = $("#label-her");
  labelMe.textContent = `${CONFIG.me.name} (me)`;
  labelHer.textContent = `${CONFIG.her.name} (you)`;
  const focusPoint = new THREE.Vector3();
  const tmp = new THREE.Vector3();
  let revealed = false, finished = false;

  const st = {
    size: 5.8,
    enter() {
      this.t = 0;
      spin.rotation.set(0, 0, 0);
      globe.rotation.set(pitch, yaw - 2.6, 0);
      arcGeo.setDrawRange(0, 0);
      traveller.visible = false;
      kmEl.textContent = "0 km";
      km2El.textContent = fmtIN.format(distanceKm) + " km";
      second.classList.remove("show");
      revealed = finished = false;
      this.focus = null;
    },
    update(dt, t) {
      const e = this.t;
      globe.rotation.y = yaw - 2.6 * (1 - ease(clamp01(e / 2.4)));
      rings.forEach((r, i) => { const k = (t * 0.8 + i * 0.5) % 1; r.scale.setScalar(1 + k * 1.6); r.material.opacity = 1 - k; });
      if (e > 2.4 && !this.focus) {
        globe.updateMatrixWorld(true);
        focusPoint.copy(A).add(B).multiplyScalar(0.5).normalize().multiplyScalar(R);
        globe.localToWorld(focusPoint);
        this.focus = { center: focusPoint, size: Math.max(2.6, A.distanceTo(B) * 1.6) };
      }
      const k = ease(clamp01((e - 3.1) / 3.2));
      if (e > 3.1) {
        arcGeo.setDrawRange(0, Math.floor(k * ARC_SEG) * 8 * 6);
        traveller.visible = k < 1;
        traveller.position.copy(arcCurve.getPoint(k)).multiplyScalar(1.02);
        kmEl.textContent = fmtIN.format(Math.round(distanceKm * k)) + " km";
      }
      if (e > 6.9 && !revealed) { revealed = true; second.classList.add("show"); }
      if (e > 7.8) {
        const k2 = ease(clamp01((e - 7.8) / 2.2));
        km2El.textContent = k2 < 1 ? fmtIN.format(Math.round(distanceKm * (1 - k2))) + " km" : "0 km 💞";
        if (k2 >= 1 && !finished) { finished = true; ecg.targetHR = 96; setStatus("♥ HEARTS IN SYNC ♥"); }
      }
      // City labels follow the pins on screen.
      const show = e > 3.1 && cur === this.index;
      [[A, labelMe], [B, labelHer]].forEach(([v, el]) => {
        if (!show) { el.style.display = "none"; return; }
        tmp.copy(v);
        globe.localToWorld(tmp);
        const facing = tmp.clone().sub(spin.getWorldPosition(new THREE.Vector3())).normalize().dot(camera.position.clone().sub(tmp).normalize()) > 0.1;
        tmp.project(camera);
        el.style.display = facing ? "block" : "none";
        el.style.left = ((tmp.x + 1) / 2) * window.innerWidth + "px";
        el.style.top = ((1 - tmp.y) / 2) * window.innerHeight + "px";
      });
    },
  };
  return st;
});

/* ---------- 3. Heartbeats: a heart beating with rings ---------- */
addStation("heartbeats", (spin) => {
  const heart = new THREE.Mesh(heartGeo, heartMat);
  spin.add(heart);
  const ringMat = () => new THREE.MeshBasicMaterial({ color: COLORS.heart, transparent: true, opacity: 0 });
  const rings = Array.from({ length: 4 }, () => {
    const r = new THREE.Mesh(new THREE.TorusGeometry(1.5, 0.03, 8, 96), ringMat());
    r.userData.life = 1;
    spin.add(r);
    return r;
  });
  let next = 0;
  beatListeners.push(() => { const r = rings[next++ % rings.length]; r.userData.life = 0; });
  return {
    size: 3.6,
    update(dt, t) {
      heart.scale.setScalar(1.6 * (1 + 0.12 * beatImpulse));
      heart.rotation.y = Math.sin(t * 0.5) * 0.4;
      rings.forEach((r) => {
        r.userData.life = Math.min(1, r.userData.life + dt / 1.4);
        const k = r.userData.life;
        r.scale.setScalar(1 + k * 1.4);
        r.material.opacity = (1 - k) * 0.7;
      });
    },
  };
});

/* ---------- 4. Vitals: a bedside monitor showing live HTML ---------- */
const screenTexCanvas = document.createElement("canvas");
screenTexCanvas.width = 1024;
screenTexCanvas.height = 670;
const screenCtx = screenTexCanvas.getContext("2d");
const screenTex = new THREE.CanvasTexture(screenTexCanvas);
screenTex.colorSpace = THREE.SRGBColorSpace;
screenTex.anisotropy = renderer.capabilities.getMaxAnisotropy();

let slot = { x: 28, y: 100, w: 690, h: 340 };
const fallbackLayer = document.createElement("canvas");
fallbackLayer.width = 1024;
fallbackLayer.height = 670;

function measureSlot() {
  if (!HIC) return;
  const sr = screenHtml.getBoundingClientRect(), er = $("#s-ecg-slot").getBoundingClientRect();
  if (er.width > 10) slot = { x: er.left - sr.left + 3, y: er.top - sr.top + 36, w: er.width - 6, h: er.height - 42 };
}

function roundRect(g, x, y, w, h, r) {
  g.beginPath();
  g.moveTo(x + r, y);
  g.arcTo(x + w, y, x + w, y + h, r);
  g.arcTo(x + w, y + h, x, y + h, r);
  g.arcTo(x, y + h, x, y, r);
  g.arcTo(x, y, x + w, y, r);
  g.closePath();
}

function drawScreenFallback(hr, status, isAlarm) {
  const g = fallbackLayer.getContext("2d");
  const mono = "'Share Tech Mono', monospace";
  g.fillStyle = "#10203a";
  g.fillRect(0, 0, 1024, 670);
  g.font = `24px ${mono}`;
  g.fillStyle = "#8fb3e8";
  g.textAlign = "left";
  g.fillText("BED 14 · CARDIOLOGY", 26, 52);
  g.textAlign = "right";
  g.fillStyle = "#ff6b7d";
  g.fillText(`♥ ${CONFIG.herName}`, 998, 52);
  g.strokeStyle = "rgba(143,179,232,0.25)";
  g.lineWidth = 2;
  roundRect(g, 26, 72, 694, 378, 12); g.stroke();
  roundRect(g, 738, 72, 260, 182, 12); g.stroke();
  roundRect(g, 738, 268, 260, 182, 12); g.stroke();
  g.textAlign = "left"; g.fillStyle = "#8fb3e8"; g.font = `20px ${mono}`;
  g.fillText("II ×1", 38, 98); g.fillText("HR", 754, 100); g.fillText("SpO₂", 754, 296);
  g.textAlign = "right";
  g.font = `92px ${mono}`; g.fillStyle = "#ff5468"; g.fillText(String(hr), 982, 212);
  g.font = `68px ${mono}`; g.fillStyle = "#5ec8ff"; g.fillText("100", 982, 396);
  g.font = `18px ${mono}`; g.fillStyle = "#8fb3e8"; g.fillText("bpm", 982, 240); g.fillText("% · you're my oxygen", 982, 432);
  const cells = [["B.P.", "Butterflies ✓"], ["TEMP", "Rising 🔥"], ["PATIENT", CONFIG.myName]];
  cells.forEach(([k, v], i) => {
    const x = 26 + i * 330;
    roundRect(g, x, 466, 312, 84, 12); g.stroke();
    g.textAlign = "left"; g.font = `20px ${mono}`; g.fillStyle = "#8fb3e8"; g.fillText(k, x + 14, 494);
    g.font = `27px ${mono}`; g.fillStyle = "#e8f0ff"; g.fillText(v, x + 14, 534);
  });
  g.font = `26px ${mono}`; g.fillStyle = isAlarm ? "#ff5468" : "#8fb3e8"; g.fillText(status, 26, 618);
  slot = { x: 29, y: 108, w: 688, h: 338 };
}

let screenState = "";
function updateScreenContent() {
  const hr = ecg.running ? Math.round(ecg.hr) : "--";
  const key = `${hr}|${statusText}|${alarm}`;
  if (key === screenState) return;
  screenState = key;
  if (HIC) {
    $("#s-hr").textContent = hr;
    const s = $("#s-status");
    s.textContent = statusText;
    s.classList.toggle("alarm", alarm);
  } else {
    drawScreenFallback(hr, statusText, alarm);
  }
}

if (HIC) {
  const sctx = screenCanvas.getContext("2d");
  screenCanvas.onpaint = () => {
    if (!HIC) return;
    try {
      sctx.clearRect(0, 0, 1024, 670);
      sctx.drawElementImage(screenHtml, 0, 0);
    } catch (e) { hicFailed(e); }
  };
  screenCanvas.requestPaint();
}

function composeScreen() {
  screenCtx.drawImage(HIC ? screenCanvas : fallbackLayer, 0, 0);
  if (screenSweep.w !== Math.round(slot.w) || screenSweep.h !== Math.round(slot.h)) screenSweep.setSize(Math.round(slot.w), Math.round(slot.h));
  screenCtx.drawImage(screenEcgCanvas, slot.x, slot.y);
  screenTex.needsUpdate = true;
}

addStation("vitals", (spin) => {
  const plastic = new THREE.MeshStandardMaterial({ color: "#f3f5f9", roughness: 0.42, metalness: 0.02 });
  const dark = new THREE.MeshStandardMaterial({ color: "#0b1528", roughness: 0.5 });
  const mon = new THREE.Group();
  mon.position.y = 0.7;
  spin.add(mon);
  mon.add(new THREE.Mesh(new THREE.BoxGeometry(6.4, 4.7, 0.7), plastic));
  const bezel = new THREE.Mesh(new THREE.BoxGeometry(5.75, 3.8, 0.06), dark);
  bezel.position.set(0, 0.22, 0.36);
  mon.add(bezel);
  const screen = new THREE.Mesh(new THREE.PlaneGeometry(5.5, 3.6), new THREE.MeshBasicMaterial({ map: screenTex, toneMapped: false }));
  screen.position.set(0, 0.22, 0.4);
  mon.add(screen);
  const handle = new THREE.Mesh(new THREE.TorusGeometry(1.1, 0.13, 14, 40, Math.PI), plastic);
  handle.position.y = 2.3;
  mon.add(handle);
  [["#d62839", 2.2], ["#2457a6", 2.6]].forEach(([c, x]) => {
    const led = new THREE.Mesh(new THREE.SphereGeometry(0.08, 12, 10), new THREE.MeshBasicMaterial({ color: c }));
    led.position.set(x, -2.05, 0.36);
    mon.add(led);
  });
  const knob = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.2, 0.12, 24), dark);
  knob.rotation.x = Math.PI / 2;
  knob.position.set(-2.6, -2.05, 0.38);
  mon.add(knob);
  const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.16, 2.0, 16), new THREE.MeshStandardMaterial({ color: "#c9ced6", metalness: 0.8, roughness: 0.3 }));
  pole.position.y = -3.4;
  mon.add(pole);
  const base = new THREE.Mesh(new THREE.CylinderGeometry(1.2, 1.5, 0.25, 32), plastic);
  base.position.y = -4.45;
  mon.add(base);

  let acc = 0;
  return {
    size: 4.2,
    enter() { measureSlot(); },
    update(dt, t) {
      mon.rotation.y = Math.sin(t * 0.4) * 0.22;
      mon.position.y = 0.7 + Math.sin(t * 0.9) * 0.06;
      acc += dt;
      if (acc > 1 / 30) { acc = 0; updateScreenContent(); composeScreen(); }
    },
  };
});

/* ---------- 5. Prescription on a clipboard (live HTML) ---------- */
const rxTex = new THREE.CanvasTexture(rxCanvas);
rxTex.colorSpace = THREE.SRGBColorSpace;
rxTex.anisotropy = renderer.capabilities.getMaxAnisotropy();

function drawRxFallback() {
  const g = rxCanvas.getContext("2d");
  g.fillStyle = "#fffdf6";
  g.fillRect(0, 0, 900, 1200);
  g.strokeStyle = "rgba(70,110,200,0.18)";
  g.lineWidth = 2;
  for (let y = 64; y < 1200; y += 65) { g.beginPath(); g.moveTo(0, y); g.lineTo(900, y); g.stroke(); }
  g.fillStyle = "#c62828"; g.font = "bold 40px 'Trebuchet MS', sans-serif"; g.textAlign = "left"; g.fillText("Love Clinic ♥", 64, 110);
  g.fillStyle = "#666"; g.font = "24px 'Trebuchet MS', sans-serif"; g.textAlign = "right"; g.fillText("Reg. no. 14-02", 836, 110);
  g.fillStyle = "#c62828"; g.fillRect(64, 128, 772, 4);
  g.fillStyle = "#555"; g.font = "26px 'Trebuchet MS', sans-serif"; g.textAlign = "left";
  g.fillText(`Patient: ${CONFIG.herName} · Date: ${fmtDate(new Date())}`, 64, 182);
  g.fillStyle = "#c62828"; g.font = "96px Georgia, serif"; g.fillText("℞", 64, 290);
  g.fillStyle = "#1b2a6b"; g.font = "54px Caveat, cursive";
  ["Hugs: 1 tab, three times daily", "Forehead kisses: SOS, as needed", "Long calls: every night after shift", "Me: 1 unit, for life"]
    .forEach((l, i) => g.fillText(`${i + 1}. ${l}`, 90, 370 + i * 64 * 1.3));
  g.font = "50px Caveat, cursive"; g.fillText("Refills: unlimited ♾️", 64, 780);
  g.font = "64px Caveat, cursive"; g.textAlign = "right"; g.fillText(CONFIG.myName, 836, 900);
  g.save(); g.translate(200, 1040); g.rotate(-0.17);
  g.strokeStyle = "rgba(198,40,40,0.75)"; g.lineWidth = 6; roundRect(g, -130, -40, 290, 70, 10); g.stroke();
  g.fillStyle = "rgba(198,40,40,0.75)"; g.font = "34px 'Share Tech Mono', monospace"; g.textAlign = "center"; g.fillText("APPROVED ♥", 15, 8);
  g.restore();
  rxTex.needsUpdate = true;
}

if (HIC) {
  const rctx = rxCanvas.getContext("2d");
  rxCanvas.onpaint = () => {
    if (!HIC) return;
    try {
      rctx.clearRect(0, 0, 900, 1200);
      rctx.drawElementImage(rxHtml, 0, 0);
      rxTex.needsUpdate = true;
    } catch (e) { hicFailed(e); }
  };
  rxCanvas.requestPaint();
} else {
  drawRxFallback();
}

addStation("rx", (spin) => {
  const board = new THREE.Group();
  board.rotation.x = -0.12;
  spin.add(board);
  board.add(new THREE.Mesh(new THREE.BoxGeometry(5.4, 7.3, 0.18), new THREE.MeshStandardMaterial({ color: "#b98551", roughness: 0.55 })));
  const paper = new THREE.Mesh(new THREE.PlaneGeometry(4.95, 6.6), new THREE.MeshStandardMaterial({ map: rxTex, roughness: 0.95 }));
  paper.position.set(0, -0.25, 0.1);
  board.add(paper);
  const metal = new THREE.MeshStandardMaterial({ color: "#cfd4dc", metalness: 0.9, roughness: 0.25 });
  const clip = new THREE.Mesh(new THREE.BoxGeometry(2.3, 0.75, 0.35), metal);
  clip.position.set(0, 3.45, 0.2);
  board.add(clip);
  const ring = new THREE.Mesh(new THREE.TorusGeometry(0.35, 0.07, 10, 30), metal);
  ring.position.set(0, 3.95, 0.2);
  board.add(ring);

  const pillColors = ["#d62839", "#2457a6", "#ffffff", "#d62839", "#3f7fd0", "#ffffff", "#d62839"];
  const pills = pillColors.map((c, i) => {
    const m = new THREE.Mesh(new THREE.CapsuleGeometry(0.22, 0.6, 6, 14), new THREE.MeshPhysicalMaterial({ color: c, roughness: 0.25, clearcoat: 1 }));
    m.userData = { a: (i / pillColors.length) * Math.PI * 2, s: 0.5 + Math.random() * 0.6 };
    spin.add(m);
    return m;
  });
  return {
    size: 4.0,
    update(dt, t) {
      board.rotation.y = Math.sin(t * 0.45) * 0.18;
      board.position.y = Math.sin(t * 0.9) * 0.08;
      pills.forEach((p) => {
        const a = p.userData.a + t * 0.25;
        p.position.set(Math.cos(a) * 4.1, Math.sin(a * 1.7) * 3, Math.sin(a) * 1.6 - 0.8);
        p.rotation.set(t * p.userData.s, t * 0.7 * p.userData.s, a);
      });
    },
  };
});

/* ---------- 6. Our story: polaroids on a carousel ---------- */
let memIndex = 0;
addStation("history", (spin) => {
  const n = CONFIG.memories.length;
  const step = (Math.PI * 2) / Math.max(n, 4);
  const R = 5.2;
  const ring = new THREE.Group();
  spin.add(ring);
  const white = new THREE.MeshStandardMaterial({ color: "#ffffff", roughness: 0.8 });
  const textures = [];

  function drawPolaroid(i, img) {
    const m = CONFIG.memories[i];
    const t = textures[i];
    const g = t.image.getContext("2d");
    g.fillStyle = "#ffffff";
    g.fillRect(0, 0, 512, 614);
    if (img) {
      const s = Math.max(464 / img.width, 464 / img.height);
      const w = img.width * s, h = img.height * s;
      g.save(); g.beginPath(); g.rect(24, 24, 464, 464); g.clip();
      g.drawImage(img, 24 + (464 - w) / 2, 24 + (464 - h) / 2, w, h);
      g.restore();
    } else {
      g.fillStyle = "#eef3fa";
      g.fillRect(24, 24, 464, 464);
      g.font = "140px 'Noto Color Emoji','Apple Color Emoji',sans-serif";
      g.textAlign = "center";
      g.textBaseline = "middle";
      g.fillText(m.photo ? "📷" : "💞", 256, 256);
    }
    g.textBaseline = "alphabetic";
    g.textAlign = "center";
    g.fillStyle = "#1b2a6b";
    g.font = "50px Caveat, cursive";
    g.fillText(m.title, 256, 572);
    t.needsUpdate = true;
  }

  const frames = CONFIG.memories.map((m, i) => {
    const c = document.createElement("canvas");
    c.width = 512;
    c.height = 614;
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = renderer.capabilities.getMaxAnisotropy();
    textures.push(tex);
    drawPolaroid(i, null);
    if (m.photo) {
      const img = new Image();
      img.onload = () => { m._img = img; drawPolaroid(i, img); };
      img.src = new URL(m.photo, import.meta.url).href; // relative to 3d/, like config.js
    }
    const front = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.85 });
    const f = new THREE.Mesh(new THREE.BoxGeometry(3, 3.6, 0.06), [white, white, white, white, front, white]);
    const a = i * step;
    f.position.set(Math.sin(a) * R, 0, Math.cos(a) * R);
    f.rotation.y = a;
    ring.add(f);
    return f;
  });

  document.fonts.ready.then(() => CONFIG.memories.forEach((m, i) => drawPolaroid(i, m._img || null)));

  return {
    size: 2.6,
    focus: { center: new THREE.Vector3(0, 0, R - GAP * STEP_NAMES.indexOf("history")), size: 2.4 },
    update(dt, t) {
      const target = -memIndex * step;
      ring.rotation.y += (target - ring.rotation.y) * Math.min(1, dt * 4);
      frames.forEach((f, i) => { f.position.y = Math.sin(t * 1.1 + i) * 0.1; });
    },
  };
});

/* ---------- 7. Open-when: floating envelopes ---------- */
let envOpen = null;
addStation("openwhen", (spin) => {
  const paperMat = new THREE.MeshStandardMaterial({ color: "#f6e3d3", roughness: 0.8 });
  const flapMat = new THREE.MeshStandardMaterial({ color: "#ecd0bb", roughness: 0.8, side: THREE.DoubleSide });
  const flapShape = new THREE.Shape([new THREE.Vector2(-1.2, 0), new THREE.Vector2(1.2, 0), new THREE.Vector2(0, -0.95)]);
  const envs = CONFIG.openWhen.map((o, i) => {
    const g = new THREE.Group();
    const col = i % 3, row = Math.floor(i / 3);
    g.userData = { base: new THREE.Vector3((col - 1) * 2.9, row === 0 ? 1.15 : -1.15, (col === 1 ? 0.6 : 0) + (row ? -0.3 : 0)), open: 0, flip: 0, seed: Math.random() * 6 };
    g.add(new THREE.Mesh(new THREE.BoxGeometry(2.4, 1.6, 0.06), paperMat));
    const pivot = new THREE.Group();
    pivot.position.set(0, 0.8, 0.035);
    const flap = new THREE.Mesh(new THREE.ShapeGeometry(flapShape), flapMat);
    pivot.add(flap);
    g.add(pivot);
    g.userData.pivot = pivot;
    const seal = new THREE.Mesh(heartGeo, heartMat);
    seal.scale.setScalar(0.17);
    seal.position.set(0, -0.78, 0.06);
    pivot.add(seal);
    spin.add(g);
    return g;
  });
  envOpen = (i) => { const e = envs[i]; if (e) { e.userData.open = 0.0001; e.userData.flip = 0.0001; } };
  return {
    size: 4.5,
    update(dt, t) {
      envs.forEach((e) => {
        const u = e.userData;
        e.position.copy(u.base);
        e.position.y += Math.sin(t * 1.1 + u.seed) * 0.12;
        let ry = Math.sin(t * 0.5 + u.seed) * 0.25;
        if (u.flip > 0) {
          u.flip = Math.min(1, u.flip + dt / 0.9);
          ry += ease(u.flip) * Math.PI * 2;
          e.position.z += Math.sin(u.flip * Math.PI) * 1.5;
        }
        if (u.open > 0) u.open = Math.min(1, u.open + dt / 0.8);
        u.pivot.rotation.x = -ease(u.open) * Math.PI * 0.92;
        e.rotation.set(Math.sin(t * 0.7 + u.seed) * 0.1, ry, 0);
      });
    },
  };
});

/* ---------- 8. The question: a big heart ---------- */
addStation("question", (spin) => {
  const heart = new THREE.Mesh(heartGeo, heartMat);
  spin.add(heart);
  const orbit = makeOrbit(12, 3.1, 0.2);
  spin.add(orbit.mesh);
  return {
    size: 3.7,
    update(dt, t) {
      heart.rotation.y += dt * 0.6;
      heart.position.x = alarm ? Math.sin(t * 70) * 0.08 : 0;
      heart.scale.setScalar((1.6 + (ecg.targetHR >= 140 && !alarm ? 0.25 : 0)) * (1 + 0.1 * beatImpulse));
      orbit.update(t * (alarm ? 3 : 1));
    },
  };
});

/* ---------- 9. Discharge: an explosion of hearts ---------- */
addStation("discharge", (spin) => {
  const heart = new THREE.Mesh(heartGeo, heartMat);
  spin.add(heart);
  const N = 260;
  const burstMat = new THREE.MeshPhysicalMaterial({ roughness: 0.3, clearcoat: 1 });
  const mesh = new THREE.InstancedMesh(heartGeo, burstMat, N);
  const palette = ["#d62839", "#ff6b81", "#d62839", "#ff8fa3", "#2457a6", "#d62839"].map((c) => new THREE.Color(c));
  const P = Array.from({ length: N }, (_, i) => {
    mesh.setColorAt(i, palette[i % palette.length]);
    return { p: new THREE.Vector3(), v: new THREE.Vector3(), r: new THREE.Euler(), rv: new THREE.Vector3(), s: 0.12 + Math.random() * 0.22 };
  });
  mesh.instanceColor.needsUpdate = true;
  mesh.visible = false;
  spin.add(mesh);
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), sc = new THREE.Vector3();
  let active = false;
  return {
    size: 5.2,
    burst() {
      active = true;
      mesh.visible = true;
      P.forEach((o) => {
        o.p.set(0, 0, 0);
        o.v.set(Math.random() * 2 - 1, Math.random() * 2 - 1, Math.random() * 2 - 1).normalize().multiplyScalar(5 + Math.random() * 9);
        o.rv.set(Math.random() * 4 - 2, Math.random() * 4 - 2, Math.random() * 4 - 2);
      });
    },
    update(dt, t) {
      heart.rotation.y += dt * 0.7;
      heart.scale.setScalar(1.5 * (1 + 0.1 * beatImpulse));
      if (!active) return;
      const drag = Math.exp(-dt * 1.4);
      P.forEach((o, i) => {
        o.v.multiplyScalar(drag);
        o.v.y += dt * 0.9;
        o.p.addScaledVector(o.v, dt);
        if (o.p.y > 9) { o.p.set((Math.random() * 2 - 1) * 9, -8, (Math.random() * 2 - 1) * 4); o.v.set(0, 0.6 + Math.random(), 0); }
        o.r.x += o.rv.x * dt; o.r.y += o.rv.y * dt; o.r.z += o.rv.z * dt * 0.3;
        q.setFromEuler(o.r);
        sc.setScalar(o.s);
        m.compose(o.p, q, sc);
        mesh.setMatrixAt(i, m);
      });
      mesh.instanceMatrix.needsUpdate = true;
    },
  };
});

/* ---------- Ambient particles along the corridor ---------- */
(() => {
  const N = 1600;
  const pos = new Float32Array(N * 3), col = new Float32Array(N * 3);
  const zMin = -(STEP_NAMES.length - 1) * GAP - 40;
  for (let i = 0; i < N; i++) {
    pos[i * 3] = (Math.random() * 2 - 1) * 36;
    pos[i * 3 + 1] = (Math.random() * 2 - 1) * 22;
    pos[i * 3 + 2] = 25 + Math.random() * (zMin - 25);
    const c = i % 3 === 0 ? COLORS.heart : COLORS.blue2;
    col.set([c.r, c.g, c.b], i * 3);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  g.setAttribute("color", new THREE.BufferAttribute(col, 3));
  scene.add(new THREE.Points(g, new THREE.PointsMaterial({ size: 0.22, map: dotTex, vertexColors: true, transparent: true, opacity: 0.5, depthWrite: false })));
})();

/* ====================================================================
   Camera: fly between stations, frame the object in the free space
   ==================================================================== */

const camState = { pos: new THREE.Vector3(0, 0, 40), look: new THREE.Vector3(0, 0, 0), offX: 0, offY: 0 };
const tgt = { pos: new THREE.Vector3(), look: new THREE.Vector3(), offX: 0, offY: 0 };
const tmpV = new THREE.Vector3();

function computeTarget() {
  const st = stations[STEP_NAMES[cur]];
  const w = window.innerWidth, h = window.innerHeight;
  const headerB = $("#monitor").getBoundingClientRect().bottom;
  const pr = panels[cur].getBoundingClientRect();
  const landscape = pr.height > 0 && pr.left > w * 0.4 && pr.top < h * 0.3;
  let cx, cy, freeW, freeH;
  if (pr.height === 0) { cx = w / 2; cy = (headerB + h) / 2; freeW = w; freeH = h - headerB - 70; }
  else if (landscape) { cx = pr.left / 2; cy = (headerB + h) / 2; freeW = pr.left; freeH = h - headerB - 70; }
  else { cx = w / 2; cy = (headerB + pr.top) / 2; freeW = w; freeH = pr.top - headerB; }
  freeH = Math.max(freeH, h * 0.22);
  const f = st.focus || { center: st.group.getWorldPosition(tmpV), size: st.size };
  const tanH = Math.tan((camera.fov * D2R) / 2);
  const d = Math.max((f.size * h) / (0.86 * freeH * tanH), (f.size * h) / (0.86 * freeW * tanH), f.size * 1.6);
  tgt.look.copy(f.center);
  tgt.pos.copy(f.center).add(tmpV.set(0, 0, d));
  tgt.offX = w / 2 - cx;
  tgt.offY = h / 2 - cy;
}

function updateCamera(dt, t) {
  computeTarget();
  const k = 1 - Math.exp(-dt * 2.4);
  camState.pos.lerp(tgt.pos, k);
  camState.look.lerp(tgt.look, k);
  camState.offX += (tgt.offX - camState.offX) * k;
  camState.offY += (tgt.offY - camState.offY) * k;
  const dist = camState.pos.distanceTo(camState.look);
  camera.position.copy(camState.pos).add(tmpV.set(Math.sin(t * 0.3) * dist * 0.02, Math.cos(t * 0.23) * dist * 0.012, 0));
  camera.lookAt(camState.look);
  const w = window.innerWidth, h = window.innerHeight;
  camera.setViewOffset(w, h, camState.offX, camState.offY, w, h);
  scene.fog.near = dist * 0.85;
  scene.fog.far = dist + 55;
}

/* ====================================================================
   Tour navigation
   ==================================================================== */

const panels = STEP_NAMES.map((n) => $(`.panel[data-step="${n}"]`));
const nav = $("#nav"), backBtn = $("#back"), nextBtn = $("#next"), dots = $("#dots");
let cur = 0;
for (let i = 1; i < STEP_NAMES.length; i++) dots.appendChild(document.createElement("span"));

const STEP = {
  gate: { hr: 72, status: "STANDBY" },
  admission: { hr: 76, status: "SINUS RHYTHM" },
  distance: { hr: 82, status: "SINUS RHYTHM · MISSING YOU" },
  heartbeats: { hr: 88, status: "SINUS RHYTHM" },
  vitals: { hr: 96, status: "MILD TACHYCARDIA" },
  rx: { hr: 90, status: "RESPONDING TO TREATMENT" },
  history: { hr: 100, status: "TACHYCARDIA · CAUSE: MEMORIES" },
  openwhen: { hr: 92, status: "SINUS RHYTHM" },
  question: { hr: 112, status: "AWAITING YOUR ANSWER…" },
  discharge: { hr: 120, status: "♥ HAPPY RHYTHM ♥" },
};

const timers = [];
const later = (fn, ms) => timers.push(setTimeout(fn, ms));
const clearTimers = () => { while (timers.length) clearTimeout(timers.pop()); };
const panelEnter = {};

function go(i) {
  if (i < 0 || i >= STEP_NAMES.length) return;
  clearTimers();
  panels[cur].classList.remove("active");
  cur = i;
  const name = STEP_NAMES[cur];
  panels[cur].classList.add("active");
  panels[cur].scrollTop = 0;
  setAlarm(false);
  ecg.targetHR = STEP[name].hr;
  setStatus(STEP[name].status);
  stations[name].t = 0;
  stations[name].enter();
  if (panelEnter[name]) panelEnter[name](panels[cur]);
  updateNav();
  if (noBtn.parentElement === document.body) noBtn.style.display = name === "question" && !answered ? "" : "none";
}

function updateNav() {
  const name = STEP_NAMES[cur];
  nav.hidden = name === "gate" || name === "discharge";
  backBtn.disabled = cur <= 1;
  nextBtn.classList.toggle("invisible", name === "question");
  $$("span", dots).forEach((d, k) => d.classList.toggle("on", k === cur - 1));
}
const canGoNext = () => !["gate", "question", "discharge"].includes(STEP_NAMES[cur]);
backBtn.addEventListener("click", () => cur > 1 && go(cur - 1));
nextBtn.addEventListener("click", () => canGoNext() && go(cur + 1));
document.addEventListener("keydown", (e) => {
  if (!$("#letter").hidden || !$("#rx-overlay").hidden) { if (e.key === "Escape") { $("#letter").hidden = true; $("#rx-overlay").hidden = true; } return; }
  if (e.target.tagName === "INPUT") return;
  if (e.key === "ArrowRight" && canGoNext()) go(cur + 1);
  if (e.key === "ArrowLeft" && cur > 1 && STEP_NAMES[cur] !== "discharge") go(cur - 1);
});

/* ---------- gate ---------- */
const pw = $("#pw");
if (CONFIG.password) pw.hidden = false;
function begin() {
  if (CONFIG.password && pw.value.trim().toLowerCase() !== String(CONFIG.password).trim().toLowerCase()) {
    $("#pw-msg").textContent = "Access denied. " + (CONFIG.passwordHint || "");
    pw.classList.remove("shake");
    void pw.offsetWidth;
    pw.classList.add("shake");
    return;
  }
  ensureAudio();
  ecg.running = true;
  $("#spo2").textContent = "100";
  go(1);
}
$("#begin").addEventListener("click", begin);
pw.addEventListener("keydown", (e) => e.key === "Enter" && begin());

/* ---------- admission ---------- */
panelEnter.admission = (p) => {
  const lines = $$(".reveal", p);
  lines.forEach((l) => l.classList.remove("show"));
  lines.forEach((l, k) => later(() => l.classList.add("show"), 1400 + k * 700));
};

/* ---------- heartbeats ---------- */
let beatTimer = null;
function updateBeats() {
  const ms = Math.max(0, Date.now() - metDate.getTime());
  $("#beats").textContent = fmtIN.format(Math.floor((ms / 60000) * 72));
  const s = Math.floor(ms / 1000);
  $("#c-days").textContent = fmtIN.format(Math.floor(s / 86400));
  $("#c-hours").textContent = Math.floor((s % 86400) / 3600);
  $("#c-mins").textContent = Math.floor((s % 3600) / 60);
  $("#c-secs").textContent = s % 60;
}
panelEnter.heartbeats = () => {
  updateBeats();
  clearInterval(beatTimer);
  beatTimer = setInterval(() => (STEP_NAMES[cur] === "heartbeats" ? updateBeats() : clearInterval(beatTimer)), 250);
};

/* ---------- rx: read up close ---------- */
$("#read-rx").addEventListener("click", () => {
  const holder = $("#rx-holder");
  holder.innerHTML = "";
  const clone = rxHtml.cloneNode(true);
  clone.removeAttribute("id");
  clone.removeAttribute("drawable");
  const s = Math.min((window.innerWidth - 32) / 900, (window.innerHeight - 110) / 1200);
  holder.style.width = 900 * s + "px";
  holder.style.height = 1200 * s + "px";
  clone.style.transform = `scale(${s})`;
  clone.style.transformOrigin = "top left";
  holder.appendChild(clone);
  $("#rx-overlay").hidden = false;
});
$("#rx-close").addEventListener("click", () => ($("#rx-overlay").hidden = true));
$("#rx-overlay").addEventListener("click", (e) => { if (e.target.id === "rx-overlay") $("#rx-overlay").hidden = true; });

/* ---------- history ---------- */
function showMemory(i) {
  const n = CONFIG.memories.length;
  memIndex = (i + n) % n;
  const m = CONFIG.memories[memIndex];
  $("#mem-when").textContent = m.date;
  $("#mem-what").textContent = m.title;
  $("#mem-txt").textContent = m.text;
  $("#mem-count").textContent = `${memIndex + 1} / ${n}`;
}
$("#mem-prev").addEventListener("click", () => showMemory(memIndex - 1));
$("#mem-next").addEventListener("click", () => showMemory(memIndex + 1));
showMemory(0);

/* ---------- open-when letters ---------- */
const letter = $("#letter");
CONFIG.openWhen.forEach((o, i) => {
  const b = document.createElement("button");
  b.className = "envelope";
  b.innerHTML = `<span class="flap"></span><span class="seal">💌</span><span class="lbl"></span>`;
  b.querySelector(".lbl").textContent = o.label;
  b.addEventListener("click", () => {
    b.classList.add("opened");
    if (envOpen) envOpen(i);
    blip(660, 0.05, 0.15);
    setTimeout(() => {
      $("#letter-title").textContent = o.label;
      $("#letter-body").textContent = o.message;
      letter.hidden = false;
      $("#letter-close").focus();
    }, 650);
  });
  $("#envelopes").appendChild(b);
});
$("#letter-close").addEventListener("click", () => (letter.hidden = true));
letter.addEventListener("click", (e) => { if (e.target === letter) letter.hidden = true; });

/* ---------- the question ---------- */
const yesBtn = $("#yes"), noBtn = $("#no"), plea = $("#plea");
const noTexts = ["No 💔", "Are you sure? 🥺", "Really sure?? 😢", `Think again, ${CONFIG.herName}!`, "Pleaseee 🙏", "Nurse, the patient is crashing!", "I'll be very sad…", "Okay now you're just playing 😤", "Last chance!"];
const pleas = ["", "Hmm, that button seems shy 👀", "The Yes button is right there 💕", "Patient's heart rate is climbing…", "It keeps getting bigger… just saying", "Doctor's orders: press Yes 🩺", "Resistance is futile 💘", "Even the button wants you to say yes", "Okay, I'll make it easy for you…"];
let attempts = 0, yesScale = 1, lastMove = 0, noActive = true, answered = false;

const distToRect = (x, y, r) => Math.hypot(Math.max(r.left - x, 0, x - r.right), Math.max(r.top - y, 0, y - r.bottom));

function calmDown() { setAlarm(false); ecg.targetHR = STEP.question.hr; setStatus(STEP.question.status); }

// One try at pressing No: alarm, new text, bigger Yes. Returns false once No gives up.
function registerAttempt() {
  lastMove = Date.now();
  attempts++;
  setAlarm(true);
  later(() => { if (!answered && STEP_NAMES[cur] === "question") calmDown(); }, 1400);

  if (attempts >= noTexts.length) {
    noActive = false;
    noBtn.textContent = "Yes 💕";
    noBtn.style.background = "var(--heart)";
    noBtn.classList.remove("runaway");
    noBtn.style.left = noBtn.style.top = "";
    $(".q-buttons").appendChild(noBtn);
    plea.textContent = "See? Both buttons agree 😄";
    return false;
  }
  noBtn.textContent = noTexts[attempts];
  plea.textContent = pleas[attempts];
  yesScale += 0.22;
  yesBtn.style.transform = `scale(${yesScale})`;
  yesBtn.style.margin = `${(yesScale - 1) * 24}px ${(yesScale - 1) * 44}px`; // make room so the grown Yes doesn't cover anything
  return true;
}

function noBounds() {
  const pad = 12;
  return {
    left: pad,
    top: $("#monitor").getBoundingClientRect().bottom + pad,
    right: window.innerWidth - pad,
    bottom: window.innerHeight - (nav.offsetHeight || 70) - pad,
  };
}

// Leave the panel so the button can go anywhere on screen.
function detachNo() {
  if (noBtn.parentElement !== document.body) document.body.appendChild(noBtn);
  noBtn.classList.add("runaway");
}

// Desktop: fly off to somewhere else on the screen.
function moveNo() {
  if (!noActive || Date.now() - lastMove < 150) return;
  if (!registerAttempt()) return;

  detachNo();
  noBtn.classList.remove("runaway");
  void noBtn.offsetWidth;
  noBtn.classList.add("runaway");
  const b = noBounds();
  const rect = { width: noBtn.offsetWidth, height: noBtn.offsetHeight, left: noBtn.offsetLeft, top: noBtn.offsetTop }; // ignores the fly-in scale
  const maxX = Math.max(b.left, b.right - rect.width);
  const maxY = Math.max(b.top, b.bottom - rect.height);
  const yesRect = yesBtn.getBoundingClientRect();
  let x, y, tries = 0;
  do {
    x = b.left + Math.random() * (maxX - b.left);
    y = b.top + Math.random() * (maxY - b.top);
    tries++;
  } while (tries < 25 && (distToRect(x + rect.width / 2, y + rect.height / 2, yesRect) < rect.width / 2 + 30 || Math.hypot(x - rect.left, y - rect.top) < 120));
  noBtn.style.left = x + "px";
  noBtn.style.top = y + "px";
}

// Phones: No trembles, runs from the finger and keeps wandering (shared/touch-runaway.js).
const touchRun = window.TouchRunaway
  ? window.TouchRunaway({
      noBtn,
      yesBtn,
      isActive: () => noActive && !answered,
      isShown: () => STEP_NAMES[cur] === "question",
      bounds: noBounds,
      detach: detachNo,
      attempt: registerAttempt,
      attempts: () => attempts,
    })
  : { handlesTouch: false, recentTouch: () => false };

noBtn.addEventListener("mouseenter", () => noActive && !touchRun.recentTouch() && moveNo());
noBtn.addEventListener("pointerdown", (e) => {
  if (!noActive) return;
  e.preventDefault();
  if (e.pointerType !== "touch" || !touchRun.handlesTouch) moveNo();
});
noBtn.addEventListener("click", () => {
  if (noActive) { if (!touchRun.recentTouch()) moveNo(); }
  else if (Date.now() - lastMove > 400) sayYes();
});
yesBtn.addEventListener("click", sayYes);

document.addEventListener("pointermove", (e) => {
  if (answered || STEP_NAMES[cur] !== "question" || e.pointerType === "touch") return;
  const dNo = noActive ? distToRect(e.clientX, e.clientY, noBtn.getBoundingClientRect()) : Infinity;
  const dYes = distToRect(e.clientX, e.clientY, yesBtn.getBoundingClientRect());
  if (dNo < 70) setAlarm(true);
  else if (dYes < 60) { setAlarm(false); ecg.targetHR = 150; setStatus("TACHYCARDIA · CAUSE: YOU 😍"); }
  else if (alarm || ecg.targetHR !== STEP.question.hr) calmDown();
});

/* ---------- discharge ---------- */
function sayYes() {
  if (answered) return;
  answered = true;
  noBtn.style.display = "none";
  setAlarm(false);
  go(STEP_NAMES.indexOf("discharge"));
  stations.discharge.burst();
  startMusic();
}
const nextMeet = CONFIG.nextMeeting ? new Date(CONFIG.nextMeeting) : null;
if (!nextMeet || isNaN(nextMeet)) $("#followup-row").hidden = true;
function updateFollowup() {
  if (!nextMeet || isNaN(nextMeet)) return;
  const ms = nextMeet - Date.now();
  if (ms <= 0) { $("#followup").textContent = "today! 💞"; return; }
  const d = Math.floor(ms / 86400000), h = Math.floor((ms % 86400000) / 3600000), m = Math.floor((ms % 3600000) / 60000);
  $("#followup").textContent = `see you in ${d}d ${h}h ${m}m`;
}
panelEnter.discharge = () => { updateFollowup(); setInterval(updateFollowup, 30000); };
$("#replay").addEventListener("click", () => location.reload());

/* ---------- music ---------- */
function startMusic() {
  musicPlaying = true;
  if (CONFIG.song) {
    songEl = new Audio(new URL(CONFIG.song, import.meta.url).href); // relative to 3d/, like config.js
    songEl.loop = true;
    songEl.muted = !soundOn;
    songEl.play().catch(synthTune);
    songEl.addEventListener("error", synthTune, { once: true });
    return;
  }
  synthTune();
}
let tuneStarted = false;
function synthTune() {
  if (tuneStarted) return;
  tuneStarted = true;
  ensureAudio();
  if (!actx) return;
  const beat = 60 / 84;
  const note = (n) => 440 * Math.pow(2, ({ C: -9, D: -7, E: -5, F: -4, G: -2, A: 0, B: 2 }[n[0]] + (parseInt(n.slice(-1), 10) - 4) * 12) / 12);
  const chords = [["C3", "G3", "C4", "E4"], ["A2", "E3", "A3", "C4"], ["F2", "C3", "F3", "A3"], ["G2", "D3", "G3", "B3"]];
  const melody = [
    ["E5", 1], ["G5", 1], ["C6", 1.5], ["B5", 0.5], ["A5", 1], ["C6", 1], ["E5", 2],
    ["F5", 1], ["A5", 1], ["G5", 1], ["F5", 1], ["D5", 1.5], ["E5", 0.5], ["G5", 2],
    ["E5", 1], ["G5", 1], ["C6", 1.5], ["D6", 0.5], ["E6", 1], ["C6", 1], ["A5", 2],
    ["F5", 1], ["A5", 1], ["G5", 1], ["E5", 1], ["D5", 2], ["C5", 2],
  ];
  let nextT = actx.currentTime + 0.1;
  const loop = (t0) => {
    for (let bar = 0; bar < 8; bar++) for (let i = 0; i < 8; i++)
      tone(note(chords[bar % 4][[0, 1, 2, 3, 2, 1, 2, 3][i]]), t0 + (bar * 4 + i * 0.5) * beat, beat * 1.2, "triangle", 0.06);
    let t = 0;
    for (const [nm, len] of melody) {
      tone(note(nm), t0 + t * beat, len * beat * 1.1, "sine", 0.11);
      tone(note(nm) * 2, t0 + t * beat, len * beat * 0.5, "sine", 0.02);
      t += len;
    }
  };
  const sched = () => { while (nextT < actx.currentTime + 1) { loop(nextT); nextT += 32 * beat; } };
  sched();
  setInterval(sched, 250);
}

/* ====================================================================
   Drag to spin the current 3D object
   ==================================================================== */

let dragging = false, lastX = 0, spinVel = 0;
const sceneCanvas = $("#scene");
sceneCanvas.addEventListener("pointerdown", (e) => { dragging = true; lastX = e.clientX; spinVel = 0; sceneCanvas.setPointerCapture(e.pointerId); });
sceneCanvas.addEventListener("pointermove", (e) => {
  if (!dragging) return;
  const dx = e.clientX - lastX;
  lastX = e.clientX;
  spinVel = dx * 0.01;
  stations[STEP_NAMES[cur]].spin.rotation.y += spinVel;
});
const endDrag = () => (dragging = false);
sceneCanvas.addEventListener("pointerup", endDrag);
sceneCanvas.addEventListener("pointercancel", endDrag);

/* ====================================================================
   Resize & main loop
   ==================================================================== */

window.addEventListener("resize", () => {
  renderer.setSize(window.innerWidth, window.innerHeight);
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  headerSweep.fitToCss();
});

document.fonts.ready.then(() => {
  if (HIC) { screenCanvas.requestPaint(); rxCanvas.requestPaint(); measureSlot(); }
  else { drawRxFallback(); screenState = ""; }
});

go(0);
updateScreenContent();
composeScreen();

let last = performance.now();
const clock0 = last;
function frame(now) {
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  const t = (now - clock0) / 1000;
  beatImpulse *= Math.exp(-dt * 7);
  ecgTick(dt, now);

  const curSt = stations[STEP_NAMES[cur]];
  curSt.t += dt;
  if (!dragging && Math.abs(spinVel) > 1e-4) { curSt.spin.rotation.y += spinVel; spinVel *= Math.exp(-dt * 3); }

  updateCamera(dt, t);
  for (const name of STEP_NAMES) {
    const st = stations[name];
    const near = Math.abs(st.group.position.z - camera.position.z) < GAP * 1.8;
    st.group.visible = near;
    if (near) st.update(dt, t);
  }
  renderer.render(scene, camera);
  requestAnimationFrame(frame);
}
requestAnimationFrame((n) => {
  last = n;
  frame(n);
  const b = $("#begin");
  b.disabled = false;
  b.textContent = "Begin assessment →";
});
