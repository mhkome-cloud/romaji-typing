/**
 * Web Audio API を使った効果音ジェネレータ
 * - /sounds/<name>.mp3（または .wav）が存在すればそのフリー素材音源を優先再生
 * - ファイルがない音は自動的に内蔵シンセ音へフォールバック
 */

type SoundKey = "key" | "miss" | "space" | "enter" | "clear" | "finish";

const SOUND_FILES: Record<SoundKey, string[]> = {
  key: ["/sounds/key.mp3", "/sounds/key.wav"],
  miss: ["/sounds/miss.mp3", "/sounds/miss.wav"],
  space: ["/sounds/space.mp3", "/sounds/space.wav"],
  enter: ["/sounds/enter.mp3", "/sounds/enter.wav"],
  clear: ["/sounds/clear.mp3", "/sounds/clear.wav"],
  finish: ["/sounds/finish.mp3", "/sounds/finish.wav"],
};

class SoundEffects {
  private ctx: AudioContext | null = null;
  private buffers: Partial<Record<SoundKey, AudioBuffer>> = {};
  private preloadStarted = false;
  public enabled = true;

  private ensureContext(): AudioContext | null {
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return null;
      this.ctx = new AudioCtx();
    }
    if (this.ctx.state === "suspended") {
      this.ctx.resume().catch(() => {});
    }
    if (!this.preloadStarted) {
      this.preloadStarted = true;
      void this.preloadAll();
    }
    return this.ctx;
  }

  /** public/sounds/ に置かれた音源ファイルを事前読み込み */
  public preload() {
    this.ensureContext();
  }

  private async preloadAll() {
    const ctx = this.ctx;
    if (!ctx) return;

    const keys = Object.keys(SOUND_FILES) as SoundKey[];
    await Promise.all(
      keys.map(async (key) => {
        for (const url of SOUND_FILES[key]) {
          try {
            const res = await fetch(url);
            if (!res.ok) continue;
            const ct = res.headers.get("content-type") ?? "";
            // Vite の SPA フォールバックで index.html が返るケースを弾く
            if (ct.includes("text/html")) continue;
            const arrayBuf = await res.arrayBuffer();
            const audioBuf = await ctx.decodeAudioData(arrayBuf);
            this.buffers[key] = audioBuf;
            break;
          } catch {
            // ファイル未配置またはデコード不可 → 次候補 or フォールバック
          }
        }
      })
    );
  }

  private playBuffer(key: SoundKey, volume = 0.7): boolean {
    if (!this.enabled) return true;
    const ctx = this.ensureContext();
    const buf = this.buffers[key];
    if (!ctx || !buf) return false;

    const src = ctx.createBufferSource();
    src.buffer = buf;
    const gain = ctx.createGain();
    gain.gain.value = volume;
    src.connect(gain);
    gain.connect(ctx.destination);
    src.start(0);
    return true;
  }

  private playTone(
    freq: number,
    duration: number,
    type: OscillatorType = "sine",
    gainLevel = 0.08,
    freqEnd?: number
  ) {
    if (!this.enabled) return;
    const ctx = this.ensureContext();
    if (!ctx) return;

    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();

    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    if (freqEnd !== undefined) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(freqEnd, 40), now + duration);
    }

    gain.gain.setValueAtTime(gainLevel, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + duration);

    osc.connect(gain);
    gain.connect(ctx.destination);

    osc.start(now);
    osc.stop(now + duration);
  }

  keyTap() {
    if (this.playBuffer("key", 0.55)) return;
    this.playTone(680, 0.045, "triangle", 0.06, 420);
  }

  /** F / J ホームポジション確認時の専用音（F と J で音程を変えた澄んだベル音） */
  fjPress(key: "f" | "j") {
    const freq = key === "f" ? 587.33 : 783.99; // D5 / G5
    this.playTone(freq, 0.11, "sine", 0.085, freq * 1.03);
  }

  /** F と J の両方が揃ったときのホームポジション完了音 */
  fjReady() {
    setTimeout(() => {
      this.playTone(1046.5, 0.14, "sine", 0.085); // C6
    }, 55);
  }

  miss() {
    if (this.playBuffer("miss", 0.55)) return;
    this.playTone(190, 0.11, "sawtooth", 0.055, 130);
  }

  convert() {
    if (this.playBuffer("space", 0.65)) return;
    // Space キー変換音（少し高めの澄んだ音）
    this.playTone(520, 0.075, "sine", 0.08, 780);
  }

  katakanaBonus() {
    // 隠し機能 F7 カタカナ変換時のキラキラ演出音
    const notes = [659.25, 880, 1174.66, 1567.98];
    notes.forEach((n, idx) => {
      setTimeout(() => this.playTone(n, 0.16, "triangle", 0.09), idx * 48);
    });
  }

  confirm() {
    if (this.playBuffer("enter", 0.65)) return;
    // Enter 確定音
    this.playTone(880, 0.08, "triangle", 0.08, 1040);
  }

  phraseClear() {
    if (this.playBuffer("clear", 0.7)) return;
    this.playTone(660, 0.08, "sine", 0.08);
    setTimeout(() => this.playTone(880, 0.12, "sine", 0.08), 65);
  }

  countdownTick() {
    this.playTone(523.25, 0.09, "triangle", 0.085);
  }

  countdownStart() {
    this.playTone(783.99, 0.1, "triangle", 0.095);
    setTimeout(() => this.playTone(1046.5, 0.22, "triangle", 0.1), 75);
  }

  finish() {
    if (this.playBuffer("finish", 0.75)) return;
    const notes = [523.25, 659.25, 783.99, 1046.5];
    notes.forEach((n, idx) => {
      setTimeout(() => this.playTone(n, 0.18, "triangle", 0.09), idx * 90);
    });
  }

  perfect() {
    const notes = [523.25, 659.25, 783.99, 1046.5, 1318.51, 1567.98];
    notes.forEach((n, idx) => {
      setTimeout(() => this.playTone(n, 0.24, "triangle", 0.1), idx * 75);
    });
  }
}

export const sound = new SoundEffects();
