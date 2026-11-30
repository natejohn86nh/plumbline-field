import { useEffect, useRef, useState, type RefObject } from "react";
import type { Vec3 } from "@/lib/bpa/physics";
import { planMarkup, unproject, type PlanView } from "@/lib/field/plan";

export type StageView = "front" | "side" | "top" | "orbit";
export type SurfaceHit = { surface: "wall" | "floor" | "ceiling"; x: number; y: number; z: number };

type StainMark = { id: string; x: number; y: number; z: number; selected: boolean };

type Props = {
  stains: StainMark[];
  strings: Vec3[][];
  gravity: Vec3[][];
  drag: Vec3[][];
  cloud: Vec3[];
  truth: Vec3 | null;
  view: StageView;
  forcePlan?: boolean;
  onSurfaceTap: (hit: SurfaceHit) => void;
};

type GlState = "starting" | "ready" | "failed";

const DRAW_SCALE = 8;

export function FieldStage(props: Props) {
  const hostRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [glState, setGlState] = useState<GlState>("starting");
  const tapRef = useRef(props.onSurfaceTap);
  const viewRef = useRef(props.view);
  const dataRef = useRef(props);
  tapRef.current = props.onSurfaceTap;
  viewRef.current = props.view;
  dataRef.current = props;

  useEffect(() => {
    const live = { cancel: false, dispose: () => {} };
    void boot(live, canvasRef, hostRef, viewRef, dataRef, tapRef, (next) => {
      if (!live.cancel) setGlState(next);
    });
    return () => {
      live.cancel = true;
      live.dispose();
    };
  }, []);

  useEffect(() => {
    viewRef.current = props.view;
  }, [props.view]);

  const planView: PlanView = props.view === "orbit" ? "front" : props.view;
  const showPlan = props.forcePlan || glState !== "ready";
  const markup = planMarkup({
    view: planView,
    stains: props.stains,
    strokes: [
      ...props.strings.map((pts) => ({ kind: "string" as const, pts })),
      ...props.gravity.map((pts) => ({ kind: "gravity" as const, pts })),
      ...props.drag.map((pts) => ({ kind: "drag" as const, pts })),
    ],
    cloud: props.cloud,
    truth: props.truth,
  });

  return (
    <div>
      {glState === "failed" && (
        <p className="mb-2 rounded-md border border-line px-3 py-2 text-sm text-bone">WebGL is unavailable. This is the flat drawing of the same measurements.</p>
      )}
      <div ref={hostRef} className="field-stage relative w-full overflow-hidden rounded-lg bg-bg">
        <canvas
          ref={canvasRef}
          className={"absolute inset-0 block h-full w-full touch-none " + (showPlan ? "pointer-events-none" : "")}
          aria-label="Room"
          aria-hidden={showPlan || undefined}
        />
        {showPlan && (
          <div
            className="absolute inset-0 z-10 h-full w-full"
            dangerouslySetInnerHTML={{ __html: markup }}
            onPointerUp={(event) => {
              const svg = event.currentTarget.querySelector("svg");
              const ctm = svg?.getScreenCTM();
              if (!svg || !ctm) return;
              const local = new DOMPoint(event.clientX, event.clientY).matrixTransform(ctm.inverse());
              const point = unproject(planView, local.x, local.y);
              const hit = planHit(planView, point.x, point.y);
              if (hit) props.onSurfaceTap(hit);
            }}
          />
        )}
        {!showPlan && (
          <p className="pointer-events-none absolute top-2 left-2 z-20 rounded-md bg-[#141512]/90 px-2 py-1 text-xs text-bone">Stains drawn {DRAW_SCALE}× for visibility</p>
        )}
      </div>
    </div>
  );
}

type Live = { cancel: boolean; dispose: () => void };

