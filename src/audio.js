export class F1AudioEngine {
  constructor() {
    this.ctx = null;
    this.initialized = false;
    this.muted = false;
    this.lastGearNum = 0;
    this.lastLitLights = 0;
    this.blipBoost = 0; // Downshift rev-match blip

    const unlock = () => {
      this.init();
      if (this.ctx && this.ctx.state === 'suspended') {
        this.ctx.resume().catch(() => {});
      }
    };
    window.addEventListener('keydown', unlock, { passive: true });
    window.addEventListener('pointerdown', unlock, { passive: true });
  }

  init() {
    if (this.initialized) return;
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;

    this.ctx = new AudioCtx();
    this.initialized = true;

    // Master gain + gentle dynamics compressor to keep screaming high RPMs punchy & clean
    this.compressor = this.ctx.createDynamicsCompressor();
    this.compressor.threshold.value = -14;
    this.compressor.knee.value = 18;
    this.compressor.ratio.value = 6;
    this.compressor.attack.value = 0.003;
    this.compressor.release.value = 0.12;

    this.masterGain = this.ctx.createGain();
    this.masterGain.gain.value = 0.28;
    this.compressor.connect(this.masterGain).connect(this.ctx.destination);

    // Custom PeriodicWave modeled after a multi-cylinder F1 exhaust pulse train
    const real = new Float32Array([0, 0.85, 0.52, 0.72, 0.34, 0.48, 0.22, 0.30, 0.14, 0.18, 0.09, 0.11, 0.06]);
    const imag = new Float32Array(real.length);
    const f1Wave = this.ctx.createPeriodicWave(real, imag, { disableNormalization: false });

    // Exhaust manifold soft overdrive (creates metallic F1 scream harmonics)
    const shaper = this.ctx.createWaveShaper();
    const curve = new Float32Array(512);
    for (let i = 0; i < 512; i++) {
      const x = (i * 2) / 512 - 1;
      curve[i] = Math.tanh(x * 2.8) * 0.88 + Math.sin(x * Math.PI) * 0.12;
    }
    shaper.curve = curve;

    // Dual Exhaust Formant Resonators (gives the iconic "WAAAH-EEEE!" F1 scream as RPM sweeps through!)
    this.formant1 = this.ctx.createBiquadFilter();
    this.formant1.type = 'peaking';
    this.formant1.frequency.value = 680;
    this.formant1.Q.value = 2.6;
    this.formant1.gain.value = 7.0;

    this.formant2 = this.ctx.createBiquadFilter();
    this.formant2.type = 'peaking';
    this.formant2.frequency.value = 1650;
    this.formant2.Q.value = 3.0;
    this.formant2.gain.value = 6.5;

    this.engineLowpass = this.ctx.createBiquadFilter();
    this.engineLowpass.type = 'lowpass';
    this.engineLowpass.frequency.value = 2600;
    this.engineLowpass.Q.value = 1.2;

    this.engineGain = this.ctx.createGain();
    this.engineGain.gain.value = 0.0;

    // 4-oscillator F1 V10/V8 high-RPM engine core:
    // - Sub-firing pulse (0.5x): mechanical cylinder throb
    // - Primary firing fundamental (1.0x): core F1 scream
    // - Slightly detuned twin bank (1.006x): V-engine twin exhaust bank chorus!
    // - Straight-cut gearbox / 2nd harmonic scream (2.0x): crisp top-end wail
    this.oscHalf = this.ctx.createOscillator();
    this.oscHalf.type = 'sawtooth';

    this.oscBankL = this.ctx.createOscillator();
    this.oscBankL.setPeriodicWave(f1Wave);

    this.oscBankR = this.ctx.createOscillator();
    this.oscBankR.setPeriodicWave(f1Wave);

    this.oscScream = this.ctx.createOscillator();
    this.oscScream.type = 'triangle';

    const gHalf = this.ctx.createGain(); gHalf.gain.value = 0.34;
    const gBankL = this.ctx.createGain(); gBankL.gain.value = 0.48;
    const gBankR = this.ctx.createGain(); gBankR.gain.value = 0.44;
    this.gScream = this.ctx.createGain(); this.gScream.gain.value = 0.14;

    this.oscHalf.connect(gHalf).connect(shaper);
    this.oscBankL.connect(gBankL).connect(shaper);
    this.oscBankR.connect(gBankR).connect(shaper);
    this.oscScream.connect(this.gScream).connect(shaper);

    shaper
      .connect(this.formant1)
      .connect(this.formant2)
      .connect(this.engineLowpass)
      .connect(this.engineGain)
      .connect(this.compressor);

    this.oscHalf.start();
    this.oscBankL.start();
    this.oscBankR.start();
    this.oscScream.start();

    // Shared white noise buffer for exhaust crackle, wind, curb & tire slip
    const bufLen = this.ctx.sampleRate * 2;
    const noiseBuf = this.ctx.createBuffer(1, bufLen, this.ctx.sampleRate);
    const data = noiseBuf.getChannelData(0);
    for (let i = 0; i < bufLen; i++) data[i] = Math.random() * 2 - 1;

    // Exhaust high-velocity gas rasp (gives gritty realism to high RPM scream)
    this.raspSrc = this.ctx.createBufferSource();
    this.raspSrc.buffer = noiseBuf;
    this.raspSrc.loop = true;
    this.raspFilter = this.ctx.createBiquadFilter();
    this.raspFilter.type = 'bandpass';
    this.raspFilter.frequency.value = 1200;
    this.raspFilter.Q.value = 1.8;
    this.raspGain = this.ctx.createGain();
    this.raspGain.gain.value = 0.0;
    this.raspSrc.connect(this.raspFilter).connect(this.raspGain).connect(this.compressor);
    this.raspSrc.start();

    // Wind & DRS aero rush
    this.windSrc = this.ctx.createBufferSource();
    this.windSrc.buffer = noiseBuf;
    this.windSrc.loop = true;
    this.windFilter = this.ctx.createBiquadFilter();
    this.windFilter.type = 'bandpass';
    this.windFilter.frequency.value = 600;
    this.windFilter.Q.value = 0.8;
    this.windGain = this.ctx.createGain();
    this.windGain.gain.value = 0;
    this.windSrc.connect(this.windFilter).connect(this.windGain).connect(this.compressor);
    this.windSrc.start();

    // Curb / Grass rumble
    this.surfaceSrc = this.ctx.createBufferSource();
    this.surfaceSrc.buffer = noiseBuf;
    this.surfaceSrc.loop = true;
    this.surfaceFilter = this.ctx.createBiquadFilter();
    this.surfaceFilter.type = 'lowpass';
    this.surfaceFilter.frequency.value = 150;
    this.surfaceGain = this.ctx.createGain();
    this.surfaceGain.gain.value = 0;
    this.surfaceSrc.connect(this.surfaceFilter).connect(this.surfaceGain).connect(this.compressor);
    this.surfaceSrc.start();

    // Tire scrub on extreme slip
    this.screechSrc = this.ctx.createBufferSource();
    this.screechSrc.buffer = noiseBuf;
    this.screechSrc.loop = true;
    this.screechFilter = this.ctx.createBiquadFilter();
    this.screechFilter.type = 'bandpass';
    this.screechFilter.frequency.value = 1500;
    this.screechFilter.Q.value = 6.0;
    this.screechGain = this.ctx.createGain();
    this.screechGain.gain.value = 0;
    this.screechSrc.connect(this.screechFilter).connect(this.screechGain).connect(this.compressor);
    this.screechSrc.start();
  }

  toggleMute() {
    this.muted = !this.muted;
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(this.muted ? 0 : 0.28, this.ctx.currentTime, 0.04);
    }
    return this.muted;
  }

  playBeep(freq = 760, duration = 0.12, volume = 0.22) {
    if (!this.initialized || this.muted || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(freq, now);
    g.gain.setValueAtTime(0.001, now);
    g.gain.linearRampToValueAtTime(volume, now + 0.01);
    g.gain.exponentialRampToValueAtTime(0.001, now + duration);
    osc.connect(g).connect(this.masterGain);
    osc.start(now);
    osc.stop(now + duration + 0.02);
  }

  playUpshiftCut() {
    if (!this.initialized || this.muted || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    // Crisp 35ms F1 seamless-shift ignition cut
    this.engineGain.gain.setTargetAtTime(0.05, now, 0.005);
    this.engineGain.gain.setTargetAtTime(0.28, now + 0.035, 0.02);
  }

  playCollisionThud(intensity = 0.5) {
    if (!this.initialized || this.muted || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    if (this._lastHitTime && now - this._lastHitTime < 0.18) return;
    this._lastHitTime = now;

    const vol = Math.min(0.55, 0.20 + intensity * 0.32);
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(115 + intensity * 40, now);
    osc.frequency.exponentialRampToValueAtTime(32, now + 0.14);
    g.gain.setValueAtTime(vol, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.16);
    osc.connect(g).connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.18);
  }

  updateStartLights(litCount, isLightsOut) {
    if (isLightsOut && this.lastLitLights > 0) {
      this.playBeep(1180, 0.32, 0.28);
      this.lastLitLights = 0;
    } else if (litCount > this.lastLitLights) {
      this.playBeep(740, 0.12, 0.20);
      this.lastLitLights = litCount;
    }
  }

  update(telemetry, throttle, speedAbs) {
    if (!this.initialized || this.muted || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;

    const gearNum = Number(telemetry.gear) || 0;
    if (gearNum > 0 && this.lastGearNum > 0 && gearNum !== this.lastGearNum) {
      if (gearNum > this.lastGearNum) {
        this.playUpshiftCut();
      } else {
        // Authentic F1 downshift rev-match blip!
        this.blipBoost = 0.22;
      }
    }
    this.lastGearNum = gearNum;
    this.blipBoost *= 0.86;

    // Authentic F1 high-RPM range:
    // Idle ~4,500 RPM (220 Hz) -> Racing powerband 11,000–18,000 RPM (540–980 Hz!)
    const rpm = Math.max(0.12, Math.min(1.05, telemetry.rpmRatio + this.blipBoost));
    const isIdle = gearNum === 0 && speedAbs < 2;
    const firingFreq = isIdle
      ? 185 + Math.sin(now * 28) * 6
      : 270 + Math.pow(rpm, 1.15) * 680 + (telemetry.drs ? 38 : 0);

    // Rapid pitch tracking so gear shifts snap cleanly like a real F1 sequential gearbox
    const tc = 0.022;
    this.oscHalf.frequency.setTargetAtTime(firingFreq * 0.5, now, tc);
    this.oscBankL.frequency.setTargetAtTime(firingFreq, now, tc);
    this.oscBankR.frequency.setTargetAtTime(firingFreq * 1.007, now, tc); // Twin V-bank chorus
    this.oscScream.frequency.setTargetAtTime(firingFreq * 2.0, now, tc);

    // Top-end harmonic scream blooms above 65% RPM
    const topEndScream = Math.max(0, (rpm - 0.55) * 0.42);
    this.gScream.gain.setTargetAtTime(0.06 + topEndScream, now, 0.04);

    // Open up exhaust filter aggressively under full throttle & high RPM
    const cutoff = isIdle ? 900 : (1400 + rpm * 2800 + throttle * 900);
    this.engineLowpass.frequency.setTargetAtTime(cutoff, now, 0.03);

    const targetGain = isIdle ? 0.11 : (0.15 + throttle * 0.12 + rpm * 0.10);
    this.engineGain.gain.setTargetAtTime(targetGain, now, 0.03);

    // High-velocity exhaust gas rasp scales with RPM & throttle
    this.raspFilter.frequency.setTargetAtTime(750 + rpm * 1650, now, 0.04);
    this.raspGain.gain.setTargetAtTime(isIdle ? 0.015 : (0.04 + throttle * 0.07 + rpm * 0.05), now, 0.04);

    // Wind & DRS aero rush
    const speedNorm = Math.min(1, speedAbs / 85);
    const windVol = speedNorm * speedNorm * (telemetry.drs ? 0.18 : 0.08);
    this.windGain.gain.setTargetAtTime(windVol, now, 0.06);
    this.windFilter.frequency.setTargetAtTime(480 + speedNorm * 1200 + (telemetry.drs ? 450 : 0), now, 0.06);

    // Surface rumble (CURB or GRASS)
    if (telemetry.surface === 'CURB' && speedAbs > 3) {
      const rumble = 0.16 * Math.min(1, speedAbs / 30) * (0.6 + 0.4 * Math.sin(now * 60));
      this.surfaceFilter.frequency.setTargetAtTime(140, now, 0.03);
      this.surfaceGain.gain.setTargetAtTime(rumble, now, 0.03);
    } else if (telemetry.surface === 'GRASS' && speedAbs > 2) {
      this.surfaceFilter.frequency.setTargetAtTime(420, now, 0.05);
      this.surfaceGain.gain.setTargetAtTime(0.12 * Math.min(1, speedAbs / 25), now, 0.05);
    } else {
      this.surfaceGain.gain.setTargetAtTime(0, now, 0.06);
    }

    // Tire scrub sound when pushing lateral grip limit
    const slip = telemetry.slip || 0;
    if (telemetry.surface === 'TRACK' && slip > 0.42 && speedAbs > 14) {
      const sVol = Math.min(0.11, (slip - 0.42) * 0.18);
      this.screechGain.gain.setTargetAtTime(sVol, now, 0.04);
      this.screechFilter.frequency.setTargetAtTime(1350 + slip * 350, now, 0.05);
    } else {
      this.screechGain.gain.setTargetAtTime(0, now, 0.06);
    }
  }
}
