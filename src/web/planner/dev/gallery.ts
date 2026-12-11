/**
 * Dev-only gallery: every catalog kind, the four My-furniture pieces and a `parts` example in a grid, plus a sample
 * room and floor, with orbit controls. Open /planner-gallery.html on the dev server (not part of the build).
 */
import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import type { Placement } from "../../../shared/plan.ts";
import { CATS } from "../catalog.ts";
import { buildPiece, disposeGroup, type Highlight } from "../kinds/index.ts";
import { buildRoomMeshes, createPlannerLights, cutAwayWalls, type RoomLabel } from "../roomMeshes.ts";
import { SAMPLE_PLAN } from "./samplePlan.ts";

let n = 0;
export function mk(p: Partial<Placement> & Pick<Placement, "kind" | "name" | "w" | "d" | "h" | "color">): Placement {
  return { id: `g${++n}`, modelId: null, params: {}, x: 0, y: 0, rot: 0, z: null, ...p };
}

export const MY_FURNITURE: Placement[] = [
  mk({ name: "Teddy · sofa", kind: "sofa", style: "teddy", w: 2.0, d: 1.0, h: 0.7, color: "#5f6a3e", params: { cfg: "sofa" } }),
  mk({ name: "Teddy · bed", kind: "sofa", style: "teddy", w: 2.0, d: 1.0, h: 0.7, color: "#5f6a3e", params: { cfg: "bed" } }),
  mk({ name: "Teddy · pit", kind: "sofa", style: "teddy", w: 2.0, d: 1.0, h: 0.7, color: "#5f6a3e", params: { cfg: "pit" } }),
  mk({ name: "Pappbett 2.0", kind: "bed", style: "papp", w: 1.4, d: 2.0, h: 0.48, color: "#c9a273" }),
  mk({ name: "Nessino", kind: "tlamp", style: "nessino", w: 0.32, d: 0.32, h: 0.223, color: "#f26b1d" }),
  mk({ name: "Pipe wardrobe", kind: "pipe", w: 2.7, d: 0.5, h: 2.0, color: "#3a3a3a", params: { mods: ["hang", "double", "shelf"], mw: 0.9 } }),
];

export const PARTS_EXAMPLE: Placement = mk({
  name: "Parts: side table + vase",
  kind: "parts",
  w: 0.5,
  d: 0.5,
  h: 0.75,
  color: "#8a6a4a",
  params: {
    parts: [
      { shape: "box", at: [0, 0, 0.53], size: [0.5, 0.5, 0.04], radius: 0.015 },
      { shape: "cylinder", at: [0, 0, 0.255], radiusTop: 0.03, radiusBottom: 0.05, height: 0.51, axis: "z", color: "#2a2a2a" },
      { shape: "cylinder", at: [0, 0, 0.01], radiusTop: 0.18, radiusBottom: 0.2, height: 0.02, color: "#2a2a2a" },
      { shape: "lathe", at: [0.1, 0.05, 0.55], profile: [[0, 0], [0.05, 0], [0.07, 0.06], [0.04, 0.16], [0.03, 0.2]], color: "#9db4c0" },
      { shape: "sphere", at: [-0.12, -0.1, 0.6], radius: 0.05, scale: [1, 1, 0.8], color: "#b9604a" },
      { shape: "cylinder", at: [0, 0.18, 0.6], radiusTop: 0.012, radiusBottom: 0.012, height: 0.3, axis: "u", color: "#c9a27a" },
    ],
  },
});

type View = "furniture" | "room" | "floor";