async function boot(
  live: Live,
  canvasRef: RefObject<HTMLCanvasElement | null>,
  hostRef: RefObject<HTMLDivElement | null>,
  viewRef: RefObject<StageView>,
  dataRef: RefObject<Props>,
  tapRef: RefObject<(hit: SurfaceHit) => void>,
  setGlState: (next: GlState) => void,
) {
  let disposed = false;
  let gl: WebGL2RenderingContext | null = null;
  const dispose = () => {
    if (disposed) return;
    disposed = true;
    gl?.getExtension("WEBGL_lose_context")?.loseContext();
    live.dispose = () => {};
  };
  live.dispose = dispose;
  try {
    const THREE = await import("three");
    const { OrbitControls } = await import("three/addons/controls/OrbitControls.js");
    if (live.cancel) return;
    const canvas = canvasRef.current;
    const host = hostRef.current;
    if (!canvas || !host) {
      setGlState("failed");
      return;
    }
    await waitForSize(host, live);
    if (live.cancel) return;
    gl = obtainContext(canvas, host);
    if (!gl) {
      setGlState("failed");
      return;
    }
    const context = gl;
    const renderer = new THREE.WebGLRenderer({ canvas, context, antialias: true, alpha: false });
    const scene = new THREE.Scene();
    scene.background = new THREE.Color("#141512");
    const camera = new THREE.PerspectiveCamera(42, 1, 0.05, 40);
    const controls = new OrbitControls(camera, canvas);
    controls.target.set(0, 1, 0.6);
    controls.enableDamping = true;
    controls.maxDistance = 8;
    controls.minDistance = 0.5;

    const applySize = () => {
      const w = Math.max(2, host.clientWidth);
      const h = Math.max(2, host.clientHeight);
      const ratio = bufferRatio(w, h);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setPixelRatio(ratio);
      renderer.setSize(w, h, false);
    };
    applySize();

    scene.add(new THREE.AmbientLight("#efe6d6", 0.75));
    const key = new THREE.DirectionalLight("#fff8ee", 1.15);
    key.position.set(1.2, 2.6, 2);
    scene.add(key);

    const wallMat = new THREE.MeshStandardMaterial({ color: "#d7d0c2", roughness: 0.92, side: THREE.DoubleSide });
    const floorMat = new THREE.MeshStandardMaterial({ color: "#2a2c26", roughness: 1, side: THREE.DoubleSide });
    const wall = new THREE.Mesh(new THREE.PlaneGeometry(3.2, 2.6), wallMat);
    wall.position.set(0, 1.3, 0);
    wall.userData.surface = "wall";
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(3.2, 2.4), floorMat);
    floor.rotation.x = -Math.PI / 2;
    floor.position.set(0, 0, 1.2);
    floor.userData.surface = "floor";
    const ceiling = new THREE.Mesh(new THREE.PlaneGeometry(3.2, 2.4), floorMat.clone());
    ceiling.rotation.x = Math.PI / 2;
    ceiling.position.set(0, 2.4, 1.2);
    ceiling.userData.surface = "ceiling";
    scene.add(wall, floor, ceiling);
    scene.add(gridLines(THREE));

    const stainGroup = new THREE.Group();
    const pathGroup = new THREE.Group();
    const regionMat = new THREE.MeshStandardMaterial({ color: "#d4b072", transparent: true, opacity: 0.28, depthWrite: false });
    const region = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), regionMat);
    region.visible = false;
    const edgeMat = new THREE.LineBasicMaterial({ color: "#d4b072" });
    const edgeLines = new THREE.LineSegments(new THREE.EdgesGeometry(region.geometry), edgeMat);
    region.add(edgeLines);
    scene.add(stainGroup, pathGroup, region);
    const truth = new THREE.Mesh(new THREE.SphereGeometry(0.03, 16, 12), new THREE.MeshStandardMaterial({ color: "#d4b072" }));
    truth.visible = false;
    scene.add(truth);
    const toV = (p: Vec3) => new THREE.Vector3(p.x, p.z, p.y);

    const sync = () => {
      const next = dataRef.current;
      while (stainGroup.children.length) disposeChild(stainGroup.children[0]!, stainGroup);
      while (pathGroup.children.length) disposeChild(pathGroup.children[0]!, pathGroup);
      for (const stain of next.stains) {
        if (!finitePoint(stain)) continue;
        const mesh = new THREE.Mesh(
          new THREE.CircleGeometry(0.018 * DRAW_SCALE, 20),
          new THREE.MeshBasicMaterial({ color: stain.selected ? "#c45448" : "#8d3a32" }),
        );
        mesh.position.copy(toV(stain));
        if (stain.y === 0) mesh.position.z = 0.012;
        else if (stain.z === 0) mesh.rotation.x = -Math.PI / 2;
        stainGroup.add(mesh);
        const label = makeLabel(THREE, stain.id);
        if (label) {
          label.position.copy(mesh.position);
          label.position.x += 0.12;
          label.position.y += 0.06;
          stainGroup.add(label);
        }
      }
      const add = (paths: Vec3[][], color: string) => {
        for (const path of paths) {
          const points = path.filter(finitePoint).map(toV);
          if (points.length < 2) continue;
          pathGroup.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(points), new THREE.LineBasicMaterial({ color })));
        }
      };
      add(next.strings, "#c45448");
      add(next.gravity, "#d4b072");
      add(next.drag, "#ece7db");
      const cloud = next.cloud.filter(finitePoint);
      if (cloud.length > 1) {
        const box = new THREE.Box3();
        cloud.forEach((point: Vec3) => box.expandByPoint(toV(point)));
        const size = new THREE.Vector3();
        const center = new THREE.Vector3();
        box.getSize(size);
        box.getCenter(center);
        if ([size.x, size.y, size.z, center.x, center.y, center.z].every(Number.isFinite)) {
          region.geometry.dispose();
          region.geometry = new THREE.BoxGeometry(Math.max(size.x, 0.04), Math.max(size.y, 0.04), Math.max(size.z, 0.04));
          edgeLines.geometry.dispose();
          edgeLines.geometry = new THREE.EdgesGeometry(region.geometry);
          region.position.copy(center);
          region.visible = true;
        } else region.visible = false;
      } else region.visible = false;
      if (next.truth && finitePoint(next.truth)) {
        truth.visible = true;
        truth.position.copy(toV(next.truth));
      } else truth.visible = false;
    };

    const applyView = (name: StageView) => {
      if (name === "front") camera.position.set(0.05, 1.2, 2.35);
      if (name === "side") camera.position.set(2.5, 1.15, 0.8);
      if (name === "top") camera.position.set(0.05, 3.4, 0.9);
      if (name === "orbit") camera.position.set(1.5, 1.7, 1.7);
      controls.target.set(0, 1, 0.55);
      controls.update();
    };

    const raycaster = new THREE.Raycaster();
    const pointer = new THREE.Vector2();
    let down: { x: number; y: number } | null = null;
    const onDown = (event: PointerEvent) => {
      down = { x: event.clientX, y: event.clientY };
    };
    const onUp = (event: PointerEvent) => {
      if (!down) return;
      const moved = Math.hypot(event.clientX - down.x, event.clientY - down.y);
      down = null;
      if (moved > 10) return;
      const rect = canvas.getBoundingClientRect();
      if (rect.width < 2 || rect.height < 2) return;
      pointer.x = ((event.clientX - rect.left) / rect.width) * 2 - 1;
      pointer.y = -((event.clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(pointer, camera);
      const hit = raycaster.intersectObjects([wall, floor, ceiling], false)[0];
      if (!hit) return;
      const surface = hit.object.userData.surface as SurfaceHit["surface"];
      if (surface === "wall") tapRef.current({ surface, x: hit.point.x, y: 0, z: hit.point.y });
      if (surface === "floor") tapRef.current({ surface, x: hit.point.x, y: hit.point.z, z: 0 });
      if (surface === "ceiling") tapRef.current({ surface, x: hit.point.x, y: hit.point.z, z: 2.4 });
    };
    canvas.addEventListener("pointerdown", onDown);
    canvas.addEventListener("pointerup", onUp);

    let frame = 0;
    let shown: StageView | null = null;
    const stopLoop = () => cancelAnimationFrame(frame);
    const fail = () => {
      if (live.cancel || disposed) return;
      stopLoop();
      live.dispose();
      setGlState("failed");
    };
    const onLost = (event: Event) => {
      event.preventDefault();
      fail();
    };

    const observer = new ResizeObserver(() => {
      if (disposed || context.isContextLost()) return;
      applySize();
    });
    observer.observe(host);
    const onResize = () => {
      if (!disposed && !context.isContextLost()) applySize();
    };
    window.addEventListener("resize", onResize);
    window.visualViewport?.addEventListener("resize", onResize);

    const release = () => {
      if (disposed) return;
      disposed = true;
      stopLoop();
      observer.disconnect();
      window.removeEventListener("resize", onResize);
      window.visualViewport?.removeEventListener("resize", onResize);
      canvas.removeEventListener("pointerdown", onDown);
      canvas.removeEventListener("pointerup", onUp);
      canvas.removeEventListener("webglcontextlost", onLost);
      controls.dispose();
      renderer.dispose();
      context.getExtension("WEBGL_lose_context")?.loseContext();
    };
    canvas.addEventListener("webglcontextlost", onLost);
    live.dispose = release;

    sync();
    applyView(viewRef.current);
    shown = viewRef.current;
    renderer.render(scene, camera);
    if (live.cancel || context.isContextLost() || renderer.domElement.width < 2 || renderer.domElement.height < 2) {
      fail();
      return;
    }
    setGlState("ready");

    const loop = () => {
      frame = requestAnimationFrame(loop);
      if (disposed) return;
      if (context.isContextLost()) {
        fail();
        return;
      }
      const nextView = viewRef.current;
      if (nextView && shown !== nextView) {
        shown = nextView;
        applyView(nextView);
      }
      controls.update();
      renderer.render(scene, camera);
    };
    loop();
    const timer = window.setInterval(sync, 400);
    const previous = live.dispose;
    live.dispose = () => {
      window.clearInterval(timer);
      previous();
    };
  } catch {
    if (!live.cancel) {
      live.dispose();
      setGlState("failed");
    }
  }
}

