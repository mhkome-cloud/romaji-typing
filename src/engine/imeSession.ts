import { RomajiMatcher } from "./romaji";
import type { ConvertMode, PhraseChunk } from "../types";

export type SegmentState =
  | "pending"
  | "typing"
  | "unconverted"
  | "converted"
  | "committed";

export interface Segment {
  kana: string;
  display: string;
  isPunct: boolean;
  needsConvert: boolean;
  state: SegmentState;
}

const TRAILING_PUNCT_RE = /([、。！？]+)$/;

/**
 * 既存フレーズのチャンク配列を、末尾の句読点を分離した内部セグメント列に変換する
 * 例: { kana: "たべますか。", display: "食べますか。" }
 *  -> [{ kana: "たべますか", display: "食べますか", isPunct: false }, { kana: "。", display: "。", isPunct: true }]
 */
export function expandChunksToSegments(chunks: PhraseChunk[]): Segment[] {
  const segments: Segment[] = [];

  for (const chunk of chunks) {
    const kanaMatch = chunk.kana.match(TRAILING_PUNCT_RE);
    const dispMatch = chunk.display.match(TRAILING_PUNCT_RE);

    if (kanaMatch && dispMatch && kanaMatch[1] === dispMatch[1]) {
      const punct = kanaMatch[1];
      const baseKana = chunk.kana.slice(0, -punct.length);
      const baseDisp = chunk.display.slice(0, -punct.length);

      if (baseKana.length > 0) {
        const needsConvert =
          typeof chunk.convert === "boolean" ? chunk.convert : baseKana !== baseDisp;
        segments.push({
          kana: baseKana,
          display: baseDisp,
          isPunct: false,
          needsConvert,
          state: "pending",
        });
      }
      segments.push({
        kana: punct,
        display: punct,
        isPunct: true,
        needsConvert: false,
        state: "pending",
      });
    } else {
      const needsConvert =
        typeof chunk.convert === "boolean" ? chunk.convert : chunk.kana !== chunk.display;
      segments.push({
        kana: chunk.kana,
        display: chunk.display,
        isPunct: false,
        needsConvert,
        state: "pending",
      });
    }
  }

  return segments;
}

/**
 * 未変換バッファを管理する IME 風セッション
 * - 文節ごとの Space 変換は任意（続けて打ってまとめて変換も OK）
 * - 句読点（、。！？）の直前でも Space 変換 / Enter 確定ができる
 * - 未変換バッファがひらがなのままなら Enter で直接確定できる
 */
export class ImeSession {
  readonly segments: Segment[];
  readonly convertMode: ConvertMode;
  readonly maxConvertSkip: number;
  typingIndex = 0;
  matcher: RomajiMatcher | null = null;
  /** 隠し機能: 半角数字セグメントで数字キー直打ち中に入力済みの文字列 */
  digitTyped = "";
  private segmentMatchers: (RomajiMatcher | null)[] = [];
  private segmentDigitCompleted: boolean[] = [];

  constructor(chunks: PhraseChunk[], convertMode: ConvertMode, maxConvertSkip = 99) {
    this.segments = expandChunksToSegments(chunks);
    this.convertMode = convertMode;
    this.maxConvertSkip = maxConvertSkip;
    this.segmentMatchers = this.segments.map(() => null);
    this.segmentDigitCompleted = this.segments.map(() => false);
    if (this.segments.length > 0) {
      this.activateSegment(0);
    }
  }

  private activateSegment(index: number) {
    this.typingIndex = index;
    const seg = this.segments[index];
    seg.state = "typing";
    const nextSegFirstChar = this.segments[index + 1]?.kana[0] ?? "";
    this.matcher = new RomajiMatcher(seg.kana, nextSegFirstChar);
    this.segmentMatchers[index] = this.matcher;
    this.segmentDigitCompleted[index] = false;
    this.digitTyped = "";
  }

  /** 全セグメントのローマ字入力が完了しているか */
  get allTyped(): boolean {
    return this.typingIndex >= this.segments.length;
  }

  /** 全セグメントが確定済みで文が完了したか */
  get isPhraseComplete(): boolean {
    return this.allTyped && this.segments.every((s) => s.state === "committed");
  }

