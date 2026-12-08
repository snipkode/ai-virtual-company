import {
  Camera,
  Crosshair,
  Eye,
  Grid2x2,
  Laptop,
  Moon,
  Radio,
  RotateCcw,
  ScanLine,
  Terminal,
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
  const [visionFilter, setVisionFilter] = useState<VisionFilter>('rgb');
  const [scanlines, setScanlines] = useState(true);
  const [showLiveLogs, setShowLiveLogs] = useState(true);
  const [followTarget, setFollowTarget] = useState(false);

  useEffect(() => {
    if (!mountRef.current) return;
    const engine = new OfficeScene3D(mountRef.current, {
      onSelectAgent: (id) => onSelectAgent(id),
      onSelectCamera: (camId) => {
        setActiveCamId(camId);
        setQuadMode(false);
        setFollowTarget(false);
      },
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
    setFollowTarget(false);
    sceneRef.current?.setCameraPreset(preset);
  };

  const handleToggleQuad = () => {
    const next = !quadMode;
    setQuadMode(next);
    if (next) setFollowTarget(false);
    sceneRef.current?.setQuadMode(next);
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
      <div className="pointer-events-none absolute left-3 top-3 z-30 flex flex-col gap-1.5">
        <div className="flex items-center gap-2 rounded-md border border-slate-700/80 bg-slate-950/85 px-3 py-1.5 backdrop-blur-md">
          <span className="inline-flex items-center gap-1.5 font-mono text-xs font-bold text-red-400">
            <span className="h-2.5 w-2.5 rounded-full bg-red-500 animate-pulse" />
            REC
          </span>
          <span className="text-slate-600">|</span>
          <span className="font-mono text-xs font-semibold text-cyan-300">
            {quadMode
              ? t.quadMatrixHud
              : `${activePreset?.code ?? 'CAM-01'} // ${activePreset?.label ?? 'OVERVIEW'}`}
          </span>
          <span className="text-slate-600">|</span>
          <span className="font-mono text-xs text-slate-300">{formattedClock} UTC</span>
        </div>

        <div className="flex flex-wrap items-center gap-1.5 font-mono text-[11px]">
          <span className="rounded bg-slate-950/80 border border-slate-800 px-2 py-0.5 text-sky-300">
            {t.walkingLabel} {walkingCount}
          </span>
          <span className="rounded bg-slate-950/80 border border-slate-800 px-2 py-0.5 text-emerald-300">
            {t.activeWorkLabel} {workingCount}
          </span>
          <span className="rounded bg-slate-950/80 border border-slate-800 px-2 py-0.5 text-amber-300">
            {t.meetingLabel} {meetingCount}
          </span>
          {selectedAgent && (
            <span className="rounded bg-cyan-950/90 border border-cyan-500/50 px-2 py-0.5 text-cyan-200">
              {t.lockedLabel} {selectedAgent.title} ({selectedAgent.name})
            </span>
          )}
        </div>
      </div>

      {/* Top-Right CCTV Controls */}
      <div className="absolute right-3 top-3 z-30 flex flex-wrap items-center gap-1.5">
        <button
          onClick={handleToggleQuad}
          className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1.5 text-xs font-medium backdrop-blur-md transition cursor-pointer ${
            quadMode
              ? 'border-cyan-400 bg-cyan-500/20 text-cyan-200'
              : 'border-slate-700 bg-slate-950/85 text-slate-300 hover:border-slate-500'
          }`}
          title="Toggle 2x2 Quad CCTV Matrix"
        >
          <Grid2x2 className="h-3.5 w-3.5" />
          {t.quadBtn}
        </button>

        {selectedAgentId && (
          <>
            <button
              onClick={() => {
                setQuadMode(false);
                setFollowTarget(false);
                sceneRef.current?.focusAgentLaptop(selectedAgentId);
              }}
              className="inline-flex items-center gap-1.5 rounded-md border border-cyan-500/60 bg-cyan-500/15 px-2.5 py-1.5 text-xs font-medium text-cyan-200 backdrop-blur-md transition hover:bg-cyan-500/25 cursor-pointer"
              title={t.focusLaptop3dBtn}
            >
              <Laptop className="h-3.5 w-3.5" />
              {t.focusLaptop3dBtn}
            </button>
            <button
              onClick={handleToggleFollow}
              className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1.5 text-xs font-medium backdrop-blur-md transition cursor-pointer ${
                followTarget
                  ? 'border-amber-400 bg-amber-500/20 text-amber-200'
                  : 'border-slate-700 bg-slate-950/85 text-slate-300 hover:border-slate-500'
              }`}
              title="Auto-track selected employee on CCTV PTZ"
            >
              <Crosshair className="h-3.5 w-3.5" />
              {followTarget ? t.ptzTracking : t.trackEmployee}
            </button>
          </>
        )}

        <button
          onClick={() =>
            setVisionFilter((prev) =>
              prev === 'rgb' ? 'night' : prev === 'night' ? 'thermal' : 'rgb'
            )
          }
          className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1.5 text-xs font-medium backdrop-blur-md transition cursor-pointer ${
            visionFilter !== 'rgb'
              ? 'border-emerald-400 bg-emerald-500/20 text-emerald-200'
              : 'border-slate-700 bg-slate-950/85 text-slate-300 hover:border-slate-500'
          }`}
          title="Cycle CCTV Vision Mode (RGB / IR Night / Thermal)"
        >
          {visionFilter === 'night' ? (
            <Moon className="h-3.5 w-3.5" />
          ) : (
            <Eye className="h-3.5 w-3.5" />
          )}
          {visionFilter === 'rgb'
            ? t.rgbMode
            : visionFilter === 'night'
              ? t.nightMode
              : t.contrastMode}
        </button>

        <button
          onClick={() => setScanlines((s) => !s)}
          className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1.5 text-xs font-medium backdrop-blur-md transition cursor-pointer ${
            scanlines
              ? 'border-cyan-500/50 bg-slate-900/90 text-cyan-300'
              : 'border-slate-700 bg-slate-950/85 text-slate-400'
          }`}
          title="Toggle CCTV CRT Scanlines"
        >
          <ScanLine className="h-3.5 w-3.5" />
          {t.crtBtn}
        </button>

        <button
          onClick={() => setShowLiveLogs((v) => !v)}
          className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1.5 text-xs font-medium backdrop-blur-md transition cursor-pointer ${
            showLiveLogs
              ? 'border-emerald-500/60 bg-emerald-500/15 text-emerald-300'
              : 'border-slate-700 bg-slate-950/85 text-slate-400'
          }`}
          title="Toggle Live Agent Work Stream Overlay"
        >
          <Terminal className="h-3.5 w-3.5" />
          {t.logsToggleBtn}
        </button>

        {!quadMode && (
          <button
            onClick={handleResetCam}
            className="inline-flex items-center gap-1 rounded-md border border-slate-700 bg-slate-950/85 px-2.5 py-1.5 text-xs text-slate-300 backdrop-blur-md hover:border-slate-500 cursor-pointer"
            title="Reset PTZ camera angle"
          >
            <RotateCcw className="h-3.5 w-3.5" />
          </button>
        )}
      </div>

      {/* Real-Time On-Screen Agent Work Logs Overlay */}
      {showLiveLogs && liveLogs.length > 0 && (
        <div className="pointer-events-auto absolute bottom-16 right-3 z-30 hidden sm:flex w-[360px] flex-col rounded-lg border border-slate-700/80 bg-slate-950/88 p-2.5 shadow-xl backdrop-blur-md">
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

      {/* Bottom Camera Switcher Bar */}
      <div className="absolute bottom-3 left-3 right-3 z-30 flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5 rounded-lg border border-slate-800 bg-slate-950/90 p-1.5 backdrop-blur-md">
          {cameras.map((cam) => {
            const active = !quadMode && activeCamId === cam.id;
            return (
              <button
                key={cam.id}
                onClick={() => handleSelectCamera(cam)}
                className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 font-mono text-[11px] font-medium transition cursor-pointer ${
                  active
                    ? 'bg-cyan-500 text-slate-950 font-bold shadow-sm shadow-cyan-500/40'
                    : 'text-slate-300 hover:bg-slate-800'
                }`}
              >
                <Camera className="h-3 w-3" />
                {cam.code}
                <span className="hidden sm:inline opacity-80">· {cam.label}</span>
              </button>
            );
          })}
        </div>

        <div className="hidden xl:flex items-center gap-2 rounded-md border border-slate-800 bg-slate-950/85 px-3 py-1.5 font-mono text-[11px] text-slate-400 backdrop-blur-md">
          <Radio className="h-3.5 w-3.5 text-emerald-400" />
          {t.cctvHint}
        </div>
      </div>
    </div>
  );
}
