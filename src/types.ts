export type Difficulty =
  | "word"
  | "sokuon"
  | "katakana-choon"
  | "easy"
  | "normal"
  | "hard"
  | "aiueo"
  | "home-mid"
  | "home-upper"
  | "home-lower"
  | "home-all";

export type WordSet =
  | "random"
  | "aiueo"
  | "dakuon"
  | "youon"
  | "sokuon"
  | "katakana-choon"
  | "basic"
  | "joyo"
  | "nandoku"
  | "pc-office"
  | "business"
  | "life"
  | "food"
  | "proverb"
  | "katakana-hard"
  | "season-flower"
  | "kigo"
  | `ext:${string}`;

/**
 * 変換モード
 * - "none": 通常タイピング（スペース変換なし）
 * - "space": Space キーで変換して次の文節へ進む
 * - "space-enter": Space キーで変換 → Enter キーで確定して次へ進む
 */
export type ConvertMode = "none" | "space" | "space-enter";

export interface PhraseChunk {
  /** ひらがな読み（例: "きょうは"） */
  kana: string;
  /** 変換後の表記（例: "今日は"） */
  display: string;
  /** 変換が必要かどうか（kana と display が異なる場合 true。未指定なら自動判定） */
  convert?: boolean;
}

export interface Phrase {
  id: string;
  difficulty: Difficulty;
  category: string;
  chunks: PhraseChunk[];
}

/**
 * 文章入力ミス時の Backspace 要件
 * - "none": Backspace 不要（そのまま打ち直しOK）
 * - "once": Backspace を1回押せば誤入力をまとめて消去
 * - "all": 誤入力した回数だけ Backspace を押して1文字ずつ消去
 */
export type BackspaceMode = "none" | "once" | "all";

export type ThemeId =
  | "natural"
  | "dark"
  | "pastel"
  | "sakura"
  | "summer"
  | "autumn"
  | "snow"
  | "matcha"
  | "lavender"
  | "ocean"
  | "daily";

export type AvatarDisplayMode = "both" | "no-title" | "no-play" | "off";

export type KeycapStyle =
  | "standard"
  | "mechanical"
  | "retro"
  | "crystal"
  | "soft"
  | "gaming"
  | "daily";

export type GazeSensitivity = "gentle" | "normal" | "strict";
export type GazeState = "screen" | "keyboard" | "away" | "unknown";

export type RegulationLevelNumber =
  | 1
  | 2
  | 3
  | 4
  | 5
  | 6
  | 7
  | 8
  | 9
  | 10
  | 11
  | 12
  | 13
  | 14
  | 15
  | 16;

export type RegulationLevel = RegulationLevelNumber | "custom";

export type DemoSpeedTier = 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 | 11 | 12 | 13;

export type DemoSpeed = DemoSpeedTier | "random" | "trainer";

export type DemoTypoRate = 0 | 2 | 6 | 10 | 16 | 20 | "random";

export interface GameSettings {
  difficulty: Difficulty;
  /** 評価・操作レギュレーション（Lv1〜Lv12 / custom） */
  level: RegulationLevel;
  convertMode: ConvertMode;
  /** 変換せずに飛ばせる最大文節数（0 = 毎回変換、1〜3 = その文節数まで飛ばせる、99 = 無制限） */
  maxConvertSkip: 0 | 1 | 2 | 3 | 99;
  backspaceMode: BackspaceMode;
  /** 単語モードの出題セット（基本 / 常用漢字 / 難読各種） */
  wordSet: WordSet;
  /** 旧設定互換・エンドレス判定用（0 = エンドレス） */
  questionCount: number;
  /** 時間制限モード（0 = エンドレス、0.25 = 15秒[開発版のみ]、3 / 5 / 8 / 10 = 分） */
  timeLimitMinutes: 0 | 0.25 | 3 | 5 | 8 | 10;
  soundEnabled: boolean;
  /** タイトル画面に第01講〜第08講を表示するか */
  showCourseMenu: boolean;
  /** 練習量オプションにエンドレスを表示するか */
  endlessOptionEnabled: boolean;
  /** 起動時にアップデートを自動確認するか */
  autoCheckUpdate: boolean;
  /** タイトル画面放置時にデモを自動再生するか */
  demoEnabled: boolean;
  /** タイトル画面で何分放置後にデモを開始するか */
  demoIdleMinutes: 1 | 2 | 3 | 5 | 10;
  /** デモ入力速度（1〜12=各Levelの基準KPM / "random"=ランダム / "trainer"=自分の記録） */
  demoSpeed: DemoSpeed;
  /** デモのタイポ発生率（2 / 6 / 10 / 16 / 20 % または "random"） */
  demoTypoRate: DemoTypoRate;
  /** カラーテーマ（アプリ再起動後に反映、初期設定時は即時反映） */
  theme: ThemeId;
  /** パーソナルトレーナーモード（初期OFF） */
  personalTrainerEnabled: boolean;
  /** キャラクター（Live2D風アバター）表示設定 */
  avatarMode: AvatarDisplayMode;
  /** 教室モード（ON のときは共用PC向けに一部設定を固定・ロック） */
  classroomMode: boolean;
  /** プレイ開始前に F と J の同時押しでカウントダウン開始するか（基礎練習は常にOFF） */
  requireFJStart: boolean;
  /** Webカメラによる入力中の視線チェックを有効にするか（初期OFF） */
  gazeCheckEnabled: boolean;
  /** 使用するWebカメラの deviceId（未指定時は既定カメラ） */
  gazeDeviceId: string;
  /** 視線チェックの判定感度 */
  gazeSensitivity: GazeSensitivity;
  /** プレイ画面にキーボードUIを表示するか */
  showKeyboard: boolean;
  /** キーボードUIを担当指ごとに色分け表示するか */
  fingerColorKeyboard: boolean;
  /** キーボードのキートップデザイン（質感） */
  keycapStyle: KeycapStyle;
  /** 初回セットアップモーダルを完了済みか */
  initialSetupCompleted: boolean;
}

