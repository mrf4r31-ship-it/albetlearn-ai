"use client";

import type { RankTierId } from "@/lib/gamification/ranks";
import { getTierById } from "@/lib/gamification/ranks";

interface RankBadgeProps {
  tierId: RankTierId;
  division?: string | null;
  mythicStars?: number;
  size?: "xs" | "sm" | "md" | "lg";
  className?: string;
}

const SIZE_MAP = {
  xs: { box: "h-6 w-6", svg: 22 },
  sm: { box: "h-9 w-9", svg: 32 },
  md: { box: "h-12 w-12", svg: 44 },
  lg: { box: "h-16 w-16", svg: 58 },
} as const;

export function RankBadge({
  tierId,
  division,
  mythicStars = 0,
  size = "sm",
  className = "",
}: RankBadgeProps) {
  const meta = getTierById(tierId);
  const dims = SIZE_MAP[size];

  const renderCrestSymbol = () => {
    switch (tierId) {
      case "iron":
        return (
          <path
            d="M24 14L31 24L24 34L17 24Z"
            fill={meta.color}
            fillOpacity="0.9"
          />
        );
      case "bronze":
        return (
          <>
            <path
              d="M16 25L24 15L32 25"
              stroke={meta.accentColor}
              strokeWidth="3.2"
              strokeLinecap="round"
              strokeLinejoin="round"
              fill="none"
            />
            <circle cx="24" cy="30" r="3" fill={meta.color} />
          </>
        );
      case "silver":
        return (
          <>
            <path
              d="M15 21L24 13L33 21"
              stroke={meta.color}
              strokeWidth="3"
              strokeLinecap="round"
              strokeLinejoin="round"
              fill="none"
            />
            <path
              d="M17 29L24 22L31 29"
              stroke={meta.accentColor}
              strokeWidth="3"
              strokeLinecap="round"
              strokeLinejoin="round"
              fill="none"
            />
          </>
        );
      case "gold":
        return (
          <path
            d="M14 29L16 17L21 22L24 14L27 22L32 17L34 29Z"
            fill={meta.color}
            stroke="#FEF08A"
            strokeWidth="1.2"
            strokeLinejoin="round"
          />
        );
      case "platinum":
        return (
          <>
            <polygon
              points="24,12 34,24 24,36 14,24"
              fill={meta.color}
              fillOpacity="0.25"
              stroke={meta.accentColor}
              strokeWidth="2.4"
            />
            <polygon points="24,18 29,24 24,30 19,24" fill={meta.accentColor} />
          </>
        );
      case "diamond":
        return (
          <>
            <polygon
              points="24,11 35,21 24,37 13,21"
              fill={meta.color}
              fillOpacity="0.3"
              stroke={meta.accentColor}
              strokeWidth="2.2"
            />
            <path
              d="M13 21H35M24 11L19 21L24 37L29 21Z"
              stroke="#E0F2FE"
              strokeWidth="1.4"
              fill="none"
            />
          </>
        );
      case "master":
        return (
          <>
            <path
              d="M12 22L18 14L24 20L30 14L36 22L32 33H16Z"
              fill={meta.color}
              fillOpacity="0.35"
              stroke={meta.accentColor}
              strokeWidth="2.2"
              strokeLinejoin="round"
            />
            <circle cx="24" cy="25" r="3.5" fill="#F5F3FF" />
          </>
        );
      case "mythic":
        return (
          <>
            <path
              d="M24 10L27.5 18.5L36.5 19.5L29.5 25.5L31.5 34.5L24 29.8L16.5 34.5L18.5 25.5L11.5 19.5L20.5 18.5Z"
              fill="#FACC15"
              stroke="#38BDF8"
              strokeWidth="1.8"
              strokeLinejoin="round"
            />
            <circle cx="24" cy="23.5" r="3" fill="#060D1F" />
          </>
        );
    }
  };

  return (
    <div
      className={`relative inline-flex shrink-0 items-center justify-center rounded-xl ${dims.box} ${className}`}
      style={{
        background: meta.bgTint,
        border: `1px solid ${meta.borderColor}`,
        boxShadow: meta.glowShadow,
      }}
      aria-hidden="true"
    >
      <svg
        width={dims.svg}
        height={dims.svg}
        viewBox="0 0 48 48"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
      >
        <path
          d="M24 4L40 10.5V23.5C40 33.4 33.1 41.2 24 44.5C14.9 41.2 8 33.4 8 23.5V10.5L24 4Z"
          fill="#0C1730"
          fillOpacity="0.9"
          stroke={meta.color}
          strokeWidth="2.2"
        />
        {renderCrestSymbol()}
      </svg>
      {(division || mythicStars > 0) && size !== "xs" && (
        <span
          className="absolute -bottom-1.5 rounded-md border px-1 py-[1px] font-mono text-[8px] font-black leading-none tracking-tight shadow"
          style={{
            backgroundColor: "#060D1F",
            borderColor: meta.borderColor,
            color: meta.accentColor,
          }}
        >
          {mythicStars > 0 ? `★${mythicStars}` : division}
        </span>
      )}
    </div>
  );
}