export function startGallery(root: HTMLElement): () => void {
  root.innerHTML = "";
  root.style.cssText = "position:fixed;inset:0;font:13px system-ui,sans-serif;background:#ecebe7";
  const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  root.append(renderer.domElement);
  const labelsEl = document.createElement("div");
  labelsEl.style.cssText = "position:absolute;inset:0;pointer-events:none;overflow:hidden";
  root.append(labelsEl);
  const bar = document.createElement("div");
  bar.style.cssText = "position:absolute;left:10px;top:10px;display:flex;gap:6px;flex-wrap:wrap";
  root.append(bar);

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0xecebe7);
  scene.add(createPlannerLights());
  const cam = new THREE.PerspectiveCamera(50, 1, 0.05, 200);
  const controls = new OrbitControls(cam, renderer.domElement);
  controls.enableDamping = true;
  const content = new THREE.Group();
  scene.add(content);
  let labels: { el: HTMLElement; p: THREE.Vector3 }[] = [];
  let walls: THREE.Object3D[] = [];

  const state = { view: (new URLSearchParams(location.search).get("view") as View) || "furniture", hl: "none" as Highlight, ceiling: false, closed: false };

  const label = (text: string, p: THREE.Vector3, style: string) => {
    const el = document.createElement("div");
    el.textContent = text;
    el.style.cssText = `position:absolute;transform:translate(-50%,-50%);white-space:nowrap;font-size:11px;color:#151515;${style}`;
    labelsEl.append(el);
    labels.push({ el, p });
  };
  const roomLabelStyle: Record<RoomLabel["layer"], string> = {
    dim: "background:#fff;padding:1px 4px;border-radius:4px;border:1px solid #151515",
    contour: "color:#7a6600;text-shadow:0 0 3px #fff,0 0 3px #fff",
    note: "color:#6b6b66;text-shadow:0 0 3px #fff",
    room: "font-weight:700;font-size:13px;text-shadow:0 0 3px #fff,0 0 3px #fff",
  };

  function clear() {
    disposeGroup(content);
    for (const l of labels) l.el.remove();
    labels = [];
    walls = [];
  }

  function buildFurniture() {
    let z = 0;
    const rows: Placement[][] = [...CATS.map((c) => c.items.map((it) => mk({ ...it }))), MY_FURNITURE, [PARTS_EXAMPLE]];
    // A crail with computed ends (wall plate at the back, sideways arm at the front) next to the fallback one.
    rows[rows.length - 1].push(mk({ name: "Angled rail (wall + side ends)", kind: "crail", w: 0.5, d: 0.8, h: 0.95, color: "#3a3a3a" }));
    rows.forEach((row) => {
      const depth = Math.max(...row.map((p) => p.d));
      let x = 0;
      row.forEach((p, i) => {
        const pl = { ...p, x: x + p.w / 2, y: z + depth / 2 };
        const ends =
          p.name.startsWith("Angled rail (wall")
            ? { ends: [{ m: "wall" as const, t: 0.05, sd: 0, sdir: 1, sz: 0 }, { m: "side" as const, t: 0, sd: 0.25, sdir: 1, sz: 0 }] }
            : undefined;
        const hl = state.hl !== "none" && i % 2 === 0 ? state.hl : "none";
        const g = buildPiece(pl, { highlight: hl, ctx: ends, selected: i === 1 });
        content.add(g);
        label(p.name, new THREE.Vector3(pl.x, 0.02, z + depth + 0.15), "text-shadow:0 0 3px #fff,0 0 3px #fff");
        x += p.w + 0.5;
      });
      z += depth + 0.8;
    });
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(40, z + 4).rotateX(-Math.PI / 2).translate(10, -0.001, z / 2), new THREE.MeshStandardMaterial({ color: 0xdedcd6, roughness: 1 }));
    content.add(floor);
    cam.position.set(6, 9, z + 6);
    controls.target.set(6, 0, z / 2);
  }

  function buildRoom(focus: string | null) {
    const rm = buildRoomMeshes(SAMPLE_PLAN, { focus, closedDoors: state.closed ? ["d-w", "d-kind2"] : [] });
    content.add(rm.room, rm.slope, rm.contours, rm.dims);
    walls = rm.walls;
    if (state.ceiling) content.add(rm.ceiling);
    else disposeGroup(rm.ceiling);
    for (const l of rm.labels) label(l.text, l.at, roomLabelStyle[l.layer]);
    if (focus) {
      // A few pieces in the room.
      const pcs = [
        { ...MY_FURNITURE[5], x: 3.5, y: 0.25 + 0.01, rot: 0 },
        { ...MY_FURNITURE[3], x: 5.4, y: 2.6, rot: Math.PI / 2 },
        { ...MY_FURNITURE[0], x: 1.3, y: 1.0, rot: Math.PI },
        { ...MY_FURNITURE[4], x: 2.1, y: 2.35, rot: 0 },
      ];
      pcs.forEach((p, i) => content.add(buildPiece(p, { highlight: i === 2 ? state.hl : "none", baseZ: i === 3 ? 1.04 : undefined })));
    }
    const [x0, y0, x1, y1] = rm.bounds;
    const cx = (x0 + x1) / 2;
    const cy = (y0 + y1) / 2;
    const span = Math.max(x1 - x0, y1 - y0);
    cam.position.set(cx + span * 0.25, span * 1.1, cy + span * 1.05);
    controls.target.set(cx, 0, cy);
  }

  function rebuild() {
    clear();
    if (state.view === "furniture") buildFurniture();
    else buildRoom(state.view === "room" ? "z1" : null);
    controls.update();
    renderButtons();
  }

  function renderButtons() {
    bar.innerHTML = "";
    const btn = (text: string, on: boolean, fn: () => void) => {
      const b = document.createElement("button");
      b.textContent = text;
      b.style.cssText = `font:inherit;padding:7px 11px;border:0;border-radius:8px;cursor:pointer;box-shadow:0 1px 3px #0002;background:${on ? "#151515" : "#fff"};color:${on ? "#fff" : "#151515"}`;
      b.onclick = () => {
        fn();
        rebuild();
      };
      bar.append(b);
    };
    for (const v of ["furniture", "room", "floor"] as View[]) btn(v, state.view === v, () => (state.view = v));
    for (const h of ["none", "bad", "mid"] as Highlight[]) btn(`highlight ${h}`, state.hl === h, () => (state.hl = h));
    btn("ceiling", state.ceiling, () => (state.ceiling = !state.ceiling));
    btn("doors closed", state.closed, () => (state.closed = !state.closed));
  }

  const V = new THREE.Vector3();
  let raf = 0;
  const frame = () => {
    raf = requestAnimationFrame(frame);
    const w = root.clientWidth;
    const h = root.clientHeight;
    if (renderer.domElement.width !== Math.floor(w * renderer.getPixelRatio())) {
      renderer.setSize(w, h);
      cam.aspect = w / h;
      cam.updateProjectionMatrix();
    }
    controls.update();
    cutAwayWalls(walls, cam.position);
    renderer.render(scene, cam);
    for (const l of labels) {
      V.copy(l.p).project(cam);
      if (V.z > 1 || V.z < -1) {
        l.el.style.display = "none";
        continue;
      }
      l.el.style.display = "";
      l.el.style.left = `${((V.x + 1) / 2) * w}px`;
      l.el.style.top = `${((1 - V.y) / 2) * h}px`;
    }
  };
  rebuild();
  frame();
  // Handle for poking at the camera from the console.
  (window as unknown as { __gallery?: unknown }).__gallery = { cam, controls, scene };
  return () => {
    cancelAnimationFrame(raf);
    clear();
    controls.dispose();
    renderer.dispose();
    root.innerHTML = "";
  };
}

const el = typeof document === "undefined" ? null : document.getElementById("gallery");
if (el) startGallery(el);
