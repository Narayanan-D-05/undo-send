// The one 3D picture of the product: a parcel on a rail from a post counter to
// a mailbox, stopping at a barrier (the claim window). A small lit model seen
// isometrically. The landing page plays stories on it; the app shows real sends.
import * as THREE from "three";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";

export type Story = "hold" | "poison" | "claim" | "cancel" | "return";

/** A real pending send, placed by how far through its life it is. */
export type Parcel = { id: string; phase: "waiting" | "claimable" | "expired"; progress: number };

export type SceneState = { story: Story } | { parcels: Parcel[] };

export type Palette = { paper: string; ink: string; accent: string };

const SENDER = -6;
const RECIPIENT = 6;
const HELD = -1.9;

const ease = (u: number) => (u < 0.5 ? 2 * u * u : 1 - (-2 * u + 2) ** 2 / 2);
const clamp = (u: number) => Math.min(1, Math.max(0, u));
const lerp = (a: number, b: number, u: number) => a + (b - a) * u;

type Pose = { x: number; y: number; z: number; hot: boolean };
type Frame = { parcels: (Pose & { id: string })[]; gate: number; stranger: number | null; arc: boolean };

/** Where everything is at `t` seconds into a story. */
function storyFrame(story: Story, t: number): Frame {
  const rest = (x: number, hot = false): Frame["parcels"] => [{ id: "story", x, y: 0, z: 0, hot }];
  const frame: Frame = { parcels: [], gate: 0, stranger: null, arc: false };
  const u = (from: number, length: number) => ease(clamp((t - from) / length));
  switch (story) {
    case "hold": {
      const c = t % 7;
      frame.parcels = rest(lerp(SENDER, HELD, ease(clamp(c / 2.6))), c > 2.6);
      break;
    }
    case "poison": {
      // A stranger rushes the shut gate from the far side and is turned away.
      const c = t % 3.4;
      const rush = c < 1.2 ? ease(c / 1.2) : c < 1.45 ? 1 : 1 - ease(clamp((c - 1.45) / 1.2));
      frame.stranger = lerp(4.6, 1.15, rush);
      frame.parcels = rest(HELD, c > 1.1 && c < 2);
      break;
    }
    case "claim": {
      const c = t % 6;
      frame.gate = u(0.4, 0.7) - u(4.6, 0.7);
      frame.parcels = rest(lerp(HELD, RECIPIENT, ease(clamp((c - 1.1) / 2.6))), true);
      frame.gate = ease(clamp((c - 0.4) / 0.7)) - ease(clamp((c - 4.6) / 0.7));
      break;
    }
    case "cancel": {
      const c = t % 5;
      frame.parcels = rest(lerp(HELD, SENDER, ease(clamp((c - 1) / 2.4))), c > 1);
      break;
    }
    case "return": {
      const c = t % 6;
      const k = ease(clamp((c - 1.2) / 2.8));
      frame.arc = true;
      frame.parcels = [{ id: "story", x: lerp(HELD, SENDER, k), y: Math.sin(Math.PI * k) * 2.6, z: 0, hot: c > 1 }];
      break;
    }
  }
  return frame;
}

function liveFrame(parcels: Parcel[]): Frame {
  const lanes = [0, -1.25, 1.25];
  return {
    gate: parcels.some((p) => p.phase === "claimable") ? 1 : 0,
    stranger: null,
    arc: parcels.some((p) => p.phase === "expired"),
    parcels: parcels.slice(0, 9).map((p, i) => ({
      id: p.id,
      x:
        p.phase === "waiting"
          ? lerp(SENDER + 1.5, HELD, clamp(p.progress))
          : p.phase === "claimable"
            ? lerp(1.2, RECIPIENT - 1.5, clamp(p.progress))
            : (HELD + SENDER) / 2,
      y: p.phase === "expired" ? 2.5 + Math.floor(i / 3) * 0.9 : Math.floor(i / 3) * 0.75,
      z: lanes[i % 3]!,
      hot: p.phase !== "waiting",
    })),
  };
}

