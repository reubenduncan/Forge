import * as KotOR from "@/KotOR";
import { Ray, Vector3 } from "three";
import { intersectWalkmesh } from "./sceneWalkmesh";
import { ForgeDoor } from "@/apps/forge/module-editor/ForgeDoor";
import { ForgePlaceable } from "@/apps/forge/module-editor/ForgePlaceable";
import { ForgeCreature } from "@/apps/forge/module-editor/ForgeCreature";
import { ModuleSession } from "@/apps/forge/module/ModuleSession";
import { readScriptResource } from "@/apps/forge/module/compileInspectorScript";
import { readPathGraph } from "@/apps/forge/module/pathGraph";
import { useForgeStore } from "@/apps/forge/store/forgeStore";
import { createPreviewLocomotion, createPreviewPose } from "./previewLocomotion";
import type { PreviewActionEvent, PreviewActionState } from "./scriptPreviewTimeline";
import type { ForgeGameObject } from "@/apps/forge/module-editor/ForgeGameObject";
import { formatPreviewValue, previewObjectLabel, previewObjectTag, previewVariableId, type PreviewLocation, type PreviewVariable, type PreviewVariableKind, type PreviewVariableValue } from "./scriptPreviewVariables";
import { getPreviewSceneOwners, previewEventDirection } from "./scriptPreviewSceneOwners";
import { getSceneController } from "./sceneController";

type FrameStep = (step: (delta: number) => boolean) => Promise<void>;
type Task = (tick: FrameStep) => void | Promise<void>;
type QueuedAction = { actor: ForgeGameObject; event: PreviewActionEvent; run: Task };
type ActorPlayback = {
  model: KotOR.OdysseyModel3D;
  position: Vector3;
  initialPosition: Vector3;
  locomotion: ReturnType<typeof createPreviewLocomotion>;
};

export interface ScenePreviewEvent {
  owner: ForgeGameObject;
  script: string;
  label: string;
  field: string;
  participant?: ForgeCreature;
}
type ScriptState = { script: KotOR.NWScriptInstance };

