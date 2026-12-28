import * as KotOR from "@/KotOR";
import { Ray, Vector3 } from "three";
import { intersectWalkmesh } from "./sceneWalkmesh";
import type { ForgeCreature } from "@/apps/forge/module-editor/ForgeCreature";
import { ModuleSession } from "@/apps/forge/module/ModuleSession";
import { readScriptResource } from "@/apps/forge/module/compileInspectorScript";
import { readPathGraph } from "@/apps/forge/module/pathGraph";
import { useForgeStore } from "@/apps/forge/store/forgeStore";
import { createPreviewLocomotion } from "./previewLocomotion";
import { getSceneController } from "./sceneController";

type Task = () => void | Promise<void>;
type ScriptState = { script: KotOR.NWScriptInstance };

export async function previewCreatureScript(
  creature: ForgeCreature, eventScript: string, signal: AbortSignal, status: (message: string) => void,
) {
  const session = ModuleSession.current;
  const controller = getSceneController();
  const renderer = controller.ui3DRenderer;
  const area = controller.module?.area;
  const model = creature.model;
  if (!session || area?.git !== session.payload.git || !model?.parent || !area.creatures.includes(creature)) {
    throw new Error("Wait for the creature and scene to finish loading.");
  }
  const parent = model.parent;
  const initialPosition = model.position.clone();
  const locomotion = createPreviewLocomotion(creature, model);
  const position = creature.container.getWorldPosition(new Vector3());
  const queue: Task[] = [];
  const scripts = new Map<string, KotOR.NWScript>();
  const ray = new Ray(new Vector3(), new Vector3(0, 0, -1));
  const validate = () => {
    signal.throwIfAborted();
    if (ModuleSession.current !== session || creature.model !== model || !creature.container.parent ||
        useForgeStore.getState().playMode) throw new Error("The scene changed during the preview.");
  };

  const floor = (point: Vector3, rise = 0.65) => {
    ray.origin.copy(point);
    ray.origin.z += rise;
    return intersectWalkmesh(ray, area.rooms);
  };
  const walkable = (a: Vector3, b: Vector3) => {
    const sample = new Vector3();
    const steps = Math.max(1, Math.ceil(a.distanceTo(b) / 0.35));
    for (let i = 1; i <= steps; i++) {
      sample.lerpVectors(a, b, i / steps);
      const hit = floor(sample);
      if (!hit || Math.abs(hit.z - sample.z) > 0.65) return false;
    }
    return true;
  };

  const routeTo = (goal: Vector3) => {
    if (walkable(position, goal)) return [goal];
    const graph = session.pathGraph ?? readPathGraph(session.payload.pth);
    const point = (vector: Vector3) => {
      const node = new KotOR.PathPoint({ id: 0, connections: [], first_connection: 0, num_connections: 0, vector });
      node.hasLOS = other => walkable(node.vector, other.vector);
      return node;
    };
    const nodes = graph.map(({ x, y, z }) => {
      const projected = floor(new Vector3(x, y, z ?? position.z), 1);
      return projected ? point(projected) : undefined;
    });
    graph.forEach(({ connections }, index) => {
      const node = nodes[index];
      if (!node) return;
      for (const next of connections) {
        const destination = nodes[next];
        if (destination) node.addConnection(destination);
      }
    });
    const from = point(position.clone());
    const to = point(goal);
    for (const node of nodes) {
      if (!node) continue;
      if (walkable(from.vector, node.vector)) from.connections.push(node);
      if (walkable(node.vector, to.vector)) node.connections.push(to);
    }
    const result = new KotOR.ComputedPath(undefined, from, to);
    try {
      const path = result.search().points;
      if (!path.length) throw new Error("No walkmesh route to the waypoint. Check the walkmesh and PTH connections.");
      return path.map(node => node.vector);
    } finally {
      result.helperGeometry.dispose();
      result.helperMaterial.dispose();
    }
  };

  const tick = (step: (delta: number) => boolean) => new Promise<void>((resolve, reject) => {
    const cleanup = () => {
      renderer.removeEventListener("onBeforeRender", frame);
      signal.removeEventListener("abort", abort);
    };
    const abort = () => { cleanup(); reject(signal.reason); };
    const frame = (delta: number) => {
      try {
        validate();
        if (!step(delta)) return;
        cleanup();
        resolve();
      } catch (error) {
        cleanup();
        reject(error);
      }
    };
    signal.addEventListener("abort", abort, { once: true });
    renderer.addEventListener("onBeforeRender", frame);
    if (signal.aborted) abort();
  });

  const wait = (seconds: number) => tick(delta => {
    locomotion.update(delta, "idle");
    return (seconds -= delta) <= 0;
  });
  const move = async (waypoint: typeof area.waypoints[number], run: boolean, range: number) => {
    if (!area.waypoints.includes(waypoint)) throw new Error("ActionMoveToObject requires a valid scene waypoint in this preview.");
    status(`Moving to ${waypoint.tag || waypoint.templateResRef}`);
    const target = waypoint.container.getWorldPosition(new Vector3());
    const goal = floor(target);
    if (!goal) throw new Error(`Waypoint ${waypoint.tag} is outside the walkmesh.`);
    const start = floor(position);
    if (!start) throw new Error("The creature is outside the walkmesh.");
    position.copy(start);
    const route = routeTo(goal);
    const speed = locomotion.speed(run);
    const local = new Vector3();
    const forward = new Vector3();
    for (const [index, node] of route.entries()) {
      const final = index === route.length - 1;
      const stopRange = final ? Math.max(0, range) : 0;
      await tick(delta => {
        forward.subVectors(node, position);
        const distance = forward.length();
        const remaining = distance - stopRange;
        if (remaining <= 0.001) {
          if (final) locomotion.update(delta, "idle");
          return true;
        }
        const advance = Math.min(remaining, Math.min(delta, 0.1) * speed);
        position.addScaledVector(forward, advance / distance);
        if (Math.hypot(forward.x, forward.y) > 0.001) {
          model.rotation.z = Math.atan2(-forward.x, forward.y) - creature.rotation.z;
        }
        local.copy(floor(position) ?? position);
        model.position.copy(parent.worldToLocal(local).add(initialPosition));
        const arrived = advance === remaining;
        if (final && arrived) locomotion.update(delta, "idle");
        else locomotion.update(delta, run ? "run" : "walk");
        return arrived;
      });
    }
  };

  let instructions = 0;
  const execute = async (name: string) => {
    validate();
    let script = scripts.get(name);
    if (!script) {
      const bytes = await readScriptResource(name, KotOR.ResourceTypes.ncs,
        session.payload.projectModule && !session.data.memoryScene ? session.data.name : undefined, session);
      validate();
      script = new KotOR.NWScript(bytes);
      if (!script.instructions?.size) throw new Error(`Invalid compiled script ${name}.ncs.`);
      script.name = name;
      const hooks = {
        GetWaypointByTag: ([tag]: [string]) => area.waypoints.find(waypoint => String(waypoint.sourceStruct?.getFieldByLabel("Tag")?.getValue() || waypoint.tag).toLowerCase() === tag.toLowerCase()),
        GetIsObjectValid: ([object]: [unknown]) => Number(!!object),
        ActionMoveToObject: ([target, run, range]: [typeof area.waypoints[number], number, number]) =>
          queue.push(() => move(target, !!run, range)),
        ActionWait: ([seconds]: [number]) => queue.push(() => wait(seconds)),
        ActionDoCommand: ([state]: [ScriptState]) => queue.push(() => {
          instructions = 0;
          state.script.seekTo(state.script.offset);
          try { state.script.runScript(true); } finally { state.script.dispose(); }
        }),
        ExecuteScript: ([resref, target]: [string, unknown]) => {
          if (target !== creature) throw new Error("Preview can only execute scripts on the selected creature.");
          queue.push(() => execute(resref.toLowerCase()));
        },
        ClearAllActions: () => { queue.length = 0; },
      };
      for (const instruction of script.instructions.values()) {
        const call = instruction.opCall;
        instruction.opCall = function (this: KotOR.NWScriptInstance, current) {
          if (++instructions > 50000) throw new Error("Preview stopped because the script exceeded its instruction limit.");
          return call.call(this, current);
        };
        const action = instruction.actionDefinition;
        if (action) instruction.actionDefinition = {
          ...action,
          action: hooks[action.name as keyof typeof hooks] ??
            (() => { throw new Error(`${action.name} is unavailable in Script Preview.`); }),
        };
      }
      scripts.set(name, script);
    }
    const instance = script.newInstance();
    instructions = 0;
    try { instance.run(creature); } finally { script.disposeInstance(instance); }
  };

  try {
    await execute(eventScript);
    while (queue.length) {
      validate();
      await queue.shift()();
      // Yield even when the queue consists entirely of scripts that schedule other scripts.
      await tick(delta => {
        if (!queue.length) locomotion.update(delta, "idle");
        return true;
      });
    }
  } finally {
    locomotion.restore();
    for (const script of scripts.values()) script.disposeInstances();
  }
}
