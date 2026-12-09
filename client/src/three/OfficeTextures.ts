import * as THREE from 'three';
import type { AgentActivityState } from '../../../shared/types';

function makeCanvas(width: number, height: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d')!;
  return [canvas, ctx];
}

function finalizeTexture(
  canvas: HTMLCanvasElement,
  anisotropy: number,
  options?: { repeatX?: number; repeatY?: number; srgb?: boolean }
): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  if (options?.repeatX && options?.repeatY) {
    tex.repeat.set(options.repeatX, options.repeatY);
  }
  if (options?.srgb !== false) {
    tex.colorSpace = THREE.SRGBColorSpace;
  }
  tex.anisotropy = anisotropy;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Polished dark architectural terrazzo floor with paired roughness map
 * so stone tiles glint subtly while grout seams remain matte.
 */
export function createTerrazzoMaps(anisotropy: number): {
  map: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
} {
  const size = 512;
  const [colorCanvas, ctx] = makeCanvas(size, size);
  const [roughCanvas, rCtx] = makeCanvas(size, size);

  ctx.fillStyle = '#0c1526';
  ctx.fillRect(0, 0, size, size);

  rCtx.fillStyle = '#4a4a4a';
  rCtx.fillRect(0, 0, size, size);

  // Subtle terrazzo mineral flecks (deterministic pseudo-random for crisp consistency)
  let seed = 1337;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };

  const fleckColors = ['#1a2942', '#233554', '#162238', '#2a4166', '#0f1b2e'];
  for (let i = 0; i < 650; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const r = 1 + rand() * 3.4;
    ctx.fillStyle = fleckColors[i % fleckColors.length];
    ctx.beginPath();
    ctx.ellipse(x, y, r, r * (0.6 + rand() * 0.6), rand() * Math.PI, 0, Math.PI * 2);
    ctx.fill();

    rCtx.fillStyle = i % 3 === 0 ? '#2b2b2b' : '#5e5e5e';
    rCtx.beginPath();
    rCtx.arc(x, y, r * 0.9, 0, Math.PI * 2);
    rCtx.fill();
  }

  // Tile grid with chamfered grout seams
  const step = 256;
  for (let gx = 0; gx < size; gx += step) {
    for (let gy = 0; gy < size; gy += step) {
      ctx.strokeStyle = '#070d18';
      ctx.lineWidth = 4;
      ctx.strokeRect(gx + 1, gy + 1, step - 2, step - 2);

      ctx.strokeStyle = 'rgba(148, 163, 184, 0.08)';
      ctx.lineWidth = 1.5;
      ctx.strokeRect(gx + 4, gy + 4, step - 8, step - 8);

      rCtx.strokeStyle = '#d4d4d4';
      rCtx.lineWidth = 5;
      rCtx.strokeRect(gx + 1, gy + 1, step - 2, step - 2);
    }
  }

  return {
    map: finalizeTexture(colorCanvas, anisotropy, { repeatX: 11, repeatY: 8, srgb: true }),
    roughnessMap: finalizeTexture(roughCanvas, anisotropy, { repeatX: 11, repeatY: 8, srgb: false }),
  };
}

/**
 * Woven acoustic carpet tile texture + micro-bump map for office zones.
 */
export function createCarpetMaps(anisotropy: number): {
  map: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
} {
  const size = 256;
  const [colorCanvas, ctx] = makeCanvas(size, size);
  const [bumpCanvas, bCtx] = makeCanvas(size, size);

  ctx.fillStyle = '#f8fafc';
  ctx.fillRect(0, 0, size, size);

  bCtx.fillStyle = '#808080';
  bCtx.fillRect(0, 0, size, size);

  for (let y = 0; y < size; y += 4) {
    for (let x = 0; x < size; x += 4) {
      const alt = ((x + y) / 4) % 2 === 0;
      ctx.fillStyle = alt ? 'rgba(15, 23, 42, 0.06)' : 'rgba(255, 255, 255, 0.04)';
      ctx.fillRect(x, y, 3, 3);

      bCtx.fillStyle = alt ? '#9c9c9c' : '#646464';
      bCtx.fillRect(x, y, 3, 3);
    }
  }

  // Carpet tile seam lines
  ctx.strokeStyle = 'rgba(15, 23, 42, 0.16)';
  ctx.lineWidth = 2;
  ctx.strokeRect(0, 0, 128, 128);
  ctx.strokeRect(128, 0, 128, 128);
  ctx.strokeRect(0, 128, 128, 128);
  ctx.strokeRect(128, 128, 128, 128);

  return {
    map: finalizeTexture(colorCanvas, anisotropy, { repeatX: 8, repeatY: 6, srgb: true }),
    bumpMap: finalizeTexture(bumpCanvas, anisotropy, { repeatX: 8, repeatY: 6, srgb: false }),
  };
}

