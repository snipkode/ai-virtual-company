import type * as THREE from 'three';

/**
 * Lightweight procedural Web Audio spatial soundscape for the 3D office:
 * - Distance-attenuated server room cooling hum
 * - Rooftop breeze ambience when camera is elevated / outside
 * - Soft elevator arrival chime & glass door pneumatic whoosh
 */
export class OfficeSpatialAudio {
  private ctx: AudioContext | null = null;
  private enabled = false;
  private masterGain: GainNode | null = null;
  private serverGain: GainNode | null = null;
  private windGain: GainNode | null = null;
  private roomGain: GainNode | null = null;
  private lastDoorSoundMs = 0;

  public setEnabled(next: boolean): void {
    this.enabled = next;
    if (next) {
      this.ensureInitialized();
      if (this.ctx && this.ctx.state === 'suspended') {
        void this.ctx.resume();
      }
      if (this.masterGain && this.ctx) {
        this.masterGain.gain.setTargetAtTime(0.32, this.ctx.currentTime, 0.2);
      }
    } else if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(0.0, this.ctx.currentTime, 0.15);
    }
  }

  private ensureInitialized(): void {
    if (this.ctx || typeof window === 'undefined') return;
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;

    const ctx = new AudioCtx();
    this.ctx = ctx;

    const master = ctx.createGain();
    master.gain.value = 0;
    master.connect(ctx.destination);
    this.masterGain = master;

    // Create 2-second pink-ish noise buffer
    const bufLen = ctx.sampleRate * 2;
    const noiseBuf = ctx.createBuffer(1, bufLen, ctx.sampleRate);
    const data = noiseBuf.getChannelData(0);
    let b0 = 0;
    let b1 = 0;
    let b2 = 0;
    for (let i = 0; i < bufLen; i++) {
      const white = Math.random() * 2 - 1;
      b0 = 0.99765 * b0 + white * 0.099046;
      b1 = 0.963 * b1 + white * 0.2965164;
      b2 = 0.57 * b2 + white * 1.0526913;
      data[i] = (b0 + b1 + b2 + white * 0.1848) * 0.08;
    }

    // 1. Server Room Cooling Hum
    const srvNoise = ctx.createBufferSource();
    srvNoise.buffer = noiseBuf;
    srvNoise.loop = true;
    const srvFilter = ctx.createBiquadFilter();
    srvFilter.type = 'lowpass';
    srvFilter.frequency.value = 220;
    const srvGain = ctx.createGain();
    srvGain.gain.value = 0;
    srvNoise.connect(srvFilter);
    srvFilter.connect(srvGain);
    srvGain.connect(master);
    srvNoise.start();
    this.serverGain = srvGain;

    // 2. Rooftop Breeze Ambience
    const windSrc = ctx.createBufferSource();
    windSrc.buffer = noiseBuf;
    windSrc.loop = true;
    const windFilter = ctx.createBiquadFilter();
    windFilter.type = 'bandpass';
    windFilter.frequency.value = 380;
    windFilter.Q.value = 0.9;
    const windGain = ctx.createGain();
    windGain.gain.value = 0;
    windSrc.connect(windFilter);
    windFilter.connect(windGain);
    windGain.connect(master);
    windSrc.start();
    this.windGain = windGain;

    // 3. Indoor Warm Office Room Tone
    const roomSrc = ctx.createBufferSource();
    roomSrc.buffer = noiseBuf;
    roomSrc.loop = true;
    const roomFilter = ctx.createBiquadFilter();
    roomFilter.type = 'lowpass';
    roomFilter.frequency.value = 460;
    const roomGain = ctx.createGain();
    roomGain.gain.value = 0;
    roomSrc.connect(roomFilter);
    roomFilter.connect(roomGain);
    roomGain.connect(master);
    roomSrc.start();
    this.roomGain = roomGain;
  }

  public updateListener(camPos: THREE.Vector3): void {
    if (!this.enabled || !this.ctx) return;
    const t = this.ctx.currentTime;

    // Distance to Data & DevOps Core Server Room (13, 1.5, -9)
    const distServer = Math.hypot(
      camPos.x - 13,
      camPos.y - 1.5,
      camPos.z - -9
    );
    const srvVol = Math.max(0.02, Math.min(0.45, 1.0 - distServer / 26)) * 0.45;
    this.serverGain?.gain.setTargetAtTime(srvVol, t, 0.25);

    // Rooftop / outdoor breeze
    const isRooftopOrExterior =
      camPos.y >= 3.4 || Math.abs(camPos.x) > 20 || Math.abs(camPos.z) > 14;
    const windVol = isRooftopOrExterior ? 0.34 : 0.03;
    this.windGain?.gain.setTargetAtTime(windVol, t, 0.35);

    // Indoor room tone
    const indoorVol = camPos.y < 3.6 && Math.abs(camPos.x) <= 20 && Math.abs(camPos.z) <= 14 ? 0.14 : 0.04;
    this.roomGain?.gain.setTargetAtTime(indoorVol, t, 0.3);
  }

  public playDoorWhoosh(distance: number): void {
    if (!this.enabled || !this.ctx || !this.masterGain) return;
    if (distance > 14) return;
    const now = performance.now();
    if (now - this.lastDoorSoundMs < 900) return;
    this.lastDoorSoundMs = now;

    const ctx = this.ctx;
    const t = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    const vol = Math.max(0.015, (1 - distance / 14) * 0.08);

    osc.type = 'sine';
    osc.frequency.setValueAtTime(280, t);
    osc.frequency.exponentialRampToValueAtTime(140, t + 0.18);

    gain.gain.setValueAtTime(0.001, t);
    gain.gain.linearRampToValueAtTime(vol, t + 0.04);
    gain.gain.exponentialRampToValueAtTime(0.001, t + 0.22);

    osc.connect(gain);
    gain.connect(this.masterGain);
    osc.start(t);
    osc.stop(t + 0.24);
  }

  public playElevatorChime(): void {
    if (!this.enabled || !this.ctx || !this.masterGain) return;
    const ctx = this.ctx;
    const t = ctx.currentTime;

    const playTone = (freq: number, startOffset: number, dur: number) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, t + startOffset);
      gain.gain.setValueAtTime(0.001, t + startOffset);
      gain.gain.linearRampToValueAtTime(0.14, t + startOffset + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.001, t + startOffset + dur);
      osc.connect(gain);
      gain.connect(this.masterGain!);
      osc.start(t + startOffset);
      osc.stop(t + startOffset + dur + 0.02);
    };

    playTone(523.25, 0, 0.28); // C5
    playTone(659.25, 0.14, 0.42); // E5
  }

  public playJumpSound(isDoubleJump = false): void {
    if (!this.enabled || !this.ctx || !this.masterGain) return;
    const ctx = this.ctx;
    const t = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();

    osc.type = 'sine';
    const startFreq = isDoubleJump ? 340 : 230;
    const endFreq = isDoubleJump ? 660 : 480;
    osc.frequency.setValueAtTime(startFreq, t);
    osc.frequency.exponentialRampToValueAtTime(endFreq, t + 0.13);

    gain.gain.setValueAtTime(0.001, t);
    gain.gain.linearRampToValueAtTime(0.09, t + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.001, t + 0.15);

    osc.connect(gain);
    gain.connect(this.masterGain);
    osc.start(t);
    osc.stop(t + 0.16);
  }

  public playLandSound(): void {
    if (!this.enabled || !this.ctx || !this.masterGain) return;
    const ctx = this.ctx;
    const t = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();

    osc.type = 'triangle';
    osc.frequency.setValueAtTime(140, t);
    osc.frequency.exponentialRampToValueAtTime(58, t + 0.08);

    gain.gain.setValueAtTime(0.001, t);
    gain.gain.linearRampToValueAtTime(0.08, t + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.001, t + 0.09);

    osc.connect(gain);
    gain.connect(this.masterGain);
    osc.start(t);
    osc.stop(t + 0.1);
  }

  public playPickupSound(combo = 1, isRare = false): void {
    if (!this.enabled || !this.ctx || !this.masterGain) return;
    const ctx = this.ctx;
    const t = ctx.currentTime;
    const baseFreq = (isRare ? 660 : 520) * Math.pow(1.08, Math.min(8, combo - 1));

    const playNote = (freq: number, offset: number, dur: number) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = isRare ? 'triangle' : 'sine';
      osc.frequency.setValueAtTime(freq, t + offset);
      gain.gain.setValueAtTime(0.001, t + offset);
      gain.gain.linearRampToValueAtTime(0.11, t + offset + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.001, t + offset + dur);
      osc.connect(gain);
      gain.connect(this.masterGain!);
      osc.start(t + offset);
      osc.stop(t + offset + dur + 0.02);
    };

    playNote(baseFreq, 0, 0.14);
    playNote(baseFreq * 1.5, 0.06, 0.18);
  }

  public playLevelUpSound(): void {
    if (!this.enabled || !this.ctx || !this.masterGain) return;
    const ctx = this.ctx;
    const t = ctx.currentTime;
    const notes = [523.25, 659.25, 783.99, 1046.5];
    notes.forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      const start = t + idx * 0.08;
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, start);
      gain.gain.setValueAtTime(0.001, start);
      gain.gain.linearRampToValueAtTime(0.12, start + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.001, start + 0.24);
      osc.connect(gain);
      gain.connect(this.masterGain!);
      osc.start(start);
      osc.stop(start + 0.26);
    });
  }

  public playJumpPadSound(): void {
    if (!this.enabled || !this.ctx || !this.masterGain) return;
    const ctx = this.ctx;
    const t = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(190, t);
    osc.frequency.exponentialRampToValueAtTime(760, t + 0.24);
    gain.gain.setValueAtTime(0.001, t);
    gain.gain.linearRampToValueAtTime(0.08, t + 0.03);
    gain.gain.exponentialRampToValueAtTime(0.001, t + 0.26);
    osc.connect(gain);
    gain.connect(this.masterGain);
    osc.start(t);
    osc.stop(t + 0.28);
  }

  public playHighFiveSound(): void {
    if (!this.enabled || !this.ctx || !this.masterGain) return;
    const ctx = this.ctx;
    const t = ctx.currentTime;
    const notes = [440, 659.25];
    notes.forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      const start = t + idx * 0.07;
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, start);
      gain.gain.setValueAtTime(0.001, start);
      gain.gain.linearRampToValueAtTime(0.12, start + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.001, start + 0.16);
      osc.connect(gain);
      gain.connect(this.masterGain!);
      osc.start(start);
      osc.stop(start + 0.18);
    });
  }

  public dispose(): void {
    if (this.ctx) {
      void this.ctx.close();
      this.ctx = null;
    }
  }
}
