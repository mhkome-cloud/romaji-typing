import { FaceLandmarker, FilesetResolver } from "@mediapipe/tasks-vision";
import type { GameStats, GazeSensitivity, GazeState } from "../types";

export interface GazeCalibrationBaseline {
  baselinePitch: number;
  baselineEyeDown: number;
  /** F・J確認時に手元を見たときの下向きスコア基準（2点キャリブレーション用） */
  keyboardDownwardRef?: number;
}

export interface GazeSnapshot {
  state: GazeState;
  faceDetected: boolean;
  pitchDeg: number;
  eyeDownScore: number;
  downwardIndex: number;
}

export interface GazeResultAdvice {
  screenRate: number;
  checkedKeys: number;
  peekedKeys: number;
  keyboardKeys: number;
  topKeyboardKeys: [string, number][];
  badgeLabel: string;
  badgeTone: "good" | "mid" | "warn";
  message: string;
}

function median(values: number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0 ? (sorted[mid - 1] + sorted[mid]) / 2 : sorted[mid];
}

function sensitivityThreshold(sensitivity: GazeSensitivity): number {
  switch (sensitivity) {
    case "gentle":
      return 0.34;
    case "strict":
      return 0.16;
    case "normal":
    default:
      return 0.24;
  }
}

export function gazeSensitivityLabel(sensitivity: GazeSensitivity): string {
  switch (sensitivity) {
    case "gentle":
      return "ゆるめ";
    case "strict":
      return "きびしめ";
    case "normal":
    default:
      return "標準";
  }
}

/**
 * Webカメラ映像から「画面を見ているか / 手元（キーボード）を見ているか」を
 * 完全オフライン（ローカルWASM＋MediaPipe FaceLandmarker）で推定するクラス。
 * 映像はメモリ上でのみ処理し、保存・外部送信は一切行わない。
 */
export class GazeTracker {
  private landmarker: FaceLandmarker | null = null;
  private initPromise: Promise<void> | null = null;
  private stream: MediaStream | null = null;
  private videoEl: HTMLVideoElement | null = null;
  private ownsVideoEl = false;
  private loopTimer: number | null = null;
  private running = false;
  private lastVideoTime = -1;
  private lastFaceSeenAt = 0;
  private lastKeyboardSeenAt = 0;

  private sensitivity: GazeSensitivity = "normal";
  private baseline: GazeCalibrationBaseline = {
    baselinePitch: 0,
    baselineEyeDown: 0.16,
  };
  private calibrated = false;
  private recentDownScores: number[] = [];
  private keyboardSampling = false;
  private keyboardDownSamples: number[] = [];

  private latestSnapshot: GazeSnapshot = {
    state: "unknown",
    faceDetected: false,
    pitchDeg: 0,
    eyeDownScore: 0,
    downwardIndex: 0,
  };
  private lastError = "";
  private listeners = new Set<(snap: GazeSnapshot) => void>();

  public onUpdate(cb: (snap: GazeSnapshot) => void): () => void {
    this.listeners.add(cb);
    return () => {
      this.listeners.delete(cb);
    };
  }

  public getSnapshot(): GazeSnapshot {
    return this.latestSnapshot;
  }

  public getState(): GazeState {
    return this.latestSnapshot.state;
  }

  /**
   * 最後に手元（keyboard）を向いていた時刻（performance.now()）を返す。
   * 「押す前に手元を確認した」判定に利用する。
   */
  public getLastKeyboardSeenAt(): number {
    return this.lastKeyboardSeenAt;
  }

  public isRunning(): boolean {
    return this.running;
  }

  public isCalibrated(): boolean {
    return this.calibrated;
  }

  public getLastError(): string {
    return this.lastError;
  }

  public setSensitivity(sensitivity: GazeSensitivity) {
    this.sensitivity = sensitivity;
  }

  public resetCalibration() {
    this.calibrated = false;
    this.baseline = { baselinePitch: 0, baselineEyeDown: 0.16 };
    this.recentDownScores = [];
    this.keyboardSampling = false;
    this.keyboardDownSamples = [];
  }

  /**
   * ステップ2「FとJを確認しましょう」の間、手元を見たときの下向きスコアをサンプリング開始する。
   */
  public beginKeyboardSampling() {
    this.keyboardSampling = true;
    this.keyboardDownSamples = [];
    this.baseline.keyboardDownwardRef = undefined;
  }

