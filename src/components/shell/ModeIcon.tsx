"use client";

import {
  BookOpen,
  Brain,
  ClipboardPlus,
  FileText,
  Headphones,
  Layers,
  ListChecks,
  Mic,
  Network,
  Zap,
  type LucideProps,
} from "lucide-react";
import type { WorkspaceTabId } from "@/lib/db/dexie";

interface ModeIconProps extends LucideProps {
  mode: WorkspaceTabId;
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
    case "notes":
      return <FileText {...props} />;
    case "source":
      return <BookOpen {...props} />;
    case "capture":
      return <ClipboardPlus {...props} />;
    case "podcast":
      return <Headphones {...props} />;
    case "blurting":
      return <Brain {...props} />;
  }
}
