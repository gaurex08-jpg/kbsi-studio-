"use client";

import { useEffect, useRef, useState } from "react";
import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";
import { Box, Layers, Pause, Play, RotateCcw, Sparkles } from "lucide-react";

type LiveryPreset = "emerald" | "alpine" | "stealth";

interface InspectedPart {
  name: string;
  unityClass: string;
  pathId: string;
  material: string;
  notes: string;
}

const DEFAULT_PART: InspectedPart = {
  name: "KBSI_Bus_Chassis",
  unityClass: "MeshRenderer (ClassID 23)",
  pathId: "PathID #1042",
  material: "Standard / Clearcoat PBR",
  notes: "Click any part of the 3D bus to inspect its live Unity asset metadata, or drag to orbit.",
};

function createLiveryTexture(preset: LiveryPreset): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = 1024;
  canvas.height = 512;
  const ctx = canvas.getContext("2d")!;

  if (preset === "emerald") {
    ctx.fillStyle = "#0b0f0d";
    ctx.fillRect(0, 0, 1024, 512);
    ctx.fillStyle = "#10b981";
    ctx.fillRect(0, 210, 1024, 84);
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 194, 1024, 12);
    ctx.fillRect(0, 298, 1024, 8);
  } else if (preset === "alpine") {
    ctx.fillStyle = "#f4f7f5";
    ctx.fillRect(0, 0, 1024, 512);
    ctx.fillStyle = "#059669";
    ctx.fillRect(0, 214, 1024, 78);
    ctx.fillStyle = "#090a0a";
    ctx.fillRect(0, 196, 1024, 14);
    ctx.fillRect(0, 296, 1024, 10);
  } else {
    ctx.fillStyle = "#050506";
    ctx.fillRect(0, 0, 1024, 512);
    ctx.fillStyle = "#16201b";
    ctx.fillRect(0, 200, 1024, 108);
    ctx.fillStyle = "#34d399";
    ctx.fillRect(0, 246, 1024, 10);
  }

  // Diagonal speed accent stripes
  ctx.save();
  ctx.fillStyle = preset === "alpine" ? "rgba(9,10,10,0.12)" : "rgba(255,255,255,0.12)";
  for (let i = 0; i < 6; i++) {
    ctx.beginPath();
    const x = 680 + i * 44;
    ctx.moveTo(x, 196);
    ctx.lineTo(x + 22, 196);
    ctx.lineTo(x - 16, 306);
    ctx.lineTo(x - 38, 306);
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();

  // Brand typography
  ctx.fillStyle = preset === "alpine" ? "#090a0a" : "#ffffff";
  ctx.font = "700 44px -apple-system, BlinkMacSystemFont, sans-serif";
  ctx.fillText("KBSI STUDIO MAX", 90, 268);

  ctx.fillStyle = preset === "alpine" ? "#047857" : "#6ee7b7";
  ctx.font = "600 18px monospace";
  ctx.fillText("UNITYFS // TEXTURE2D PIPELINE", 92, 344);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

function disposeObjectTree(root: THREE.Object3D) {
  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (mesh.geometry) mesh.geometry.dispose();
    const mats = Array.isArray(mesh.material) ? mesh.material : mesh.material ? [mesh.material] : [];
    for (const mat of mats) {
      if (!mat) continue;
      for (const value of Object.values(mat)) {
        if (value && typeof value === "object" && "isTexture" in value && (value as THREE.Texture).isTexture) {
          (value as THREE.Texture).dispose();
        }
      }
      mat.dispose();
    }
  });
}