  /** 現在入力中セグメントが1文字も打たれていない（= 文節境界 or 句読点直前 or 文末）か */
  isAtBoundary(): boolean {
    if (this.allTyped) return true;
    if (this.digitTyped.length > 0) return false;
    if (!this.matcher) return true;
    return this.matcher.getTypedRomaji().length === 0;
  }

  /** 次のセグメントが句読点かどうか */
  isBeforePunctuation(): boolean {
    return !this.allTyped && this.isAtBoundary() && this.segments[this.typingIndex].isPunct;
  }

  getUnconvertedSegments(): Segment[] {
    return this.segments.filter((s) => s.state === "unconverted");
  }

  getConvertedSegments(): Segment[] {
    return this.segments.filter((s) => s.state === "converted");
  }

  hasUnconverted(): boolean {
    return this.segments.some((s) => s.state === "unconverted");
  }

  hasConverted(): boolean {
    return this.segments.some((s) => s.state === "converted");
  }

  /** 未変換バッファの中に変換（漢字など）が必要な文節があるか */
  bufferNeedsConversion(): boolean {
    return this.segments.some((s) => s.state === "unconverted" && s.needsConvert);
  }

  /** 直前に打ち終えた未変換文節がカタカナのみか（例: できた → かふぇ の直後で OK、かふぇ → に の直後は NG） */
  bufferIsKatakanaOnly(): boolean {
    const unconverted = this.getUnconvertedSegments();
    if (unconverted.length === 0) return false;
    const last = unconverted[unconverted.length - 1];
    return last.needsConvert && /^[ァ-ヴー]+$/.test(last.display);
  }

  /** 直前に打ち終えた未変換文節が半角英数変換（全角英数→半角英数など）か。ひらがな（例: じゅう）は対象外 */
  bufferIsAsciiOnly(): boolean {
    const unconverted = this.getUnconvertedSegments();
    if (unconverted.length === 0) return false;
    const last = unconverted[unconverted.length - 1];
    return (
      last.needsConvert &&
      !/[ぁ-ん]/.test(last.kana) &&
      /^[A-Za-z0-9]+$/.test(last.display)
    );
  }

  /** 未変換バッファはあるが、すべてひらがなのままか */
  bufferIsAllHiragana(): boolean {
    return this.hasUnconverted() && !this.bufferNeedsConversion();
  }

  /**
   * 変換モード ON のとき、現在文節の末尾「ん」が 1 文字目の "n" まで入力済みで
   * そのまま Space 変換できる状態かどうか。
   */
  private hasPendingTrailingNForConvert(): boolean {
    if (this.convertMode === "none" || this.allTyped || !this.matcher) return false;
    if (!this.matcher.isPendingTrailingSingleN()) return false;
    const curSeg = this.segments[this.typingIndex];
    return Boolean(curSeg && (curSeg.needsConvert || this.bufferNeedsConversion()));
  }

  /** 今 Space キーで変換できる状態か */
  canConvertNow(): boolean {
    if (this.convertMode === "none") return false;
    if (this.hasConverted()) return false;
    if (this.hasPendingTrailingNForConvert()) return true;
    return this.isAtBoundary() && this.bufferNeedsConversion();
  }

  /** 未変換の文節数（句読点除く）が飛ばし上限に達しており、次へ進む前に変換が必須か */
  mustConvertBeforeNext(): boolean {
    // 末尾 "n" 1文字入力済みのときは、2文字目の "n"（nn）入力も許可するためブロックしない
    if (this.hasPendingTrailingNForConvert()) return false;
    if (!this.canConvertNow()) return false;
    if (this.maxConvertSkip >= 99) return false;
    const unconvertedClauses = this.segments.filter(
      (s) => s.state === "unconverted" && !s.isPunct
    ).length;
    return unconvertedClauses > this.maxConvertSkip;
  }

  /** 今 Enter キーで確定できる状態か */
  canCommitNow(): boolean {
    if (this.convertMode === "none") return false;
    if (this.hasConverted()) return true;
    return this.isAtBoundary() && this.bufferIsAllHiragana();
  }

  /** 現在タイピング中（未完了）で、まだ打ち途中かどうか */
  isMidWord(): boolean {
    if (this.allTyped || !this.matcher) return false;
    return this.digitTyped.length > 0 || this.matcher.getTypedRomaji().length > 0;
  }

