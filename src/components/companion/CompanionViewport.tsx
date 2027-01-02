"use client";

import { useEffect, useRef } from "react";
import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import {
  VRM,
  VRMExpressionPresetName,
  VRMHumanBoneName,
  VRMLoaderPlugin,
  VRMUtils,
} from "@pixiv/three-vrm";
import {
  makimaLipSyncChannel,
  useCompanionStore,
} from "@/store/useCompanionStore";
import { loadCustomVrmModel } from "@/lib/companion/vrmStorage";
import { MessageSquare, Minimize2, Sparkles, Volume2, VolumeX } from "lucide-react";
import { playTick } from "@/lib/audio/soundEngine";
import type { CompanionHostProps } from "@/components/companion/Makima2DStage";

/**
 * Optional Custom `.vrm` 3D Renderer — loaded ONLY when the user explicitly
 * uploads a valid `.vrm` model in Settings Studio. Zero procedural/dummy meshes:
 * if no valid custom `.vrm` is present, immediately falls back to Makima2DStage.
 */
export function CompanionViewport({
  activeView,
  activeMode,
  zenMode,
  reducedMotion,
  tutorSidebarOpen = false,
}: CompanionHostProps) {
  const {
    enabled,
    voiceSource,
    chatOpen,
    minimized,
    vrmReloadTick,
    customVrmName,
    setChatOpen,
    setMinimized,
    toggleMute,
    setCustomVrm,
    setVrmLoadStatus,
    triggerReaction,
  } = useCompanionStore();

  const canvasHostRef = useRef<HTMLDivElement>(null);
  const cursorRef = useRef({ x: 0, y: 0 });

  useEffect(() => {
    const onMove = (e: MouseEvent) => {
      cursorRef.current.x = (e.clientX / Math.max(1, window.innerWidth)) * 2 - 1;
      cursorRef.current.y = -((e.clientY / Math.max(1, window.innerHeight)) * 2 - 1);
    };
    window.addEventListener("mousemove", onMove, { passive: true });
    return () => window.removeEventListener("mousemove", onMove);
  }, []);

  useEffect(() => {
    if (
      !enabled ||
      minimized ||
      zenMode ||
      tutorSidebarOpen ||
      activeView === "landing" ||
      activeView === "ai-studio"
    )
      return;
    const host = canvasHostRef.current;
    if (!host) return;

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: true,
        alpha: true,
        powerPreference: "high-performance",
      });
    } catch {
      setCustomVrm(null, false);
      return;
    }

    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.08;
    renderer.setClearColor(0x000000, 0);
    renderer.setSize(host.clientWidth || 180, host.clientHeight || 220, false);
    renderer.domElement.style.width = "100%";
    renderer.domElement.style.height = "100%";
    renderer.domElement.style.display = "block";
    host.innerHTML = "";
    host.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(
      28,
      (host.clientWidth || 180) / Math.max(1, host.clientHeight || 220),
      0.1,
      20
    );
    camera.position.set(0, 1.38, 1.55);

    scene.add(new THREE.HemisphereLight(0xeef6ff, 0x0c1730, 1.15));
    const keyLight = new THREE.DirectionalLight(0xfff7ed, 1.45);
    keyLight.position.set(1.4, 2.2, 2.6);
    scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight(0x38bdf8, 1.35);
    rimLight.position.set(-2.1, 1.8, -1.6);
    scene.add(rimLight);

    const lookAtTarget = new THREE.Object3D();
    lookAtTarget.position.set(0, 1.38, 2.0);
    scene.add(lookAtTarget);

    let activeVrm: VRM | null = null;
    let disposed = false;

    const loadUserVrm = async () => {
      setVrmLoadStatus("loading");
      try {
        const stored = await loadCustomVrmModel();
        if (!stored?.buffer || disposed) {
          if (!disposed) setCustomVrm(null, false);
          return;
        }
        const loader = new GLTFLoader();
        loader.register((parser) => new VRMLoaderPlugin(parser));
        const gltf = await loader.parseAsync(stored.buffer, "");
        const vrm = gltf.userData.vrm as VRM | undefined;
        if (!vrm || disposed) {
          if (!disposed) setCustomVrm(null, false);
          return;
        }
        VRMUtils.removeUnnecessaryVertices(vrm.scene);
        VRMUtils.combineSkeletons(vrm.scene);
        if (vrm.meta?.metaVersion === "0") {
          VRMUtils.rotateVRM0(vrm);
        }
        vrm.scene.traverse((o) => {
          o.frustumCulled = false;
        });
        if (vrm.lookAt) vrm.lookAt.target = lookAtTarget;
        activeVrm = vrm;
        scene.add(vrm.scene);

        const headNode = vrm.humanoid?.getNormalizedBoneNode(VRMHumanBoneName.Head);
        const headY = headNode
          ? headNode.getWorldPosition(new THREE.Vector3()).y
          : 1.42;
        camera.position.set(0, headY - 0.04, 1.55);
        camera.lookAt(0, headY - 0.12, 0);
        setVrmLoadStatus("vrm");
      } catch {
        if (!disposed) {
          setVrmLoadStatus("error");
          setCustomVrm(null, false);
        }
      }
    };

    void loadUserVrm();

    const clock = new THREE.Clock();
    let rafId = 0;

    const animate = () => {
      if (disposed) return;
      rafId = window.requestAnimationFrame(animate);
      const delta = Math.min(clock.getDelta(), 0.05);
      const t = clock.elapsedTime;

      if (activeVrm) {
        lookAtTarget.position.x = THREE.MathUtils.lerp(
          lookAtTarget.position.x,
          cursorRef.current.x * 0.65,
          0.08
        );
        lookAtTarget.position.y = THREE.MathUtils.lerp(
          lookAtTarget.position.y,
          1.36 + cursorRef.current.y * 0.35,
          0.08
        );

        const expr = activeVrm.expressionManager;
        if (expr) {
          const blinkCycle = t % 4.4;
          const blinkVal =
            blinkCycle > 4.24 ? Math.sin(((blinkCycle - 4.24) / 0.16) * Math.PI) : 0;
          expr.setValue(VRMExpressionPresetName.BlinkLeft, blinkVal);
          expr.setValue(VRMExpressionPresetName.BlinkRight, blinkVal);

          const rms = makimaLipSyncChannel.speaking ? makimaLipSyncChannel.rms : 0;
          expr.setValue(VRMExpressionPresetName.Aa, rms * 0.8);
        }

        activeVrm.update(reducedMotion ? 0 : delta);
      }

      renderer.render(scene, camera);
    };
    animate();

    return () => {
      disposed = true;
      window.cancelAnimationFrame(rafId);
      if (activeVrm) {
        scene.remove(activeVrm.scene);
        VRMUtils.deepDispose(activeVrm.scene);
      }
      renderer.dispose();
      host.innerHTML = "";
    };
  }, [
    activeView,
    enabled,
    minimized,
    reducedMotion,
    setCustomVrm,
    setVrmLoadStatus,
    tutorSidebarOpen,
    vrmReloadTick,
    zenMode,
  ]);

  if (
    !enabled ||
    tutorSidebarOpen ||
    activeView === "landing" ||
    activeView === "ai-studio" ||
    (activeView === "mode" && activeMode === "podcast")
  )
    return null;

  if (minimized || zenMode) {
    return (
      <div className="no-print pointer-events-none fixed inset-0 z-40">
        <button
          type="button"
          onClick={() => {
            playTick();
            setMinimized(false);
          }}
          className={`pointer-events-auto fixed bottom-20 right-3 md:bottom-4 inline-flex items-center gap-1.5 rounded-full border border-[var(--highlight)]/50 bg-[var(--surface-panel)]/95 px-3 py-1.5 text-xs font-bold text-slate-100 shadow-xl ${
            tutorSidebarOpen ? "md:right-4 xl:right-[360px]" : "md:right-4"
          }`}
        >
          <Sparkles className="h-3.5 w-3.5 text-[var(--highlight)]" />
          <span>Makima VRM</span>
        </button>
      </div>
    );
  }

  return (
    <div className="no-print pointer-events-none fixed inset-0 z-40">
      <div
        data-testid="makima-custom-vrm-viewport"
        className={`pointer-events-auto fixed bottom-20 right-3 md:bottom-3.5 flex w-[150px] sm:w-[184px] flex-col items-center ${
          tutorSidebarOpen ? "md:right-3.5 xl:right-[360px]" : "md:right-3.5"
        }`}
      >
        <div
          ref={canvasHostRef}
          onClick={() => void triggerReaction("touch", {}, { force: true })}
          title={customVrmName ?? "Model VRM Kustom"}
          className="h-[224px] w-full cursor-pointer"
        />
        <div className="mt-1 flex items-center gap-1 rounded-full border border-[var(--highlight)]/40 bg-[var(--surface-panel)]/95 px-2 py-1 shadow-xl backdrop-blur-md">
          <button
            type="button"
            onClick={() => {
              playTick();
              setChatOpen(!chatOpen);
            }}
            className="inline-flex items-center gap-1 rounded-full bg-[var(--accent-bg)] px-2 py-0.5 text-[10px] font-extrabold text-white"
          >
            <MessageSquare className="h-2.5 w-2.5" />
            <span>Ngobrol</span>
          </button>
          <button
            type="button"
            onClick={() => {
              playTick();
              toggleMute();
            }}
            aria-label="Toggle suara Makima"
            className="rounded-full p-1 text-[var(--highlight)]"
          >
            {voiceSource === "mute" ? (
              <VolumeX className="h-3 w-3 text-slate-400" />
            ) : (
              <Volume2 className="h-3 w-3" />
            )}
          </button>
          <button
            type="button"
            onClick={() => {
              playTick();
              setMinimized(true);
            }}
            aria-label="Kecilkan Makima"
            className="rounded-full p-1 text-slate-400"
          >
            <Minimize2 className="h-3 w-3" />
          </button>
        </div>
      </div>
    </div>
  );
}