export function ThreeAssetShowcase() {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const liveryMatRef = useRef<THREE.MeshPhysicalMaterial | null>(null);
  const controlsRef = useRef<OrbitControls | null>(null);
  const cameraRef = useRef<THREE.PerspectiveCamera | null>(null);
  const autoRotateRef = useRef<boolean>(true);

  const [preset, setPreset] = useState<LiveryPreset>("emerald");
  const [autoRotate, setAutoRotate] = useState(true);
  const [selectedPart, setSelectedPart] = useState<InspectedPart>(DEFAULT_PART);
  const [webglError, setWebglError] = useState(false);

  useEffect(() => {
    autoRotateRef.current = autoRotate;
    if (controlsRef.current) {
      controlsRef.current.autoRotate = autoRotate;
    }
  }, [autoRotate]);

  useEffect(() => {
    if (!liveryMatRef.current) return;
    const prev = liveryMatRef.current.map;
    const nextTex = createLiveryTexture(preset);
    liveryMatRef.current.map = nextTex;
    liveryMatRef.current.needsUpdate = true;
    prev?.dispose();
  }, [preset]);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const prefersReduced =
      typeof window !== "undefined" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (prefersReduced) {
      autoRotateRef.current = false;
      setAutoRotate(false);
    }

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: "high-performance" });
    } catch {
      setWebglError(true);
      return;
    }

    const width = Math.max(container.clientWidth, 320);
    const height = Math.max(container.clientHeight, 320);

    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(width, height, false);
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.08;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFShadowMap;
    renderer.domElement.style.width = "100%";
    renderer.domElement.style.height = "100%";
    renderer.domElement.style.display = "block";
    renderer.domElement.style.cursor = "grab";
    container.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    const pmrem = new THREE.PMREMGenerator(renderer);
    const roomEnv = new RoomEnvironment();
    const envTarget = pmrem.fromScene(roomEnv, 0.04);
    scene.environment = envTarget.texture;
    scene.environmentIntensity = 0.72;

    const camera = new THREE.PerspectiveCamera(38, width / height, 0.1, 100);
    camera.position.set(4.5, 2.25, 5.25);
    cameraRef.current = camera;

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.06;
    controls.enablePan = false;
    controls.minDistance = 3.2;
    controls.maxDistance = 9.0;
    controls.maxPolarAngle = Math.PI * 0.48;
    controls.target.set(0, 0.72, 0);
    controls.autoRotate = autoRotateRef.current;
    controls.autoRotateSpeed = 1.1;
    controlsRef.current = controls;

    // Three-point studio lighting + emerald rim
    const hemi = new THREE.HemisphereLight(0xd1fae5, 0x050506, 0.6);
    scene.add(hemi);

    const keyLight = new THREE.DirectionalLight(0xffffff, 2.2);
    keyLight.position.set(5, 8, 5);
    keyLight.castShadow = true;
    keyLight.shadow.mapSize.set(1024, 1024);
    keyLight.shadow.bias = -0.0005;
    keyLight.shadow.normalBias = 0.02;
    keyLight.shadow.camera.near = 1;
    keyLight.shadow.camera.far = 22;
    keyLight.shadow.camera.left = -4.5;
    keyLight.shadow.camera.right = 4.5;
    keyLight.shadow.camera.top = 4.5;
    keyLight.shadow.camera.bottom = -4.5;
    scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight(0x10b981, 1.35);
    rimLight.position.set(-5, 3.5, -4);
    scene.add(rimLight);

    // Turntable plinth & floor grid
    const plinth = new THREE.Mesh(
      new THREE.CylinderGeometry(3.25, 3.4, 0.14, 64),
      new THREE.MeshStandardMaterial({
        color: 0x0e1310,
        metalness: 0.35,
        roughness: 0.65,
      })
    );
    plinth.position.y = -0.07;
    plinth.receiveShadow = true;
    scene.add(plinth);

    const ring = new THREE.Mesh(
      new THREE.RingGeometry(3.16, 3.24, 64),
      new THREE.MeshBasicMaterial({ color: 0x10b981, side: THREE.DoubleSide })
    );
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 0.005;
    scene.add(ring);

    const grid = new THREE.GridHelper(10, 20, 0x10b981, 0x1f2924);
    grid.position.y = -0.14;
    if (Array.isArray(grid.material)) {
      grid.material.forEach((m) => {
        m.transparent = true;
        m.opacity = 0.28;
      });
    } else {
      grid.material.transparent = true;
      grid.material.opacity = 0.28;
    }
    scene.add(grid);

    // Bus Group (Procedural Unity Asset Preview)
    const busGroup = new THREE.Group();
    const pickables: THREE.Object3D[] = [];

    const initialTex = createLiveryTexture("emerald");
    const chassisMat = new THREE.MeshPhysicalMaterial({
      map: initialTex,
      roughness: 0.28,
      metalness: 0.18,
      clearcoat: 0.85,
      clearcoatRoughness: 0.12,
    });
    liveryMatRef.current = chassisMat;

    const bodyMesh = new THREE.Mesh(new THREE.BoxGeometry(3.9, 1.18, 1.32), chassisMat);
    bodyMesh.position.set(0, 0.86, 0);
    bodyMesh.castShadow = true;
    bodyMesh.receiveShadow = true;
    bodyMesh.userData = {
      asset: {
        name: "KBSI_Bus_Chassis",
        unityClass: "MeshRenderer (ClassID 23)",
        pathId: "PathID #1042",
        material: "livery_kbsi_green_black (Texture2D 1024x512)",
        notes: "Supports RGBA32 / DXT5 PNG replacement & mipmap rebuild in Workbench.",
      } satisfies InspectedPart,
    };
    busGroup.add(bodyMesh);
    pickables.push(bodyMesh);

    const glassMat = new THREE.MeshPhysicalMaterial({
      color: 0x091511,
      metalness: 0.1,
      roughness: 0.08,
      clearcoat: 1.0,
      transparent: true,
      opacity: 0.78,
    });
    const cabinMesh = new THREE.Mesh(new THREE.BoxGeometry(3.72, 0.56, 1.24), glassMat);
    cabinMesh.position.set(-0.04, 1.3, 0);
    cabinMesh.userData = {
      asset: {
        name: "Panoramic_Glass_Cabin",
        unityClass: "Material (ClassID 21)",
        pathId: "PathID #1088",
        material: "Transparent / Clearcoat Smoked Glass",
        notes: "Double-buffered reflective glass shader preview with RoomEnvironment IBL.",
      } satisfies InspectedPart,
    };
    busGroup.add(cabinMesh);
    pickables.push(cabinMesh);

    const roofMat = new THREE.MeshStandardMaterial({
      color: 0x1e2823,
      metalness: 0.45,
      roughness: 0.45,
    });
    const roofPod = new THREE.Mesh(new THREE.BoxGeometry(1.4, 0.16, 0.88), roofMat);
    roofPod.position.set(-0.15, 1.65, 0);
    roofPod.castShadow = true;
    roofPod.userData = {
      asset: {
        name: "HVAC_Roof_Module",
        unityClass: "GameObject (ClassID 1)",
        pathId: "PathID #1104",
        material: "Alloy Matte PBR",
        notes: "Child Transform parented to KBSI_Bus_Chassis inside Scene Hierarchy.",
      } satisfies InspectedPart,
    };
    busGroup.add(roofPod);
    pickables.push(roofPod);

    // LED Headlights & Emerald Lightbar
    const headlightMat = new THREE.MeshStandardMaterial({
      color: 0xecfdf5,
      emissive: 0x34d399,
      emissiveIntensity: 1.5,
      roughness: 0.2,
    });
    const frontBar = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.12, 1.12), headlightMat);
    frontBar.position.set(1.94, 0.55, 0);
    frontBar.userData = {
      asset: {
        name: "Headlight_Optics_LED",
        unityClass: "Material Emission (ClassID 21)",
        pathId: "PathID #1190",
        material: "HDR Emissive #34D399",
        notes: "HDR tone-mapped with ACES Filmic pipeline for glare-free bloom.",
      } satisfies InspectedPart,
    };
    busGroup.add(frontBar);
    pickables.push(frontBar);

    // Wheels
    const tireMat = new THREE.MeshStandardMaterial({
      color: 0x111412,
      roughness: 0.82,
      metalness: 0.1,
    });
    const rimMat = new THREE.MeshStandardMaterial({
      color: 0x10b981,
      roughness: 0.25,
      metalness: 0.85,
    });
    const wheelPositions: [number, number, number][] = [
      [1.22, 0.34, 0.66],
      [1.22, 0.34, -0.66],
      [-1.18, 0.34, 0.66],
      [-1.18, 0.34, -0.66],
    ];
    for (const [wx, wy, wz] of wheelPositions) {
      const tire = new THREE.Mesh(new THREE.CylinderGeometry(0.34, 0.34, 0.2, 28), tireMat);
      tire.rotation.x = Math.PI / 2;
      tire.position.set(wx, wy, wz);
      tire.castShadow = true;
      tire.userData = {
        asset: {
          name: "Wheel_Assembly_Collider",
          unityClass: "MeshFilter (ClassID 33)",
          pathId: "PathID #1205",
          material: "Vulcanized Rubber + Emerald Alloy",
          notes: "Inspect vertices, submeshes, and UVs in signed-in Workbench.",
        } satisfies InspectedPart,
      };
      busGroup.add(tire);
      pickables.push(tire);

      const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.18, 0.215, 18), rimMat);
      hub.rotation.x = Math.PI / 2;
      hub.position.set(wx, wy, wz);
      busGroup.add(hub);
    }

    scene.add(busGroup);

    // Raycaster picking
    const raycaster = new THREE.Raycaster();
    const pointer = new THREE.Vector2();
    let downX = 0;
    let downY = 0;

    const onPointerDown = (ev: PointerEvent) => {
      downX = ev.clientX;
      downY = ev.clientY;
    };

    const onPointerUp = (ev: PointerEvent) => {
      if (Math.hypot(ev.clientX - downX, ev.clientY - downY) > 6) return;
      const rect = renderer.domElement.getBoundingClientRect();
      pointer.x = ((ev.clientX - rect.left) / rect.width) * 2 - 1;
      pointer.y = -((ev.clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(pointer, camera);
      const hits = raycaster.intersectObjects(pickables, false);
      if (hits.length > 0 && hits[0].object.userData?.asset) {
        setSelectedPart(hits[0].object.userData.asset as InspectedPart);
      }
    };

    renderer.domElement.addEventListener("pointerdown", onPointerDown);
    renderer.domElement.addEventListener("pointerup", onPointerUp);

    // Timer & ResizeObserver
    const timer = new THREE.Timer();
    timer.connect(document);

    const resizeObserver = new ResizeObserver((entries) => {
      for (const entry of entries) {
        const w = Math.max(Math.floor(entry.contentRect.width), 280);
        const h = Math.max(Math.floor(entry.contentRect.height), 280);
        camera.aspect = w / h;
        camera.updateProjectionMatrix();
        renderer.setSize(w, h, false);
      }
    });
    resizeObserver.observe(container);

    renderer.setAnimationLoop(() => {
      timer.update();
      const delta = Math.min(timer.getDelta(), 0.1);
      controls.update(delta);
      renderer.render(scene, camera);
    });

    return () => {
      renderer.setAnimationLoop(null);
      resizeObserver.disconnect();
      renderer.domElement.removeEventListener("pointerdown", onPointerDown);
      renderer.domElement.removeEventListener("pointerup", onPointerUp);
      timer.dispose();
      controls.dispose();
      disposeObjectTree(scene);
      roomEnv.dispose();
      envTarget.dispose();
      pmrem.dispose();
      renderer.dispose();
      renderer.domElement.remove();
      liveryMatRef.current = null;
      controlsRef.current = null;
      cameraRef.current = null;
    };
  }, []);

  const resetCamera = () => {
    if (!cameraRef.current || !controlsRef.current) return;
    cameraRef.current.position.set(4.5, 2.25, 5.25);
    controlsRef.current.target.set(0, 0.72, 0);
    controlsRef.current.update();
  };

  return (
    <div className="overflow-hidden rounded-3xl border border-[var(--line)] bg-[var(--card)] shadow-xl">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--line)] bg-[var(--bg-elevated)] px-4 py-3">
        <div className="flex items-center gap-2">
          <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-emerald-500/15 text-emerald-500">
            <Box className="h-4 w-4" />
          </span>
          <div>
            <div className="text-xs font-semibold">Interactive 3D Unity Asset &amp; Livery Viewport</div>
            <div className="text-[11px] text-[var(--mut)]">
              Three.js PBR Preview · Drag to orbit · Scroll to zoom · Click mesh to inspect
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {(
            [
              ["emerald", "Emerald Black"],
              ["alpine", "Alpine White"],
              ["stealth", "Carbon Stealth"],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => setPreset(id)}
              className={`cursor-pointer rounded-full px-3 py-1.5 text-[11px] font-semibold transition ${
                preset === id
                  ? "btn-primary"
                  : "btn-surface text-[var(--mut)] hover:text-[var(--fg)]"
              }`}
            >
              {label}
            </button>
          ))}

          <button
            type="button"
            onClick={() => setAutoRotate((v) => !v)}
            aria-label={autoRotate ? "Pause turntable rotation" : "Resume turntable rotation"}
            className="btn-surface flex h-8 w-8 cursor-pointer items-center justify-center rounded-full"
          >
            {autoRotate ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
          </button>

          <button
            type="button"
            onClick={resetCamera}
            aria-label="Reset 3D camera"
            className="btn-surface flex h-8 w-8 cursor-pointer items-center justify-center rounded-full"
          >
            <RotateCcw className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      <div className="grid lg:grid-cols-12">
        <div className="relative h-[320px] bg-gradient-to-b from-emerald-950/20 via-transparent to-emerald-950/25 sm:h-[380px] lg:col-span-8">
          {webglError ? (
            <div className="flex h-full flex-col items-center justify-center p-6 text-center text-xs text-[var(--mut)]">
              <Box className="mb-2 h-8 w-8 text-emerald-500" />
              3D WebGL preview is unavailable in this browser context.
            </div>
          ) : (
            <div ref={containerRef} className="h-full w-full" aria-label="3D Bus Livery Preview" />
          )}

          <div className="pointer-events-none absolute bottom-3 left-3 flex items-center gap-1.5 rounded-full border border-[var(--line)] bg-[var(--card)]/85 px-3 py-1 text-[10px] font-medium backdrop-blur-md">
            <Sparkles className="h-3 w-3 text-emerald-500" />
            <span>Preview Only · Sign in to modify bundle textures</span>
          </div>
        </div>

        <aside className="flex flex-col justify-between border-t border-[var(--line)] bg-[var(--bg-elevated)] p-4 lg:col-span-4 lg:border-t-0 lg:border-l">
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-emerald-500">
                <Layers className="h-3.5 w-3.5" />
                Live Raycast Inspector
              </span>
              <span className="font-mono-apple rounded-md bg-[var(--card)] px-2 py-0.5 text-[10px] text-[var(--mut)]">
                {selectedPart.pathId}
              </span>
            </div>

            <div className="rounded-2xl border border-[var(--line)] bg-[var(--card)] p-3.5">
              <div className="text-sm font-bold text-[var(--fg)]">{selectedPart.name}</div>
              <div className="mt-1 font-mono-apple text-[11px] text-emerald-500">
                {selectedPart.unityClass}
              </div>
              <dl className="mt-3 space-y-2 border-t border-[var(--line)] pt-3 text-[11px]">
                <div>
                  <dt className="text-[var(--mut)]">Material / Codec</dt>
                  <dd className="font-medium text-[var(--fg)]">{selectedPart.material}</dd>
                </div>
                <div>
                  <dt className="text-[var(--mut)]">Pipeline Capability</dt>
                  <dd className="leading-relaxed text-[var(--mut)]">{selectedPart.notes}</dd>
                </div>
              </dl>
            </div>
          </div>

          <div className="mt-4 rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 text-[11px] leading-relaxed text-amber-400">
            <strong>Explore Mode:</strong> You can orbit and preview sample 3D liveries freely. Exporting or patching real `.assets` / `.bundle` files requires signing in.
          </div>
        </aside>
      </div>
    </div>
  );
}