/**
 * Architectural wood grain texture for walnut conference tables, desks, and lounge bar.
 */
export function createWoodGrainTexture(
  baseHex: string,
  grainHex: string,
  anisotropy: number,
  repeatX = 2,
  repeatY = 2
): THREE.CanvasTexture {
  const w = 512;
  const h = 256;
  const [canvas, ctx] = makeCanvas(w, h);

  ctx.fillStyle = baseHex;
  ctx.fillRect(0, 0, w, h);

  let seed = 4242;
  const rand = () => {
    seed = (seed * 48271) % 2147483647;
    return (seed - 1) / 2147483646;
  };

  for (let i = 0; i < 90; i++) {
    const y = rand() * h;
    const thickness = 0.8 + rand() * 2.5;
    ctx.strokeStyle = grainHex;
    ctx.globalAlpha = 0.08 + rand() * 0.16;
    ctx.lineWidth = thickness;
    ctx.beginPath();
    ctx.moveTo(0, y);
    const wave = (rand() - 0.5) * 14;
    ctx.bezierCurveTo(w * 0.33, y + wave, w * 0.66, y - wave, w, y + (rand() - 0.5) * 6);
    ctx.stroke();
  }
  ctx.globalAlpha = 1;

  return finalizeTexture(canvas, anisotropy, { repeatX, repeatY, srgb: true });
}

/**
 * Architectural ribbed wall panel texture for modern perimeter walls.
 */
export function createWallPanelTexture(anisotropy: number): THREE.CanvasTexture {
  const size = 256;
  const [canvas, ctx] = makeCanvas(size, size);

  ctx.fillStyle = '#182336';
  ctx.fillRect(0, 0, size, size);

  // Subtle vertical architectural panel seams
  for (let x = 0; x < size; x += 64) {
    ctx.fillStyle = '#111a29';
    ctx.fillRect(x, 0, 3, size);
    ctx.fillStyle = 'rgba(148, 163, 184, 0.06)';
    ctx.fillRect(x + 3, 0, 2, size);
  }

  // Horizontal reveal seam
  ctx.fillStyle = '#111a29';
  ctx.fillRect(0, 128, size, 3);

  return finalizeTexture(canvas, anisotropy, { repeatX: 6, repeatY: 1, srgb: true });
}

/**
 * Mechanical keyboard keycap layout texture for workstation desks.
 */
export function createKeyboardTexture(anisotropy: number): THREE.CanvasTexture {
  const [canvas, ctx] = makeCanvas(256, 96);
  ctx.fillStyle = '#090d16';
  ctx.fillRect(0, 0, 256, 96);

  const rows = 5;
  const cols = 15;
  const padX = 8;
  const padY = 8;
  const keyW = (256 - padX * 2) / cols;
  const keyH = (96 - padY * 2) / rows;

  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      if (r === 4 && c >= 4 && c <= 9) {
        if (c > 4) continue;
        ctx.fillStyle = '#1e293b';
        ctx.fillRect(padX + c * keyW + 1, padY + r * keyH + 1, keyW * 6 - 3, keyH - 3);
        continue;
      }
      ctx.fillStyle = r === 0 || c === 0 || c === cols - 1 ? '#334155' : '#1e293b';
      ctx.fillRect(padX + c * keyW + 1, padY + r * keyH + 1, keyW - 2.5, keyH - 3);
      // Subtle RGB underglow edge
      ctx.fillStyle = 'rgba(56, 189, 248, 0.32)';
      ctx.fillRect(padX + c * keyW + 2, padY + r * keyH + keyH - 3, keyW - 4, 1);
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = anisotropy;
  return tex;
}

/**
 * Crisp 1024x512 Boardroom 4K Presentation Display texture.
 */