function obtainContext(canvas: HTMLCanvasElement, host: HTMLElement): WebGL2RenderingContext | null {
  const w = Math.max(2, host.clientWidth);
  const h = Math.max(2, host.clientHeight);
  const ratio = bufferRatio(w, h);
  canvas.width = Math.min(2048, Math.floor(w * ratio));
  canvas.height = Math.min(2048, Math.floor(h * ratio));
  const attempts: WebGLContextAttributes[] = [
    { alpha: false, antialias: true, depth: true, stencil: false, preserveDrawingBuffer: true, powerPreference: "high-performance", failIfMajorPerformanceCaveat: false },
    { alpha: false, antialias: false, depth: true, stencil: false, preserveDrawingBuffer: true, powerPreference: "default", failIfMajorPerformanceCaveat: false },
  ];
  for (const attributes of attempts) {
    try {
      const gl = canvas.getContext("webgl2", attributes);
      if (gl && !gl.isContextLost() && gl.drawingBufferWidth > 0 && gl.drawingBufferHeight > 0) return gl;
    } catch {
      /* This attribute set is not supported. Try the next one. */
    }
  }
  return null;
}

function bufferRatio(width: number, height: number): number {
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const maxEdge = 2048;
  return Math.min(dpr, maxEdge / width, maxEdge / height);
}

