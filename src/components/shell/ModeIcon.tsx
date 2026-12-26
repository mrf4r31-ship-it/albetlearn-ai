"use client";

import {
  Layers,
  ListChecks,
  Mic,
  Network,
  Zap,
  type LucideProps,
} from "lucide-react";
import type { LearningModeId } from "@/lib/db/dexie";

interface ModeIconProps extends LucideProps {
  mode: LearningModeId;
}

export function ModeIcon({ mode, ...props }: ModeIconProps) {
  switch (mode) {
    case "graph":
      return <Network {...props} />;
    case "recall":
      return <Layers {...props} />;
    case "quiz":
      return <ListChecks {...props} />;
    case "feynman":
      return <Mic {...props} />;
    case "cram":
      return <Zap {...props} />;
  }
}
