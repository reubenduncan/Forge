import { ModuleData } from "@/apps/forge/module/moduleTypes";
import { ModuleLoader, ModuleContainer } from "@/apps/forge/module/ModuleLoader";
import { buildComponents } from "@/apps/forge/module/moduleParse";
import { ModuleSession } from "@/apps/forge/module/ModuleSession";

/** Fake module used by `?ui=preview` so the module tree can be built/tested. */
export class MockModuleLoader implements ModuleLoader {
  async load(
    _modulePath: string,
    name: string,
    _container: ModuleContainer
  ): Promise<ModuleData> {
    const components = buildComponents({
      room: [`${name}_01a`, `${name}_02a`, `${name}_03a`],
      creature: [
        { resref: "c_drd_war", tag: "WAR_DROID" },
        { resref: "c_trask", tag: "Trask" },
        { resref: "c_sith_sol", tag: "SITH_SOLDIER_01" },
      ],
      door: [
        { resref: "door_mil", tag: "door_brig" },
        { resref: "door_mil", tag: "door_command" },
      ],
      placeable: [
        { resref: "plc_footlocker", tag: "FOOTLOCKER_01" },
        { resref: "plc_console", tag: "NAV_CONSOLE" },
      ],
      trigger: [{ tag: "tr_transition_01" }],
      waypoint: [{ tag: "wp_start" }, { tag: "wp_escape" }],
      sound: [{ resref: "snd_ambient", tag: "AMBIENT_HUM" }],
      store: [{ resref: "merchant_01", tag: "MERCHANT" }],
      encounter: [{ tag: "enc_patrol" }],
      camera: [{ cameraId: 1 }, { cameraId: 2 }],
    });

    const data: ModuleData = {
      name,
      areaResref: name,
      ifoResref: "module",
      areResref: name,
      gitResref: name,
      components,
    };

    ModuleSession.set(new ModuleSession(data, { mock: true }));
    return data;
  }
}