function waitForSize(host: HTMLElement, live: Live): Promise<void> {
  if (live.cancel) return Promise.resolve();
  if (host.clientWidth >= 2 && host.clientHeight >= 2) return Promise.resolve();
  return new Promise((resolve) => {
    const observer = new ResizeObserver(() => {
      if (live.cancel || (host.clientWidth >= 2 && host.clientHeight >= 2)) {
        observer.disconnect();
        resolve();
      }
    });
    observer.observe(host);
    const previous = live.dispose;
    live.dispose = () => {
      observer.disconnect();
      previous();
      resolve();
    };
  });
}

function finitePoint(point: { x: number; y: number; z: number }): boolean {
  return Number.isFinite(point.x) && Number.isFinite(point.y) && Number.isFinite(point.z);
}

function planHit(view: PlanView, x: number, y: number): SurfaceHit | null {
  if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
  if (view === "front") {
    if (y < -0.05 || y > 2.65 || x < -1.7 || x > 1.7) return null;
    return { surface: "wall", x, y: 0, z: Math.min(2.6, Math.max(0, y)) };
  }
  if (view === "top") {
    if (x < -1.7 || x > 1.7 || y < -0.05 || y > 2.5) return null;
    return { surface: "floor", x, y: Math.max(0, y), z: 0 };
  }
  const out = x;
  const height = y;
  if (out < -0.05 || out > 2.5 || height < -0.05 || height > 2.7) return null;
  if (height <= 0.15) return { surface: "floor", x: 0, y: Math.max(0, out), z: 0 };
  if (height >= 2.2) return { surface: "ceiling", x: 0, y: Math.max(0, out), z: 2.4 };
  return { surface: "wall", x: 0, y: 0, z: Math.min(2.4, Math.max(0, height)) };
}

function makeLabel(THREE: typeof import("three"), id: string) {
  const canvas = document.createElement("canvas");
  canvas.width = 256;
  canvas.height = 64;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  ctx.fillStyle = "#ece7db";
  ctx.font = "600 36px sans-serif";
  ctx.fillText(id, 4, 46);
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(canvas), transparent: true, depthTest: false }));
  sprite.scale.set(0.28, 0.07, 1);
  return sprite;
}

function disposeChild(child: object, group: { remove: (child: object) => void }) {
  group.remove(child);
  const item = child as {
    geometry?: { dispose?: () => void };
    material?: { dispose?: () => void; map?: { dispose?: () => void } };
  };
  item.geometry?.dispose?.();
  item.material?.map?.dispose?.();
  item.material?.dispose?.();
}

function gridLines(THREE: typeof import("three")) {
  const group = new THREE.Group();
  const mat = new THREE.LineBasicMaterial({ color: "#34362e" });
  const add = (a: [number, number, number], b: [number, number, number]) => {
    group.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(...a), new THREE.Vector3(...b)]), mat));
  };
  for (let i = -8; i <= 8; i++) {
    const x = i * 0.2;
    add([x, 0, 0.01], [x, 2.4, 0.01]);
    add([-1.6, i * 0.2 + 0.8, 0.01], [1.6, i * 0.2 + 0.8, 0.01]);
    add([x, 0.01, 0], [x, 0.01, 2.4]);
    add([-1.6, 0.01, i * 0.2 + 1.2], [1.6, 0.01, i * 0.2 + 1.2]);
  }
  return group;
}
