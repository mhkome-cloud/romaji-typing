export type AvatarExpression =
  | "normal"
  | "happy"
  | "surprised"
  | "focused"
  | "cheer"
  | "miss"
  | "blow";

export type AvatarCropMode = "full" | "bust";

export type AvatarScreenState = "title" | "play" | "result";

export type AvatarPose =
  | "idle"
  | "bye"
  | "ganbatte"
  | "advice"
  | "bigEar"
  | "receiveLight"
  | "sendLight";

export interface Live2DAvatarOptions {
  /** アバターを描画するコンテナ要素 */
  container: HTMLElement;
  /** パーツPNGが配置されたベースURL (例: "/avatar" や "./assets") */
  assetBasePath?: string;
  /** 表示モード: "full" (全身) または "bust" (バストアップ) */
  cropMode?: AvatarCropMode;
  /** マウスカーソルへの視線・頭追従を有効にするか */
  trackMouse?: boolean;
  /** 左右反転表示にするか (デフォルト false) */
  flipX?: boolean;
  /** キャンバスの論理幅 (省略時はコンテナ幅に自動フィット) */
  width?: number;
  /** キャンバスの論理高さ (省略時はコンテナ高さに自動フィット) */
  height?: number;
}

interface Particle {
  kind: "sparkle" | "sweat" | "note" | "exclaim";
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  life: number;
  maxLife: number;
  rot: number;
  color: string;
  delay?: number;
  text?: string;
}

interface FairyDust {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  life: number;
  maxLife: number;
  isWhite: boolean;
}

interface LoadedParts {
  body: HTMLImageElement;
  bodyIdle: HTMLImageElement | null;
  armThumbSleeve: HTMLImageElement;
  armThumbHand: HTMLImageElement;
  armWaveHand: HTMLImageElement;
  armAdvice: HTMLImageElement;
  earLeft: HTMLImageElement;
  headBase: HTMLImageElement;
  irisLeft: HTMLImageElement;
  irisRight: HTMLImageElement;
  mouthNormal: HTMLImageElement;
}

interface EyeConfig {
  /** 笑顔・困り目・まばたき時に元絵のまつ毛端まで綺麗に覆う楕円中心・半径 */
  coverCx: number;
  coverCy: number;
  coverRx: number;
  coverRy: number;
  /** 元絵の瞳（黒目）の基準中心座標 */
  irisCx: number;
  irisCy: number;
  /** 白目ソケットのクリップ楕円（上まつ毛より下に収める） */
  scleraCx: number;
  scleraCy: number;
  scleraRx: number;
  scleraRy: number;
  /** 上まつ毛の頂点Y座標 */
  lashTopY: number;
}

// 元画像 (498 x 1024) の精密キャリブレーション座標
const SRC_W = 498;
const SRC_H = 1024;
const NECK_PIVOT = { x: 232, y: 440 };
const THUMB_ARM_PIVOT = { x: 108, y: 505 };
const THUMB_WRIST_PIVOT = { x: 68, y: 526 };
const LEFT_EAR_PIVOT = { x: 95, y: 306 };
// サムズアップ親指先端 & 胸元の光座標（メンション先と同じナビィ風演出用）
const THUMB_TIP = { x: 64, y: 374 };
const CHEST_CENTER = { x: 245, y: 505 };

// 左右の目キャリブレーション座標（眉には触れずまつ毛端まで綺麗にカバー）
const LEFT_EYE: EyeConfig = {
  coverCx: 171,
  coverCy: 263,
  coverRx: 44,
  coverRy: 23,
  irisCx: 183,
  irisCy: 265,
  scleraCx: 174,
  scleraCy: 265,
  scleraRx: 30,
  scleraRy: 15,
  lashTopY: 245,
};

const RIGHT_EYE: EyeConfig = {
  coverCx: 310,
  coverCy: 269,
  coverRx: 44,
  coverRy: 23,
  irisCx: 303,
  irisCy: 271,
  scleraCx: 308,
  scleraCy: 271,
  scleraRx: 30,
  scleraRy: 15,
  lashTopY: 251,
};

// mouth_normal.png の元画像上の配置座標 (146 x 48, 中心 235, 356)
const MOUTH_RECT = { x: 162, y: 332, w: 146, h: 48 };
const MOUTH_CENTER = { x: 235, y: 356 };

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

/**
 * 元イラストのパーツとタッチをそのまま活かした Live2D風アバターコンポーネント。
 * 外部ライブラリ依存なし。Vite + TypeScript (romaji-typing等) にそのまま組み込み可能。
 */
export class Live2DAvatar {
  private container: HTMLElement;
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private assetBasePath: string;
  private cropMode: AvatarCropMode;
  private trackMouse: boolean;
  private flipX: boolean;
  private fixedWidth?: number;
  private fixedHeight?: number;

  private parts: LoadedParts | null = null;
  private rafId: number | null = null;
  private lastTime = 0;
  private elapsed = 0;
  private destroyed = false;

  // 表情・ステート
  private baseExpression: AvatarExpression = "normal";
  private tempExpression: AvatarExpression | null = null;
  private tempExprTimer = 0;
  private comboCount = 0;

  // アクティブポーズ（バイバイ / 頑張って！）
  private activePose: AvatarPose = "idle";
  private poseElapsed = 0;
  private poseDuration = 0;

  // 視線・頭・体・右腕（グッドサイン）物理
  private gazeX = 0;
  private gazeY = 0;
  private targetGazeX = 0;
  private targetGazeY = 0;
  private manualGazeTimer = 0;

  private headAngle = 0;
  private headAngleVel = 0;
  private headOffsetY = 0;
  private headOffsetYVel = 0;
  private headOffsetX = 0;
  private headOffsetXVel = 0;

  private armAngle = 0;
  private armAngleVel = 0;
  private armOffsetY = 0;
  private armOffsetYVel = 0;

  private bodyBounceY = 0;
  private bodyBounceVel = 0;
  private bodyTilt = 0;
  private bodyTiltVel = 0;
  private bowAmount = 0;
  private targetBow = 0;

  // まばたき
  private blinkValue = 0;
  private blinkTimer = 2.6;
  private blinkPhase: "idle" | "closing" | "opening" = "idle";
  private doubleBlinkQueued = false;

  // 口角の上がり具合（px）
  private smileLift = 0;
  private targetSmileLift = 0;
  private smileDecayTimer = 0;

  // ほっぺの赤み
  private blushIntensity = 0;
  private targetBlush = 0;

  // パーティクル
  private particles: Particle[] = [];

  // ナビィ風（羽なし）光の玉＆軌跡（メンション先と完全統一）
  private fairyActive = false;
  private fairyX = THUMB_TIP.x;
  private fairyY = THUMB_TIP.y;
  private fairyAlpha = 0;
  private fairyScale = 1;
  private fairyTrail: { x: number; y: number }[] = [];
  private fairyDust: FairyDust[] = [];
  private fairyDustAccum = 0;
  private blowAirAlpha = 0;
  private absorbRingProgress = -1;

  private resizeObserver: ResizeObserver | null = null;
  private boundMouseMove: (e: MouseEvent) => void;
  private boundMouseLeave: () => void;

  constructor(options: Live2DAvatarOptions) {
    this.container = options.container;
    this.assetBasePath = (options.assetBasePath ?? "/avatar").replace(/\/$/, "");
    this.cropMode = options.cropMode ?? "bust";
    this.trackMouse = options.trackMouse ?? true;
    this.flipX = options.flipX ?? false;
    this.fixedWidth = options.width;
    this.fixedHeight = options.height;

    this.canvas = document.createElement("canvas");
    this.canvas.style.display = "block";
    this.canvas.style.width = "100%";
    this.canvas.style.height = "100%";
    this.canvas.style.pointerEvents = "none";
    this.canvas.setAttribute("aria-label", "Live2D風キャラクターアバター");
    this.container.appendChild(this.canvas);

    const ctx = this.canvas.getContext("2d");
    if (!ctx) {
      throw new Error("Canvas 2D context is not available");
    }
    this.ctx = ctx;

    this.boundMouseMove = (e: MouseEvent) => this.handleMouseMove(e);
    this.boundMouseLeave = () => {
      this.targetGazeX = 0;
      this.targetGazeY = 0;
    };

    if (this.trackMouse) {
      window.addEventListener("mousemove", this.boundMouseMove, { passive: true });
      window.addEventListener("mouseleave", this.boundMouseLeave, { passive: true });
    }

    this.updateCanvasSize();
    if (typeof ResizeObserver !== "undefined" && !this.fixedWidth && !this.fixedHeight) {
      this.resizeObserver = new ResizeObserver(() => this.updateCanvasSize());
      this.resizeObserver.observe(this.container);
    }

    void this.loadAssets().then(() => {
      if (!this.destroyed) {
        this.lastTime = performance.now();
        this.loop(this.lastTime);
      }
    });
  }

