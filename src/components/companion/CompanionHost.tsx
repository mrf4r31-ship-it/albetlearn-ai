"use client";

import dynamic from "next/dynamic";
import { useCompanionStore } from "@/store/useCompanionStore";
import {
  Makima2DStage,
  type CompanionHostProps,
} from "@/components/companion/Makima2DStage";

/**
 * Lazy-load the Three.js/@pixiv/three-vrm renderer ONLY when the user explicitly
 * uploads and enables a custom `.vrm` file in Settings Studio.
 */
const CustomVrmViewport = dynamic(
  () =>
    import("@/components/companion/CompanionViewport").then(
      (mod) => mod.CompanionViewport
    ),
  { ssr: false }
);

/**
 * Single Companion Mount across the entire application.
 * Default is ALWAYS the frameless 2D Live-Motion Multi-Pose Engine (`Makima2DStage`).
 */
export function CompanionHost(props: CompanionHostProps) {
  const useCustomVrm = useCompanionStore((s) => s.useCustomVrm);
  const customVrmName = useCompanionStore((s) => s.customVrmName);

  if (useCustomVrm && customVrmName) {
    return <CustomVrmViewport {...props} />;
  }

  return <Makima2DStage {...props} />;
}
