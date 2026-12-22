import { router } from "expo-router";
import { buildTicketsRoute } from "@/utils/host-routes";

/** Returns to the board that is already open, or opens one after a direct link. */
export function backToBoard(): void {
  router.dismissTo(buildTicketsRoute());
}