export function createScene(host: HTMLElement, palette: Palette, initial: SceneState) {
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  renderer.shadowMap.enabled = true;
  host.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 100);
  camera.position.set(12, 10, 12);
  camera.lookAt(0, 0.2, 0);

  scene.add(new THREE.HemisphereLight("#fffaf0", "#c9a97c", 2.1));
  const sun = new THREE.DirectionalLight("#fff1dc", 1.7);
  sun.position.set(-5, 12, 7);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.radius = 5;
  sun.shadow.normalBias = 0.03;
  Object.assign(sun.shadow.camera, { left: -13, right: 13, top: 10, bottom: -10, near: 1, far: 40 });
  scene.add(sun);

  const matte = (color: string) => new THREE.MeshStandardMaterial({ color, roughness: 0.65 });
  const ink = matte(palette.ink);
  const accent = matte(palette.accent);
  const paper = matte("#fffaf0");
  const sand = matte("#eadcbf");
  const deck = matte("#f3e9d3");
  const kraft = matte("#d79f5f");
  const wood = matte("#a9825a");
  const leaf = matte("#7f8f5c");
  const open = matte("#4f7d4a");

  function mesh(geometry: THREE.BufferGeometry, material: THREE.Material, x = 0, y = 0, z = 0) {
    const m = new THREE.Mesh(geometry, material);
    m.position.set(x, y, z);
    m.castShadow = m.receiveShadow = true;
    return m;
  }
  const box = (w: number, h: number, d: number, material: THREE.Material, x = 0, y = 0, z = 0, round = 0.06) =>
    mesh(new RoundedBoxGeometry(w, h, d, 3, Math.min(round, w / 2.1, h / 2.1, d / 2.1)), material, x, y, z);
  const cylinder = (r: number, h: number, material: THREE.Material, x = 0, y = 0, z = 0) =>
    mesh(new THREE.CylinderGeometry(r, r, h, 24), material, x, y, z);
  const ball = (r: number, material: THREE.Material, x = 0, y = 0, z = 0) =>
    mesh(new THREE.SphereGeometry(r, 24, 16), material, x, y, z);

  // The board everything stands on, and the shadow it throws on the page.
  scene.add(box(18, 0.6, 6.6, sand, 0, -0.85, 0, 0.3));
  const shade = new THREE.Mesh(new THREE.PlaneGeometry(60, 60), new THREE.ShadowMaterial({ opacity: 0.13 }));
  shade.rotation.x = -Math.PI / 2;
  shade.position.y = -1.45;
  shade.receiveShadow = true;
  scene.add(shade);

  // The track.
  scene.add(box(12.4, 0.08, 1.9, deck, 0, -0.54, 0, 0.04));
  for (let x = SENDER + 0.4; x < RECIPIENT; x += 0.6) scene.add(box(0.2, 0.06, 1.5, wood, x, -0.5, 0, 0.03));
  for (const z of [-0.55, 0.55]) scene.add(box(12, 0.08, 0.1, ink, 0, -0.45, z, 0.04));

  // Sender: a post counter with a striped awning.
  const counter = new THREE.Group();
  counter.position.set(SENDER - 1.45, -0.55, 0);
  counter.add(box(2.3, 0.22, 3.1, deck, 0, 0.11, 0, 0.1));
  counter.add(box(1.5, 1.5, 2.2, paper, -0.1, 0.97, 0, 0.14));
  counter.add(box(0.06, 0.65, 1.3, ink, 0.67, 1.02, 0, 0.02));
  counter.add(box(0.3, 0.1, 1.55, wood, 0.76, 0.66, 0, 0.03));
  counter.add(box(1.8, 0.18, 2.5, ink, -0.1, 1.82, 0, 0.08));
  for (let i = 0; i < 6; i++) {
    const strip = box(0.62, 0.09, 0.34, i % 2 ? paper : accent, 0.92, 1.56, -0.85 + i * 0.34, 0.03);
    strip.rotation.z = -0.32;
    counter.add(strip);
  }
  scene.add(counter);

  // Recipient: a mailbox with its flag up.
  const mailbox = new THREE.Group();
  mailbox.position.set(RECIPIENT + 1.45, -0.55, 0);
  mailbox.add(box(2.3, 0.22, 3.1, deck, 0, 0.11, 0, 0.1));
  mailbox.add(box(0.28, 1, 0.28, wood, 0, 0.7, 0, 0.05));
  mailbox.add(box(1.5, 0.7, 1.15, ink, 0, 1.52, 0, 0.1));
  const barrel = cylinder(0.575, 1.5, ink, 0, 1.86, 0);
  barrel.rotation.z = Math.PI / 2;
  mailbox.add(barrel);
  mailbox.add(box(0.05, 0.3, 0.7, paper, -0.77, 1.66, 0, 0.02));
  mailbox.add(box(0.07, 0.85, 0.07, accent, 0.15, 2.05, 0.64, 0.02), box(0.45, 0.28, 0.07, accent, -0.04, 2.34, 0.64, 0.02));
  scene.add(mailbox);

  // A few trees, to give it scale.
  for (const [x, z, k] of [[-4.3, -2.5, 1], [-3.5, -2.7, 0.7], [3.2, -2.5, 0.85], [4.4, -2.7, 1.1], [-7.9, 2.5, 0.6], [2.4, 2.6, 0.6]] as const) {
    const tree = new THREE.Group();
    tree.position.set(x, -0.55, z);
    tree.scale.setScalar(k);
    tree.add(cylinder(0.08, 0.5, wood, 0, 0.25, 0), ball(0.42, leaf, 0, 0.8, 0), ball(0.28, leaf, 0.18, 1.15, 0.05));
    scene.add(tree);
  }

  // The barrier: a striped arm between two posts, lifted when claims are open.
  const lamp = ball(0.17, accent, 0, 0.95, -1.5);
  scene.add(box(0.46, 1.35, 0.46, ink, 0, 0.12, -1.5, 0.12), lamp, box(0.36, 0.8, 0.36, ink, 0, -0.14, 1.4, 0.1));
  const arm = new THREE.Group();
  arm.position.set(0, 0.42, -1.5);
  for (let i = 0; i < 7; i++) arm.add(box(0.2, 0.2, 0.44, i % 2 ? paper : accent, 0, 0, 0.22 + i * 0.44, 0.04));
  scene.add(arm);

  // A would-be thief on the wrong side of the barrier.
  const stranger = new THREE.Group();
  stranger.position.set(4, -0.5, 0);
  stranger.add(mesh(new THREE.CapsuleGeometry(0.4, 0.5, 8, 24), ink, 0, 0.65, 0), ball(0.32, ink, 0, 1.45, 0));
  stranger.add(box(0.06, 0.13, 0.46, paper, -0.3, 1.49, 0, 0.02), box(0.02, 0.06, 0.1, ink, -0.335, 1.49, -0.1, 0.005), box(0.02, 0.06, 0.1, ink, -0.335, 1.49, 0.1, 0.005));
  scene.add(stranger);

  // The way home after expiry.
  const arc = new THREE.Group();
  for (let i = 1; i < 18; i++) {
    const k = i / 18;
    arc.add(ball(0.08, accent, lerp(HELD, SENDER, k), Math.sin(Math.PI * k) * 2.6 + 0.2, 0));
  }
  scene.add(arc);

  const captions = (
    [
      ["Sender", new THREE.Vector3(SENDER - 0.2, -1.15, 3.3)],
      ["Claim window", new THREE.Vector3(0, -1.15, 3.3)],
      ["Recipient", new THREE.Vector3(RECIPIENT + 0.8, -1.15, 3.3)],
    ] as const
  ).map(([text, at]) => {
    const element = document.createElement("span");
    element.className = "caption";
    element.textContent = text;
    host.appendChild(element);
    return { element, at };
  });

  // One set of shapes for every parcel.
  const body = new RoundedBoxGeometry(1.35, 0.7, 1, 3, 0.09);
  const band = new RoundedBoxGeometry(0.24, 0.72, 1.02, 3, 0.05);
  const label = new THREE.BoxGeometry(0.36, 0.02, 0.5);
  type Drawn = { group: THREE.Group; mesh: THREE.Mesh };
  const drawn = new Map<string, Drawn>();
  function makeParcel(): Drawn {
    const group = new THREE.Group();
    const wrapped = mesh(body, kraft);
    group.add(wrapped, mesh(band, paper), mesh(label, paper, 0.4, 0.36, 0));
    scene.add(group);
    return { group, mesh: wrapped };
  }

  let state = initial;
  let started = performance.now();
  let previous = started;
  let gate = 0;
  let raf = 0;
  let visible = true;
  const still = matchMedia("(prefers-reduced-motion: reduce)");

  function draw(now: number) {
    const live = "parcels" in state;
    // Under reduced motion, rest on a moment that tells the story.
    const t = still.matches ? 3 : (now - started) / 1000;
    const frame = "parcels" in state ? liveFrame(state.parcels) : storyFrame(state.story, t);
    const glide = still.matches ? 1 : 1 - Math.pow(0.001, Math.min(0.05, (now - previous) / 1000));
    previous = now;

    gate = lerp(gate, frame.gate, live ? glide : still.matches ? 1 : 0.35);
    arm.rotation.x = -gate * (Math.PI / 2.1);
    lamp.material = gate > 0.5 ? open : accent;
    arc.visible = frame.arc;
    stranger.visible = frame.stranger !== null;
    if (frame.stranger !== null) stranger.position.x = frame.stranger;

    const seen = new Set<string>();
    for (const pose of frame.parcels) {
      seen.add(pose.id);
      let parcel = drawn.get(pose.id);
      if (!parcel) {
        parcel = makeParcel();
        parcel.group.position.set(live ? SENDER : pose.x, pose.y - 0.1, pose.z);
        drawn.set(pose.id, parcel);
      }
      const k = live ? glide : still.matches ? 1 : 0.22;
      parcel.group.position.x = lerp(parcel.group.position.x, pose.x, k);
      parcel.group.position.y = lerp(parcel.group.position.y, pose.y - 0.06, k);
      parcel.group.position.z = lerp(parcel.group.position.z, pose.z, k);
      parcel.mesh.material = pose.hot ? accent : kraft;
    }
    for (const [id, parcel] of drawn) {
      if (seen.has(id)) continue;
      scene.remove(parcel.group);
      drawn.delete(id);
    }
    renderer.render(scene, camera);
  }

  function loop(now: number) {
    draw(now);
    raf = visible && !still.matches ? requestAnimationFrame(loop) : 0;
  }
  const wake = () => {
    if (!raf && visible) raf = requestAnimationFrame(loop);
  };

  function resize() {
    const { clientWidth: w, clientHeight: h } = host;
    if (!w || !h) return;
    renderer.setSize(w, h);
    // Fit the board's isometric width, or its height in a wide box.
    const half = Math.max(9.1, (5.2 * w) / h);
    camera.left = -half;
    camera.right = half;
    camera.top = (half * h) / w;
    camera.bottom = (-half * h) / w;
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld();
    for (const { element, at } of captions) {
      const p = at.clone().project(camera);
      element.style.left = `${((p.x + 1) / 2) * w}px`;
      element.style.top = `${((1 - p.y) / 2) * h + 8}px`;
    }
    draw(performance.now());
    wake();
  }

  const sizes = new ResizeObserver(resize);
  sizes.observe(host);
  const onscreen = new IntersectionObserver(([entry]) => {
    visible = entry!.isIntersecting;
    wake();
  });
  onscreen.observe(host);
  resize();

  return {
    set(next: SceneState) {
      const changed = "story" in next && !("story" in state && state.story === next.story);
      state = next;
      if (changed) started = performance.now();
      if (still.matches) draw(performance.now());
      wake();
    },
    dispose() {
      cancelAnimationFrame(raf);
      sizes.disconnect();
      onscreen.disconnect();
      scene.traverse((o) => {
        if (o instanceof THREE.Mesh) o.geometry.dispose();
      });
      for (const m of [ink, accent, paper, sand, deck, kraft, wood, leaf, open, shade.material]) m.dispose();
      for (const g of [body, band, label]) g.dispose();
      sun.shadow.dispose();
      renderer.dispose();
      renderer.forceContextLoss();
      renderer.domElement.remove();
      for (const { element } of captions) element.remove();
    },
  };
}