export function createBoardroomScreenTexture(anisotropy: number): THREE.CanvasTexture {
  const [canvas, ctx] = makeCanvas(1024, 512);

  const bgGrad = ctx.createLinearGradient(0, 0, 1024, 512);
  bgGrad.addColorStop(0, '#040c1a');
  bgGrad.addColorStop(1, '#091830');
  ctx.fillStyle = bgGrad;
  ctx.fillRect(0, 0, 1024, 512);

  // Grid overlay
  ctx.strokeStyle = 'rgba(56, 189, 248, 0.08)';
  ctx.lineWidth = 1;
  for (let x = 32; x < 1024; x += 48) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, 512);
    ctx.stroke();
  }
  for (let y = 32; y < 512; y += 48) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(1024, y);
    ctx.stroke();
  }

  // Header bar
  ctx.fillStyle = 'rgba(15, 23, 42, 0.9)';
  ctx.fillRect(0, 0, 1024, 68);
  ctx.fillStyle = '#38bdf8';
  ctx.fillRect(0, 66, 1024, 2);

  ctx.fillStyle = '#38bdf8';
  ctx.font = 'bold 26px monospace';
  ctx.fillText('AI VIRTUAL COMPANY // EXECUTIVE TELEMETRY', 32, 42);

  ctx.fillStyle = '#10b981';
  ctx.beginPath();
  ctx.arc(960, 34, 8, 0, Math.PI * 2);
  ctx.fill();
  ctx.font = 'bold 18px monospace';
  ctx.fillText('LIVE', 892, 40);

  // KPI Cards
  const kpis = [
    { label: 'AUTONOMOUS VELOCITY', value: '98.4%', color: '#22c55e' },
    { label: 'ACTIVE AGENTS', value: '22 / 22', color: '#38bdf8' },
    { label: 'SPRINT HEALTH', value: 'OPTIMAL', color: '#f59e0b' },
  ];
  kpis.forEach((kpi, idx) => {
    const x = 36 + idx * 326;
    ctx.fillStyle = 'rgba(15, 23, 42, 0.78)';
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.28)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.roundRect(x, 96, 300, 104, 12);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#94a3b8';
    ctx.font = 'bold 15px monospace';
    ctx.fillText(kpi.label, x + 20, 130);

    ctx.fillStyle = kpi.color;
    ctx.font = 'bold 34px monospace';
    ctx.fillText(kpi.value, x + 20, 176);
  });

  // Bar Chart Section
  ctx.fillStyle = 'rgba(15, 23, 42, 0.72)';
  ctx.strokeStyle = 'rgba(56, 189, 248, 0.22)';
  ctx.beginPath();
  ctx.roundRect(36, 224, 620, 252, 14);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = '#cbd5e1';
  ctx.font = 'bold 18px monospace';
  ctx.fillText('QUARTERLY OUTPUT & DELIVERY THROUGHPUT', 58, 260);

  const bars = [110, 145, 132, 168, 190, 215, 238];
  const months = ['M1', 'M2', 'M3', 'M4', 'M5', 'M6', 'NOW'];
  bars.forEach((val, idx) => {
    const bx = 68 + idx * 78;
    const bh = val * 0.68;
    const by = 434 - bh;
    const grad = ctx.createLinearGradient(0, by, 0, 434);
    grad.addColorStop(0, idx === bars.length - 1 ? '#34d399' : '#38bdf8');
    grad.addColorStop(1, idx === bars.length - 1 ? '#065f46' : '#0c4a6e');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.roundRect(bx, by, 46, bh, [6, 6, 0, 0]);
    ctx.fill();

    ctx.fillStyle = '#94a3b8';
    ctx.font = 'bold 14px monospace';
    ctx.fillText(months[idx], bx + 10, 456);
  });

  // Circular SLA Donut
  ctx.fillStyle = 'rgba(15, 23, 42, 0.72)';
  ctx.strokeStyle = 'rgba(56, 189, 248, 0.22)';
  ctx.beginPath();
  ctx.roundRect(680, 224, 308, 252, 14);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = '#cbd5e1';
  ctx.font = 'bold 18px monospace';
  ctx.fillText('SYSTEM UPTIME SLA', 704, 260);

  ctx.strokeStyle = '#1e293b';
  ctx.lineWidth = 20;
  ctx.beginPath();
  ctx.arc(834, 368, 66, 0, Math.PI * 2);
  ctx.stroke();

  ctx.strokeStyle = '#10b981';
  ctx.lineWidth = 20;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.arc(834, 368, 66, -Math.PI / 2, Math.PI * 1.38);
  ctx.stroke();

  ctx.fillStyle = '#f8fafc';
  ctx.font = 'bold 28px monospace';
  ctx.textAlign = 'center';
  ctx.fillText('99.9%', 834, 376);
  ctx.textAlign = 'left';

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = anisotropy;
  return tex;
}

