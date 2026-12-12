import {
  Box, Camera, DoorClosed, MapPin, Package, ShoppingCart, Square, Swords, User, Volume2,
} from "lucide-react";
import type { ComponentType } from "./moduleTypes";

export const MODULE_COMPONENT_ICONS = {
  room: Box,
  creature: User,
  door: DoorClosed,
  placeable: Package,
  item: Package,
  trigger: Square,
  encounter: Swords,
  waypoint: MapPin,
  sound: Volume2,
  store: ShoppingCart,
  camera: Camera,
} satisfies Record<ComponentType | "item", typeof Box>;
