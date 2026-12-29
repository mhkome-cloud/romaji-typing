export type EyeAvatarExpression =
  | "normal"
  | "happy"
  | "surprised"
  | "focused"
  | "cheer"
  | "miss";

export type EyeAvatarScreenState = "title" | "play" | "result";

export interface Live2DEyeAvatarOptions {
  /** アバターを描画するコンテナ要素 */
  container: HTMLElement;
  /** マウスカーソルへの視線追従を有効にするか（既定: true） */
  trackMouse?: boolean;
  /** 自動キョロキョロ視線アニメーションを有効にするか（既定: false） */
  autoGaze?: boolean;
  /** 左右反転して描画するか（既定: false） */
  flipX?: boolean;
  /** 線の色（省略時はコンテナ文字色または #2F2F2F） */
  strokeColor?: string;
  /** キャンバスの論理幅（省略時はコンテナ幅に自動フィット） */
  width?: number;
  /** キャンバスの論理高さ（省略時はコンテナ高さに自動フィット） */
  height?: number;
}

// 元イラスト (2000 x 1500) 基準の精密座標
// 下向き基準の正面（ベースライン）を採用
const VIEW = { x: 140, y: 465, w: 1720, h: 600 };

const LEFT_EYE = {
  outerX: 260,
  outerY: 752,
  ctrlX: 530,
  ctrlY: 532,
  innerX: 788,
  innerY: 788,
  pupilCx: 540,
  pupilCy: 797,
  pupilR: 115,
  lidStroke: 28,
  lowerLidStroke: 18,
  pupilStroke: 26,
};

const AUTO_SEQUENCE: ReadonlyArray<{ x: number; y: number; dur: number }> = [
  { x: 0, y: 0, dur: 1.4 },
  { x: -1.0, y: 0.0, dur: 1.3 },
  { x: 1.0, y: 0.0, dur: 1.3 },
  { x: 0.0, y: -1.0, dur: 1.3 },
  { x: 0.0, y: 1.0, dur: 1.3 },
  { x: -0.75, y: -0.55, dur: 1.1 },
  { x: 0.75, y: 0.45, dur: 1.1 },
  { x: 0, y: 0, dur: 1.5 },
];

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

export class Live2DEyeAvatar {
  private container: HTMLElement;
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private trackMouse: boolean;
  private autoGaze: boolean;
  private flipX: boolean;
  private customStrokeColor: string | null;
  private fixedWidth?: number;
  private fixedHeight?: number;

  private rafId: number | null = null;
  private lastTime = 0;
  private elapsed = 0;
  private destroyed = false;

  // 視線 [-1, 1]（x: 左-1〜右+1, y: 上-1〜下+1）
  private gazeX = 0;
  private gazeY = 0;
  private targetGazeX = 0;
  private targetGazeY = 0;
  private manualGazeTimer = 0;

  // 瞬き [0 (開) .. 1 (閉)]
  private blink = 0;
  private blinkActive = false;
  private blinkT = 0;
  private blinkDur = 0.21;
  private doubleBlinkQueued = false;
  private nextBlinkIn = 2.4;

  // 自動視線シーケンス
  private autoStepIdx = 0;
  private autoTimer = 1.2;

  // Live2D風リアクション用スプリング状態
  private offsetY = 0;
  private offsetYVel = 0;
  private shakeX = 0;
  private shakeXVel = 0;
  private tilt = 0;
  private tiltVel = 0;

  // 表情・画面状態
  private baseExpression: EyeAvatarExpression = "normal";
  private tempExpression: EyeAvatarExpression | null = null;
  private tempExpressionTimer = 0;
  private comboCount = 0;

  private resizeObserver: ResizeObserver | null = null;
  private onMouseMoveBound: (e: MouseEvent) => void;
  private onWindowResizeBound: () => void;

