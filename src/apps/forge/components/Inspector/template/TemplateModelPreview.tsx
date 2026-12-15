import React, { useEffect, useRef, useState } from "react";
import { Pause, Play, Repeat } from "lucide-react";
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import * as KotOR from "@/KotOR";

const PREVIEW_FPS = 30;
type Animation = KotOR.OdysseyModel3D["odysseyAnimations"][number];

function frameCount(animation: Animation) {
  return Math.ceil(animation.length * PREVIEW_FPS);
}

function createPreview(container: HTMLDivElement) {
  const renderer = new THREE.WebGLRenderer({ antialias: true });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  renderer.domElement.className = "block cursor-grab active:cursor-grabbing";
  container.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x2a2a3a);
  const camera = new THREE.PerspectiveCamera(30, 1, 0.01, 100);
  camera.up.set(0, 0, 1);
  camera.position.set(3, 3, 2);
  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enablePan = false;
  controls.update();

  scene.add(new THREE.AmbientLight(0xffffff, 0.3));
  const key = new THREE.DirectionalLight(0xffffff, 1.2);
  key.position.set(4, -5, 6);
  scene.add(key);
  const grid = new THREE.GridHelper(4, 16, 0x888888, 0x555555);
  grid.rotation.x = Math.PI / 2;
  scene.add(grid);

  const resize = () => {
    const width = Math.max(container.clientWidth, 1);
    const height = Math.max(container.clientHeight, 1);
    renderer.setSize(width, height);
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
  };
  resize();
  const observer = new ResizeObserver(resize);
  observer.observe(container);

  renderer.setAnimationLoop(() => renderer.render(scene, camera));
  return {
    scene,
    frame(bounds: THREE.Sphere) {
      const halfVertical = THREE.MathUtils.degToRad(camera.fov / 2);
      const halfHorizontal = Math.atan(Math.tan(halfVertical) * camera.aspect);
      const distance = bounds.radius * 1.15 / Math.sin(Math.min(halfVertical, halfHorizontal));
      controls.target.copy(bounds.center);
      camera.position.copy(bounds.center).addScaledVector(new THREE.Vector3(1, 1, 0.65).normalize(), distance);
      controls.minDistance = bounds.radius * 0.1;
      controls.maxDistance = distance * 5;
      camera.near = bounds.radius * 0.005;
      camera.far = controls.maxDistance + bounds.radius * 10;
      camera.updateProjectionMatrix();
      grid.scale.setScalar(bounds.radius);
      controls.update();
    },
    dispose() {
      observer.disconnect();
      renderer.setAnimationLoop(null);
      controls.dispose();
      grid.dispose();
      renderer.dispose();
      renderer.domElement.remove();
    },
  };
}

function prepareModel(model: KotOR.OdysseyModel3D) {
  const invalidMeshes: THREE.Mesh[] = [];
  model.traverse(child => {
    if (!(child instanceof THREE.Mesh)) return;
    const { index, attributes } = child.geometry;
    if (index && attributes.position && index.array.some((vertex: number) => vertex >= attributes.position.count)) {
      invalidMeshes.push(child);
    }
  });
  for (const mesh of invalidMeshes) {
    mesh.removeFromParent();
    mesh.geometry.dispose();
    for (const material of [mesh.material].flat()) material.dispose();
  }

  const restPose = Array.from(model.nodes.values(), node => ({
    node, position: node.position.clone(), quaternion: node.quaternion.clone(), scale: node.scale.clone(),
  }));
  const manager = model.animationManager;
  const state = manager.createAnimationState();
  return {
    animations: model.odysseyAnimations.filter(animation => Number.isFinite(animation.length) && animation.length >= 0),
    resetPose() {
      for (const { node, position, quaternion, scale } of restPose) {
        node.position.copy(position);
        node.quaternion.copy(quaternion);
        node.scale.copy(scale);
        node.updateMatrix();
      }
    },
    sample(animation: Animation, frame: number) {
      state.elapsed = Math.min(animation.length, frame / PREVIEW_FPS);
      for (const node of animation.nodes) manager.updateAnimationNode(animation, node, state, false, true);
    },
  };
}

