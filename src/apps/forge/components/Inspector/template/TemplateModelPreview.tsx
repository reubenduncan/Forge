import React, { useRef, useEffect, useState, useMemo } from "react";
import * as THREE from "three";
import type { TemplateSchema } from "@/apps/forge/components/Inspector/template/Schema";
import * as KotOR from "@/KotOR";

interface Props {
  struct: any;
  modelResref: string | null;
  schema: TemplateSchema;
}

let rendererSingleton: THREE.WebGLRenderer | null = null;
let sceneSingleton: THREE.Scene | null = null;
let cameraSingleton: THREE.PerspectiveCamera | null = null;
let animRefCount = 0;
let animId = 0;
let modelGroup: THREE.Group | null = null;

function startAnim() {
  if (animRefCount > 0) return;
  animRefCount++;
  let angle = 0;
  const animate = () => {
    animId = requestAnimationFrame(animate);
    angle += 0.003;
    if (modelGroup) {
      modelGroup.rotation.y = angle;
    } else if (cameraSingleton) {
      cameraSingleton.position.x = Math.sin(angle) * 2.8;
      cameraSingleton.position.z = Math.cos(angle) * 2.8;
      cameraSingleton.lookAt(0, 0.3, 0);
    }
    if (rendererSingleton && sceneSingleton && cameraSingleton) {
      rendererSingleton.render(sceneSingleton, cameraSingleton);
    }
  };
  animate();
}

function stopAnim() {
  animRefCount--;
  if (animRefCount <= 0) {
    cancelAnimationFrame(animId);
    animRefCount = 0;
  }
}

function ensureScene(container: HTMLDivElement) {
  if (rendererSingleton) return;

  const width = Math.max(container.clientWidth || 300, 50);
  const height = 220;

  rendererSingleton = new THREE.WebGLRenderer({ antialias: true });
  rendererSingleton.setSize(width, height);
  rendererSingleton.setPixelRatio(Math.min(devicePixelRatio, 2));
  container.appendChild(rendererSingleton.domElement);

  sceneSingleton = new THREE.Scene();
  sceneSingleton.background = new THREE.Color(0x2a2a3a);

  cameraSingleton = new THREE.PerspectiveCamera(30, width / height, 0.1, 50);
  cameraSingleton.position.set(2, 1.8, 3);
  cameraSingleton.lookAt(0, 0, 0);

  const ambient = new THREE.AmbientLight(0xffffff, 0.3);
  sceneSingleton.add(ambient);
  const key = new THREE.DirectionalLight(0xffffff, 1.2);
  key.position.set(4, 6, 5);
  sceneSingleton.add(key);

  const grid = new THREE.GridHelper(4, 16, 0x888888, 0x555555);
    grid.position.y = -0.5;
    sceneSingleton.add(grid);
}

function clearModelGroup() {
  if (!modelGroup || !sceneSingleton) return;
  sceneSingleton.remove(modelGroup);
  modelGroup.traverse((child: any) => {
    if (child.geometry) child.geometry.dispose();
    if (child.material) child.material.dispose();
  });
  modelGroup = null;
}

export const TemplateModelPreview: React.FC<Props> = ({ struct, modelResref, schema }) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const [status, setStatus] = useState<string>("");

  // Attach singleton renderer to this container
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    if (!rendererSingleton) {
      ensureScene(container);
    } else {
      // Re-parent the renderer canvas to this container
      container.appendChild(rendererSingleton.domElement);
    }

    startAnim();

    return () => {
      // Remove canvas from DOM but DON'T dispose — the singleton keeps it alive
      stopAnim();
      if (rendererSingleton && container.contains(rendererSingleton.domElement)) {
        container.removeChild(rendererSingleton.domElement);
      }
    };
  }, []);

  // Load/unload model when modelResref changes
  useEffect(() => {
    if (!sceneSingleton || !cameraSingleton) return;

    clearModelGroup();

    // Reset camera to default orbit (will animate if no group)
    let angle = 0;
    if (!modelGroup) {
      cameraSingleton.position.x = Math.sin(angle) * 2.8;
      cameraSingleton.position.z = Math.cos(angle) * 2.8;
      cameraSingleton.lookAt(0, 0.3, 0);
    }

    if (!modelResref) {
      setStatus("");
      return;
    }

    let cancelled = false;
    const load = async () => {
      try {
        setStatus(`Loading ${modelResref}…`);
        const rawModel = await KotOR.MDLLoader.loader.load(modelResref);
        if (!rawModel || cancelled) { if (!cancelled) setStatus("Model not found"); return; }

        const model3D = await KotOR.OdysseyModel3D.FromMDL(rawModel, {
          editorMode: true,
        });
        if (cancelled) return;

        // Remove invalid meshes (indices out of bounds for vertex buffer)
        const toRemove: THREE.Object3D[] = [];
        model3D.traverse((child: any) => {
          if (!child.isMesh || !child.geometry) return;
          const pos = child.geometry.attributes.position;
          const idx = child.geometry.index;
          if (!pos || !idx) return;
          const vertexCount = pos.count;
          const maxIndex = (idx as any).array.reduce((a: number, b: number) => Math.max(a, b), 0);
          if (maxIndex >= vertexCount) {
            toRemove.push(child);
            child.geometry.dispose();
            if (child.material) child.material.dispose();
          }
        });
        for (const m of toRemove) m.removeFromParent();

        const box = new THREE.Box3().setFromObject(model3D);
        const size = box.getSize(new THREE.Vector3());
        const maxDim = Math.max(size.x, size.y, size.z);
        const allFinite = isFinite(maxDim) && maxDim > 0;

        if (allFinite) {
          const s = 1.8 / maxDim;
          model3D.scale.set(s, s, s);
          const center = box.getCenter(new THREE.Vector3());
          if (isFinite(center.x) && isFinite(center.y) && isFinite(center.z)) {
            model3D.position.set(-center.x * s, -center.y * s, -center.z * s);
          }
          // Game models use Z-up; rotate so Y (current up) becomes forward (Z)
          const tiltGroup = new THREE.Group();
          tiltGroup.rotation.x = -Math.PI / 2;
          tiltGroup.add(model3D);
          modelGroup = new THREE.Group();
          modelGroup.add(tiltGroup);
          sceneSingleton!.add(modelGroup);
          const dist = maxDim * s * 1.5;
          cameraSingleton!.position.set(dist, dist * 0.6, dist);
          cameraSingleton!.lookAt(0, 0, 0);
        } else {
          setStatus("Model has no renderable geometry");
        }

        if (!cancelled) setStatus(allFinite ? "" : "Model has no renderable geometry");
      } catch (e: any) {
        console.warn("TemplateModelPreview: failed to load", modelResref, e);
        if (!cancelled) setStatus(`Failed to load: ${modelResref}`);
      }
    };

    load();

    return () => { cancelled = true; };
  }, [modelResref]);

  return (
    <div className="border-t border-border">
      <div className="flex h-6 items-center gap-1 px-2 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
        Model Preview
      </div>
      <div
        ref={containerRef}
        className="relative"
        style={{ height: 220, overflow: "hidden", border: "1px solid #444" }}
      >
        {status && (
          <div
            className="absolute inset-0 z-10 flex items-center justify-center text-[11px] text-muted-foreground pointer-events-none"
            style={{ background: "rgba(26,26,42,0.8)" }}
          >
            {status}
          </div>
        )}
      </div>
    </div>
  );
};
