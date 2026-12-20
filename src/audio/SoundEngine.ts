import type { AircraftId, CameraMode, ExplosionKind } from '../types/sim';
import type { FlightPhysics } from '../aircraft/FlightPhysics';

export class SoundEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;

  // Bushcat piston engine bus
  private bushGain: GainNode | null = null;
  private bushFilter: BiquadFilterNode | null = null;
  private bushMain: OscillatorNode | null = null;
  private bushHarm: OscillatorNode | null = null;
  private bushSub: OscillatorNode | null = null;
  private bushLfo: OscillatorNode | null = null;

  // Fighter Jet turbofan + afterburner bus
  private jetGain: GainNode | null = null;
  private jetWhineOsc: OscillatorNode | null = null;
  private jetWhineOsc2: OscillatorNode | null = null;
  private jetWhineGain: GainNode | null = null;
  private jetRoarFilter: BiquadFilterNode | null = null;
  private jetRoarGain: GainNode | null = null;
  private abGain: GainNode | null = null;
  private abFilter: BiquadFilterNode | null = null;

  // Alien X-09 grav-plasma harmonic bus
  private alienGain: GainNode | null = null;
  private alienOscA: OscillatorNode | null = null;
  private alienOscB: OscillatorNode | null = null;
  private alienOscC: OscillatorNode | null = null;
  private alienShimmerOsc: OscillatorNode | null = null;
  private alienShimmerGain: GainNode | null = null;
  private alienLfo: OscillatorNode | null = null;

  // Seaplane twin-prop harmonic bus + water-spray noise
  private seaGain: GainNode | null = null;
  private seaOscA: OscillatorNode | null = null;
  private seaOscB: OscillatorNode | null = null;
  private seaFilter: BiquadFilterNode | null = null;
  private seaSprayGain: GainNode | null = null;

  // Helicopter main-rotor blade-slap + turboshaft whine bus
  private heliGain: GainNode | null = null;
  private heliSlapFilter: BiquadFilterNode | null = null;
  private heliSlapGain: GainNode | null = null;
  private heliLfo: OscillatorNode | null = null;
  private heliWhineOsc: OscillatorNode | null = null;

  // Heavy Bomber 4-engine deep rumble bus
  private bomberGain: GainNode | null = null;
  private bomberOscA: OscillatorNode | null = null;
  private bomberOscB: OscillatorNode | null = null;
  private bomberSub: OscillatorNode | null = null;
  private bomberRoarFilter: BiquadFilterNode | null = null;

  // Shared wind / turbulence / flap bus
  private windGain: GainNode | null = null;
  private windFilter: BiquadFilterNode | null = null;
  private flapGain: GainNode | null = null;

  private noiseBuffer: AudioBuffer | null = null;
  private muted = false;
  private initialized = false;
  private stallBeepTimer = 0;
  private gearSfxPlayed = false;

  public unlock(): void {
    if (this.initialized) {
      if (this.ctx && this.ctx.state === 'suspended') {
        void this.ctx.resume();
      }
      return;
    }

    const AudioCtx =
      window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;

    const ctx = new AudioCtx();
    this.ctx = ctx;

    const master = ctx.createGain();
    master.gain.value = this.muted ? 0 : 0.42;
    master.connect(ctx.destination);
    this.masterGain = master;

    // Shared 2s white noise buffer
    const sampleRate = ctx.sampleRate;
    const buffer = ctx.createBuffer(1, sampleRate * 2, sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
    this.noiseBuffer = buffer;

    // -----------------------------------------------------------------------
    // 1. Bushcat Piston / Propeller Bus
    // -----------------------------------------------------------------------
    const bushFilter = ctx.createBiquadFilter();
    bushFilter.type = 'lowpass';
    bushFilter.frequency.value = 180;
    bushFilter.Q.value = 1.6;
    const bushGain = ctx.createGain();
    bushGain.gain.value = 0;
    bushFilter.connect(bushGain);
    bushGain.connect(master);

    const bushMain = ctx.createOscillator();
    bushMain.type = 'sawtooth';
    bushMain.frequency.value = 54;
    const bmG = ctx.createGain();
    bmG.gain.value = 0.45;
    bushMain.connect(bmG);
    bmG.connect(bushFilter);
    bushMain.start();

    const bushHarm = ctx.createOscillator();
    bushHarm.type = 'triangle';
    bushHarm.frequency.value = 108;
    const bhG = ctx.createGain();
    bhG.gain.value = 0.25;
    bushHarm.connect(bhG);
    bhG.connect(bushFilter);
    bushHarm.start();

    const bushSub = ctx.createOscillator();
    bushSub.type = 'sine';
    bushSub.frequency.value = 27;
    const bsG = ctx.createGain();
    bsG.gain.value = 0.42;
    bushSub.connect(bsG);
    bsG.connect(bushFilter);
    bushSub.start();

    const bushLfo = ctx.createOscillator();
    bushLfo.type = 'sine';
    bushLfo.frequency.value = 18;
    const blG = ctx.createGain();
    blG.gain.value = 0.04;
    bushLfo.connect(blG);
    blG.connect(bushGain.gain);
    bushLfo.start();

    this.bushFilter = bushFilter;
    this.bushGain = bushGain;
    this.bushMain = bushMain;
    this.bushHarm = bushHarm;
    this.bushSub = bushSub;
    this.bushLfo = bushLfo;

    // -----------------------------------------------------------------------
    // 2. Fighter Jet Turbofan + Afterburner Bus
    // -----------------------------------------------------------------------
    const jetGain = ctx.createGain();
    jetGain.gain.value = 0;
    jetGain.connect(master);
    this.jetGain = jetGain;

    const jetWhineGain = ctx.createGain();
    jetWhineGain.gain.value = 0.08;
    jetWhineGain.connect(jetGain);
    this.jetWhineGain = jetWhineGain;

    const jetWhineOsc = ctx.createOscillator();
    jetWhineOsc.type = 'sine';
    jetWhineOsc.frequency.value = 520;
    jetWhineOsc.connect(jetWhineGain);
    jetWhineOsc.start();
    this.jetWhineOsc = jetWhineOsc;

    const jetWhineOsc2 = ctx.createOscillator();
    jetWhineOsc2.type = 'triangle';
    jetWhineOsc2.frequency.value = 1040;
    const jw2g = ctx.createGain();
    jw2g.gain.value = 0.25;
    jetWhineOsc2.connect(jw2g);
    jw2g.connect(jetWhineGain);
    jetWhineOsc2.start();
    this.jetWhineOsc2 = jetWhineOsc2;

    const jetNoise = ctx.createBufferSource();
    jetNoise.buffer = buffer;
    jetNoise.loop = true;
    const jetRoarFilter = ctx.createBiquadFilter();
    jetRoarFilter.type = 'bandpass';
    jetRoarFilter.frequency.value = 320;
    jetRoarFilter.Q.value = 0.65;
    const jetRoarGain = ctx.createGain();
    jetRoarGain.gain.value = 0.25;
    jetNoise.connect(jetRoarFilter);
    jetRoarFilter.connect(jetRoarGain);
    jetRoarGain.connect(jetGain);
    jetNoise.start();
    this.jetRoarFilter = jetRoarFilter;
    this.jetRoarGain = jetRoarGain;

    // Afterburner crackling sub-bass roar
    const abNoise = ctx.createBufferSource();
    abNoise.buffer = buffer;
    abNoise.loop = true;
    const abFilter = ctx.createBiquadFilter();
    abFilter.type = 'lowpass';
    abFilter.frequency.value = 190;
    abFilter.Q.value = 2.0;
    const abGain = ctx.createGain();
    abGain.gain.value = 0;
    abNoise.connect(abFilter);
    abFilter.connect(abGain);
    abGain.connect(jetGain);
    abNoise.start();
    this.abFilter = abFilter;
    this.abGain = abGain;

    // -----------------------------------------------------------------------
    // 3. Alien X-09 Grav-Plasma Harmonic Bus
    // -----------------------------------------------------------------------
    const alienGain = ctx.createGain();
    alienGain.gain.value = 0;
    alienGain.connect(master);
    this.alienGain = alienGain;

    const alienFilter = ctx.createBiquadFilter();
    alienFilter.type = 'lowpass';
    alienFilter.frequency.value = 1400;
    alienFilter.Q.value = 1.4;
    alienFilter.connect(alienGain);

    const alienOscA = ctx.createOscillator();
    alienOscA.type = 'sine';
    alienOscA.frequency.value = 110;
    const aaG = ctx.createGain();
    aaG.gain.value = 0.28;
    alienOscA.connect(aaG);
    aaG.connect(alienFilter);
    alienOscA.start();

    const alienOscB = ctx.createOscillator();
    alienOscB.type = 'triangle';
    alienOscB.frequency.value = 165.4;
    const abG = ctx.createGain();
    abG.gain.value = 0.2;
    alienOscB.connect(abG);
    abG.connect(alienFilter);
    alienOscB.start();

    const alienOscC = ctx.createOscillator();
    alienOscC.type = 'sine';
    alienOscC.frequency.value = 221.2;
    const acG = ctx.createGain();
    acG.gain.value = 0.14;
    alienOscC.connect(acG);
    acG.connect(alienFilter);
    alienOscC.start();

    const alienShimmerOsc = ctx.createOscillator();
    alienShimmerOsc.type = 'sine';
    alienShimmerOsc.frequency.value = 660;
    const alienShimmerGain = ctx.createGain();
    alienShimmerGain.gain.value = 0.03;
    alienShimmerOsc.connect(alienShimmerGain);
    alienShimmerGain.connect(alienGain);
    alienShimmerOsc.start();

    const alienLfo = ctx.createOscillator();
    alienLfo.type = 'sine';
    alienLfo.frequency.value = 5.5;
    const alG = ctx.createGain();
    alG.gain.value = 18;
    alienLfo.connect(alG);
    alG.connect(alienOscB.frequency);
    alienLfo.start();

    this.alienOscA = alienOscA;
    this.alienOscB = alienOscB;
    this.alienOscC = alienOscC;
    this.alienShimmerOsc = alienShimmerOsc;
    this.alienShimmerGain = alienShimmerGain;
    this.alienLfo = alienLfo;

    // -----------------------------------------------------------------------
    // 3b. Seaplane Twin-Prop Bus + Water Spray Wake Noise
    // -----------------------------------------------------------------------
    const seaGain = ctx.createGain();
    seaGain.gain.value = 0;
    const seaFilter = ctx.createBiquadFilter();
    seaFilter.type = 'lowpass';
    seaFilter.frequency.value = 340;
    seaFilter.Q.value = 1.1;
    seaFilter.connect(seaGain);
    seaGain.connect(master);

    const seaOscA = ctx.createOscillator();
    seaOscA.type = 'sawtooth';
    seaOscA.frequency.value = 62;
    const saG = ctx.createGain();
    saG.gain.value = 0.28;
    seaOscA.connect(saG);
    saG.connect(seaFilter);
    seaOscA.start();

    const seaOscB = ctx.createOscillator();
    seaOscB.type = 'triangle';
    seaOscB.frequency.value = 62.9;
    const sbG = ctx.createGain();
    sbG.gain.value = 0.24;
    seaOscB.connect(sbG);
    sbG.connect(seaFilter);
    seaOscB.start();

    const spraySrc = ctx.createBufferSource();
    spraySrc.buffer = buffer;
    spraySrc.loop = true;
    const sprayFilter = ctx.createBiquadFilter();
    sprayFilter.type = 'bandpass';
    sprayFilter.frequency.value = 820;
    sprayFilter.Q.value = 0.5;
    const seaSprayGain = ctx.createGain();
    seaSprayGain.gain.value = 0;
    spraySrc.connect(sprayFilter);
    sprayFilter.connect(seaSprayGain);
    seaSprayGain.connect(master);
    spraySrc.start();

    this.seaGain = seaGain;
    this.seaOscA = seaOscA;
    this.seaOscB = seaOscB;
    this.seaFilter = seaFilter;
    this.seaSprayGain = seaSprayGain;

    // -----------------------------------------------------------------------
    // 3c. Helicopter Rotor Blade-Slap + Turboshaft Whine Bus
    // -----------------------------------------------------------------------
    const heliGain = ctx.createGain();
    heliGain.gain.value = 0;
    heliGain.connect(master);

    const heliNoise = ctx.createBufferSource();
    heliNoise.buffer = buffer;
    heliNoise.loop = true;
    const heliSlapFilter = ctx.createBiquadFilter();
    heliSlapFilter.type = 'lowpass';
    heliSlapFilter.frequency.value = 240;
    heliSlapFilter.Q.value = 2.2;
    const heliSlapGain = ctx.createGain();
    heliSlapGain.gain.value = 0.3;
    heliNoise.connect(heliSlapFilter);
    heliSlapFilter.connect(heliSlapGain);
    heliSlapGain.connect(heliGain);
    heliNoise.start();

    const heliLfo = ctx.createOscillator();
    heliLfo.type = 'sine';
    heliLfo.frequency.value = 11.5;
    const hlG = ctx.createGain();
    hlG.gain.value = 0.22;
    heliLfo.connect(hlG);
    hlG.connect(heliSlapGain.gain);
    heliLfo.start();

    const heliWhineOsc = ctx.createOscillator();
    heliWhineOsc.type = 'sine';
    heliWhineOsc.frequency.value = 1280;
    const hwG = ctx.createGain();
    hwG.gain.value = 0.04;
    heliWhineOsc.connect(hwG);
    hwG.connect(heliGain);
    heliWhineOsc.start();

    this.heliGain = heliGain;
    this.heliSlapFilter = heliSlapFilter;
    this.heliSlapGain = heliSlapGain;
    this.heliLfo = heliLfo;
    this.heliWhineOsc = heliWhineOsc;

    // -----------------------------------------------------------------------
    // 3d. Heavy Bomber 4-Engine Deep Rumble Bus
    // -----------------------------------------------------------------------
    const bomberGain = ctx.createGain();
    bomberGain.gain.value = 0;
    const bomberRoarFilter = ctx.createBiquadFilter();
    bomberRoarFilter.type = 'lowpass';
    bomberRoarFilter.frequency.value = 260;
    bomberRoarFilter.Q.value = 1.2;
    bomberRoarFilter.connect(bomberGain);
    bomberGain.connect(master);

    const bomberOscA = ctx.createOscillator();
    bomberOscA.type = 'sawtooth';
    bomberOscA.frequency.value = 46;
    const boAG = ctx.createGain();
    boAG.gain.value = 0.24;
    bomberOscA.connect(boAG);
    boAG.connect(bomberRoarFilter);
    bomberOscA.start();

    const bomberOscB = ctx.createOscillator();
    bomberOscB.type = 'sawtooth';
    bomberOscB.frequency.value = 47.4;
    const boBG = ctx.createGain();
    boBG.gain.value = 0.22;
    bomberOscB.connect(boBG);
    boBG.connect(bomberRoarFilter);
    bomberOscB.start();

    const bomberSub = ctx.createOscillator();
    bomberSub.type = 'sine';
    bomberSub.frequency.value = 32;
    const boSubG = ctx.createGain();
    boSubG.gain.value = 0.36;
    bomberSub.connect(boSubG);
    boSubG.connect(bomberRoarFilter);
    bomberSub.start();

    const bomberNoise = ctx.createBufferSource();
    bomberNoise.buffer = buffer;
    bomberNoise.loop = true;
    const bnG = ctx.createGain();
    bnG.gain.value = 0.34;
    bomberNoise.connect(bnG);
    bnG.connect(bomberRoarFilter);
    bomberNoise.start();

    this.bomberGain = bomberGain;
    this.bomberOscA = bomberOscA;
    this.bomberOscB = bomberOscB;
    this.bomberSub = bomberSub;
    this.bomberRoarFilter = bomberRoarFilter;

    // -----------------------------------------------------------------------
    // 4. Shared Wind Rush + Turbulence + Flap Actuator
    // -----------------------------------------------------------------------
    const windSrc = ctx.createBufferSource();
    windSrc.buffer = buffer;
    windSrc.loop = true;
    const windFilter = ctx.createBiquadFilter();
    windFilter.type = 'bandpass';
    windFilter.frequency.value = 420;
    windFilter.Q.value = 0.85;
    const windGain = ctx.createGain();
    windGain.gain.value = 0;
    windSrc.connect(windFilter);
    windFilter.connect(windGain);
    windGain.connect(master);
    windSrc.start();
    this.windFilter = windFilter;
    this.windGain = windGain;

    const flapOsc = ctx.createOscillator();
    flapOsc.type = 'triangle';
    flapOsc.frequency.value = 420;
    const flapFilter = ctx.createBiquadFilter();
    flapFilter.type = 'bandpass';
    flapFilter.frequency.value = 480;
    flapFilter.Q.value = 2.0;
    const flapGain = ctx.createGain();
    flapGain.gain.value = 0;
    flapOsc.connect(flapFilter);
    flapFilter.connect(flapGain);
    flapGain.connect(master);
    flapOsc.start();
    this.flapGain = flapGain;

    this.initialized = true;
  }

  public setMuted(muted: boolean): void {
    this.muted = muted;
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(muted ? 0 : 0.42, this.ctx.currentTime, 0.04);
    }
  }

  public update(dt: number, physics: FlightPhysics, cameraMode: CameraMode): void {
    if (!this.initialized || !this.ctx || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    const isCockpit = cameraMode === 'cockpit';
    const spool = physics.crashed ? 0 : physics.engineSpool;
    const thr = physics.engineState === 'running' ? physics.throttle : 0;

    // Crossfade active aircraft engine synth bus
    if (this.bushGain && this.bushMain && this.bushHarm && this.bushSub && this.bushFilter && this.bushLfo) {
      const active = physics.aircraftId === 'bush' ? 1 : 0;
      const baseHz = 36 + spool * 14 + thr * 68 * spool;
      this.bushMain.frequency.setTargetAtTime(baseHz, now, 0.05);
      this.bushHarm.frequency.setTargetAtTime(baseHz * 2, now, 0.05);
      this.bushSub.frequency.setTargetAtTime(baseHz * 0.5, now, 0.05);
      this.bushLfo.frequency.setTargetAtTime(10 + thr * 28 * spool, now, 0.06);
      this.bushFilter.frequency.setTargetAtTime((isCockpit ? 210 : 320) + thr * (isCockpit ? 420 : 680), now, 0.06);
      this.bushGain.gain.setTargetAtTime(active * spool * (0.14 + thr * 0.28) * (isCockpit ? 0.82 : 1.0), now, 0.06);
    }

    if (this.jetGain && this.jetWhineOsc && this.jetWhineOsc2 && this.jetWhineGain && this.jetRoarFilter && this.jetRoarGain && this.abGain && this.abFilter) {
      const active = physics.aircraftId === 'fighter' ? 1 : 0;
      const n1 = spool * (0.28 + thr * 0.72);
      const whineHz = 360 + n1 * 1550;
      this.jetWhineOsc.frequency.setTargetAtTime(whineHz, now, 0.07);
      this.jetWhineOsc2.frequency.setTargetAtTime(whineHz * 1.98, now, 0.07);
      this.jetWhineGain.gain.setTargetAtTime(spool * (0.04 + n1 * 0.11) * (isCockpit ? 0.75 : 1.0), now, 0.06);
      this.jetRoarFilter.frequency.setTargetAtTime(220 + n1 * 1150, now, 0.06);
      this.jetRoarGain.gain.setTargetAtTime(spool * (0.08 + n1 * 0.34), now, 0.06);

      const ab = physics.afterburnerActive ? (physics.throttle - 0.8) / 0.2 : 0;
      this.abFilter.frequency.setTargetAtTime(160 + ab * 260, now, 0.05);
      this.abGain.gain.setTargetAtTime(ab * 0.42 * spool, now, 0.05);
      this.jetGain.gain.setTargetAtTime(active, now, 0.06);
    }

    if (this.alienGain && this.alienOscA && this.alienOscB && this.alienOscC && this.alienShimmerOsc && this.alienShimmerGain && this.alienLfo) {
      const active = physics.aircraftId === 'alien' ? 1 : 0;
      const gMod = Math.min(1.5, Math.abs(physics.gLoad - 1) * 0.25);
      const baseHz = 92 + spool * 34 + thr * 88 * spool + physics.mach * 45;
      this.alienOscA.frequency.setTargetAtTime(baseHz, now, 0.06);
      this.alienOscB.frequency.setTargetAtTime(baseHz * 1.502, now, 0.06);
      this.alienOscC.frequency.setTargetAtTime(baseHz * 2.008, now, 0.06);
      this.alienLfo.frequency.setTargetAtTime(4.0 + thr * 9.0 + gMod * 6.0, now, 0.08);
      this.alienShimmerOsc.frequency.setTargetAtTime(520 + physics.mach * 620 + gMod * 240, now, 0.07);
      this.alienShimmerGain.gain.setTargetAtTime(spool * (0.015 + thr * 0.045 + gMod * 0.03), now, 0.06);
      this.alienGain.gain.setTargetAtTime(active * spool * (0.18 + thr * 0.26) * (isCockpit ? 0.8 : 1.0), now, 0.06);
    }

    if (this.seaGain && this.seaOscA && this.seaOscB && this.seaFilter && this.seaSprayGain) {
      const active = physics.aircraftId === 'seaplane' ? 1 : 0;
      const baseHz = 44 + spool * 18 + thr * 52 * spool;
      this.seaOscA.frequency.setTargetAtTime(baseHz, now, 0.06);
      this.seaOscB.frequency.setTargetAtTime(baseHz * 1.015, now, 0.06);
      this.seaFilter.frequency.setTargetAtTime((isCockpit ? 240 : 380) + thr * 520, now, 0.07);
      this.seaGain.gain.setTargetAtTime(active * spool * (0.16 + thr * 0.28) * (isCockpit ? 0.8 : 1.0), now, 0.06);
      const waterSpdNorm = active && physics.onWater ? Math.min(1, physics.airspeedMs / 36) : 0;
      this.seaSprayGain.gain.setTargetAtTime(waterSpdNorm * 0.26, now, 0.08);
    }

    if (this.heliGain && this.heliSlapFilter && this.heliSlapGain && this.heliLfo && this.heliWhineOsc) {
      const active = physics.aircraftId === 'heli' ? 1 : 0;
      const load = 0.25 + thr * 0.75;
      this.heliLfo.frequency.setTargetAtTime(8.5 + spool * 4.5 + thr * 5.0, now, 0.08);
      this.heliSlapFilter.frequency.setTargetAtTime(160 + load * 260, now, 0.07);
      this.heliSlapGain.gain.setTargetAtTime(0.20 + load * 0.24, now, 0.07);
      this.heliWhineOsc.frequency.setTargetAtTime(1100 + spool * 320 + thr * 280, now, 0.08);
      this.heliGain.gain.setTargetAtTime(active * spool * (0.28 + load * 0.22) * (isCockpit ? 0.78 : 1.0), now, 0.06);
    }

    if (this.bomberGain && this.bomberOscA && this.bomberOscB && this.bomberSub && this.bomberRoarFilter) {
      const active = physics.aircraftId === 'bomber' ? 1 : 0;
      const baseHz = 36 + spool * 10 + thr * 28 * spool;
      this.bomberOscA.frequency.setTargetAtTime(baseHz, now, 0.09);
      this.bomberOscB.frequency.setTargetAtTime(baseHz * 1.031, now, 0.09);
      this.bomberSub.frequency.setTargetAtTime(baseHz * 0.65, now, 0.09);
      this.bomberRoarFilter.frequency.setTargetAtTime(150 + thr * 340, now, 0.08);
      this.bomberGain.gain.setTargetAtTime(active * spool * (0.24 + thr * 0.34) * (isCockpit ? 0.78 : 1.0), now, 0.08);
    }

    // Wind rush + audible cloud turbulence rumble
    if (this.windGain && this.windFilter) {
      const kts = physics.airspeedMs * 1.943844;
      const windNorm = Math.max(0, Math.min(1, kts / 320));
      const turbBoost = physics.cloudTurbulence * 0.22;
      const freq = 240 + windNorm * (isCockpit ? 780 : 1400) - turbBoost * 240;
      this.windFilter.frequency.setTargetAtTime(Math.max(120, freq), now, 0.08);
      const wGain = (windNorm * 0.34 + turbBoost) * (isCockpit ? 0.72 : 1.0);
      this.windGain.gain.setTargetAtTime(Math.min(0.48, wGain), now, 0.08);
    }

    // Flap actuator whine
    if (this.flapGain) {
      this.flapGain.gain.setTargetAtTime(physics.flapMoving ? 0.04 : 0.0, now, 0.03);
    }

    // Discrete event SFX triggers
    if (physics.engineStartSfx) {
      this.playEngineStart(physics.aircraftId);
      physics.engineStartSfx = false;
    }
    if (physics.engineStopSfx) {
      this.playEngineStop(physics.aircraftId);
      physics.engineStopSfx = false;
    }
    if (physics.gearCycleSfx && !this.gearSfxPlayed) {
      this.playGearCycle(physics.aircraftId === 'alien');
      physics.gearCycleSfx = false;
      this.gearSfxPlayed = true;
    } else if (!physics.gearMoving) {
      this.gearSfxPlayed = false;
    }
    if (physics.lastTouchdownChirp > 0.01) {
      this.playTireChirp(physics.lastTouchdownChirp);
      physics.lastTouchdownChirp = 0;
    }
    if (physics.birdStrikeSfx) {
      this.playBirdStrike();
      physics.birdStrikeSfx = false;
    }
    if (physics.sonicBoomEvent) {
      this.playSonicBoom();
      physics.sonicBoomEvent = false;
    }

    // Stall horn
    if (physics.isStalling && !this.muted) {
      this.stallBeepTimer -= dt;
      if (this.stallBeepTimer <= 0) {
        this.playStallBeep();
        this.stallBeepTimer = 0.26;
      }
    } else {
      this.stallBeepTimer = 0;
    }
  }

  public playEngineStart(id: AircraftId): void {
    if (!this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();

    if (id === 'alien') {
      osc.type = 'sine';
      osc.frequency.setValueAtTime(160, now);
      osc.frequency.exponentialRampToValueAtTime(980, now + 1.45);
      g.gain.setValueAtTime(0.001, now);
      g.gain.linearRampToValueAtTime(0.18, now + 0.5);
      g.gain.exponentialRampToValueAtTime(0.001, now + 1.65);
    } else if (id === 'fighter') {
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(120, now);
      osc.frequency.exponentialRampToValueAtTime(840, now + 2.2);
      g.gain.setValueAtTime(0.001, now);
      g.gain.linearRampToValueAtTime(0.14, now + 0.6);
      g.gain.exponentialRampToValueAtTime(0.001, now + 2.35);
    } else {
      // Piston starter crank
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(24, now);
      osc.frequency.linearRampToValueAtTime(62, now + 1.6);
      g.gain.setValueAtTime(0.08, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 1.85);
    }
    osc.connect(g);
    g.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 2.4);
  }

  public playEngineStop(id: AircraftId): void {
    if (!this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = id === 'alien' ? 'sine' : 'triangle';
    osc.frequency.setValueAtTime(id === 'fighter' ? 760 : id === 'alien' ? 620 : 95, now);
    osc.frequency.exponentialRampToValueAtTime(id === 'bush' ? 18 : 65, now + 1.6);
    g.gain.setValueAtTime(0.14, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 1.7);
    osc.connect(g);
    g.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 1.75);
  }

  public playGearCycle(isAlien: boolean): void {
    if (!this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    osc.type = isAlien ? 'sine' : 'triangle';
    osc.frequency.setValueAtTime(isAlien ? 320 : 190, now);
    osc.frequency.linearRampToValueAtTime(isAlien ? 540 : 145, now + 1.2);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.001, now);
    g.gain.linearRampToValueAtTime(0.06, now + 0.12);
    g.gain.exponentialRampToValueAtTime(0.001, now + 1.35);
    osc.connect(g);
    g.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 1.4);
  }

  public playSonicBoom(): void {
    if (!this.ctx || !this.masterGain || !this.noiseBuffer) return;
    const now = this.ctx.currentTime;

    const sub = this.ctx.createOscillator();
    sub.type = 'sine';
    sub.frequency.setValueAtTime(140, now);
    sub.frequency.exponentialRampToValueAtTime(28, now + 0.45);
    const sg = this.ctx.createGain();
    sg.gain.setValueAtTime(0.55, now);
    sg.gain.exponentialRampToValueAtTime(0.001, now + 0.5);
    sub.connect(sg);
    sg.connect(this.masterGain);
    sub.start(now);
    sub.stop(now + 0.55);

    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const lp = this.ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(2400, now);
    lp.frequency.exponentialRampToValueAtTime(180, now + 0.42);
    const ng = this.ctx.createGain();
    ng.gain.setValueAtTime(0.45, now);
    ng.gain.exponentialRampToValueAtTime(0.001, now + 0.48);
    src.connect(lp);
    lp.connect(ng);
    ng.connect(this.masterGain);
    src.start(now);
    src.stop(now + 0.5);
  }

  public playBirdStrike(): void {
    if (!this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;

    // Fuselage thump
    const thud = this.ctx.createOscillator();
    thud.type = 'sine';
    thud.frequency.setValueAtTime(115, now);
    thud.frequency.exponentialRampToValueAtTime(32, now + 0.22);
    const tg = this.ctx.createGain();
    tg.gain.setValueAtTime(0.48, now);
    tg.gain.exponentialRampToValueAtTime(0.001, now + 0.25);
    thud.connect(tg);
    tg.connect(this.masterGain);
    thud.start(now);
    thud.stop(now + 0.28);

    // Brief startled avian cry
    const cry = this.ctx.createOscillator();
    cry.type = 'sawtooth';
    cry.frequency.setValueAtTime(1950, now + 0.02);
    cry.frequency.exponentialRampToValueAtTime(1180, now + 0.18);
    const cg = this.ctx.createGain();
    cg.gain.setValueAtTime(0.04, now + 0.02);
    cg.gain.exponentialRampToValueAtTime(0.001, now + 0.2);
    cry.connect(cg);
    cg.connect(this.masterGain);
    cry.start(now + 0.02);
    cry.stop(now + 0.22);
  }

  public playExplosion(kind: ExplosionKind): void {
    if (!this.ctx || !this.masterGain || !this.noiseBuffer) return;
    const now = this.ctx.currentTime;

    if (kind === 'sonic') {
      // Iconic seismic-charge brief implosion pinch -> colossal bass drop!
      const pinch = this.ctx.createOscillator();
      pinch.type = 'sine';
      pinch.frequency.setValueAtTime(880, now);
      pinch.frequency.exponentialRampToValueAtTime(95, now + 0.17);
      const pg = this.ctx.createGain();
      pg.gain.setValueAtTime(0.22, now);
      pg.gain.exponentialRampToValueAtTime(0.001, now + 0.18);
      pinch.connect(pg);
      pg.connect(this.masterGain);
      pinch.start(now);
      pinch.stop(now + 0.19);

      const drop = this.ctx.createOscillator();
      drop.type = 'sawtooth';
      drop.frequency.setValueAtTime(185, now + 0.18);
      drop.frequency.exponentialRampToValueAtTime(24, now + 1.55);
      const lp = this.ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.setValueAtTime(1600, now + 0.18);
      lp.frequency.exponentialRampToValueAtTime(120, now + 1.5);
      const dg = this.ctx.createGain();
      dg.gain.setValueAtTime(0.65, now + 0.18);
      dg.gain.exponentialRampToValueAtTime(0.001, now + 1.65);
      drop.connect(lp);
      lp.connect(dg);
      dg.connect(this.masterGain);
      drop.start(now + 0.18);
      drop.stop(now + 1.7);
      return;
    }

    const triggerBlast = (offset: number, vol: number, dur: number) => {
      if (!this.ctx || !this.masterGain || !this.noiseBuffer) return;
      const t = now + offset;
      const sub = this.ctx.createOscillator();
      sub.type = 'sine';
      sub.frequency.setValueAtTime(kind === 'water' ? 95 : 130, t);
      sub.frequency.exponentialRampToValueAtTime(24, t + dur * 0.65);
      const sg = this.ctx.createGain();
      sg.gain.setValueAtTime(vol * 0.65, t);
      sg.gain.exponentialRampToValueAtTime(0.001, t + dur * 0.7);
      sub.connect(sg);
      sg.connect(this.masterGain);
      sub.start(t);
      sub.stop(t + dur * 0.72);

      const src = this.ctx.createBufferSource();
      src.buffer = this.noiseBuffer;
      const filter = this.ctx.createBiquadFilter();
      filter.type = kind === 'water' ? 'bandpass' : 'lowpass';
      filter.frequency.setValueAtTime(kind === 'water' ? 1400 : 2100, t);
      filter.frequency.exponentialRampToValueAtTime(kind === 'water' ? 320 : 140, t + dur);
      const ng = this.ctx.createGain();
      ng.gain.setValueAtTime(vol * 0.58, t);
      ng.gain.exponentialRampToValueAtTime(0.001, t + dur);
      src.connect(filter);
      filter.connect(ng);
      ng.connect(this.masterGain);
      src.start(t);
      src.stop(t + dur + 0.05);
    };

    if (kind === 'incendiary') {
      // Massive 3-wave staggered JP-8 fuel fireball conflagration
      triggerBlast(0.0, 0.95, 1.4);
      triggerBlast(0.24, 0.75, 1.25);
      triggerBlast(0.52, 0.6, 1.15);
    } else if (kind === 'water') {
      triggerBlast(0.0, 0.75, 1.35);
    } else {
      triggerBlast(0.0, 0.78, 1.1);
    }
  }

  private playTireChirp(intensity: number): void {
    if (!this.ctx || !this.masterGain || !this.noiseBuffer) return;
    const now = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(1650 + intensity * 650, now);
    bp.frequency.exponentialRampToValueAtTime(1100, now + 0.14);
    bp.Q.value = 6.5;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.001, now);
    g.gain.linearRampToValueAtTime(0.28 * intensity, now + 0.015);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.16);
    src.connect(bp);
    bp.connect(g);
    g.connect(this.masterGain);
    src.start(now);
    src.stop(now + 0.18);
  }

  private playStallBeep(): void {
    if (!this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    osc.type = 'square';
    osc.frequency.value = 880;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.001, now);
    g.gain.linearRampToValueAtTime(0.075, now + 0.01);
    g.gain.setValueAtTime(0.075, now + 0.11);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.13);
    osc.connect(g);
    g.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.14);
  }

  public playWeaponFire(weaponId: string): void {
    if (!this.ctx || !this.masterGain || this.muted) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();

    if (weaponId === 'bush_mg') {
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(190, now);
      osc.frequency.exponentialRampToValueAtTime(65, now + 0.06);
      g.gain.setValueAtTime(0.09, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.065);
      osc.connect(g); g.connect(this.masterGain); osc.start(now); osc.stop(now + 0.07);
    } else if (weaponId === 'fighter_vulcan') {
      osc.type = 'square';
      osc.frequency.setValueAtTime(140, now);
      osc.frequency.exponentialRampToValueAtTime(52, now + 0.04);
      g.gain.setValueAtTime(0.07, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.045);
      osc.connect(g); g.connect(this.masterGain); osc.start(now); osc.stop(now + 0.05);
    } else if (weaponId === 'alien_plasma') {
      osc.type = 'sine';
      osc.frequency.setValueAtTime(980, now);
      osc.frequency.exponentialRampToValueAtTime(240, now + 0.08);
      g.gain.setValueAtTime(0.085, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.09);
      osc.connect(g); g.connect(this.masterGain); osc.start(now); osc.stop(now + 0.095);
    } else if (weaponId === 'alien_beam' || weaponId === 'alien_arc') {
      osc.type = weaponId === 'alien_arc' ? 'sawtooth' : 'triangle';
      osc.frequency.setValueAtTime(weaponId === 'alien_arc' ? 1420 : 620, now);
      osc.frequency.exponentialRampToValueAtTime(190, now + 0.28);
      g.gain.setValueAtTime(0.16, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.3);
      osc.connect(g); g.connect(this.masterGain); osc.start(now); osc.stop(now + 0.32);
    } else if (weaponId === 'seaplane_cannon') {
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(220, now);
      osc.frequency.exponentialRampToValueAtTime(70, now + 0.075);
      g.gain.setValueAtTime(0.09, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.08);
      osc.connect(g); g.connect(this.masterGain); osc.start(now); osc.stop(now + 0.085);
    } else if (weaponId === 'heli_chaingun') {
      osc.type = 'square';
      osc.frequency.setValueAtTime(98, now);
      osc.frequency.exponentialRampToValueAtTime(38, now + 0.07);
      g.gain.setValueAtTime(0.11, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.075);
      osc.connect(g); g.connect(this.masterGain); osc.start(now); osc.stop(now + 0.08);
    } else if (weaponId === 'bomber_flak') {
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(125, now);
      osc.frequency.exponentialRampToValueAtTime(42, now + 0.14);
      g.gain.setValueAtTime(0.14, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.15);
      osc.connect(g); g.connect(this.masterGain); osc.start(now); osc.stop(now + 0.16);
    } else if (weaponId === 'bomber_carpet' || weaponId === 'bomber_moab' || weaponId === 'seaplane_depth') {
      osc.type = 'sine';
      osc.frequency.setValueAtTime(weaponId === 'bomber_moab' ? 540 : 680, now);
      osc.frequency.exponentialRampToValueAtTime(140, now + 0.55);
      g.gain.setValueAtTime(0.11, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.58);
      osc.connect(g); g.connect(this.masterGain); osc.start(now); osc.stop(now + 0.6);
    } else {
      // Rocket / Missile / Bomb / Singularity launch whoosh
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(weaponId === 'alien_singularity' ? 420 : weaponId === 'heli_hellfire' ? 360 : 280, now);
      osc.frequency.exponentialRampToValueAtTime(weaponId === 'bush_napalm' ? 110 : 75, now + 0.32);
      g.gain.setValueAtTime(0.14, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.35);
      osc.connect(g); g.connect(this.masterGain); osc.start(now); osc.stop(now + 0.37);
    }
  }

  public playRingPass(combo: number): void {
    if (!this.ctx || !this.masterGain || this.muted) return;
    const now = this.ctx.currentTime;
    const base = 523.25 * Math.pow(1.08, Math.min(8, combo));
    [1, 1.25, 1.5].forEach((mult, idx) => {
      if (!this.ctx || !this.masterGain) return;
      const osc = this.ctx.createOscillator();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(base * mult, now + idx * 0.055);
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.001, now + idx * 0.055);
      g.gain.linearRampToValueAtTime(0.095, now + idx * 0.055 + 0.015);
      g.gain.exponentialRampToValueAtTime(0.001, now + idx * 0.055 + 0.28);
      osc.connect(g); g.connect(this.masterGain);
      osc.start(now + idx * 0.055);
      osc.stop(now + idx * 0.055 + 0.3);
    });
  }

  public playCourseComplete(): void {
    if (!this.ctx || !this.masterGain || this.muted) return;
    const now = this.ctx.currentTime;
    [523.25, 659.25, 783.99, 1046.5].forEach((hz, idx) => {
      if (!this.ctx || !this.masterGain) return;
      const osc = this.ctx.createOscillator();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(hz, now + idx * 0.11);
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.001, now + idx * 0.11);
      g.gain.linearRampToValueAtTime(0.11, now + idx * 0.11 + 0.02);
      g.gain.exponentialRampToValueAtTime(0.001, now + idx * 0.11 + 0.55);
      osc.connect(g); g.connect(this.masterGain);
      osc.start(now + idx * 0.11);
      osc.stop(now + idx * 0.11 + 0.58);
    });
  }

  public playTargetLock(): void {
    if (!this.ctx || !this.masterGain || this.muted) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    osc.type = 'square';
    osc.frequency.setValueAtTime(1320, now);
    osc.frequency.setValueAtTime(1760, now + 0.05);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.055, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.12);
    osc.connect(g); g.connect(this.masterGain); osc.start(now); osc.stop(now + 0.13);
  }

  public playHitConfirm(): void {
    if (!this.ctx || !this.masterGain || this.muted) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(2100, now);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.045, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.045);
    osc.connect(g); g.connect(this.masterGain); osc.start(now); osc.stop(now + 0.05);
  }

  public playRadioPing(): void {
    if (!this.ctx || !this.masterGain || this.muted) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(880, now);
    osc.frequency.setValueAtTime(1174, now + 0.07);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.07, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.16);
    osc.connect(g); g.connect(this.masterGain); osc.start(now); osc.stop(now + 0.18);
  }

  public dispose(): void {
    if (this.ctx) {
      void this.ctx.close();
      this.ctx = null;
    }
    this.initialized = false;
  }
}
