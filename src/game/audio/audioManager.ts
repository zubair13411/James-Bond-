import type { AudioSettings, WeatherMode } from '../../shared/types/atlas';
import { getRoadSurfaceProfile } from '../vehicle/roadSurface';

/**
 * Procedural Web Audio API soundscape manager.
 * Zero external audio files / zero 404s. All ambience, footsteps, rain,
 * door transitions, and UI cues are synthesized on demand after user gesture.
 */
export interface DialogueSpeechBoundary {
  charIndex: number;
  charLength: number;
  elapsedTime: number;
}

export interface DialogueSpeechHandlers {
  onBoundary?: (boundary: DialogueSpeechBoundary) => void;
  onEnd?: () => void;
}

export class AtlasAudioManager {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private envGain: GainNode | null = null;
  private fxGain: GainNode | null = null;
  private musicGain: GainNode | null = null;
  private rainGain: GainNode | null = null;
  private cityGain: GainNode | null = null;
  private settings: AudioSettings = {
    master: 0.75,
    music: 0.35,
    dialogue: 0.9,
    environment: 0.65,
    effects: 0.75,
    muted: false,
  };
  private started = false;
  private dialogueUtterance: SpeechSynthesisUtterance | null = null;

  public unlock(): void {
    if (typeof window === 'undefined') return;
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;
      try {
        this.ctx = new AudioCtx();
        this.masterGain = this.ctx.createGain();
        this.envGain = this.ctx.createGain();
        this.fxGain = this.ctx.createGain();
        this.musicGain = this.ctx.createGain();
        this.rainGain = this.ctx.createGain();
        this.cityGain = this.ctx.createGain();

        this.envGain.connect(this.masterGain);
        this.fxGain.connect(this.masterGain);
        this.musicGain.connect(this.masterGain);
        this.masterGain.connect(this.ctx.destination);

        this.startAmbienceBeds();
        this.applySettings(this.settings);
        this.started = true;
      } catch {
        // Silently ignore in headless environments blocking audio
      }
    }
    if (this.ctx && this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => undefined);
    }
  }

  private createNoiseBuffer(durationSec = 2.0): AudioBuffer | null {
    if (!this.ctx) return null;
    const sampleRate = this.ctx.sampleRate;
    const length = Math.floor(sampleRate * durationSec);
    const buffer = this.ctx.createBuffer(1, length, sampleRate);
    const data = buffer.getChannelData(0);
    let lastOut = 0;
    for (let i = 0; i < length; i++) {
      const white = Math.random() * 2 - 1;
      data[i] = (lastOut + 0.04 * white) / 1.04;
      lastOut = data[i];
      data[i] *= 2.5;
    }
    return buffer;
  }

  private startAmbienceBeds(): void {
    if (!this.ctx || !this.envGain || !this.cityGain || !this.rainGain || !this.musicGain) return;
    const noiseBuf = this.createNoiseBuffer(3.0);
    if (!noiseBuf) return;

    // Subtle city rumble / wind bed
    const citySrc = this.ctx.createBufferSource();
    citySrc.buffer = noiseBuf;
    citySrc.loop = true;
    const cityFilter = this.ctx.createBiquadFilter();
    cityFilter.type = 'lowpass';
    cityFilter.frequency.value = 180;
    this.cityGain.gain.value = 0.08;
    citySrc.connect(cityFilter);
    cityFilter.connect(this.cityGain);
    this.cityGain.connect(this.envGain);
    citySrc.start();

    // Rain bed (band-passed noise, scaled by weather)
    const rainSrc = this.ctx.createBufferSource();
    rainSrc.buffer = noiseBuf;
    rainSrc.loop = true;
    const rainFilter = this.ctx.createBiquadFilter();
    rainFilter.type = 'bandpass';
    rainFilter.frequency.value = 1200;
    rainFilter.Q.value = 0.6;
    this.rainGain.gain.value = 0.0;
    rainSrc.connect(rainFilter);
    rainFilter.connect(this.rainGain);
    this.rainGain.connect(this.envGain);
    rainSrc.start();

    // Subtle original minor-ninth atmospheric pad driven by music volume slider
    const oscA = this.ctx.createOscillator();
    const oscB = this.ctx.createOscillator();
    const padFilter = this.ctx.createBiquadFilter();
    const padTrim = this.ctx.createGain();
    oscA.type = 'sine';
    oscB.type = 'triangle';
    oscA.frequency.value = 55; // A1 low subtle drone
    oscB.frequency.value = 82.41; // E2 fifth
    padFilter.type = 'lowpass';
    padFilter.frequency.value = 190;
    padTrim.gain.value = 0.04;
    oscA.connect(padFilter);
    oscB.connect(padFilter);
    padFilter.connect(padTrim);
    padTrim.connect(this.musicGain);
    oscA.start();
    oscB.start();
  }

  public applySettings(next: AudioSettings): void {
    this.settings = next;
    if (next.muted || next.dialogue <= 0) this.stopDialogueSpeech();
    if (!this.ctx || !this.masterGain || !this.envGain || !this.fxGain || !this.musicGain) return;
    const now = this.ctx.currentTime;
    const master = next.muted ? 0 : next.master;
    this.masterGain.gain.setTargetAtTime(master, now, 0.05);
    this.envGain.gain.setTargetAtTime(next.environment, now, 0.08);
    this.fxGain.gain.setTargetAtTime(next.effects, now, 0.05);
    this.musicGain.gain.setTargetAtTime(next.music, now, 0.08);
  }

  public speakDialogue(text: string, handlers: DialogueSpeechHandlers = {}): boolean {
    if (
      !text.trim() ||
      typeof window === 'undefined' ||
      !('speechSynthesis' in window) ||
      typeof SpeechSynthesisUtterance === 'undefined' ||
      this.settings.muted ||
      this.settings.dialogue <= 0
    ) return false;

    const synthesis = window.speechSynthesis;
    this.stopDialogueSpeech();
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = 'en-GB';
    utterance.rate = 0.96;
    utterance.pitch = 1;
    utterance.volume = Math.max(0, Math.min(1, this.settings.dialogue * this.settings.master));
    const voices = synthesis.getVoices();
    const voice = voices.find((v) => v.lang.toLowerCase().startsWith('en-gb'))
      ?? voices.find((v) => v.lang.toLowerCase().startsWith('en-'));
    if (voice) utterance.voice = voice;

    let finished = false;
    const finish = () => {
      if (finished) return;
      finished = true;
      if (this.dialogueUtterance === utterance) {
        this.dialogueUtterance = null;
        handlers.onEnd?.();
      }
    };
    utterance.onboundary = (event) => {
      if (this.dialogueUtterance !== utterance) return;
      handlers.onBoundary?.({
        charIndex: Math.max(0, Number(event.charIndex) || 0),
        charLength: Math.max(0, Number(event.charLength) || 0),
        elapsedTime: Math.max(0, Number(event.elapsedTime) || 0),
      });
    };
    utterance.onend = finish;
    utterance.onerror = finish;
    this.dialogueUtterance = utterance;
    try {
      synthesis.speak(utterance);
      return true;
    } catch {
      this.dialogueUtterance = null;
      return false;
    }
  }

  public stopDialogueSpeech(): void {
    if (!this.dialogueUtterance) return;
    this.dialogueUtterance = null;
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
  }

  public updateAmbience(weather: WeatherMode, indoor: boolean): void {
    if (!this.ctx || !this.cityGain || !this.rainGain || !this.started) return;
    const now = this.ctx.currentTime;
    const cityTarget = indoor ? 0.025 : weather === 'overcast' || weather === 'cloudy' ? 0.1 : 0.09;
    const rainBase =
      weather === 'rain'
        ? 0.16
        : weather === 'mist'
          ? 0.045
          : weather === 'fog'
            ? 0.02
            : 0.0;
    const rainTarget = indoor ? rainBase * 0.28 : rainBase;
    this.cityGain.gain.setTargetAtTime(cityTarget, now, 0.25);
    this.rainGain.gain.setTargetAtTime(rainTarget, now, 0.25);
  }

  public playFootstep(indoor: boolean): void {
    if (!this.ctx || !this.fxGain || this.settings.muted || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = indoor ? 'triangle' : 'sine';
    const baseFreq = indoor ? 135 : 95;
    osc.frequency.setValueAtTime(baseFreq * (0.92 + Math.random() * 0.16), now);
    osc.frequency.exponentialRampToValueAtTime(42, now + 0.065);
    gain.gain.setValueAtTime(0.08, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.075);
    osc.connect(gain);
    gain.connect(this.fxGain);
    osc.start(now);
    osc.stop(now + 0.08);
  }

  public playDoorTransition(): void {
    if (!this.ctx || !this.fxGain || this.settings.muted || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(220, now);
    osc.frequency.exponentialRampToValueAtTime(110, now + 0.18);
    gain.gain.setValueAtTime(0.14, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.24);
    osc.connect(gain);
    gain.connect(this.fxGain);
    osc.start(now);
    osc.stop(now + 0.26);
  }

  private engineOscA: OscillatorNode | null = null;
  private engineOscB: OscillatorNode | null = null;
  private engineFilter: BiquadFilterNode | null = null;
  private engineGain: GainNode | null = null;
  private lastScrubAt = 0;
  private roadNoiseSource: AudioBufferSourceNode | null = null;
  private roadNoiseFilter: BiquadFilterNode | null = null;
  private roadNoiseGain: GainNode | null = null;
  private lastRoadImpactAt = 0;

  private ensureEngineNodes(): void {
    if (!this.ctx || !this.fxGain || this.engineGain) return;
    const oscA = this.ctx.createOscillator();
    const oscB = this.ctx.createOscillator();
    const filter = this.ctx.createBiquadFilter();
    const gain = this.ctx.createGain();
    oscA.type = 'sawtooth';
    oscB.type = 'triangle';
    oscA.frequency.value = 52;
    oscB.frequency.value = 104;
    filter.type = 'lowpass';
    filter.frequency.value = 210;
    gain.gain.value = 0;
    oscA.connect(filter);
    oscB.connect(filter);
    filter.connect(gain);
    gain.connect(this.fxGain);
    oscA.start();
    oscB.start();
    this.engineOscA = oscA;
    this.engineOscB = oscB;
    this.engineFilter = filter;
    this.engineGain = gain;
  }

  public updateVehicleAudio(active: boolean, speedMps: number, throttle: number, brakingHard: boolean): void {
    if (!this.ctx || !this.started || this.ctx.state !== 'running') return;
    this.ensureEngineNodes();
    if (!this.engineGain || !this.engineOscA || !this.engineOscB || !this.engineFilter) return;

    const now = this.ctx.currentTime;
    if (!active || this.settings.muted) {
      this.engineGain.gain.setTargetAtTime(0, now, 0.08);
      return;
    }

    const rpmNorm = Math.min(1, Math.abs(speedMps) / 22 + throttle * 0.28);
    const freqBase = 48 + rpmNorm * 82;
    this.engineOscA.frequency.setTargetAtTime(freqBase, now, 0.06);
    this.engineOscB.frequency.setTargetAtTime(freqBase * 2.0, now, 0.06);
    this.engineFilter.frequency.setTargetAtTime(175 + rpmNorm * 420, now, 0.08);
    this.engineGain.gain.setTargetAtTime(0.038 + rpmNorm * 0.045, now, 0.08);

    if (brakingHard && now - this.lastScrubAt > 0.45) {
      this.lastScrubAt = now;
      this.playBrakeScrub();
    }
  }

  private ensureRoadNoiseNodes(): void {
    if (!this.ctx || !this.fxGain || this.roadNoiseGain) return;
    const buffer = this.createNoiseBuffer(2.2);
    if (!buffer) return;
    const source = this.ctx.createBufferSource();
    const filter = this.ctx.createBiquadFilter();
    const gain = this.ctx.createGain();
    source.buffer = buffer;
    source.loop = true;
    filter.type = 'lowpass';
    filter.frequency.value = 520;
    gain.gain.value = 0;
    source.connect(filter);
    filter.connect(gain);
    gain.connect(this.fxGain);
    source.start();
    this.roadNoiseSource = source;
    this.roadNoiseFilter = filter;
    this.roadNoiseGain = gain;
  }

  /** Continuous tyre/road contact sound, tuned to the currently mapped OSM surface. */
  public updateRoadSurfaceAudio(surface: string, speedMps: number, weather: WeatherMode): void {
    if (!this.ctx || !this.started || this.ctx.state !== 'running') return;
    this.ensureRoadNoiseNodes();
    if (!this.roadNoiseGain || !this.roadNoiseFilter || this.settings.muted) return;
    const now = this.ctx.currentTime;
    const speed = Math.abs(speedMps);
    const profile = getRoadSurfaceProfile(surface);
    if (speed < 1.1) {
      this.roadNoiseGain.gain.setTargetAtTime(0, now, 0.12);
      return;
    }
    const speedNorm = Math.min(1, speed / 24);
    const wet = weather === 'rain' || weather === 'mist';
    const gain = (0.003 + profile.rollingNoise * 0.055) * speedNorm * (wet ? 0.78 : 1);
    const frequency = 180 + profile.roughness * 1150 + speedNorm * 420;
    this.roadNoiseGain.gain.setTargetAtTime(gain, now, 0.1);
    this.roadNoiseFilter.frequency.setTargetAtTime(frequency, now, 0.12);

    const impactInterval = Math.max(0.11, 0.62 - profile.roughness * 0.48 - speedNorm * 0.12);
    if (!wet && profile.roughness > 0.24 && now - this.lastRoadImpactAt > impactInterval) {
      this.lastRoadImpactAt = now;
      this.playRoadSurfaceImpact(profile.roughness);
    }
  }

  private playRoadSurfaceImpact(roughness: number): void {
    if (!this.ctx || !this.fxGain || this.settings.muted || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    const buffer = this.createNoiseBuffer(0.075);
    if (!buffer) return;
    const source = this.ctx.createBufferSource();
    source.buffer = buffer;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = 560 + roughness * 980;
    filter.Q.value = 1.1 + roughness * 1.8;
    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.008 + roughness * 0.028, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.068);
    source.connect(filter);
    filter.connect(gain);
    gain.connect(this.fxGain);
    source.start(now);
    source.stop(now + 0.075);
  }

  public playBrakeScrub(): void {
    if (!this.ctx || !this.fxGain || this.settings.muted || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    const buf = this.createNoiseBuffer(0.22);
    if (!buf) return;
    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = 1650;
    filter.Q.value = 2.4;
    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.04, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.2);
    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.fxGain);
    src.start(now);
    src.stop(now + 0.21);
  }

  public playVehicleHorn(): void {
    if (!this.ctx || !this.fxGain || this.settings.muted || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    for (const freq of [349.23, 440.0]) {
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(freq, now);
      const filter = this.ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = 1100;
      gain.gain.setValueAtTime(0.06, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.28);
      osc.connect(filter);
      filter.connect(gain);
      gain.connect(this.fxGain);
      osc.start(now);
      osc.stop(now + 0.3);
    }
  }

  public playIndicatorClick(on: boolean): void {
    if (!this.ctx || !this.fxGain || this.settings.muted || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(on ? 920 : 680, now);
    gain.gain.setValueAtTime(0.025, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.03);
    osc.connect(gain);
    gain.connect(this.fxGain);
    osc.start(now);
    osc.stop(now + 0.035);
  }

  public playUiTick(): void {
    if (!this.ctx || !this.fxGain || this.settings.muted || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(640, now);
    osc.frequency.exponentialRampToValueAtTime(480, now + 0.04);
    gain.gain.setValueAtTime(0.045, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.045);
    osc.connect(gain);
    gain.connect(this.fxGain);
    osc.start(now);
    osc.stop(now + 0.05);
  }

  public dispose(): void {
    this.stopDialogueSpeech();
    try {
      this.engineOscA?.stop();
      this.engineOscB?.stop();
    } catch {
      // Ignore already-stopped oscillators
    }
    this.engineOscA = null;
    this.engineOscB = null;
    this.engineFilter = null;
    this.engineGain = null;
    try {
      this.roadNoiseSource?.stop();
    } catch {
      // Ignore an already-stopped rolling-noise source.
    }
    this.roadNoiseSource = null;
    this.roadNoiseFilter = null;
    this.roadNoiseGain = null;
    if (this.ctx) {
      this.ctx.close().catch(() => undefined);
      this.ctx = null;
    }
  }
}