  private loadImage(filename: string): Promise<HTMLImageElement> {
    return new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () =>
        reject(new Error(`Failed to load avatar asset: ${this.assetBasePath}/${filename}`));
      img.src = `${this.assetBasePath}/${filename}`;
    });
  }

  private loadOptionalImage(filename: string): Promise<HTMLImageElement | null> {
    return new Promise((resolve) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => resolve(null);
      img.src = `${this.assetBasePath}/${filename}`;
    });
  }

  private async loadAssets(): Promise<void> {
    const [
      body,
      bodyIdle,
      armThumbSleeve,
      armThumbHand,
      armWaveHand,
      armAdvice,
      earLeft,
      headBase,
      irisLeft,
      irisRight,
      mouthNormal,
    ] = await Promise.all([
      this.loadImage("body.png"),
      this.loadOptionalImage("body_idle.png"),
      this.loadImage("arm_thumb_sleeve.png"),
      this.loadImage("arm_thumb_hand.png"),
      this.loadImage("arm_wave_hand.png"),
      this.loadImage("arm_advice.png"),
      this.loadImage("ear_left.png"),
      this.loadImage("head_base.png"),
      this.loadImage("iris_left.png"),
      this.loadImage("iris_right.png"),
      this.loadImage("mouth_normal.png"),
    ]);
    this.parts = {
      body,
      bodyIdle,
      armThumbSleeve,
      armThumbHand,
      armWaveHand,
      armAdvice,
      earLeft,
      headBase,
      irisLeft,
      irisRight,
      mouthNormal,
    };
  }

  private updateCanvasSize(): void {
    const renderScale = Math.min(3, Math.max(window.devicePixelRatio || 1, 2));
    const rect = this.container.getBoundingClientRect();
    const cw = this.fixedWidth ?? Math.max(this.container.clientWidth, rect.width);
    const ch = this.fixedHeight ?? Math.max(this.container.clientHeight, rect.height);
    if (cw <= 0 || ch <= 0) return;
    this.canvas.width = Math.max(1, Math.round(cw * renderScale));
    this.canvas.height = Math.max(1, Math.round(ch * renderScale));
  }

  private handleMouseMove(e: MouseEvent): void {
    const rect = this.canvas.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    const cx = rect.left + rect.width * 0.5;
    const cy = rect.top + rect.height * 0.36;
    this.targetGazeX = clamp((e.clientX - cx) / 340, -1, 1);
    this.targetGazeY = clamp((e.clientY - cy) / 260, -1, 1);
  }

  /** 指定した画面座標（キーボード上の次キーなど）へ視線と頭を向ける */
  public lookAtClientPoint(clientX: number, clientY: number): void {
    const rect = this.canvas.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    const cx = rect.left + rect.width * 0.5;
    const cy = rect.top + rect.height * 0.36;
    this.targetGazeX = clamp((clientX - cx) / 260, -1, 1);
    this.targetGazeY = clamp((clientY - cy) / 160, -1, 1);
    this.manualGazeTimer = 999;
  }

  // =========================================================================
  // 公開API（romaji-typing 連動用・前バージョン完全互換）
  // =========================================================================

  /** 正解キー入力時 */
  public onKeyHit(combo?: number): void {
    this.comboCount = typeof combo === "number" ? combo : this.comboCount + 1;

    this.headOffsetYVel += 64;
    this.bodyBounceVel += 30;
    const swayDir = this.comboCount % 2 === 0 ? 1 : -1;
    this.headAngleVel += swayDir * 0.28;
    // グッドサインをリズミカルにピクッと弾ませる
    this.armAngleVel += 0.65;
    this.armOffsetYVel -= 55;

    this.targetSmileLift = 1.6 + (this.comboCount % 2) * 0.7;
    this.smileDecayTimer = 0.16;

    if (this.comboCount >= 20 && this.comboCount % 10 === 0) {
      this.setTemporaryExpression("cheer", 900);
      this.spawnSparkles(4);
      this.targetBlush = 0.6;
    } else if (this.comboCount >= 10) {
      this.targetBlush = 0.3;
      if (this.comboCount % 5 === 0) {
        this.spawnSparkles(2);
      }
    }
  }

  /** ミスタイプ時 */
  public onKeyMiss(): void {
    this.comboCount = 0;
    this.targetBlush = 0.12;
    this.setTemporaryExpression("miss", 680);

    this.headOffsetXVel += (Math.random() > 0.5 ? 1 : -1) * 140;
    this.headAngleVel += (Math.random() > 0.5 ? 1 : -1) * 0.85;
    this.armAngleVel -= 1.05;
    this.armOffsetYVel += 85;
    this.targetSmileLift = 0;
    this.smileDecayTimer = 0;

    this.spawnSweat();
  }

  /** 1問クリア時 */
  public onWordComplete(): void {
    this.setTemporaryExpression("happy", 950);
    this.bodyBounceVel -= 125;
    this.headOffsetYVel -= 80;
    this.armAngleVel += 1.45;
    this.armOffsetYVel -= 130;
    this.targetSmileLift = 3.2;
    this.smileDecayTimer = 0.6;
    this.targetBlush = 0.5;
    this.spawnSparkles(5);
  }

  /** セッション終了・結果画面時 */
  public onSessionComplete(accuracyPercent = 95): void {
    const isGreat = accuracyPercent >= 90;
    this.baseExpression = isGreat ? "cheer" : "happy";
    this.targetBlush = isGreat ? 0.65 : 0.45;
    this.targetBow = 0.85;
    this.armAngleVel += 1.3;
    window.setTimeout(() => {
      if (!this.destroyed) this.targetBow = 0;
    }, 850);
    this.spawnSparkles(isGreat ? 8 : 5);
    this.spawnNotes(isGreat ? 3 : 1);
  }

  /** 表情を手動設定 */
  public setExpression(expression: AvatarExpression, durationMs?: number): void {
    if (durationMs && durationMs > 0) {
      this.setTemporaryExpression(expression, durationMs);
    } else {
      this.baseExpression = expression;
      this.tempExpression = null;
      this.tempExprTimer = 0;
      this.targetBlush =
        expression === "cheer" ? 0.6 : expression === "happy" ? 0.42 : 0;
    }
  }

  /** romaji-typing の画面状態に合わせる */
  public setScreenState(state: AvatarScreenState): void {
    if (state === "title") {
      this.comboCount = 0;
      this.baseExpression = "normal";
      this.targetBlush = 0.08;
      this.targetBow = 0;
    } else if (state === "play") {
      this.comboCount = 0;
      this.baseExpression = "focused";
      this.targetBlush = 0;
      this.targetBow = 0;
    } else if (state === "result") {
      this.baseExpression = "happy";
      this.targetBlush = 0.45;
    }
  }

  /** 全身 ("full") / バストアップ ("bust") 切替 */
  public setCropMode(mode: AvatarCropMode): void {
    this.cropMode = mode;
  }

  /** 左右反転のON/OFF切替 */
  public setFlipX(flipped: boolean): void {
    this.flipX = flipped;
  }

  /** マウス視線追従 ON/OFF */
  public setTrackMouse(enabled: boolean): void {
    if (this.trackMouse === enabled) return;
    this.trackMouse = enabled;
    if (enabled) {
      this.manualGazeTimer = 0;
      window.addEventListener("mousemove", this.boundMouseMove, { passive: true });
      window.addEventListener("mouseleave", this.boundMouseLeave, { passive: true });
    } else {
      window.removeEventListener("mousemove", this.boundMouseMove);
      window.removeEventListener("mouseleave", this.boundMouseLeave);
      this.targetGazeX = 0;
      this.targetGazeY = 0;
    }
  }

  /** 右手を軽やかに振って挨拶する「バイバイ」モーションを再生 */
  public playBye(durationMs = 2600): void {
    this.activePose = "bye";
    this.poseElapsed = 0;
    this.poseDuration = durationMs / 1000;
    this.setTemporaryExpression("happy", durationMs);
    this.targetBlush = 0.45;
    this.bodyBounceVel -= 60;
    this.spawnNotes(2);
    this.spawnSparkles(4);
  }

  /** グッドサインをグッ・グッと2回力強く上げる「頑張って！」モーションを再生 */
  public playGanbatte(durationMs = 2200): void {
    this.activePose = "ganbatte";
    this.poseElapsed = 0;
    this.poseDuration = durationMs / 1000;
    this.setTemporaryExpression("cheer", durationMs);
    this.targetBlush = 0.55;
    this.headOffsetYVel += 85;
    this.bodyBounceVel += 55;
    this.spawnSparkles(6);
  }

  /** 人差し指をピンッと立てて「ここがポイント！」と教えるアドバイスモーションを再生 */
  public playAdvice(durationMs = 2800): void {
    this.activePose = "advice";
    this.poseElapsed = 0;
    this.poseDuration = durationMs / 1000;
    this.setTemporaryExpression("focused", durationMs);
    this.targetSmileLift = 2.4;
    this.smileDecayTimer = durationMs / 1000;
    this.targetBlush = 0.18;
    this.headOffsetYVel -= 55;
    this.armOffsetYVel -= 95;
    // 指先まわりにひらめきキラキラを配置
    const colors = ["#fbbf24", "#38bdf8", "#fde047"];
    for (let i = 0; i < 4; i++) {
      this.particles.push({
        kind: "sparkle",
        x: 78 + (i - 1.5) * 26 + (Math.random() - 0.5) * 12,
        y: 332 + (Math.random() - 0.5) * 34,
        vx: (i - 1.5) * 14,
        vy: -26 - Math.random() * 24,
        size: 10 + Math.random() * 7,
        life: 0,
        maxLife: 0.85 + Math.random() * 0.35,
        rot: Math.random() * Math.PI,
        color: colors[i % colors.length],
      });
    }
  }

  /** 手品の「耳がでっかくなっちゃった！」モーションを再生（向かって左耳） */
  public playBigEar(durationMs = 3200): void {
    this.activePose = "bigEar";
    this.poseElapsed = 0;
    this.poseDuration = durationMs / 1000;
    this.setTemporaryExpression("surprised", durationMs);
    this.targetBlush = 0.28;
    this.headAngleVel += 0.7;
    this.bodyBounceVel -= 75;
    this.spawnSparkles(5);
    this.particles.push({
      kind: "exclaim",
      x: 78,
      y: 188,
      vx: -12,
      vy: -20,
      size: 38,
      life: 0,
      maxLife: 1.5,
      rot: -0.14,
      color: "#ef4444",
      delay: 0.25,
      text: "!!",
    });
  }

  /** 左からナビィ風（羽なし）の光が飛んできて胸に吸い込まれるモーション（メンション先と統一） */
  public playReceiveLight(): void {
    this.activePose = "receiveLight";
    this.poseElapsed = 0;
    this.poseDuration = 3.2;
    this.tempExpression = null;
    this.tempExprTimer = 0;
    this.targetBlush = 0.18;
    this.fairyActive = true;
    this.fairyX = -110;
    this.fairyY = 360;
    this.fairyAlpha = 0;
    this.fairyScale = 1.0;
    this.fairyTrail = [];
    this.fairyDust = [];
    this.fairyDustAccum = 0;
    this.blowAirAlpha = 0;
    this.absorbRingProgress = -1;
  }

  /** サムズアップの親指先がナビィ風（羽なし）に光り、息を吹きかけて左へ飛ばすモーション（メンション先と統一） */
  public playSendLight(): void {
    this.activePose = "sendLight";
    this.poseElapsed = 0;
    this.poseDuration = 3.45;
    this.tempExpression = null;
    this.tempExprTimer = 0;
    this.targetBlush = 0.25;
    this.fairyActive = true;
    this.fairyX = THUMB_TIP.x;
    this.fairyY = THUMB_TIP.y;
    this.fairyAlpha = 0;
    this.fairyScale = 0.3;
    this.fairyTrail = [];
    this.fairyDust = [];
    this.fairyDustAccum = 0;
    this.blowAirAlpha = 0;
    this.absorbRingProgress = -1;
    this.bodyBounceVel -= 40;
  }

  /** メンション先との互換エイリアス（playSendLight と同一） */
  public playThumbsUpBlow(): void {
    this.playSendLight();
  }
  /** リソース解放 */
  public destroy(): void {
    this.destroyed = true;
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    window.removeEventListener("mousemove", this.boundMouseMove);
    window.removeEventListener("mouseleave", this.boundMouseLeave);
    if (this.resizeObserver) {
      this.resizeObserver.disconnect();
      this.resizeObserver = null;
    }
    if (this.canvas.parentElement === this.container) {
      this.container.removeChild(this.canvas);
    }
  }

  // =========================================================================
  // 内部更新・物理シミュレーション
  // =========================================================================

  private setTemporaryExpression(expr: AvatarExpression, durationMs: number): void {
    this.tempExpression = expr;
    this.tempExprTimer = durationMs / 1000;
  }

  private getActiveExpression(): AvatarExpression {
    return this.tempExpression ?? this.baseExpression;
  }

  private spawnSparkles(count: number): void {
    const colors = ["#fbbf24", "#38bdf8", "#34d399", "#fde047"];
    for (let i = 0; i < count; i++) {
      const side = i % 2 === 0 ? -1 : 1;
      this.particles.push({
        kind: "sparkle",
        x: 245 + side * (115 + Math.random() * 90),
        y: 120 + Math.random() * 210,
        vx: side * (10 + Math.random() * 22),
        vy: -24 - Math.random() * 38,
        size: 10 + Math.random() * 9,
        life: 0,
        maxLife: 0.75 + Math.random() * 0.45,
        rot: Math.random() * Math.PI,
        color: colors[i % colors.length],
      });
    }
  }

  private spawnSweat(): void {
    this.particles.push({
      kind: "sweat",
      x: 382,
      y: 205,
      vx: 10,
      vy: 36,
      size: 15,
      life: 0,
      maxLife: 0.65,
      rot: 0.18,
      color: "#60a5fa",
    });
  }

  private spawnNotes(count: number): void {
    const colors = ["#38bdf8", "#fb923c", "#a78bfa"];
    for (let i = 0; i < count; i++) {
      this.particles.push({
        kind: "note",
        x: 130 + i * 135 + (Math.random() - 0.5) * 35,
        y: 145 + Math.random() * 55,
        vx: (Math.random() - 0.5) * 24,
        vy: -42 - Math.random() * 22,
        size: 22,
        life: 0,
        maxLife: 1.2,
        rot: (Math.random() - 0.5) * 0.3,
        color: colors[i % colors.length],
      });
    }
  }

  private loop(now: number): void {
    if (this.destroyed) return;
    const dt = Math.min(0.05, Math.max(0.001, (now - this.lastTime) / 1000));
    this.lastTime = now;
    this.elapsed += dt;

    this.updatePhysics(dt);
    this.render();

    this.rafId = requestAnimationFrame((t) => this.loop(t));
  }

  private updatePhysics(dt: number): void {
    if (this.tempExprTimer > 0) {
      this.tempExprTimer -= dt;
      if (this.tempExprTimer <= 0) {
        this.tempExpression = null;
        this.tempExprTimer = 0;
      }
    }

    if (this.activePose !== "idle") {
      this.poseElapsed += dt;
      if (this.activePose === "sendLight") {
        this.updateFairyBlow(dt);
      } else if (this.activePose === "receiveLight") {
        this.updateReceiveLight(dt);
      }
      if (this.poseElapsed >= this.poseDuration) {
        this.activePose = "idle";
        this.poseElapsed = 0;
        this.poseDuration = 0;
        this.fairyActive = false;
        this.fairyTrail = [];
        this.blowAirAlpha = 0;
        this.absorbRingProgress = -1;
        this.targetBlush =
          this.baseExpression === "cheer"
            ? 0.6
            : this.baseExpression === "happy"
            ? 0.42
            : 0;
      }
    }

    // ナビィ風光の粉パーティクル更新（ポーズ終了後も余韻で消えるまで継続）
    for (let i = this.fairyDust.length - 1; i >= 0; i--) {
      const d = this.fairyDust[i];
      d.life += dt;
      d.x += d.vx * dt;
      d.y += d.vy * dt;
      d.vy += 12 * dt;
      if (d.life >= d.maxLife) {
        this.fairyDust.splice(i, 1);
      }
    }

    // 反転時はマウス視線追従の左右も反転させて自然にカーソル方向を見る
    if (this.manualGazeTimer > 0) {
      this.manualGazeTimer = Math.max(0, this.manualGazeTimer - dt);
    }

    let gxTarget = this.flipX ? -this.targetGazeX : this.targetGazeX;
    let gyTarget = this.targetGazeY;
    if (!this.trackMouse && this.manualGazeTimer <= 0) {
      gxTarget = Math.sin(this.elapsed * 0.7) * 0.22;
      gyTarget = Math.cos(this.elapsed * 0.5) * 0.14;
    }
    // 光吹きかけ・光受け取り中は視線で光を追う
    if (this.activePose === "sendLight") {
      const t = this.poseElapsed;
      if (t < 1.55) {
        gxTarget = -0.62;
        gyTarget = 0.52;
      } else {
        gxTarget = -0.95;
        gyTarget = -0.15;
      }
    } else if (this.activePose === "receiveLight") {
      const t = this.poseElapsed;
      if (t < 1.15) {
        const p = clamp(t / 1.15, 0, 1);
        gxTarget = lerp(-0.95, 0.0, p);
        gyTarget = lerp(0.0, 0.55, p);
      } else {
        gxTarget = 0;
        gyTarget = 0.35;
      }
    }
    this.gazeX = lerp(this.gazeX, gxTarget, clamp(dt * 7.5, 0, 1));
    this.gazeY = lerp(this.gazeY, gyTarget, clamp(dt * 7.5, 0, 1));

    const breathPhase = this.elapsed * 2.1;
    const idleHeadAngle =
      Math.sin(this.elapsed * 1.15) * 0.018 + this.gazeX * 0.045;
    const idleHeadY = Math.sin(breathPhase - 0.4) * 3.0 + this.gazeY * 3.4;

    this.bowAmount = lerp(this.bowAmount, this.targetBow, clamp(dt * 6, 0, 1));

    const targetHAngle = idleHeadAngle + this.bowAmount * 0.055;
    this.headAngleVel += (targetHAngle - this.headAngle) * 140 * dt;
    this.headAngleVel *= Math.exp(-12 * dt);
    this.headAngle += this.headAngleVel * dt;

    const targetHY = idleHeadY + this.bowAmount * 20;
    this.headOffsetYVel += (targetHY - this.headOffsetY) * 160 * dt;
    this.headOffsetYVel *= Math.exp(-13 * dt);
    this.headOffsetY += this.headOffsetYVel * dt;

    const targetHX = this.gazeX * 4.2;
    this.headOffsetXVel += (targetHX - this.headOffsetX) * 180 * dt;
    this.headOffsetXVel *= Math.exp(-14 * dt);
    this.headOffsetX += this.headOffsetXVel * dt;

    // 右腕（グッドサイン）の自然なバネ揺れ
    const idleArmAngle = Math.sin(breathPhase - 0.6) * 0.025;
    this.armAngleVel += (idleArmAngle - this.armAngle) * 120 * dt;
    this.armAngleVel *= Math.exp(-10 * dt);
    this.armAngle += this.armAngleVel * dt;

    this.armOffsetYVel += (0 - this.armOffsetY) * 140 * dt;
    this.armOffsetYVel *= Math.exp(-11 * dt);
    this.armOffsetY += this.armOffsetYVel * dt;

    this.bodyBounceVel += (0 - this.bodyBounceY) * 150 * dt;
    this.bodyBounceVel *= Math.exp(-11 * dt);
    this.bodyBounceY += this.bodyBounceVel * dt;

    const targetBodyTilt = this.gazeX * 0.014 + Math.sin(this.elapsed * 0.85) * 0.007;
    this.bodyTiltVel += (targetBodyTilt - this.bodyTilt) * 90 * dt;
    this.bodyTiltVel *= Math.exp(-10 * dt);
    this.bodyTilt += this.bodyTiltVel * dt;

    // まばたき制御
    const expr = this.getActiveExpression();
    if (expr === "happy" || expr === "cheer" || expr === "miss") {
      this.blinkValue = lerp(this.blinkValue, 0, clamp(dt * 12, 0, 1));
      this.blinkPhase = "idle";
    } else {
      if (this.blinkPhase === "idle") {
        this.blinkTimer -= dt;
        if (this.blinkTimer <= 0) {
          this.blinkPhase = "closing";
          this.doubleBlinkQueued = Math.random() < 0.22;
        }
      } else if (this.blinkPhase === "closing") {
        this.blinkValue += dt * 14;
        if (this.blinkValue >= 1) {
          this.blinkValue = 1;
          this.blinkPhase = "opening";
        }
      } else if (this.blinkPhase === "opening") {
        this.blinkValue -= dt * 10.5;
        if (this.blinkValue <= 0) {
          this.blinkValue = 0;
          if (this.doubleBlinkQueued) {
            this.doubleBlinkQueued = false;
            this.blinkPhase = "closing";
          } else {
            this.blinkPhase = "idle";
            this.blinkTimer = 2.4 + Math.random() * 3.4;
          }
        }
      }
    }

    if (this.smileDecayTimer > 0) {
      this.smileDecayTimer -= dt;
      if (this.smileDecayTimer <= 0) {
        this.targetSmileLift = 0;
      }
    }
    const baseLift =
      expr === "cheer" ? 4.0 : expr === "happy" ? 2.8 : 0;
    const goalLift = Math.max(baseLift, this.targetSmileLift);
    this.smileLift = lerp(this.smileLift, goalLift, clamp(dt * 14, 0, 1));

    this.blushIntensity = lerp(this.blushIntensity, this.targetBlush, clamp(dt * 5, 0, 1));

    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      if (p.delay && p.delay > 0) {
        p.delay -= dt;
        continue;
      }
      p.life += dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.rot += dt * 1.5;
      if (p.life >= p.maxLife) {
        this.particles.splice(i, 1);
      }
    }
  }

  // =========================================================================
  // 描画処理
  // =========================================================================

  private render(): void {
    const ctx = this.ctx;
    const cw = this.canvas.width;
    const ch = this.canvas.height;
    ctx.clearRect(0, 0, cw, ch);

    if (!this.parts) return;

    const view =
      this.cropMode === "bust"
        ? { x: -12, y: 4, w: 522, h: 635 }
        : { x: -16, y: 4, w: 530, h: 1016 };

    const scale = Math.min(cw / view.w, ch / view.h);
    const offsetX = (cw - view.w * scale) * 0.5 - view.x * scale;
    const offsetY =
      this.cropMode === "bust"
        ? ch - (view.y + view.h) * scale + 10 * scale
        : (ch - view.h * scale) * 0.5 - view.y * scale;

    ctx.save();
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";
    if (this.flipX) {
      ctx.translate(cw, 0);
      ctx.scale(-1, 1);
    }
    ctx.translate(offsetX, offsetY);
    ctx.scale(scale, scale);

    const breath = Math.sin(this.elapsed * 2.1);

    // ポーズごとのモーション計算
    let posePullY = 0;
    let poseScaleY = 1;
    let poseScaleX = 1;
    let poseHeadTilt = 0;
    let poseHeadNodY = 0;
    let poseHeadShiftX = 0;
    let poseArmShiftX = 0;
    let poseArmAngle = 0;
    let poseArmLiftY = 0;
    let poseWristAngle = 0;
    let bigEarScale = 1;
    let bigEarWobble = 0;

    if (this.activePose === "bye") {
      // そっと小首を傾げながら、肘を軽く持ち上げて手首から先を軽やかにフリフリ振るバイバイ
      const env =
        Math.min(1, this.poseElapsed * 4.5) *
        Math.min(1, (this.poseDuration - this.poseElapsed) * 3.5);
      poseArmAngle = -0.05 * env;
      poseArmLiftY = -14 * env;
      poseWristAngle = Math.sin(this.poseElapsed * 9.5) * 0.22 * env;
      poseHeadTilt = 0.042 * env;
    } else if (this.activePose === "ganbatte") {
      // グッドサインをグッ・グッと2回力強く上げる応援モーション（手首スナップ付き）
      const t = this.poseElapsed;
      const pump1 = Math.exp(-Math.pow((t - 0.35) / 0.16, 2));
      const pump2 = Math.exp(-Math.pow((t - 0.95) / 0.18, 2));
      const pump = Math.max(pump1, pump2);
      posePullY = pump * 8;
      poseScaleY = 1 - pump * 0.018;
      poseScaleX = 1 + pump * 0.01;
      poseHeadNodY = pump * 7;
      poseHeadTilt = -pump * 0.032;
      poseArmAngle = pump * 0.10;
      poseWristAngle = pump * 0.14;
      poseArmLiftY = -pump * 20;
    } else if (this.activePose === "advice") {
      // 人差し指をピンッと立てて「ここがポイント！」と2回軽く強調するアドバイスモーション
      const t = this.poseElapsed;
      const env =
        Math.min(1, t * 5.0) *
        Math.min(1, (this.poseDuration - t) * 4.0);
      const tap1 = Math.exp(-Math.pow((t - 0.38) / 0.15, 2));
      const tap2 = Math.exp(-Math.pow((t - 1.15) / 0.16, 2));
      const tap = Math.max(tap1, tap2);
      poseArmLiftY = (-12 - tap * 14) * env;
      poseArmAngle = (0.05 + tap * 0.08) * env;
      poseHeadTilt = -0.048 * env;
      poseHeadNodY = tap * 6 * env;
    } else if (this.activePose === "bigEar") {
      // 手品「耳がでっかくなっちゃった！」：ボヨヨ〜ンと約2.9倍に膨らんでプルプル震える！
      const t = this.poseElapsed;
      const rem = this.poseDuration - t;
      const growIn = clamp((t - 0.18) / 0.38, 0, 1);
      const shrinkOut = clamp(rem / 0.38, 0, 1);
      const env = Math.min(growIn, shrinkOut);
      // オーバーシュート弾性振動
      const spring =
        t > 0.18 && rem > 0.38
          ? Math.exp(-(t - 0.18) * 3.2) * Math.sin((t - 0.18) * 18) * 0.38
          : 0;
      const idleJelly = env * Math.sin(t * 11) * 0.06;
      bigEarScale = 1 + env * 1.9 + spring + idleJelly;
      bigEarWobble = -env * Math.sin(t * 13) * 0.07;
      // 巨大化した左耳が画面内に綺麗に収まるようわずかに右へ寄せつつ驚きの傾き
      // 腕の位置はそのまま（バイバイのポーズと同じ位置）でパーの手を添える
      poseHeadShiftX = 34 * env;
      poseHeadTilt = 0.065 * env;
    } else if (this.activePose === "receiveLight") {
      // 胸に光が吸い込まれる瞬間にそっと受け止める優しいうなずき＆引き寄せ（メンション先と統一）
      const t = this.poseElapsed;
      if (t >= 1.05 && t < 2.65) {
        const rEnv = Math.sin(clamp((t - 1.05) / 1.6, 0, 1) * Math.PI);
        poseHeadNodY = 8.5 * rEnv;
        poseHeadTilt = 0.035 * rEnv;
        posePullY = 4.5 * rEnv;
        poseScaleY = 1 - 0.012 * rEnv;
        poseArmLiftY = -8 * rEnv;
      }
    } else if (this.activePose === "sendLight") {
      // 息を吹きかけるため少し親指の方へ傾け、飛んでいくのを見送る（メンション先と統一）
      const t = this.poseElapsed;
      if (t >= 0.85 && t < 1.65) {
        const bEnv = Math.sin(((t - 0.85) / 0.8) * Math.PI);
        poseHeadTilt = -0.055 * bEnv;
        poseHeadNodY = 7 * bEnv;
        poseArmLiftY = -10 * bEnv;
      } else if (t >= 1.65) {
        const wEnv =
          Math.min(1, (t - 1.65) * 2.5) *
          Math.min(1, (this.poseDuration - t) * 2.5);
        poseHeadTilt = -0.03 * wEnv;
      }
    }

    const bodyScaleY = (1 + breath * 0.008) * poseScaleY;
    const bodyScaleX = (1 - breath * 0.004) * poseScaleX;
    const bodyShiftY = this.bodyBounceY + breath * 2.0 + posePullY;

    const headTx = this.headOffsetX + poseHeadShiftX;
    const headTy = bodyShiftY + this.headOffsetY + poseHeadNodY;

    const useIdleBody =
      this.parts.bodyIdle !== null &&
      (this.activePose === "idle" || this.activePose === "receiveLight");

    // 1. 体レイヤー（待機・光受け取り時は両腕を下ろした自然な立ち姿、アクション時は左腕下ろし＋専用右腕）
    ctx.save();
    ctx.translate(245, 980 + bodyShiftY);
    ctx.rotate(this.bodyTilt + poseHeadTilt * 0.22);
    ctx.scale(bodyScaleX, bodyScaleY);
    ctx.translate(-245, -980);
    ctx.drawImage(useIdleBody ? this.parts.bodyIdle! : this.parts.body, 0, 0, SRC_W, SRC_H);

    // 2. 右腕レイヤー（バイバイ・頑張って・耳拡大・光飛ばし時：体の前面＆顔の奥に2関節構造で描画）
    //    ※アドバイス時は人差し指が顔より手前に来るよう、頭部描画の後に描画する！
    if (!useIdleBody && this.activePose !== "advice") {
      ctx.save();
      ctx.translate(
        THUMB_ARM_PIVOT.x + poseArmShiftX,
        THUMB_ARM_PIVOT.y + this.armOffsetY + poseArmLiftY
      );
      ctx.rotate(this.armAngle + poseArmAngle);
      ctx.translate(-THUMB_ARM_PIVOT.x, -THUMB_ARM_PIVOT.y);
      // 2a. 肘から先の白い袖・カフス
      ctx.drawImage(this.parts.armThumbSleeve, 0, 0, SRC_W, SRC_H);
      // 2b. 手首から先（バイバイ・耳拡大時はパーの手👋、それ以外はサムズアップ手👍）
      const activeHandImg =
        this.activePose === "bye" || this.activePose === "bigEar"
          ? this.parts.armWaveHand
          : this.parts.armThumbHand;
      ctx.save();
      ctx.translate(THUMB_WRIST_PIVOT.x, THUMB_WRIST_PIVOT.y);
      ctx.rotate(this.armAngle * 0.75 + poseWristAngle);
      ctx.translate(-THUMB_WRIST_PIVOT.x, -THUMB_WRIST_PIVOT.y);
      ctx.drawImage(activeHandImg, 0, 0, SRC_W, SRC_H);
      ctx.restore();
      ctx.restore();
    }

    ctx.restore();

    // 3. 頭部レイヤー
    ctx.save();
    ctx.translate(NECK_PIVOT.x + headTx, NECK_PIVOT.y + headTy);
    ctx.rotate(this.headAngle + poseHeadTilt);
    ctx.translate(-NECK_PIVOT.x, -NECK_PIVOT.y);

    // 本物の左耳パーツ（常にheadBaseの奥に描画し、bigEar時はそのまま約2.9倍にボヨーンと拡大！）
    ctx.save();
    ctx.translate(LEFT_EAR_PIVOT.x, LEFT_EAR_PIVOT.y);
    ctx.rotate(bigEarWobble);
    ctx.scale(bigEarScale, bigEarScale * (bigEarScale > 1.05 ? 0.94 : 1.0));
    ctx.translate(-LEFT_EAR_PIVOT.x, -LEFT_EAR_PIVOT.y);
    ctx.drawImage(this.parts.earLeft, 0, 0, SRC_W, SRC_H);
    ctx.restore();

    // 頭部ベース（左耳を分離済み・元絵の髪・眉・まつ毛・二重・鼻・チークがそのまま！）
    ctx.drawImage(this.parts.headBase, 0, 0, SRC_W, SRC_H);

    // ほっぺの赤みブースト
    if (this.blushIntensity > 0.02) {
      this.drawBlush(ctx, this.blushIntensity);
    }

    // 左右の目（元絵の上まつ毛＆白目を活かした視線追従・まばたき・表情変化）
    const expr = this.getActiveExpression();
    this.drawEye(ctx, LEFT_EYE, this.parts.irisLeft, expr, false);
    this.drawEye(ctx, RIGHT_EYE, this.parts.irisRight, expr, true);

    // 口（驚き・ミス以外は元絵の mouth_normal.png のまま口角だけ自然に変化）
    this.drawMouth(ctx, expr, this.smileLift);

    ctx.restore();

    // 3.5 アドバイス時の右腕（人差し指が顔より手前に来るように頭部の前面に描画！）
    if (this.activePose === "advice") {
      ctx.save();
      ctx.translate(245, 980 + bodyShiftY);
      ctx.rotate(this.bodyTilt + poseHeadTilt * 0.22);
      ctx.scale(bodyScaleX, bodyScaleY);
      ctx.translate(-245, -980);

      ctx.translate(THUMB_ARM_PIVOT.x, THUMB_ARM_PIVOT.y + this.armOffsetY + poseArmLiftY);
      ctx.rotate(this.armAngle + poseArmAngle);
      ctx.translate(-THUMB_ARM_PIVOT.x, -THUMB_ARM_PIVOT.y);
      ctx.drawImage(this.parts.armAdvice, 0, 0, SRC_W, SRC_H);
      ctx.restore();
    }

    // 4. パーティクルエフェクト
    this.drawParticles(ctx);

    // 5. 息の風筋 & ナビィ風（羽なし）光の玉＋光の粉＋胸の吸収波紋（メンション先と完全統一）
    if (this.blowAirAlpha > 0.01) {
      this.drawBlowAir(ctx, this.blowAirAlpha);
    }
    if (this.fairyActive || this.fairyDust.length > 0 || this.absorbRingProgress >= 0) {
      this.drawFairyLight(ctx);
    }

    ctx.restore();
  }

  private drawBlush(ctx: CanvasRenderingContext2D, alpha: number): void {
    const drawCheek = (cx: number, cy: number) => {
      const grad = ctx.createRadialGradient(cx, cy, 2, cx, cy, 34);
      grad.addColorStop(0, `rgba(255, 114, 110, ${(0.34 * alpha).toFixed(3)})`);
      grad.addColorStop(1, "rgba(255, 114, 110, 0)");
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.ellipse(cx, cy, 34, 20, 0, 0, Math.PI * 2);
      ctx.fill();
    };
    drawCheek(134, 306);
    drawCheek(332, 316);
  }

  /** 元絵の目元肌色に完全に馴染むフェザー付き肌色カバーを描く */
  private fillSoftEyeSkin(ctx: CanvasRenderingContext2D, eye: EyeConfig): void {
    ctx.save();
    ctx.translate(eye.coverCx, eye.coverCy);
    ctx.scale(eye.coverRx, eye.coverRy);
    const grad = ctx.createRadialGradient(0, 0, 0.05, 0, 0, 1.0);
    grad.addColorStop(0, "rgba(253, 205, 170, 1)");
    grad.addColorStop(0.76, "rgba(251, 200, 165, 1)");
    grad.addColorStop(0.92, "rgba(249, 196, 160, 0.85)");
    grad.addColorStop(1, "rgba(249, 196, 160, 0)");
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(0, 0, 1.0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  private drawEye(
    ctx: CanvasRenderingContext2D,
    eye: EyeConfig,
    irisImg: HTMLImageElement,
    expr: AvatarExpression,
    isRight: boolean
  ): void {
    ctx.save();

    // 1. 笑顔・応援の上品なにっこり目（⌒ ⌒）
    if (expr === "happy" || expr === "cheer") {
      this.fillSoftEyeSkin(ctx, eye);

      // 温かみのある太めのにっこりアーチ線（元絵のまつ毛の太さに合わせる）
      ctx.strokeStyle = "#261712";
      ctx.lineCap = "round";
      ctx.lineWidth = 5.2;
      ctx.beginPath();
      ctx.moveTo(eye.scleraCx - 29, eye.scleraCy + 4);
      ctx.quadraticCurveTo(eye.scleraCx, eye.scleraCy - 17, eye.scleraCx + 29, eye.scleraCy + 4);
      ctx.stroke();

      // 控えめな二重ライン
      ctx.strokeStyle = "rgba(130, 82, 60, 0.42)";
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(eye.scleraCx - 20, eye.scleraCy - 10);
      ctx.quadraticCurveTo(eye.scleraCx, eye.scleraCy - 21, eye.scleraCx + 20, eye.scleraCy - 10);
      ctx.stroke();

      ctx.restore();
      return;
    }

    // 2. 通常・集中・驚き・ミス（元絵のまつ毛・白目をそのまま活かして黒目だけを動かす！）
    ctx.save();
    ctx.beginPath();
    ctx.ellipse(
      eye.scleraCx,
      eye.scleraCy + 1,
      eye.scleraRx,
      eye.scleraRy,
      isRight ? 0.04 : -0.04,
      0,
      Math.PI * 2
    );
    ctx.clip();

    const lookX = this.gazeX * 7.5;
    const lookY = this.gazeY * 3.8 + (expr === "miss" ? 2.0 : 0);
    const irisScale = expr === "surprised" ? 0.90 : 1.0;
    const iw = irisImg.width * irisScale;
    const ih = irisImg.height * irisScale;
    ctx.drawImage(
      irisImg,
      eye.irisCx + lookX - iw * 0.5,
      eye.irisCy + lookY - ih * 0.5,
      iw,
      ih
    );
    ctx.restore();

    // 3. ミス時の上品な困り目（少し目を細め、上まぶたがハの字に傾く）
    if (expr === "miss") {
      const tilt = isRight ? 6.5 : -6.5;
      ctx.save();
      ctx.beginPath();
      ctx.ellipse(eye.coverCx, eye.coverCy, eye.coverRx, eye.coverRy, 0, 0, Math.PI * 2);
      ctx.clip();

      const lidGrad = ctx.createLinearGradient(
        eye.coverCx,
        eye.coverCy - eye.coverRy,
        eye.coverCx,
        eye.coverCy + 4
      );
      lidGrad.addColorStop(0, "#fdcda9");
      lidGrad.addColorStop(1, "#f9c49e");
      ctx.fillStyle = lidGrad;
      ctx.beginPath();
      ctx.moveTo(eye.coverCx - eye.coverRx, eye.coverCy - eye.coverRy);
      ctx.lineTo(eye.coverCx + eye.coverRx, eye.coverCy - eye.coverRy);
      ctx.lineTo(eye.coverCx + eye.coverRx, eye.scleraCy - 4 + tilt);
      ctx.quadraticCurveTo(
        eye.scleraCx,
        eye.scleraCy - 7,
        eye.coverCx - eye.coverRx,
        eye.scleraCy - 4 - tilt
      );
      ctx.closePath();
      ctx.fill();

      ctx.strokeStyle = "#261712";
      ctx.lineWidth = 4.6;
      ctx.lineCap = "round";
      ctx.beginPath();
      ctx.moveTo(eye.scleraCx - 28, eye.scleraCy - 3 - tilt * 0.72);
      ctx.quadraticCurveTo(
        eye.scleraCx,
        eye.scleraCy - 9,
        eye.scleraCx + 28,
        eye.scleraCy - 3 + tilt * 0.72
      );
      ctx.stroke();
      ctx.restore();

      ctx.restore();
      return;
    }

    // 4. まばたき（上から肌色の上まぶたが自然に降りてくる）
    if (this.blinkValue > 0.02) {
      const lidY = lerp(eye.lashTopY - 2, eye.scleraCy + 11, this.blinkValue);
      ctx.save();
      ctx.beginPath();
      ctx.ellipse(eye.coverCx, eye.coverCy, eye.coverRx, eye.coverRy, 0, 0, Math.PI * 2);
      ctx.clip();

      const lidGrad = ctx.createLinearGradient(
        eye.coverCx,
        eye.coverCy - eye.coverRy,
        eye.coverCx,
        lidY + 6
      );
      lidGrad.addColorStop(0, "#fdcda9");
      lidGrad.addColorStop(1, "#f9c49e");
      ctx.fillStyle = lidGrad;
      ctx.beginPath();
      ctx.moveTo(eye.coverCx - eye.coverRx, eye.coverCy - eye.coverRy);
      ctx.lineTo(eye.coverCx + eye.coverRx, eye.coverCy - eye.coverRy);
      ctx.lineTo(eye.coverCx + eye.coverRx, lidY);
      ctx.quadraticCurveTo(
        eye.scleraCx,
        lidY + (this.blinkValue > 0.6 ? 6 : -5),
        eye.coverCx - eye.coverRx,
        lidY
      );
      ctx.closePath();
      ctx.fill();

      if (this.blinkValue > 0.25) {
        ctx.strokeStyle = "#261712";
        ctx.lineWidth = lerp(4.2, 5.2, this.blinkValue);
        ctx.lineCap = "round";
        ctx.beginPath();
        ctx.moveTo(eye.scleraCx - 29, lidY - 1);
        ctx.quadraticCurveTo(
          eye.scleraCx,
          lidY + lerp(-4, 6, this.blinkValue),
          eye.scleraCx + 29,
          lidY - 1
        );
        ctx.stroke();
      }
      ctx.restore();
    }

    ctx.restore();
  }

  private drawMouth(
    ctx: CanvasRenderingContext2D,
    expr: AvatarExpression,
    smileLift: number
  ): void {
    if (!this.parts) return;
    const mx = MOUTH_CENTER.x;
    const my = MOUTH_CENTER.y;

    // 1. ミス時：小さくキュッとすぼめた困り口
    if (expr === "miss") {
      ctx.save();
      ctx.lineCap = "round";
      ctx.lineJoin = "round";

      ctx.fillStyle = "rgba(232, 146, 120, 0.45)";
      ctx.beginPath();
      ctx.ellipse(mx, my + 5, 16, 4.5, 0, 0, Math.PI * 2);
      ctx.fill();

      ctx.strokeStyle = "#422116";
      ctx.lineWidth = 3.4;
      ctx.beginPath();
      ctx.moveTo(mx - 19, my + 3);
      ctx.quadraticCurveTo(mx, my - 4, mx + 19, my + 3);
      ctx.stroke();

      ctx.restore();
      return;
    }

    // 2. 驚き時：小さく「おっ」と開いた口
    if (expr === "surprised") {
      ctx.save();
      ctx.lineCap = "round";
      ctx.lineJoin = "round";

      ctx.fillStyle = "rgba(235, 148, 122, 0.48)";
      ctx.beginPath();
      ctx.ellipse(mx, my + 8, 14, 5.5, 0, 0, Math.PI * 2);
      ctx.fill();

      const g = ctx.createRadialGradient(mx, my + 1, 2, mx, my + 2, 12);
      g.addColorStop(0, "#c8625c");
      g.addColorStop(1, "#df877c");
      ctx.fillStyle = g;
      ctx.strokeStyle = "#422116";
      ctx.lineWidth = 3.2;
      ctx.beginPath();
      ctx.ellipse(mx, my + 1, 10.5, 8.8, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      ctx.restore();
      return;
    }

    // 2.5 息を吹きかける「ふぅ〜っ」口（メンション先と統一）
    if (expr === "blow") {
      ctx.save();
      ctx.lineCap = "round";
      ctx.fillStyle = "rgba(235, 148, 122, 0.56)";
      ctx.beginPath();
      ctx.ellipse(mx - 2, my + 5, 11, 5.5, 0, 0, Math.PI * 2);
      ctx.fill();

      const g = ctx.createRadialGradient(mx - 2, my + 1, 1, mx - 2, my + 1, 7.5);
      g.addColorStop(0, "#c8625c");
      g.addColorStop(1, "#e58c82");
      ctx.fillStyle = g;
      ctx.strokeStyle = "#422116";
      ctx.lineWidth = 3.0;
      ctx.beginPath();
      ctx.ellipse(mx - 2, my + 1, 6.5, 5.8, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      ctx.restore();
      return;
    }

    // 3. それ以外：元絵の mouth_normal.png のまま口角の左右だけ滑らかに持ち上げる
    if (smileLift < 0.08) {
      ctx.drawImage(
        this.parts.mouthNormal,
        MOUTH_RECT.x,
        MOUTH_RECT.y,
        MOUTH_RECT.w,
        MOUTH_RECT.h
      );
      return;
    }

    const slices = 24;
    const sw = MOUTH_RECT.w / slices;
    const scaleX = 1 + smileLift * 0.012;
    const dstTotalW = MOUTH_RECT.w * scaleX;
    const dstStartX = MOUTH_CENTER.x - dstTotalW * 0.5;
    const dw = dstTotalW / slices;

    for (let i = 0; i < slices; i++) {
      const u = ((i + 0.5) / slices) * 2 - 1;
      const liftY = -smileLift * (u * u * 1.15);
      ctx.drawImage(
        this.parts.mouthNormal,
        i * sw,
        0,
        sw + 0.6,
        MOUTH_RECT.h,
        dstStartX + i * dw,
        MOUTH_RECT.y + liftY,
        dw + 0.6,
        MOUTH_RECT.h
      );
    }
  }

  private updateFairyBlow(dt: number): void {
    const t = this.poseElapsed;
    // ローカル-X方向（通常時は画面左へ、左右反転時は自動で画面右へ飛ぶ）
    const flyDir = -1;

    if (t < 0.85) {
      // Phase 1: 親指の先でポワッと点灯＆脈動
      const p = clamp(t / 0.45, 0, 1);
      this.fairyAlpha = p;
      this.fairyScale = 0.35 + p * 0.65 + Math.sin(t * 10) * 0.06;
      this.fairyX = THUMB_TIP.x + Math.sin(t * 4.5) * 2.5;
      this.fairyY = THUMB_TIP.y - 6 + Math.cos(t * 3.8) * 3.0;
      this.blowAirAlpha = 0;
      this.tempExpression = "normal";
      this.tempExprTimer = 0.2;
    } else if (t < 1.6) {
      // Phase 2: 「ふぅ〜っ」と息を吹きかける
      const p = (t - 0.85) / 0.75;
      this.tempExpression = "blow";
      this.tempExprTimer = 0.2;
      this.blowAirAlpha = Math.sin(p * Math.PI);
      this.fairyAlpha = 1;
      this.fairyScale = 1.0 + Math.sin(t * 18) * 0.1 + p * 0.14;
      this.fairyX = THUMB_TIP.x + flyDir * (p * p * 18) + Math.sin(t * 26) * 2.5;
      this.fairyY = THUMB_TIP.y - 6 - p * 16 + Math.cos(t * 22) * 2.0;
    } else {
      // Phase 3: 画面の左端の外まで優雅な波打ち軌道で飛翔！
      const p = clamp((t - 1.6) / 1.45, 0, 1);
      const ease = p * p * (2.2 - 1.2 * p);
      this.blowAirAlpha = 0;
      if (t > 2.05) {
        this.tempExpression = "happy";
        this.tempExprTimer = 0.5;
      } else {
        this.tempExpression = "normal";
        this.tempExprTimer = 0.2;
      }

      const startX = THUMB_TIP.x + flyDir * 18;
      const startY = THUMB_TIP.y - 22;
      const travelX = 320 * ease;
      this.fairyX = startX + flyDir * travelX;
      this.fairyY =
        startY -
        85 * Math.sin(p * Math.PI * 0.75) +
        Math.sin(p * Math.PI * 3.2) * 20;
      this.fairyScale = 1.12 - p * 0.25 + Math.sin(t * 14) * 0.08;
      this.fairyAlpha = p > 0.82 ? clamp(1 - (p - 0.82) / 0.18, 0, 1) : 1;

      this.fairyTrail.push({ x: this.fairyX, y: this.fairyY });
      if (this.fairyTrail.length > 18) {
        this.fairyTrail.shift();
      }
    }

    this.fairyDustAccum += dt * (t >= 1.6 ? 45 : 16);
    while (this.fairyDustAccum >= 1 && this.fairyAlpha > 0.1) {
      this.fairyDustAccum -= 1;
      const ang = Math.random() * Math.PI * 2;
      const spd = 8 + Math.random() * 24;
      this.fairyDust.push({
        x: this.fairyX + (Math.random() - 0.5) * 14,
        y: this.fairyY + (Math.random() - 0.5) * 14,
        vx: Math.cos(ang) * spd - (t >= 1.6 ? flyDir * 35 : 0),
        vy: Math.sin(ang) * spd - 10,
        size: 2.2 + Math.random() * 3.8,
        life: 0,
        maxLife: 0.45 + Math.random() * 0.45,
        isWhite: Math.random() < 0.45,
      });
    }
  }

  private updateReceiveLight(dt: number): void {
    const t = this.poseElapsed;

    if (t < 1.2) {
      // Phase 1: 左端から優雅な弧を描いて胸元へ飛んでくる
      const p = clamp(t / 1.2, 0, 1);
      const ease = 1 - Math.pow(1 - p, 2.2);
      this.fairyActive = true;
      this.fairyAlpha = Math.min(1, p * 4);
      this.fairyX = lerp(-110, CHEST_CENTER.x, ease);
      this.fairyY =
        lerp(335, CHEST_CENTER.y, ease) -
        Math.sin(p * Math.PI) * 75 +
        Math.sin(p * Math.PI * 2.5) * 16;
      this.fairyScale = 1.05 + Math.sin(t * 14) * 0.08;
      this.tempExpression = "normal";
      this.tempExprTimer = 0.2;

      this.fairyTrail.push({ x: this.fairyX, y: this.fairyY });
      if (this.fairyTrail.length > 18) {
        this.fairyTrail.shift();
      }

      this.fairyDustAccum += dt * 42;
      while (this.fairyDustAccum >= 1) {
        this.fairyDustAccum -= 1;
        const ang = Math.random() * Math.PI * 2;
        const spd = 10 + Math.random() * 24;
        this.fairyDust.push({
          x: this.fairyX + (Math.random() - 0.5) * 14,
          y: this.fairyY + (Math.random() - 0.5) * 14,
          vx: Math.cos(ang) * spd - 25,
          vy: Math.sin(ang) * spd - 8,
          size: 2.2 + Math.random() * 3.6,
          life: 0,
          maxLife: 0.45 + Math.random() * 0.4,
          isWhite: Math.random() < 0.45,
        });
      }
    } else if (t < 2.25) {
      // Phase 2: 胸にスーッと吸い込まれて光の波紋と光の粒が広がる＋穏やかな笑顔
      const p = clamp((t - 1.2) / 1.05, 0, 1);
      this.fairyTrail = [];
      this.absorbRingProgress = p;
      this.fairyX = CHEST_CENTER.x;
      this.fairyY = CHEST_CENTER.y;
      const shrink = clamp(1 - p * 2.8, 0, 1);
      this.fairyAlpha = shrink;
      this.fairyScale = 0.4 + shrink * 0.9;
      this.fairyActive = shrink > 0.02;

      this.tempExpression = "happy";
      this.tempExprTimer = 0.8;
      this.targetBlush = 0.48;

      if (p < 0.45) {
        this.fairyDustAccum += dt * 55;
        while (this.fairyDustAccum >= 1) {
          this.fairyDustAccum -= 1;
          const ang = Math.random() * Math.PI * 2;
          const spd = 28 + Math.random() * 58;
          this.fairyDust.push({
            x: CHEST_CENTER.x + (Math.random() - 0.5) * 20,
            y: CHEST_CENTER.y + (Math.random() - 0.5) * 20,
            vx: Math.cos(ang) * spd,
            vy: Math.sin(ang) * spd - 22,
            size: 2.5 + Math.random() * 4.2,
            life: 0,
            maxLife: 0.55 + Math.random() * 0.5,
            isWhite: Math.random() < 0.5,
          });
        }
      }
    } else {
      // Phase 3: 温かい余韻
      this.fairyActive = false;
      this.absorbRingProgress = -1;
      this.tempExpression = "happy";
      this.tempExprTimer = 0.4;
    }
  }

  private drawBlowAir(ctx: CanvasRenderingContext2D, alpha: number): void {
    ctx.save();
    ctx.globalAlpha = alpha * 0.55;
    ctx.strokeStyle = "#e0f2fe";
    ctx.lineCap = "round";

    const sx = MOUTH_CENTER.x - 16;
    const sy = MOUTH_CENTER.y + 6;
    const ex = THUMB_TIP.x + 12;
    const ey = THUMB_TIP.y - 4;

    for (let i = -1; i <= 1; i++) {
      ctx.lineWidth = i === 0 ? 3.0 : 1.8;
      const spread = i * 11;
      ctx.beginPath();
      ctx.moveTo(sx, sy + i * 2);
      ctx.quadraticCurveTo(
        (sx + ex) * 0.5 - 4,
        (sy + ey) * 0.5 + spread - 6,
        ex,
        ey + spread
      );
      ctx.stroke();
    }
    ctx.restore();
  }

  private drawFairyLight(ctx: CanvasRenderingContext2D): void {
    ctx.save();
    ctx.globalCompositeOperation = "lighter";

    // 1. 飛翔中の光の軌跡（シアンブルーのリボン残像）
    if (this.fairyTrail.length > 1) {
      for (let i = 1; i < this.fairyTrail.length; i++) {
        const p0 = this.fairyTrail[i - 1];
        const p1 = this.fairyTrail[i];
        const ratio = i / this.fairyTrail.length;
        ctx.strokeStyle = `rgba(103, 232, 249, ${(ratio * 0.48 * this.fairyAlpha).toFixed(3)})`;
        ctx.lineWidth = ratio * 12 * this.fairyScale;
        ctx.lineCap = "round";
        ctx.beginPath();
        ctx.moveTo(p0.x, p0.y);
        ctx.lineTo(p1.x, p1.y);
        ctx.stroke();
      }
    }

    // 2. 光の粉（Fairy Dust）
    for (const d of this.fairyDust) {
      const a = 1 - d.life / d.maxLife;
      const r = d.size * (0.5 + a * 0.6);
      const grad = ctx.createRadialGradient(d.x, d.y, 0, d.x, d.y, r * 2.2);
      if (d.isWhite) {
        grad.addColorStop(0, `rgba(255, 255, 255, ${(a * 0.95).toFixed(3)})`);
        grad.addColorStop(0.5, `rgba(186, 230, 253, ${(a * 0.55).toFixed(3)})`);
        grad.addColorStop(1, "rgba(56, 189, 248, 0)");
      } else {
        grad.addColorStop(0, `rgba(165, 243, 252, ${(a * 0.9).toFixed(3)})`);
        grad.addColorStop(0.5, `rgba(56, 189, 248, ${(a * 0.5).toFixed(3)})`);
        grad.addColorStop(1, "rgba(14, 165, 233, 0)");
      }
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(d.x, d.y, r * 2.2, 0, Math.PI * 2);
      ctx.fill();
    }

    // 3. ナビィ風（羽なし）本体：外側ブルーハロー + シアンオーラ + 純白コア
    if (this.fairyActive && this.fairyAlpha > 0.01) {
      const x = this.fairyX;
      const y = this.fairyY;
      const s = this.fairyScale;
      const a = this.fairyAlpha;

      const outerR = 46 * s;
      const outer = ctx.createRadialGradient(x, y, 2, x, y, outerR);
      outer.addColorStop(0, `rgba(125, 249, 255, ${(0.85 * a).toFixed(3)})`);
      outer.addColorStop(0.32, `rgba(56, 189, 248, ${(0.55 * a).toFixed(3)})`);
      outer.addColorStop(0.68, `rgba(14, 165, 233, ${(0.2 * a).toFixed(3)})`);
      outer.addColorStop(1, "rgba(14, 165, 233, 0)");
      ctx.fillStyle = outer;
      ctx.beginPath();
      ctx.arc(x, y, outerR, 0, Math.PI * 2);
      ctx.fill();

      const midR = 20 * s;
      const mid = ctx.createRadialGradient(x, y, 1, x, y, midR);
      mid.addColorStop(0, `rgba(255, 255, 255, ${a.toFixed(3)})`);
      mid.addColorStop(0.45, `rgba(207, 250, 254, ${(0.9 * a).toFixed(3)})`);
      mid.addColorStop(1, "rgba(56, 189, 248, 0)");
      ctx.fillStyle = mid;
      ctx.beginPath();
      ctx.arc(x, y, midR, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = `rgba(255, 255, 255, ${(0.98 * a).toFixed(3)})`;
      ctx.beginPath();
      ctx.arc(x, y, 8.5 * s, 0, Math.PI * 2);
      ctx.fill();
    }

    // 4. 胸に光が吸い込まれた時の優しい光の波紋＆胸元残光
    if (this.absorbRingProgress >= 0 && this.absorbRingProgress <= 1) {
      const p = this.absorbRingProgress;
      const cx = CHEST_CENTER.x;
      const cy = CHEST_CENTER.y;
      const ringAlpha = Math.sin(p * Math.PI);

      const glowR = 56 + p * 36;
      const glow = ctx.createRadialGradient(cx, cy, 4, cx, cy, glowR);
      glow.addColorStop(0, `rgba(224, 242, 254, ${(0.75 * ringAlpha).toFixed(3)})`);
      glow.addColorStop(0.45, `rgba(56, 189, 248, ${(0.45 * ringAlpha).toFixed(3)})`);
      glow.addColorStop(1, "rgba(14, 165, 233, 0)");
      ctx.fillStyle = glow;
      ctx.beginPath();
      ctx.arc(cx, cy, glowR, 0, Math.PI * 2);
      ctx.fill();

      const ringR = 14 + p * 82;
      ctx.strokeStyle = `rgba(186, 230, 253, ${(0.72 * (1 - p)).toFixed(3)})`;
      ctx.lineWidth = Math.max(1.5, 5.5 * (1 - p));
      ctx.beginPath();
      ctx.arc(cx, cy, ringR, 0, Math.PI * 2);
      ctx.stroke();
    }

    ctx.restore();
  }

  private drawParticles(ctx: CanvasRenderingContext2D): void {
    for (const p of this.particles) {
      if (p.delay && p.delay > 0) continue;
      const progress = clamp(p.life / p.maxLife, 0, 1);
      const alpha = progress < 0.18 ? progress / 0.18 : 1 - (progress - 0.18) / 0.82;
      ctx.save();
      ctx.globalAlpha = clamp(alpha, 0, 1);
      ctx.translate(p.x, p.y);
      ctx.rotate(p.rot);

      if (p.kind === "sparkle") {
        ctx.fillStyle = p.color;
        const s = p.size * (0.7 + Math.sin(progress * Math.PI) * 0.45);
        ctx.beginPath();
        ctx.moveTo(0, -s);
        ctx.quadraticCurveTo(s * 0.18, -s * 0.18, s, 0);
        ctx.quadraticCurveTo(s * 0.18, s * 0.18, 0, s);
        ctx.quadraticCurveTo(-s * 0.18, s * 0.18, -s, 0);
        ctx.quadraticCurveTo(-s * 0.18, -s * 0.18, 0, -s);
        ctx.closePath();
        ctx.fill();
      } else if (p.kind === "exclaim") {
        ctx.font = `900 ${Math.round(p.size)}px "Segoe UI", sans-serif`;
        ctx.lineWidth = 6;
        ctx.strokeStyle = "#ffffff";
        ctx.strokeText(p.text ?? "!!", -14, 12);
        ctx.fillStyle = p.color;
        ctx.fillText(p.text ?? "!!", -14, 12);
      } else if (p.kind === "sweat") {
        ctx.fillStyle = p.color;
        ctx.strokeStyle = "#2563eb";
        ctx.lineWidth = 2.2;
        ctx.beginPath();
        ctx.moveTo(0, -p.size);
        ctx.quadraticCurveTo(p.size * 0.65, p.size * 0.2, 0, p.size * 0.72);
        ctx.quadraticCurveTo(-p.size * 0.65, p.size * 0.2, 0, -p.size);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
      } else if (p.kind === "note") {
        ctx.fillStyle = p.color;
        ctx.font = `bold ${Math.round(p.size)}px sans-serif`;
        ctx.fillText("♪", -p.size * 0.3, p.size * 0.3);
      }
      ctx.restore();
    }
  }
}