export const TemplateModelPreview: React.FC<{ modelResref: string | null; loadModel?: () => Promise<KotOR.OdysseyModel> }> = ({ modelResref, loadModel }) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const previewRef = useRef<ReturnType<typeof createPreview> | null>(null);
  const [model, setModel] = useState<ReturnType<typeof prepareModel> | null>(null);
  const [status, setStatus] = useState("");
  const [animationIndex, setAnimationIndex] = useState(-1);
  const [frame, setFrame] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [loop, setLoop] = useState(false);
  const loopRef = useRef(false);
  const animation = model?.animations[animationIndex];
  const lastFrame = animation ? frameCount(animation) : 0;

  useEffect(() => {
    if (!containerRef.current) return;
    const preview = createPreview(containerRef.current);
    previewRef.current = preview;
    return () => {
      preview.dispose();
      previewRef.current = null;
    };
  }, []);

  useEffect(() => {
    const preview = previewRef.current;
    setModel(null);
    setAnimationIndex(-1);
    setPlaying(false);
    setFrame(0);
    setStatus(modelResref ? `Loading ${modelResref}…` : "");
    if (!preview || !modelResref) return;

    let cancelled = false;
    let loaded: KotOR.OdysseyModel3D | undefined;
    const load = async () => {
      try {
        const raw = await (loadModel ? loadModel() : KotOR.MDLLoader.loader.load(modelResref));
        if (cancelled) return;
        if (!raw) {
          setStatus("Model not found");
          return;
        }

        const object = await KotOR.OdysseyModel3D.FromMDL(raw, { editorMode: true, attachMdlAabbMesh: false });
        if (cancelled) {
          object.dispose();
          return;
        }
        loaded = object;
        const prepared = prepareModel(object);
        const bounds = new THREE.Box3().setFromObject(object).getBoundingSphere(new THREE.Sphere());
        if (!(bounds.radius > 0 && Number.isFinite(bounds.radius))) {
          setStatus("Model has no renderable geometry");
          return;
        }

        preview.scene.add(object);
        preview.frame(bounds);
        setModel(prepared);
        setStatus("");
      } catch (error) {
        if (!cancelled) {
          console.warn("TemplateModelPreview: failed to load", modelResref, error);
          setStatus(error instanceof Error ? error.message : `Failed to load: ${modelResref}`);
        }
      }
    };
    void load();

    return () => {
      cancelled = true;
      loaded?.removeFromParent();
      loaded?.dispose();
    };
  }, [modelResref, loadModel]);

  const playbackStartFrame = useRef(0);
  useEffect(() => {
    if (!playing || !model || !animation) return;
    const startTime = performance.now();
    const startFrame = playbackStartFrame.current;
    let displayedFrame = startFrame;
    let previousFrame = startFrame;
    let request = 0;
    const tick = (now: number) => {
      const elapsedFrames = Math.floor((now - startTime) / 1000 * PREVIEW_FPS);
      const absoluteFrame = startFrame + Math.max(0, elapsedFrames);
      const advancedFrame = displayedFrame + absoluteFrame - previousFrame;
      const nextFrame = loopRef.current
        ? advancedFrame % (lastFrame + 1)
        : Math.min(lastFrame, advancedFrame);
      previousFrame = absoluteFrame;
      if (nextFrame !== displayedFrame) {
        displayedFrame = nextFrame;
        model.sample(animation, nextFrame);
        setFrame(nextFrame);
      }
      if (loopRef.current || nextFrame < lastFrame) request = requestAnimationFrame(tick);
      else setPlaying(false);
    };
    request = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(request);
  }, [playing, model, animation, lastFrame]);

  return (
    <div className="border-t border-border">
      <div className="flex h-6 items-center px-2 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
        Model Preview
      </div>
      <div className="relative h-[220px] overflow-hidden border border-border" title="Drag to orbit. Scroll to zoom.">
        <div ref={containerRef} className="absolute inset-0" />
        {status && (
          <div className="pointer-events-none absolute inset-0 flex items-center justify-center bg-background/80 text-[11px] text-muted-foreground">
            {status}
          </div>
        )}
      </div>
      {!!model?.animations.length && (
        <div className="space-y-2 p-2 text-xs">
          <select
            aria-label="Model animation"
            className="w-full rounded border border-border bg-background px-2 py-1"
            value={animationIndex}
            onChange={event => {
              const index = Number(event.currentTarget.value);
              const nextAnimation = model.animations[index];
              setPlaying(false);
              setAnimationIndex(index);
              setFrame(0);
              model.resetPose();
              if (nextAnimation) model.sample(nextAnimation, 0);
            }}
          >
            <option value={-1}>Rest pose</option>
            {model.animations.map((clip, index) => <option key={index} value={index}>{clip.name}</option>)}
          </select>
          {animation && (
            <div className="flex items-center gap-2">
              <button
                type="button"
                className="rounded border border-border p-1.5 disabled:opacity-50"
                aria-label={playing ? "Pause animation" : "Play animation"}
                title={playing ? "Pause animation" : "Play animation"}
                disabled={!lastFrame}
                onClick={() => {
                  if (playing) {
                    setPlaying(false);
                    return;
                  }
                  const start = frame === lastFrame ? 0 : frame;
                  playbackStartFrame.current = start;
                  model.sample(animation, start);
                  setFrame(start);
                  setPlaying(true);
                }}
              >
                {playing ? <Pause size={14} aria-hidden="true" /> : <Play size={14} aria-hidden="true" />}
              </button>
              <button
                type="button"
                aria-label="Loop animation"
                aria-pressed={loop}
                title="Loop animation"
                className={`rounded border p-1.5 disabled:opacity-50 ${loop ? "border-primary text-primary" : "border-border"}`}
                disabled={!lastFrame}
                onClick={() => {
                  loopRef.current = !loopRef.current;
                  setLoop(loopRef.current);
                }}
              >
                <Repeat size={14} aria-hidden="true" />
              </button>
              <input
                aria-label="Animation frame"
                type="range"
                className="min-w-0 flex-1"
                min={0}
                max={lastFrame}
                value={frame}
                disabled={!lastFrame}
                onChange={event => {
                  const nextFrame = event.currentTarget.valueAsNumber;
                  setPlaying(false);
                  model.sample(animation, nextFrame);
                  setFrame(nextFrame);
                }}
              />
              <span className="whitespace-nowrap tabular-nums">{frame} / {lastFrame}</span>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