/**
 * Crisp 1024x512 Engineering Sprint Kanban Whiteboard texture.
 */
export function createWhiteboardTexture(anisotropy: number): THREE.CanvasTexture {
  const [canvas, ctx] = makeCanvas(1024, 512);

  ctx.fillStyle = '#f8fafc';
  ctx.fillRect(0, 0, 1024, 512);

  // Subtle dot grid
  ctx.fillStyle = '#cbd5e1';
  for (let y = 24; y < 512; y += 24) {
    for (let x = 24; x < 1024; x += 24) {
      ctx.fillRect(x, y, 2, 2);
    }
  }

  ctx.fillStyle = '#0f172a';
  ctx.fillRect(0, 0, 1024, 62);
  ctx.fillStyle = '#f8fafc';
  ctx.font = 'bold 26px Inter, sans-serif';
  ctx.fillText('ENGINEERING SPRINT KANBAN // ARCHITECTURE & CI', 32, 40);

  const columns = [
    { title: 'BACKLOG / SPEC', color: '#0284c7', bg: '#e0f2fe', cards: ['API Gateway v2', 'Schema Index', 'Auth RBAC'] },
    { title: 'IN PROGRESS', color: '#7c3aed', bg: '#ede9fe', cards: ['3D HD Pipeline', 'Realtime WS', 'Docker Bridge'] },
    { title: 'QA & DEPLOYED', color: '#059669', bg: '#d1fae5', cards: ['Unit Suites OK', 'Security Scan', 'Prod Ready'] },
  ];

  columns.forEach((col, cIdx) => {
    const cx = 28 + cIdx * 328;
    ctx.fillStyle = '#ffffff';
    ctx.strokeStyle = '#cbd5e1';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.roundRect(cx, 84, 306, 402, 12);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = col.color;
    ctx.beginPath();
    ctx.roundRect(cx + 12, 96, 282, 38, 8);
    ctx.fill();

    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 18px Inter, sans-serif';
    ctx.fillText(col.title, cx + 26, 121);

    col.cards.forEach((card, rIdx) => {
      const cy = 152 + rIdx * 106;
      ctx.fillStyle = col.bg;
      ctx.strokeStyle = col.color;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.roundRect(cx + 16, cy, 274, 88, 10);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = '#0f172a';
      ctx.font = 'bold 20px Inter, sans-serif';
      ctx.fillText(card, cx + 32, cy + 38);

      ctx.fillStyle = '#475569';
      ctx.font = '15px monospace';
      ctx.fillText(`TASK-${cIdx + 1}0${rIdx + 1} · P1`, cx + 32, cy + 68);
    });
  });

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = anisotropy;
  return tex;
}

/**
 * Crisp 512x112 Hi-DPI role badge sprite texture.
 */