  /** 変換済みセグメントを確定する（次文字入力時の自動確定用） */
  autoCommitConverted(): boolean {
    let changed = false;
    for (const seg of this.segments) {
      if (seg.state === "converted") {
        seg.state = "committed";
        changed = true;
      }
    }
    return changed;
  }

  /** 1文字入力する（半角数字セグメントは隠し機能として数字直打ちも受理） */
  inputChar(rawChar: string): "hit" | "miss" | "blocked" {
    if (this.allTyped || !this.matcher) return "blocked";
    if (this.mustConvertBeforeNext()) return "blocked";

    const currentSeg = this.segments[this.typingIndex];
    const isDigitTarget = /^[0-9]+$/.test(currentSeg.display) && currentSeg.kana !== currentSeg.display;
    const romajiStarted = this.matcher.getTypedRomaji().length > 0;

    // 隠し機能: まだローマ字を打ち始めていない数字文節なら、直接の数字入力も正解にする
    if (isDigitTarget && !romajiStarted) {
      const nextDigit = currentSeg.display[this.digitTyped.length];
      if (rawChar === nextDigit) {
        if (this.hasConverted()) {
          this.autoCommitConverted();
        }
        this.digitTyped += rawChar;
        if (this.digitTyped.length >= currentSeg.display.length) {
          // 数字直打ち完了時はそのまま確定扱い（変換不要）
          currentSeg.state = "committed";
          this.segmentDigitCompleted[this.typingIndex] = true;
          this.digitTyped = "";
          const nextIndex = this.typingIndex + 1;
          if (nextIndex < this.segments.length) {
            this.activateSegment(nextIndex);
          } else {
            this.typingIndex = nextIndex;
            this.matcher = null;
          }
        }
        return "hit";
      }
      // すでに数字を打ち始めている途中で別キーを押したらミス
      if (this.digitTyped.length > 0) {
        return "miss";
      }
    }

    // Space+Enter モードでも途中なら Enter は任意: 次の文字が正しく打てたら自動で確定する
    const prevExpected = this.matcher.getNextExpectedChar();
    const res = this.matcher.inputChar(rawChar);
    if (res === "miss") {
      void prevExpected;
      return "miss";
    }

    if (this.hasConverted()) {
      this.autoCommitConverted();
    }

    if (this.matcher.isComplete) {
      const finishedSeg = this.segments[this.typingIndex];
      if (this.convertMode === "none") {
        finishedSeg.state = "committed";
      } else if (finishedSeg.isPunct && !this.hasUnconverted()) {
        // 未変換バッファが空のときの句読点はそのまま確定扱いにする
        finishedSeg.state = "committed";
      } else {
        finishedSeg.state = "unconverted";
      }

      const nextIndex = this.typingIndex + 1;
      if (nextIndex < this.segments.length) {
        this.activateSegment(nextIndex);
      } else {
        this.typingIndex = nextIndex;
        this.matcher = null;
      }
    }

    return "hit";
  }

  /** 未変換バッファをまとめて変換する */
  convertBuffer(): boolean {
    if (!this.canConvertNow()) return false;
    if (this.hasPendingTrailingNForConvert() && this.matcher) {
      // 末尾の "n"（ん）を確定して文節を完了させてから変換する（実 IME と同じ挙動）
      this.matcher.commitPendingTrailingSingleN();
      const finishedSeg = this.segments[this.typingIndex];
      finishedSeg.state = "unconverted";
      const nextIndex = this.typingIndex + 1;
      if (nextIndex < this.segments.length) {
        this.activateSegment(nextIndex);
      } else {
        this.typingIndex = nextIndex;
        this.matcher = null;
      }
    }
    const nextState: SegmentState =
      this.convertMode === "space-enter" ? "converted" : "committed";
    for (const seg of this.segments) {
      if (seg.state === "unconverted") {
        seg.state = nextState;
      }
    }
    return true;
  }

  /** ひらがなのみの未変換バッファで Space を押された場合、Enter 確定待ち状態へ移行する（ミス扱いにしない） */
  convertHiraganaToAwaitingEnter(): boolean {
    if (this.convertMode === "none") return false;
    if (!this.isAtBoundary() || !this.bufferIsAllHiragana()) return false;
    for (const seg of this.segments) {
      if (seg.state === "unconverted") {
        seg.state = "converted";
      }
    }
    return true;
  }