  /**
   * 手元サンプリングを終了し、2点キャリブレーション用の手元基準値を確定する。
   * ユーザーが手元を見ずにタッチタイピングで F・J を押した場合（下向き差分が小さい場合）は
   * 既定の感度閾値へ安全にフォールバックする。
   */
  public finishKeyboardSampling(): boolean {
    this.keyboardSampling = false;
    const samples = this.keyboardDownSamples.filter((v) => Number.isFinite(v));
    this.keyboardDownSamples = [];
    if (samples.length < 3) return false;

    // 手元をしっかり見ていた瞬間の代表値として上位75パーセンタイルを採用
    const sorted = [...samples].sort((a, b) => a - b);
    const p75Idx = Math.min(sorted.length - 1, Math.floor(sorted.length * 0.75));
    const refDown = sorted[p75Idx];

    // 実際に手元を見下ろしていたとみなせる十分な差分（>= 0.14）がある場合のみ採用
    if (refDown >= 0.14) {
      this.baseline.keyboardDownwardRef = Math.min(1.2, refDown);
      this.recentDownScores = [];
      return true;
    }
    return false;
  }

  /**
   * ステップ3「正面を向いたら自動カウントダウン開始」用。
   * 画面注視（state === "screen"）が holdMs 連続したら true を返す。
   */
  public waitForScreenGaze(holdMs = 320, timeoutMs = 4500): Promise<boolean> {
    if (!this.running) return Promise.resolve(false);
    const startedAt = performance.now();
    let screenSince = 0;

    return new Promise<boolean>((resolve) => {
      const timer = window.setInterval(() => {
        const now = performance.now();
        if (!this.running) {
          window.clearInterval(timer);
          resolve(false);
          return;
        }
        const snap = this.latestSnapshot;
        if (snap.faceDetected && snap.state === "screen") {
          if (screenSince === 0) screenSince = now;
          if (now - screenSince >= holdMs) {
            window.clearInterval(timer);
            resolve(true);
            return;
          }
        } else {
          screenSince = 0;
        }
        if (now - startedAt >= timeoutMs) {
          window.clearInterval(timer);
          resolve(false);
        }
      }, 70);
    });
  }

  public async listVideoDevices(): Promise<MediaDeviceInfo[]> {
    if (!navigator.mediaDevices?.enumerateDevices) return [];
    try {
      const devices = await navigator.mediaDevices.enumerateDevices();
      return devices.filter((d) => d.kind === "videoinput");
    } catch {
      return [];
    }
  }

  public async init(): Promise<void> {
    if (this.landmarker) return;
    if (this.initPromise) return this.initPromise;

    this.initPromise = (async () => {
      const filesetResolver = await FilesetResolver.forVisionTasks("/mediapipe/wasm");
      try {
        this.landmarker = await FaceLandmarker.createFromOptions(filesetResolver, {
          baseOptions: {
            modelAssetPath: "/mediapipe/face_landmarker.task",
            delegate: "GPU",
          },
          runningMode: "VIDEO",
          numFaces: 1,
          outputFaceBlendshapes: true,
          outputFacialTransformationMatrixes: false,
        });
      } catch {
        // GPU が利用できない環境では CPU へフォールバック
        this.landmarker = await FaceLandmarker.createFromOptions(filesetResolver, {
          baseOptions: {
            modelAssetPath: "/mediapipe/face_landmarker.task",
            delegate: "CPU",
          },
          runningMode: "VIDEO",
          numFaces: 1,
          outputFaceBlendshapes: true,
          outputFacialTransformationMatrixes: false,
        });
      }
    })();

    try {
      await this.initPromise;
    } catch (err) {
      this.initPromise = null;
      throw err;
    }
  }