export function createBadgeTexture(title: string, accentColor: string): THREE.CanvasTexture {
  const [canvas, ctx] = makeCanvas(512, 112);

  const grad = ctx.createLinearGradient(0, 0, 512, 112);
  grad.addColorStop(0, 'rgba(6, 12, 26, 0.92)');
  grad.addColorStop(1, 'rgba(15, 23, 42, 0.92)');
  ctx.fillStyle = grad;
  ctx.strokeStyle = accentColor;
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.roundRect(10, 10, 492, 92, 24);
  ctx.fill();
  ctx.stroke();

  // Accent dot
  ctx.fillStyle = accentColor;
  ctx.beginPath();
  ctx.arc(46, 56, 11, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = '#f8fafc';
  ctx.font = 'bold 34px Inter, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(title, 268, 57, 400);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Crisp 640x136 speech bubble sprite texture with pointer tail.
 */
export function createSpeechTexture(text: string): THREE.CanvasTexture {
  const [canvas, ctx] = makeCanvas(640, 136);

  ctx.fillStyle = 'rgba(10, 18, 36, 0.95)';
  ctx.strokeStyle = '#38bdf8';
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.roundRect(12, 8, 616, 102, 24);
  ctx.fill();
  ctx.stroke();

  // Bottom pointer triangle
  ctx.fillStyle = 'rgba(10, 18, 36, 0.95)';
  ctx.beginPath();
  ctx.moveTo(304, 108);
  ctx.lineTo(336, 108);
  ctx.lineTo(320, 130);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = '#38bdf8';
  ctx.beginPath();
  ctx.moveTo(304, 110);
  ctx.lineTo(320, 130);
  ctx.lineTo(336, 110);
  ctx.stroke();

  ctx.fillStyle = '#e0f2fe';
  ctx.font = '600 28px Inter, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const trimmed = text.length > 36 ? text.slice(0, 35) + '…' : text;
  ctx.fillText(trimmed, 320, 60, 580);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * High-DPI 640x400 live virtual workstation display renderer (IDE + Terminal + Sparkline).
 */
export function drawAgentScreenCanvas(
  ctx: CanvasRenderingContext2D,
  rig: {
    id: string;
    accentColor: string;
    activity: AgentActivityState;
    statusNote: string;
    latestLog: string;
    hasTask: boolean;
  },
  blinkFrame: number
): void {
  const w = 640;
  const h = 400;
  const isWorking =
    rig.activity === 'working' ||
    rig.activity === 'reviewing' ||
    rig.activity === 'deploying';

  const bgGrad = ctx.createLinearGradient(0, 0, 0, h);
  bgGrad.addColorStop(0, isWorking ? '#051020' : '#080e1b');
  bgGrad.addColorStop(1, '#020611');
  ctx.fillStyle = bgGrad;
  ctx.fillRect(0, 0, w, h);

  // OS Titlebar
  ctx.fillStyle = '#0f172a';
  ctx.fillRect(0, 0, w, 46);
  ctx.fillStyle = '#ef4444';
  ctx.beginPath();
  ctx.arc(24, 23, 7, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#f59e0b';
  ctx.beginPath();
  ctx.arc(46, 23, 7, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#22c55e';
  ctx.beginPath();
  ctx.arc(68, 23, 7, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = '#cbd5e1';
  ctx.font = 'bold 18px monospace';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText(`${rig.id}@avc-workstation // IDE`, 94, 23);

  // Status Pill
  const badgeColor = isWorking
    ? '#22c55e'
    : rig.activity === 'meeting'
      ? '#f59e0b'
      : '#38bdf8';
  ctx.fillStyle = badgeColor;
  ctx.beginPath();
  ctx.roundRect(496, 10, 130, 26, 8);
  ctx.fill();
  ctx.fillStyle = '#020617';
  ctx.font = 'bold 16px monospace';
  ctx.textAlign = 'center';
  ctx.fillText(rig.activity.toUpperCase().slice(0, 9), 561, 23);

  // Sidebar Explorer
  ctx.fillStyle = 'rgba(15, 23, 42, 0.75)';
  ctx.fillRect(0, 46, 148, h - 46);
  ctx.strokeStyle = '#1e293b';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(148, 46);
  ctx.lineTo(148, h);
  ctx.stroke();

  const files = ['src/', '  index.ts', '  engine.ts', '  schema.sql', 'tests/', '  e2e.test.ts', 'Dockerfile'];
  ctx.textAlign = 'left';
  files.forEach((f, idx) => {
    ctx.fillStyle = idx === 2 ? '#38bdf8' : '#64748b';
    ctx.font = idx === 2 ? 'bold 15px monospace' : '14px monospace';
    ctx.fillText(f, 14, 78 + idx * 30);
  });

  // Main Focus Banner
  ctx.fillStyle = rig.accentColor;
  ctx.fillRect(166, 62, 6, 40);
  ctx.fillStyle = '#f8fafc';
  ctx.font = 'bold 20px monospace';
  ctx.fillText(rig.statusNote.slice(0, 34), 184, 82);

  // Syntax-Highlighted Code & Live Telemetry Lines
  const codeLines: Array<{ num: string; text: string; color: string }> = [
    { num: '01', text: `$ avc-agent --role=${rig.id} --live`, color: '#94a3b8' },
    {
      num: '02',
      text: isWorking
        ? `> exec: ${(rig.latestLog || rig.statusNote).slice(0, 42)}`
        : `~ standby: ${rig.latestLog || 'awaiting next sprint'}`,
      color: '#34d399',
    },
    {
      num: '03',
      text: isWorking
        ? 'const out = await pipeline.run({ hd: true });'
        : 'const health = await telemetry.heartbeat();',
      color: '#7dd3fc',
    },
    {
      num: '04',
      text: isWorking
        ? 'tests: [PASS 100%] · build: [OK] · docker: [UP]'
        : 'monitor: eco-standby · zero pending faults',
      color: '#cbd5e1',
    },
  ];

  codeLines.forEach((line, idx) => {
    const y = 136 + idx * 38;
    ctx.fillStyle = '#334155';
    ctx.font = '15px monospace';
    ctx.fillText(line.num, 168, y);

    ctx.fillStyle = line.color;
    ctx.font = '17px monospace';
    ctx.fillText(line.text.slice(0, 41), 200, y);
  });

  // Mini Telemetry Sparkline Bar
  ctx.fillStyle = 'rgba(15, 23, 42, 0.85)';
  ctx.beginPath();
  ctx.roundRect(168, 290, 452, 54, 8);
  ctx.fill();
  ctx.fillStyle = '#64748b';
  ctx.font = 'bold 13px monospace';
  ctx.fillText('CPU / TOKEN STREAM', 182, 310);

  for (let b = 0; b < 18; b++) {
    const hBar = isWorking ? 10 + ((b * 7 + blinkFrame * 9) % 24) : 6 + (b % 5);
    ctx.fillStyle = isWorking ? rig.accentColor : '#334155';
    ctx.fillRect(352 + b * 14, 334 - hBar, 9, hBar);
  }

  // Prompt + Blinking Cursor
  ctx.fillStyle = '#38bdf8';
  ctx.font = 'bold 18px monospace';
  ctx.fillText(`> ${blinkFrame === 0 ? '_' : '█'}`, 168, 372);

  // Subtle Accent Frame
  ctx.strokeStyle = isWorking ? rig.accentColor : '#1e293b';
  ctx.lineWidth = 3;
  ctx.strokeRect(1.5, 1.5, w - 3, h - 3);
}

/**
 * Procedural human skin micro-pore bump & roughness maps for realistic close-up shading.
 */
export function createSkinMicroMaps(anisotropy: number): {
  bumpMap: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
} {
  const size = 256;
  const [bumpCanvas, bCtx] = makeCanvas(size, size);
  const [roughCanvas, rCtx] = makeCanvas(size, size);

  bCtx.fillStyle = '#808080';
  bCtx.fillRect(0, 0, size, size);
  rCtx.fillStyle = '#7c7c7c';
  rCtx.fillRect(0, 0, size, size);

  let seed = 4242;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };

  // Micro skin pores and fine dermal ridges
  for (let i = 0; i < 3200; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const r = 0.6 + rand() * 1.4;
    const dark = rand() > 0.45;
    bCtx.fillStyle = dark ? 'rgba(92,92,92,0.35)' : 'rgba(168,168,168,0.28)';
    bCtx.beginPath();
    bCtx.arc(x, y, r, 0, Math.PI * 2);
    bCtx.fill();

    rCtx.fillStyle = dark ? 'rgba(148,148,148,0.32)' : 'rgba(96,96,96,0.28)';
    rCtx.beginPath();
    rCtx.arc(x, y, r * 1.1, 0, Math.PI * 2);
    rCtx.fill();
  }

  return {
    bumpMap: finalizeTexture(bumpCanvas, anisotropy, { repeatX: 3, repeatY: 3, srgb: false }),
    roughnessMap: finalizeTexture(roughCanvas, anisotropy, { repeatX: 3, repeatY: 3, srgb: false }),
  };
}

/**
 * Fine diagonal twill / knit fabric weave bump & roughness maps for tailored outfits.
 */
export function createFabricWeaveMaps(anisotropy: number): {
  bumpMap: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
} {
  const size = 256;
  const [bumpCanvas, bCtx] = makeCanvas(size, size);
  const [roughCanvas, rCtx] = makeCanvas(size, size);

  bCtx.fillStyle = '#7a7a7a';
  bCtx.fillRect(0, 0, size, size);
  rCtx.fillStyle = '#a8a8a8';
  rCtx.fillRect(0, 0, size, size);

  const step = 6;
  bCtx.strokeStyle = 'rgba(210, 210, 210, 0.32)';
  bCtx.lineWidth = 1.6;
  rCtx.strokeStyle = 'rgba(130, 130, 130, 0.28)';
  rCtx.lineWidth = 1.6;

  for (let i = -size; i < size * 2; i += step) {
    bCtx.beginPath();
    bCtx.moveTo(i, 0);
    bCtx.lineTo(i + size, size);
    bCtx.stroke();

    bCtx.beginPath();
    bCtx.moveTo(i + size, 0);
    bCtx.lineTo(i, size);
    bCtx.stroke();

    rCtx.beginPath();
    rCtx.moveTo(i, 0);
    rCtx.lineTo(i + size, size);
    rCtx.stroke();
  }

  return {
    bumpMap: finalizeTexture(bumpCanvas, anisotropy, { repeatX: 5, repeatY: 5, srgb: false }),
    roughnessMap: finalizeTexture(roughCanvas, anisotropy, { repeatX: 5, repeatY: 5, srgb: false }),
  };
}

/**
 * Fine vertical hair strand bump map for anisotropic hair highlights.
 */
export function createHairStrandBumpMap(anisotropy: number): THREE.CanvasTexture {
  const size = 256;
  const [canvas, ctx] = makeCanvas(size, size);
  ctx.fillStyle = '#808080';
  ctx.fillRect(0, 0, size, size);

  let seed = 8819;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };

  for (let x = 0; x < size; x += 2) {
    const shade = Math.round(85 + rand() * 95);
    ctx.strokeStyle = `rgb(${shade},${shade},${shade})`;
    ctx.lineWidth = 1 + rand() * 1.1;
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.bezierCurveTo(
      x + (rand() - 0.5) * 4,
      size * 0.33,
      x + (rand() - 0.5) * 4,
      size * 0.66,
      x,
      size
    );
    ctx.stroke();
  }

  return finalizeTexture(canvas, anisotropy, { repeatX: 4, repeatY: 2, srgb: false });
}

/**
 * Realistic radial iris texture with limbal outer ring, collagen fibers, and pupil depth.
 */
export function createIrisTexture(eyeColor: string, anisotropy: number): THREE.CanvasTexture {
  const size = 128;
  const [canvas, ctx] = makeCanvas(size, size);
  const cx = size / 2;
  const cy = size / 2;
  const radius = size * 0.48;

  ctx.fillStyle = '#050814';
  ctx.fillRect(0, 0, size, size);

  const grad = ctx.createRadialGradient(cx, cy, radius * 0.25, cx, cy, radius);
  grad.addColorStop(0, '#020617');
  grad.addColorStop(0.32, eyeColor);
  grad.addColorStop(0.84, eyeColor);
  grad.addColorStop(1, '#090d16');
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.arc(cx, cy, radius, 0, Math.PI * 2);
  ctx.fill();

  // Radial iris fibers
  for (let a = 0; a < 72; a++) {
    const ang = (a / 72) * Math.PI * 2;
    ctx.strokeStyle = a % 2 === 0 ? 'rgba(255,255,255,0.22)' : 'rgba(15,23,42,0.28)';
    ctx.lineWidth = 1.1;
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(ang) * radius * 0.34, cy + Math.sin(ang) * radius * 0.34);
    ctx.lineTo(cx + Math.cos(ang) * radius * 0.9, cy + Math.sin(ang) * radius * 0.9);
    ctx.stroke();
  }

  // Deep pupil center
  ctx.fillStyle = '#020617';
  ctx.beginPath();
  ctx.arc(cx, cy, radius * 0.34, 0, Math.PI * 2);
  ctx.fill();

  // Crisp subtle corneal catchlight
  ctx.fillStyle = 'rgba(255,255,255,0.78)';
  ctx.beginPath();
  ctx.arc(cx - radius * 0.19, cy - radius * 0.21, radius * 0.12, 0, Math.PI * 2);
  ctx.fill();

  return finalizeTexture(canvas, anisotropy, { srgb: true });
}