  constructor(options: Live2DEyeAvatarOptions) {
    this.container = options.container;
    this.trackMouse = options.trackMouse ?? true;
    this.autoGaze = options.autoGaze ?? false;
    this.flipX = options.flipX ?? false;
    this.customStrokeColor = options.strokeColor ?? null;
    this.fixedWidth = options.width;
    this.fixedHeight = options.height;

    this.canvas = document.createElement("canvas");
    this.canvas.style.width = "100%";
    this.canvas.style.height = "100%";
    this.canvas.style.display = "block";
    this.container.appendChild(this.canvas);

    const ctx = this.canvas.getContext("2d");
    if (!ctx) {
      throw new Error("2D Canvas context is not available");
    }
    this.ctx = ctx;

    this.onMouseMoveBound = this.handleMouseMove.bind(this);
    this.onWindowResizeBound = this.updateCanvasSize.bind(this);

    if (this.trackMouse) {
      window.addEventListener("mousemove", this.onMouseMoveBound, { passive: true });
    }
    window.addEventListener("resize", this.onWindowResizeBound, { passive: true });
    if (typeof ResizeObserver !== "undefined") {
      this.resizeObserver = new ResizeObserver(() => this.updateCanvasSize());
      this.resizeObserver.observe(this.container);
    }

    this.updateCanvasSize();
    this.lastTime = performance.now();
    this.loop(this.lastTime);
  }

  private updateCanvasSize(): void {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = this.fixedWidth ?? Math.max(100, this.container.clientWidth || 320);
    const h = this.fixedHeight ?? Math.max(60, this.container.clientHeight || 140);
    this.canvas.width = Math.round(w * dpr);
    this.canvas.height = Math.round(h * dpr);
  }

  private handleMouseMove(e: MouseEvent): void {
    if (!this.trackMouse || this.autoGaze) return;
    this.lookAtClientPoint(e.clientX, e.clientY);
  }

  private resolveStrokeColor(): string {
    if (this.customStrokeColor) return this.customStrokeColor;
    const style = getComputedStyle(this.container);
    const color = style.color?.trim();
    return color && color !== "rgba(0, 0, 0, 0)" ? color : "#2F2F2F";
  }

  // =========================================================================
  // 公開 API（Live2DAvatar 互換 ＋ 視線トラッキング直結 API）
  // =========================================================================

  /** 視線方向を直接指定する（x: -1左〜+1右, y: -1上〜+1下） */
  public setGaze(x: number, y: number, holdSeconds = 0): void {
    this.targetGazeX = clamp(x, -1, 1);
    this.targetGazeY = clamp(y, -1, 1);
    if (holdSeconds > 0) {
      this.manualGazeTimer = holdSeconds;
    }
  }

  /** 画面上のクライアント座標（押されたキーやカーソルなど）へ視線を向ける */
  public lookAtClientPoint(clientX: number, clientY: number): void {
    const rect = this.canvas.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    const cx = rect.left + rect.width * 0.5;
    const cy = rect.top + rect.height * 0.5;
    this.targetGazeX = clamp((clientX - cx) / 360, -1, 1);
    this.targetGazeY = clamp((clientY - cy) / 260, -1, 1);
    this.manualGazeTimer = 1.6;
  }

  /** 瞬きを即時再生する */
  public triggerBlink(doubleChance = false): void {
    if (this.blinkActive) return;
    this.blinkActive = true;
    this.blinkT = 0;
    this.blinkDur = 0.21;
    this.doubleBlinkQueued = doubleChance && Math.random() < 0.25;
  }

  /** 正解キー入力時 */
  public onKeyHit(combo?: number): void {
    this.comboCount = typeof combo === "number" ? combo : this.comboCount + 1;
    this.offsetYVel += 120;
    const dir = this.comboCount % 2 === 0 ? 1 : -1;
    this.tiltVel += dir * 0.22;
    if (this.comboCount > 0 && this.comboCount % 15 === 0) {
      this.setExpression("happy", 900);
    }
  }

  /** ミスタイプ時 */
  public onKeyMiss(): void {
    this.comboCount = 0;
    this.shakeXVel += 420;
    this.setExpression("miss", 750);
  }

