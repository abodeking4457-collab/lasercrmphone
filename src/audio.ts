class SoundEngine {
  private ctx: AudioContext | null = null;
  private muted = false;
  private musicEnabled = false;
  private bgmAudio: HTMLAudioElement | null = null;

  private ensureContext(): AudioContext | null {
    if (this.muted) return null;
    if (!this.ctx && typeof window !== 'undefined') {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (AudioCtx) {
        try {
          this.ctx = new AudioCtx();
        } catch {
          return null;
        }
      }
    }
    if (this.ctx && this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  public isMuted(): boolean {
    return this.muted;
  }

  public isMusicEnabled(): boolean {
    return this.musicEnabled;
  }

  public toggleMute(): boolean {
    this.muted = !this.muted;
    if (this.muted && this.bgmAudio) {
      this.bgmAudio.pause();
    } else if (!this.muted && this.musicEnabled && this.bgmAudio) {
      this.bgmAudio.play().catch(() => {});
    }
    return this.muted;
  }

  public toggleMusic(): boolean {
    this.musicEnabled = !this.musicEnabled;
    if (this.musicEnabled && !this.muted) {
      if (!this.bgmAudio) {
        this.bgmAudio = new Audio('assets/audio/ambient_workshop.mp3');
        this.bgmAudio.loop = true;
        this.bgmAudio.volume = 0.18;
      }
      this.bgmAudio.play().catch(() => {});
    } else if (this.bgmAudio) {
      this.bgmAudio.pause();
    }
    return this.musicEnabled;
  }

  private playTone(
    freq: number,
    duration: number,
    type: OscillatorType = 'sine',
    volume = 0.08,
    delay = 0
  ): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    try {
      const now = ctx.currentTime + delay;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(freq, now);
      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.exponentialRampToValueAtTime(volume, now + 0.012);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + duration + 0.02);
    } catch {
      // ignore audio errors
    }
  }

  public click(): void {
    this.playTone(540, 0.06, 'sine', 0.045);
  }

  public save(): void {
    this.playTone(523.25, 0.11, 'triangle', 0.07, 0);
    this.playTone(659.25, 0.14, 'triangle', 0.07, 0.07);
    this.playTone(783.99, 0.18, 'sine', 0.065, 0.14);
  }

  public payment(): void {
    this.playTone(587.33, 0.1, 'sine', 0.07, 0);
    this.playTone(880, 0.2, 'sine', 0.08, 0.09);
  }

  public warning(): void {
    this.playTone(260, 0.12, 'sawtooth', 0.045, 0);
    this.playTone(215, 0.18, 'sawtooth', 0.045, 0.11);
  }

  public sync(): void {
    this.playTone(440, 0.08, 'sine', 0.05, 0);
    this.playTone(660, 0.12, 'sine', 0.055, 0.07);
  }
}

export const soundEngine = new SoundEngine();