  public async start(options?: {
    deviceId?: string;
    videoEl?: HTMLVideoElement | null;
    sensitivity?: GazeSensitivity;
  }): Promise<boolean> {
    this.stop();
    this.lastError = "";
    if (options?.sensitivity) {
      this.sensitivity = options.sensitivity;
    }

    if (!navigator.mediaDevices?.getUserMedia) {
      this.lastError = "この環境ではWebカメラを利用できません。";
      return false;
    }

    try {
      const videoConstraint: MediaTrackConstraints = options?.deviceId
        ? {
            deviceId: { exact: options.deviceId },
            width: { ideal: 320 },
            height: { ideal: 240 },
            frameRate: { ideal: 15, max: 20 },
          }
        : {
            width: { ideal: 320 },
            height: { ideal: 240 },
            frameRate: { ideal: 15, max: 20 },
          };

      let stream: MediaStream;
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: videoConstraint,
          audio: false,
        });
      } catch (firstErr) {
        // 指定 deviceId が外されていた場合は既定カメラへフォールバック
        if (options?.deviceId) {
          stream = await navigator.mediaDevices.getUserMedia({
            video: { width: { ideal: 320 }, height: { ideal: 240 } },
            audio: false,
          });
        } else {
          throw firstErr;
        }
      }

      this.stream = stream;

      let video = options?.videoEl ?? null;
      if (video) {
        this.ownsVideoEl = false;
      } else {
        video = document.createElement("video");
        video.muted = true;
        video.playsInline = true;
        video.autoplay = true;
        video.style.position = "fixed";
        video.style.width = "1px";
        video.style.height = "1px";
        video.style.opacity = "0";
        video.style.pointerEvents = "none";
        video.style.left = "-9999px";
        document.body.appendChild(video);
        this.ownsVideoEl = true;
      }

      this.videoEl = video;
      video.srcObject = stream;
      await video.play().catch(() => {
        // autoplay 制限時は loadedmetadata を待つ
      });

      await this.init();

      this.running = true;
      this.lastVideoTime = -1;
      this.lastFaceSeenAt = performance.now();
      this.lastKeyboardSeenAt = 0;
      this.recentDownScores = [];
      this.latestSnapshot = {
        state: "unknown",
        faceDetected: false,
        pitchDeg: 0,
        eyeDownScore: 0,
        downwardIndex: 0,
      };

      this.loopTimer = window.setInterval(() => {
        this.tick();
      }, 95);

      return true;
    } catch (err) {
      this.stop();
      const name = err instanceof Error ? err.name : "";
      if (name === "NotAllowedError" || name === "PermissionDeniedError") {
        this.lastError = "カメラの使用が許可されていません。Windowsのカメラ権限を確認してください。";
      } else if (name === "NotFoundError" || name === "DevicesNotFoundError") {
        this.lastError = "Webカメラが見つかりませんでした。";
      } else {
        this.lastError = "Webカメラの起動に失敗しました。";
      }
      return false;
    }
  }

  /**
   * プレイ開始前・設定確認用の基準姿勢キャリブレーション。
   * 画面を見ている間のピッチ角と眼球下向きスコアの中央値を基準値として記録する。
   */
  public async calibrate(durationMs = 1500, timeoutMs = 4500): Promise<boolean> {
    if (!this.running) return false;
    const pitches: number[] = [];
    const eyeDowns: number[] = [];
    const startedAt = performance.now();
    let firstValidAt = 0;

    return new Promise<boolean>((resolve) => {
      const checkTimer = window.setInterval(() => {
        const now = performance.now();
        if (!this.running) {
          window.clearInterval(checkTimer);
          resolve(false);
          return;
        }
        const snap = this.latestSnapshot;
        if (snap.faceDetected) {
          if (firstValidAt === 0) firstValidAt = now;
          pitches.push(snap.pitchDeg);
          eyeDowns.push(snap.eyeDownScore);
        }

        const enoughTime = firstValidAt > 0 && now - firstValidAt >= durationMs && pitches.length >= 6;
        const timedOut = now - startedAt >= timeoutMs;
        if (enoughTime || timedOut) {
          window.clearInterval(checkTimer);
          if (pitches.length >= 3) {
            this.baseline = {
              baselinePitch: median(pitches),
              baselineEyeDown: median(eyeDowns),
            };
            this.calibrated = true;
            this.recentDownScores = [];
            resolve(true);
          } else {
            resolve(false);
          }
        }
      }, 90);
    });
  }

  public stop() {
    this.running = false;
    if (this.loopTimer !== null) {
      window.clearInterval(this.loopTimer);
      this.loopTimer = null;
    }
    if (this.stream) {
      for (const track of this.stream.getTracks()) {
        try {
          track.stop();
        } catch {
          // ignore
        }
      }
      this.stream = null;
    }
    if (this.videoEl) {
      try {
        this.videoEl.pause();
        this.videoEl.srcObject = null;
      } catch {
        // ignore
      }
      if (this.ownsVideoEl && this.videoEl.parentNode) {
        this.videoEl.parentNode.removeChild(this.videoEl);
      }
      this.videoEl = null;
      this.ownsVideoEl = false;
    }
    this.recentDownScores = [];
    this.latestSnapshot = {
      state: "unknown",
      faceDetected: false,
      pitchDeg: 0,
      eyeDownScore: 0,
      downwardIndex: 0,
    };
  }

  private tick() {
    if (!this.running || !this.landmarker || !this.videoEl) return;
    if (this.videoEl.readyState < 2 || this.videoEl.videoWidth === 0) return;

    const currentTime = this.videoEl.currentTime;
    if (currentTime === this.lastVideoTime) return;
    this.lastVideoTime = currentTime;

    const now = performance.now();
    let result;
    try {
      result = this.landmarker.detectForVideo(this.videoEl, now);
    } catch {
      return;
    }

    const landmarks = result.faceLandmarks?.[0];
    const blendshapes = result.faceBlendshapes?.[0]?.categories;

    if (!landmarks || landmarks.length < 160) {
      const away = now - this.lastFaceSeenAt > 650;
      this.latestSnapshot = {
        ...this.latestSnapshot,
        faceDetected: false,
        state: away ? "away" : this.latestSnapshot.state,
      };
      this.emit();
      return;
    }

    this.lastFaceSeenAt = now;

    // 瞬き中は誤検知防止のため直前の有効状態を維持
    const getBlend = (name: string) =>
      blendshapes?.find((b) => b.categoryName === name)?.score ?? 0;
    const blinkAvg = (getBlend("eyeBlinkLeft") + getBlend("eyeBlinkRight")) / 2;
    if (blinkAvg > 0.55) {
      return;
    }

    // 額(10)と顎(152)の3D座標から下向きピッチ角を算出（下を向くほど正）
    const forehead = landmarks[10];
    const chin = landmarks[152];
    const dy = Math.max(0.001, chin.y - forehead.y);
    const dz = chin.z - forehead.z;
    const pitchDeg = Math.atan2(dz, dy) * (180 / Math.PI);

    // 眼球の下向きスコア（0〜1程度）
    const eyeLookDown = (getBlend("eyeLookDownLeft") + getBlend("eyeLookDownRight")) / 2;
    const eyeLookUp = (getBlend("eyeLookUpLeft") + getBlend("eyeLookUpRight")) / 2;
    const eyeDownScore = eyeLookDown - eyeLookUp * 0.45;

    // 基準姿勢との差分を合成して下向き度合いを算出
    const pitchDelta = pitchDeg - this.baseline.baselinePitch;
    const eyeDownDelta = eyeDownScore - this.baseline.baselineEyeDown;
    const downwardIndex = pitchDelta * 0.042 + eyeDownDelta * 1.15;

    if (this.keyboardSampling) {
      this.keyboardDownSamples.push(downwardIndex);
    }

    this.recentDownScores.push(downwardIndex);
    if (this.recentDownScores.length > 3) {
      this.recentDownScores.shift();
    }
    const smoothedDown =
      this.recentDownScores.reduce((sum, v) => sum + v, 0) / this.recentDownScores.length;

    const threshold = this.computeEffectiveThreshold();
    const prevState = this.latestSnapshot.state;
    // ヒステリシスで境界付近のちらつきを抑制
    const isKeyboard =
      prevState === "keyboard" ? smoothedDown > threshold * 0.78 : smoothedDown > threshold;

    if (isKeyboard) {
      this.lastKeyboardSeenAt = now;
    }

    this.latestSnapshot = {
      state: isKeyboard ? "keyboard" : "screen",
      faceDetected: true,
      pitchDeg,
      eyeDownScore,
      downwardIndex: smoothedDown,
    };
    this.emit();
  }

  private computeEffectiveThreshold(): number {
    const base = sensitivityThreshold(this.sensitivity);
    const ref = this.baseline.keyboardDownwardRef;
    if (ref === undefined || ref < 0.14) return base;
    // 画面(0) と 手元(ref) の間を感度別の比率で分割
    const ratio =
      this.sensitivity === "gentle" ? 0.62 : this.sensitivity === "strict" ? 0.36 : 0.48;
    return Math.max(0.11, Math.min(base * 1.45, ref * ratio));
  }

  private emit() {
    for (const cb of this.listeners) {
      try {
        cb(this.latestSnapshot);
      } catch {
        // ignore
      }
    }
  }
}