  /** 1問クリア時 */
  public onWordComplete(): void {
    this.offsetYVel -= 220;
    this.setExpression("happy", 1200);
    this.triggerBlink(false);
  }

  /** セッション終了時 */
  public onSessionComplete(accuracy = 100): void {
    this.offsetYVel -= 260;
    this.setExpression(accuracy >= 85 ? "happy" : "cheer", 2200);
  }

  /** 表情の一時変更 */
  public setExpression(expr: EyeAvatarExpression, durationMs?: number): void {
    if (durationMs && durationMs > 0) {
      this.tempExpression = expr;
      this.tempExpressionTimer = durationMs / 1000;
    } else {
      this.baseExpression = expr;
      this.tempExpression = null;
      this.tempExpressionTimer = 0;
    }
  }

  /** 画面状態連動 */
  public setScreenState(state: EyeAvatarScreenState): void {
    if (state === "play") {
      this.baseExpression = "focused";
    } else if (state === "result") {
      this.baseExpression = "happy";
    } else {
      this.baseExpression = "normal";
    }
  }

  /** 自動キョロキョロ視線 ON/OFF */
  public setAutoGaze(enabled: boolean): void {
    this.autoGaze = enabled;
    if (enabled) {
      this.autoTimer = 0.2;
    }
  }

  /** マウス視線追従 ON/OFF */
  public setTrackMouse(enabled: boolean): void {
    if (this.trackMouse === enabled) return;
    this.trackMouse = enabled;
    if (enabled) {
      window.addEventListener("mousemove", this.onMouseMoveBound, { passive: true });
    } else {
      window.removeEventListener("mousemove", this.onMouseMoveBound);
    }
  }

  /** 左右反転 ON/OFF */
  public setFlipX(flipped: boolean): void {
    this.flipX = flipped;
  }

  /** 線の色を変更（null で自動） */
  public setStrokeColor(color: string | null): void {
    this.customStrokeColor = color;
  }

  /** リソース解放 */
  public destroy(): void {
    this.destroyed = true;
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    window.removeEventListener("mousemove", this.onMouseMoveBound);
    window.removeEventListener("resize", this.onWindowResizeBound);
    this.resizeObserver?.disconnect();
    this.resizeObserver = null;
    this.canvas.remove();
  }

  // =========================================================================
  // アニメーションループ
  // =========================================================================

  private getActiveExpression(): EyeAvatarExpression {
    return this.tempExpression ?? this.baseExpression;
  }

  private loop(now: number): void {
    if (this.destroyed) return;
    const dt = Math.min((now - this.lastTime) / 1000, 0.05);
    this.lastTime = now;

    this.update(dt);
    this.render();

    this.rafId = requestAnimationFrame((t) => this.loop(t));
  }