  /** 変換済み、またはひらがなのみの未変換バッファを確定する */
  commitBuffer(): boolean {
    if (!this.canCommitNow()) return false;
    let changed = false;
    for (const seg of this.segments) {
      if (seg.state === "converted" || (seg.state === "unconverted" && this.bufferIsAllHiragana())) {
        seg.state = "committed";
        changed = true;
      }
    }
    return changed;
  }

  getTypedKana(): string {
    if (this.digitTyped.length > 0) return this.digitTyped;
    return this.matcher ? this.matcher.getTypedKana() : "";
  }

  getRemainingKana(): string {
    if (this.digitTyped.length > 0) {
      const seg = this.segments[this.typingIndex];
      return seg ? seg.display.slice(this.digitTyped.length) : "";
    }
    return this.matcher ? this.matcher.getRemainingKana() : "";
  }

  getTypedRomaji(): string {
    if (this.digitTyped.length > 0) return this.digitTyped;
    return this.matcher ? this.matcher.getTypedRomaji() : "";
  }

  /** 現在セグメントが句読点で直前が未変換のとき、直前セグメントの入力済みローマ字を返す（表示途切れ防止） */
  getPrecedingTypedRomajiForPunct(): string {
    const cur = this.segments[this.typingIndex];
    if (!cur || !cur.isPunct || this.typingIndex <= 0) return "";
    const prev = this.segments[this.typingIndex - 1];
    if (!prev || prev.state !== "unconverted") return "";
    if (this.segmentDigitCompleted[this.typingIndex - 1]) {
      return prev.display;
    }
    const prevMatcher = this.segmentMatchers[this.typingIndex - 1];
    return prevMatcher ? prevMatcher.getTypedRomaji() : "";
  }

  getRemainingRomaji(): string {
    if (this.digitTyped.length > 0) {
      const seg = this.segments[this.typingIndex];
      return seg ? seg.display.slice(this.digitTyped.length) : "";
    }
    return this.matcher ? this.matcher.getRemainingRomaji() : "";
  }

  getNextExpectedChar(): string {
    if (this.digitTyped.length > 0) {
      const seg = this.segments[this.typingIndex];
      return seg ? seg.display[this.digitTyped.length] ?? "" : "";
    }
    return this.matcher ? this.matcher.getNextExpectedChar() : "";
  }

  /** 進捗（0〜1） */
  getProgress(): number {
    if (this.segments.length === 0) return 1;
    const typedCount = this.segments.filter(
      (s) => s.state === "unconverted" || s.state === "converted" || s.state === "committed"
    ).length;
    return typedCount / this.segments.length;
  }

  /**
   * 確定済み・未変換も含めて、このお題の先頭まで正しく入力済みの文字を 1 文字ずつ消去する。
   * すでに先頭で消せない場合は false を返す。
   */
  backspace(): boolean {
    if (this.typingIndex < this.segments.length) {
      if (this.digitTyped.length > 0) {
        this.digitTyped = this.digitTyped.slice(0, -1);
        return true;
      }
      if (this.matcher && this.matcher.backspace()) {
        return true;
      }
    }

    if (this.typingIndex > 0) {
      if (this.typingIndex < this.segments.length) {
        this.segments[this.typingIndex].state = "pending";
        this.segmentMatchers[this.typingIndex] = null;
        this.segmentDigitCompleted[this.typingIndex] = false;
      }
      this.typingIndex -= 1;
      const prevSeg = this.segments[this.typingIndex];
      prevSeg.state = "typing";

      if (this.segmentDigitCompleted[this.typingIndex]) {
        this.segmentDigitCompleted[this.typingIndex] = false;
        this.matcher = new RomajiMatcher(prevSeg.kana);
        this.segmentMatchers[this.typingIndex] = this.matcher;
        this.digitTyped = prevSeg.display.slice(0, -1);
        return true;
      }

      const savedMatcher = this.segmentMatchers[this.typingIndex] ?? new RomajiMatcher(prevSeg.kana);
      this.segmentMatchers[this.typingIndex] = savedMatcher;
      this.matcher = savedMatcher;
      this.digitTyped = "";
      return this.matcher.backspace();
    }

    return false;
  }
}
