import {
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  Camera,
  Crosshair,
  Eye,
  Ghost,
  Grid2x2,
  HelpCircle,
  Laptop,
  Moon,
  RotateCcw,
  ScanLine,
  Terminal,
  X,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type {
  AgentRuntimeState,
  AgentWorkLogEntry,
  CctvCameraPreset,
} from '../../../shared/types';
import type { UiTranslations } from '../i18n';
import { OfficeScene3D } from '../three/OfficeScene3D';

interface CctvMonitorPanelProps {
  cameras: CctvCameraPreset[];
  agents: AgentRuntimeState[];
  liveLogs: AgentWorkLogEntry[];
  simTimeIso: string;
  selectedAgentId: string | null;
  laptopFocusNonce: number;
  t: UiTranslations;
  onSelectAgent: (id: string | null) => void;
}

type VisionFilter = 'rgb' | 'night' | 'thermal';

export function CctvMonitorPanel({
  cameras,
  agents,
  liveLogs,
  simTimeIso,
  selectedAgentId,
  laptopFocusNonce,
  t,
  onSelectAgent,
}: CctvMonitorPanelProps) {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const sceneRef = useRef<OfficeScene3D | null>(null);

  const [activeCamId, setActiveCamId] = useState<string>('cam-01');
  const [quadMode, setQuadMode] = useState(false);
  const [ghostMode, setGhostMode] = useState(false);
  const [ghostZone, setGhostZone] = useState<string>('CENTRAL CORRIDOR');
  const [visionFilter, setVisionFilter] = useState<VisionFilter>('rgb');
  const [scanlines, setScanlines] = useState(true);
  const [showLiveLogs, setShowLiveLogs] = useState(true);
  const [followTarget, setFollowTarget] = useState(false);
  const [showHelpModal, setShowHelpModal] = useState(false);

  useEffect(() => {
    if (!mountRef.current) return;
    const engine = new OfficeScene3D(mountRef.current, {
      onSelectAgent: (id) => onSelectAgent(id),
      onSelectCamera: (camId) => {
        setActiveCamId(camId);
        setQuadMode(false);
        setGhostMode(false);
        setFollowTarget(false);
      },
      onGhostZoneChange: (zone) => setGhostZone(zone),
    });
    sceneRef.current = engine;
    return () => {
      engine.dispose();
      sceneRef.current = null;
    };
  }, [onSelectAgent]);

  useEffect(() => {
    sceneRef.current?.syncAgents(agents);
  }, [agents]);

  useEffect(() => {
    sceneRef.current?.setSelectedAgent(selectedAgentId);
    if (!selectedAgentId) {
      setFollowTarget(false);
      sceneRef.current?.setFollowSelected(false);
    }
  }, [selectedAgentId]);

  useEffect(() => {
    if (laptopFocusNonce > 0 && selectedAgentId) {
      setQuadMode(false);
      setFollowTarget(false);
      sceneRef.current?.focusAgentLaptop(selectedAgentId);
    }
  }, [laptopFocusNonce, selectedAgentId]);

  const handleSelectCamera = (preset: CctvCameraPreset) => {
    setActiveCamId(preset.id);
    setQuadMode(false);
    setGhostMode(false);
    setFollowTarget(false);
    sceneRef.current?.setCameraPreset(preset);
  };

  const handleToggleQuad = () => {
    const next = !quadMode;
    setQuadMode(next);
    if (next) {
      setFollowTarget(false);
      setGhostMode(false);
    }
    sceneRef.current?.setQuadMode(next);
  };

  const handleToggleGhostMode = () => {
    const next = !ghostMode;
    setGhostMode(next);
    if (next) {
      setQuadMode(false);
      setFollowTarget(false);
    }
    sceneRef.current?.setGhostMode(next);
  };

  const handleToggleFollow = () => {
    if (!selectedAgentId) return;
    const next = !followTarget;
    setFollowTarget(next);
    if (next && quadMode) {
      setQuadMode(false);
      sceneRef.current?.setQuadMode(false);
    }
    sceneRef.current?.setFollowSelected(next);
  };

  const handleResetCam = () => {
    const current = cameras.find((c) => c.id === activeCamId) ?? cameras[0];
    if (current) handleSelectCamera(current);
  };

  const activePreset = cameras.find((c) => c.id === activeCamId) ?? cameras[0];
  const walkingCount = agents.filter((a) => a.activity === 'walking').length;
  const workingCount = agents.filter(
    (a) => a.activity === 'working' || a.activity === 'reviewing' || a.activity === 'deploying'
  ).length;
  const meetingCount = agents.filter((a) => a.activity === 'meeting').length;
  const selectedAgent = agents.find((a) => a.id === selectedAgentId);

  const formattedClock = simTimeIso.replace('T', ' ').slice(0, 19);

  return (
    <div className="relative flex-1 overflow-hidden bg-slate-950 select-none">
      {/* 3D WebGL Canvas Mount */}
      <div
        ref={mountRef}
        className={`h-full w-full ${
          visionFilter === 'night'
            ? 'cctv-night-vision'
            : visionFilter === 'thermal'
              ? 'cctv-thermal'
              : ''
        }`}
      />

      {/* CRT Scanline + Vignette Security Overlay */}
      {scanlines && (
        <div className="cctv-scanlines cctv-vignette pointer-events-none absolute inset-0 z-10" />
      )}

      {/* Quad-Cam 2x2 Matrix Grid Dividers & Corner Labels */}
      {quadMode && (
        <div className="pointer-events-none absolute inset-0 z-20 grid grid-cols-2 grid-rows-2">
          {cameras.slice(1, 5).map((cam) => (
            <div
              key={cam.id}
              className="relative border border-cyan-500/35 p-3"
            >
              <div className="inline-flex items-center gap-1.5 rounded bg-slate-950/80 px-2 py-0.5 font-mono text-[11px] font-semibold text-cyan-300 border border-cyan-500/30">
                <span className="h-2 w-2 rounded-full bg-red-500 animate-pulse" />
                {cam.code} // {cam.label}
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Top-Left CCTV Telemetry Overlay */}
      <div className="pointer-events-none absolute left-2.5 top-2.5 z-30 flex flex-col gap-1">
        <div className="flex items-center gap-1.5 rounded-xl border border-white/10 bg-slate-950/75 px-2 py-1 backdrop-blur-xl shadow-lg">
          <span className="inline-flex items-center gap-1 font-mono text-[10px] font-bold text-red-400">
            <span className="h-2 w-2 rounded-full bg-red-500 animate-pulse" />
            REC
          </span>
          <span className="text-white/15">|</span>
          <span className="max-w-[110px] sm:max-w-[145px] xl:max-w-none truncate font-mono text-[10px] font-semibold text-cyan-300">
            {ghostMode
              ? ghostZone === 'CENTRAL CORRIDOR'
                ? t.ghostCorridorLabel
                : ghostZone
              : quadMode
                ? 'QUAD 2x2'
                : activePreset?.code ?? 'CAM-01'}
          </span>
          {!ghostMode && !quadMode && activePreset?.label && (
            <span className="hidden xl:inline font-mono text-[10px] text-cyan-300/80">
              // {activePreset.label}
            </span>
          )}
          <span className="hidden xl:inline text-white/15">|</span>
          <span className="hidden xl:inline font-mono text-[11px] text-slate-300">
            {formattedClock} UTC
          </span>
        </div>

        <div className="hidden lg:flex flex-wrap items-center gap-1 font-mono text-[10px]">
          <span className="rounded-lg bg-slate-950/70 border border-white/10 px-1.5 py-0.5 text-sky-300 backdrop-blur-md">
            {t.walkingLabel} {walkingCount}
          </span>
          <span className="rounded-lg bg-slate-950/70 border border-white/10 px-1.5 py-0.5 text-emerald-300 backdrop-blur-md">
            {t.activeWorkLabel} {workingCount}
          </span>
          <span className="rounded-lg bg-slate-950/70 border border-white/10 px-1.5 py-0.5 text-amber-300 backdrop-blur-md">
            {t.meetingLabel} {meetingCount}
          </span>
          {selectedAgent && (
            <span className="rounded-lg bg-cyan-950/85 border border-cyan-400/40 px-1.5 py-0.5 text-cyan-200 backdrop-blur-md">
              {t.lockedLabel} {selectedAgent.title}
            </span>
          )}
        </div>
      </div>

      {/* Top-Right Apple Control Center Capsule */}
      <div className="absolute right-2.5 top-2.5 z-30 flex max-w-[calc(100%-145px)] items-center gap-0.5 overflow-x-auto rounded-2xl border border-white/10 bg-slate-950/75 p-1 shadow-xl backdrop-blur-xl">
        <button
          onClick={handleToggleGhostMode}
          className={`inline-flex shrink-0 items-center gap-1 rounded-xl px-1.5 xl:px-2 py-1 text-[11px] font-semibold transition active:scale-95 cursor-pointer ${
            ghostMode
              ? 'bg-cyan-400 text-slate-950 shadow-sm shadow-cyan-400/40'
              : 'text-cyan-300 hover:bg-white/10'
          }`}
          title={t.ghostControlsHint}
        >
          <Ghost className="h-3.5 w-3.5" />
          <span className="hidden xl:inline">
            {ghostMode ? t.ghostModeActive : t.ghostModeBtn}
          </span>
        </button>

        <button
          onClick={handleToggleQuad}
          className={`inline-flex shrink-0 items-center gap-1 rounded-xl px-1.5 xl:px-2 py-1 text-[11px] font-medium transition active:scale-95 cursor-pointer ${
            quadMode
              ? 'bg-cyan-500/25 text-cyan-200'
              : 'text-slate-300 hover:bg-white/10'
          }`}
          title="Toggle 2x2 Quad CCTV Matrix"
        >
          <Grid2x2 className="h-3.5 w-3.5" />
          <span className="hidden xl:inline">{t.quadBtn}</span>
        </button>

        {selectedAgentId && (
          <>
            <button
              onClick={() => {
                setQuadMode(false);
                setFollowTarget(false);
                sceneRef.current?.focusAgentLaptop(selectedAgentId);
              }}
              className="inline-flex shrink-0 items-center gap-1 rounded-xl bg-cyan-500/15 px-1.5 xl:px-2 py-1 text-[11px] font-medium text-cyan-200 transition hover:bg-cyan-500/25 active:scale-95 cursor-pointer"
              title={t.focusLaptop3dBtn}
            >
              <Laptop className="h-3.5 w-3.5" />
              <span className="hidden xl:inline">{t.focusLaptop3dBtn}</span>
            </button>
            <button
              onClick={handleToggleFollow}
              className={`inline-flex shrink-0 items-center gap-1 rounded-xl px-1.5 xl:px-2 py-1 text-[11px] font-medium transition active:scale-95 cursor-pointer ${
                followTarget
                  ? 'bg-amber-500/25 text-amber-200'
                  : 'text-slate-300 hover:bg-white/10'
              }`}
              title="Auto-track selected employee on CCTV PTZ"
            >
              <Crosshair className="h-3.5 w-3.5" />
              <span className="hidden xl:inline">
                {followTarget ? t.ptzTracking : t.trackEmployee}
              </span>
            </button>
          </>
        )}

        <button
          onClick={() =>
            setVisionFilter((prev) =>
              prev === 'rgb' ? 'night' : prev === 'night' ? 'thermal' : 'rgb'
            )
          }
          className={`inline-flex shrink-0 items-center gap-1 rounded-xl px-1.5 xl:px-2 py-1 text-[11px] font-medium transition active:scale-95 cursor-pointer ${
            visionFilter !== 'rgb'
              ? 'bg-emerald-500/25 text-emerald-200'
              : 'text-slate-300 hover:bg-white/10'
          }`}
          title="Cycle CCTV Vision Mode (RGB / IR Night / Thermal)"
        >
          {visionFilter === 'night' ? (
            <Moon className="h-3.5 w-3.5" />
          ) : (
            <Eye className="h-3.5 w-3.5" />
          )}
          <span className="hidden xl:inline">
            {visionFilter === 'rgb'
              ? t.rgbMode
              : visionFilter === 'night'
                ? t.nightMode
                : t.contrastMode}
          </span>
        </button>

        <button
          onClick={() => setScanlines((s) => !s)}
          className={`inline-flex shrink-0 items-center gap-1 rounded-xl px-1.5 xl:px-2 py-1 text-[11px] font-medium transition active:scale-95 cursor-pointer ${
            scanlines
              ? 'bg-white/10 text-cyan-300'
              : 'text-slate-400 hover:bg-white/10'
          }`}
          title="Toggle CCTV CRT Scanlines"
        >
          <ScanLine className="h-3.5 w-3.5" />
          <span className="hidden xl:inline">{t.crtBtn}</span>
        </button>

        <button
          onClick={() => setShowLiveLogs((v) => !v)}
          className={`inline-flex shrink-0 items-center gap-1 rounded-xl px-1.5 xl:px-2 py-1 text-[11px] font-medium transition active:scale-95 cursor-pointer ${
            showLiveLogs
              ? 'bg-emerald-500/20 text-emerald-300'
              : 'text-slate-400 hover:bg-white/10'
          }`}
          title="Toggle Live Agent Work Stream Overlay"
        >
          <Terminal className="h-3.5 w-3.5" />
          <span className="hidden xl:inline">{t.logsToggleBtn}</span>
        </button>

        {!quadMode && !ghostMode && (
          <button
            onClick={handleResetCam}
            className="inline-flex shrink-0 items-center rounded-xl px-1.5 py-1 text-slate-300 hover:bg-white/10 transition active:scale-95 cursor-pointer"
            title="Reset PTZ camera angle"
          >
            <RotateCcw className="h-3.5 w-3.5" />
          </button>
        )}

        <div className="mx-0.5 h-3.5 w-px shrink-0 bg-white/10" />

        <button
          onClick={() => setShowHelpModal(true)}
          className="inline-flex shrink-0 items-center gap-1 rounded-xl px-1.5 xl:px-2 py-1 text-[11px] font-medium text-cyan-300 hover:bg-white/10 transition active:scale-95 cursor-pointer"
          title={t.helpBtn}
        >
          <HelpCircle className="h-3.5 w-3.5" />
          <span className="hidden xl:inline">{t.helpBtn}</span>
        </button>
      </div>

      {/* GTA-Style Ghost Observer Walk HUD */}
      {ghostMode && (
        <div className="pointer-events-auto absolute bottom-14 left-2.5 z-30 flex items-center gap-2.5 rounded-2xl border border-cyan-400/35 bg-slate-950/80 px-2.5 py-2 shadow-xl backdrop-blur-xl">
          <div className="grid grid-cols-3 gap-1">
            <div />
            <button
              type="button"
              onPointerDown={() =>
                sceneRef.current?.setGhostVirtualInput({ forward: true })
              }
              onPointerUp={() =>
                sceneRef.current?.setGhostVirtualInput({ forward: false })
              }
              onPointerLeave={() =>
                sceneRef.current?.setGhostVirtualInput({ forward: false })
              }
              className="flex h-7 w-7 items-center justify-center rounded-lg border border-cyan-400/35 bg-slate-900/90 text-cyan-300 hover:bg-cyan-500/20 active:bg-cyan-400 active:text-slate-950 cursor-pointer"
              title="W / Up"
            >
              <ArrowUp className="h-3.5 w-3.5" />
            </button>
            <div />
            <button
              type="button"
              onPointerDown={() =>
                sceneRef.current?.setGhostVirtualInput({ left: true })
              }
              onPointerUp={() =>
                sceneRef.current?.setGhostVirtualInput({ left: false })
              }
              onPointerLeave={() =>
                sceneRef.current?.setGhostVirtualInput({ left: false })
              }
              className="flex h-7 w-7 items-center justify-center rounded-lg border border-cyan-400/35 bg-slate-900/90 text-cyan-300 hover:bg-cyan-500/20 active:bg-cyan-400 active:text-slate-950 cursor-pointer"
              title="A / Left"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onPointerDown={() =>
                sceneRef.current?.setGhostVirtualInput({ backward: true })
              }
              onPointerUp={() =>
                sceneRef.current?.setGhostVirtualInput({ backward: false })
              }
              onPointerLeave={() =>
                sceneRef.current?.setGhostVirtualInput({ backward: false })
              }
              className="flex h-7 w-7 items-center justify-center rounded-lg border border-cyan-400/35 bg-slate-900/90 text-cyan-300 hover:bg-cyan-500/20 active:bg-cyan-400 active:text-slate-950 cursor-pointer"
              title="S / Down"
            >
              <ArrowDown className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onPointerDown={() =>
                sceneRef.current?.setGhostVirtualInput({ right: true })
              }
              onPointerUp={() =>
                sceneRef.current?.setGhostVirtualInput({ right: false })
              }
              onPointerLeave={() =>
                sceneRef.current?.setGhostVirtualInput({ right: false })
              }
              className="flex h-7 w-7 items-center justify-center rounded-lg border border-cyan-400/35 bg-slate-900/90 text-cyan-300 hover:bg-cyan-500/20 active:bg-cyan-400 active:text-slate-950 cursor-pointer"
              title="D / Right"
            >
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </div>
          <div className="space-y-1">
            <div className="flex items-center gap-1.5 font-mono text-[11px] font-bold text-cyan-300">
              <Ghost className="h-3.5 w-3.5" />
              {ghostZone === 'CENTRAL CORRIDOR' ? t.ghostCorridorLabel : ghostZone}
            </div>
            <button
              type="button"
              onClick={() => setShowHelpModal(true)}
              className="inline-flex items-center gap-1 rounded-lg border border-white/10 bg-white/[0.06] px-2 py-0.5 text-[10px] text-slate-300 hover:text-cyan-300 cursor-pointer"
            >
              <HelpCircle className="h-3 w-3" />
              WASD / Shift · {t.helpBtn}
            </button>
          </div>
        </div>
      )}

      {/* Real-Time On-Screen Agent Work Logs Overlay */}
      {showLiveLogs && liveLogs.length > 0 && (
        <div className="pointer-events-auto absolute bottom-14 right-2.5 z-30 hidden md:flex w-[300px] lg:w-[350px] flex-col rounded-2xl border border-white/10 bg-slate-950/75 p-2.5 shadow-2xl backdrop-blur-xl">
          <div className="mb-1.5 flex items-center justify-between border-b border-slate-800 pb-1">
            <span className="inline-flex items-center gap-1.5 font-mono text-[10px] font-bold tracking-wider text-emerald-300">
              <span className="h-1.5 w-1.5 rounded-full bg-emerald-400 animate-pulse" />
              {t.liveStreamTitle}
            </span>
            <span className="font-mono text-[10px] text-slate-500">
              {liveLogs.length}
            </span>
          </div>
          <div className="max-h-28 space-y-1 overflow-y-auto pr-1 font-mono text-[10px]">
            {liveLogs
              .slice(-6)
              .reverse()
              .map((entry) => {
                const ag = agents.find((a) => a.id === entry.agentId);
                return (
                  <button
                    key={entry.id}
                    type="button"
                    onClick={() => onSelectAgent(entry.agentId)}
                    className={`flex w-full items-start gap-1.5 rounded px-1.5 py-0.5 text-left transition cursor-pointer hover:bg-slate-800/80 ${
                      selectedAgentId === entry.agentId
                        ? 'bg-cyan-950/70 text-cyan-200'
                        : 'text-slate-300'
                    }`}
                  >
                    <span className="shrink-0 text-slate-500">
                      {new Date(entry.timestamp).toLocaleTimeString([], {
                        hour12: false,
                        hour: '2-digit',
                        minute: '2-digit',
                        second: '2-digit',
                      })}
                    </span>
                    <span
                      className="shrink-0 font-bold"
                      style={{ color: ag?.accentColor ?? '#38bdf8' }}
                    >
                      {ag?.title ?? entry.agentId}
                    </span>
                    <span className="truncate text-slate-200">
                      {entry.message}
                    </span>
                  </button>
                );
              })}
          </div>
        </div>
      )}

      {/* Bottom Apple-Style Frosted Camera Dock */}
      <div className="absolute bottom-2.5 left-2.5 right-2.5 z-30 flex items-center justify-start gap-2">
        <div className="flex max-w-full flex-nowrap items-center gap-1 overflow-x-auto rounded-2xl border border-white/10 bg-slate-950/75 p-1 shadow-2xl backdrop-blur-xl">
          {cameras.map((cam) => {
            const active = !quadMode && !ghostMode && activeCamId === cam.id;
            return (
              <button
                key={cam.id}
                onClick={() => handleSelectCamera(cam)}
                className={`inline-flex shrink-0 items-center gap-1 rounded-xl px-2.5 py-1 font-mono text-[10px] sm:text-[11px] font-medium transition active:scale-95 cursor-pointer ${
                  active
                    ? 'bg-cyan-400 text-slate-950 font-bold shadow-sm shadow-cyan-400/40'
                    : 'text-slate-300 hover:bg-white/10'
                }`}
              >
                <Camera className="h-3 w-3" />
                {cam.code}
                <span className="hidden lg:inline opacity-80">· {cam.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Navigation & Controls Help Popup Modal */}
      {showHelpModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm"
          onClick={() => setShowHelpModal(false)}
        >
          <div
            className="w-full max-w-md rounded-2xl border border-white/15 bg-slate-950/95 p-5 shadow-2xl backdrop-blur-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-white/10 pb-3">
              <div className="flex items-center gap-2">
                <HelpCircle className="h-4 w-4 text-cyan-400" />
                <h2 className="text-sm font-bold text-white">{t.helpModalTitle}</h2>
              </div>
              <button
                type="button"
                onClick={() => setShowHelpModal(false)}
                className="rounded-lg p-1 text-slate-400 hover:bg-white/10 hover:text-white cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="mt-4 space-y-4 text-xs">
              <div className="rounded-xl border border-white/10 bg-white/[0.04] p-3.5 space-y-2">
                <div className="flex items-center gap-1.5 font-semibold text-cyan-300">
                  <Camera className="h-3.5 w-3.5" />
                  {t.helpCctvSection}
                </div>
                <ul className="space-y-1.5 text-[11px] text-slate-300 list-disc pl-4 leading-relaxed">
                  <li>{t.helpDragPan}</li>
                  <li>{t.helpScrollZoom}</li>
                  <li>{t.helpClickAgent}</li>
                  <li>{t.helpQuadMode}</li>
                </ul>
              </div>

              <div className="rounded-xl border border-cyan-500/25 bg-cyan-950/20 p-3.5 space-y-2">
                <div className="flex items-center gap-1.5 font-semibold text-cyan-300">
                  <Ghost className="h-3.5 w-3.5" />
                  {t.helpGhostSection}
                </div>
                <ul className="space-y-1.5 text-[11px] text-slate-300 list-disc pl-4 leading-relaxed">
                  <li>{t.helpGhostWalk}</li>
                  <li>{t.helpGhostSprint}</li>
                  <li>{t.helpGhostLook}</li>
                  <li>{t.helpGhostExit}</li>
                </ul>
              </div>
            </div>

            <div className="mt-4 flex justify-end">
              <button
                type="button"
                onClick={() => setShowHelpModal(false)}
                className="rounded-xl bg-cyan-400 px-4 py-1.5 text-xs font-bold text-slate-950 hover:bg-cyan-300 transition cursor-pointer"
              >
                {t.helpCloseBtn}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