  private update(dt: number): void {
    this.elapsed += dt;

    if (this.tempExpressionTimer > 0) {
      this.tempExpressionTimer -= dt;
      if (this.tempExpressionTimer <= 0) {
        this.tempExpression = null;
        this.tempExpressionTimer = 0;
      }
    }

    if (this.manualGazeTimer > 0) {
      this.manualGazeTimer = Math.max(0, this.manualGazeTimer - dt);
    }

    if (this.autoGaze) {
      this.autoTimer -= dt;
      if (this.autoTimer <= 0) {
        const step = AUTO_SEQUENCE[this.autoStepIdx % AUTO_SEQUENCE.length];
        this.targetGazeX = step.x;
        this.targetGazeY = step.y;
        this.autoTimer = step.dur;
        this.autoStepIdx++;
      }
    }

    // 視線の滑らかな追従
    const gxTarget = this.flipX ? -this.targetGazeX : this.targetGazeX;
    const gyTarget = this.targetGazeY;
    const followRate = 1 - Math.exp(-11 * dt);
    this.gazeX += (gxTarget - this.gazeX) * followRate;
    this.gazeY += (gyTarget - this.gazeY) * followRate;

    // バネ物理（うなずき・シェイク・傾き）
    const kY = 180;
    const dY = 16;
    this.offsetYVel += (-kY * this.offsetY - dY * this.offsetYVel) * dt;
    this.offsetY += this.offsetYVel * dt;

    const kX = 280;
    const dX = 14;
    this.shakeXVel += (-kX * this.shakeX - dX * this.shakeXVel) * dt;
    this.shakeX += this.shakeXVel * dt;

    const kT = 140;
    const dT = 14;
    this.tiltVel += (-kT * this.tilt - dT * this.tiltVel) * dt;
    this.tilt += this.tiltVel * dt;

    // 自然な瞬き
    if (this.blinkActive) {
      this.blinkT += dt;
      const p = this.blinkT / this.blinkDur;
      if (p >= 1) {
        this.blink = 0;
        this.blinkActive = false;
        if (this.doubleBlinkQueued) {
          this.doubleBlinkQueued = false;
          this.nextBlinkIn = 0.14;
        } else {
          this.nextBlinkIn = 2.4 + Math.random() * 2.6;
        }
      } else if (p < 0.38) {
        const t = p / 0.38;
        this.blink = t * t * (3 - 2 * t);
      } else {
        const t = (p - 0.38) / 0.62;
        this.blink = 1 - (1 - Math.pow(1 - t, 2.2));
      }
    } else {
      this.nextBlinkIn -= dt;
      if (this.nextBlinkIn <= 0) {
        this.triggerBlink(true);
      }
    }
  }

  private render(): void {
    const ctx = this.ctx;
    const cw = this.canvas.width;
    const ch = this.canvas.height;
    ctx.clearRect(0, 0, cw, ch);

    const scale = Math.min(cw / VIEW.w, ch / VIEW.h);
    const offsetX = (cw - VIEW.w * scale) * 0.5 - VIEW.x * scale;
    const offsetY = (ch - VIEW.h * scale) * 0.5 - VIEW.y * scale;
    const breathY = Math.sin(this.elapsed * 2.0) * 6;

    ctx.save();
    if (this.flipX) {
      ctx.translate(cw, 0);
      ctx.scale(-1, 1);
    }
    ctx.translate(offsetX, offsetY);
    ctx.scale(scale, scale);

    // 呼吸・うなずき・シェイク・わずかな傾き
    ctx.translate(1000 + this.shakeX, 760 + this.offsetY + breathY);
    ctx.rotate(this.tilt + this.gazeX * 0.025);
    ctx.translate(-1000, -760);

    ctx.strokeStyle = this.resolveStrokeColor();

    const expr = this.getActiveExpression();
    this.drawSingleEye(ctx, false, expr);
    this.drawSingleEye(ctx, true, expr);

    ctx.restore();
  }

