"use client";

export type MakimaBodyZone =
  | "head_top"
  | "hair"
  | "face_eyes"
  | "face_cheek"
  | "ear_neck"
  | "tie_collar"
  | "shoulder_arm"
  | "chest"
  | "waist_hand";

export type TouchPhysicsKind = "pat" | "poke" | "hair" | "recoil";

export type MakimaBodyArea = "head" | "face" | "shoulder" | "torso" | "lower";

export interface BodyZoneHitResult {
  zone: MakimaBodyZone;
  /** High-level physical response area */
  area: MakimaBodyArea;
  /** True when triggered via gentle back-and-forth headpat rubbing */
  isHeadpat: boolean;
  /** Radius in UV space for WebGL radial touch spring deformation */
  touchRadius: number;
  /** Annoyance delta added on disturb (negative = soothing on calm headpat) */
  annoyanceDelta: number;
  accentHex: string;
  touchKind: TouchPhysicsKind;
  isSensitive: boolean;
  /** WebGL UV coordinate (u: 0..1 left->right, v: 0..1 bottom->top) */
  uvPoint: { u: number; v: number };
  forceStrength: number;
  triggerBlink: boolean;
  cozyBlink?: boolean;
  blushBoost: number;
}
