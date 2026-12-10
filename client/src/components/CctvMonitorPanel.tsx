import {
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  Gamepad2,
  Building2,
  Camera,
  Check,
  ChevronsUp,
  Clock,
  Crosshair,
  Eye,
  Ghost,
  Grid2x2,
  HelpCircle,
  Laptop,
  Moon,
  ScanLine,
  SlidersHorizontal,
  Sparkles,
  Sun,
  Sunset,
  Terminal,
  X,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { formatAgentLabel } from '../../../shared/roster';
import { Office2DView } from './Office2DView';
import type {
  AgentRuntimeState,
  AgentWorkLogEntry,
  CctvCameraPreset,
} from '../../../shared/types';
import type { UiTranslations } from '../i18n';
import type {
  AtmosphereMode,
  EmployeeFollowMode,
  GhostCameraMode,
  OfficeScene3D,
  RoofMode,
} from '../three/OfficeScene3D';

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

function readableLogMessage(message: string): string {
  const trimmed = message.trim();
  if (!trimmed.startsWith('{')) return message;
  try {
    const parsed = JSON.parse(trimmed) as {
      type?: unknown;
      text?: unknown;
      part?: {
        type?: unknown;
        text?: unknown;
        tool?: unknown;
        toolName?: unknown;
        state?: { status?: unknown; input?: unknown };
      };
    };
    const part = parsed?.part;
    if (part?.type === 'text' && typeof part.text === 'string' && part.text.trim()) {
      return part.text;
    }
    if (
      part &&
      (typeof part.tool === 'string' ||
        typeof part.toolName === 'string' ||
        parsed.type === 'tool_use')
    ) {
      const toolRaw = part.tool ?? part.toolName;
      const tool = typeof toolRaw === 'string' ? toolRaw : 'tool';
      const input = ((part.state?.input ?? {}) as Record<string, unknown>);
      const detailRaw =
        input.command ??
        input.filePath ??
        input.file_path ??
        input.pattern ??
        input.url ??
        input.path;
      const detail =
        typeof detailRaw === 'string' ? (detailRaw.split('\n')[0] ?? '').slice(0, 48) : '';
      const status = typeof part.state?.status === 'string' ? part.state.status : '';
      return [detail ? `${tool}: ${detail}` : tool, status].filter(Boolean).join(' · ');
    }
    if (typeof parsed?.text === 'string' && parsed.text.trim()) return parsed.text;
  } catch { /* not JSON */ }
  return '';
}

type RenderMode = '3d' | '2d';

function detectDefaultRenderMode(): RenderMode {
  try {
    const nav = navigator as Navigator & { deviceMemory?: number };
    const smallCoarse =
      window.matchMedia('(max-width: 640px)').matches &&
      window.matchMedia('(pointer: coarse)').matches;
    const lowMemory = (nav.deviceMemory ?? 8) <= 2;
    const lowCpu = (nav.hardwareConcurrency ?? 8) <= 2;
    return smallCoarse || lowMemory || lowCpu ? '2d' : '3d';
  } catch {
    return '3d';
  }
}

const KEYCAP =
  'flex h-11 w-11 flex-col items-center justify-center gap-0.5 rounded-lg border border-b-[3px] border-slate-600 bg-slate-800 font-mono text-[11px] font-bold text-slate-100 shadow-[0_2px_0_rgba(0,0,0,0.5)] transition';

function KeyCap({ label, sub }: { label: string; sub?: React.ReactNode }) {
  return (
    <span className="pointer-events-none flex flex-col items-center leading-tight">
      <span>{label}</span>
      {sub}
    </span>
  );
}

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
  const latestAgentsRef = useRef<AgentRuntimeState[]>(agents);
  latestAgentsRef.current = agents;

  const [sceneReady, setSceneReady] = useState(false);
  const [activeCamId, setActiveCamId] = useState<string>('cam-01');
  const [quadMode, setQuadMode] = useState(false);
  const [ghostMode, setGhostMode] = useState(false);
  const [ghostCamMode, setGhostCamMode] = useState<GhostCameraMode>('chase');
  const [ghostFloor, setGhostFloor] = useState<number>(1);
  const [ghostRiding, setGhostRiding] = useState<boolean>(false);
  const [ghostZone, setGhostZone] = useState<string>('CENTRAL CORRIDOR');
  const [visionFilter, setVisionFilter] = useState<VisionFilter>('rgb');
  const [scanlines, setScanlines] = useState(false);
  const [hdMode, setHdMode] = useState(false);
  const [roofMode, setRoofMode] = useState<RoofMode>('full');
  const [atmosMode, setAtmosMode] = useState<AtmosphereMode>('night');
  const [audioOn, setAudioOn] = useState(false);
  const [logsMenuOpen, setLogsMenuOpen] = useState(false);
  const [controlsOpen, setControlsOpen] = useState(false);
  const [followMode, setFollowMode] = useState<EmployeeFollowMode>('off');
  const [showHelpModal, setShowHelpModal] = useState(false);
  const [ghostPadOpen, setGhostPadOpen] = useState(false);
  const [cameraMenuOpen, setCameraMenuOpen] = useState(false);
  const [renderMode, setRenderMode] = useState<RenderMode>(() => {
    try {
      const saved = localStorage.getItem('avc_render_mode');
      if (saved === '2d' || saved === '3d') return saved;
    } catch { /* storage unavailable */ }
    return detectDefaultRenderMode();
  });
  const applyRenderMode = (mode: RenderMode) => {
    setRenderMode(mode);
    try {
      localStorage.setItem('avc_render_mode', mode);
    } catch { /* ignore */ }
    if (mode === '2d') {
      setQuadMode(false);
      setGhostMode(false);
      setFollowMode('off');
    }
  };
  const [fpsCap, setFpsCap] = useState<number>(() => {
    try {
      const saved = Number(localStorage.getItem('avc_fps_cap') ?? 0);
      return saved === 15 || saved === 30 ? saved : 0;
    } catch {
      return 0;
    }
  });
  const applyFpsCap = (fps: number) => {
    setFpsCap(fps);
    try {
      localStorage.setItem('avc_fps_cap', String(fps));
    } catch { /* ignore */ }
    sceneRef.current?.setFrameRateCap(fps);
  };

  useEffect(() => {
    if (!cameraMenuOpen && !logsMenuOpen && !controlsOpen && !ghostPadOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setCameraMenuOpen(false);
        setLogsMenuOpen(false);
        setControlsOpen(false);
        setGhostPadOpen(false);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [cameraMenuOpen, logsMenuOpen, controlsOpen, ghostPadOpen]);

  useEffect(() => {
    if (renderMode !== '3d' || !mountRef.current) return;
    setSceneReady(false);
    let disposed = false;
    let engine: OfficeScene3D | null = null;

    void import('../three/OfficeScene3D').then(({ OfficeScene3D: SceneClass }) => {
      if (disposed || !mountRef.current) return;
      engine = new SceneClass(mountRef.current, {
        onSelectAgent: (id) => onSelectAgent(id),
        onSelectCamera: (camId) => {
          setActiveCamId(camId);
          setQuadMode(false);
          setGhostMode(false);
          setFollowMode('off');
        },
        onGhostZoneChange: (zone) => setGhostZone(zone),
        onGhostFloorLevelChange: (floorNumber, riding) => {
          setGhostFloor(floorNumber);
          setGhostRiding(riding);
        },
      });
      sceneRef.current = engine;
      engine.setFrameRateCap(fpsCap);
      engine.syncAgents(latestAgentsRef.current);
      setSceneReady(true);
    });

    return () => {
      disposed = true;
      engine?.dispose();
      sceneRef.current = null;
    };
  }, [onSelectAgent, renderMode]);

  useEffect(() => {
    sceneRef.current?.setFrameRateCap(fpsCap);
  }, [fpsCap]);

  useEffect(() => {
    sceneRef.current?.syncAgents(agents);
  }, [agents]);

  useEffect(() => {
    sceneRef.current?.syncSimTime(simTimeIso);
  }, [simTimeIso]);

  useEffect(() => {
    sceneRef.current?.setSelectedAgent(selectedAgentId);
    if (!selectedAgentId) {
      setFollowMode('off');
      sceneRef.current?.setFollowMode('off');
    }
  }, [selectedAgentId]);

  useEffect(() => {
    if (laptopFocusNonce > 0 && selectedAgentId) {
      setQuadMode(false);
      setFollowMode('off');
      sceneRef.current?.focusAgentLaptop(selectedAgentId);
    }
  }, [laptopFocusNonce, selectedAgentId]);

  const handleSelectCamera = (preset: CctvCameraPreset) => {
    setActiveCamId(preset.id);
    setQuadMode(false);
    setGhostMode(false);
    setFollowMode('off');
    sceneRef.current?.setCameraPreset(preset);
  };

  const handleToggleQuad = () => {
    const next = !quadMode;
    setQuadMode(next);
    if (next) {
      setFollowMode('off');
      setGhostMode(false);
    }
    sceneRef.current?.setQuadMode(next);
  };

  const handleToggleGhostMode = () => {
    const next = !ghostMode;
    setGhostMode(next);
    setGhostPadOpen(next);
    if (next) {
      setQuadMode(false);
      setFollowMode('off');
    }
    sceneRef.current?.setGhostMode(next);
  };

  const handleSelectGhostCamMode = (mode: GhostCameraMode) => {
    setGhostCamMode(mode);
    sceneRef.current?.setGhostCameraMode(mode);
  };

  const handleCycleFollowMode = () => {
    if (!selectedAgentId) return;
    const order: EmployeeFollowMode[] = ['off', 'chase', 'first_person', 'ptz'];
    const next = order[(order.indexOf(followMode) + 1) % order.length];
    setFollowMode(next);
    if (next !== 'off') {
      setQuadMode(false);
      setGhostMode(false);
      sceneRef.current?.setQuadMode(false);
    }
    sceneRef.current?.setFollowMode(next);
  };

  const handleToggleHd = () => {
    const next = !hdMode;
    setHdMode(next);
    sceneRef.current?.setHdMode(next);
  };

  const handleCycleRoofMode = () => {
    const order: RoofMode[] = ['full', 'glass', 'open'];
    const next = order[(order.indexOf(roofMode) + 1) % order.length];
    setRoofMode(next);
    sceneRef.current?.setRoofMode(next);
  };

  const handleCycleAtmosMode = () => {
    const order: AtmosphereMode[] = ['night', 'sunset', 'day', 'auto'];
    const next = order[(order.indexOf(atmosMode) + 1) % order.length];
    setAtmosMode(next);
    sceneRef.current?.setAtmosphereMode(next);
  };

  const handleToggleAudio = () => {
    const next = !audioOn;
    setAudioOn(next);
    sceneRef.current?.setAudioEnabled(next);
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
      {/* 3D WebGL Canvas Mount / 2D floor-plan fallback */}
      {renderMode === '2d' ? (
        <Office2DView
          agents={agents}
          selectedAgentId={selectedAgentId}
          activeZone={activePreset?.zone ?? null}
          onSelectAgent={onSelectAgent}
        />
      ) : (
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
      )}
      {renderMode === '3d' && !sceneReady && (
        <div className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center bg-slate-950/90 font-mono text-xs text-cyan-300">
          Initializing 3D WebGL Office Scene...
        </div>
      )}

      {/* CRT Scanline + Vignette Security Overlay */}
      {renderMode === '3d' && scanlines && (
        <div className="cctv-scanlines cctv-vignette pointer-events-none absolute inset-0 z-10" />
      )}

      {/* Quad-Cam 2x2 Matrix Grid Dividers & Corner Labels */}
      {renderMode === '3d' && quadMode && (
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
      <div className="pointer-events-none absolute left-2.5 top-2.5 z-30 flex max-w-[calc(100%-4rem)] flex-col gap-1">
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
            <span className="inline font-mono text-[10px] text-cyan-300/80">
              // {activePreset.label}
            </span>
          )}
          <span className="inline text-white/15">|</span>
          <span className="inline font-mono text-[11px] text-slate-300">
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
              {t.lockedLabel} {formatAgentLabel(selectedAgent)}
            </span>
          )}
        </div>
      </div>

      {/* Floating scene-controls button + expandable popup panel (default collapsed) */}
      <button
        type="button"
        onClick={() => {
          setControlsOpen((v) => !v);
          setCameraMenuOpen(false);
          setLogsMenuOpen(false);
        }}
        title={t.settingsBtn}
        aria-expanded={controlsOpen}
        className={`absolute right-0 top-1/2 z-30 flex -translate-y-1/2 cursor-pointer flex-col items-center justify-center gap-1.5 rounded-l-xl border border-r-0 px-1.5 py-3 shadow-2xl backdrop-blur-xl transition ${
          controlsOpen
            ? 'border-cyan-400/50 bg-cyan-400 text-slate-950 shadow-cyan-400/30'
            : 'border-white/15 bg-slate-950/75 text-cyan-200 hover:bg-white/10'
        }`}
      >
        <SlidersHorizontal className="h-4 w-4 shrink-0" />
        <span className="[writing-mode:vertical-rl] whitespace-nowrap font-mono text-[9px] font-bold uppercase leading-none tracking-widest">
          {t.settingsBtn}
        </span>
      </button>
      {controlsOpen && (
      <div className="absolute right-11 top-1/2 z-30 flex max-h-[calc(100dvh-3rem)] w-80 max-w-[calc(100%-3.25rem)] -translate-y-1/2 flex-col gap-1 overflow-y-auto rounded-2xl border border-white/10 bg-slate-950/90 p-1.5 shadow-2xl backdrop-blur-xl">
        <div className="flex gap-1 rounded-lg border border-white/10 bg-white/[0.04] p-0.5 text-[10px] font-bold">
          {(['3d', '2d'] as const).map((mode) => (
            <button
              key={mode}
              type="button"
              onClick={() => applyRenderMode(mode)}
              className={`flex-1 cursor-pointer rounded-md px-2 py-1 transition ${
                renderMode === mode
                  ? 'bg-cyan-400 text-slate-950'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              {mode.toUpperCase()}
            </button>
          ))}
        </div>
        <div className="flex items-center gap-1 rounded-lg border border-white/10 bg-white/[0.04] p-0.5 text-[10px] font-bold">
          <span className="px-1.5 font-mono text-slate-500">FPS</span>
          {(
            [
              { label: 'Auto', value: 0 },
              { label: '30', value: 30 },
              { label: '15', value: 15 },
            ] as const
          ).map((opt) => (
            <button
              key={opt.label}
              type="button"
              onClick={() => applyFpsCap(opt.value)}
              className={`flex-1 cursor-pointer rounded-md px-2 py-1 transition ${
                fpsCap === opt.value
                  ? 'bg-cyan-400 text-slate-950'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>
        <div className="grid grid-cols-2 gap-1">
        <button
          onClick={handleToggleGhostMode}
          className={`flex min-w-0 items-center gap-1.5 rounded-lg border border-white/10 bg-white/[0.04] px-2 py-1.5 text-left text-[10px] leading-none font-semibold transition active:scale-95 cursor-pointer ${
            ghostMode
              ? 'bg-cyan-400 text-slate-950 shadow-sm shadow-cyan-400/40'
              : 'text-cyan-300 hover:bg-white/10'
          }`}
          title={t.ghostControlsHint}
        >
          <Ghost className="h-3.5 w-3.5 shrink-0" />
          <span className="inline min-w-0 flex-1 whitespace-nowrap" title={ghostMode ? t.ghostModeActive : t.ghostModeBtn}>
            {ghostMode ? t.ghostModeActive : t.ghostModeBtn}
          </span>
        </button>

        <button
          onClick={handleToggleQuad}
          className={`flex min-w-0 items-center gap-1.5 rounded-lg border border-white/10 bg-white/[0.04] px-2 py-1.5 text-left text-[10px] leading-none font-medium transition active:scale-95 cursor-pointer ${
            quadMode
              ? 'bg-cyan-500/25 text-cyan-200'
              : 'text-slate-300 hover:bg-white/10'
          }`}
          title="Toggle 2x2 Quad CCTV Matrix"
        >
          <Grid2x2 className="h-3.5 w-3.5 shrink-0" />
          <span className="inline min-w-0 flex-1 whitespace-nowrap" title={t.quadBtn}>{t.quadBtn}</span>
        </button>

        {selectedAgentId && (
          <>
            <button
              onClick={() => {
                setQuadMode(false);
                setFollowMode('off');
                sceneRef.current?.focusAgentLaptop(selectedAgentId);
              }}
              className="flex min-w-0 items-center gap-1.5 rounded-lg border border-white/10 bg-white/[0.04] px-2 py-1.5 text-left text-[10px] leading-none font-medium text-cyan-200 transition hover:bg-white/10 active:scale-95 cursor-pointer"
              title={t.focusLaptop3dBtn}
            >
              <Laptop className="h-3.5 w-3.5 shrink-0" />
              <span className="inline min-w-0 flex-1 whitespace-nowrap" title={t.focusLaptop3dBtn}>{t.focusLaptop3dBtn}</span>
            </button>
            <button
              onClick={handleCycleFollowMode}
              className={`flex min-w-0 items-center gap-1.5 rounded-lg border border-white/10 bg-white/[0.04] px-2 py-1.5 text-left text-[10px] leading-none font-medium transition active:scale-95 cursor-pointer ${
                followMode !== 'off'
                  ? 'bg-amber-500/25 text-amber-200'
                  : 'text-slate-300 hover:bg-white/10'
              }`}
              title="Cycle Employee Follow Camera (Off / 3rd Follow / 1st POV / PTZ Lock)"
            >
              <Crosshair className="h-3.5 w-3.5 shrink-0" />
              <span
                className="inline min-w-0 flex-1 whitespace-nowrap"
                title={
                  followMode === 'chase'
                    ? t.followChase
                    : followMode === 'first_person'
                      ? t.followFirstPerson
                      : followMode === 'ptz'
                        ? t.ptzTracking
                        : t.trackEmployee
                }
              >
                {followMode === 'chase'
                  ? t.followChase
                  : followMode === 'first_person'
                    ? t.followFirstPerson
                    : followMode === 'ptz'
                      ? t.ptzTracking
                      : t.trackEmployee}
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
          className={`flex min-w-0 items-center gap-1.5 rounded-lg border border-white/10 bg-white/[0.04] px-2 py-1.5 text-left text-[10px] leading-none font-medium transition active:scale-95 cursor-pointer ${
            visionFilter !== 'rgb'
              ? 'bg-emerald-500/25 text-emerald-200'
              : 'text-slate-300 hover:bg-white/10'
          }`}
          title="Cycle CCTV Vision Mode (RGB / IR Night / Thermal)"
        >
          {visionFilter === 'night' ? (
            <Moon className="h-3.5 w-3.5 shrink-0" />
          ) : (
            <Eye className="h-3.5 w-3.5 shrink-0" />
          )}
          <span
            className="inline min-w-0 flex-1 whitespace-nowrap"
            title={
              visionFilter === 'rgb'
                ? t.rgbMode
                : visionFilter === 'night'
                  ? t.nightMode
                  : t.contrastMode
            }
          >
            {visionFilter === 'rgb'
              ? t.rgbMode
              : visionFilter === 'night'
                ? t.nightMode
                : t.contrastMode}
          </span>
        </button>

        <button
          onClick={handleCycleRoofMode}
          className={`flex min-w-0 items-center gap-1.5 rounded-lg border border-white/10 bg-white/[0.04] px-2 py-1.5 text-left text-[10px] leading-none font-semibold transition active:scale-95 cursor-pointer ${
            roofMode === 'full'
              ? 'bg-indigo-500/25 text-indigo-200'
              : roofMode === 'glass'
                ? 'bg-cyan-500/20 text-cyan-200'
                : 'text-slate-400 hover:bg-white/10'
          }`}
          title="Cycle Roof / Rooftop Mode (Full Rooftop / Glass Roof / Open Top)"
        >
          <Building2 className="h-3.5 w-3.5 shrink-0" />
          <span
            className="inline min-w-0 flex-1 whitespace-nowrap"
            title={
              roofMode === 'full'
                ? t.roofFullBtn
                : roofMode === 'glass'
                  ? t.roofGlassBtn
                  : t.roofOpenBtn
            }
          >
            {roofMode === 'full'
              ? t.roofFullBtn
              : roofMode === 'glass'
                ? t.roofGlassBtn
                : t.roofOpenBtn}
          </span>
        </button>

        <button
          onClick={handleCycleAtmosMode}
          className={`flex min-w-0 items-center gap-1.5 rounded-lg border border-white/10 bg-white/[0.04] px-2 py-1.5 text-left text-[10px] leading-none font-semibold transition active:scale-95 cursor-pointer ${
            atmosMode === 'day'
              ? 'bg-sky-400/25 text-sky-200'
              : atmosMode === 'sunset'
                ? 'bg-amber-500/25 text-amber-200'
                : atmosMode === 'auto'
                  ? 'bg-violet-500/25 text-violet-200'
                  : 'text-slate-300 hover:bg-white/10'
          }`}
          title="Cycle 4D Atmosphere (Night / Sunset / Day / 4D Auto UTC)"
        >
          {atmosMode === 'day' ? (
            <Sun className="h-3.5 w-3.5 shrink-0" />
          ) : atmosMode === 'sunset' ? (
            <Sunset className="h-3.5 w-3.5 shrink-0" />
          ) : atmosMode === 'auto' ? (
            <Clock className="h-3.5 w-3.5 shrink-0" />
          ) : (
            <Moon className="h-3.5 w-3.5 shrink-0" />
          )}
          <span
            className="inline min-w-0 flex-1 whitespace-nowrap"
            title={
              atmosMode === 'day'
                ? t.atmosDayBtn
                : atmosMode === 'sunset'
                  ? t.atmosSunsetBtn
                  : atmosMode === 'auto'
                    ? t.atmosAutoBtn
                    : t.atmosNightBtn
            }
          >
            {atmosMode === 'day'
              ? t.atmosDayBtn
              : atmosMode === 'sunset'
                ? t.atmosSunsetBtn
                : atmosMode === 'auto'
                  ? t.atmosAutoBtn
                  : t.atmosNightBtn}
          </span>
        </button>

        <button
          onClick={handleToggleAudio}
          className={`flex min-w-0 items-center gap-1.5 rounded-lg border border-white/10 bg-white/[0.04] px-2 py-1.5 text-left text-[10px] leading-none font-medium transition active:scale-95 cursor-pointer ${
            audioOn
              ? 'bg-emerald-500/25 text-emerald-200'
              : 'text-slate-400 hover:bg-white/10'
          }`}
          title="Toggle 3D Spatial Office Audio"
        >
          {audioOn ? <Volume2 className="h-3.5 w-3.5 shrink-0" /> : <VolumeX className="h-3.5 w-3.5 shrink-0" />}
          <span className="inline min-w-0 flex-1 whitespace-nowrap" title={t.audioBtn}>{t.audioBtn}</span>
        </button>

        <button
          onClick={handleToggleHd}
          className={`flex min-w-0 items-center gap-1.5 rounded-lg border border-white/10 bg-white/[0.04] px-2 py-1.5 text-left text-[10px] leading-none font-semibold transition active:scale-95 cursor-pointer ${
            hdMode
              ? 'bg-sky-500/25 text-sky-200'
              : 'text-slate-400 hover:bg-white/10'
          }`}
          title="Toggle HD 3D Rendering (MSAA + Bloom + IBL Reflections)"
        >
          <Sparkles className="h-3.5 w-3.5 shrink-0" />
          <span className="inline min-w-0 flex-1 whitespace-nowrap" title={t.hdBtn}>{t.hdBtn}</span>
        </button>

        <button
          onClick={() => setScanlines((s) => !s)}
          className={`flex min-w-0 items-center gap-1.5 rounded-lg border border-white/10 bg-white/[0.04] px-2 py-1.5 text-left text-[10px] leading-none font-medium transition active:scale-95 cursor-pointer ${
            scanlines
              ? 'bg-white/10 text-cyan-300'
              : 'text-slate-400 hover:bg-white/10'
          }`}
          title="Toggle CCTV CRT Scanlines"
        >
          <ScanLine className="h-3.5 w-3.5 shrink-0" />
          <span className="inline min-w-0 flex-1 whitespace-nowrap" title={t.crtBtn}>{t.crtBtn}</span>
        </button>

        <div className="col-span-full my-0.5 h-px w-full shrink-0 bg-white/10" />

        <button
          onClick={() => setShowHelpModal(true)}
          className="flex min-w-0 items-center gap-1.5 rounded-lg border border-white/10 bg-white/[0.04] px-2 py-1.5 text-left text-[10px] leading-none font-medium text-cyan-300 hover:bg-white/10 transition active:scale-95 cursor-pointer"
          title={t.helpBtn}
        >
          <HelpCircle className="h-3.5 w-3.5 shrink-0" />
          <span className="inline min-w-0 flex-1 whitespace-nowrap" title={t.helpBtn}>{t.helpBtn}</span>
        </button>
        </div>
      </div>
      )}

      <button
        type="button"
        onClick={() => setGhostPadOpen((v) => !v)}
        title={ghostMode ? t.helpGhostSection : t.ghostModeBtn}
        aria-expanded={ghostPadOpen}
        disabled={!ghostMode}
        className={`absolute bottom-2.5 left-2.5 z-30 inline-flex h-9 items-center gap-1.5 rounded-full border px-2.5 text-[11px] font-semibold shadow-2xl backdrop-blur-xl transition active:scale-95 ${
          ghostPadOpen
            ? 'border-cyan-400/50 bg-cyan-400 text-slate-950 shadow-cyan-400/30'
            : ghostMode
              ? 'cursor-pointer border-white/15 bg-slate-950/75 text-cyan-200 hover:bg-white/10'
              : 'cursor-not-allowed border-white/10 bg-slate-950/50 text-slate-600 opacity-60'
        }`}
      >
        <Gamepad2 className="h-4 w-4 shrink-0" />
        {t.ghostModeBtn}
      </button>

      {/* Floating work-logs popup (opens left of the FAB stack) */}
      {logsMenuOpen && (
        <div className="absolute bottom-16 right-16 z-30 flex max-h-[62dvh] w-[320px] max-w-[calc(100%-4.5rem)] flex-col overflow-hidden rounded-2xl border border-white/10 bg-slate-950/90 shadow-2xl backdrop-blur-xl">
          <div className="flex items-center justify-between border-b border-white/10 px-3 py-2">
            <span className="inline-flex items-center gap-1.5 font-mono text-[10px] font-bold uppercase tracking-wider text-emerald-300">
              <span className="h-1.5 w-1.5 rounded-full bg-emerald-400 animate-pulse" />
              {t.liveStreamTitle}
            </span>
            <span className="font-mono text-[10px] text-slate-500">
              {liveLogs.length}
            </span>
          </div>
          <div className="min-h-0 flex-1 space-y-1 overflow-y-auto p-1.5 font-mono text-[10px]">
            {liveLogs.filter((e) => readableLogMessage(e.message).trim()).length === 0 ? (
              <div className="px-2 py-3 text-center text-slate-500">—</div>
            ) : (
              liveLogs
                .slice(-30)
                .map((entry) => ({ ...entry, message: readableLogMessage(entry.message) }))
                .filter((entry) => entry.message.trim())
                .reverse()
                .map((entry) => {
                  const ag = agents.find((a) => a.id === entry.agentId);
                  return (
                    <button
                      key={entry.id}
                      type="button"
                      title={entry.message}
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
                        {ag ? formatAgentLabel(ag) : entry.agentId}
                      </span>
                      <span className="truncate text-slate-200">
                        {entry.message}
                      </span>
                    </button>
                  );
                })
            )}
          </div>
        </div>
      )}

      {/* Floating camera button + popup camera picker */}
      {(cameraMenuOpen || logsMenuOpen || controlsOpen || ghostPadOpen) && (
        <button
          type="button"
          aria-label="Close popup menu"
          onClick={() => {
            setCameraMenuOpen(false);
            setLogsMenuOpen(false);
            setControlsOpen(false);
            setGhostPadOpen(false);
          }}
          className="absolute inset-0 z-20 cursor-default"
        />
      )}
      {cameraMenuOpen && (
        <div className="absolute bottom-2.5 right-16 z-30 w-80 max-w-[calc(100%-4.5rem)] overflow-hidden rounded-2xl border border-white/10 bg-slate-950/90 shadow-2xl backdrop-blur-xl">
          <div className="border-b border-white/10 px-3 py-2 font-mono text-[10px] font-bold uppercase tracking-wider text-cyan-300">
            {t.cameraMenuTitle}
          </div>
          <div className="grid max-h-[50dvh] grid-cols-2 gap-1 overflow-y-auto p-1.5">
            {cameras.map((cam) => {
              const active = !quadMode && !ghostMode && activeCamId === cam.id;
              return (
                <button
                  key={cam.id}
                  type="button"
                  onClick={() => {
                    handleSelectCamera(cam);
                    setCameraMenuOpen(false);
                  }}
                  title={`${cam.code} · ${cam.label}`}
                  className={`flex min-w-0 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-lg border px-2 py-1.5 text-left text-[10px] leading-none transition ${
                    active
                      ? 'border-transparent bg-cyan-400 font-semibold text-slate-950'
                      : 'border-white/10 bg-white/[0.04] text-slate-300 hover:bg-white/10'
                  }`}
                >
                  <Camera className="h-3.5 w-3.5 shrink-0" />
                  <span className="shrink-0 font-mono font-bold">{cam.code}</span>
                  <span
                    className={`inline min-w-0 flex-1 truncate ${
                      active ? 'text-slate-800' : 'text-slate-400'
                    }`}
                  >
                    {cam.label}
                  </span>
                  {active && <Check className="h-3.5 w-3.5 shrink-0" />}
                </button>
              );
            })}
          </div>
        </div>
      )}
      <div className="absolute bottom-2.5 right-2.5 z-30 flex flex-col gap-2">
        <button
          type="button"
          onClick={() => {
            setLogsMenuOpen((v) => !v);
            setCameraMenuOpen(false);
            setControlsOpen(false);
          }}
          title={t.liveStreamTitle}
          aria-expanded={logsMenuOpen}
          className={`relative flex h-11 w-11 cursor-pointer flex-col items-center justify-center gap-0.5 rounded-2xl border shadow-2xl backdrop-blur-xl transition active:scale-95 ${
            logsMenuOpen
              ? 'border-emerald-400/50 bg-emerald-400 text-slate-950 shadow-emerald-400/30'
              : 'border-white/15 bg-slate-950/75 text-emerald-200 hover:bg-white/10'
          }`}
        >
          <Terminal className="h-4 w-4" />
          <span className="font-mono text-[8px] font-bold leading-none">LOGS</span>
          {liveLogs.length > 0 && (
            <span className="absolute -right-1 -top-1 flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-emerald-400 px-1 font-mono text-[9px] font-bold text-slate-950">
              {liveLogs.length > 99 ? '99+' : liveLogs.length}
            </span>
          )}
        </button>
        <button
          type="button"
          onClick={() => {
            setCameraMenuOpen((v) => !v);
            setLogsMenuOpen(false);
            setControlsOpen(false);
          }}
          title={t.cameraMenuTitle}
          aria-expanded={cameraMenuOpen}
          className={`flex h-11 w-11 cursor-pointer flex-col items-center justify-center gap-0.5 rounded-2xl border shadow-2xl backdrop-blur-xl transition active:scale-95 ${
            cameraMenuOpen || quadMode
              ? 'border-cyan-400/50 bg-cyan-400 text-slate-950 shadow-cyan-400/30'
              : 'border-white/15 bg-slate-950/75 text-cyan-200 hover:bg-white/10'
          }`}
        >
          {quadMode ? <Grid2x2 className="h-4 w-4" /> : <Camera className="h-4 w-4" />}
          <span className="font-mono text-[8px] font-bold leading-none">
            {quadMode ? 'QUAD' : (activePreset?.code ?? 'CAM')}
          </span>
        </button>
      </div>

      {/* Ghost character control pad popup (3D only, toggled by ghost mode) */}
      {renderMode === '3d' && ghostMode && ghostPadOpen && (
        <div className="absolute bottom-16 left-2.5 z-30 w-[340px] max-w-[calc(100%-1.25rem)] rounded-2xl border border-cyan-400/35 bg-slate-950/90 p-3 shadow-2xl backdrop-blur-xl">
          <div className="mb-2 flex items-center justify-between">
            <span className="inline-flex items-center gap-1.5 font-mono text-[10px] font-bold uppercase tracking-wider text-cyan-300">
              <Ghost className="h-3.5 w-3.5" />
              {ghostZone === 'CENTRAL CORRIDOR' ? t.ghostCorridorLabel : ghostZone}
            </span>
            <button
              type="button"
              onClick={() => setGhostPadOpen(false)}
              className="cursor-pointer rounded-lg p-1 text-slate-400 transition hover:bg-white/10 hover:text-white"
              aria-label="Close"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
          <div className="flex items-start gap-3">
            <div className="grid shrink-0 grid-cols-3 gap-1.5">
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
                className={`${KEYCAP} cursor-pointer hover:border-cyan-400/60 hover:text-cyan-200 active:translate-y-0.5 active:border-b active:bg-cyan-400 active:text-slate-950`}
                title="W / ↑ — Walk forward (hold)"
              >
                <KeyCap label="W" sub={<ArrowUp className="h-3 w-3" />} />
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
                className={`${KEYCAP} cursor-pointer hover:border-cyan-400/60 hover:text-cyan-200 active:translate-y-0.5 active:border-b active:bg-cyan-400 active:text-slate-950`}
                title="A / ← — Strafe left (hold)"
              >
                <KeyCap label="A" sub={<ArrowLeft className="h-3 w-3" />} />
              </button>
              <button
                type="button"
                onPointerDown={() =>
                  sceneRef.current?.setGhostVirtualInput({ jump: true })
                }
                onPointerUp={() =>
                  sceneRef.current?.setGhostVirtualInput({ jump: false })
                }
                onPointerLeave={() =>
                  sceneRef.current?.setGhostVirtualInput({ jump: false })
                }
                onPointerCancel={() =>
                  sceneRef.current?.setGhostVirtualInput({ jump: false })
                }
                className={`${KEYCAP} w-11 text-[9px] tracking-wide cursor-pointer border-cyan-400/50 bg-cyan-500/25 text-cyan-100 hover:bg-cyan-500/40 active:translate-y-0.5 active:border-b active:bg-cyan-400 active:text-slate-950`}
                title={`Space — ${t.ghostJumpBtn}: tap = jump, twice = double jump, hold = hop`}
              >
                <KeyCap
                  label="SPACE"
                  sub={<ChevronsUp className="h-3 w-3" />}
                />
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
                className={`${KEYCAP} cursor-pointer hover:border-cyan-400/60 hover:text-cyan-200 active:translate-y-0.5 active:border-b active:bg-cyan-400 active:text-slate-950`}
                title="D / → — Strafe right (hold)"
              >
                <KeyCap label="D" sub={<ArrowRight className="h-3 w-3" />} />
              </button>
              <div />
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
                className={`${KEYCAP} cursor-pointer hover:border-cyan-400/60 hover:text-cyan-200 active:translate-y-0.5 active:border-b active:bg-cyan-400 active:text-slate-950`}
                title="S / ↓ — Walk backward (hold)"
              >
                <KeyCap label="S" sub={<ArrowDown className="h-3 w-3" />} />
              </button>
              <div />
            </div>
            <div className="min-w-0 flex-1 space-y-1.5">
              <div className="flex flex-wrap gap-1">
                {(
                  [
                    ['chase', t.ghostCamChase, 'C', 'C — Chase camera'],
                    ['first_person', t.ghostCamFirstPerson, 'V', 'V — First-person camera'],
                    ['orbit', t.ghostCamOrbit, 'B', 'B — Orbit camera'],
                  ] as Array<[GhostCameraMode, string, string, string]>
                ).map(([mode, label, keyLabel, keyTitle]) => (
                  <button
                    key={mode}
                    type="button"
                    onClick={() => handleSelectGhostCamMode(mode)}
                    title={`${label} (${keyTitle})`}
                    className={`flex cursor-pointer items-center gap-1.5 rounded-lg border-b-[3px] px-2 py-1 font-mono text-[10px] font-semibold shadow-[0_2px_0_rgba(0,0,0,0.5)] transition active:translate-y-0.5 active:border-b ${
                      ghostCamMode === mode
                        ? 'border-cyan-300 bg-cyan-400 text-slate-950'
                        : 'border-slate-600 bg-slate-800 text-slate-100 hover:border-cyan-400/60'
                    }`}
                  >
                    <span
                      className={`rounded px-1 py-px text-[9px] font-bold ${
                        ghostCamMode === mode ? 'bg-slate-950/20' : 'bg-white/10'
                      }`}
                    >
                      {keyLabel}
                    </span>
                    {label}
                  </button>
                ))}
                <button
                  type="button"
                  onClick={() => sceneRef.current?.triggerGhostElevator()}
                  className="flex cursor-pointer items-center gap-1.5 rounded-lg border border-amber-400/50 border-b-[3px] bg-amber-500/20 px-2 py-1 font-mono text-[10px] font-semibold text-amber-200 shadow-[0_2px_0_rgba(0,0,0,0.5)] transition hover:bg-amber-500/35 active:translate-y-0.5 active:border-b active:scale-95"
                  title={`E — ${t.elevatorNextBtn}`}
                >
                  <span className="rounded bg-amber-950/60 px-1 py-px text-[9px] font-bold">
                    E
                  </span>
                  {t.elevatorNextBtn}
                </button>
              </div>
              <div className="flex flex-wrap items-center gap-1">
                <span className="mr-1 font-mono text-[9px] font-bold tracking-wider text-slate-400">
                  {t.elevatorLabel}
                </span>
                {(
                  [
                    [1, '1F', '1F Lobby & Main Office'],
                    [2, '2F', '2F R&D & Motion Studio'],
                    [3, '3F', '3F Theater & War Room'],
                    [4, '4F', '4F VIP Lounge & Bistro'],
                    [5, 'RF', 'RF Rooftop Helipad & Sky Garden'],
                  ] as const
                ).map(([num, label, desc]) => {
                  const isActive = ghostFloor === num;
                  return (
                    <button
                      key={num}
                      type="button"
                      onClick={() => sceneRef.current?.selectGhostElevatorFloor(num)}
                      title={`${desc} (Key ${num})`}
                      className={`min-w-[26px] cursor-pointer rounded border border-b-[3px] px-1.5 py-0.5 font-mono text-[10px] font-bold shadow-[0_2px_0_rgba(0,0,0,0.5)] transition active:translate-y-0.5 ${
                        isActive
                          ? ghostRiding
                            ? 'bg-amber-400 text-slate-950 animate-pulse shadow-sm shadow-amber-400/50'
                            : 'bg-cyan-400 text-slate-950 shadow-sm shadow-cyan-400/40'
                          : 'border border-slate-700 bg-slate-800/80 text-slate-300 hover:border-cyan-400/60 hover:text-cyan-200'
                      }`}
                    >
                      {label}
                    </button>
                  );
                })}
              </div>
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[10px] text-slate-400">
                <span className="inline-flex items-center gap-1" title="Hold Shift while walking — sprint">
                  <span className="rounded border border-b-2 border-slate-600 bg-slate-800 px-1 py-px font-mono text-[9px] font-bold text-slate-100">
                    SHIFT
                  </span>
                  Sprint
                </span>
                <span className="inline-flex items-center gap-1" title="Hold Space — continuous hop; tap twice — double jump">
                  <span className="rounded border border-b-2 border-slate-600 bg-slate-800 px-1 py-px font-mono text-[9px] font-bold text-slate-100">
                    SPACE
                  </span>
                  {t.ghostJumpBtn}
                </span>
                <span className="inline-flex items-center gap-1" title="Drag mouse — look around">
                  <span className="rounded border border-b-2 border-slate-600 bg-slate-800 px-1 py-px font-mono text-[9px] font-bold text-slate-100">
                    DRAG
                  </span>
                  Look
                </span>
              </div>
              <p className="text-[10px] leading-relaxed text-slate-400">
                {t.ghostControlsHint} (1-5 / E)
              </p>
            </div>
          </div>
        </div>
      )}

      {/* Navigation & Controls Help Popup Modal */}
      {showHelpModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm"
          onClick={() => setShowHelpModal(false)}
        >
          <div
            className="flex max-h-[92dvh] w-full max-w-lg flex-col overflow-hidden rounded-2xl border border-white/15 bg-slate-950/95 shadow-2xl backdrop-blur-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex shrink-0 items-center justify-between border-b border-white/10 px-4 py-3">
              <div className="flex min-w-0 items-center gap-1.5">
                <HelpCircle className="h-4 w-4 shrink-0 text-cyan-400" />
                <h2 className="truncate text-sm font-bold text-white">{t.helpModalTitle}</h2>
              </div>
              <button
                type="button"
                onClick={() => setShowHelpModal(false)}
                className="shrink-0 cursor-pointer rounded-lg p-1 text-slate-400 transition hover:bg-white/10 hover:text-white"
                aria-label="Close"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-3 text-xs">
              <div className="space-y-1.5 rounded-xl border border-white/10 bg-white/[0.04] p-3">
                <div className="flex items-center gap-1.5 font-semibold text-cyan-300">
                  <Camera className="h-3.5 w-3.5 shrink-0" />
                  {t.helpCctvSection}
                </div>
                <ul className="space-y-1 text-[11px] leading-relaxed text-slate-300">
                  {[
                    ['DRAG', t.helpDragPan],
                    ['SCROLL', t.helpScrollZoom],
                    ['CLICK', t.helpClickAgent],
                    ['GRID', t.helpQuadMode],
                  ].map(([keyLabel, text]) => (
                    <li key={keyLabel} className="flex items-start gap-2">
                      <span className="mt-0.5 shrink-0 rounded border border-b-2 border-slate-600 bg-slate-800 px-1 py-px font-mono text-[9px] font-bold text-slate-100">
                        {keyLabel}
                      </span>
                      <span className="min-w-0 flex-1">{text}</span>
                    </li>
                  ))}
                </ul>
              </div>

              <div className="space-y-1.5 rounded-xl border border-cyan-500/25 bg-cyan-950/20 p-3">
                <div className="flex items-center gap-1.5 font-semibold text-cyan-300">
                  <Ghost className="h-3.5 w-3.5 shrink-0" />
                  {t.helpGhostSection}
                </div>
                <ul className="space-y-1 text-[11px] leading-relaxed text-slate-300">
                  {[
                    ['W A S D', t.helpGhostWalk],
                    ['SHIFT', t.helpGhostSprint],
                    ['SPACE', t.helpGhostJump],
                    ['DRAG', t.helpGhostLook],
                    ['ESC', t.helpGhostExit],
                  ].map(([keyLabel, text]) => (
                    <li key={keyLabel} className="flex items-start gap-2">
                      <span className="mt-0.5 shrink-0 rounded border border-b-2 border-slate-600 bg-slate-800 px-1 py-px font-mono text-[9px] font-bold text-slate-100">
                        {keyLabel}
                      </span>
                      <span className="min-w-0 flex-1">{text}</span>
                    </li>
                  ))}
                </ul>
              </div>
            </div>

            <div className="flex shrink-0 justify-end border-t border-white/10 px-4 py-3">
              <button
                type="button"
                onClick={() => setShowHelpModal(false)}
                className="cursor-pointer rounded-xl bg-cyan-400 px-4 py-1.5 text-xs font-bold text-slate-950 shadow-sm shadow-cyan-400/30 transition hover:bg-cyan-300 active:scale-95"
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
