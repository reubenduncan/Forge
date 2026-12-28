import * as KotOR from "@/KotOR";
import type { ForgeCreature } from "@/apps/forge/module-editor/ForgeCreature";
import type { Object3D, Quaternion, Vector3 } from "three";

const { IDLE, WALKING, RUNNING } = KotOR.ModuleCreatureAnimState;

/** Drive the game creature's animation state machine with the placed creature's data. */
export function createPreviewLocomotion(creature: ForgeCreature, model: KotOR.OdysseyModel3D) {
  const actor = new KotOR.ModuleCreature();
  actor.model = model;
  actor.creatureAppearance = creature.creatureAppearance;
  actor.walkRate = creature.walkRate;
  actor.hitPoints = creature.hitPoints;
  actor.currentHitPoints = creature.currentHitPoints;
  actor.maxHitPoints = creature.maxHitPoints;
  actor.subraceIndex = creature.subraceIndex;
  const slots = {
    LEFTHAND: creature.templateSlots.leftHandItem,
    RIGHTHAND: creature.templateSlots.rightHandItem,
    CLAW1: creature.templateSlots.claw1Item,
    CLAW2: creature.templateSlots.claw2Item,
    CLAW3: creature.templateSlots.claw3Item,
  } as const;
  for (const slot of Object.keys(slots) as (keyof typeof slots)[]) {
    const baseItem = slots[slot]?.baseItem;
    if (baseItem) actor.equipment[slot] = Object.assign(new KotOR.ModuleItem(), { baseItem });
  }

  const originalManager = model.animationManager;
  const previewManager = new KotOR.OdysseyModelAnimationManager(model);
  const pose: { node: Object3D; position: Vector3; quaternion: Quaternion; scale: Vector3 }[] = [];
  model.traverse(node => {
    pose.push({ node, position: node.position.clone(), quaternion: node.quaternion.clone(), scale: node.scale.clone() });
  });
  model.animationManager = previewManager;
  let state: KotOR.ModuleCreatureAnimState | undefined;

  return {
    speed(run: boolean) {
      const fallback = run ? 4 : 2;
      const rate = actor.getWalkRateId();
      const hasRate = rate === 7 ? !!actor.creatureAppearance :
        !!KotOR.TwoDAManager.datatables.get("creaturespeed")?.rows[rate];
      if (!hasRate) return fallback;
      const speed = run ? actor.getRunSpeed() : actor.getWalkSpeed();
      return Number.isFinite(speed) && speed > 0 ? speed : fallback;
    },
    update(delta: number, movement: "idle" | "walk" | "run") {
      const next = movement === "idle" ? IDLE : movement === "walk" ? WALKING : RUNNING;
      // ActionMoveToPoint requests the gait on each moving frame and IDLE on arrival.
      if (next !== IDLE || state !== IDLE) {
        state = next;
        actor.setAnimationState(next);
      }
      if (actor.animationState.animation) {
        actor.updateAnimationState();
        previewManager.update(delta);
      }
    },
    restore() {
      if (model.animationManager !== previewManager) return;
      model.animationManager = originalManager;
      for (const { node, position, quaternion, scale } of pose) {
        node.position.copy(position);
        node.quaternion.copy(quaternion);
        node.scale.copy(scale);
        node.updateMatrix();
      }
    },
  };
}