  private drawSingleEye(
    ctx: CanvasRenderingContext2D,
    mirror: boolean,
    expr: EyeAvatarExpression
  ): void {
    const e = LEFT_EYE;
    const mx = (x: number) => (mirror ? 2000 - x : x);

    // にっこり笑顔（happy / cheer）時は優しいアーチ閉じ目
    if (expr === "happy" || expr === "cheer") {
      const x0 = mx(e.outerX + 10);
      const cx = mx(e.ctrlX);
      const x1 = mx(e.innerX - 10);
      ctx.beginPath();
      ctx.moveTo(x0, 770);
      ctx.quadraticCurveTo(cx, 585, x1, 778);
      ctx.lineWidth = e.lidStroke;
      ctx.lineCap = "round";
      ctx.lineJoin = "round";
      ctx.stroke();
      return;
    }

    const gy = this.gazeY;
    const downAmt = clamp(gy, 0, 1);
    const upAmt = clamp(-gy, 0, 1);
    const lowerVis = downAmt * downAmt * (3 - 2 * downAmt);

    // 表情によるわずかなまぶた補正
    const exprLidDelta =
      expr === "surprised" ? -28 : expr === "miss" ? 36 : expr === "focused" ? 10 : 0;

    const gazeLidShift = downAmt * 78 - upAmt * 38 + exprLidDelta;

    const b = this.blink;
    const openCtrlY = e.ctrlY + gazeLidShift;
    const closedCtrlY = 892;
    const curCtrlY = openCtrlY + (closedCtrlY - openCtrlY) * b;

    const outerY = e.outerY + 26 * b + downAmt * 14 - upAmt * 8 + (expr === "miss" ? 18 : 0);
    const innerY = e.innerY + 14 * b + downAmt * 14 - upAmt * 8 - (expr === "miss" ? 16 : 0);

    const px = mx(e.pupilCx) + this.gazeX * 105;
    const py = e.pupilCy + downAmt * 70 - upAmt * 56 + b * 24;

    const x0 = mx(e.outerX);
    const cx = mx(e.ctrlX) + this.gazeX * 14;
    const x1 = mx(e.innerX);

    // 下まぶたカーブ（下を向くときだけ黒目と重なる部分に描画＆下端クリップ）
    const lx0 = mx(340);
    const ly0 = 856 + downAmt * 12;
    const lcx = mx(540) + this.gazeX * 18;
    const lcy = 964 - downAmt * 38;
    const lx1 = mx(735);
    const ly1 = 866 + downAmt * 12;

    // 1. 瞳の円（上まぶたと下まぶたの間にクリップ）
    if (b < 0.92) {
      ctx.save();
      ctx.beginPath();
      ctx.moveTo(x0 - (mirror ? -140 : 140), outerY);
      ctx.lineTo(x0, outerY);
      ctx.quadraticCurveTo(cx, curCtrlY, x1, innerY);
      ctx.lineTo(x1 + (mirror ? -140 : 140), innerY);

      if (lowerVis > 0.02) {
        const farY = 1080;
        const bY1 = farY + (ly1 - farY) * lowerVis;
        const bCy = farY + (lcy - farY) * lowerVis;
        const bY0 = farY + (ly0 - farY) * lowerVis;
        ctx.lineTo(x1 + (mirror ? -140 : 140), bY1);
        ctx.lineTo(lx1, bY1);
        ctx.quadraticCurveTo(lcx, bCy, lx0, bY0);
        ctx.lineTo(x0 - (mirror ? -140 : 140), bY0);
      } else {
        const bottomClipY = 1080 - b * 220;
        ctx.lineTo(x1 + (mirror ? -140 : 140), bottomClipY);
        ctx.lineTo(x0 - (mirror ? -140 : 140), bottomClipY);
      }
      ctx.closePath();
      ctx.clip();

      const squashY = 1 - Math.max(0, (b - 0.55) / 0.45) * 0.35;
      ctx.beginPath();
      ctx.ellipse(px, py, e.pupilR, e.pupilR * squashY, 0, 0, Math.PI * 2);
      ctx.lineWidth = e.pupilStroke;
      ctx.stroke();
      ctx.restore();
    }

    // 2. 下まぶた（下向き時のみ、かつ黒目の円と重なっている部分だけを描画）
    const lowerAlpha = clamp(lowerVis * 0.95 * (1 - b * 1.45), 0, 1);
    if (lowerAlpha > 0.01) {
      ctx.save();
      const squashY = 1 - Math.max(0, (b - 0.55) / 0.45) * 0.35;
      const clipR = e.pupilR + e.pupilStroke * 0.48;
      ctx.beginPath();
      ctx.ellipse(px, py, clipR, clipR * squashY, 0, 0, Math.PI * 2);
      ctx.clip();

      ctx.globalAlpha = lowerAlpha;
      ctx.beginPath();
      ctx.moveTo(lx0, ly0);
      ctx.quadraticCurveTo(lcx, lcy, lx1, ly1);
      ctx.lineWidth = e.lowerLidStroke;
      ctx.lineCap = "round";
      ctx.lineJoin = "round";
      ctx.stroke();
      ctx.restore();
    }

    // 3. 上まぶたアーチ
    ctx.beginPath();
    ctx.moveTo(x0, outerY);
    ctx.quadraticCurveTo(cx, curCtrlY, x1, innerY);
    ctx.lineWidth = e.lidStroke;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.stroke();
  }
}