export interface GameStats {
  totalKeys: number;
  correctKeys: number;
  missKeys: number;
  convertMisses: number;
  enterMisses: number;
  convertCount: number;
  phrasesCompleted: number;
  elapsedMs: number;
  missedCharCounts: Record<string, number>;
  /** 視線判定できた有効キー入力総数 */
  gazeCheckedKeys: number;
  /** 完全に画面だけを見て打ったキー数 */
  gazeScreenKeys: number;
  /** 押す前に手元を一瞬確認してから打ったキー数 */
  gazePeekedKeys: number;
  /** 下（手元）を見ながら押したキー数 */
  gazeKeyboardKeys: number;
  /** キー別の「押す前に手元を確認した」回数 */
  gazePeekedCharCounts: Record<string, number>;
  /** キー別の「下を見ながら押した」回数 */
  gazeKeyboardCharCounts: Record<string, number>;
}

export interface RabLesson {
  number: number;
  id: string;
  title: string;
  description: string;
  tip: string;
  phrases: Phrase[];
}

export interface HighScoreEntry {
  score: number;
  kpm: number;
  accuracy: number;
  difficulty: Difficulty;
  level?: RegulationLevel;
  convertMode: ConvertMode;
  questionCount: number;
  date: string;
}

export interface TrainerSessionRecord {
  id: string;
  timestamp: number;
  dateLabel: string;
  modeLabel: string;
  difficulty: Difficulty;
  level?: RegulationLevel;
  convertMode: ConvertMode;
  score: number;
  kpm: number;
  accuracy: number;
  totalKeys: number;
  missKeys: number;
  convertMisses: number;
  enterMisses: number;
  phrasesCompleted: number;
  elapsedMs: number;
  missedCharCounts: Record<string, number>;
  /** 画面注視率（0〜100%、視線チェック有効時のみ記録） */
  gazeScreenRate?: number;
  /** 視線判定できた入力キー数 */
  gazeCheckedKeys?: number;
  /** 押す前に手元を確認した回数 */
  gazePeekedKeys?: number;
  /** 下を見ながら押した回数 */
  gazeKeyboardKeys?: number;
  /** キー別の「押す前に手元を確認した」回数 */
  gazePeekedCharCounts?: Record<string, number>;
  /** キー別の「下を見ながら押した」回数 */
  gazeKeyboardCharCounts?: Record<string, number>;
  /** お題表示から最初の1キー入力までの代表反応時間(ms・離席/外れ値除外・DEMO用内部データ) */
  avgReactionMs?: number;
}

export interface TrainerDailyBest {
  score: number;
  kpm: number;
}

export interface TrainerSeasonRecord {
  seasonNumber: number;
  /** 対象年月（例: "2026-12"） */
  monthKey?: string;
  sessionCount: number;
  /** 日別ベストの KPM 合計（旧データ互換あり） */
  kpmSum: number;
  /** 日別ベストの平均 KPM */
  avgKpm: number;
  /** 日別ベストの平均スコア */
  avgScore?: number;
  /** 日別のベストスコア記録（YYYY-MM-DD -> ベスト回の score/kpm） */
  dailyBest?: Record<string, TrainerDailyBest>;
  missedTotals: Record<string, number>;
  /** その月のキー別手元確認＋下見の合計回数（ヒートマップ推移用） */
  gazeTotals?: Record<string, number>;
  /** シーズン内の平均画面注視率の集計（視線チェック有効プレイ分） */
  gazeRateSum?: number;
  gazeSessionCount?: number;
  avgGazeScreenRate?: number;
}

export interface TrainerSeasonStore {
  seasonSize: number;
  currentSeason: TrainerSeasonRecord;
  /** 完了済みの過去月シーズン（直近 11 ヶ月分を保持、今月含め最大 1 年間） */
  pastSeasons: TrainerSeasonRecord[];
}

export interface UsbDriveInfo {
  drive_letter: string;
  root_path: string;
  volume_name: string;
  serial_number: string;
  has_personal_data: boolean;
}

export interface UsbPersonalSettings {
  level?: RegulationLevel;
  questionCount?: number;
  timeLimitMinutes?: GameSettings["timeLimitMinutes"];
  wordSet?: WordSet;
  showKeyboard?: boolean;
  fingerColorKeyboard?: boolean;
  keycapStyle?: KeycapStyle;
  requireFJStart?: boolean;
  gazeCheckEnabled?: boolean;
  gazeSensitivity?: GazeSensitivity;
}

export interface UsbPersonalDataFile {
  schemaVersion: 1;
  updatedAt: number;
  history: TrainerSessionRecord[];
  seasons: TrainerSeasonStore;
  rabClearedLessons: number[];
  personalSettings: UsbPersonalSettings;
}