/**
 * 単発プレイのリザルト画面向け・視線チェックのワンポイントアドバイスを生成する。
 */
export function buildGazeResultAdvice(
  stats: GameStats,
  currentLevel?: number | "custom"
): GazeResultAdvice | null {
  if (stats.gazeCheckedKeys < 5) return null;

  const screenRate = Math.round((stats.gazeScreenKeys / stats.gazeCheckedKeys) * 100);
  const combinedCounts: Record<string, number> = {};
  for (const [k, c] of Object.entries(stats.gazeKeyboardCharCounts)) {
    combinedCounts[k] = (combinedCounts[k] ?? 0) + c;
  }
  for (const [k, c] of Object.entries(stats.gazePeekedCharCounts)) {
    combinedCounts[k] = (combinedCounts[k] ?? 0) + c;
  }
  const topKeyboardKeys = Object.entries(combinedCounts)
    .filter(([, count]) => count >= 2)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 3);

  const keyLabels = topKeyboardKeys
    .map(([k]) => (k === "-" ? "ー" : k.toUpperCase()))
    .join("・");

  const isBeginnerLevel = typeof currentLevel === "number" && currentLevel <= 2;

  if (screenRate >= 90) {
    return {
      screenRate,
      checkedKeys: stats.gazeCheckedKeys,
      peekedKeys: stats.gazePeekedKeys,
      keyboardKeys: stats.gazeKeyboardKeys,
      topKeyboardKeys,
      badgeLabel: "バッチリ！",
      badgeTone: "good",
      message:
        "素晴らしいタッチタイピングです！ほとんどキーボードを見ずに、画面に集中して入力できています。",
    };
  }

  if (isBeginnerLevel) {
    return {
      screenRate,
      checkedKeys: stats.gazeCheckedKeys,
      peekedKeys: stats.gazePeekedKeys,
      keyboardKeys: stats.gazeKeyboardKeys,
      topKeyboardKeys,
      badgeLabel: screenRate >= 72 ? "いい調子" : "練習中",
      badgeTone: "mid",
      message:
        screenRate >= 72
          ? "とても順調です！今のペースで少しずつ画面を見て打つ感覚を育てていきましょう。"
          : "今はキーの位置を覚えながらで大丈夫です！慣れてきたら少しずつ画面を見て打つ割合を増やしてみましょう。",
    };
  }

  if (screenRate >= 72) {
    return {
      screenRate,
      checkedKeys: stats.gazeCheckedKeys,
      peekedKeys: stats.gazePeekedKeys,
      keyboardKeys: stats.gazeKeyboardKeys,
      topKeyboardKeys,
      badgeLabel: "いい調子",
      badgeTone: "mid",
      message: keyLabels
        ? `おおむね画面を見て打てています！「${keyLabels}」を打つときに手元を確認しやすいので、そこを意識するとさらに安定します。`
        : "おおむね画面を見て打てています！ときどき手元を見る場面を減らすと、スピードもさらに伸びていきます。",
    };
  }

  return {
    screenRate,
    checkedKeys: stats.gazeCheckedKeys,
    peekedKeys: stats.gazePeekedKeys,
    keyboardKeys: stats.gazeKeyboardKeys,
    topKeyboardKeys,
    badgeLabel: "手元を見がち",
    badgeTone: "warn",
    message: keyLabels
      ? `入力時に手元を見る回数が多めでした（特に「${keyLabels}」）。FとJの突起を頼りに、まずは画面を見たまま打つ練習をしてみましょう。`
      : "入力時に手元を見る回数が多めでした。まずは「ホームポジション練習」で指の位置を覚えると、画面を見たまま打てるようになります。",
  };
}