export async function previewSceneScript(
  event: ScenePreviewEvent, signal: AbortSignal, status: (message: string) => void,
  trace?: (event: PreviewActionEvent) => void,
  seeds: PreviewVariable[] = [], onVariable?: (variable: PreviewVariable) => void,
) {
  const session = ModuleSession.current;
  const controller = getSceneController();
  const renderer = controller.ui3DRenderer;
  const area = controller.module?.area;
  const sceneOwners = area && getPreviewSceneOwners(area);
  const ownerAttached = () => event.owner === sceneOwners?.area || event.owner === sceneOwners?.module || !!event.owner.container.parent;
  if (!session || !area || area.git !== session.payload.git || event.owner.area !== area || !ownerAttached()) {
    throw new Error("Wait for the scene to finish loading.");
  }
  const objects: ForgeGameObject[] = [
    ...area.creatures, ...area.waypoints, ...area.doors, ...area.placeables, ...area.triggers,
    ...area.encounters, ...area.stores, ...area.items, ...area.sounds, sceneOwners.area, sceneOwners.module,
  ];
  const actors = new Map<ForgeCreature, ActorPlayback>();
  const getActor = (object: ForgeGameObject) => {
    if (!(object instanceof ForgeCreature) || !area.creatures.includes(object) || !object.model?.parent) {
      throw new Error("This action needs a creature with a loaded model.");
    }
    let actor = actors.get(object);
    if (!actor) {
      actor = {
        model: object.model, position: object.container.getWorldPosition(new Vector3()),
        initialPosition: object.model.position.clone(), locomotion: createPreviewLocomotion(object, object.model),
      };
      actors.set(object, actor);
    }
    return actor;
  };
  const props = new Map<ForgeDoor | ForgePlaceable, ReturnType<typeof createPreviewPose> & {
    model: KotOR.OdysseyModel3D; open: boolean; loopSpeed?: number;
  }>();
  const getProp = (object: ForgeDoor | ForgePlaceable) => {
    let prop = props.get(object);
    if (!prop) {
      if (!objects.includes(object) || !object.model?.parent) throw new Error("This scene object has no loaded model.");
      prop = { model: object.model, ...createPreviewPose(object.model), open: object instanceof ForgeDoor && !!object.openState };
      props.set(object, prop);
    }
    return prop;
  };

  const queue: QueuedAction[] = [];
  const running = new Map<ForgeGameObject, QueuedAction>();
  const errorState: { failure?: { reason: unknown } } = {};
  const variables = new Map(seeds.map(variable => [previewVariableId(variable), { ...variable }]));
  const variableValue = (kind: PreviewVariableKind, key: string, object?: ForgeGameObject) =>
    variables.get(previewVariableId({ object, kind, key }))?.value ?? (kind === "string" ? "" : 0);
  const setVariable = (kind: PreviewVariableKind, key: string, value: PreviewVariableValue, object?: ForgeGameObject) => {
    const variable = { object, kind, key, value };
    variables.set(previewVariableId(variable), variable);
    onVariable?.(variable);
  };
  let time = 0;
  let actionId = 0;
  const report = (current: PreviewActionEvent, state: PreviewActionState, error?: string) =>
    trace?.({ ...current, state, time, error });
  const entry = (actor: ForgeGameObject, label: string, detail: string): PreviewActionEvent =>
    ({ id: ++actionId, actor: previewObjectLabel(actor), label, detail, time, state: "queued" });
  const enqueue = (actor: ForgeGameObject, label: string, detail: string, run: Task, first = false) => {
    const event = entry(actor, label, detail);
    const task = { actor, event, run };
    if (first) queue.unshift(task);
    else queue.push(task);
    report(event, "queued");
  };
  const clearQueue = (owner?: ForgeGameObject) => {
    for (let index = queue.length - 1; index >= 0; index--) {
      if (!owner || queue[index].actor === owner) report(queue.splice(index, 1)[0].event, "cancelled");
    }
  };
  const scripts = new Map<string, KotOR.NWScript>();
  const ray = new Ray(new Vector3(), new Vector3(0, 0, -1));
  const validate = () => {
    signal.throwIfAborted();
    if (ModuleSession.current !== session || controller.module?.area !== area || !ownerAttached() ||
        [...actors].some(([creature, actor]) => creature.model !== actor.model || !creature.container.parent) ||
        [...props].some(([object, prop]) => object.model !== prop.model || !object.container.parent) ||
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

  const routeTo = (position: Vector3, goal: Vector3) => {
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

  const frames = new Set<(delta: number) => void>();
  const onFrame = (delta: number) => {
    time += delta;
    for (const frame of [...frames]) frame(delta);
  };

  const frameStep: FrameStep = step => new Promise<void>((resolve, reject) => {
    const cleanup = () => {
      frames.delete(frame);
      signal.removeEventListener("abort", abort);
    };
    const abort = () => { cleanup(); reject(signal.reason); };
    const frame = (delta: number) => {
      try {
        validate();
        if (errorState.failure) throw errorState.failure.reason;
        if (!step(delta)) return;
        cleanup();
        resolve();
      } catch (error) {
        cleanup();
        reject(error);
      }
    };
    signal.addEventListener("abort", abort, { once: true });
    frames.add(frame);
    if (signal.aborted) abort();
  });

  const runAction = async ({ actor, event, run }: QueuedAction) => {
    report(event, "running");
    status(event.detail ? `${event.label} · ${event.detail}` : event.label);
    try {
      await run(frameStep);
      validate();
      report(event, "finished");
    } catch (error) {
      const cancelled = signal.aborted || !!errorState.failure;
      report(event, cancelled ? "cancelled" : "failed", cancelled ? undefined :
        error instanceof Error ? error.message : String(error));
      if (!errorState.failure) errorState.failure = { reason: error };
    } finally {
      running.delete(actor);
    }
  };

  const wait = (owner: ForgeGameObject, seconds: number, tick: FrameStep) => tick(delta => {
    if (owner instanceof ForgeCreature) getActor(owner).locomotion.update(delta, "idle");
    return (seconds -= delta) <= 0;
  });
  const playPropClip = async (object: ForgeDoor | ForgePlaceable, name: string, speed: number, duration: number, loop: boolean, tick: FrameStep) => {
    const prop = getProp(object);
    const clip = prop.model.odysseyAnimationMap.get(name);
    if (!clip) throw new Error(`Animation "${name}" is unavailable on ${previewObjectLabel(object)}.`);
    const rate = Number.isFinite(speed) && speed > 0 ? speed : 1;
    prop.loopSpeed = duration === -1 && loop ? rate : undefined;
    prop.model.playAnimation(clip, loop && duration !== 0);
    if (prop.loopSpeed !== undefined) return;
    let remaining = duration > 0 ? duration : clip.length / rate;
    await tick(delta => {
      prop.manager.update(Math.min(delta, remaining) * rate);
      remaining -= delta;
      return remaining <= 0;
    });
    prop.manager.stopAnimation();
  };
  const setDoor = async (door: ForgeGameObject, open: boolean, tick: FrameStep) => {
    if (!(door instanceof ForgeDoor)) throw new Error("The door target was not found.");
    const prop = getProp(door);
    if (prop.open === open) return;
    const resolver = KotOR.ModuleDoor.prototype;
    const state = KotOR.ModuleDoorAnimState;
    const animation = resolver.animationConstantToAnimation(open ? state.OPENING1 : state.CLOSING1);
    const end = resolver.animationConstantToAnimation(open ? state.OPENED1 : state.CLOSED);
    const clip = animation?.name?.toLowerCase();
    if (clip && prop.model.odysseyAnimationMap.has(clip)) await playPropClip(door, clip, 1, 0, false, tick);
    prop.loopSpeed = undefined;
    prop.manager.stopAnimation();
    if (end?.name) prop.model.poseAnimation(end.name);
    prop.open = open;
  };
  const playAnimation = async (owner: ForgeGameObject, id: number, speed: number, duration: number, tick: FrameStep) => {
    if (!Number.isFinite(duration) || (duration < 0 && duration !== -1)) {
      throw new Error("Animation duration must be -1 or a nonnegative number of seconds.");
    }
    if (owner instanceof ForgePlaceable || owner instanceof ForgeDoor) {
      const resolver = owner instanceof ForgePlaceable ? new KotOR.ModulePlaceable() : new KotOR.ModuleDoor();
      const animation = resolver.animationConstantToAnimation(resolver.getAnimationNameById(id));
      if (!animation?.name) throw new Error(`Animation ${id} is unavailable on this object.`);
      await playPropClip(owner, animation.name.toLowerCase(), speed, duration,
        Number(animation.looping) === 1 && !Number(animation.fireforget), tick);
      if (owner instanceof ForgePlaceable && (id === 202 || id === 203)) getProp(owner).open = id === 202;
      return;
    }
    const { locomotion } = getActor(owner);
    const animation = locomotion.playAnimation(id, speed, duration);
    status(`Playing ${animation.name}`);
    if (animation.holding) return;
    let remaining = animation.seconds;
    await tick(delta => {
      locomotion.advanceAnimation(Math.min(delta, remaining));
      remaining -= delta;
      return remaining <= 0;
    });
    locomotion.stopAnimation();
  };

  const objectPosition = (object: ForgeGameObject) =>
    (object instanceof ForgeCreature ? actors.get(object)?.position.clone() : undefined) ??
      object.container.getWorldPosition(new Vector3());
  const objectBearing = (object: ForgeGameObject) => {
    const rotation = object.rotation.z + (object instanceof ForgeCreature ? actors.get(object)?.model.rotation.z ?? 0 : 0);
    return ((rotation * 180 / Math.PI + 90) % 360 + 360) % 360;
  };
  const move = async (owner: ForgeGameObject, target: Vector3, run: boolean, range: number, tick: FrameStep) => {
    const { model, initialPosition, locomotion, position } = getActor(owner);
    const goal = floor(target);
    if (!goal) throw new Error("The destination is outside the walkmesh.");
    const start = floor(position);
    if (!start) throw new Error("The creature is outside the walkmesh.");
    position.copy(start);
    const route = routeTo(position, goal);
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
          model.rotation.z = Math.atan2(-forward.x, forward.y) - owner.rotation.z;
        }
        local.copy(floor(position) ?? position);
        model.position.copy(model.parent.worldToLocal(local).add(initialPosition));
        const arrived = advance === remaining;
        if (final && arrived) locomotion.update(delta, "idle");
        else locomotion.update(delta, run ? "run" : "walk");
        return arrived;
      });
    }
  };

  const animationDetails = (id: number, speed: number, duration: number) =>
    `Animation ${id} · ${speed || 1}× · ${duration === -1 ? "Loop" : duration === 0 ? "Once" : `${duration} s`}`;
  let instructions = 0;
  const execute = async (owner: ForgeGameObject, name: string) => {
    validate();
    let script = scripts.get(name);
    if (!script) {
      const bytes = await readScriptResource(name, KotOR.ResourceTypes.ncs,
        session.payload.projectModule && !session.data.memoryScene ? session.data.name : undefined, session);
      validate();
      script = new KotOR.NWScript(bytes);
      if (!script.instructions?.size) throw new Error(`Invalid compiled script ${name}.ncs.`);
      script.name = name;
      const resolveTag = (owner: ForgeGameObject, hook: string, tag: string, candidates: ForgeGameObject[], nth = 0) => {
        const object = candidates.filter(candidate => previewObjectTag(candidate).toLowerCase() === tag.toLowerCase())[nth];
        report(entry(owner, hook, object ? `${tag} → ${object.templateResRef || tag}` : `${tag} · not found`),
          object ? "finished" : "failed");
        return object;
      };
      const runStored = (owner: ForgeGameObject, state: ScriptState) => {
        state.script.setCaller(owner);
        state.script.seekTo(state.script.offset);
        try { state.script.runScript(true); } finally { state.script.dispose(); }
      };
      const setGlobal = (owner: ForgeGameObject, kind: PreviewVariableKind, key: string, value: PreviewVariableValue) => {
        setVariable(kind, key, value);
        report(entry(owner, "Set global", `${key} = ${formatPreviewValue(value)}`), "finished");
      };
      const setLocal = (owner: ForgeGameObject, kind: PreviewVariableKind, target: ForgeGameObject, slot: number, value: number) => {
        if (!objects.includes(target)) return;
        setVariable(kind, String(slot), value, target);
        report(entry(owner, "Set local", `${previewObjectLabel(target)} · ${slot} = ${value}`), "finished");
      };
      const getLocal = (kind: PreviewVariableKind, object: ForgeGameObject, slot: number) =>
        objects.includes(object) ? variableValue(kind, String(slot), object) : 0;

      const hooks = {
        GetWaypointByTag: (owner: ForgeGameObject, [tag]: [string]) => resolveTag(owner, "GetWaypointByTag", tag, area.waypoints),
        GetObjectByTag: (owner: ForgeGameObject, [tag, nth]: [string, number]) => resolveTag(owner, "GetObjectByTag", tag, objects, nth),
        GetEnteringObject: () => previewEventDirection(event.field) === "enter" ? event.participant : undefined,
        GetExitingObject: () => previewEventDirection(event.field) === "exit" ? event.participant : undefined,
        GetModule: () => sceneOwners.module,
        GetArea: (_owner: ForgeGameObject, [target]: [ForgeGameObject]) => objects.includes(target) ? sceneOwners.area : undefined,
        GetFirstPC: () => event.participant,
        GetIsObjectValid: (_owner: ForgeGameObject, [object]: [ForgeGameObject]) => Number(objects.includes(object)),
        GetPosition: (_owner: ForgeGameObject, [object]: [ForgeGameObject]) => objects.includes(object) ? objectPosition(object) : new Vector3(),
        Vector: (_owner: ForgeGameObject, [x, y, z]: [number, number, number]) => new Vector3(x, y, z),
        GetLocation: (_owner: ForgeGameObject, [object]: [ForgeGameObject]) =>
          objects.includes(object) ? { position: objectPosition(object), bearing: objectBearing(object) } : undefined,
        Location: (_owner: ForgeGameObject, [position, bearing]: [Vector3, number]) => ({ position, bearing }),
        GetPositionFromLocation: (_owner: ForgeGameObject, [location]: [PreviewLocation]) => location?.position.clone() ?? new Vector3(),
        GetFacingFromLocation: (_owner: ForgeGameObject, [location]: [PreviewLocation]) => location?.bearing ?? 0,
        ActionMoveToObject: (owner: ForgeGameObject, [target, run, range]: [ForgeGameObject, number, number]) =>
          enqueue(owner, "ActionMoveToObject", `${target ? previewObjectLabel(target) : "Invalid target"} · ${run ? "Run" : "Walk"}`, tick => {
            if (!objects.includes(target)) throw new Error("The movement target was not found.");
            return move(owner, objectPosition(target), !!run, range, tick);
          }),
        ActionMoveToLocation: (owner: ForgeGameObject, [location, run]: [{ position: Vector3 }, number]) =>
          enqueue(owner, "ActionMoveToLocation", location?.position?.toArray().map(value => value.toFixed(2)).join(", ") ?? "Invalid location", tick => {
            if (!location?.position) throw new Error("The movement location is invalid.");
            return move(owner, location.position, !!run, 0.1, tick);
          }),
        SetFacing: (owner: ForgeGameObject, [degrees]: [number]) => enqueue(owner, "SetFacing", `${degrees}°`, () => {
          getActor(owner).model.rotation.z = degrees * Math.PI / 180 - Math.PI / 2 - owner.rotation.z;
        }, true),
        SetFacingPoint: (owner: ForgeGameObject, [target]: [Vector3]) => enqueue(owner, "SetFacingPoint", "", () => {
          const { position, model } = getActor(owner);
          const dx = target.x - position.x;
          const dy = target.y - position.y;
          if (dx || dy) model.rotation.z = Math.atan2(-dx, dy) - owner.rotation.z;
        }, true),
        PlayAnimation: (owner: ForgeGameObject, [id, speed, duration]: [number, number, number]) =>
          enqueue(owner, "PlayAnimation", animationDetails(id, speed, duration), tick => playAnimation(owner, id, speed, duration, tick), true),
        ActionPlayAnimation: (owner: ForgeGameObject, [id, speed, duration]: [number, number, number]) =>
          enqueue(owner, "ActionPlayAnimation", animationDetails(id, speed, duration), tick => playAnimation(owner, id, speed, duration, tick)),
        ActionOpenDoor: (owner: ForgeGameObject, [door]: [ForgeGameObject]) =>
          enqueue(owner, "ActionOpenDoor", door ? previewObjectLabel(door) : "Invalid door", tick => setDoor(door, true, tick)),
        ActionCloseDoor: (owner: ForgeGameObject, [door]: [ForgeGameObject]) =>
          enqueue(owner, "ActionCloseDoor", door ? previewObjectLabel(door) : "Invalid door", tick => setDoor(door, false, tick)),
        GetIsOpen: (_owner: ForgeGameObject, [object]: [ForgeGameObject]) =>
          Number((object instanceof ForgeDoor || object instanceof ForgePlaceable) &&
            (props.get(object)?.open ?? (object instanceof ForgeDoor && !!object.openState))),
        ActionWait: (owner: ForgeGameObject, [seconds]: [number]) =>
          enqueue(owner, "ActionWait", `${seconds} s`, tick => wait(owner, seconds, tick)),
        ActionDoCommand: (owner: ForgeGameObject, [state]: [ScriptState]) =>
          enqueue(owner, "ActionDoCommand", "", () => { instructions = 0; runStored(owner, state); }),
        AssignCommand: (owner: ForgeGameObject, [target, state]: [ForgeGameObject, ScriptState]) => {
          if (objects.includes(target)) {
            report(entry(owner, "AssignCommand", previewObjectLabel(target)), "finished");
            runStored(target, state);
          } else {
            report(entry(owner, "AssignCommand", "Target not found"), "failed");
            state.script.dispose();
          }
        },
        ExecuteScript: (owner: ForgeGameObject, [resref, target]: [string, ForgeGameObject]) => {
          if (!objects.includes(target)) throw new Error("The script target was not found.");
          enqueue(owner, "ExecuteScript", `${resref}.ncs → ${previewObjectLabel(target)}`, () => execute(target, resref.toLowerCase()));
        },
        ClearAllActions: (owner: ForgeGameObject) => {
          report(entry(owner, "ClearAllActions", `${queue.filter(task => task.actor === owner).length} queued actions cleared`), "finished");
          clearQueue(owner);
        },
        GetGlobalBoolean: (_owner: ForgeGameObject, [key]: [string]) => variableValue("boolean", key),
        GetGlobalNumber: (_owner: ForgeGameObject, [key]: [string]) => variableValue("number", key),
        GetGlobalString: (_owner: ForgeGameObject, [key]: [string]) => variableValue("string", key),
        SetGlobalBoolean: (owner: ForgeGameObject, [key, value]: [string, number]) => setGlobal(owner, "boolean", key, Number(!!value)),
        SetGlobalNumber: (owner: ForgeGameObject, [key, value]: [string, number]) => setGlobal(owner, "number", key, value),
        SetGlobalString: (owner: ForgeGameObject, [key, value]: [string, string]) => setGlobal(owner, "string", key, value),
        GetGlobalLocation: (_owner: ForgeGameObject, [key]: [string]) => variables.get(previewVariableId({ kind: "location", key }))?.value,
        SetGlobalLocation: (owner: ForgeGameObject, [key, value]: [string, PreviewLocation]) => {
          if (value?.position) setGlobal(owner, "location", key, { position: value.position.clone(), bearing: value.bearing });
        },
        GetLocalBoolean: (_owner: ForgeGameObject, [object, slot]: [ForgeGameObject, number]) => getLocal("boolean", object, slot),
        GetLocalNumber: (_owner: ForgeGameObject, [object, slot]: [ForgeGameObject, number]) => getLocal("number", object, slot),
        SetLocalBoolean: (owner: ForgeGameObject, [object, slot, value]: [ForgeGameObject, number, number]) => setLocal(owner, "boolean", object, slot, Number(!!value)),
        SetLocalNumber: (owner: ForgeGameObject, [object, slot, value]: [ForgeGameObject, number, number]) => setLocal(owner, "number", object, slot, value),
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
          action(this: KotOR.NWScriptInstance, args) {
            const hook = hooks[action.name as keyof typeof hooks];
            if (!hook) throw new Error(`${action.name} is unavailable in Script Preview.`);
            return Reflect.apply(hook, undefined, [this.caller, args]);
          },
        };
      }
      scripts.set(name, script);
    }
    const instance = script.newInstance();
    instructions = 0;
    try { instance.run(owner); } finally { script.disposeInstance(instance); }
  };

  const pending = new Set<Promise<void>>();
  renderer.addEventListener("onBeforeRender", onFrame);
  try {
    enqueue(event.owner, event.label, `${event.script}.ncs`, () => execute(event.owner, event.script));
    while (queue.length || running.size || [...actors.values()].some(actor => actor.locomotion.holdingAnimation) ||
      [...props.values()].some(prop => prop.loopSpeed !== undefined)) {
      validate();
      for (let index = 0; index < queue.length;) {
        const task = queue[index];
        if (running.has(task.actor)) { index++; continue; }
        queue.splice(index, 1);
        running.set(task.actor, task);
        const finish = runAction(task).finally(() => { pending.delete(finish); });
        pending.add(finish);
      }
      await frameStep(delta => {
        for (const [object, actor] of actors) {
          if (!running.has(object)) actor.locomotion.update(delta, "idle");
        }
        for (const prop of props.values()) {
          if (prop.loopSpeed !== undefined) prop.manager.update(delta * prop.loopSpeed);
        }
        return true;
      });
    }
  } catch (error) {
    if (!errorState.failure) errorState.failure = { reason: error };
    await Promise.allSettled(pending);
    throw error;
  } finally {
    renderer.removeEventListener("onBeforeRender", onFrame);
    clearQueue();
    for (const actor of actors.values()) actor.locomotion.restore();
    for (const prop of props.values()) prop.restore();
    for (const script of scripts.values()) script.disposeInstances();
  }
}
