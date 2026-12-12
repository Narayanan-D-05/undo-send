// The one 3D picture of the product: a parcel on a rail from sender to
// recipient, stopping at a gate (the claim window). Isometric line drawing:
// solids filled with the page colour so they hide what is behind, edges drawn
// in ink. The landing page plays stories on it; the app shows real sends.
import * as THREE from "three";
import { LineSegments2 } from "three/addons/lines/LineSegments2.js";
import { LineSegmentsGeometry } from "three/addons/lines/LineSegmentsGeometry.js";
import { LineMaterial } from "three/addons/lines/LineMaterial.js";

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
  host.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 100);
  camera.position.set(12, 10, 12);
  camera.lookAt(0, 0.6, 0);

  const paper = new THREE.Color(palette.paper);
  const fill = new THREE.MeshBasicMaterial({ color: paper, polygonOffset: true, polygonOffsetFactor: 4, polygonOffsetUnits: 8 });
  const hotFill = new THREE.MeshBasicMaterial({ color: palette.accent, polygonOffset: true, polygonOffsetFactor: 4, polygonOffsetUnits: 8 });
  const darkFill = new THREE.MeshBasicMaterial({ color: palette.ink, polygonOffset: true, polygonOffsetFactor: 4, polygonOffsetUnits: 8 });
  const stroke = (color: string, linewidth: number, opacity = 1, dashed = false) =>
    new LineMaterial({ polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -16, color: new THREE.Color(color).getHex(), linewidth, transparent: opacity < 1, opacity, dashed, dashSize: 0.28, gapSize: 0.18 });
  const ink = stroke(palette.ink, 1.3);
  const faint = stroke(palette.ink, 1, 0.16);
  const accent = stroke(palette.accent, 1.8, 1, true);
  const onHot = stroke(palette.paper, 1.3);
  const materials = [ink, faint, accent, onHot];

  const lines = (points: number[], material: LineMaterial) => {
    const geometry = new LineSegmentsGeometry().setPositions(points);
    const line = new LineSegments2(geometry, material);
    if (material.dashed) line.computeLineDistances();
    return line;
  };

  function solid(geometry: THREE.BufferGeometry, face = fill, edge = ink) {
    const group = new THREE.Group();
    const mesh = new THREE.Mesh(geometry, face);
    // The fill sits just inside the outline, so it cannot cover its own edges.
    geometry.computeBoundingBox();
    const size = geometry.boundingBox!.getSize(new THREE.Vector3());
    mesh.scale.set(...(size.toArray().map((d) => Math.max(0.8, 1 - 0.04 / d)) as [number, number, number]));
    const edges = new THREE.EdgesGeometry(geometry, 25);
    group.add(mesh, lines(Array.from(edges.attributes.position!.array), edge));
    edges.dispose();
    return group;
  }
  const box = (w: number, h: number, d: number, x: number, y: number, z: number, face = fill, edge = ink) => {
    const group = solid(new THREE.BoxGeometry(w, h, d), face, edge);
    group.position.set(x, y, z);
    return group;
  };

  // Ruled floor.
  const floor: number[] = [];
  for (let i = -10; i <= 10; i++) floor.push(-10, -0.52, i, 10, -0.52, i, i, -0.52, -10, i, -0.52, 10);
  scene.add(lines(floor, faint));

  // Rail and sleepers.
  const rail: number[] = [];
  for (const z of [-0.55, 0.55]) rail.push(SENDER, -0.5, z, RECIPIENT, -0.5, z);
  for (let x = SENDER + 0.5; x < RECIPIENT; x += 0.55) rail.push(x, -0.51, -0.75, x, -0.51, 0.75);
  scene.add(lines(rail, ink));

  // The two ends: a sender's counter and a recipient's box, each a stepped plinth.
  for (const [x, tall] of [[SENDER - 1.2, 1.5], [RECIPIENT + 1.2, 0.9]] as const) {
    scene.add(box(2.2, 0.25, 3.2, x, -0.38, 0), box(1.7, 0.25, 2.6, x, -0.13, 0), box(1.1, tall, 1.6, x, tall / 2, 0));
    scene.add(box(0.7, 0.08, 1.2, x, tall + 0.05, 0));
  }

  // The gate: two posts and an arm that lifts when the claim window is open.
  scene.add(box(0.4, 1.2, 0.4, 0, 0.1, -1.7), box(0.4, 0.9, 0.4, 0, -0.05, 1.7));
  const arm = new THREE.Group();
  arm.position.set(0, 0.5, -1.7);
  const beam = box(0.18, 0.18, 3.5, 0, 0, 1.75);
  arm.add(beam);
  for (const z of [0.9, 1.9, 2.9]) arm.add(box(0.2, 0.2, 0.32, 0, 0, z, darkFill));
  scene.add(arm);

  // A would-be thief: a dark block on the wrong side of the gate.
  const stranger = box(0.9, 1.1, 0.9, 4, 0.05, 0, darkFill, onHot);
  scene.add(stranger);

  // The way home after expiry.
  const arcPoints: number[] = [];
  const at = (k: number) => [lerp(HELD, SENDER, k), Math.sin(Math.PI * k) * 2.6 + 0.1, 0];
  for (let i = 0; i < 40; i++) arcPoints.push(...at(i / 40), ...at((i + 1) / 40));
  const arc = lines(arcPoints, accent);
  scene.add(arc);

  const captions = (
    [
      ["Sender", new THREE.Vector3(SENDER - 1.2, -0.5, 1.9)],
      ["Claim window", new THREE.Vector3(0, -0.5, 2.6)],
      ["Recipient", new THREE.Vector3(RECIPIENT + 1.2, -0.5, 1.9)],
    ] as const
  ).map(([text, at]) => {
    const element = document.createElement("span");
    element.className = "caption";
    element.textContent = text;
    host.appendChild(element);
    return { element, at };
  });

  const parcelGeometry = new THREE.BoxGeometry(1.35, 0.7, 1);
  type Drawn = { group: THREE.Group; mesh: THREE.Mesh; seal: LineSegments2; edge: LineSegments2 };
  const drawn = new Map<string, Drawn>();
  function makeParcel(): Drawn {
    const group = solid(parcelGeometry);
    // Envelope fold on the lid.
    const seal = lines([-0.675, 0.352, -0.5, 0, 0.352, 0.08, 0, 0.352, 0.08, 0.675, 0.352, -0.5], ink);
    group.add(seal);
    scene.add(group);
    return { group, mesh: group.children[0] as THREE.Mesh, edge: group.children[1] as LineSegments2, seal };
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
    arc.visible = frame.arc;
    stranger.visible = frame.stranger !== null;
    if (frame.stranger !== null) stranger.position.x = frame.stranger;

    const seen = new Set<string>();
    for (const pose of frame.parcels) {
      seen.add(pose.id);
      let parcel = drawn.get(pose.id);
      if (!parcel) {
        parcel = makeParcel();
        parcel.group.position.set(live ? SENDER : pose.x, pose.y, pose.z);
        drawn.set(pose.id, parcel);
      }
      const k = live ? glide : still.matches ? 1 : 0.22;
      parcel.group.position.x = lerp(parcel.group.position.x, pose.x, k);
      parcel.group.position.y = lerp(parcel.group.position.y, pose.y - 0.14, k);
      parcel.group.position.z = lerp(parcel.group.position.z, pose.z, k);
      parcel.mesh.material = pose.hot ? hotFill : fill;
      parcel.edge.material = parcel.seal.material = pose.hot ? onHot : ink;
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
    // Fit the rail's isometric width, or its height in a wide box.
    const half = Math.max(8.4, (4.6 * w) / h);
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
    for (const material of materials) material.resolution.set(w, h);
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
    /** Match the fills to the colour now behind the drawing. */
    tint(color: string) {
      fill.color.set(color);
      draw(performance.now());
      wake();
    },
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
      renderer.dispose();
      renderer.forceContextLoss();
      renderer.domElement.remove();
      for (const { element } of captions) element.remove();
    },
  };
}
