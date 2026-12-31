import "./styles.css";
import { invoke } from "@tauri-apps/api/core";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { check } from "@tauri-apps/plugin-updater";
import { exit, relaunch } from "@tauri-apps/plugin-process";
import pkg from "../package.json";
import rawPhrases from "./data/phrases.json";
import rawRabCourse from "./data/rabCourse.json";
import rawSokuonPhrases from "./data/sokuonPhrases.json";
import rawKatakanaChoonPhrases from "./data/katakanaChoonPhrases.json";
import rawJoyoWords from "./data/joyoWords.json";
import rawNandokuWords from "./data/nandokuWords.json";
import rawPcOfficeWords from "./data/pcOfficeWords.json";
import rawBusinessWords from "./data/businessWords.json";
import rawLifeWords from "./data/lifeWords.json";
import rawFoodWords from "./data/foodWords.json";
import rawProverbWords from "./data/proverbWords.json";
import rawKatakanaHardWords from "./data/katakanaHardWords.json";
import rawSeasonFlowerWords from "./data/seasonFlowerWords.json";
import rawKigoWords from "./data/kigoWords.json";
import rawDakuonWords from "./data/dakuonWords.json";
import rawYouonWords from "./data/youonWords.json";
import { ImeSession } from "./engine/imeSession";
import { RomajiMatcher } from "./engine/romaji";
import { sound } from "./engine/sound";
import { Live2DAvatar as FemaleAvatar } from "./engine/live2dAvatar";
import { Live2DAvatar as MaleAvatar } from "./engine/live2dAvatar2";
import { Live2DEyeAvatar } from "./engine/live2dEyeAvatar";
import {
  PROMPT_TOPICS,
  analyzeTrainerHistory,
  appendRecordToSeasonStore,
  buildAiTrainingPrompt,
  buildLocalTrainingJson,
  buildSeasonStoreFromHistory,
  promptTopicLabel,
  toLocalMonthKey,
  type PromptTopic,
} from "./engine/trainer";
import {
  GazeTracker,
  buildGazeResultAdvice,
  gazeSensitivityLabel,
} from "./engine/gazeTracker";
import {
  LEVEL_NUMBERS,
  computeLevelScore,
  getLevelRegulation,
  getLevelScoringTargets,
  isValidRegulationLevel,
  levelLabel,
  recommendLevelFromCalibration,
} from "./engine/levels";
import type {
  AvatarDisplayMode,
  BackspaceMode,
  ConvertMode,
  DemoSpeedTier,
  DemoTypoRate,
  Difficulty,
  GameSettings,
  GameStats,
  GazeSensitivity,
  GazeState,
  HighScoreEntry,
  KeycapStyle,
  Phrase,
  RabLesson,
  RegulationLevel,
  RegulationLevelNumber,
  ThemeId,
  TrainerSeasonStore,
  TrainerSessionRecord,
  UsbDriveInfo,
  UsbPersonalDataFile,
  UsbPersonalSettings,
  WordSet,
} from "./types";

let phrases: Phrase[] = rawPhrases as Phrase[];
const rabLessons: RabLesson[] = rawRabCourse as RabLesson[];
const sokuonPhrases: Phrase[] = rawSokuonPhrases as Phrase[];
const katakanaChoonPhrases: Phrase[] = rawKatakanaChoonPhrases as Phrase[];
const joyoWords: Phrase[] = rawJoyoWords as Phrase[];
const nandokuWords: Phrase[] = rawNandokuWords as Phrase[];
const pcOfficeWords: Phrase[] = rawPcOfficeWords as Phrase[];
const businessWords: Phrase[] = rawBusinessWords as Phrase[];
const lifeWords: Phrase[] = rawLifeWords as Phrase[];
const foodWords: Phrase[] = rawFoodWords as Phrase[];
const proverbWords: Phrase[] = rawProverbWords as Phrase[];
const katakanaHardWords: Phrase[] = rawKatakanaHardWords as Phrase[];
const seasonFlowerWords: Phrase[] = rawSeasonFlowerWords as Phrase[];
const kigoWords: Phrase[] = rawKigoWords as Phrase[];
const dakuonWords: Phrase[] = rawDakuonWords as Phrase[];
const youonWords: Phrase[] = rawYouonWords as Phrase[];

interface ExternalWordSetFile {
  name: string;
  ext: string;
  content: string;
}

interface ExternalWordSet {
  name: string;
  phrases: Phrase[];
}

let externalWordSets: ExternalWordSet[] = [];
let wordsetsDirPath = "";
let launchedAsEditor = false;
let editorSelectedName = "";
let editorSetName = "";
let editorEntries: { kana: string; display: string }[] = [];
let editorStatus = "";
const RAB_PROGRESS_KEY = "romaji_typing_rab_cleared_v1";
// GitHub Actions の正式リリースビルド時のみ VITE_RELEASE_BUILD="true" になり開発用プリセットを除外する
const IS_DEV_BUILD = import.meta.env.VITE_RELEASE_BUILD !== "true";

const HOME_KEY_SETS: Record<string, string> = {
  "home-mid": "asdfghjkl",
  "home-upper": "asdfghjklqwertyuiop",
  "home-lower": "asdfghjklzxcvbnm",
  "home-all": "abcdefghijklmnopqrstuvwxyz",
};

function isHomeMode(diff: Difficulty): boolean {
  return diff in HOME_KEY_SETS;
}

const AIUEO_ROWS: { label: string; kana: string }[] = [
  { label: "あ行", kana: "あいうえお" },
  { label: "か行", kana: "かきくけこ" },
  { label: "さ行", kana: "さしすせそ" },
  { label: "た行", kana: "たちつてと" },
  { label: "な行", kana: "なにぬねの" },
  { label: "は行", kana: "はひふへほ" },
  { label: "ま行", kana: "まみむめも" },
  { label: "や行", kana: "やゆよ" },
  { label: "ら行", kana: "らりるれろ" },
  { label: "わ行", kana: "わをん" },
];

const AIUEO_PHRASES: Phrase[] = AIUEO_ROWS.map((row, idx) => ({
  id: `aiueo-${idx + 1}`,
  difficulty: "aiueo",
  category: `五十音（${row.label}）`,
  chunks: [{ kana: row.kana, display: row.kana, convert: false }],
}));

function isAiueoMode(diff: Difficulty): boolean {
  return diff === "aiueo" || (diff === "word" && settings.wordSet === "aiueo");
}
const HIGHSCORE_KEY = "romaji_typing_highscores_v1";
const SETTINGS_KEY = "romaji_typing_settings_v1";
const TRAINER_HISTORY_KEY = "romaji_typing_trainer_history_v1";
const TRAINER_SEASONS_KEY = "romaji_typing_trainer_seasons_v1";

type Screen =
  | "title"
  | "course"
  | "settings"
  | "editor"
  | "trainer"
  | "growth-demo"
  | "play"
  | "result";

const DEMO_SPEED_TIERS: readonly DemoSpeedTier[] = [
  1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13,
] as const;

const DEMO_SPEED_PRESETS: Record<DemoSpeedTier, { kpm: number; label: string }> = {
  1: { kpm: 60, label: "初心者" },
  2: { kpm: 80, label: "脱初心者" },
  3: { kpm: 100, label: "一人前" },
  4: { kpm: 120, label: "成長株" },
  5: { kpm: 140, label: "熟練者" },
  6: { kpm: 160, label: "猛者" },
  7: { kpm: 180, label: "玄人" },
  8: { kpm: 200, label: "達人" },
  9: { kpm: 220, label: "名人" },
  10: { kpm: 240, label: "鉄人" },
  11: { kpm: 260, label: "師範" },
  12: { kpm: 280, label: "超越者" },
  13: { kpm: 300, label: "韋駄天" },
};

const DEMO_TYPO_RATES: readonly (0 | 2 | 6 | 10 | 16 | 20)[] = [0, 2, 6, 10, 16, 20] as const;

const DEFAULT_SETTINGS: GameSettings = {
  difficulty: "easy",
  level: 1,
  convertMode: "none",
  maxConvertSkip: 0,
  backspaceMode: "none",
  wordSet: "basic",
  questionCount: 10,
  timeLimitMinutes: 5,
  soundEnabled: true,
  showCourseMenu: true,
  endlessOptionEnabled: false,
  autoCheckUpdate: false,
  demoEnabled: false,
  demoIdleMinutes: 2,
  demoSpeed: "random",
  demoTypoRate: "random",
  theme: "natural",
  personalTrainerEnabled: false,
  avatarMode: "no-title",
  classroomMode: false,
  requireFJStart: true,
  gazeCheckEnabled: false,
  gazeDeviceId: "",
  gazeSensitivity: "normal",
  showKeyboard: true,
  fingerColorKeyboard: true,
  keycapStyle: "standard",
  initialSetupCompleted: false,
};

const DAILY_KEYCAP_STORAGE_KEY = "romaji_typing_daily_keycap_v1";
const CONCRETE_KEYCAP_STYLES = [
  "standard",
  "mechanical",
  "retro",
  "crystal",
  "soft",
  "gaming",
] as const;
type ConcreteKeycapStyle = (typeof CONCRETE_KEYCAP_STYLES)[number];

const KEYCAP_STYLES: readonly KeycapStyle[] = [
  ...CONCRETE_KEYCAP_STYLES,
  "daily",
] as const;

function resolveDailyKeycapStyle(): ConcreteKeycapStyle {
  const today = getTodayLocalDateKey();
  let lastStyle: ConcreteKeycapStyle | null = null;
  try {
    const raw = localStorage.getItem(DAILY_KEYCAP_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as { date?: string; style?: string };
      if (
        parsed.style &&
        (CONCRETE_KEYCAP_STYLES as readonly string[]).includes(parsed.style)
      ) {
        lastStyle = parsed.style as ConcreteKeycapStyle;
        if (parsed.date === today) {
          return lastStyle;
        }
      }
    }
  } catch {
    // ignore
  }
  const candidates = lastStyle
    ? CONCRETE_KEYCAP_STYLES.filter((s) => s !== lastStyle)
    : [...CONCRETE_KEYCAP_STYLES];
  const picked = candidates[Math.floor(Math.random() * candidates.length)] ?? "standard";
  try {
    localStorage.setItem(
      DAILY_KEYCAP_STORAGE_KEY,
      JSON.stringify({ date: today, style: picked })
    );
  } catch {
    // ignore
  }
  return picked;
}

function resolveKeycapStyle(style: KeycapStyle): ConcreteKeycapStyle {
  return style === "daily" ? resolveDailyKeycapStyle() : style;
}

function keycapStyleLabel(style: KeycapStyle): string {
  switch (style) {
    case "standard":
      return "スタンダード";
    case "mechanical":
      return "メカニカル";
    case "retro":
      return "レトロ";
    case "crystal":
      return "クリスタル";
    case "soft":
      return "もちもち";
    case "gaming":
      return "ゲーミング";
    case "daily":
      return "日替わり";
  }
}

const HAS_EXISTING_SAVED_SETTINGS: boolean = (() => {
  try {
    return localStorage.getItem(SETTINGS_KEY) !== null;
  } catch {
    return false;
  }
})();

let settings: GameSettings = loadSettings();
// テーマは起動時に確定し、通常の設定変更時はアプリ再起動後に反映（初回セットアップ・教室モード切替時は即時反映）
let activeTheme: ThemeId = settings.theme;
document.documentElement.dataset.theme = activeTheme;
let screen: Screen = "title";

// 初回セットアップモーダル状態
let onboardingOpen = !settings.initialSetupCompleted;
let onboardingStep: 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 = 1;

// Webカメラ視線チェック状態
const gazeTracker = new GazeTracker();
let gazeCalibPhase: "none" | "screen" | "fj-keyboard" | "return-screen" = "none";
let gazeCalibToken = 0;
let gazePlayActive = false;
let gazeSettingsTesting = false;
let gazeSettingsStatus = "";
let obGazeStatus = "";
let cameraTempMuted = false;
let gazeVideoDevices: MediaDeviceInfo[] = [];
let gazeCalibEyeAvatar: Live2DEyeAvatar | null = null;
let gazeCalibBlinkTimer: number | null = null;
let lastGazeKeySampleAt = 0;

const DAILY_THEME_STORAGE_KEY = "romaji_typing_daily_theme_v1";
const CONCRETE_THEMES = [
  "natural",
  "dark",
  "pastel",
  "sakura",
  "summer",
  "autumn",
  "snow",
  "matcha",
  "lavender",
  "ocean",
] as const;
type ConcreteThemeId = (typeof CONCRETE_THEMES)[number];

function getTodayLocalDateKey(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function resolveDailyTheme(): ConcreteThemeId {
  const today = getTodayLocalDateKey();
  let lastTheme: ConcreteThemeId | null = null;
  try {
    const raw = localStorage.getItem(DAILY_THEME_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as { date?: string; theme?: string };
      if (parsed.theme && (CONCRETE_THEMES as readonly string[]).includes(parsed.theme)) {
        lastTheme = parsed.theme as ConcreteThemeId;
        if (parsed.date === today) {
          return lastTheme;
        }
      }
    }
  } catch {
    // ignore
  }
  const candidates = lastTheme
    ? CONCRETE_THEMES.filter((t) => t !== lastTheme)
    : [...CONCRETE_THEMES];
  const picked = candidates[Math.floor(Math.random() * candidates.length)] ?? "natural";
  try {
    localStorage.setItem(
      DAILY_THEME_STORAGE_KEY,
      JSON.stringify({ date: today, theme: picked })
    );
  } catch {
    // ignore
  }
  return picked;
}

function applyThemeImmediately(theme: ThemeId) {
  activeTheme = theme;
  const resolved: ConcreteThemeId = theme === "daily" ? resolveDailyTheme() : theme;
  document.documentElement.dataset.theme = resolved;
}

// ゲーム進行状態
let queue: Phrase[] = [];
let phraseIdx = 0;
let session: ImeSession | null = null;
// お題表示から最初の1キー入力までの反応時間計測（トレーナーON時・DEMO「あなたの実力」用内部データ）
let phraseShownAt = 0;
let phraseFirstKeyRecorded = false;
let phraseReactionSamples: number[] = [];
// 文章入力中の誤入力バッファ（Backspace で消すまで次へ進めない）
let wrongBuffer = "";
// Backspace 不要モードで同一文字の連続ミスを1回だけ数えるフラグ
let missCountedAtPos = false;
// ホームポジション 1文字練習モード用
let homeLetters: string[] = [];
let homeIdx = 0;
// RAB キーボード講座（第01〜08講）用
let activeRabLesson: RabLesson | null = null;
// パーソナルトレーナー初回用・実力計測モード
let calibrationActive = false;
let calibrationRecommendedLevel: RegulationLevelNumber = 1;
const CALIBRATION_DURATION_MS = 60 * 1000;
let startTime = 0;
let timerId: number | null = null;
let elapsedMs = 0;
let feedbackMessage = "";
let stageFlash: "" | "miss" | "convert" = "";
let stageFlashTimer: number | null = null;
let countdownStep: "3" | "2" | "1" | "スタート！" | null = null;
let countdownTimer: number | null = null;
let waitingForFJ = false;
const heldFJKeys = new Set<"f" | "j">();
let timeUpActive = false;
let timeUpFrozenStats: GameStats | null = null;
let timeUpFrozenElapsedMs = 0;
let stats: GameStats = createEmptyStats();

// デモ再生モード用
let demoActive = false;
let demoStartedAt = 0;
let demoMouseGraceMs = 400;
let demoStepTimer: number | null = null;
let demoExtraMissRemaining = 0;
let demoOverrunChars = "";
let demoConsecutiveMissCount = 0;
let demoPrevDifficulty: Difficulty = "easy";
let demoReturnScreen: "title" | "settings" = "title";
let savedSettingsScrollTop = 0;

// 成長比較 DEMO（昔の自分 vs 今の自分）状態
interface GrowthDemoLane {
  label: string;
  kpm: number;
  missRatePct: number;
  missedTotals: Record<string, number>;
  maxMissedCount: number;
  phraseIdx: number;
  completed: number;
  finished: boolean;
  session: ImeSession | null;
  wrongBuffer: string;
  flash: "" | "miss" | "convert";
  timerId: number | null;
}

let growthDemoPhrases: Phrase[] = [];
let growthDemoPastLane: GrowthDemoLane | null = null;
let growthDemoCurrentLane: GrowthDemoLane | null = null;
let growthDemoEnded = false;
let demoLastMouseX: number | null = null;
let demoLastMouseY: number | null = null;
let demoRuntimeSpeedTier: DemoSpeedTier = 3;
let demoRuntimeTypoRate: number = 6;
let idleTimer: number | null = null;

// パーソナルトレーナー画面用
let trainerPromptCount: 30 | 50 | 100 = 50;
let trainerPromptTopic: PromptTopic = "daily";
let trainerCopyFeedback = "";
let trainerReturnScreen: "title" | "result" = "title";

// Live2D風アバター（左：女性キャラ / 右：男性キャラ）
let leftAvatar: FemaleAvatar | null = null;
let rightAvatar: MaleAvatar | null = null;
let trainerFemaleAvatar: FemaleAvatar | null = null;
let trainerMaleAvatar: MaleAvatar | null = null;
let trainerPraiseHoverTimer: number | null = null;
let trainerAdviceHoverTimer: number | null = null;
let settingsPreviewAvatar: FemaleAvatar | MaleAvatar | null = null;
let settingsPreviewNextChar: "female" | "male" = "female";
let settingsPreviewHovering = false;
let avatarCombo = 0;
let avatarLightPassTimers: number[] = [];
let avatarIdleMotionTimer: number | null = null;
let avatarIdleSubTimer: number | null = null;
let lastAvatarScreen: Screen | null = null;
let avatarTransitionRaf1: number | null = null;
let avatarTransitionRaf2: number | null = null;
let halfwayTriggered = false;
let exitingApp = false;

// 左右の隣キー（最優先）
const QWERTY_SIDE_NEIGHBORS: Record<string, string> = {
  q: "w", w: "qe", e: "wr", r: "et", t: "ry", y: "tu", u: "yi", i: "uo", o: "ip", p: "o-",
  a: "s", s: "ad", d: "sf", f: "dg", g: "fh", h: "gj", j: "hk", k: "jl", l: "k",
  z: "x", x: "zc", c: "xv", v: "cb", b: "vn", n: "bm", m: "n,",
  ",": "m.", ".": ",/", "-": "0p",
};

// よく押し間違えやすい定番パターン（Z↔D、同指の上下、小指・薬指の迷いなど）
const QWERTY_COMMON_SLIPS: Record<string, string> = {
  z: "ds",
  d: "ze",
  a: "qz",
  s: "wz",
  e: "ds",
  r: "ft",
  t: "gf",
  y: "hu",
  u: "ji",
  i: "ko",
  o: "lp",
  p: "l-",
  f: "rv",
  g: "tb",
  h: "yn",
  j: "um",
  k: "i,",
  l: "o.",
  c: "df",
  v: "fg",
  b: "gh",
  n: "hj",
  m: "jk",
  "-": "p0",
};

const app = document.querySelector<HTMLDivElement>("#app")!;

function createEmptyStats(): GameStats {
  return {
    totalKeys: 0,
    correctKeys: 0,
    missKeys: 0,
    convertMisses: 0,
    enterMisses: 0,
    convertCount: 0,
    phrasesCompleted: 0,
    elapsedMs: 0,
    missedCharCounts: {},
    gazeCheckedKeys: 0,
    gazeScreenKeys: 0,
    gazePeekedKeys: 0,
    gazeKeyboardKeys: 0,
    gazePeekedCharCounts: {},
    gazeKeyboardCharCounts: {},
  };
}

function loadSettings(): GameSettings {
  try {
    const saved = localStorage.getItem(SETTINGS_KEY);
    if (saved) {
      const parsed = JSON.parse(saved);
      const endlessOptionEnabled =
        parsed.endlessOptionEnabled ?? DEFAULT_SETTINGS.endlessOptionEnabled;
      const rawMinutes = parsed.timeLimitMinutes;
      const allowedMinutes: GameSettings["timeLimitMinutes"][] = IS_DEV_BUILD
        ? endlessOptionEnabled
          ? [0, 0.25, 3, 5, 8, 10]
          : [0.25, 3, 5, 8, 10]
        : endlessOptionEnabled
          ? [0, 3, 5, 8, 10]
          : [3, 5, 8, 10];
      // 旧バージョンの 0.5（30秒）は開発版 0.25（15秒）へ移行、問題数モード（0かつquestionCount>0）はデフォルト5分へ移行
      let normalizedMinutes = rawMinutes;
      if (normalizedMinutes === 0.5 && IS_DEV_BUILD) {
        normalizedMinutes = 0.25;
      } else if (normalizedMinutes === 0 && parsed.questionCount !== 0) {
        normalizedMinutes = DEFAULT_SETTINGS.timeLimitMinutes;
      }
      const validMinutes = allowedMinutes.includes(normalizedMinutes)
        ? (normalizedMinutes as GameSettings["timeLimitMinutes"])
        : DEFAULT_SETTINGS.timeLimitMinutes;

      const hasValidLevel = isValidRegulationLevel(parsed.level);
      const level: RegulationLevel = hasValidLevel ? parsed.level : DEFAULT_SETTINGS.level;
      let convertMode: ConvertMode;
      let maxConvertSkip: GameSettings["maxConvertSkip"];
      let backspaceMode: BackspaceMode;
      if (level !== "custom") {
        const reg = getLevelRegulation(level);
        convertMode = reg.convertMode;
        maxConvertSkip = reg.maxConvertSkip;
        backspaceMode = reg.backspaceMode;
      } else {
        convertMode = parsed.convertMode ?? DEFAULT_SETTINGS.convertMode;
        maxConvertSkip = ([0, 1, 2, 3, 99] as const).includes(parsed.maxConvertSkip)
          ? parsed.maxConvertSkip
          : DEFAULT_SETTINGS.maxConvertSkip;
        backspaceMode = parsed.backspaceMode ?? DEFAULT_SETTINGS.backspaceMode;
      }

      const classroomMode = Boolean(parsed.classroomMode);
      const effectiveTrainerEnabled =
        parsed.personalTrainerEnabled ?? DEFAULT_SETTINGS.personalTrainerEnabled;
      const effectiveEndlessEnabled = classroomMode ? false : endlessOptionEnabled;

      const rawDemoSpeed = parsed.demoSpeed;
      const validDemoSpeed: GameSettings["demoSpeed"] =
        rawDemoSpeed === "trainer" && effectiveTrainerEnabled
          ? "trainer"
          : rawDemoSpeed === "random"
            ? "random"
            : typeof rawDemoSpeed === "number" &&
                Number.isInteger(rawDemoSpeed) &&
                rawDemoSpeed >= 1 &&
                rawDemoSpeed <= 13
              ? (rawDemoSpeed as DemoSpeedTier)
              : DEFAULT_SETTINGS.demoSpeed;

      const rawDemoTypoRate = parsed.demoTypoRate;
      const validDemoTypoRate: DemoTypoRate =
        rawDemoTypoRate === "random"
          ? "random"
          : (DEMO_TYPO_RATES as readonly number[]).includes(rawDemoTypoRate)
            ? (rawDemoTypoRate as DemoTypoRate)
            : rawDemoTypoRate === 1
              ? 2
              : DEFAULT_SETTINGS.demoTypoRate;

      const safeMinutes: GameSettings["timeLimitMinutes"] =
        !effectiveEndlessEnabled && validMinutes === 0
          ? DEFAULT_SETTINGS.timeLimitMinutes
          : validMinutes;

      return {
        difficulty: parsed.difficulty ?? DEFAULT_SETTINGS.difficulty,
        level,
        convertMode,
        maxConvertSkip,
        backspaceMode,
        wordSet:
          (
            [
              "random",
              "aiueo",
              "dakuon",
              "youon",
              "sokuon",
              "katakana-choon",
              "basic",
              "joyo",
              "nandoku",
              "pc-office",
              "business",
              "life",
              "food",
              "proverb",
              "katakana-hard",
              "season-flower",
              "kigo",
            ] as const
          ).includes(parsed.wordSet) ||
          (typeof parsed.wordSet === "string" && parsed.wordSet.startsWith("ext:"))
            ? parsed.wordSet
            : typeof parsed.wordSet === "string" && parsed.wordSet.startsWith("nandoku")
              ? "nandoku"
              : parsed.joyoWordMode
                ? "joyo"
                : DEFAULT_SETTINGS.wordSet,
        questionCount: safeMinutes === 0 ? 0 : DEFAULT_SETTINGS.questionCount,
        timeLimitMinutes: safeMinutes,
        soundEnabled: classroomMode
          ? false
          : (parsed.soundEnabled ?? DEFAULT_SETTINGS.soundEnabled),
        showCourseMenu: classroomMode
          ? true
          : (parsed.showCourseMenu ?? DEFAULT_SETTINGS.showCourseMenu),
        endlessOptionEnabled: effectiveEndlessEnabled,
        autoCheckUpdate: classroomMode
          ? false
          : (parsed.autoCheckUpdate ?? DEFAULT_SETTINGS.autoCheckUpdate),
        demoEnabled: parsed.demoEnabled ?? DEFAULT_SETTINGS.demoEnabled,
        demoIdleMinutes: [1, 2, 3, 5, 10].includes(parsed.demoIdleMinutes)
          ? parsed.demoIdleMinutes
          : DEFAULT_SETTINGS.demoIdleMinutes,
        demoSpeed: validDemoSpeed,
        demoTypoRate: validDemoTypoRate,
        theme: classroomMode
          ? "natural"
          : parsed.theme === "monotone"
            ? "snow"
            : (
                  [
                    "natural",
                    "dark",
                    "pastel",
                    "sakura",
                    "summer",
                    "autumn",
                    "snow",
                    "matcha",
                    "lavender",
                    "ocean",
                    "daily",
                  ] as const
                ).includes(parsed.theme)
              ? parsed.theme
              : DEFAULT_SETTINGS.theme,
        personalTrainerEnabled: effectiveTrainerEnabled,
        avatarMode: classroomMode
          ? "no-title"
          : (["both", "no-title", "no-play", "off"] as const).includes(parsed.avatarMode)
            ? parsed.avatarMode
            : DEFAULT_SETTINGS.avatarMode,
        classroomMode,
        requireFJStart: parsed.requireFJStart ?? DEFAULT_SETTINGS.requireFJStart,
        gazeCheckEnabled: Boolean(parsed.gazeCheckEnabled),
        gazeDeviceId: typeof parsed.gazeDeviceId === "string" ? parsed.gazeDeviceId : "",
        gazeSensitivity: (["gentle", "normal", "strict"] as const).includes(parsed.gazeSensitivity)
          ? parsed.gazeSensitivity
          : DEFAULT_SETTINGS.gazeSensitivity,
        showKeyboard: classroomMode
          ? true
          : (parsed.showKeyboard ?? DEFAULT_SETTINGS.showKeyboard),
        fingerColorKeyboard: classroomMode
          ? true
          : (parsed.fingerColorKeyboard ?? DEFAULT_SETTINGS.fingerColorKeyboard),
        keycapStyle: classroomMode
          ? "standard"
          : (KEYCAP_STYLES as readonly string[]).includes(parsed.keycapStyle)
            ? (parsed.keycapStyle as KeycapStyle)
            : DEFAULT_SETTINGS.keycapStyle,
        initialSetupCompleted: Boolean(parsed.initialSetupCompleted),
      };
    }
  } catch {
    // ignore
  }
  return { ...DEFAULT_SETTINGS };
}

function saveSettings(forceLocal = false) {
  if (settings.classroomMode && !forceLocal) {
    if (usbActiveDrive && usbPersonalData) {
      usbPersonalData.personalSettings = extractUsbPersonalSettings(settings);
      void persistUsbPersonalData();
    }
    return;
  }
  try {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
  } catch {
    // ignore
  }
}

let usbActiveDrive: UsbDriveInfo | null = null;
let usbPersonalData: UsbPersonalDataFile | null = null;
let usbPendingSaveData: UsbPersonalDataFile | null = null;
let usbPendingDriveSerial = "";
let usbSavePendingRetry = false;
let usbRetryFeedback = "";
const usbDismissedSerials = new Set<string>();
let usbPromptDrives: UsbDriveInfo[] = [];
let usbPromptMode: "create" | "select" | "import" = "create";
let usbPromptModalOpen = false;
let usbPromptBusy = false;
let usbPromptError = "";
let usbImportStatus = "";
let usbPollTimer: number | null = null;
let usbPollBusy = false;

function hasLocalPersonalData(): boolean {
  try {
    const rawHistory = localStorage.getItem(TRAINER_HISTORY_KEY);
    if (rawHistory) {
      const parsed = JSON.parse(rawHistory);
      if (Array.isArray(parsed) && parsed.length > 0) return true;
    }
    const rawSeasons = localStorage.getItem(TRAINER_SEASONS_KEY);
    if (rawSeasons) {
      const parsed = JSON.parse(rawSeasons) as Partial<TrainerSeasonStore>;
      if (
        (parsed.currentSeason && parsed.currentSeason.sessionCount > 0) ||
        (Array.isArray(parsed.pastSeasons) && parsed.pastSeasons.length > 0)
      ) {
        return true;
      }
    }
  } catch {
    // ignore
  }
  return false;
}

async function importFromUsbToLocal(drive: UsbDriveInfo): Promise<{ ok: boolean; historyCount: number; wordsetCount: number; error?: string }> {
  try {
    const rawText = await invoke<string>("load_usb_personal_data", {
      driveRoot: drive.root_path,
    });
    const data = normalizeUsbPersonalData(JSON.parse(rawText));

    // 1. トレーナー履歴＆シーズンを PC の localStorage へ保存
    try {
      localStorage.setItem(TRAINER_HISTORY_KEY, JSON.stringify(data.history.slice(-100)));
      localStorage.setItem(TRAINER_SEASONS_KEY, JSON.stringify(data.seasons));
    } catch {
      return { ok: false, historyCount: 0, wordsetCount: 0, error: "PCへの記録保存に失敗しました。" };
    }

    // 2. 基礎練習（RAB）進捗をマージ保存
    if (data.rabClearedLessons.length > 0) {
      const existingRab = (() => {
        try {
          const saved = localStorage.getItem(RAB_PROGRESS_KEY);
          if (saved) {
            const parsed = JSON.parse(saved);
            if (Array.isArray(parsed)) return parsed.filter((n) => typeof n === "number");
          }
        } catch {
          // ignore
        }
        return [] as number[];
      })();
      const mergedRab = Array.from(new Set([...existingRab, ...data.rabClearedLessons])).sort(
        (a, b) => a - b
      );
      try {
        localStorage.setItem(RAB_PROGRESS_KEY, JSON.stringify(mergedRab));
      } catch {
        // ignore
      }
    }

    // 3. USB 内の特訓メニューを PC の wordsets フォルダへ取り込み
    let wordsetCount = 0;
    try {
      const usbFiles = await invoke<ExternalWordSetFile[]>("load_usb_wordsets", {
        driveRoot: drive.root_path,
      });
      for (const f of usbFiles) {
        try {
          if (f.ext === "json") {
            await invoke<string>("save_external_wordset_json", {
              name: f.name,
              content: f.content,
            });
          } else {
            await invoke<string>("save_external_wordset", {
              name: f.name,
              content: f.content,
            });
          }
          wordsetCount += 1;
        } catch {
          // 個別ファイルの失敗は無視して続行
        }
      }
    } catch {
      // 特訓メニューがない場合はそのまま続行
    }

    // 4. 個人設定を反映し、パーソナルトレーナーを ON にして保存
    applyUsbPersonalSettings(data.personalSettings);
    settings.personalTrainerEnabled = true;
    saveSettings(true);

    await tryLoadExternalWordSets();
    syncUsbPolling();
    return { ok: true, historyCount: data.history.length, wordsetCount };
  } catch (err) {
    return {
      ok: false,
      historyCount: 0,
      wordsetCount: 0,
      error: err instanceof Error ? err.message : String(err || "USBの読み込みに失敗しました。"),
    };
  }
}

async function openManualUsbImportFlow(): Promise<void> {
  if (settings.classroomMode) return;
  usbImportStatus = "USBメモリを確認しています...";
  render();
  try {
    const drives = await invoke<UsbDriveInfo[]>("list_usb_drives");
    const withData = drives.filter((d) => d.has_personal_data);
    if (withData.length === 0) {
      usbImportStatus = "記録データのある USB メモリが見つかりませんでした。";
      render();
      return;
    }
    usbImportStatus = "";
    usbPromptMode = "import";
    usbPromptDrives = withData;
    usbPromptError = "";
    usbPromptModalOpen = true;
    render();
  } catch {
    usbImportStatus = "USBメモリの確認に失敗しました。";
    render();
  }
}

function isTrainerFeatureActive(): boolean {
  if (settings.classroomMode) {
    return (
      settings.personalTrainerEnabled &&
      usbActiveDrive !== null &&
      usbPersonalData !== null
    );
  }
  return settings.personalTrainerEnabled;
}

function extractUsbPersonalSettings(s: GameSettings): UsbPersonalSettings {
  return {
    level: s.level,
    questionCount: s.questionCount,
    timeLimitMinutes: s.timeLimitMinutes,
    wordSet: s.wordSet,
    showKeyboard: s.showKeyboard,
    fingerColorKeyboard: s.fingerColorKeyboard,
    keycapStyle: s.keycapStyle,
    requireFJStart: s.requireFJStart,
    gazeCheckEnabled: s.gazeCheckEnabled,
    gazeSensitivity: s.gazeSensitivity,
  };
}

function applyUsbPersonalSettings(ps: UsbPersonalSettings) {
  if (ps.level !== undefined && (ps.level === "custom" || isValidRegulationLevel(ps.level))) {
    settings.level = ps.level;
    if (ps.level !== "custom") {
      const reg = getLevelRegulation(ps.level);
      settings.convertMode = reg.convertMode;
      settings.maxConvertSkip = reg.maxConvertSkip;
      settings.backspaceMode = reg.backspaceMode;
    }
  }
  if (typeof ps.questionCount === "number" && ps.questionCount > 0) {
    settings.questionCount = ps.questionCount;
  }
  if (
    ps.timeLimitMinutes === 0 ||
    ps.timeLimitMinutes === 0.25 ||
    ps.timeLimitMinutes === 3 ||
    ps.timeLimitMinutes === 5 ||
    ps.timeLimitMinutes === 8 ||
    ps.timeLimitMinutes === 10
  ) {
    settings.timeLimitMinutes = ps.timeLimitMinutes;
  }
  if (typeof ps.wordSet === "string" && ps.wordSet.length > 0) {
    settings.wordSet = ps.wordSet;
  }
  if (settings.classroomMode) {
    settings.showKeyboard = true;
    settings.fingerColorKeyboard = true;
    settings.keycapStyle = "standard";
  } else {
    if (typeof ps.showKeyboard === "boolean") {
      settings.showKeyboard = ps.showKeyboard;
    }
    if (typeof ps.fingerColorKeyboard === "boolean") {
      settings.fingerColorKeyboard = ps.fingerColorKeyboard;
    }
    if (ps.keycapStyle && (KEYCAP_STYLES as readonly string[]).includes(ps.keycapStyle)) {
      settings.keycapStyle = ps.keycapStyle;
    }
  }
  if (typeof ps.requireFJStart === "boolean") {
    settings.requireFJStart = ps.requireFJStart;
  }
  if (typeof ps.gazeCheckEnabled === "boolean") {
    settings.gazeCheckEnabled = ps.gazeCheckEnabled;
  }
  if (
    ps.gazeSensitivity === "gentle" ||
    ps.gazeSensitivity === "normal" ||
    ps.gazeSensitivity === "strict"
  ) {
    settings.gazeSensitivity = ps.gazeSensitivity;
  }
}

function resetClassroomPersonalSettings() {
  settings.timeLimitMinutes = 5;
  settings.questionCount = DEFAULT_SETTINGS.questionCount;
  settings.wordSet = "basic";
  settings.showKeyboard = true;
  settings.fingerColorKeyboard = true;
  settings.keycapStyle = "standard";
  settings.requireFJStart = true;
  settings.gazeCheckEnabled = false;
  settings.gazeSensitivity = DEFAULT_SETTINGS.gazeSensitivity;
  const lv1 = getLevelRegulation(1);
  settings.level = 1;
  settings.convertMode = lv1.convertMode;
  settings.maxConvertSkip = lv1.maxConvertSkip;
  settings.backspaceMode = lv1.backspaceMode;
}

function createEmptyUsbPersonalData(): UsbPersonalDataFile {
  return {
    schemaVersion: 1,
    updatedAt: Date.now(),
    history: [],
    seasons: buildSeasonStoreFromHistory([]),
    rabClearedLessons: [],
    personalSettings: extractUsbPersonalSettings(settings),
  };
}

function normalizeUsbPersonalData(raw: unknown): UsbPersonalDataFile {
  const obj = (raw && typeof raw === "object" ? raw : {}) as Partial<UsbPersonalDataFile>;
  const history = Array.isArray(obj.history)
    ? (obj.history as TrainerSessionRecord[]).slice(-100)
    : [];
  const seasons =
    obj.seasons &&
    obj.seasons.currentSeason &&
    typeof obj.seasons.currentSeason.avgKpm === "number" &&
    Array.isArray(obj.seasons.pastSeasons) &&
    typeof obj.seasons.seasonSize === "number"
      ? (obj.seasons as TrainerSeasonStore)
      : buildSeasonStoreFromHistory(history);
  const rabClearedLessons = Array.isArray(obj.rabClearedLessons)
    ? Array.from(new Set(obj.rabClearedLessons.filter((n) => typeof n === "number"))).sort(
        (a, b) => a - b
      )
    : [];
  const personalSettings =
    obj.personalSettings && typeof obj.personalSettings === "object"
      ? (obj.personalSettings as UsbPersonalSettings)
      : {};
  return {
    schemaVersion: 1,
    updatedAt: typeof obj.updatedAt === "number" ? obj.updatedAt : Date.now(),
    history,
    seasons,
    rabClearedLessons,
    personalSettings,
  };
}

async function persistUsbPersonalData(allowRetryPrompt = false): Promise<boolean> {
  if (!settings.classroomMode || !usbActiveDrive || !usbPersonalData) return false;
  usbPersonalData.updatedAt = Date.now();
  const payload = JSON.stringify(usbPersonalData);
  try {
    await invoke<void>("save_usb_personal_data", {
      driveRoot: usbActiveDrive.root_path,
      content: payload,
    });
    usbSavePendingRetry = false;
    usbPendingSaveData = null;
    usbPendingDriveSerial = "";
    usbRetryFeedback = "";
    return true;
  } catch {
    if (allowRetryPrompt) {
      usbPendingSaveData = JSON.parse(payload) as UsbPersonalDataFile;
      usbPendingDriveSerial = usbActiveDrive.serial_number;
      usbSavePendingRetry = true;
      usbRetryFeedback = "";
      if (screen === "result") render();
    }
    return false;
  }
}

async function retryPendingUsbSave(): Promise<void> {
  if (!usbPendingSaveData) {
    usbSavePendingRetry = false;
    render();
    return;
  }
  try {
    const drives = await invoke<UsbDriveInfo[]>("list_usb_drives");
    const target =
      drives.find((d) => usbPendingDriveSerial && d.serial_number === usbPendingDriveSerial) ??
      drives.find((d) => d.has_personal_data) ??
      (drives.length === 1 ? drives[0] : null);
    if (!target) {
      usbRetryFeedback = "USBメモリが見つかりませんでした。挿し直してからもう一度お試しください。";
      render();
      return;
    }
    usbPendingSaveData.updatedAt = Date.now();
    await invoke<void>("save_usb_personal_data", {
      driveRoot: target.root_path,
      content: JSON.stringify(usbPendingSaveData),
    });
    usbActiveDrive = { ...target, has_personal_data: true };
    usbPersonalData = usbPendingSaveData;
    usbPendingSaveData = null;
    usbPendingDriveSerial = "";
    usbSavePendingRetry = false;
    usbRetryFeedback = "USBに記録を保存しました！";
    await tryLoadExternalWordSets();
    render();
  } catch {
    usbRetryFeedback = "USBへの保存に失敗しました。USBの状態を確認してください。";
    render();
  }
}

function clearPendingUsbSave() {
  usbSavePendingRetry = false;
  usbPendingSaveData = null;
  usbPendingDriveSerial = "";
  usbRetryFeedback = "";
}

async function connectExistingUsbDrive(drive: UsbDriveInfo): Promise<boolean> {
  try {
    const rawText = await invoke<string>("load_usb_personal_data", {
      driveRoot: drive.root_path,
    });
    const parsed = JSON.parse(rawText);
    usbPersonalData = normalizeUsbPersonalData(parsed);
    usbActiveDrive = { ...drive, has_personal_data: true };
    usbPromptModalOpen = false;
    usbPromptDrives = [];
    usbPromptError = "";
    applyUsbPersonalSettings(usbPersonalData.personalSettings);
    await tryLoadExternalWordSets();
    if (screen !== "play") render();
    return true;
  } catch {
    return false;
  }
}

async function createAndConnectUsbDrive(drive: UsbDriveInfo): Promise<boolean> {
  try {
    const initial = createEmptyUsbPersonalData();
    await invoke<void>("init_usb_personal_storage", {
      driveRoot: drive.root_path,
      initialJson: JSON.stringify(initial),
    });
    usbPersonalData = initial;
    usbActiveDrive = { ...drive, has_personal_data: true };
    usbDismissedSerials.delete(drive.serial_number);
    usbPromptModalOpen = false;
    usbPromptDrives = [];
    usbPromptError = "";
    await tryLoadExternalWordSets();
    if (screen !== "play") render();
    return true;
  } catch (err) {
    usbPromptError =
      err instanceof Error ? err.message : String(err || "USBへの作成に失敗しました");
    return false;
  }
}

async function handleUsbDisconnected() {
  if (!usbActiveDrive && !usbPersonalData) return;
  usbActiveDrive = null;
  usbPersonalData = null;
  resetClassroomPersonalSettings();
  await tryLoadExternalWordSets();
  if (screen === "trainer" || screen === "growth-demo") {
    if (screen === "growth-demo") {
      stopGrowthDemoTimers();
    }
    screen = "title";
  }
  if (screen !== "play") {
    render();
  }
}

async function pollUsbDrives(): Promise<void> {
  if (usbPollBusy || launchedAsEditor) return;
  if (screen === "play" || demoActive) return;

  // 個人利用モード：ローカルにパーソナルデータがまだない場合のみ USB にデータがあれば取り込みを提案
  if (!settings.classroomMode) {
    if (hasLocalPersonalData()) {
      syncUsbPolling();
      return;
    }
    usbPollBusy = true;
    try {
      const drives = await invoke<UsbDriveInfo[]>("list_usb_drives");
      const presentSerials = new Set(drives.map((d) => d.serial_number));
      for (const s of Array.from(usbDismissedSerials)) {
        if (!presentSerials.has(s)) {
          usbDismissedSerials.delete(s);
        }
      }
      if (usbPromptModalOpen && usbPromptMode === "import") {
        const remaining = usbPromptDrives.filter((d) => presentSerials.has(d.serial_number));
        if (remaining.length === 0) {
          usbPromptModalOpen = false;
          usbPromptDrives = [];
          usbPromptError = "";
          removeUsbPromptModal();
        }
        return;
      }
      const withData = drives.filter(
        (d) => d.has_personal_data && !usbDismissedSerials.has(d.serial_number)
      );
      if (withData.length > 0 && canShowUsbPromptNow()) {
        usbPromptMode = "import";
        usbPromptDrives = withData;
        usbPromptError = "";
        usbPromptModalOpen = true;
        renderUsbPromptModal();
      }
    } catch {
      // ブラウザ環境など Tauri 未接続時は無視
    } finally {
      usbPollBusy = false;
    }
    return;
  }

  if (!settings.personalTrainerEnabled) {
    return;
  }
  usbPollBusy = true;
  try {
    const drives = await invoke<UsbDriveInfo[]>("list_usb_drives");
    const presentSerials = new Set(drives.map((d) => d.serial_number));

    // 抜かれた USB の「使わない」記憶を解除（挿し直せば再案内される）
    for (const s of Array.from(usbDismissedSerials)) {
      if (!presentSerials.has(s)) {
        usbDismissedSerials.delete(s);
      }
    }

    // 接続中 USB の抜去チェック
    if (usbActiveDrive) {
      const stillConnected = drives.find(
        (d) =>
          d.root_path === usbActiveDrive!.root_path &&
          d.serial_number === usbActiveDrive!.serial_number
      );
      if (!stillConnected) {
        await handleUsbDisconnected();
      }
      return;
    }

    // 確認ポップアップ表示中の USB が抜かれたら自動で閉じる
    if (usbPromptModalOpen) {
      const remaining = usbPromptDrives.filter((d) => presentSerials.has(d.serial_number));
      if (remaining.length === 0) {
        usbPromptModalOpen = false;
        usbPromptDrives = [];
        usbPromptError = "";
        render();
      }
      return;
    }

    if (drives.length === 0) return;

    // 既に記録がある USB を優先接続
    const withData = drives.filter((d) => d.has_personal_data);
    if (withData.length === 1) {
      await connectExistingUsbDrive(withData[0]);
      return;
    }
    if (withData.length > 1) {
      const selectable = withData.filter((d) => !usbDismissedSerials.has(d.serial_number));
      if (selectable.length > 0 && canShowUsbPromptNow()) {
        usbPromptMode = "select";
        usbPromptDrives = selectable;
        usbPromptError = "";
        usbPromptModalOpen = true;
        renderUsbPromptModal();
      }
      return;
    }

    // 未作成 USB のみある場合は確認ポップアップを表示
    const uninitialized = drives.filter((d) => !usbDismissedSerials.has(d.serial_number));
    if (uninitialized.length > 0 && canShowUsbPromptNow()) {
      usbPromptMode = "create";
      usbPromptDrives = uninitialized;
      usbPromptError = "";
      usbPromptModalOpen = true;
      renderUsbPromptModal();
    }
  } catch {
    // ブラウザ環境など Tauri 未接続時は無視
  } finally {
    usbPollBusy = false;
  }
}

function canShowUsbPromptNow(): boolean {
  if (!settings.initialSetupCompleted) return false;
  return screen === "title" || screen === "course" || screen === "settings";
}

function syncUsbPolling() {
  if (usbPollTimer !== null) {
    window.clearInterval(usbPollTimer);
    usbPollTimer = null;
  }
  const shouldPollClassroom =
    settings.classroomMode && settings.personalTrainerEnabled && !launchedAsEditor;
  const shouldPollPersonalImport =
    !settings.classroomMode && !hasLocalPersonalData() && !launchedAsEditor;

  if (shouldPollClassroom || shouldPollPersonalImport) {
    usbPollTimer = window.setInterval(() => {
      void pollUsbDrives();
    }, 2000);
    void pollUsbDrives();
  }

  if (!shouldPollClassroom) {
    const wasConnected = usbActiveDrive !== null || usbPersonalData !== null;
    usbActiveDrive = null;
    usbPersonalData = null;
    clearPendingUsbSave();
    if (!shouldPollPersonalImport && usbPromptMode !== "import") {
      usbPromptModalOpen = false;
      usbPromptDrives = [];
      removeUsbPromptModal();
    }
    if (wasConnected && settings.classroomMode) {
      resetClassroomPersonalSettings();
    }
  }
}

function removeUsbPromptModal() {
  document.getElementById("usb-prompt-backdrop")?.remove();
}

function renderUsbPromptModal() {
  removeUsbPromptModal();
  if (!usbPromptModalOpen || usbPromptDrives.length === 0) return;
  if (settings.classroomMode && usbPromptMode === "import") return;
  if (!settings.classroomMode && usbPromptMode !== "import") return;

  const backdrop = document.createElement("div");
  backdrop.id = "usb-prompt-backdrop";
  backdrop.className = "modal-backdrop";

  const isSelect = usbPromptMode === "select";
  const isImport = usbPromptMode === "import";
  const singleDrive = usbPromptDrives.length === 1 ? usbPromptDrives[0] : null;
  const hasExistingLocal = isImport && hasLocalPersonalData();

  const titleText = isImport
    ? "USB の練習記録を取り込みますか？"
    : isSelect
      ? "使用する USB メモリを選択"
      : "USB メモリが見つかりました";
  const descText = isImport
    ? singleDrive
      ? `「${singleDrive.volume_name} (${singleDrive.drive_letter})」に保存されたパーソナルデータが見つかりました。このパソコンへ取り込みますか？`
      : "パーソナルデータが入っている USB メモリが複数あります。取り込む USB を選んでください。"
    : isSelect
      ? "記録データが入っている USB メモリが複数あります。使用する USB を選んでください。"
      : singleDrive
        ? `「${singleDrive.volume_name} (${singleDrive.drive_letter})」に個人の練習記録を保存しますか？`
        : "個人の練習記録を保存する USB メモリを選んでください。";

  const noteText = isImport
    ? hasExistingLocal
      ? "※ 取り込むと、現在このパソコンに保存されているトレーナー記録は USB のデータで上書きされます（USB のデータはそのまま残ります）。"
      : "練習履歴・シーズン記録・基礎練習の進捗・特訓メニュー・個人設定を取り込みます（USB のデータはそのまま残ります）。"
    : !isSelect
      ? "USB内の隠しフォルダ（.romaji-typing）に保存され、共有PCには残りません。"
      : "";

  backdrop.innerHTML = `
    <div class="modal-card usb-prompt-modal" role="dialog" aria-modal="true" aria-labelledby="usb-prompt-title">
      <div class="modal-header">
        <h3 id="usb-prompt-title">${escapeHtml(titleText)}</h3>
      </div>
      <div class="modal-body">
        <p class="usb-prompt-desc">${escapeHtml(descText)}</p>
        ${noteText ? `<p class="usb-prompt-note">${escapeHtml(noteText)}</p>` : ""}
        ${
          !singleDrive || isSelect
            ? `<div class="usb-drive-list">
                ${usbPromptDrives
                  .map(
                    (d, idx) => `
                  <button class="secondary-btn usb-drive-choice" data-usb-idx="${idx}" ${usbPromptBusy ? "disabled" : ""}>
                    <span class="usb-drive-name">${escapeHtml(d.volume_name)} (${escapeHtml(d.drive_letter)})</span>
                    <span class="usb-drive-badge">${d.has_personal_data ? "記録あり" : "新規作成"}</span>
                  </button>`
                  )
                  .join("")}
              </div>`
            : ""
        }
        ${usbPromptError ? `<div class="usb-prompt-error">${escapeHtml(usbPromptError)}</div>` : ""}
      </div>
      <div class="modal-footer usb-prompt-footer">
        ${
          singleDrive && isImport
            ? `<button class="primary-btn" id="usb-prompt-import-btn" ${usbPromptBusy ? "disabled" : ""}>${usbPromptBusy ? "取り込み中..." : "取り込む"}</button>`
            : singleDrive && !isSelect
              ? `<button class="primary-btn" id="usb-prompt-create-btn" ${usbPromptBusy ? "disabled" : ""}>このUSBに記録を作る</button>`
              : ""
        }
        <button class="secondary-btn" id="usb-prompt-dismiss-btn" ${usbPromptBusy ? "disabled" : ""}>${isImport ? "取り込まない" : "使わない"}</button>
      </div>
    </div>
  `;

  document.body.appendChild(backdrop);

  const dismiss = () => {
    for (const d of usbPromptDrives) {
      usbDismissedSerials.add(d.serial_number);
    }
    usbPromptModalOpen = false;
    usbPromptDrives = [];
    usbPromptError = "";
    removeUsbPromptModal();
  };

  backdrop.querySelector("#usb-prompt-dismiss-btn")?.addEventListener("click", dismiss);

  const runImport = (drive: UsbDriveInfo) => {
    if (usbPromptBusy) return;
    usbPromptBusy = true;
    usbPromptError = "";
    renderUsbPromptModal();
    void (async () => {
      const res = await importFromUsbToLocal(drive);
      usbPromptBusy = false;
      if (res.ok) {
        usbPromptModalOpen = false;
        usbPromptDrives = [];
        usbPromptError = "";
        usbImportStatus = `USB から取り込みました（履歴 ${res.historyCount}件${
          res.wordsetCount > 0 ? `・特訓メニュー ${res.wordsetCount}件` : ""
        }）`;
        removeUsbPromptModal();
        render();
      } else {
        usbPromptError = res.error || "USB の取り込みに失敗しました。";
        renderUsbPromptModal();
      }
    })();
  };

  backdrop.querySelector("#usb-prompt-import-btn")?.addEventListener("click", () => {
    if (!singleDrive) return;
    runImport(singleDrive);
  });

  backdrop.querySelector("#usb-prompt-create-btn")?.addEventListener("click", () => {
    if (!singleDrive || usbPromptBusy) return;
    usbPromptBusy = true;
    usbPromptError = "";
    renderUsbPromptModal();
    void (async () => {
      const ok = await createAndConnectUsbDrive(singleDrive);
      usbPromptBusy = false;
      if (ok) {
        removeUsbPromptModal();
      } else {
        renderUsbPromptModal();
      }
    })();
  });

  backdrop.querySelectorAll<HTMLButtonElement>("[data-usb-idx]").forEach((btn) => {
    btn.addEventListener("click", () => {
      if (usbPromptBusy) return;
      const idx = Number(btn.dataset.usbIdx);
      const chosen = usbPromptDrives[idx];
      if (!chosen) return;
      if (isImport) {
        runImport(chosen);
        return;
      }
      usbPromptBusy = true;
      usbPromptError = "";
      renderUsbPromptModal();
      void (async () => {
        const ok = chosen.has_personal_data
          ? await connectExistingUsbDrive(chosen)
          : await createAndConnectUsbDrive(chosen);
        usbPromptBusy = false;
        if (ok) {
          removeUsbPromptModal();
        } else {
          if (!usbPromptError) {
            usbPromptError = "USBメモリの読み込みに失敗しました。";
          }
          renderUsbPromptModal();
        }
      })();
    });
  });
}

function loadHighScores(): HighScoreEntry[] {
  try {
    const saved = localStorage.getItem(HIGHSCORE_KEY);
    if (saved) return JSON.parse(saved);
  } catch {
    // ignore
  }
  return [];
}

function saveHighScore(entry: HighScoreEntry) {
  const list = [entry, ...loadHighScores()]
    .sort((a, b) => b.score - a.score)
    .slice(0, 5);
  try {
    localStorage.setItem(HIGHSCORE_KEY, JSON.stringify(list));
  } catch {
    // ignore
  }
}

function loadTrainerHistory(): TrainerSessionRecord[] {
  if (settings.classroomMode) {
    return usbPersonalData ? [...usbPersonalData.history] : [];
  }
  try {
    const saved = localStorage.getItem(TRAINER_HISTORY_KEY);
    if (saved) {
      const parsed = JSON.parse(saved);
      if (Array.isArray(parsed)) return parsed;
    }
  } catch {
    // ignore
  }
  return [];
}

function loadTrainerSeasons(fallbackHistory?: TrainerSessionRecord[]): TrainerSeasonStore {
  if (settings.classroomMode) {
    return usbPersonalData
      ? usbPersonalData.seasons
      : buildSeasonStoreFromHistory([]);
  }
  try {
    const saved = localStorage.getItem(TRAINER_SEASONS_KEY);
    if (saved) {
      const parsed = JSON.parse(saved) as Partial<TrainerSeasonStore>;
      if (
        parsed &&
        parsed.currentSeason &&
        typeof parsed.currentSeason.avgKpm === "number" &&
        Array.isArray(parsed.pastSeasons) &&
        typeof parsed.seasonSize === "number"
      ) {
        return parsed as TrainerSeasonStore;
      }
    }
  } catch {
    // ignore
  }
  const history = fallbackHistory ?? loadTrainerHistory();
  const built = buildSeasonStoreFromHistory(history);
  if (history.length > 0) {
    saveTrainerSeasons(built);
  }
  return built;
}

function saveTrainerSeasons(store: TrainerSeasonStore) {
  if (settings.classroomMode) {
    if (usbPersonalData) {
      usbPersonalData.seasons = store;
      void persistUsbPersonalData();
    }
    return;
  }
  try {
    localStorage.setItem(TRAINER_SEASONS_KEY, JSON.stringify(store));
  } catch {
    // ignore
  }
}

function appendTrainerRecord(record: TrainerSessionRecord) {
  if (settings.classroomMode) {
    if (!usbActiveDrive || !usbPersonalData) return;
    usbPersonalData.history = [...usbPersonalData.history, record].slice(-100);
    usbPersonalData.seasons = appendRecordToSeasonStore(usbPersonalData.seasons, record);
    void persistUsbPersonalData(true);
    return;
  }
  const history = loadTrainerHistory();
  const list = [...history, record].slice(-100);
  try {
    localStorage.setItem(TRAINER_HISTORY_KEY, JSON.stringify(list));
  } catch {
    // ignore
  }
  const currentSeasons = loadTrainerSeasons(history);
  const nextSeasons = appendRecordToSeasonStore(currentSeasons, record);
  saveTrainerSeasons(nextSeasons);
}

function clearTrainerHistory() {
  if (settings.classroomMode) {
    if (usbPersonalData) {
      usbPersonalData.history = [];
      usbPersonalData.seasons = buildSeasonStoreFromHistory([]);
      void persistUsbPersonalData();
    }
    return;
  }
  try {
    localStorage.removeItem(TRAINER_HISTORY_KEY);
    localStorage.removeItem(TRAINER_SEASONS_KEY);
  } catch {
    // ignore
  }
}

function injectDummyTrainerSeasonData() {
  const now = Date.now();
  const dayMs = 24 * 60 * 60 * 1000;
  const randInt = (min: number, max: number) =>
    Math.floor(Math.random() * (max - min + 1)) + min;

  const keyPool = shuffle([
    "a", "s", "d", "f", "g", "h", "j", "k", "l",
    "q", "w", "e", "r", "t", "y", "u", "i", "o", "p",
    "z", "x", "c", "v", "b", "n", "m", "-", ",", ".", "1", "0",
  ]);

  // 明確な成長カーブを作るためのキー分類（初期はミス・チラ見が多く、月を追うごとに減少）
  const earlyHeavyKeys = keyPool.slice(0, 6);     // 序盤に多くミス＆チラ見、中盤〜終盤でほぼ克服
  const midImproveKeys = keyPool.slice(6, 11);    // 中盤まで残り、直近で大幅改善
  const ongoingWeakKeys = keyPool.slice(11, 13);  // 最後まで少しだけ残る苦手キー

  const pastSeasons: TrainerSeasonStore["pastSeasons"] = [];
  const nowDate = new Date(now);
  const makeMonthKey = (monthsAgo: number) => {
    const d = new Date(nowDate.getFullYear(), nowDate.getMonth() - monthsAgo, 1);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
  };
  const makeDailyBest = (monthKey: string, targetKpm: number, days: number) => {
    const out: Record<string, { score: number; kpm: number }> = {};
    for (let i = 0; i < days; i++) {
      const dayNum = String(Math.min(28, 2 + i * 3)).padStart(2, "0");
      const k = Math.max(35, targetKpm + randInt(-3, 3));
      const sc = Math.min(100, Math.max(60, Math.round(62 + (k - 45) * 0.24 + randInt(-2, 2))));
      out[`${monthKey}-${dayNum}`] = { score: sc, kpm: k };
    }
    return out;
  };

  // 過去11ヶ月分（今月と合わせて1年間分）：初期48 KPM → 今月202 KPMへ顕著に成長、ミス＆チラ見も段階的に減少
  for (let s = 1; s <= 11; s++) {
    const progress = (s - 1) / 11; // 0.0（1年前） → 0.91（先月）
    const decay = 1 - progress;
    const monthTargetKpm = Math.round(48 + progress * 140);
    const missedTotals: Record<string, number> = {};
    const gazeTotals: Record<string, number> = {};

    // 序盤ヘビーキー：1年前は9〜14回ミス＆8〜12回チラ見 → 中盤以降ほぼ0へ
    for (const k of earlyHeavyKeys) {
      const mCnt = Math.round(decay * decay * randInt(9, 14));
      if (mCnt > 0) missedTotals[k] = mCnt;
      const gCnt = Math.round(decay * decay * randInt(8, 12));
      if (gCnt > 0) gazeTotals[k] = gCnt;
    }
    // 中盤改善キー：緩やかに減り、先月〜今月で大きく改善
    for (const k of midImproveKeys) {
      const mCnt = Math.max(s >= 10 ? 2 : 1, Math.round(decay * randInt(7, 11)));
      if (mCnt > 0) missedTotals[k] = mCnt;
      const gCnt = Math.round(decay * randInt(6, 10));
      if (gCnt > 0) gazeTotals[k] = gCnt;
    }
    // 最後まで少し残る苦手キー：徐々に減りつつ数回残る
    for (const k of ongoingWeakKeys) {
      const mCnt = Math.max(2, Math.round(2 + decay * 7));
      missedTotals[k] = mCnt;
      const gCnt = Math.max(1, Math.round(1 + decay * 6));
      gazeTotals[k] = gCnt;
    }

    const monthKey = makeMonthKey(12 - s);
    const dailyBest = makeDailyBest(monthKey, monthTargetKpm, randInt(7, 9));
    const dayVals = Object.values(dailyBest);
    const kpmSum = dayVals.reduce((acc, v) => acc + v.kpm, 0);
    const avgKpm = Math.round(kpmSum / dayVals.length);
    const avgScore = Math.round(dayVals.reduce((acc, v) => acc + v.score, 0) / dayVals.length);
    const screenRate = Math.min(91, Math.round(46 + progress * 46));
    const sessions = 14;
    pastSeasons.push({
      seasonNumber: s,
      monthKey,
      sessionCount: sessions,
      kpmSum,
      avgKpm,
      avgScore,
      dailyBest,
      missedTotals,
      gazeTotals,
      gazeRateSum: screenRate * sessions,
      gazeSessionCount: sessions,
      avgGazeScreenRate: screenRate,
    });
  }

  // 今月（進行中 8回）：202 KPM・ミスごくわずか・チラ見もほぼ解消
  const curMonthKey = makeMonthKey(0);
  const curSessions = 8;
  const curTargetKpm = 202;
  const curDailyBest = makeDailyBest(curMonthKey, curTargetKpm, 5);
  const curDayVals = Object.values(curDailyBest);
  const curKpmSum = curDayVals.reduce((acc, v) => acc + v.kpm, 0);
  const curAvgKpm = Math.round(curKpmSum / curDayVals.length);
  const curAvgScore = Math.round(curDayVals.reduce((acc, v) => acc + v.score, 0) / curDayVals.length);
  const curScreenRate = 96;
  const curMissedTotals: Record<string, number> = {};
  const curGazeTotals: Record<string, number> = {};

  // 今月は継続苦手キーにわずかに1〜2回だけ残し、他は克服
  ongoingWeakKeys.forEach((k, idx) => {
    curMissedTotals[k] = idx === 0 ? 2 : 1;
    if (idx === 0) curGazeTotals[k] = 1;
  });

  const dummySeasons: TrainerSeasonStore = {
    seasonSize: 20,
    pastSeasons,
    currentSeason: {
      seasonNumber: 12,
      monthKey: curMonthKey,
      sessionCount: curSessions,
      kpmSum: curKpmSum,
      avgKpm: curAvgKpm,
      avgScore: curAvgScore,
      dailyBest: curDailyBest,
      missedTotals: curMissedTotals,
      gazeTotals: curGazeTotals,
      gazeRateSum: curScreenRate * curSessions,
      gazeSessionCount: curSessions,
      avgGazeScreenRate: curScreenRate,
    },
  };

  // 直近12回分の標準履歴も着実に伸びる推移で生成
  const dummyHistory: TrainerSessionRecord[] = [];
  const totalRecent = 12;
  const prevTailCount = 4;

  for (let i = 0; i < totalRecent; i++) {
    const isPrevTail = i < prevTailCount;
    const progress = i / (totalRecent - 1);
    const kpm = Math.round(168 + progress * 36 + randInt(-3, 3));
    const accuracy = Math.min(100, Math.max(91, Math.round(92 + progress * 7)));
    const score = Math.min(100, Math.max(82, Math.round(84 + progress * 15)));
    const missed: Record<string, number> = {};
    if (isPrevTail) {
      for (const k of midImproveKeys.slice(0, 2)) {
        missed[k] = 1;
      }
    }
    if (i < totalRecent - 2) {
      missed[ongoingWeakKeys[0]] = 1;
    }

    const ts = now - (totalRecent - i) * dayMs;
    const d = new Date(ts);
    const dateLabel = `${d.getMonth() + 1}/${d.getDate()} ${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
    const missKeys = Object.values(missed).reduce((s, n) => s + n, 0);
    const gazePeekedCounts: Record<string, number> = {};
    const gazeKeyboardCounts: Record<string, number> = {};
    if (isPrevTail) {
      gazePeekedCounts[ongoingWeakKeys[0]] = 1;
    }
    const sessionScreenRate = Math.min(
      100,
      Math.max(82, Math.round(88 + progress * 9))
    );

    dummyHistory.push({
      id: `dummy-${ts}-${i}`,
      timestamp: ts,
      dateLabel,
      modeLabel: "短い文（レベル5）",
      difficulty: "normal",
      level: 5,
      convertMode: "space",
      score,
      kpm,
      accuracy,
      totalKeys: randInt(140, 210),
      missKeys,
      convertMisses: Math.random() < 0.2 ? 1 : 0,
      enterMisses: 0,
      phrasesCompleted: 10,
      elapsedMs: randInt(75000, 105000),
      missedCharCounts: missed,
      gazeScreenRate: sessionScreenRate,
      gazeCheckedKeys: randInt(80, 140),
      gazePeekedKeys: Object.values(gazePeekedCounts).reduce((s, n) => s + n, 0),
      gazeKeyboardKeys: Object.values(gazeKeyboardCounts).reduce((s, n) => s + n, 0),
      gazePeekedCharCounts: gazePeekedCounts,
      gazeKeyboardCharCounts: gazeKeyboardCounts,
    });
  }

  try {
    localStorage.setItem(TRAINER_HISTORY_KEY, JSON.stringify(dummyHistory));
  } catch {
    // ignore
  }
  saveTrainerSeasons(dummySeasons);
}

function shuffle<T>(arr: T[]): T[] {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

function modeLabel(mode: ConvertMode): string {
  switch (mode) {
    case "none":
      return "通常モード";
    case "space":
      return "Space 変換";
    case "space-enter":
      return "Space + Enter";
  }
}

function getAvailableWordSets(): WordSet[] {
  return [
    "basic",
    "aiueo",
    "dakuon",
    "youon",
    "sokuon",
    "katakana-choon",
    "joyo",
    "nandoku",
    "pc-office",
    "business",
    "life",
    "food",
    "proverb",
    "katakana-hard",
    "season-flower",
    "kigo",
    ...externalWordSets.map((s) => `ext:${s.name}` as WordSet),
    "random",
  ];
}

function wordSetLabel(set: WordSet): string {
  switch (set) {
    case "random":
      return "ランダム";
    case "aiueo":
      return "あいうえお";
    case "dakuon":
      return "濁音・半濁音";
    case "youon":
      return "拗音";
    case "sokuon":
      return "促音";
    case "katakana-choon":
      return "カタカナ長音";
    case "basic":
      return "基本";
    case "joyo":
      return "常用漢字";
    case "nandoku":
      return "難読漢字";
    case "pc-office":
      return "パソコン用語";
    case "business":
      return "ビジネス・事務";
    case "life":
      return "暮らし・手続き";
    case "food":
      return "食べ物グルメ";
    case "proverb":
      return "ことわざ・熟語";
    case "katakana-hard":
      return "カタカナ語(難)";
    case "season-flower":
      return "季節と花";
    case "kigo":
      return "季語";
    default:
      return set.startsWith("ext:") ? set.slice(4) : set;
  }
}

function difficultyLabel(diff: Difficulty): string {
  switch (diff) {
    case "word":
      return settings.wordSet === "basic" ? "単語" : `単語・${wordSetLabel(settings.wordSet)}`;
    case "sokuon":
      return "促音";
    case "katakana-choon":
      return "カタカナ長音";
    case "easy":
      return "ひとこと";
    case "normal":
      return "短い文";
    case "hard":
      return "長い文";
    case "aiueo":
      return "あいうえお";
    case "home-mid":
      return "ホームポジション練習・中段のみ";
    case "home-upper":
      return "ホームポジション練習・中段＋上段";
    case "home-lower":
      return "ホームポジション練習・中段＋下段";
    case "home-all":
      return "ホームポジション練習・全キー";
  }
}

function getAllBuiltInWordPoolUnique(): Phrase[] {
  const combined: Phrase[] = [
    ...phrases.filter((p) => p.difficulty === "word"),
    ...joyoWords,
    ...nandokuWords,
    ...pcOfficeWords,
    ...businessWords,
    ...lifeWords,
    ...foodWords,
    ...proverbWords,
    ...katakanaHardWords,
    ...seasonFlowerWords,
    ...kigoWords,
    ...dakuonWords,
    ...youonWords,
    ...sokuonPhrases,
    ...katakanaChoonPhrases,
  ];
  const seen = new Set<string>();
  const unique: Phrase[] = [];
  for (const p of combined) {
    const key = p.chunks.map((c) => c.kana).join("").trim();
    if (!key || seen.has(key)) continue;
    seen.add(key);
    unique.push(p);
  }
  return unique;
}

function getPoolForDifficulty(diff: Difficulty): Phrase[] {
  if (diff === "aiueo") {
    return AIUEO_PHRASES;
  }
  if (diff === "sokuon") {
    return sokuonPhrases;
  }
  if (diff === "katakana-choon") {
    return katakanaChoonPhrases;
  }
  if (diff === "word") {
    if (settings.wordSet === "random") {
      return getAllBuiltInWordPoolUnique();
    }
    if (settings.wordSet === "aiueo") {
      return AIUEO_PHRASES;
    }
    if (settings.wordSet === "dakuon") {
      return dakuonWords;
    }
    if (settings.wordSet === "youon") {
      return youonWords;
    }
    if (settings.wordSet === "sokuon") {
      return sokuonPhrases;
    }
    if (settings.wordSet === "katakana-choon") {
      return katakanaChoonPhrases;
    }
    if (settings.wordSet === "joyo") {
      return joyoWords;
    }
    if (settings.wordSet === "nandoku") {
      return nandokuWords;
    }
    if (settings.wordSet === "pc-office") {
      return pcOfficeWords;
    }
    if (settings.wordSet === "business") {
      return businessWords;
    }
    if (settings.wordSet === "life") {
      return lifeWords;
    }
    if (settings.wordSet === "food") {
      return foodWords;
    }
    if (settings.wordSet === "proverb") {
      return proverbWords;
    }
    if (settings.wordSet === "katakana-hard") {
      return katakanaHardWords;
    }
    if (settings.wordSet === "season-flower") {
      return seasonFlowerWords;
    }
    if (settings.wordSet === "kigo") {
      return kigoWords;
    }
    if (settings.wordSet.startsWith("ext:")) {
      const targetName = settings.wordSet.slice(4);
      const found = externalWordSets.find((s) => s.name === targetName);
      if (found && found.phrases.length > 0) {
        return found.phrases;
      }
    }
  }
  const list = phrases.filter((p) => p.difficulty === diff);
  if (diff === "easy" || diff === "word") {
    // 単語・初級は伸ばし棒（ー）やカタカナ表記を含まないお題のみに限定
    const filtered = list.filter((p) =>
      p.chunks.every((c) => !/[ーァ-ヴ]/.test(c.kana) && !/[ーァ-ヴ]/.test(c.display))
    );
    return filtered.length > 0 ? filtered : list;
  }
  return list;
}

function getHomeLetterCount(): number {
  return 50;
}

function generateHomeLetters(diff: Difficulty, count: number): string[] {
  const charset = HOME_KEY_SETS[diff] ?? HOME_KEY_SETS["home-all"];
  const result: string[] = [];
  for (let i = 0; i < count; i++) {
    let ch = charset[Math.floor(Math.random() * charset.length)];
    // 直前と同じ文字が連続しないようにする
    if (charset.length > 1 && i > 0 && ch === result[i - 1]) {
      const idx = charset.indexOf(ch);
      ch = charset[(idx + 1 + Math.floor(Math.random() * (charset.length - 1))) % charset.length];
    }
    result.push(ch);
  }
  return result;
}

function loadRabCleared(): number[] {
  if (settings.classroomMode) {
    return usbPersonalData ? [...usbPersonalData.rabClearedLessons] : [];
  }
  try {
    const saved = localStorage.getItem(RAB_PROGRESS_KEY);
    if (saved) return JSON.parse(saved);
  } catch {
    // ignore
  }
  return [];
}

function markRabCleared(lessonNumber: number) {
  if (settings.classroomMode) {
    if (!usbActiveDrive || !usbPersonalData) return;
    const set = new Set(usbPersonalData.rabClearedLessons);
    set.add(lessonNumber);
    usbPersonalData.rabClearedLessons = Array.from(set).sort((a, b) => a - b);
    void persistUsbPersonalData(true);
    return;
  }
  const set = new Set(loadRabCleared());
  set.add(lessonNumber);
  try {
    localStorage.setItem(RAB_PROGRESS_KEY, JSON.stringify(Array.from(set).sort((a, b) => a - b)));
  } catch {
    // ignore
  }
}

function resetTimeUpState() {
  timeUpActive = false;
  timeUpFrozenStats = null;
  timeUpFrozenElapsedMs = 0;
}

function triggerTimeUp() {
  if (timeUpActive || screen !== "play" || demoActive) return;
  const limitMs = getActiveTimeLimitMs();
  timeUpActive = true;
  timeUpFrozenElapsedMs = limitMs;
  timeUpFrozenStats = {
    ...stats,
    elapsedMs: limitMs,
    missedCharCounts: { ...stats.missedCharCounts },
    gazePeekedCharCounts: { ...stats.gazePeekedCharCounts },
    gazeKeyboardCharCounts: { ...stats.gazeKeyboardCharCounts },
  };
  elapsedMs = limitMs;
  if (timerId !== null) {
    window.clearInterval(timerId);
    timerId = null;
  }
  sound.countdownStart();
  render();
}

function destroyGazeCalibEyeAvatar() {
  if (gazeCalibBlinkTimer !== null) {
    window.clearInterval(gazeCalibBlinkTimer);
    gazeCalibBlinkTimer = null;
  }
  if (gazeCalibEyeAvatar) {
    gazeCalibEyeAvatar.destroy();
    gazeCalibEyeAvatar = null;
  }
}

function mountGazeCalibEyeAvatar() {
  destroyGazeCalibEyeAvatar();
  if (gazeCalibPhase === "none" || screen !== "play") return;
  app.querySelector("#gaze-calib-camera-off-btn")?.addEventListener("click", (ev) => {
    ev.stopPropagation();
    disableCameraDuringCalibration();
  });
  const slot = document.getElementById("gaze-calib-eye-slot");
  if (!slot) return;
  try {
    gazeCalibEyeAvatar = new Live2DEyeAvatar({
      container: slot,
      trackMouse: false,
      autoGaze: false,
      width: 170,
      height: 64,
    });
    if (gazeCalibPhase === "fj-keyboard") {
      // F・J確認ステップ：手元（下）を見るポーズ
      gazeCalibEyeAvatar.setGaze(0, 1, 20);
    } else {
      // 正面確認・正面復帰ステップ：正面を見るポーズ
      gazeCalibEyeAvatar.setGaze(0, 0, 20);
    }
    window.setTimeout(() => {
      gazeCalibEyeAvatar?.triggerBlink(false);
    }, 350);
    gazeCalibBlinkTimer = window.setInterval(() => {
      gazeCalibEyeAvatar?.triggerBlink(false);
    }, 1350);
  } catch {
    gazeCalibEyeAvatar = null;
  }
}

async function handleResetCameraPermission(target: "settings" | "onboarding") {
  try {
    await invoke("reset_camera_permission", { origin: window.location.origin || "http://tauri.localhost" });
    const msg = "カメラ権限をリセットしました。次回カメラ起動時に許可ダイアログが表示されます。";
    if (target === "settings") gazeSettingsStatus = msg;
    else obGazeStatus = msg;
  } catch (err) {
    const msg = err instanceof Error ? err.message : "カメラ権限のリセットに失敗しました。";
    if (target === "settings") gazeSettingsStatus = msg;
    else obGazeStatus = msg;
  }
  render();
}

async function handleOpenWindowsCameraSettings(target: "settings" | "onboarding") {
  try {
    await invoke("open_windows_camera_settings");
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Windowsのカメラ設定を開けませんでした。";
    if (target === "settings") gazeSettingsStatus = msg;
    else obGazeStatus = msg;
    render();
  }
}

function disableCameraDuringCalibration() {
  cameraTempMuted = true;
  waitingForFJ = false;
  heldFJKeys.clear();
  stopAllGaze();
  const needsFJ =
    settings.requireFJStart &&
    !activeRabLesson &&
    !isHomeMode(settings.difficulty);
  if (needsFJ) {
    waitingForFJ = true;
    render();
  } else {
    startCountdown();
  }
}

function skipGazeCalibrationToPlay() {
  gazeCalibToken += 1;
  gazeCalibPhase = "none";
  waitingForFJ = false;
  heldFJKeys.clear();
  destroyGazeCalibEyeAvatar();
  if (gazeTracker.isRunning()) {
    gazeTracker.finishKeyboardSampling();
    gazePlayActive = true;
  } else {
    gazePlayActive = false;
    gazeTracker.stop();
  }
  startCountdown();
}

function stopAllGaze() {
  gazeCalibToken += 1;
  gazeCalibPhase = "none";
  gazePlayActive = false;
  gazeSettingsTesting = false;
  lastGazeKeySampleAt = 0;
  destroyGazeCalibEyeAvatar();
  gazeTracker.stop();
}

function updateGazeMiniIndicatorDom(state: GazeState) {
  const el = document.getElementById("gaze-mini-indicator");
  if (!el) return;
  el.classList.remove("gaze-screen", "gaze-keyboard", "gaze-away");
  if (state === "screen") {
    el.classList.add("gaze-screen");
    el.title = "視線チェック：画面を見ています";
  } else if (state === "keyboard") {
    el.classList.add("gaze-keyboard");
    el.title = "視線チェック：手元を見ています";
  } else {
    el.classList.add("gaze-away");
    el.title = "視線チェック：顔を検出中...";
  }
}

function buildGazeMiniIndicatorHtml(): string {
  if (!gazePlayActive || demoActive) return "";
  const state = gazeTracker.getState();
  const cls =
    state === "screen" ? "gaze-screen" : state === "keyboard" ? "gaze-keyboard" : "gaze-away";
  const title =
    state === "screen"
      ? "視線チェック：画面を見ています"
      : state === "keyboard"
        ? "視線チェック：手元を見ています"
        : "視線チェック：顔を検出中...";
  return `<span class="gaze-mini-indicator ${cls}" id="gaze-mini-indicator" title="${title}" aria-label="${title}">
    <svg viewBox="0 0 24 16" width="16" height="11" aria-hidden="true">
      <path d="M1.5 8C4.2 3.2 7.8 1.5 12 1.5C16.2 1.5 19.8 3.2 22.5 8C19.8 12.8 16.2 14.5 12 14.5C7.8 14.5 4.2 12.8 1.5 8Z" fill="none" stroke="currentColor" stroke-width="2" />
      <circle cx="12" cy="8" r="3.1" fill="currentColor" />
    </svg>
  </span>`;
}

function recordGazeSample(expectedKey?: string) {
  if (!gazePlayActive || demoActive || !gazeTracker.isRunning()) return;
  const state = gazeTracker.getState();
  if (state !== "screen" && state !== "keyboard") return;
  const now = performance.now();
  const lastKbAt = gazeTracker.getLastKeyboardSeenAt();

  stats.gazeCheckedKeys += 1;
  if (state === "keyboard") {
    // パターン1：下（手元）を見ながら押した
    stats.gazeKeyboardKeys += 1;
    if (expectedKey && expectedKey.length === 1) {
      const k = expectedKey.toLowerCase();
      stats.gazeKeyboardCharCounts[k] = (stats.gazeKeyboardCharCounts[k] ?? 0) + 1;
    }
  } else if (lastKbAt > lastGazeKeySampleAt && now - lastKbAt <= 1200) {
    // パターン2：押す直前（1.2秒以内）に手元を確認してから画面に戻して押した
    stats.gazePeekedKeys += 1;
    if (expectedKey && expectedKey.length === 1) {
      const k = expectedKey.toLowerCase();
      stats.gazePeekedCharCounts[k] = (stats.gazePeekedCharCounts[k] ?? 0) + 1;
    }
  } else {
    // 完全に画面だけを見て押した
    stats.gazeScreenKeys += 1;
  }
  lastGazeKeySampleAt = now;
}

gazeTracker.onUpdate((snap) => {
  if (screen === "play" && gazePlayActive) {
    updateGazeMiniIndicatorDom(snap.state);
  }
  if (screen === "settings" && gazeSettingsTesting) {
    const badge = document.getElementById("settings-gaze-live-badge");
    if (badge) {
      badge.classList.remove("gaze-screen", "gaze-keyboard", "gaze-away");
      if (snap.state === "screen") {
        badge.classList.add("gaze-screen");
        badge.textContent = "画面を見ています";
      } else if (snap.state === "keyboard") {
        badge.classList.add("gaze-keyboard");
        badge.textContent = "手元を見ています";
      } else {
        badge.classList.add("gaze-away");
        badge.textContent = "顔を検出しています...";
      }
    }
  }
});

function stopCountdown() {
  if (countdownTimer !== null) {
    window.clearTimeout(countdownTimer);
    countdownTimer = null;
  }
  countdownStep = null;
  waitingForFJ = false;
  heldFJKeys.clear();
  gazeCalibPhase = "none";
  destroyGazeCalibEyeAvatar();
  resetTimeUpState();
}

function shouldWaitForFJStart(): boolean {
  if (activeRabLesson) return false;
  if (demoActive) return false;
  if (!calibrationActive && isHomeMode(settings.difficulty)) return true;
  return settings.requireFJStart;
}

function proceedAfterGazeCalibration() {
  if (screen !== "play" || demoActive) return;
  if (shouldWaitForFJStart()) {
    waitingForFJ = true;
    heldFJKeys.clear();
    render();
    return;
  }
  startCountdown();
}

function isEffectiveGazeEnabled(): boolean {
  return settings.gazeCheckEnabled && !cameraTempMuted;
}

function beginPlayStartFlow() {
  stopCountdown();
  stopAllGaze();

  if (isEffectiveGazeEnabled() && !demoActive) {
    const token = ++gazeCalibToken;
    gazeCalibPhase = "screen";
    gazePlayActive = false;
    render();

    void (async () => {
      const started = await gazeTracker.start({
        deviceId: settings.gazeDeviceId || undefined,
        sensitivity: settings.gazeSensitivity,
      });
      if (token !== gazeCalibToken || screen !== "play" || demoActive) {
        if (started) gazeTracker.stop();
        return;
      }
      if (!started) {
        gazeCalibPhase = "none";
        gazePlayActive = false;
        proceedAfterGazeCalibration();
        return;
      }
      // ステップ1：正面（画面）を向いている基準姿勢をサンプリング
      await gazeTracker.calibrate(1400, 4000);
      if (token !== gazeCalibToken || screen !== "play" || demoActive) {
        gazeTracker.stop();
        return;
      }
      // ステップ2：手元を見て F と J を確認＆手元基準をサンプリング
      gazeCalibPhase = "fj-keyboard";
      gazeTracker.beginKeyboardSampling();
      if (shouldWaitForFJStart()) {
        waitingForFJ = true;
        heldFJKeys.clear();
        render();
      } else {
        // F・J スタート設定が OFF のときはキー押下を求めず、確認表示中に自動で手元サンプリングを試す
        waitingForFJ = false;
        heldFJKeys.clear();
        render();
        await new Promise<void>((resolve) => window.setTimeout(resolve, 1800));
        if (token !== gazeCalibToken || screen !== "play" || demoActive) {
          gazeTracker.stop();
          return;
        }
        finishGazeFJAndWaitForFront();
      }
    })();
    return;
  }

  proceedAfterGazeCalibration();
}

function finishGazeFJAndWaitForFront() {
  const token = gazeCalibToken;
  gazeTracker.finishKeyboardSampling();
  gazeCalibPhase = "return-screen";
  render();

  void (async () => {
    // ステップ3：正面（画面）を向いたら自動でカウントダウン開始
    await gazeTracker.waitForScreenGaze(320, 4500);
    if (token !== gazeCalibToken || screen !== "play" || demoActive) {
      return;
    }
    gazeCalibPhase = "none";
    gazePlayActive = true;
    destroyGazeCalibEyeAvatar();
    startCountdown();
  })();
}

function startCountdown() {
  stopCountdown();
  const steps: { label: "3" | "2" | "1" | "スタート！"; duration: number; isStart: boolean }[] = [
    { label: "3", duration: 1000, isStart: false },
    { label: "2", duration: 1000, isStart: false },
    { label: "1", duration: 1000, isStart: false },
    { label: "スタート！", duration: 650, isStart: true },
  ];

  const runStep = (idx: number) => {
    if (screen !== "play" || demoActive) {
      stopCountdown();
      return;
    }
    if (idx >= steps.length) {
      stopCountdown();
      render();
      return;
    }
    const step = steps[idx];
    countdownStep = step.label;
    if (step.isStart) {
      sound.countdownStart();
      avatarOnCountdownStart();
      markPhraseShown();
    } else {
      sound.countdownTick();
    }
    render();
    countdownTimer = window.setTimeout(() => {
      runStep(idx + 1);
    }, step.duration);
  };

  runStep(0);
}

function buildFJStartOverlayHtml(): string {
  if (gazeCalibPhase === "screen") {
    return `
      <div class="countdown-overlay fj-stage-overlay gaze-calib-overlay" aria-live="polite">
        <div class="gaze-calib-stack">
          <div class="countdown-box gaze-calib-box">
            <div class="gaze-calib-eye-slot" id="gaze-calib-eye-slot" aria-hidden="true"></div>
            <div class="gaze-calib-title">正面を向いてください</div>
          </div>
          <button class="secondary-btn gaze-calib-off-btn" id="gaze-calib-camera-off-btn" type="button">
            カメラをオフにする
          </button>
        </div>
      </div>
    `;
  }
  if (gazeCalibPhase === "fj-keyboard") {
    if (waitingForFJ) {
      const fPressed = heldFJKeys.has("f");
      const jPressed = heldFJKeys.has("j");
      return `
        <div class="countdown-overlay fj-stage-overlay gaze-calib-overlay" aria-live="polite">
          <div class="countdown-box gaze-calib-box">
            <div class="gaze-calib-eye-slot" id="gaze-calib-eye-slot" aria-hidden="true"></div>
            <div class="gaze-calib-title">F と J を確認しましょう</div>
            <div class="countdown-fj-keys gaze-calib-fj-keys">
              <span class="fj-key-badge ${fPressed ? "pressed" : ""}">F</span>
              <span class="fj-key-plus">＋</span>
              <span class="fj-key-badge ${jPressed ? "pressed" : ""}">J</span>
            </div>
            <div class="countdown-sub">F と J を押してください</div>
          </div>
        </div>
      `;
    }
    return `
      <div class="countdown-overlay fj-stage-overlay gaze-calib-overlay" aria-live="polite">
        <div class="countdown-box gaze-calib-box">
          <div class="gaze-calib-eye-slot" id="gaze-calib-eye-slot" aria-hidden="true"></div>
          <div class="gaze-calib-title">F と J を確認しましょう</div>
          <div class="countdown-sub">手元を確認してください</div>
        </div>
      </div>
    `;
  }
  if (gazeCalibPhase === "return-screen") {
    return `
      <div class="countdown-overlay fj-stage-overlay gaze-calib-overlay" aria-live="polite">
        <div class="countdown-box gaze-calib-box">
          <div class="gaze-calib-eye-slot" id="gaze-calib-eye-slot" aria-hidden="true"></div>
          <div class="gaze-calib-title">正面を向いてください</div>
          <div class="countdown-sub">画面を向くと自動で開始します</div>
        </div>
      </div>
    `;
  }
  if (waitingForFJ) {
    const fPressed = heldFJKeys.has("f");
    const jPressed = heldFJKeys.has("j");
    return `
      <div class="countdown-overlay fj-stage-overlay" aria-live="polite">
        <div class="countdown-box countdown-fj-box">
          <div class="countdown-fj-keys">
            <span class="fj-key-badge ${fPressed ? "pressed" : ""}">F</span>
            <span class="fj-key-plus">＋</span>
            <span class="fj-key-badge ${jPressed ? "pressed" : ""}">J</span>
          </div>
          <div class="countdown-sub">F と J のキーを押すとカウント開始</div>
        </div>
      </div>
    `;
  }
  if (countdownStep !== null && countdownStep !== "スタート！") {
    if (!shouldWaitForFJStart()) {
      return `
        <div class="countdown-overlay fj-stage-overlay" aria-live="polite">
          <div class="countdown-box countdown-prep-box">
            <div class="countdown-prep-text">ホームポジションに指を置いて準備しましょう</div>
          </div>
        </div>
      `;
    }
    return `<div class="countdown-overlay fj-stage-overlay fj-stage-blur-only" aria-hidden="true"></div>`;
  }
  return "";
}

function buildCountdownOverlayHtml(): string {
  if (timeUpActive) {
    return `
      <div class="countdown-overlay timeup-overlay" aria-live="polite">
        <div class="countdown-box countdown-timeup">
          <div class="countdown-text">タイムアップ！</div>
          <div class="countdown-sub">表示中の文字を最後まで入力すると結果へ進みます</div>
        </div>
      </div>
    `;
  }
  if (!countdownStep) return "";
  const isStart = countdownStep === "スタート！";
  return `
    <div class="countdown-overlay" aria-live="polite">
      <div class="countdown-box ${isStart ? "countdown-start" : ""}">
        <div class="countdown-text">${escapeHtml(countdownStep)}</div>
      </div>
    </div>
  `;
}

function applyLevelRegulation(level: RegulationLevel) {
  settings.level = level;
  if (level !== "custom") {
    const reg = getLevelRegulation(level);
    settings.convertMode = reg.convertMode;
    settings.maxConvertSkip = reg.maxConvertSkip;
    settings.backspaceMode = reg.backspaceMode;
  }
  saveSettings();
}

function applyClassroomMode(enabled: boolean, preserveTrainerSetting = false) {
  settings.classroomMode = enabled;
  if (enabled) {
    settings.showCourseMenu = true;
    if (!preserveTrainerSetting) {
      settings.personalTrainerEnabled = false;
    }
    settings.endlessOptionEnabled = false;
    settings.soundEnabled = false;
    sound.enabled = false;
    settings.theme = "natural";
    applyThemeImmediately("natural");
    settings.avatarMode = "no-title";
    settings.demoEnabled = false;
    settings.demoSpeed = "random";
    settings.demoTypoRate = "random";
    settings.autoCheckUpdate = false;
    settings.requireFJStart = true;
    settings.gazeCheckEnabled = false;
    resetClassroomPersonalSettings();
    syncAvatarStage();
  }
  saveSettings(true);
  syncUsbPolling();
  void tryLoadExternalWordSets();
}

function startRabLesson(lessonNumber: number) {
  const lesson = rabLessons.find((l) => l.number === lessonNumber);
  if (!lesson) return;

  stopDemoTimers();
  stopCountdown();
  demoActive = false;
  calibrationActive = false;
  halfwayTriggered = false;
  activeRabLesson = lesson;
  stats = createEmptyStats();
  phraseReactionSamples = [];
  feedbackMessage = "";
  stageFlash = "";
  sound.enabled = settings.soundEnabled;
  sound.preload();

  queue = [...lesson.phrases];
  phraseIdx = 0;
  homeLetters = [];
  homeIdx = 0;
  setupCurrentPhrase();

  screen = "play";
  startTime = 0;
  elapsedMs = 0;
  if (timerId !== null) window.clearInterval(timerId);
  timerId = window.setInterval(() => {
    if (screen === "play" && startTime > 0) {
      elapsedMs = performance.now() - startTime;
      const timerEl = document.querySelector("#live-timer");
      if (timerEl) timerEl.textContent = formatTime(elapsedMs);
    }
  }, 200);

  startCountdown();
}

function isTimedMode(): boolean {
  if (calibrationActive) return true;
  return (
    !activeRabLesson &&
    !demoActive &&
    !isHomeMode(settings.difficulty) &&
    settings.timeLimitMinutes > 0
  );
}

function getActiveTimeLimitMs(): number {
  if (calibrationActive) return CALIBRATION_DURATION_MS;
  return settings.timeLimitMinutes * 60 * 1000;
}

function isEndlessMode(): boolean {
  return (
    !calibrationActive &&
    !activeRabLesson &&
    !demoActive &&
    !isHomeMode(settings.difficulty) &&
    settings.timeLimitMinutes === 0
  );
}

function getDisplayTimerText(): string {
  if (isTimedMode()) {
    const limitMs = getActiveTimeLimitMs();
    return formatTime(Math.max(0, limitMs - elapsedMs));
  }
  return formatTime(elapsedMs);
}

function appendMorePhrasesIfNeeded() {
  if (!isTimedMode() && !isEndlessMode()) return;
  const pool = calibrationActive
    ? getPoolForDifficulty("normal")
    : getPoolForDifficulty(settings.difficulty);
  if (pool.length === 0) return;
  if (phraseIdx >= queue.length - 1) {
    queue.push(
      ...(!calibrationActive && isAiueoMode(settings.difficulty) ? pool : shuffle(pool))
    );
  }
}

function appendMoreHomeLettersIfNeeded() {
  if (!isTimedMode()) return;
  if (homeIdx >= homeLetters.length - 5) {
    homeLetters.push(...generateHomeLetters(settings.difficulty, 30));
  }
}

function startCalibration() {
  stopDemoTimers();
  stopCountdown();
  demoActive = false;
  halfwayTriggered = false;
  activeRabLesson = null;
  calibrationActive = true;
  calibrationRecommendedLevel = 1;
  stats = createEmptyStats();
  phraseReactionSamples = [];
  feedbackMessage = "";
  stageFlash = "";
  sound.enabled = settings.soundEnabled;
  sound.preload();

  const pool = getPoolForDifficulty("normal");
  queue = pool.length > 0 ? shuffle(pool) : [];
  phraseIdx = 0;
  homeLetters = [];
  homeIdx = 0;
  setupCurrentPhrase();

  screen = "play";
  startTime = 0;
  elapsedMs = 0;
  if (timerId !== null) window.clearInterval(timerId);
  timerId = window.setInterval(() => {
    if (screen === "play" && startTime > 0) {
      elapsedMs = performance.now() - startTime;
      if (elapsedMs >= getActiveTimeLimitMs()) {
        triggerTimeUp();
        return;
      }
      checkHalfwayAvatarReaction();
      const timerEl = document.querySelector("#live-timer");
      if (timerEl) timerEl.textContent = getDisplayTimerText();
    }
  }, 200);

  beginPlayStartFlow();
}

function startGame(overrideDiff?: Difficulty) {
  stopDemoTimers();
  stopCountdown();
  demoActive = false;
  calibrationActive = false;
  halfwayTriggered = false;
  activeRabLesson = null;
  if (overrideDiff) {
    settings.difficulty = overrideDiff;
    saveSettings();
  }
  stats = createEmptyStats();
  phraseReactionSamples = [];
  feedbackMessage = "";
  stageFlash = "";
  sound.enabled = settings.soundEnabled;
  sound.preload();

  if (isHomeMode(settings.difficulty)) {
    queue = [];
    session = null;
    homeLetters = generateHomeLetters(settings.difficulty, getHomeLetterCount());
    homeIdx = 0;
  } else {
    const pool = getPoolForDifficulty(settings.difficulty);
    const picked: Phrase[] = [];
    const targetCount = Math.max(pool.length, 6);
    const ordered = isAiueoMode(settings.difficulty);
    while (picked.length < targetCount && pool.length > 0) {
      picked.push(...(ordered ? pool : shuffle(pool)));
    }
    queue = picked.slice(0, targetCount);
    phraseIdx = 0;
    homeLetters = [];
    homeIdx = 0;
    setupCurrentPhrase();
  }

  screen = "play";
  startTime = 0;
  elapsedMs = 0;
  if (timerId !== null) window.clearInterval(timerId);
  timerId = window.setInterval(() => {
    if (screen === "play" && startTime > 0) {
      elapsedMs = performance.now() - startTime;
      if (isTimedMode() && elapsedMs >= getActiveTimeLimitMs()) {
        triggerTimeUp();
        return;
      }
      if (isTimedMode()) {
        checkHalfwayAvatarReaction();
      }
      const timerEl = document.querySelector("#live-timer");
      if (timerEl) timerEl.textContent = getDisplayTimerText();
    }
  }, 200);

  beginPlayStartFlow();
}

function getRabProfile(lessonNumber: number): {
  convertMode: ConvertMode;
  backspaceMode: BackspaceMode;
  requireBackspace: boolean;
} {
  if (lessonNumber <= 4) {
    return { convertMode: "none", backspaceMode: "once", requireBackspace: false };
  }
  if (lessonNumber === 5) {
    return { convertMode: "space", backspaceMode: "once", requireBackspace: false };
  }
  return { convertMode: "space-enter", backspaceMode: "once", requireBackspace: false };
}

function usesUserSettings(): boolean {
  if (calibrationActive) return false;
  if (activeRabLesson) return false;
  return !isHomeMode(settings.difficulty);
}

function getActiveConvertMode(): ConvertMode {
  if (calibrationActive) return "space";
  if (activeRabLesson) return getRabProfile(activeRabLesson.number).convertMode;
  return usesUserSettings() ? settings.convertMode : "none";
}

function getActiveBackspaceMode(): BackspaceMode {
  if (calibrationActive) return "once";
  if (activeRabLesson) return getRabProfile(activeRabLesson.number).backspaceMode;
  return usesUserSettings() ? settings.backspaceMode : "once";
}

function backspaceModeLabel(mode: BackspaceMode): string {
  switch (mode) {
    case "none":
      return "なし";
    case "once":
      return "1回";
    case "all":
      return "回数分";
  }
}

function isBackspaceRequired(): boolean {
  if (calibrationActive) return true;
  if (activeRabLesson) return getRabProfile(activeRabLesson.number).requireBackspace;
  if (!usesUserSettings()) return false;
  return settings.backspaceMode !== "none";
}

function maxConvertSkipLabel(skip: GameSettings["maxConvertSkip"]): string {
  if (skip >= 99) return "無制限";
  if (skip === 0) return "毎回";
  return `${skip}文節`;
}

function getActiveMaxConvertSkip(): number {
  if (calibrationActive) return 99;
  if (activeRabLesson) return 99;
  return usesUserSettings() ? settings.maxConvertSkip : 99;
}

function markPhraseShown() {
  phraseShownAt = performance.now();
  phraseFirstKeyRecorded = false;
}

function recordPhraseFirstKeyReaction() {
  if (demoActive || !isTrainerFeatureActive()) return;
  if (phraseFirstKeyRecorded || phraseShownAt <= 0) return;
  phraseFirstKeyRecorded = true;
  const delay = Math.round(performance.now() - phraseShownAt);
  // 80ms未満の誤連打や 5000ms超の離席・中断は外れ値として記録しない
  if (delay >= 80 && delay <= 5000) {
    phraseReactionSamples.push(delay);
  }
}

function computeCleanReactionMs(samples: number[]): number | undefined {
  if (samples.length === 0) return undefined;
  const sorted = [...samples].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  const med =
    sorted.length % 2 === 0 ? (sorted[mid - 1] + sorted[mid]) / 2 : sorted[mid];
  if (sorted.length < 4) {
    return Math.round(med);
  }
  // 中央値から大きく離れた外れ値をさらに除外して平均を算出
  const inliers = sorted.filter((v) => v <= med * 2.4 && v >= med * 0.35);
  const target = inliers.length > 0 ? inliers : sorted;
  return Math.round(target.reduce((sum, v) => sum + v, 0) / target.length);
}

let lastPlayScrollX = 0;
let lastOrigScrollX = 0;

function setupCurrentPhrase() {
  const phrase = queue[phraseIdx];
  session = new ImeSession(phrase.chunks, getActiveConvertMode(), getActiveMaxConvertSkip());
  wrongBuffer = "";
  missCountedAtPos = false;
  feedbackMessage = "";
  lastPlayScrollX = 0;
  lastOrigScrollX = 0;
  markPhraseShown();
}

function advancePhrase() {
  if (timeUpActive) {
    sound.phraseClear();
    avatarOnWordComplete();
    finishGame();
    return;
  }

  stats.phrasesCompleted += 1;
  phraseIdx += 1;
  sound.phraseClear();
  avatarOnWordComplete();

  if (isTimedMode() || isEndlessMode()) {
    appendMorePhrasesIfNeeded();
    setupCurrentPhrase();
    render();
    return;
  }

  if (phraseIdx >= queue.length) {
    finishGame();
    return;
  }

  setupCurrentPhrase();
  checkHalfwayAvatarReaction();
  render();
}

function finishGame() {
  const frozenStats = timeUpFrozenStats;
  const frozenElapsedMs = timeUpFrozenElapsedMs;
  stopCountdown();
  stopAllGaze();
  if (timerId !== null) {
    window.clearInterval(timerId);
    timerId = null;
  }
  if (frozenStats) {
    stats = {
      ...frozenStats,
      elapsedMs: frozenElapsedMs,
      missedCharCounts: { ...frozenStats.missedCharCounts },
      gazePeekedCharCounts: { ...frozenStats.gazePeekedCharCounts },
      gazeKeyboardCharCounts: { ...frozenStats.gazeKeyboardCharCounts },
    };
    elapsedMs = frozenElapsedMs;
  } else {
    stats.elapsedMs = startTime > 0 ? performance.now() - startTime : 0;
    elapsedMs = stats.elapsedMs;
  }
  screen = "result";

  const avgReactionMs = computeCleanReactionMs(phraseReactionSamples);
  phraseReactionSamples = [];

  const gazeRecordFields =
    stats.gazeCheckedKeys >= 5
      ? {
          gazeScreenRate: Math.round((stats.gazeScreenKeys / stats.gazeCheckedKeys) * 100),
          gazeCheckedKeys: stats.gazeCheckedKeys,
          gazePeekedKeys: stats.gazePeekedKeys,
          gazeKeyboardKeys: stats.gazeKeyboardKeys,
          gazePeekedCharCounts: { ...stats.gazePeekedCharCounts },
          gazeKeyboardCharCounts: { ...stats.gazeKeyboardCharCounts },
        }
      : {};

  if (calibrationActive) {
    const { kpm, accuracy } = computeMetrics();
    calibrationRecommendedLevel = recommendLevelFromCalibration(kpm, accuracy);
    const recSpec = getLevelScoringTargets(calibrationRecommendedLevel);
    const { score: recScore } = computeLevelScore(
      kpm,
      accuracy,
      recSpec.targetKpm,
      recSpec.minAccuracy
    );
    sound.finish();
    avatarOnSessionComplete(accuracy, recScore);

    if (isTrainerFeatureActive() && !demoActive && stats.totalKeys > 0) {
      const now = new Date();
      const dateLabel = `${now.getMonth() + 1}/${now.getDate()} ${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}`;
      appendTrainerRecord({
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        timestamp: Date.now(),
        dateLabel,
        modeLabel: `実力計測（推奨 ${levelLabel(calibrationRecommendedLevel)}）`,
        difficulty: "normal",
        level: calibrationRecommendedLevel,
        convertMode: getActiveConvertMode(),
        score: recScore,
        kpm,
        accuracy,
        totalKeys: stats.totalKeys,
        missKeys: stats.missKeys,
        convertMisses: stats.convertMisses,
        enterMisses: stats.enterMisses,
        phrasesCompleted: stats.phrasesCompleted,
        elapsedMs: stats.elapsedMs,
        missedCharCounts: { ...stats.missedCharCounts },
        ...(avgReactionMs !== undefined ? { avgReactionMs } : {}),
        ...gazeRecordFields,
      });
    }

    render();
    return;
  }

  if (activeRabLesson) {
    markRabCleared(activeRabLesson.number);
  }

  const { kpm, accuracy, score, isPerfect } = computeMetrics();
  if (isPerfect || score >= 95) {
    sound.perfect();
  } else {
    sound.finish();
  }
  avatarOnSessionComplete(accuracy, score);
  saveHighScore({
    score,
    kpm,
    accuracy,
    difficulty: settings.difficulty,
    level: usesUserSettings() ? settings.level : undefined,
    convertMode: getActiveConvertMode(),
    questionCount: settings.questionCount,
    date: new Date().toLocaleDateString("ja-JP"),
  });

  if (isTrainerFeatureActive() && !demoActive && stats.totalKeys > 0) {
    const now = new Date();
    const dateLabel = `${now.getMonth() + 1}/${now.getDate()} ${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}`;
    const modeName = activeRabLesson
      ? `基礎練習 ${String(activeRabLesson.number).padStart(2, "0")}`
      : usesUserSettings()
        ? `${difficultyLabel(settings.difficulty)}（${levelLabel(settings.level)}）`
        : difficultyLabel(settings.difficulty);
    appendTrainerRecord({
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      timestamp: Date.now(),
      dateLabel,
      modeLabel: modeName,
      difficulty: settings.difficulty,
      level: usesUserSettings() ? settings.level : undefined,
      convertMode: getActiveConvertMode(),
      score,
      kpm,
      accuracy,
      totalKeys: stats.totalKeys,
      missKeys: stats.missKeys,
      convertMisses: stats.convertMisses,
      enterMisses: stats.enterMisses,
      phrasesCompleted: stats.phrasesCompleted,
      elapsedMs: stats.elapsedMs,
      missedCharCounts: { ...stats.missedCharCounts },
      ...(avgReactionMs !== undefined ? { avgReactionMs } : {}),
      ...gazeRecordFields,
    });
  }

  render();
}

function getScoringTargets(): { targetKpm: number; minAccuracy: number } {
  if (calibrationActive) return { targetKpm: 140, minAccuracy: 90 };
  if (activeRabLesson || isHomeMode(settings.difficulty)) {
    return getLevelScoringTargets(1);
  }
  return getLevelScoringTargets(settings.level);
}

function computeMetrics() {
  const srcStats = timeUpFrozenStats ?? stats;
  const minutes = Math.max(srcStats.elapsedMs / 60000, 1 / 60);
  const kpm = Math.round(srcStats.correctKeys / minutes);
  const accuracy =
    srcStats.totalKeys > 0
      ? Math.round((srcStats.correctKeys / srcStats.totalKeys) * 1000) / 10
      : 100;
  const { targetKpm, minAccuracy } = getScoringTargets();
  const { accuracyScore, speedScore, score } = computeLevelScore(
    kpm,
    accuracy,
    targetKpm,
    minAccuracy
  );
  const isNoMiss =
    srcStats.totalKeys > 0 &&
    srcStats.missKeys === 0 &&
    srcStats.convertMisses === 0 &&
    srcStats.enterMisses === 0;
  const isPerfect = score === 100;
  return {
    kpm,
    accuracy,
    score,
    accuracyScore,
    speedScore,
    targetKpm,
    minAccuracy,
    isNoMiss,
    isPerfect,
  };
}

function avatarModeLabel(mode: AvatarDisplayMode): string {
  switch (mode) {
    case "both":
      return "すべて表示";
    case "no-title":
      return "タイトル非表示";
    case "no-play":
      return "プレイ中非表示";
    case "off":
      return "非表示";
  }
}

function getPreferredAvatarCrop(): "bust" | "full" {
  if (screen === "play") return "bust";
  return window.innerWidth >= 1220 ? "full" : "bust";
}

function resetAvatarSlotInlinePosition(el: HTMLElement | null) {
  if (!el) return;
  el.style.left = "";
  el.style.right = "";
  el.style.top = "";
  el.style.bottom = "";
  el.style.width = "";
  el.style.height = "";
  el.style.transform = "";
}

function positionAvatarsForCurrentScreen() {
  const stage = document.getElementById("avatar-stage");
  const leftSlot = document.getElementById("avatar-slot-left");
  const rightSlot = document.getElementById("avatar-slot-right");
  if (!stage || !leftSlot || !rightSlot) return;

  if (settings.avatarMode === "off") {
    resetAvatarSlotInlinePosition(leftSlot);
    resetAvatarSlotInlinePosition(rightSlot);
    stage.classList.remove("avatar-stage-no-space");
    return;
  }

  // 1) プレイ画面：キーボードボックスの内側コーナーへバストアップ配置
  if (screen === "play") {
    stage.classList.remove("avatar-stage-no-space");
    if (settings.avatarMode === "no-play") {
      resetAvatarSlotInlinePosition(leftSlot);
      resetAvatarSlotInlinePosition(rightSlot);
      return;
    }
    const kb = app.querySelector<HTMLElement>(".keyboard");
    if (!kb) return;
    const rect = kb.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;

    const h = Math.round(Math.max(88, Math.min(rect.height * 0.86, 175)));
    const w = Math.round(h * 0.82);
    const top = Math.round(rect.bottom - h - 4);
    const padX = Math.round(Math.max(4, rect.width * 0.01));

    leftSlot.style.left = `${Math.round(rect.left + padX)}px`;
    leftSlot.style.right = "auto";
    leftSlot.style.top = `${top}px`;
    leftSlot.style.bottom = "auto";
    leftSlot.style.width = `${w}px`;
    leftSlot.style.height = `${h}px`;
    leftSlot.style.transform = "none";

    rightSlot.style.left = `${Math.round(rect.right - w - padX)}px`;
    rightSlot.style.right = "auto";
    rightSlot.style.top = `${top}px`;
    rightSlot.style.bottom = "auto";
    rightSlot.style.width = `${w}px`;
    rightSlot.style.height = `${h}px`;
    rightSlot.style.transform = "none";
    return;
  }

  // 2) タイトル画面・リザルト画面など：中央カード（.card）の外側余白に被らないよう自動配置
  const card = app.querySelector<HTMLElement>(".card");
  if (!card) return;
  const cardRect = card.getBoundingClientRect();
  const leftMargin = Math.floor(cardRect.left) - 10;
  const rightMargin = Math.floor(window.innerWidth - cardRect.right) - 10;

  if (screen === "title") {
    // 左側余白に男性（左・奥・少し背が高め）と女性（右・手前）を離して配置
    if (leftMargin < 120) {
      stage.classList.add("avatar-stage-no-space");
      return;
    }
    stage.classList.remove("avatar-stage-no-space");

    const crop = getPreferredAvatarCrop();
    const aspect = crop === "full" ? 1.58 : 1.2;
    // 2人の合計幅 = 1人幅 * (1 + spacingRatio) が leftMargin に収まるように算出
    const spacingRatio = 0.68; // ほどよく離して2人の顔がしっかり見える間隔
    const maxWByMargin = Math.floor(leftMargin / (1 + spacingRatio));
    const maxWByHeight = Math.floor((window.innerHeight * 0.56) / aspect);
    const w = Math.max(76, Math.min(maxWByMargin, maxWByHeight, 210));
    const h = Math.round(w * aspect);
    const gapX = Math.round(w * spacingRatio);
    const totalDuoW = w + gapX;
    const baseLeft = Math.max(4, Math.floor((leftMargin - totalDuoW) / 2));
    const bottomPx = 8;

    // 男性（奥側・左・少し背が高め）
    rightSlot.style.left = `${baseLeft}px`;
    rightSlot.style.right = "auto";
    rightSlot.style.top = "auto";
    rightSlot.style.bottom = `${bottomPx}px`;
    rightSlot.style.width = `${w}px`;
    rightSlot.style.height = `${h}px`;
    rightSlot.style.transform = "scale(1.08)";
    rightSlot.style.transformOrigin = "bottom center";

    // 女性（手前・右隣に少し離す）
    leftSlot.style.left = `${baseLeft + gapX}px`;
    leftSlot.style.right = "auto";
    leftSlot.style.top = "auto";
    leftSlot.style.bottom = `${bottomPx}px`;
    leftSlot.style.width = `${w}px`;
    leftSlot.style.height = `${h}px`;
    leftSlot.style.transform = "none";
    return;
  }

  // リザルト画面等：左右それぞれの余白に1体ずつ、カードに被らないよう配置
  const sideMargin = Math.min(leftMargin, rightMargin);
  if (sideMargin < 92) {
    stage.classList.add("avatar-stage-no-space");
    return;
  }
  stage.classList.remove("avatar-stage-no-space");

  const crop = getPreferredAvatarCrop();
  const aspect = crop === "full" ? 1.6 : 1.22;
  const maxWByHeight = Math.floor((window.innerHeight * 0.58) / aspect);
  const w = Math.max(84, Math.min(sideMargin - 6, maxWByHeight, 220));
  const h = Math.round(w * aspect);
  const leftX = Math.max(4, Math.floor((leftMargin - w) / 2));
  const rightX = Math.max(4, Math.floor((rightMargin - w) / 2));
  const bottomPx = 8;

  leftSlot.style.left = `${leftX}px`;
  leftSlot.style.right = "auto";
  leftSlot.style.top = "auto";
  leftSlot.style.bottom = `${bottomPx}px`;
  leftSlot.style.width = `${w}px`;
  leftSlot.style.height = `${h}px`;
  leftSlot.style.transform = "none";

  rightSlot.style.left = "auto";
  rightSlot.style.right = `${rightX}px`;
  rightSlot.style.top = "auto";
  rightSlot.style.bottom = `${bottomPx}px`;
  rightSlot.style.width = `${w}px`;
  rightSlot.style.height = `${h}px`;
  rightSlot.style.transform = "none";
}

function syncAvatarStage() {
  const stage = document.getElementById("avatar-stage");
  const leftSlot = document.getElementById("avatar-slot-left");
  const rightSlot = document.getElementById("avatar-slot-right");
  if (!stage || !leftSlot || !rightSlot) return;

  const enabled = settings.avatarMode !== "off";
  const crop = getPreferredAvatarCrop();

  stage.classList.toggle("avatar-stage-hidden", !enabled);
  leftSlot.classList.toggle("avatar-slot-hidden", !enabled);
  rightSlot.classList.toggle("avatar-slot-hidden", !enabled);

  if (enabled && !leftAvatar) {
    leftAvatar = new FemaleAvatar({
      container: leftSlot,
      assetBasePath: "/avatar",
      cropMode: crop,
      trackMouse: true,
      flipX: true,
    });
  } else if (!enabled && leftAvatar) {
    leftAvatar.destroy();
    leftAvatar = null;
  } else if (leftAvatar) {
    leftAvatar.setCropMode(crop);
  }

  if (enabled && !rightAvatar) {
    rightAvatar = new MaleAvatar({
      container: rightSlot,
      assetBasePath: "/avatar-2",
      cropMode: crop,
      trackMouse: true,
      flipX: false,
    });
  } else if (!enabled && rightAvatar) {
    rightAvatar.destroy();
    rightAvatar = null;
  } else if (rightAvatar) {
    rightAvatar.setCropMode(crop);
  }

  syncAvatarScreenAppearance();
}

function avatarLookAtNextActiveKey() {
  if (screen !== "play") return;
  if (countdownStep !== null && countdownStep !== "スタート！") return;
  const activeEls = Array.from(
    app.querySelectorAll<HTMLElement>(
      ".keyboard .kb-key.active, .keyboard .kb-key.active-space, .keyboard .kb-key.active-enter, .keyboard .kb-key.active-bksp"
    )
  );
  if (activeEls.length === 0) return;

  const leftTarget = activeEls[0];
  const rightTarget = activeEls[activeEls.length - 1];

  const lr = leftTarget.getBoundingClientRect();
  if (lr.width > 0 && lr.height > 0) {
    leftAvatar?.lookAtClientPoint(lr.left + lr.width * 0.5, lr.top + lr.height * 0.5);
  }
  const rr = rightTarget.getBoundingClientRect();
  if (rr.width > 0 && rr.height > 0) {
    rightAvatar?.lookAtClientPoint(rr.left + rr.width * 0.5, rr.top + rr.height * 0.5);
  }
}

function syncAvatarScreenAppearance() {
  const stage = document.getElementById("avatar-stage");
  if (!stage) return;
  const isTitleScreen = screen === "title";
  const isPlayScreen = screen === "play";
  const hideForSettings = screen === "settings" || screen === "growth-demo";
  const hideForTrainerDetail = screen === "trainer" && loadTrainerHistory().length > 0;
  const hideForTitle = settings.avatarMode === "no-title" && isTitleScreen;
  const hideForPlay = settings.avatarMode === "no-play";
  const dimmed = screen === "editor" || screen === "trainer";
  stage.classList.toggle("avatar-stage-dimmed", dimmed);
  stage.classList.toggle("avatar-stage-title-duo", isTitleScreen);
  stage.classList.toggle("avatar-stage-play-kb", isPlayScreen);
  stage.classList.toggle(
    "avatar-stage-trainer-hide",
    hideForSettings || hideForTrainerDetail || hideForTitle || hideForPlay
  );

  // プレイ中はバストアップ固定＆マウス追従OFF（押されたキーの位置を見る）
  const crop = getPreferredAvatarCrop();
  leftAvatar?.setCropMode(crop);
  rightAvatar?.setCropMode(crop);
  leftAvatar?.setTrackMouse(!isPlayScreen);
  rightAvatar?.setTrackMouse(!isPlayScreen);

  // タイトル画面では2人とも左側に並ぶため、男性キャラも中央（右）向きに合わせる
  leftAvatar?.setFlipX(true);
  rightAvatar?.setFlipX(isTitleScreen);

  const state = isPlayScreen ? "play" : screen === "result" ? "result" : "title";
  leftAvatar?.setScreenState(state);
  rightAvatar?.setScreenState(state);

  const screenChanged = lastAvatarScreen !== null && lastAvatarScreen !== screen;
  lastAvatarScreen = screen;

  if (screenChanged) {
    if (avatarTransitionRaf1 !== null) cancelAnimationFrame(avatarTransitionRaf1);
    if (avatarTransitionRaf2 !== null) cancelAnimationFrame(avatarTransitionRaf2);
    stage.classList.add("avatar-stage-switching");
  }

  positionAvatarsForCurrentScreen();
  if (screenChanged) {
    avatarTransitionRaf1 = requestAnimationFrame(() => {
      positionAvatarsForCurrentScreen();
      avatarLookAtNextActiveKey();
      avatarTransitionRaf2 = requestAnimationFrame(() => {
        stage.classList.remove("avatar-stage-switching");
      });
    });
  } else {
    requestAnimationFrame(() => {
      positionAvatarsForCurrentScreen();
      avatarLookAtNextActiveKey();
    });
  }
}

function destroySettingsAvatarPreview() {
  settingsPreviewHovering = false;
  if (settingsPreviewAvatar) {
    settingsPreviewAvatar.destroy();
    settingsPreviewAvatar = null;
  }
  document.getElementById("settings-avatar-preview")?.remove();
}

function destroySettingsKeycapPreview() {
  document.getElementById("settings-keycap-preview")?.remove();
}

function buildSettingsKeycapPreviewInnerHtml(): string {
  const useFingerColors = settings.fingerColorKeyboard;
  const miniKey = (ch: string, isHit = false) => {
    const lower = ch.toLowerCase();
    const fingerCls = useFingerColors ? (FINGER_CLASS_BY_KEY[lower] ?? "") : "";
    const isHome = lower === "f" || lower === "j";
    const cls = ["kb-key", fingerCls, isHit ? "active" : "", isHome ? "home-anchor" : ""]
      .filter(Boolean)
      .join(" ");
    return `<span class="${cls}">${ch.toUpperCase()}</span>`;
  };
  const spaceCls = [
    "kb-key",
    "kb-space",
    useFingerColors ? "finger-thumb" : "",
  ]
    .filter(Boolean)
    .join(" ");

  const resolvedStyle = resolveKeycapStyle(settings.keycapStyle);
  const previewLabel =
    settings.keycapStyle === "daily"
      ? `日替わり（${keycapStyleLabel(resolvedStyle)}）`
      : keycapStyleLabel(resolvedStyle);

  return `
    <div class="settings-keycap-preview-head">
      <span>キートップ見本</span>
      <strong>${escapeHtml(previewLabel)}</strong>
    </div>
    <div class="keyboard settings-mini-kb ${useFingerColors ? "keyboard-finger-colored" : ""} kb-style-${resolvedStyle}">
      <div class="kb-row">${["q", "w", "e", "r", "t", "y", "u", "i", "o", "p"].map((c) => miniKey(c)).join("")}</div>
      <div class="kb-row">${["a", "s", "d", "f", "g", "h", "j", "k", "l"].map((c) => miniKey(c, c === "f")).join("")}</div>
      <div class="kb-row">${["z", "x", "c", "v", "b", "n", "m"].map((c) => miniKey(c)).join("")}</div>
      <div class="kb-row"><span class="${spaceCls}">Space</span></div>
    </div>
  `;
}

function showSettingsKeycapPreview() {
  const inOnboardingThemeStep =
    onboardingOpen && !onboardingClassroomFlow && onboardingStep === 2;
  if (screen !== "settings" && !inOnboardingThemeStep) return;
  let container = document.getElementById("settings-keycap-preview");
  if (!container) {
    container = document.createElement("div");
    container.id = "settings-keycap-preview";
    container.className = "settings-keycap-preview";
    container.setAttribute("aria-hidden", "true");
    document.body.appendChild(container);
  }
  container.innerHTML = buildSettingsKeycapPreviewInnerHtml();
}

function showSettingsAvatarPreview() {
  if (screen !== "settings") return;
  if (settingsPreviewHovering && settingsPreviewAvatar) return;
  destroySettingsAvatarPreview();
  settingsPreviewHovering = true;

  const char = settingsPreviewNextChar;
  settingsPreviewNextChar = char === "female" ? "male" : "female";

  const container = document.createElement("div");
  container.id = "settings-avatar-preview";
  container.className = "settings-avatar-preview";
  container.setAttribute("aria-hidden", "true");
  document.body.appendChild(container);

  if (char === "female") {
    settingsPreviewAvatar = new FemaleAvatar({
      container,
      assetBasePath: "/avatar",
      cropMode: "bust",
      trackMouse: true,
      flipX: false,
    });
  } else {
    settingsPreviewAvatar = new MaleAvatar({
      container,
      assetBasePath: "/avatar-2",
      cropMode: "bust",
      trackMouse: true,
      flipX: false,
    });
  }
  settingsPreviewAvatar.setScreenState("title");
  // バイバイを再生し、終了後は自動的に待機モーションへ戻る
  settingsPreviewAvatar.playBye(2200);
}

function destroyTrainerAvatars() {
  if (trainerPraiseHoverTimer !== null) {
    window.clearInterval(trainerPraiseHoverTimer);
    trainerPraiseHoverTimer = null;
  }
  if (trainerAdviceHoverTimer !== null) {
    window.clearInterval(trainerAdviceHoverTimer);
    trainerAdviceHoverTimer = null;
  }
  if (trainerFemaleAvatar) {
    trainerFemaleAvatar.destroy();
    trainerFemaleAvatar = null;
  }
  if (trainerMaleAvatar) {
    trainerMaleAvatar.destroy();
    trainerMaleAvatar = null;
  }
}

function mountTrainerPanelAvatars() {
  destroyTrainerAvatars();
  if (settings.avatarMode === "off") return;

  const praiseSlot = document.getElementById("trainer-praise-avatar");
  const adviceSlot = document.getElementById("trainer-advice-avatar");
  const praisePanel = praiseSlot?.closest<HTMLElement>(".trainer-praise-panel");
  const advicePanel = adviceSlot?.closest<HTMLElement>(".trainer-advice-panel");

  if (praiseSlot) {
    trainerFemaleAvatar = new FemaleAvatar({
      container: praiseSlot,
      assetBasePath: "/avatar",
      cropMode: "bust",
      trackMouse: true,
      flipX: false,
    });
    trainerFemaleAvatar.setScreenState("title");

    if (praisePanel) {
      praisePanel.addEventListener("mouseenter", () => {
        if (screen !== "trainer" || !trainerFemaleAvatar) return;
        trainerFemaleAvatar.playGanbatte(2200);
        if (trainerPraiseHoverTimer !== null) {
          window.clearInterval(trainerPraiseHoverTimer);
        }
        trainerPraiseHoverTimer = window.setInterval(() => {
          if (screen !== "trainer" || !trainerFemaleAvatar) {
            if (trainerPraiseHoverTimer !== null) {
              window.clearInterval(trainerPraiseHoverTimer);
              trainerPraiseHoverTimer = null;
            }
            return;
          }
          trainerFemaleAvatar.playGanbatte(2200);
        }, 30000);
      });
      praisePanel.addEventListener("mouseleave", () => {
        if (trainerPraiseHoverTimer !== null) {
          window.clearInterval(trainerPraiseHoverTimer);
          trainerPraiseHoverTimer = null;
        }
      });
    }
  }

  if (adviceSlot) {
    trainerMaleAvatar = new MaleAvatar({
      container: adviceSlot,
      assetBasePath: "/avatar-2",
      cropMode: "bust",
      trackMouse: true,
      flipX: false,
    });
    trainerMaleAvatar.setScreenState("title");

    if (advicePanel) {
      advicePanel.addEventListener("mouseenter", () => {
        if (screen !== "trainer" || !trainerMaleAvatar) return;
        trainerMaleAvatar.playAdvice(2400);
        if (trainerAdviceHoverTimer !== null) {
          window.clearInterval(trainerAdviceHoverTimer);
        }
        trainerAdviceHoverTimer = window.setInterval(() => {
          if (screen !== "trainer" || !trainerMaleAvatar) {
            if (trainerAdviceHoverTimer !== null) {
              window.clearInterval(trainerAdviceHoverTimer);
              trainerAdviceHoverTimer = null;
            }
            return;
          }
          trainerMaleAvatar.playAdvice(2400);
        }, 30000);
      });
      advicePanel.addEventListener("mouseleave", () => {
        if (trainerAdviceHoverTimer !== null) {
          window.clearInterval(trainerAdviceHoverTimer);
          trainerAdviceHoverTimer = null;
        }
      });
    }
  }
}

function stopAvatarIdleMotion() {
  if (avatarIdleMotionTimer !== null) {
    window.clearTimeout(avatarIdleMotionTimer);
    avatarIdleMotionTimer = null;
  }
  if (avatarIdleSubTimer !== null) {
    window.clearTimeout(avatarIdleSubTimer);
    avatarIdleSubTimer = null;
  }
}

function triggerFemaleIdleMotion() {
  if (!leftAvatar) return;
  const r = Math.random();
  if (r < 0.55) leftAvatar.playGanbatte(1800);
  else leftAvatar.setExpression("happy", 2400);
}

function triggerMaleIdleMotion() {
  if (!rightAvatar) return;
  // 耳デカ手品は 0.1% の超レアモーション
  if (Math.random() < 0.001) {
    rightAvatar.playBigEar(2400);
    return;
  }
  const r = Math.random();
  if (r < 0.45) rightAvatar.playGanbatte(1800);
  else if (r < 0.8) rightAvatar.playAdvice(2200);
  else rightAvatar.setExpression("happy", 2400);
}

function startAvatarIdleMotion() {
  stopAvatarIdleMotion();

  const scheduleNext = () => {
    const delayMs = 8000 + Math.floor(Math.random() * 9000); // 8〜17秒のランダム間隔
    avatarIdleMotionTimer = window.setTimeout(() => {
      if (
        !exitingApp &&
        screen === "title" &&
        !demoActive &&
        settings.avatarMode !== "off" &&
        settings.avatarMode !== "no-title"
      ) {
        if (leftAvatar && rightAvatar) {
          // 0.1% の超レア枠で男性の耳デカ手品が発生
          if (Math.random() < 0.001) {
            rightAvatar.playBigEar(2400);
          } else {
            const pattern = Math.random();
            if (pattern < 0.25) {
              // 息ぴったり同期モーション
              if (Math.random() < 0.65) {
                leftAvatar.playGanbatte(1800);
                rightAvatar.playGanbatte(1800);
              } else {
                leftAvatar.setExpression("happy", 2400);
                rightAvatar.setExpression("happy", 2400);
              }
            } else if (pattern < 0.6) {
              // 少しタイミングをずらして2人が動く（250〜650ms差）
              const femaleFirst = Math.random() < 0.5;
              const staggerMs = 250 + Math.floor(Math.random() * 400);
              const sameMotion = Math.random() < 0.6;
              if (sameMotion) {
                const useGanbatte = Math.random() < 0.65;
                const first = femaleFirst ? leftAvatar : rightAvatar;
                const second = femaleFirst ? rightAvatar : leftAvatar;
                if (useGanbatte) first.playGanbatte(1800);
                else first.setExpression("happy", 2400);
                avatarIdleSubTimer = window.setTimeout(() => {
                  if (exitingApp || screen !== "title" || demoActive) return;
                  if (useGanbatte) second.playGanbatte(1800);
                  else second.setExpression("happy", 2400);
                }, staggerMs);
              } else {
                if (femaleFirst) {
                  triggerFemaleIdleMotion();
                  avatarIdleSubTimer = window.setTimeout(() => {
                    if (!exitingApp && screen === "title" && !demoActive) triggerMaleIdleMotion();
                  }, staggerMs);
                } else {
                  triggerMaleIdleMotion();
                  avatarIdleSubTimer = window.setTimeout(() => {
                    if (!exitingApp && screen === "title" && !demoActive) triggerFemaleIdleMotion();
                  }, staggerMs);
                }
              }
            } else {
              // 片方だけ気ままに動く
              if (Math.random() < 0.5) triggerFemaleIdleMotion();
              else triggerMaleIdleMotion();
            }
          }
        } else if (leftAvatar) {
          triggerFemaleIdleMotion();
        } else if (rightAvatar) {
          triggerMaleIdleMotion();
        }
      }
      scheduleNext();
    }, delayMs);
  };

  scheduleNext();
}

function clearAvatarLightPassTimers() {
  for (const id of avatarLightPassTimers) {
    window.clearTimeout(id);
  }
  avatarLightPassTimers = [];
}

function computeLightPassDelayMs(): number {
  // 送り手側で光が親指から吹き飛ばされ、自分の枠を抜けるまでの時間（約 2.15 秒）
  const exitMs = 2150;
  const leftSlot = document.getElementById("avatar-slot-left");
  const rightSlot = document.getElementById("avatar-slot-right");
  if (!leftSlot || !rightSlot) {
    return exitMs + 900;
  }
  const lr = leftSlot.getBoundingClientRect();
  const rr = rightSlot.getBoundingClientRect();
  // 左右スロット間の実際の空き距離（px）
  const gapPx = Math.max(0, Math.min(Math.abs(rr.left - lr.right), Math.abs(lr.left - rr.right)));
  // 光の飛行速度（約 480 px/s）から画面横断時間を算出
  const flightMs = Math.max(450, Math.min(1800, Math.round((gapPx / 480) * 1000)));
  return exitMs + flightMs;
}

function avatarPlayLightPass(direction: "left-to-right" | "right-to-left") {
  clearAvatarLightPassTimers();
  const delayMs = computeLightPassDelayMs();
  if (direction === "left-to-right") {
    if (leftAvatar && rightAvatar) {
      leftAvatar.playThumbsUpBlow();
      avatarLightPassTimers.push(
        window.setTimeout(() => {
          rightAvatar?.playReceiveLight();
        }, delayMs)
      );
    } else {
      leftAvatar?.playThumbsUpBlow();
      rightAvatar?.playSendLight();
    }
  } else {
    if (rightAvatar && leftAvatar) {
      rightAvatar.playSendLight();
      avatarLightPassTimers.push(
        window.setTimeout(() => {
          leftAvatar?.playReceiveLight();
        }, delayMs)
      );
    } else {
      rightAvatar?.playSendLight();
      leftAvatar?.playThumbsUpBlow();
    }
  }
}

function avatarPlayLightRally() {
  clearAvatarLightPassTimers();
  if (leftAvatar && rightAvatar) {
    const delayMs = computeLightPassDelayMs();
    const returnStartMs = delayMs + 2500;
    // 1. 女性（左）→ 男性（右）へ光を飛ばして受け取る
    leftAvatar.playThumbsUpBlow();
    avatarLightPassTimers.push(
      window.setTimeout(() => {
        if (screen !== "play") return;
        rightAvatar?.playReceiveLight();
      }, delayMs)
    );
    // 2. 受け取り完了後、男性（右）→ 女性（左）へ光を飛ばし返して受け取る
    avatarLightPassTimers.push(
      window.setTimeout(() => {
        if (screen !== "play") return;
        rightAvatar?.playSendLight();
      }, returnStartMs)
    );
    avatarLightPassTimers.push(
      window.setTimeout(() => {
        if (screen !== "play") return;
        leftAvatar?.playReceiveLight();
      }, returnStartMs + delayMs)
    );
  } else {
    leftAvatar?.playThumbsUpBlow();
    rightAvatar?.playSendLight();
  }
}

function avatarOnKeyHit() {
  avatarCombo += 1;
  leftAvatar?.onKeyHit(avatarCombo);
  rightAvatar?.onKeyHit(avatarCombo);
}

function avatarOnKeyMiss() {
  avatarCombo = 0;
  leftAvatar?.onKeyMiss();
  rightAvatar?.onKeyMiss();
}

function avatarOnWordComplete() {
  leftAvatar?.onWordComplete();
  rightAvatar?.onWordComplete();
}

function avatarOnCountdownStart() {
  avatarCombo = 0;
  leftAvatar?.playGanbatte(1600);
  rightAvatar?.playGanbatte(1600);
}

function avatarOnSessionComplete(accuracy: number, score: number) {
  leftAvatar?.onSessionComplete(accuracy);
  rightAvatar?.onSessionComplete(accuracy);
  if (score >= 95 && leftAvatar && rightAvatar) {
    window.setTimeout(() => {
      if (screen === "result") {
        avatarPlayLightPass("right-to-left");
      }
    }, 900);
  }
}

function checkHalfwayAvatarReaction() {
  if (halfwayTriggered || demoActive || screen !== "play") return;
  if (settings.avatarMode === "off") return;

  let reached = false;
  if (isTimedMode()) {
    const halfMs = getActiveTimeLimitMs() / 2;
    reached = startTime > 0 && elapsedMs >= halfMs;
  } else if (!activeRabLesson && isHomeMode(settings.difficulty)) {
    reached = homeLetters.length > 1 && homeIdx >= Math.ceil(homeLetters.length / 2);
  } else if (!isEndlessMode()) {
    reached = queue.length > 1 && phraseIdx >= Math.ceil(queue.length / 2);
  }

  if (!reached) return;
  halfwayTriggered = true;

  const { score, isPerfect } = computeMetrics();
  if (isPerfect) {
    avatarPlayLightRally();
  } else if (score >= 85) {
    avatarPlayLightPass(Math.random() < 0.5 ? "left-to-right" : "right-to-left");
  } else {
    leftAvatar?.playGanbatte(1800);
    rightAvatar?.playGanbatte(1800);
  }
}

function triggerFlash(kind: "miss" | "convert" | "f7" | "f10") {
  if (kind === "miss") {
    avatarOnKeyMiss();
  }
  stageFlash = kind === "f7" || kind === "f10" ? "convert" : kind;
  const stageEl = document.querySelector(".stage");
  if (stageEl) {
    stageEl.classList.remove("flash-miss", "flash-convert", "flash-f7", "flash-f10");
    void (stageEl as HTMLElement).offsetWidth;
    const isSpecial = kind === "f7" || kind === "f10";
    const cls =
      kind === "miss"
        ? "flash-miss"
        : kind === "f7"
          ? "flash-f7"
          : kind === "f10"
            ? "flash-f10"
            : "flash-convert";
    stageEl.classList.add(cls);

    if (isSpecial) {
      const burst = document.createElement("div");
      burst.className = kind === "f10" ? "f7-burst f10-burst" : "f7-burst";
      burst.textContent =
        kind === "f10" ? "✨ F10 半角英数変換！ ✨" : "✨ F7 カタカナ変換！ ✨";
      stageEl.appendChild(burst);
      window.setTimeout(() => burst.remove(), 950);
    }

    if (stageFlashTimer !== null) {
      window.clearTimeout(stageFlashTimer);
    }
    stageFlashTimer = window.setTimeout(() => {
      stageFlash = "";
      stageFlashTimer = null;
      const currentStage = document.querySelector(".stage");
      currentStage?.classList.remove("flash-miss", "flash-convert", "flash-f7", "flash-f10");
    }, isSpecial ? 850 : 180);
  }
}

let fullscreenActive = false;
let updateStatus = "";
let checkingUpdate = false;
let availableUpdateVersion: string | null = null;
const DISMISSED_UPDATE_VERSION_KEY = "romaji_typing_dismissed_update_version_v1";

function loadDismissedUpdateVersion(): string | null {
  try {
    return localStorage.getItem(DISMISSED_UPDATE_VERSION_KEY);
  } catch {
    return null;
  }
}

function saveDismissedUpdateVersion(version: string) {
  try {
    localStorage.setItem(DISMISSED_UPDATE_VERSION_KEY, version);
  } catch {
    // ignore
  }
}

function clearDismissedUpdateVersion() {
  try {
    localStorage.removeItem(DISMISSED_UPDATE_VERSION_KEY);
  } catch {
    // ignore
  }
}

async function exitApp() {
  if (exitingApp) return;
  exitingApp = true;
  stopAllGaze();
  stopGrowthDemoTimers();
  stopAvatarIdleMotion();
  clearAvatarLightPassTimers();

  const stage = document.getElementById("avatar-stage");
  const avatarVisibleNow =
    settings.avatarMode !== "off" &&
    settings.avatarMode !== "no-play" &&
    !(settings.avatarMode === "no-title" && screen === "title") &&
    !stage?.classList.contains("avatar-stage-no-space") &&
    Boolean(leftAvatar || rightAvatar);

  if (avatarVisibleNow) {
    // バイバイを長めに再生し、待機モーションへ戻る前にそのままウィンドウを閉じる
    leftAvatar?.playBye(2600);
    rightAvatar?.playBye(2600);
    await new Promise<void>((resolve) => window.setTimeout(resolve, 1250));
  }

  try {
    await exit(0);
  } catch {
    window.close();
  }
}

async function checkForAppUpdate(manual: boolean) {
  if (checkingUpdate) return;
  checkingUpdate = true;
  if (manual) {
    updateStatus = "更新を確認中...";
    if (screen === "settings") render();
  }

  try {
    const update = await check();
    if (!update) {
      availableUpdateVersion = null;
      clearDismissedUpdateVersion();
      if (manual) {
        updateStatus = `最新バージョンです（v${pkg.version}）`;
        if (screen === "settings") render();
      } else if (screen === "title") {
        render();
      }
      return;
    }

    availableUpdateVersion = update.version;
    updateStatus = `v${update.version} の更新が利用可能です`;

    // 自動チェック時、すでに一度「更新しない」で閉じたバージョンならダイアログを出さず歯車バッジのみ表示
    if (!manual && loadDismissedUpdateVersion() === update.version) {
      if (screen === "title" || screen === "settings") render();
      return;
    }

    const ok = window.confirm(
      `新しいバージョン v${update.version} が見つかりました。\n今すぐダウンロードして更新しますか？`
    );
    if (!ok) {
      saveDismissedUpdateVersion(update.version);
      if (screen === "title" || screen === "settings") render();
      return;
    }

    clearDismissedUpdateVersion();
    updateStatus = `v${update.version} をダウンロード中...`;
    if (screen === "settings") render();
    await update.downloadAndInstall();
    await relaunch();
  } catch {
    if (manual) {
      updateStatus = "更新確認に失敗しました（ネットワーク接続を確認してください）";
      if (screen === "settings") render();
    }
  } finally {
    checkingUpdate = false;
  }
}

async function toggleFullscreen(forceState?: boolean) {
  try {
    const win = getCurrentWindow();
    const current = await win.isFullscreen();
    const next = typeof forceState === "boolean" ? forceState : !current;
    await win.setFullscreen(next);
    fullscreenActive = next;
  } catch {
    // ブラウザ実行時のフォールバック
    if (document.fullscreenElement) {
      await document.exitFullscreen().catch(() => {});
      fullscreenActive = false;
    } else if (forceState !== false) {
      await document.documentElement.requestFullscreen().catch(() => {});
      fullscreenActive = true;
    }
  }
  const cb = document.querySelector<HTMLInputElement>("#toggle-fullscreen");
  if (cb) cb.checked = fullscreenActive;
}

function stopDemoTimers() {
  if (demoStepTimer !== null) {
    window.clearTimeout(demoStepTimer);
    demoStepTimer = null;
  }
}

function clearIdleTimer() {
  if (idleTimer !== null) {
    window.clearTimeout(idleTimer);
    idleTimer = null;
  }
}

function resetIdleTimer() {
  clearIdleTimer();
  if (screen === "title" && settings.demoEnabled && !demoActive && !onboardingOpen) {
    idleTimer = window.setTimeout(() => {
      if (screen === "title" && settings.demoEnabled && !demoActive && !onboardingOpen) {
        startDemo();
      }
    }, settings.demoIdleMinutes * 60 * 1000);
  }
}

function pickTypoChar(expected: string): string {
  const lower = expected.toLowerCase();
  const sides = QWERTY_SIDE_NEIGHBORS[lower];
  const slips = QWERTY_COMMON_SLIPS[lower];
  // 約 75% は左右の隣キー、約 25% は Z↔D などのよくある押し間違いパターン
  if (slips && slips.length > 0 && (!sides || Math.random() < 0.25)) {
    return slips[Math.floor(Math.random() * slips.length)];
  }
  if (sides && sides.length > 0) {
    return sides[Math.floor(Math.random() * sides.length)];
  }
  const fallback = "asdfghjkl".replace(lower, "");
  return fallback[Math.floor(Math.random() * fallback.length)] || "x";
}

function advanceDemoPhrase() {
  stats.phrasesCompleted += 1;
  phraseIdx += 1;
  sound.phraseClear();
  avatarOnWordComplete();
  const pool = getPoolForDifficulty("word");
  if (phraseIdx >= queue.length - 1 && pool.length > 0) {
    queue.push(...shuffle(pool));
  }
  setupCurrentPhrase();
  checkHalfwayAvatarReaction();
  render();
}

function scheduleDemoStep(delayMs: number) {
  stopDemoTimers();
  if (!demoActive || screen !== "play") return;
  demoStepTimer = window.setTimeout(() => {
    stepDemo();
  }, Math.max(30, Math.round(delayMs)));
}

function getTrainerDemoProfile(): {
  hasData: boolean;
  kpm: number;
  missRatePct: number;
  missedTotals: Record<string, number>;
  maxMissedCount: number;
  reactionMs: number | null;
} {
  const history = loadTrainerHistory();
  if (history.length === 0) {
    return {
      hasData: false,
      kpm: 80,
      missRatePct:
        settings.demoTypoRate === "random" ? demoRuntimeTypoRate : settings.demoTypoRate,
      missedTotals: {},
      maxMissedCount: 0,
      reactionMs: null,
    };
  }
  const analysis = analyzeTrainerHistory(history);
  const totalMisses = history.reduce((sum, r) => sum + r.missKeys, 0);
  const totalKeys = Math.max(1, analysis.totalKeys);
  const missRatePct = Math.min(25, Math.round((totalMisses / totalKeys) * 1000) / 10);
  const maxMissedCount = Object.values(analysis.missedTotals).reduce(
    (max, c) => (c > max ? c : max),
    0
  );
  const reactionList = history
    .map((r) => r.avgReactionMs)
    .filter((v): v is number => typeof v === "number" && v >= 80 && v <= 5000);
  const reactionMs = computeCleanReactionMs(reactionList) ?? null;
  return {
    hasData: true,
    kpm: Math.max(20, analysis.avgKpm),
    missRatePct,
    missedTotals: analysis.missedTotals,
    maxMissedCount,
    reactionMs,
  };
}

function getEffectiveDemoKpm(): number {
  if (settings.demoSpeed === "trainer" && settings.personalTrainerEnabled) {
    return getTrainerDemoProfile().kpm;
  }
  if (settings.demoSpeed === "random") {
    return DEMO_SPEED_PRESETS[demoRuntimeSpeedTier].kpm;
  }
  const tier: DemoSpeedTier = settings.demoSpeed === "trainer" ? 3 : settings.demoSpeed;
  return DEMO_SPEED_PRESETS[tier].kpm;
}

function getEffectiveDemoTypoRate(expectedChar?: string): number {
  if (settings.demoSpeed === "trainer" && settings.personalTrainerEnabled) {
    const prof = getTrainerDemoProfile();
    const baseRate = prof.missRatePct;
    if (!expectedChar || !prof.hasData || prof.maxMissedCount <= 0 || baseRate <= 0) {
      return baseRate;
    }
    const key = expectedChar.toLowerCase();
    const missCount = prof.missedTotals[key] ?? 0;
    if (missCount <= 0) {
      // これまでミスしていない得意キーは平均よりかなりミスしにくくする
      return Math.max(0.2, baseRate * 0.45);
    }
    // ミスが多い苦手キーほど高確率でタイポする（最苦手キーは平均の約3.2倍、上限45%）
    const ratio = missCount / prof.maxMissedCount;
    return Math.min(45, baseRate * (1.0 + ratio * 2.2));
  }
  if (settings.demoTypoRate === "random") {
    return demoRuntimeTypoRate;
  }
  return settings.demoTypoRate;
}

function kpmToSpeedTier(kpm: number): 1 | 2 | 3 | 4 | 5 {
  if (kpm <= 70) return 1;
  if (kpm <= 140) return 2;
  if (kpm <= 235) return 3;
  if (kpm <= 280) return 4;
  return 5;
}

function demoKeyDelay(tier: 1 | 2 | 3 | 4 | 5, base: number): number {
  // 速度が低いほど打鍵間隔のばらつきを大きくしつつ、平均が 1.0 倍になるよう調整
  const ranges: Record<1 | 2 | 3 | 4 | 5, [number, number]> = {
    1: [0.72, 1.28],
    2: [0.78, 1.22],
    3: [0.84, 1.16],
    4: [0.88, 1.12],
    5: [0.92, 1.08],
  };
  const [minMul, maxMul] = ranges[tier] ?? [0.84, 1.16];
  let delay = base * (minMul + Math.random() * (maxMul - minMul));
  // 低速時はときどきキーを探すような小さな間を入れる
  if (tier === 1 && Math.random() < 0.08) {
    delay += base * (0.18 + Math.random() * 0.2);
  }
  return delay;
}

function getKpmRankTitle(kpm: number): string {
  for (let i = DEMO_SPEED_TIERS.length - 1; i >= 0; i--) {
    const preset = DEMO_SPEED_PRESETS[DEMO_SPEED_TIERS[i]];
    if (kpm >= preset.kpm) return preset.label;
  }
  return DEMO_SPEED_PRESETS[1].label;
}

function demoSpeedLabel(speed: GameSettings["demoSpeed"]): string {
  if (speed === "trainer") {
    return "あなたの実力";
  }
  if (speed === "random") {
    return "ランダム";
  }
  return DEMO_SPEED_PRESETS[speed].label;
}

function getActiveDemoSpeedTitle(): string {
  if (settings.demoSpeed === "trainer" && settings.personalTrainerEnabled) {
    return "あなたの実力";
  }
  if (settings.demoSpeed === "random") {
    return DEMO_SPEED_PRESETS[demoRuntimeSpeedTier].label;
  }
  const tier: DemoSpeedTier = settings.demoSpeed === "trainer" ? 3 : settings.demoSpeed;
  return DEMO_SPEED_PRESETS[tier].label;
}

function demoTypoRateLabel(rate: DemoTypoRate): string {
  if (rate === "random") return "ランダム";
  return `${rate}%`;
}

function rollDemoExtraMisses(tier: 1 | 2 | 3 | 4 | 5): number {
  // 2回目以降の連続ミスでは追加誤入力をせず 1 文字だけにする
  if (demoConsecutiveMissCount >= 2) return 0;
  switch (tier) {
    case 1:
      return Math.random() < 0.2 ? 1 : 0;
    case 2:
      return Math.random() < 0.45 ? 1 : 0;
    case 3:
      return Math.random() < 0.7 ? 1 : 0;
    case 4:
      return Math.random() < 0.85 ? 1 : 0;
    case 5:
      return 1;
  }
}

function stepDemo() {
  if (!demoActive || screen !== "play" || !session) return;
  const kpm = getEffectiveDemoKpm();
  const tier = kpmToSpeedTier(kpm);
  // 単語間の休止を含めた実測値が設定 KPM に近づくよう基本間隔を調整
  const base = Math.max(60, Math.round((60000 / kpm) * 0.88));
  const trainerReactionMs =
    settings.demoSpeed === "trainer" && settings.personalTrainerEnabled
      ? getTrainerDemoProfile().reactionMs
      : null;
  const phrasePause =
    trainerReactionMs !== null
      ? Math.max(180, Math.min(2200, Math.round(trainerReactionMs * (0.82 + Math.random() * 0.36))))
      : Math.max(200, Math.min(460, Math.round(base * 1.55)));
  const jitter = () => demoKeyDelay(tier, base);

  // 1) 誤入力バッファがある場合
  if (wrongBuffer.length > 0) {
    // ミス時BSが「回数分」かつ勢いでオーバーランが残っている場合は、本来次に打つはずだった正しい文字を勢いで入力する
    if (demoExtraMissRemaining > 0 && demoOverrunChars.length > 0 && getActiveBackspaceMode() === "all") {
      const overrunChar = demoOverrunChars[0];
      demoOverrunChars = demoOverrunChars.slice(1);
      wrongBuffer += overrunChar;
      demoExtraMissRemaining -= 1;
      sound.miss();
      feedbackMessage = "誤入力があります。Backspace で消してから続けてください";
      render();
      triggerFlash("miss");
      if (demoExtraMissRemaining > 0 && demoOverrunChars.length > 0) {
        // 勢いで打ち続けてしまうテンポ
        scheduleDemoStep(base * (0.75 + Math.random() * 0.3));
      } else {
        // 連続ミスに気づいて一拍置いてから Backspace 修正へ
        scheduleDemoStep(Math.max(400, base * 2.4) + Math.random() * 200);
      }
      return;
    }

    if (getActiveBackspaceMode() === "once") {
      wrongBuffer = "";
    } else {
      wrongBuffer = wrongBuffer.slice(0, -1);
    }
    sound.keyTap();
    feedbackMessage =
      wrongBuffer.length > 0
        ? `あと ${wrongBuffer.length} 回 Backspace で消してください`
        : "";
    render();
    scheduleDemoStep(Math.max(75, base * 0.85));
    return;
  }

  // 2) 変換可能なら Space で変換
  const activeMode = getActiveConvertMode();
  if (activeMode !== "none" && session.canConvertNow()) {
    session.convertBuffer();
    stats.totalKeys += 1;
    stats.correctKeys += 1;
    stats.convertCount += 1;
    sound.convert();
    if (session.isPhraseComplete) {
      advanceDemoPhrase();
      scheduleDemoStep(phrasePause);
      return;
    }
    feedbackMessage = activeMode === "space-enter" ? "変換完了！ Enter で確定" : "";
    render();
    triggerFlash("convert");
    scheduleDemoStep(base * 1.3);
    return;
  }

  // 3) Enter 確定が必要なら Enter
  if (activeMode === "space-enter" && session.canCommitNow()) {
    session.commitBuffer();
    stats.totalKeys += 1;
    stats.correctKeys += 1;
    sound.confirm();
    if (session.isPhraseComplete) {
      advanceDemoPhrase();
      scheduleDemoStep(phrasePause);
      return;
    }
    feedbackMessage = "";
    render();
    scheduleDemoStep(base * 1.2);
    return;
  }

  // 4) 次の1文字を入力（設定された確率・苦手キー傾向でタイポを発生させる）
  const nextChar = session.getNextExpectedChar();
  if (!nextChar) return;

  const typoRate = getEffectiveDemoTypoRate(nextChar);
  const shouldTypo = typoRate > 0 && Math.random() * 100 < typoRate;

  if (shouldTypo) {
    const wrongChar = pickTypoChar(nextChar);
    demoConsecutiveMissCount += 1;
    stats.totalKeys += 1;
    stats.missKeys += 1;
    stats.missedCharCounts[nextChar] = (stats.missedCharCounts[nextChar] ?? 0) + 1;
    if (isBackspaceRequired()) {
      wrongBuffer = wrongChar;
      feedbackMessage = "Backspace で誤入力を消してから続けてください";
      if (getActiveBackspaceMode() === "all") {
        demoOverrunChars = session.getRemainingRomaji().slice(1);
        demoExtraMissRemaining =
          demoOverrunChars.length > 0 ? rollDemoExtraMisses(tier) : 0;
      } else {
        demoOverrunChars = "";
        demoExtraMissRemaining = 0;
      }
    } else {
      demoOverrunChars = "";
      demoExtraMissRemaining = 0;
    }
    sound.miss();
    render();
    triggerFlash("miss");
    if (demoExtraMissRemaining > 0 && demoOverrunChars.length > 0) {
      // 高速入力の勢いで次の誤打鍵が続く
      scheduleDemoStep(base * (0.75 + Math.random() * 0.3));
    } else {
      // タイポ後は「あっ」と気づいてから修正するまでの自然な間を空ける
      scheduleDemoStep(Math.max(400, base * 2.4) + Math.random() * 200);
    }
    return;
  }

  session.inputChar(nextChar);
  demoConsecutiveMissCount = 0;
  stats.totalKeys += 1;
  stats.correctKeys += 1;
  missCountedAtPos = false;
  feedbackMessage = "";
  sound.keyTap();
  avatarOnKeyHit();

  if (session.isPhraseComplete) {
    advanceDemoPhrase();
    scheduleDemoStep(phrasePause);
    return;
  }

  render();
  scheduleDemoStep(jitter());
}

function startDemo(fromSettingsButton = false) {
  clearIdleTimer();
  stopDemoTimers();
  stopCountdown();
  demoPrevDifficulty = settings.difficulty;
  demoReturnScreen = fromSettingsButton ? "settings" : "title";
  settings.difficulty = "word";
  activeRabLesson = null;
  demoActive = true;
  demoRuntimeSpeedTier = DEMO_SPEED_TIERS[Math.floor(Math.random() * DEMO_SPEED_TIERS.length)];
  demoRuntimeTypoRate = DEMO_TYPO_RATES[Math.floor(Math.random() * DEMO_TYPO_RATES.length)];
  demoExtraMissRemaining = 0;
  demoOverrunChars = "";
  demoConsecutiveMissCount = 0;
  demoStartedAt = performance.now();
  demoMouseGraceMs = fromSettingsButton ? 2500 : 400;
  demoLastMouseX = null;
  demoLastMouseY = null;

  stats = createEmptyStats();
  phraseReactionSamples = [];
  feedbackMessage = "";
  stageFlash = "";
  sound.enabled = settings.soundEnabled;
  sound.preload();

  const pool = getPoolForDifficulty("word");
  queue = pool.length > 0 ? shuffle(pool) : [];
  phraseIdx = 0;
  homeLetters = [];
  homeIdx = 0;
  setupCurrentPhrase();

  screen = "play";
  startTime = performance.now();
  elapsedMs = 0;
  if (timerId !== null) window.clearInterval(timerId);
  timerId = window.setInterval(() => {
    if (screen === "play" && demoActive) {
      elapsedMs = performance.now() - startTime;
      const timerEl = document.querySelector("#live-timer");
      if (timerEl) timerEl.textContent = formatTime(elapsedMs);
    }
  }, 200);

  render();
  scheduleDemoStep(450);
}

function stopDemoAndReturnToTitle() {
  if (!demoActive) return;
  stopDemoTimers();
  demoActive = false;
  demoExtraMissRemaining = 0;
  settings.difficulty = demoPrevDifficulty;
  if (timerId !== null) {
    window.clearInterval(timerId);
    timerId = null;
  }
  screen = demoReturnScreen;
  render();
}

function handleKeyDown(e: KeyboardEvent) {
  if (demoActive) {
    if (performance.now() - demoStartedAt >= 200) {
      e.preventDefault();
      stopDemoAndReturnToTitle();
    }
    return;
  }

  if (screen === "title") {
    resetIdleTimer();
    if (!onboardingOpen && (e.key === "ArrowLeft" || e.key === "ArrowRight")) {
      const delta: 1 | -1 = e.key === "ArrowRight" ? 1 : -1;
      if (document.querySelector('#title-wordset-stepper:hover, [data-quick="word"]:hover')) {
        e.preventDefault();
        settings.wordSet = cycleValue(getAvailableWordSets(), settings.wordSet, delta);
        saveSettings();
        render();
        return;
      }
      if (document.querySelector("#title-level-stepper:hover")) {
        e.preventDefault();
        const curNum = settings.level === "custom" ? 1 : settings.level;
        const nextLevel = cycleValue(LEVEL_NUMBERS, curNum, delta);
        applyLevelRegulation(nextLevel);
        render();
        return;
      }
    }
  }

  if (e.key === "F11" || e.code === "F11") {
    e.preventDefault();
    void toggleFullscreen();
    return;
  }

  if (screen === "growth-demo") {
    if (e.key === "Escape") {
      e.preventDefault();
      stopGrowthDemoAndReturnToTrainer();
    }
    return;
  }

  if (screen !== "play") return;

  if (e.key === "Escape") {
    e.preventDefault();
    if (gazeCalibPhase !== "none") {
      // キャリブレーション中は Esc でスキップしてそのままカウントダウンへ進む
      skipGazeCalibrationToPlay();
      return;
    }
    if (waitingForFJ || (countdownStep !== null && countdownStep !== "スタート！")) {
      stopCountdown();
      stopAllGaze();
      if (timerId !== null) {
        window.clearInterval(timerId);
        timerId = null;
      }
      calibrationActive = false;
      screen = "title";
      render();
      return;
    }
    if (countdownStep === "スタート！") {
      stopCountdown();
    }
    if (timeUpActive || isEndlessMode()) {
      finishGame();
      return;
    }
    stopAllGaze();
    if (timerId !== null) {
      window.clearInterval(timerId);
      timerId = null;
    }
    calibrationActive = false;
    screen = "title";
    render();
    return;
  }

  // 視線キャリブレーションの待機中（F・J押下待ち以外）は Esc 以外のキー入力を無効化
  if (
    gazeCalibPhase === "screen" ||
    gazeCalibPhase === "return-screen" ||
    (gazeCalibPhase === "fj-keyboard" && !waitingForFJ)
  ) {
    e.preventDefault();
    return;
  }

  // F・J キー押下待機中（F と J の両方が押されたらカウント開始 or 正面復帰待機）
  if (waitingForFJ) {
    e.preventDefault();
    const isF = e.code === "KeyF" || e.key.toLowerCase() === "f";
    const isJ = e.code === "KeyJ" || e.key.toLowerCase() === "j";
    if (isF || isJ) {
      const target = isF ? "f" : "j";
      if (!heldFJKeys.has(target)) {
        heldFJKeys.add(target);
        sound.fjPress(target);
        // 左キャラが見ている F、右キャラが見ている J が押されたらそれぞれ笑顔にする
        if (target === "f") {
          leftAvatar?.setExpression("happy", 1200);
        } else {
          rightAvatar?.setExpression("happy", 1200);
        }
      }
      if (heldFJKeys.has("f") && heldFJKeys.has("j")) {
        sound.fjReady();
        waitingForFJ = false;
        heldFJKeys.clear();
        if (gazeCalibPhase === "fj-keyboard") {
          finishGazeFJAndWaitForFront();
        } else {
          startCountdown();
        }
      } else {
        render();
      }
    }
    return;
  }

  // カウントダウン中（3・2・1）はタイピング入力を無効化（「スタート！」表示と同時に入力受付開始）
  if (countdownStep !== null && countdownStep !== "スタート！") {
    e.preventDefault();
    return;
  }

  // 修飾キーなどは無視
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  if (e.key === "Shift" || e.key === "CapsLock" || e.key === "Tab" || e.key === "Process") {
    return;
  }

  // 「スタート！」表示中に最初のキーが押されたらオーバーレイをすぐ閉じて入力を通す
  if (countdownStep === "スタート！") {
    stopCountdown();
  }

  // 最初の入力キーが押されたタイミングから時間・KPMの計測を開始する
  if (startTime === 0) {
    startTime = performance.now();
  }

  // ホームポジション 1文字練習モード（変換・確定なし）
  if (!calibrationActive && !activeRabLesson && isHomeMode(settings.difficulty)) {
    if (e.key.length !== 1) return;
    e.preventDefault();
    const expected = homeLetters[homeIdx];
    if (!expected) return;

    stats.totalKeys += 1;
    recordGazeSample(expected);
    if (e.key.toLowerCase() === expected.toLowerCase()) {
      stats.correctKeys += 1;
      sound.keyTap();
      avatarOnKeyHit();
      if (timeUpActive) {
        finishGame();
        return;
      }
      homeIdx += 1;
      stats.phrasesCompleted = homeIdx;
      if (isTimedMode()) {
        appendMoreHomeLettersIfNeeded();
      } else if (homeIdx >= homeLetters.length) {
        finishGame();
        return;
      }
      checkHalfwayAvatarReaction();
    } else {
      stats.missKeys += 1;
      stats.missedCharCounts[expected] = (stats.missedCharCounts[expected] ?? 0) + 1;
      sound.miss();
      triggerFlash("miss");
    }
    render();
    return;
  }

  if (!session) return;

  // Backspace キー: オプションに応じて1回で全消去 or 1文字ずつ消去（回数分モードでは押しすぎると正解文字も消えてミス扱い）
  if (e.key === "Backspace") {
    e.preventDefault();
    if (wrongBuffer.length > 0) {
      if (getActiveBackspaceMode() === "once") {
        wrongBuffer = "";
      } else {
        wrongBuffer = wrongBuffer.slice(0, -1);
      }
      sound.keyTap();
      feedbackMessage =
        wrongBuffer.length > 0
          ? `あと ${wrongBuffer.length} 回 Backspace で消してください`
          : "";
      render();
      return;
    }

    if (getActiveBackspaceMode() === "all" && session.backspace()) {
      stats.correctKeys = Math.max(0, stats.correctKeys - 1);
      stats.missKeys += 1;
      stats.totalKeys += 1;
      missCountedAtPos = false;
      sound.miss();
      triggerFlash("miss");
      feedbackMessage = "Backspace を押しすぎて正しく入力できた文字を消してしまいました";
      render();
    }
    return;
  }

  // 誤入力がある間は Backspace 以外で進めない（2回目以降はノーカウント）
  if (wrongBuffer.length > 0) {
    if (e.key.length === 1 || e.key === " " || e.code === "Space" || e.key === "Enter") {
      e.preventDefault();
      if (e.key.length === 1 && e.key !== " ") {
        wrongBuffer += e.key;
      }
      sound.miss();
      triggerFlash("miss");
      feedbackMessage = "誤入力があります。Backspace で消してから続けてください";
      render();
    }
    return;
  }

  // 1) F7 キー（隠し機能）: 直前がカタカナ文節なら豪華演出付きで変換
  if (e.key === "F7" || e.code === "F7") {
    e.preventDefault();
    const activeMode = getActiveConvertMode();
    if (
      activeMode !== "none" &&
      session.canConvertNow() &&
      session.bufferIsKatakanaOnly()
    ) {
      session.convertBuffer();
      stats.totalKeys += 1;
      stats.correctKeys += 1;
      stats.convertCount += 1;
      sound.katakanaBonus();
      rightAvatar?.playBigEar(2400);
      if (session.isPhraseComplete) {
        advancePhrase();
        triggerFlash("f7");
        return;
      }
      feedbackMessage =
        activeMode === "space-enter"
          ? "✨ ナイス F7 変換！Enter で確定"
          : "✨ ナイス F7 変換！";
      render();
      triggerFlash("f7");
      return;
    }
    return;
  }

  // 1b) F10 キー（隠し機能）: 直前が半角英数文節なら豪華演出付きで変換
  if (e.key === "F10" || e.code === "F10") {
    e.preventDefault();
    const activeMode = getActiveConvertMode();
    if (
      activeMode !== "none" &&
      session.canConvertNow() &&
      session.bufferIsAsciiOnly()
    ) {
      session.convertBuffer();
      stats.totalKeys += 1;
      stats.correctKeys += 1;
      stats.convertCount += 1;
      sound.katakanaBonus();
      rightAvatar?.playBigEar(2400);
      if (session.isPhraseComplete) {
        advancePhrase();
        triggerFlash("f10");
        return;
      }
      feedbackMessage =
        activeMode === "space-enter"
          ? "✨ ナイス F10 変換！Enter で確定"
          : "✨ ナイス F10 変換！";
      render();
      triggerFlash("f10");
      return;
    }
    return;
  }

  // 2) Space キー: 文節境界 or 句読点直前 or 文末で、変換が必要なバッファがあれば変換
  if (e.key === " " || e.code === "Space") {
    e.preventDefault();
    const activeMode = getActiveConvertMode();

    if (activeMode === "none") {
      return;
    }

    if (session.hasConverted()) {
      // 変換済み（Enter 待ち）の状態で Space を2回連続で押したらアウト判定
      if (session.allTyped || !session.hasUnconverted()) {
        stats.totalKeys += 1;
        if (session.allTyped) {
          stats.enterMisses += 1;
          feedbackMessage = "最後に Enter キーで確定しましょう";
        } else {
          stats.convertMisses += 1;
          feedbackMessage = "Space の連続押しはNG！Enter で確定しましょう";
        }
        sound.miss();
        triggerFlash("miss");
        render();
        return;
      }
      // 途中なら変換済みを自動確定して次の変換へ進む（実 IME 同様）
      session.autoCommitConverted();
    }

    if (session.canConvertNow()) {
      session.convertBuffer();
      stats.totalKeys += 1;
      stats.correctKeys += 1;
      stats.convertCount += 1;
      sound.convert();
      triggerFlash("convert");
      if (session.isPhraseComplete) {
        advancePhrase();
        return;
      }
      feedbackMessage =
        activeMode === "space-enter"
          ? "変換しました！Enter で確定"
          : "変換しました！続きを入力できます";
      render();
      return;
    }

    if (session.bufferIsAllHiragana() && session.isAtBoundary()) {
      session.convertHiraganaToAwaitingEnter();
      stats.totalKeys += 1;
      stats.correctKeys += 1;
      sound.convert();
      triggerFlash("convert");
      feedbackMessage = session.allTyped
        ? "最後に Enter キーで確定しましょう"
        : "そのまま続きを入力できます";
      render();
      return;
    }

    // 打ち途中 or 未変換バッファなし
    stats.totalKeys += 1;
    stats.missKeys += 1;
    sound.miss();
    triggerFlash("miss");
    feedbackMessage = session.isMidWord()
      ? "まだ文節の途中です。打ち終わってから Space で変換できます"
      : "まだ変換する文字がありません";
    render();
    return;
  }

  // 2) Enter キー: 変換済み（Space+Enterモード）の確定、またはひらがなのみバッファの直接確定
  if (e.key === "Enter") {
    e.preventDefault();

    if (getActiveConvertMode() === "none") {
      return;
    }

    if (session.canCommitNow()) {
      session.commitBuffer();
      stats.totalKeys += 1;
      stats.correctKeys += 1;
      sound.confirm();
      triggerFlash("convert");
      if (session.isPhraseComplete) {
        advancePhrase();
        return;
      }
      feedbackMessage = "確定しました！続きを入力してください";
      render();
      return;
    }

    if (session.canConvertNow()) {
      stats.totalKeys += 1;
      stats.convertMisses += 1;
      sound.miss();
      triggerFlash("miss");
      feedbackMessage = "漢字などに変換するため、先に Space キーを押してください";
      render();
      return;
    }

    return;
  }

  // 3) 通常のローマ字入力
  if (e.key.length !== 1) return;
  e.preventDefault();

  // 文節飛ばし上限に達していて、次に進む前に Space 変換が必要な場合
  if (!session.allTyped && session.mustConvertBeforeNext()) {
    stats.totalKeys += 1;
    stats.convertMisses += 1;
    feedbackMessage = "先に Space キーで変換してください！";
    sound.miss();
    triggerFlash("miss");
    render();
    return;
  }

  // 文末まで打ち終えていて未変換 / 変換済みが残っている場合
  if (session.allTyped) {
    stats.totalKeys += 1;
    if (session.hasConverted()) {
      stats.enterMisses += 1;
      feedbackMessage = "最後に Enter キーで確定してください";
    } else if (session.bufferNeedsConversion()) {
      stats.convertMisses += 1;
      feedbackMessage = "最後に Space キーで変換してください";
    } else {
      stats.enterMisses += 1;
      feedbackMessage = "ひらがなのままなので Enter キーで確定してください";
    }
    sound.miss();
    triggerFlash("miss");
    render();
    return;
  }

  const expected = session.getNextExpectedChar();
  recordPhraseFirstKeyReaction();
  const result = session.inputChar(e.key);
  stats.totalKeys += 1;
  recordGazeSample(expected);

  if (result === "hit") {
    stats.correctKeys += 1;
    missCountedAtPos = false;
    sound.keyTap();
    avatarOnKeyHit();
    feedbackMessage = "";

    if (session.isPhraseComplete) {
      advancePhrase();
      return;
    }
  } else {
    if (!isBackspaceRequired()) {
      // 講座モード（第01〜08講）: Backspace 不要、同一位置の連続ミスは最初の1回だけカウント
      if (!missCountedAtPos) {
        stats.missKeys += 1;
        if (expected) {
          stats.missedCharCounts[expected] = (stats.missedCharCounts[expected] ?? 0) + 1;
        }
        missCountedAtPos = true;
      } else {
        stats.totalKeys -= 1; // 2回目以降の連続ミスは総入力数にも含めない
      }
      sound.miss();
      triggerFlash("miss");
    } else {
      // 文章入力のミス: 最初の1回だけカウントし、wrongBuffer に入れて Backspace 修正を必須にする
      stats.missKeys += 1;
      if (expected) {
        stats.missedCharCounts[expected] = (stats.missedCharCounts[expected] ?? 0) + 1;
      }
      wrongBuffer = e.key;
      feedbackMessage = "Backspace で誤入力を消してから続けてください";
      sound.miss();
      triggerFlash("miss");
    }
  }

  render();
}

function formatTime(ms: number): string {
  const sec = Math.floor(ms / 1000);
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${m}:${String(s).padStart(2, "0")}`;
}

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

function formatTimeLimitLabel(minutes: number): string {
  if (minutes < 1) return `${Math.round(minutes * 60)}秒`;
  return `${minutes}分間`;
}

function amountChipLabel(): string {
  if (settings.timeLimitMinutes > 0) return formatTimeLimitLabel(settings.timeLimitMinutes);
  return "エンドレス";
}

function cycleValue<T>(order: readonly T[], current: T, delta: 1 | -1): T {
  const idx = order.indexOf(current);
  const safeIdx = idx >= 0 ? idx : 0;
  return order[(safeIdx + delta + order.length) % order.length];
}

function bindCycleControl(
  el: Element | null,
  onStep: (delta: 1 | -1) => void,
  allowWheel = true
) {
  if (!el) return;
  el.addEventListener("click", () => onStep(1));
  el.addEventListener("contextmenu", (ev) => {
    ev.preventDefault();
    onStep(-1);
  });
  if (allowWheel) {
    el.addEventListener(
      "wheel",
      (ev) => {
        const we = ev as WheelEvent;
        if (we.deltaY === 0) return;
        ev.preventDefault();
        onStep(we.deltaY > 0 ? 1 : -1);
      },
      { passive: false }
    );
  }
}

function cyclePracticeAmount(delta: 1 | -1 = 1) {
  const presets: GameSettings["timeLimitMinutes"][] = IS_DEV_BUILD
    ? [0.25, 3, 5, 8, 10]
    : [3, 5, 8, 10];
  if (settings.endlessOptionEnabled) {
    presets.push(0);
  }
  const next = cycleValue(presets, settings.timeLimitMinutes, delta);
  settings.timeLimitMinutes = next;
  settings.questionCount = next === 0 ? 0 : DEFAULT_SETTINGS.questionCount;
  saveSettings();
}

function buildMainModesGroupHtml(includeTrainerChip: boolean): string {
  return `
        <div class="title-settings-group">
          <div class="title-block-label">タッチタイピングへの道</div>
          <div class="title-mode-row title-main-modes-row">
            <div class="word-tile">
              <div
                class="word-stepper"
                id="title-wordset-stepper"
                data-tooltip="右クリック・スクロール・左右キーで切り替えできます"
              >
                <button class="stepper-arrow" id="wordset-prev" type="button" aria-label="前の単語セット">◀</button>
                <span class="stepper-label" id="wordset-label">${escapeHtml(wordSetLabel(settings.wordSet))}</span>
                <button class="stepper-arrow" id="wordset-next" type="button" aria-label="次の単語セット">▶</button>
              </div>
              <button
                class="course-item title-quick-btn word-main-btn tooltip-bottom"
                data-quick="word"
                data-tooltip="選んだ単語セットを練習"
              >
                <div class="course-title">単語</div>
              </button>
            </div>
            <button
              class="course-item title-quick-btn tooltip-bottom"
              data-quick="easy"
              data-tooltip="10〜15文字ほどの短いひとこと"
            >
              <div class="course-title">ひとこと</div>
            </button>
            <button
              class="course-item title-quick-btn tooltip-bottom"
              data-quick="normal"
              data-tooltip="20文字前後の1文"
            >
              <div class="course-title">短い文</div>
            </button>
            <button
              class="course-item title-quick-btn tooltip-bottom"
              data-quick="hard"
              data-tooltip="30〜45文字ほどの長い文章"
            >
              <div class="course-title">長い文</div>
            </button>
          </div>
          <div class="title-bottom-row ${includeTrainerChip ? "has-trainer" : ""}">
            <div
              class="course-item level-stepper"
              id="title-level-stepper"
              data-tooltip="右クリック・スクロール・左右キーで切り替えできます"
            >
              <button class="stepper-arrow level-stepper-arrow" id="level-prev" type="button" aria-label="前のレベル">◀</button>
              <span class="level-stepper-body" id="level-label">
                <span class="chip-label">レベル</span>
                <strong class="level-stepper-value ${settings.level === "custom" ? "is-custom" : ""}">${
                  settings.level === "custom" ? "カスタム" : String(settings.level)
                }</strong>
              </span>
              <button class="stepper-arrow level-stepper-arrow" id="level-next" type="button" aria-label="次のレベル">▶</button>
            </div>
            <div class="title-options-grid">
              <button
                class="toggle-chip"
                id="title-convert-chip"
                data-tooltip="変換方法を選びます。"
              >
                <span class="chip-label">変換</span>
                <strong>${escapeHtml(modeLabel(settings.convertMode))}</strong>
              </button>
              <button
                class="toggle-chip"
                id="title-skip-chip"
                data-tooltip="変換せずに続けて入力できる文節数の上限を選びます。"
              >
                <span class="chip-label">文節</span>
                <strong>${escapeHtml(settings.convertMode === "none" ? "—" : maxConvertSkipLabel(settings.maxConvertSkip))}</strong>
              </button>
              <button
                class="toggle-chip"
                id="title-bs-chip"
                data-tooltip="ミス時の Backspace の扱いを選びます。回数分は押しすぎると正解文字も消えてミスになります。"
              >
                <span class="chip-label">BS</span>
                <strong>${escapeHtml(backspaceModeLabel(settings.backspaceMode))}</strong>
              </button>
              <button
                class="toggle-chip"
                id="title-amount-chip"
                data-tooltip="1回の練習の制限時間を選びます。"
              >
                <span class="chip-label">時間</span>
                <strong>${escapeHtml(amountChipLabel())}</strong>
              </button>
            </div>
            ${
              includeTrainerChip
                ? `<button
              class="course-item title-quick-btn title-trainer-tile"
              id="title-trainer-btn"
              data-tooltip="苦手キー分析・成長の記録・AI特訓単語集プロンプト作成を開きます。"
            >
              <div class="course-title">トレーナー分析</div>
            </button>`
                : `<div class="title-trainer-spacer" aria-hidden="true"></div>`
            }
          </div>
        </div>`;
}

function bindMainModesGroupEvents() {
  const stepLevel = (delta: 1 | -1) => {
    const order: readonly RegulationLevel[] = [...LEVEL_NUMBERS, "custom"];
    const next = cycleValue(order, settings.level, delta);
    applyLevelRegulation(next);
    render();
  };
  app.querySelector("#level-prev")?.addEventListener("click", (ev) => {
    ev.stopPropagation();
    stepLevel(-1);
  });
  app.querySelector("#level-next")?.addEventListener("click", (ev) => {
    ev.stopPropagation();
    stepLevel(1);
  });
  app.querySelector("#level-label")?.addEventListener("click", () => {
    stepLevel(1);
  });
  const levelStepperEl = app.querySelector("#title-level-stepper");
  levelStepperEl?.addEventListener("contextmenu", (ev) => {
    ev.preventDefault();
    stepLevel(-1);
  });
  levelStepperEl?.addEventListener(
    "wheel",
    (ev) => {
      const we = ev as WheelEvent;
      if (we.deltaY === 0) return;
      ev.preventDefault();
      stepLevel(we.deltaY > 0 ? 1 : -1);
    },
    { passive: false }
  );

  bindCycleControl(app.querySelector("#title-convert-chip"), (delta) => {
    settings.convertMode = cycleValue(["none", "space", "space-enter"] as const, settings.convertMode, delta);
    settings.level = "custom";
    saveSettings();
    render();
  });
  bindCycleControl(app.querySelector("#title-skip-chip"), (delta) => {
    settings.maxConvertSkip = cycleValue([0, 1, 2, 3, 99] as const, settings.maxConvertSkip, delta);
    settings.level = "custom";
    saveSettings();
    render();
  });
  bindCycleControl(app.querySelector("#title-bs-chip"), (delta) => {
    settings.backspaceMode = cycleValue(["none", "once", "all"] as const, settings.backspaceMode, delta);
    settings.level = "custom";
    saveSettings();
    render();
  });
  bindCycleControl(app.querySelector("#title-amount-chip"), (delta) => {
    cyclePracticeAmount(delta);
    render();
  });
  app.querySelector("#title-trainer-btn")?.addEventListener("click", () => {
    openTrainerScreen("title");
  });
  const stepWordSet = (delta: 1 | -1) => {
    settings.wordSet = cycleValue(getAvailableWordSets(), settings.wordSet, delta);
    saveSettings();
    render();
  };
  app.querySelector("#wordset-prev")?.addEventListener("click", (ev) => {
    ev.stopPropagation();
    stepWordSet(-1);
  });
  app.querySelector("#wordset-next")?.addEventListener("click", (ev) => {
    ev.stopPropagation();
    stepWordSet(1);
  });
  app.querySelector("#wordset-label")?.addEventListener("click", () => {
    stepWordSet(1);
  });
  const stepperEl = app.querySelector("#title-wordset-stepper");
  stepperEl?.addEventListener("contextmenu", (ev) => {
    ev.preventDefault();
    stepWordSet(-1);
  });
  stepperEl?.addEventListener(
    "wheel",
    (ev) => {
      const we = ev as WheelEvent;
      if (we.deltaY === 0) return;
      ev.preventDefault();
      stepWordSet(we.deltaY > 0 ? 1 : -1);
    },
    { passive: false }
  );
  app.querySelectorAll<HTMLButtonElement>("[data-quick]").forEach((btn) => {
    btn.addEventListener("click", () => {
      transitionFromTitleToPlay(() => {
        startGame(btn.dataset.quick as Difficulty);
      });
    });
  });
}

let titleTransitioning = false;

function isTitleAvatarVisible(): boolean {
  const stage = document.getElementById("avatar-stage");
  return (
    !launchedAsEditor &&
    screen === "title" &&
    !exitingApp &&
    !onboardingOpen &&
    settings.avatarMode !== "off" &&
    settings.avatarMode !== "no-title" &&
    !stage?.classList.contains("avatar-stage-trainer-hide") &&
    !stage?.classList.contains("avatar-stage-no-space") &&
    Boolean(leftAvatar || rightAvatar)
  );
}

function getOrCreateScreenFadeOverlay(): HTMLDivElement {
  let el = document.getElementById("screen-fade-overlay") as HTMLDivElement | null;
  if (!el) {
    el = document.createElement("div");
    el.id = "screen-fade-overlay";
    el.className = "screen-fade-overlay";
    el.setAttribute("aria-hidden", "true");
    document.body.appendChild(el);
  }
  return el;
}

function transitionFromTitleToPlay(action: () => void) {
  if (titleTransitioning) return;
  if (screen !== "title") {
    action();
    return;
  }
  titleTransitioning = true;
  stopDemoTimers();

  const showCheer = isTitleAvatarVisible();
  if (showCheer) {
    leftAvatar?.playGanbatte(1500);
    rightAvatar?.playGanbatte(1500);
  }

  const overlay = getOrCreateScreenFadeOverlay();
  const startFade = () => {
    if (exitingApp) {
      titleTransitioning = false;
      return;
    }
    overlay.classList.add("active");
    window.setTimeout(() => {
      if (exitingApp) {
        overlay.classList.remove("active");
        titleTransitioning = false;
        return;
      }
      action();
      requestAnimationFrame(() => {
        requestAnimationFrame(() => {
          overlay.classList.remove("active");
          window.setTimeout(() => {
            titleTransitioning = false;
          }, 260);
        });
      });
    }, 260);
  };

  if (showCheer) {
    window.setTimeout(startFade, 520);
  } else {
    startFade();
  }
}

const COURSE_TITLE_BREAKS: Record<string, string> = {
  "ホームポジションと長音・ん": "ﾎｰﾑﾎﾟｼﾞｼｮﾝと\n長音・ん",
  "日本語変換とカタカナ": "日本語変換と\nカタカナ",
  "記号とファンクションキー": "記号と\nﾌｧﾝｸｼｮﾝｷｰ",
};

function formatCourseTitleHtml(title: string): string {
  const formatted = COURSE_TITLE_BREAKS[title] ?? title;
  return escapeHtml(formatted).replace(/\n/g, "<br>");
}

function renderTitle() {
  const showCourse = settings.showCourseMenu;

  const hasPendingUpdate = Boolean(availableUpdateVersion);
  const gearTooltip = hasPendingUpdate
    ? `更新可能です（v${availableUpdateVersion}）`
    : "設定";
  const camActive = isEffectiveGazeEnabled();
  const cameraTooltip = camActive ? "カメラ：ON" : "カメラ：一時OFF";

  const cornerActionsHtml = `
      <div class="title-corner-actions">
        ${
          settings.gazeCheckEnabled
            ? `<button
                class="toggle-chip camera-toggle-btn ${camActive ? "camera-on" : "camera-off"}"
                id="title-camera-toggle-btn"
                data-tooltip="${escapeHtml(cameraTooltip)}"
                aria-label="${escapeHtml(cameraTooltip)}"
                aria-pressed="${camActive ? "true" : "false"}"
              >
                <span class="camera-btn-icon" aria-hidden="true">
                  <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                    <path d="M23 7l-7 5 7 5V7z"></path>
                    <rect x="1" y="5" width="15" height="14" rx="2" ry="2"></rect>
                    ${camActive ? "" : `<line x1="2" y1="2" x2="22" y2="22" stroke-width="2.4"></line>`}
                  </svg>
                </span>
                <span class="camera-btn-text">カメラ</span>
              </button>`
            : ""
        }
        <button
          class="toggle-chip gear-icon-btn ${hasPendingUpdate ? "has-update" : ""}"
          id="title-settings-btn"
          title="${escapeHtml(gearTooltip)}"
          ${hasPendingUpdate ? `data-tooltip="${escapeHtml(gearTooltip)}"` : ""}
          aria-label="${escapeHtml(gearTooltip)}"
        >
          <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <circle cx="12" cy="12" r="3"></circle>
            <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09a1.65 1.65 0 0 0-1-1.51 1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09a1.65 1.65 0 0 0 1.51-1 1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33h.01a1.65 1.65 0 0 0 .99-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51h.01a1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82v.01a1.65 1.65 0 0 0 1.51.99H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"></path>
          </svg>
          ${hasPendingUpdate ? `<span class="update-alert-badge" aria-hidden="true">!</span>` : ""}
        </button>
        <button
          class="toggle-chip exit-chip-btn"
          id="title-exit-btn"
          title="アプリを終了"
          aria-label="終了"
        >
          終了
        </button>
      </div>`;

  const homeRowHtml = `
      <div class="title-mode-row">
        <button
          class="course-item title-quick-btn home-quick-btn"
          data-quick="home-mid"
          data-tooltip="基本の定位置（ASDF・JKL）で指の感覚をしっかり身につけよう"
        >
          <div class="course-title">中段のみ</div>
        </button>
        <button
          class="course-item title-quick-btn home-quick-btn"
          data-quick="home-upper"
          data-tooltip="中段から上段へ伸ばして戻るリズムをマスターしよう"
        >
          <div class="course-title">中段＋上段</div>
        </button>
        <button
          class="course-item title-quick-btn home-quick-btn"
          data-quick="home-lower"
          data-tooltip="中段から下段へ動かしても迷わず戻れるようになろう"
        >
          <div class="course-title">中段＋下段</div>
        </button>
        <button
          class="course-item title-quick-btn home-quick-btn"
          data-quick="home-all"
          data-tooltip="全アルファベットをホームポジションから自在に攻略しよう"
        >
          <div class="course-title">全キー</div>
        </button>
      </div>`;

  const mainModesGroupHtml = buildMainModesGroupHtml(isTrainerFeatureActive());

  if (showCourse) {
    app.innerHTML = `
      <div class="card title-card">
        ${cornerActionsHtml}

        <div class="title-block title-block-course">
          <div class="title-block-label">基礎練習</div>
          <div class="course-grid-4 title-course-grid">
            ${rabLessons
              .map((l) => {
                const numLabel = String(l.number).padStart(2, "0");
                return `
                <button
                  class="course-item title-course-item"
                  data-title-rab="${l.number}"
                  data-tooltip="${escapeHtml(l.description)}"
                >
                  <span class="course-num-badge">${numLabel}</span>
                  <span class="course-title">${formatCourseTitleHtml(l.title)}</span>
                </button>`;
              })
              .join("")}
          </div>
        </div>

        <div class="title-block title-block-home">
          <div class="title-block-label">ホームポジション練習</div>
          ${homeRowHtml}
        </div>

        ${mainModesGroupHtml}

        <div class="title-credit">© KOME Lab.</div>
      </div>
    `;
  } else {
    app.innerHTML = `
      <div class="card title-card title-card-simple">
        ${cornerActionsHtml}

        <div class="title-simple-hero">
          <h1 class="title-simple-heading">日本語入力マスター</h1>
        </div>

        <div class="title-block title-block-home">
          <div class="title-block-label">ホームポジション練習</div>
          ${homeRowHtml}
        </div>

        ${mainModesGroupHtml}

        <div class="title-credit">© KOME Lab.</div>
      </div>
    `;
  }

  bindMainModesGroupEvents();
  app.querySelector("#title-camera-toggle-btn")?.addEventListener("click", () => {
    cameraTempMuted = !cameraTempMuted;
    render();
  });
  app.querySelector("#title-settings-btn")?.addEventListener("click", () => {
    screen = "settings";
    render();
  });
  app.querySelector("#title-exit-btn")?.addEventListener("click", () => {
    void exitApp();
  });
  app.querySelectorAll<HTMLButtonElement>("[data-title-rab]").forEach((btn) => {
    btn.addEventListener("click", () => {
      transitionFromTitleToPlay(() => {
        startRabLesson(Number(btn.dataset.titleRab));
      });
    });
  });

  if (onboardingOpen) {
    mountOnboardingModal();
  }
}

let onboardingClassroomFlow = false;

function mountOnboardingModal() {
  const totalSteps = onboardingClassroomFlow ? 2 : 9;
  const canSkip = HAS_EXISTING_SAVED_SETTINGS;

  let stepTitle = "";
  let stepBodyHtml = "";
  let footerHtml = "";

  if (onboardingStep === 1) {
    stepTitle = "モードを選択してください";
    stepBodyHtml = `
      <div class="onboarding-choice-grid">
        <button class="onboarding-choice-card" id="ob-classroom-btn" type="button">
          <div class="onboarding-choice-title">🏫 教室モード</div>
          <div class="onboarding-choice-desc">
            パソコン教室など共有パソコンに設定する場合はこちらを選択してください。共有利用向けの標準設定を自動で適用します。
          </div>
        </button>
        <button class="onboarding-choice-card onboarding-choice-accent" id="ob-personal-btn" type="button">
          <div class="onboarding-choice-title">🏠 個人利用</div>
          <div class="onboarding-choice-desc">
            ご自宅など個人のパソコンで使う場合はこちらを選択してください。テーマや効果音などを好みに合わせて設定します。
          </div>
        </button>
      </div>
    `;
    footerHtml = canSkip
      ? `<button class="secondary-btn" id="ob-skip-btn" type="button">スキップ</button>`
      : "";
  } else if (onboardingClassroomFlow && onboardingStep === 2) {
    stepTitle = "パーソナルトレーナーを使いますか？";
    stepBodyHtml = `
      <div class="settings-item settings-item-theme">
        <div class="settings-item-info">
          <div class="settings-item-title">パーソナルトレーナー</div>
          <div class="settings-item-desc">教室モードでは USB メモリを認識して個人の練習記録を保存します（共有PCには残りません）</div>
        </div>
        <button class="toggle-chip theme-switch-btn" id="ob-trainer-cycle-btn" type="button">
          <strong>${settings.personalTrainerEnabled ? "ON" : "OFF"}</strong>
        </button>
      </div>
    `;
    footerHtml = `
      <button class="secondary-btn" id="ob-classroom-back-btn" type="button">戻る</button>
      <button class="primary-btn" id="ob-classroom-finish-btn" type="button">完了</button>
    `;
  } else if (onboardingStep === 2) {
    stepTitle = "カラーテーマとキートップを選んでください";
    const selectedTheme = THEME_META[settings.theme];
    stepBodyHtml = `
      <div class="settings-item settings-item-theme">
        <div class="settings-item-info">
          <div class="settings-item-title">カラーテーマ</div>
          <div class="settings-item-desc">選ぶとその場で画面に反映されます</div>
        </div>
        <div class="theme-control-wrap">
          <div class="theme-color-bar" aria-label="${escapeHtml(selectedTheme.label)}のカラーイメージ">
            ${selectedTheme.swatches
              .map((c) => `<span class="theme-swatch" style="background: ${c}"></span>`)
              .join("")}
          </div>
          <button class="toggle-chip theme-switch-btn" id="ob-theme-cycle-btn" type="button">
            <strong>${escapeHtml(selectedTheme.label)}</strong>
          </button>
        </div>
      </div>
      <div class="settings-item settings-item-theme" id="ob-keycap-row">
        <div class="settings-item-info">
          <div class="settings-item-title">キートップデザイン</div>
          <div class="settings-item-desc">テーマの色を活かしながら、キーの立体感や質感を着せ替えます</div>
        </div>
        <button class="toggle-chip theme-switch-btn" id="ob-keycap-style-cycle-btn" type="button">
          <strong>${escapeHtml(keycapStyleLabel(settings.keycapStyle))}</strong>
        </button>
      </div>
    `;
    footerHtml = `
      <button class="secondary-btn" id="ob-prev-btn" type="button">戻る</button>
      <button class="primary-btn" id="ob-next-btn" type="button">次へ</button>
    `;
  } else if (onboardingStep === 3) {
    stepTitle = "基礎練習メニューを表示しますか？";
    stepBodyHtml = `
      <div class="settings-item settings-item-theme">
        <div class="settings-item-info">
          <div class="settings-item-title">基礎練習メニュー</div>
          <div class="settings-item-desc">OFF にするとメインメニューのみのシンプルな画面になります</div>
        </div>
        <button class="toggle-chip theme-switch-btn" id="ob-course-cycle-btn" type="button">
          <strong>${settings.showCourseMenu ? "ON" : "OFF"}</strong>
        </button>
      </div>
    `;
    footerHtml = `
      <button class="secondary-btn" id="ob-prev-btn" type="button">戻る</button>
      <button class="primary-btn" id="ob-next-btn" type="button">次へ</button>
    `;
  } else if (onboardingStep === 4) {
    stepTitle = "F・J キーでスタートを使いますか？";
    stepBodyHtml = `
      <div class="settings-item settings-item-theme">
        <div class="settings-item-info">
          <div class="settings-item-title">F・J キーでスタート</div>
          <div class="settings-item-desc">プレイ前に F と J を押してからカウントを始めます</div>
        </div>
        <button class="toggle-chip theme-switch-btn" id="ob-fj-cycle-btn" type="button">
          <strong>${settings.requireFJStart ? "ON" : "OFF"}</strong>
        </button>
      </div>
    `;
    footerHtml = `
      <button class="secondary-btn" id="ob-prev-btn" type="button">戻る</button>
      <button class="primary-btn" id="ob-next-btn" type="button">次へ</button>
    `;
  } else if (onboardingStep === 5) {
    stepTitle = "パーソナルトレーナーを使いますか？";
    stepBodyHtml = `
      <div class="settings-item settings-item-theme">
        <div class="settings-item-info">
          <div class="settings-item-title">パーソナルトレーナー</div>
          <div class="settings-item-desc">練習履歴を自動で記録して分析します</div>
        </div>
        <button class="toggle-chip theme-switch-btn" id="ob-trainer-cycle-btn" type="button">
          <strong>${settings.personalTrainerEnabled ? "ON" : "OFF"}</strong>
        </button>
      </div>
    `;
    footerHtml = `
      <button class="secondary-btn" id="ob-prev-btn" type="button">戻る</button>
      <button class="primary-btn" id="ob-next-btn" type="button">次へ</button>
    `;
  } else if (onboardingStep === 6) {
    stepTitle = "キャラクター表示と効果音";
    stepBodyHtml = `
      <div class="settings-item settings-item-theme">
        <div class="settings-item-info">
          <div class="settings-item-title">キャラクター表示</div>
          <div class="settings-item-desc">応援キャラクターを表示する場所を切り替えます</div>
        </div>
        <button class="toggle-chip theme-switch-btn" id="ob-avatar-cycle-btn" type="button">
          <strong>${escapeHtml(avatarModeLabel(settings.avatarMode))}</strong>
        </button>
      </div>
      <div class="settings-item settings-item-theme">
        <div class="settings-item-info">
          <div class="settings-item-title">効果音</div>
          <div class="settings-item-desc">打鍵音やクリア音などの効果音を鳴らします</div>
        </div>
        <button class="toggle-chip theme-switch-btn" id="ob-sound-cycle-btn" type="button">
          <strong>${settings.soundEnabled ? "ON" : "OFF"}</strong>
        </button>
      </div>
    `;
    footerHtml = `
      <button class="secondary-btn" id="ob-prev-btn" type="button">戻る</button>
      <button class="primary-btn" id="ob-next-btn" type="button">次へ</button>
    `;
  } else if (onboardingStep === 7) {
    stepTitle = "待機中のデモ再生";
    stepBodyHtml = `
      <div class="settings-item settings-item-theme">
        <div class="settings-item-info">
          <div class="settings-item-title">デモ自動再生</div>
          <div class="settings-item-desc">放置時に自動でデモを再生します</div>
        </div>
        <button class="toggle-chip theme-switch-btn" id="ob-demo-cycle-btn" type="button">
          <strong>${settings.demoEnabled ? "ON" : "OFF"}</strong>
        </button>
      </div>
      ${
        settings.demoEnabled
          ? `<div class="settings-item settings-item-theme">
              <div class="settings-item-info">
                <div class="settings-item-title">放置時間</div>
                <div class="settings-item-desc">デモが始まるまでの待ち時間を切り替えます</div>
              </div>
              <button class="toggle-chip theme-switch-btn" id="ob-idle-cycle-btn" type="button">
                <strong>${settings.demoIdleMinutes}分</strong>
              </button>
            </div>`
          : ""
      }
    `;
    footerHtml = `
      <button class="secondary-btn" id="ob-prev-btn" type="button">戻る</button>
      <button class="primary-btn" id="ob-next-btn" type="button">次へ</button>
    `;
  } else if (onboardingStep === 8) {
    stepTitle = "Webカメラ視線チェック";
    stepBodyHtml = `
      <div class="settings-item settings-item-theme">
        <div class="settings-item-info">
          <div class="settings-item-title">Webカメラ視線チェック</div>
          <div class="settings-item-desc">入力中に画面を見ているかをチェックします。映像は保存・送信されません</div>
        </div>
        <button class="toggle-chip theme-switch-btn" id="ob-gaze-cycle-btn" type="button">
          <strong>${settings.gazeCheckEnabled ? "ON" : "OFF"}</strong>
        </button>
      </div>
      <div class="gaze-aux-actions">
        <button class="secondary-btn" id="ob-gaze-reset-perm-btn" type="button">権限をリセット</button>
        <button class="secondary-btn" id="ob-gaze-win-settings-btn" type="button">Windowsのカメラ設定</button>
      </div>
      ${
        obGazeStatus
          ? `<div class="gaze-settings-status">${escapeHtml(obGazeStatus)}</div>`
          : ""
      }
    `;
    footerHtml = `
      <button class="secondary-btn" id="ob-prev-btn" type="button">戻る</button>
      <button class="primary-btn" id="ob-next-btn" type="button">次へ</button>
    `;
  } else {
    stepTitle = "起動時の自動アップデート確認";
    stepBodyHtml = `
      <div class="settings-item settings-item-theme">
        <div class="settings-item-info">
          <div class="settings-item-title">自動アップデート確認</div>
          <div class="settings-item-desc">OFF にしても設定画面からいつでも手動で確認できます</div>
        </div>
        <button class="toggle-chip theme-switch-btn" id="ob-update-cycle-btn" type="button">
          <strong>${settings.autoCheckUpdate ? "ON" : "OFF"}</strong>
        </button>
      </div>
    `;
    footerHtml = `
      <button class="secondary-btn" id="ob-prev-btn" type="button">戻る</button>
      <button class="primary-btn" id="ob-finish-btn" type="button">完了</button>
    `;
  }

  const modalHtml = `
    <div class="onboarding-backdrop" role="dialog" aria-modal="true" aria-label="初期設定">
      <div class="card onboarding-modal">
        <div class="onboarding-header">
          <span class="onboarding-step-badge">初期設定 ${onboardingStep} / ${totalSteps}</span>
          ${
            canSkip && onboardingStep > 1
              ? `<button class="secondary-btn onboarding-top-skip" id="ob-skip-btn" type="button">スキップ</button>`
              : ""
          }
        </div>
        <h2 class="onboarding-title">${escapeHtml(stepTitle)}</h2>
        <div class="onboarding-body">${stepBodyHtml}</div>
        ${footerHtml ? `<div class="onboarding-footer">${footerHtml}</div>` : ""}
      </div>
    </div>
  `;

  app.insertAdjacentHTML("beforeend", modalHtml);

  const finishPersonalSetup = () => {
    settings.classroomMode = false;
    if (settings.personalTrainerEnabled) {
      settings.demoSpeed = "trainer";
    } else {
      settings.demoSpeed = "random";
      settings.demoTypoRate = "random";
    }
    settings.initialSetupCompleted = true;
    saveSettings();
    onboardingOpen = false;
    syncUsbPolling();
    render();
  };

  app.querySelector("#ob-skip-btn")?.addEventListener("click", () => {
    destroySettingsKeycapPreview();
    settings.initialSetupCompleted = true;
    saveSettings();
    onboardingOpen = false;
    syncUsbPolling();
    render();
  });

  app.querySelector("#ob-classroom-btn")?.addEventListener("click", () => {
    onboardingClassroomFlow = true;
    settings.classroomMode = true;
    settings.personalTrainerEnabled = false;
    onboardingStep = 2;
    render();
  });

  app.querySelector("#ob-classroom-back-btn")?.addEventListener("click", () => {
    onboardingClassroomFlow = false;
    onboardingStep = 1;
    render();
  });

  app.querySelector("#ob-classroom-finish-btn")?.addEventListener("click", () => {
    onboardingClassroomFlow = false;
    settings.initialSetupCompleted = true;
    onboardingOpen = false;
    applyClassroomMode(true, true);
    render();
  });

  app.querySelector("#ob-personal-btn")?.addEventListener("click", () => {
    onboardingClassroomFlow = false;
    settings.classroomMode = false;
    onboardingStep = 2;
    render();
  });

  bindCycleControl(app.querySelector("#ob-theme-cycle-btn"), (delta) => {
    const order: readonly ThemeId[] = [
      "natural",
      "dark",
      "pastel",
      "sakura",
      "summer",
      "autumn",
      "snow",
      "matcha",
      "lavender",
      "ocean",
      "daily",
    ];
    settings.theme = cycleValue(order, settings.theme, delta);
    applyThemeImmediately(settings.theme);
    saveSettings();
    render();
  });

  const obKeycapRow = app.querySelector<HTMLElement>("#ob-keycap-row");
  if (obKeycapRow) {
    obKeycapRow.addEventListener("mouseenter", () => {
      showSettingsKeycapPreview();
    });
    obKeycapRow.addEventListener("mouseleave", () => {
      destroySettingsKeycapPreview();
    });
  } else {
    destroySettingsKeycapPreview();
  }

  bindCycleControl(app.querySelector("#ob-keycap-style-cycle-btn"), (delta) => {
    settings.keycapStyle = cycleValue(KEYCAP_STYLES, settings.keycapStyle, delta);
    saveSettings();
    const labelEl = app.querySelector("#ob-keycap-style-cycle-btn strong");
    if (labelEl) labelEl.textContent = keycapStyleLabel(settings.keycapStyle);
    showSettingsKeycapPreview();
  });

  bindCycleControl(app.querySelector("#ob-course-cycle-btn"), () => {
    settings.showCourseMenu = !settings.showCourseMenu;
    saveSettings();
    render();
  });

  bindCycleControl(app.querySelector("#ob-fj-cycle-btn"), () => {
    settings.requireFJStart = !settings.requireFJStart;
    saveSettings();
    render();
  });

  bindCycleControl(app.querySelector("#ob-trainer-cycle-btn"), () => {
    settings.personalTrainerEnabled = !settings.personalTrainerEnabled;
    saveSettings();
    render();
  });

  bindCycleControl(app.querySelector("#ob-avatar-cycle-btn"), (delta) => {
    const order: readonly AvatarDisplayMode[] = ["both", "no-title", "no-play", "off"];
    settings.avatarMode = cycleValue(order, settings.avatarMode, delta);
    saveSettings();
    syncAvatarStage();
    render();
  });

  bindCycleControl(app.querySelector("#ob-sound-cycle-btn"), () => {
    settings.soundEnabled = !settings.soundEnabled;
    sound.enabled = settings.soundEnabled;
    saveSettings();
    render();
  });

  bindCycleControl(app.querySelector("#ob-demo-cycle-btn"), () => {
    settings.demoEnabled = !settings.demoEnabled;
    saveSettings();
    render();
  });

  bindCycleControl(app.querySelector("#ob-idle-cycle-btn"), (delta) => {
    const order: readonly GameSettings["demoIdleMinutes"][] = [1, 2, 3, 5, 10];
    settings.demoIdleMinutes = cycleValue(order, settings.demoIdleMinutes, delta);
    saveSettings();
    render();
  });

  bindCycleControl(app.querySelector("#ob-gaze-cycle-btn"), () => {
    settings.gazeCheckEnabled = !settings.gazeCheckEnabled;
    obGazeStatus = "";
    saveSettings();
    render();
  });

  app.querySelector("#ob-gaze-reset-perm-btn")?.addEventListener("click", () => {
    void handleResetCameraPermission("onboarding");
  });

  app.querySelector("#ob-gaze-win-settings-btn")?.addEventListener("click", () => {
    void handleOpenWindowsCameraSettings("onboarding");
  });

  bindCycleControl(app.querySelector("#ob-update-cycle-btn"), () => {
    settings.autoCheckUpdate = !settings.autoCheckUpdate;
    saveSettings();
    render();
  });

  app.querySelector("#ob-prev-btn")?.addEventListener("click", () => {
    destroySettingsKeycapPreview();
    if (onboardingStep > 1) {
      onboardingStep = (onboardingStep - 1) as typeof onboardingStep;
      render();
    }
  });

  app.querySelector("#ob-next-btn")?.addEventListener("click", () => {
    destroySettingsKeycapPreview();
    if (onboardingStep < totalSteps) {
      onboardingStep = (onboardingStep + 1) as typeof onboardingStep;
      render();
    }
  });

  app.querySelector("#ob-finish-btn")?.addEventListener("click", () => {
    finishPersonalSetup();
  });
}

function renderCourse() {
  const cleared = new Set(loadRabCleared());
  const nextNumber =
    rabLessons.find((l) => !cleared.has(l.number))?.number ?? rabLessons[0].number;

  app.innerHTML = `
    <div class="card">
      <div class="header">
        <div class="title-wrap">
          <h1>キーボード講座</h1>
          <p>クリア済み: ${cleared.size} / ${rabLessons.length} 講</p>
        </div>
      </div>

      <div class="course-grid">
        ${rabLessons
          .map((l) => {
            const isDone = cleared.has(l.number);
            const numLabel = `第${String(l.number).padStart(2, "0")}講`;
            return `
            <button class="course-item ${isDone ? "done" : ""}" data-rab="${l.number}">
              <div class="course-item-top">
                <span class="course-num">${numLabel}</span>
                ${isDone ? `<span class="course-done-badge">クリア</span>` : ""}
              </div>
              <div class="course-title">${escapeHtml(l.title)}</div>
              <div class="course-desc">${escapeHtml(l.description)}</div>
            </button>`;
          })
          .join("")}
      </div>

      <div class="result-actions" style="margin-top: 16px;">
        <button class="secondary-btn" id="course-back-btn">タイトルへ戻る</button>
        <button class="primary-btn" id="course-next-btn">
          第${String(nextNumber).padStart(2, "0")}講からスタート
        </button>
      </div>
    </div>
  `;

  app.querySelectorAll<HTMLButtonElement>("[data-rab]").forEach((btn) => {
    btn.addEventListener("click", () => {
      startRabLesson(Number(btn.dataset.rab));
    });
  });

  app.querySelector("#course-back-btn")?.addEventListener("click", () => {
    screen = "title";
    render();
  });

  app.querySelector("#course-next-btn")?.addEventListener("click", () => {
    startRabLesson(nextNumber);
  });
}

const THEME_META: Record<ThemeId, { label: string; swatches: [string, string, string, string, string] }> = {
  natural: {
    label: "ナチュラル",
    swatches: ["#ffffff", "#f1f5f9", "#0284c7", "#059669", "#0f172a"],
  },
  dark: {
    label: "ダーク",
    swatches: ["#0f172a", "#162033", "#38bdf8", "#34d399", "#f1f5f9"],
  },
  pastel: {
    label: "パステル",
    swatches: ["#fff5eb", "#ffd8be", "#f472b6", "#fbbf24", "#6ee7b7"],
  },
  sakura: {
    label: "サクラ",
    swatches: ["#fff1f5", "#fbcfe8", "#f472b6", "#db2777", "#86efac"],
  },
  summer: {
    label: "サマー",
    swatches: ["#ffffff", "#e0f2fe", "#38bdf8", "#0284c7", "#1d4ed8"],
  },
  autumn: {
    label: "オータム",
    swatches: ["#fef3c7", "#fbbf24", "#f97316", "#dc2626", "#7c2d12"],
  },
  snow: {
    label: "スノー",
    swatches: ["#ffffff", "#edf3fa", "#cbd8e6", "#4f8fd0", "#0d9488"],
  },
  matcha: {
    label: "抹茶",
    swatches: ["#f7faf3", "#e3efe0", "#4d7c4f", "#84a98c", "#2d4739"],
  },
  lavender: {
    label: "ラベンダー",
    swatches: ["#faf7ff", "#ede9fe", "#8b5cf6", "#c084fc", "#4c1d95"],
  },
  ocean: {
    label: "オーシャン",
    swatches: ["#0c1f36", "#163354", "#38bdf8", "#2dd4bf", "#e0f2fe"],
  },
  daily: {
    label: "日替わり",
    swatches: ["#38bdf8", "#f472b6", "#fbbf24", "#4d7c4f", "#8b5cf6"],
  },
};

function updateViewportScale() {
  const baseW = 1120;
  const baseH = 700;
  const scale = Math.max(0.9, Math.min(window.innerWidth / baseW, window.innerHeight / baseH, 1.38));
  document.documentElement.style.setProperty("--ui-scale", scale.toFixed(4));
}

function renderSettings() {
  const prevScrollTop = app.querySelector<HTMLElement>(".settings-card")?.scrollTop ?? 0;
  const targetScrollTop = prevScrollTop > 0 ? prevScrollTop : savedSettingsScrollTop;
  savedSettingsScrollTop = 0;
  const selectedTheme = THEME_META[settings.theme];
  const trainerHistoryCount = loadTrainerHistory().length;
  const locked = settings.classroomMode;

  app.innerHTML = `
    <div class="card settings-card">
      <div class="header settings-sticky-header">
        <div class="settings-title-left">
          <button
            class="settings-back-icon-btn"
            id="settings-back-btn"
            type="button"
            title="タイトルへ戻る"
            aria-label="タイトルへ戻る"
          >
            <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <path d="M19 12H5"></path>
              <path d="M12 19l-7-7 7-7"></path>
            </svg>
          </button>
          <div class="title-wrap">
            <h1>設定</h1>
            <p>利用モード・表示・メニュー・デモ再生・データの管理</p>
          </div>
        </div>
        <span class="version-badge">v${escapeHtml(pkg.version)}</span>
      </div>

      <div class="settings-list">
        <div class="settings-section-title">利用モード</div>

        <label class="settings-item" for="toggle-classroom-mode">
          <div class="settings-item-info">
            <div class="settings-item-title">教室モード</div>
            <div class="settings-item-desc">
              共用パソコン向けの設定です。ON にすると基礎練習 ON・効果音 OFF・トレーナー OFF・テーマ固定・待機デモ OFF・自動アップデート OFF へ切り替わり、一部設定がロックされます
            </div>
          </div>
          <span class="switch">
            <input type="checkbox" id="toggle-classroom-mode" ${settings.classroomMode ? "checked" : ""} />
            <span class="switch-slider"></span>
          </span>
        </label>

        <div class="settings-section-title">表示・サウンド</div>

        <label class="settings-item ${locked ? "settings-item-locked" : ""}" for="toggle-sound">
          <div class="settings-item-info">
            <div class="settings-item-title">効果音</div>
            <div class="settings-item-desc">
              ${locked ? "教室モード中は OFF に固定されています" : "打鍵音・変換音・確定音・演出音を鳴らします"}
            </div>
          </div>
          <span class="switch">
            <input type="checkbox" id="toggle-sound" ${settings.soundEnabled ? "checked" : ""} ${locked ? "disabled" : ""} />
            <span class="switch-slider"></span>
          </span>
        </label>

        <label class="settings-item" for="toggle-fullscreen">
          <div class="settings-item-info">
            <div class="settings-item-title">フルスクリーン表示</div>
            <div class="settings-item-desc">画面いっぱいに表示します。F11 キーでも切替できます</div>
          </div>
          <span class="switch">
            <input type="checkbox" id="toggle-fullscreen" ${fullscreenActive ? "checked" : ""} />
            <span class="switch-slider"></span>
          </span>
        </label>

        <div class="settings-item settings-item-theme ${locked ? "settings-item-locked" : ""}">
          <div class="settings-item-info">
            <div class="settings-item-title">カラーテーマ</div>
            <div class="settings-item-desc">
              ${
                locked
                  ? "教室モード中は「ナチュラル」に固定されています"
                  : "画面の配色を変更します"
              }
            </div>
          </div>
          <div class="theme-control-wrap">
            <div class="theme-color-bar" aria-label="${escapeHtml(selectedTheme.label)}のカラーイメージ">
              ${selectedTheme.swatches
                .map((c) => `<span class="theme-swatch" style="background: ${c}"></span>`)
                .join("")}
            </div>
            <button class="toggle-chip theme-switch-btn" id="theme-cycle-btn" ${locked ? "disabled" : ""}>
              <strong>${escapeHtml(selectedTheme.label)}</strong>
            </button>
          </div>
        </div>

        <div class="settings-item settings-item-theme ${locked ? "settings-item-locked" : ""}" id="settings-avatar-row">
          <div class="settings-item-info">
            <div class="settings-item-title">キャラクター表示</div>
            <div class="settings-item-desc">
              ${
                locked
                  ? "教室モード中は「タイトル非表示」に固定されています"
                  : "左右に表示する応援キャラクターの表示方法を切り替えます"
              }
            </div>
          </div>
          <button class="toggle-chip theme-switch-btn" id="avatar-mode-cycle-btn" ${locked ? "disabled" : ""}>
            <strong>${escapeHtml(avatarModeLabel(settings.avatarMode))}</strong>
          </button>
        </div>

        <div class="settings-section-title">練習メニュー・トレーナー</div>

        <label class="settings-item ${locked ? "settings-item-locked" : ""}" for="toggle-show-keyboard">
          <div class="settings-item-info">
            <div class="settings-item-title">キーボード表示</div>
            <div class="settings-item-desc">
              ${
                locked
                  ? "教室モード中は「ON」に固定されています"
                  : "OFF にするとプレイ画面のキーボードガイドを非表示にします"
              }
            </div>
          </div>
          <span class="switch">
            <input type="checkbox" id="toggle-show-keyboard" ${settings.showKeyboard ? "checked" : ""} ${locked ? "disabled" : ""} />
            <span class="switch-slider"></span>
          </span>
        </label>

        <label class="settings-item ${locked ? "settings-item-locked" : ""}" for="toggle-finger-color-kb">
          <div class="settings-item-info">
            <div class="settings-item-title">キーボードの指ごと色分け</div>
            <div class="settings-item-desc">
              ${
                locked
                  ? "教室モード中は「ON」に固定されています"
                  : "プレイ画面のキーボードを担当する指ごとに色分けして表示します"
              }
            </div>
          </div>
          <span class="switch">
            <input type="checkbox" id="toggle-finger-color-kb" ${settings.fingerColorKeyboard ? "checked" : ""} ${locked ? "disabled" : ""} />
            <span class="switch-slider"></span>
          </span>
        </label>

        <div class="settings-item settings-item-theme ${locked ? "settings-item-locked" : ""}" id="settings-keycap-row">
          <div class="settings-item-info">
            <div class="settings-item-title">キートップデザイン</div>
            <div class="settings-item-desc">
              ${
                locked
                  ? "教室モード中は「スタンダード」に固定されています"
                  : "テーマの色を活かしながら、キーの立体感や質感を着せ替えます"
              }
            </div>
          </div>
          <button class="toggle-chip theme-switch-btn" id="keycap-style-cycle-btn" type="button" ${locked ? "disabled" : ""}>
            <strong>${escapeHtml(keycapStyleLabel(settings.keycapStyle))}</strong>
          </button>
        </div>

        <label class="settings-item" for="toggle-fj-start">
          <div class="settings-item-info">
            <div class="settings-item-title">F・J キーでスタート</div>
            <div class="settings-item-desc">
              プレイ開始前に F と J を押してからカウントダウンを始めます。ホームポジション練習では常に ON、基礎練習では常に OFF です
            </div>
          </div>
          <span class="switch">
            <input type="checkbox" id="toggle-fj-start" ${settings.requireFJStart ? "checked" : ""} />
            <span class="switch-slider"></span>
          </span>
        </label>

        <div class="settings-item settings-item-demo">
          <div class="demo-settings-header">
            <div class="settings-item-info">
              <div class="settings-item-title">Webカメラ視線チェック</div>
              <div class="settings-item-desc">
                プレイ中の視線をチェックします。映像は端末内でのみ解析され、保存・送信されません
              </div>
            </div>
            <div class="demo-settings-header-actions">
              <button class="secondary-btn demo-play-btn" id="settings-gaze-test-btn" type="button">
                ${gazeSettingsTesting ? "テスト終了" : "カメラ確認"}
              </button>
              <label class="switch" for="toggle-gaze-check" title="視線チェックの ON/OFF">
                <input type="checkbox" id="toggle-gaze-check" ${settings.gazeCheckEnabled ? "checked" : ""} />
                <span class="switch-slider"></span>
              </label>
            </div>
          </div>

          <div class="demo-chip-row">
            <button class="toggle-chip" id="gaze-sensitivity-chip" type="button">
              <span class="chip-label">判定感度</span>
              <strong>${escapeHtml(gazeSensitivityLabel(settings.gazeSensitivity))}</strong>
            </button>
            ${
              gazeVideoDevices.length > 1
                ? `<button class="toggle-chip" id="gaze-device-chip" type="button">
                    <span class="chip-label">カメラ</span>
                    <strong>${escapeHtml(
                      (() => {
                        const found = gazeVideoDevices.find((d) => d.deviceId === settings.gazeDeviceId);
                        if (!found) return "既定のカメラ";
                        return found.label || `カメラ ${gazeVideoDevices.indexOf(found) + 1}`;
                      })()
                    )}</strong>
                  </button>`
                : ""
            }
            <button class="secondary-btn gaze-aux-btn" id="settings-gaze-reset-perm-btn" type="button">
              権限をリセット
            </button>
            <button class="secondary-btn gaze-aux-btn" id="settings-gaze-win-settings-btn" type="button">
              Windowsのカメラ設定
            </button>
          </div>

          ${
            gazeSettingsTesting
              ? `<div class="gaze-test-box">
                  <video id="settings-gaze-video" class="gaze-test-video" autoplay muted playsinline></video>
                  <div class="gaze-test-info">
                    <span class="gaze-live-badge gaze-away" id="settings-gaze-live-badge">基準をあわせています...</span>
                    <button class="secondary-btn" id="settings-gaze-recalib-btn" type="button">基準をあわせ直す</button>
                  </div>
                </div>`
              : ""
          }
          ${
            gazeSettingsStatus
              ? `<div class="gaze-settings-status">${escapeHtml(gazeSettingsStatus)}</div>`
              : ""
          }
        </div>

        <label class="settings-item ${locked ? "settings-item-locked" : ""}" for="toggle-course-menu">
          <div class="settings-item-info">
            <div class="settings-item-title">基礎練習メニュー表示</div>
            <div class="settings-item-desc">
              ${
                locked
                  ? "教室モード中は ON に固定されています"
                  : "OFF にするとタイトル画面から 01〜08 の基礎練習を隠します"
              }
            </div>
          </div>
          <span class="switch">
            <input type="checkbox" id="toggle-course-menu" ${settings.showCourseMenu ? "checked" : ""} ${locked ? "disabled" : ""} />
            <span class="switch-slider"></span>
          </span>
        </label>

        <label class="settings-item ${locked ? "settings-item-locked" : ""}" for="toggle-endless-option">
          <div class="settings-item-info">
            <div class="settings-item-title">エンドレスモード表示</div>
            <div class="settings-item-desc">
              ${
                locked
                  ? "教室モード中は OFF に固定されています"
                  : "ON にすると時間設定でエンドレスを選べるようになります"
              }
            </div>
          </div>
          <span class="switch">
            <input type="checkbox" id="toggle-endless-option" ${settings.endlessOptionEnabled ? "checked" : ""} ${locked ? "disabled" : ""} />
            <span class="switch-slider"></span>
          </span>
        </label>

        <div class="settings-item settings-item-update">
          <div class="settings-item-info">
            <div class="settings-item-title">パーソナルトレーナーモード</div>
            <div class="settings-item-desc">
              ${
                settings.classroomMode
                  ? "教室モードでは USB メモリを認識して個人の練習記録を保存します（共有PCには残りません）"
                  : "苦手キー分析・成長の記録・AI特訓プロンプト作成を利用できます"
              }
            </div>
            ${
              !settings.classroomMode && usbImportStatus
                ? `<div class="usb-import-status">${escapeHtml(usbImportStatus)}</div>`
                : ""
            }
          </div>
          <div class="demo-settings-header-actions">
            ${
              !settings.classroomMode
                ? `<button
                    class="secondary-btn usb-import-btn"
                    id="settings-import-usb-btn"
                    title="教室用USBメモリからパーソナルデータを取り込む"
                  >
                    USBから取り込む
                  </button>`
                : ""
            }
            <button
              class="secondary-btn exit-btn trainer-delete-btn"
              id="settings-clear-trainer-btn"
              ${trainerHistoryCount === 0 || (settings.classroomMode && !usbActiveDrive) ? "disabled" : ""}
            >
              履歴を削除
            </button>
            <label class="switch" for="toggle-personal-trainer" title="パーソナルトレーナーの ON/OFF">
              <input type="checkbox" id="toggle-personal-trainer" ${settings.personalTrainerEnabled ? "checked" : ""} />
              <span class="switch-slider"></span>
            </label>
          </div>
        </div>

        <div class="settings-section-title">デモ再生</div>

        <div class="settings-item settings-item-demo">
          <div class="demo-settings-header">
            <div class="settings-item-info">
              <div class="settings-item-title">単語入力デモ再生</div>
              <div class="settings-item-desc">タイトル画面を放置すると自動でデモを再生します</div>
            </div>
            <div class="demo-settings-header-actions">
              <button class="secondary-btn demo-play-btn" id="demo-play-now-btn">今すぐ再生</button>
              <label class="switch" for="toggle-demo-enabled" title="デモ自動再生の ON/OFF">
                <input type="checkbox" id="toggle-demo-enabled" ${settings.demoEnabled ? "checked" : ""} />
                <span class="switch-slider"></span>
              </label>
            </div>
          </div>

          <div class="demo-chip-row">
            <button class="toggle-chip" id="demo-idle-chip">
              <span class="chip-label">放置時間</span>
              <strong>${settings.demoIdleMinutes}分</strong>
            </button>
            <button class="toggle-chip" id="demo-speed-chip">
              <span class="chip-label">入力速度</span>
              <strong>${escapeHtml(demoSpeedLabel(settings.demoSpeed))}</strong>
            </button>
            <button
              class="toggle-chip"
              id="demo-typo-chip"
              ${settings.demoSpeed === "trainer" && settings.personalTrainerEnabled ? "disabled data-tooltip=\"「あなたの実力」選択中は、平均ミス率と苦手キー傾向が自動適用されます\"" : ""}
            >
              <span class="chip-label">ミス率</span>
              <strong>${
                settings.demoSpeed === "trainer" && settings.personalTrainerEnabled
                  ? "あなたの実力"
                  : escapeHtml(demoTypoRateLabel(settings.demoTypoRate))
              }</strong>
            </button>
          </div>
        </div>

        <div class="settings-section-title">データ・アップデート</div>

        <div class="settings-item settings-item-update">
          <div class="settings-item-info">
            <div class="settings-item-title">お題エディタ</div>
            <div class="settings-item-desc">
              wordsets フォルダへオリジナルの単語セットを追加・編集できます（読み込み中：${externalWordSets.length}セット）
            </div>
          </div>
          <button class="secondary-btn update-check-btn" id="open-editor-btn">お題エディタを開く</button>
        </div>

        <div class="settings-item settings-item-demo">
          <div class="demo-settings-header">
            <div class="settings-item-info">
              <div class="settings-item-title">オンラインアップデート</div>
              <div class="settings-item-desc">
                現在のバージョン：v${escapeHtml(pkg.version)}${updateStatus ? ` ／ ${escapeHtml(updateStatus)}` : ""}
              </div>
            </div>
            <button class="secondary-btn update-check-btn" id="check-update-btn" ${checkingUpdate ? "disabled" : ""}>
              ${checkingUpdate ? "確認中..." : "更新を確認"}
            </button>
          </div>
          <label class="settings-sub-row ${locked ? "settings-item-locked" : ""}" for="toggle-auto-update">
            <span class="settings-sub-label">
              ${locked ? "起動時に自動で更新を確認する：教室モード中は OFF 固定" : "起動時に自動で更新を確認する"}
            </span>
            <span class="switch">
              <input type="checkbox" id="toggle-auto-update" ${settings.autoCheckUpdate ? "checked" : ""} ${locked ? "disabled" : ""} />
              <span class="switch-slider"></span>
            </span>
          </label>
          ${
            IS_DEV_BUILD
              ? `<div class="settings-sub-row">
                  <span class="settings-sub-label">
                    設定とローカルデータを初期化（次回起動時に初期設定ポップアップを表示）
                  </span>
                  <button class="secondary-btn update-check-btn" id="dev-reset-init-btn" type="button">
                    初期化
                  </button>
                </div>`
              : ""
          }
        </div>
      </div>
    </div>
  `;

  const nextSettingsCard = app.querySelector<HTMLElement>(".settings-card");
  if (nextSettingsCard && targetScrollTop > 0) {
    nextSettingsCard.scrollTop = targetScrollTop;
  }

  const avatarRow = app.querySelector<HTMLElement>("#settings-avatar-row");
  avatarRow?.addEventListener("mouseenter", () => {
    showSettingsAvatarPreview();
  });
  avatarRow?.addEventListener("mouseleave", () => {
    destroySettingsAvatarPreview();
  });

  const keycapRow = app.querySelector<HTMLElement>("#settings-keycap-row");
  keycapRow?.addEventListener("mouseenter", () => {
    showSettingsKeycapPreview();
  });
  keycapRow?.addEventListener("mouseleave", () => {
    destroySettingsKeycapPreview();
  });

  app.querySelector<HTMLInputElement>("#toggle-classroom-mode")?.addEventListener("change", (ev) => {
    const enabled = (ev.target as HTMLInputElement).checked;
    applyClassroomMode(enabled);
    render();
  });

  if (!locked) {
    app.querySelector<HTMLInputElement>("#toggle-sound")?.addEventListener("change", (ev) => {
      settings.soundEnabled = (ev.target as HTMLInputElement).checked;
      sound.enabled = settings.soundEnabled;
      saveSettings();
    });

    bindCycleControl(
      app.querySelector("#theme-cycle-btn"),
      (delta) => {
        settings.theme = cycleValue(
          [
            "natural",
            "dark",
            "pastel",
            "sakura",
            "summer",
            "autumn",
            "snow",
            "matcha",
            "lavender",
            "ocean",
            "daily",
          ] as const,
          settings.theme,
          delta
        );
        applyThemeImmediately(settings.theme);
        saveSettings();
        render();
      },
      false
    );

    bindCycleControl(
      app.querySelector("#avatar-mode-cycle-btn"),
      (delta) => {
        settings.avatarMode = cycleValue(
          ["both", "no-title", "no-play", "off"] as const,
          settings.avatarMode,
          delta
        );
        saveSettings();
        syncAvatarStage();
        render();
      },
      false
    );

    app.querySelector<HTMLInputElement>("#toggle-fj-start")?.addEventListener("change", (ev) => {
      settings.requireFJStart = (ev.target as HTMLInputElement).checked;
      saveSettings();
    });

    app.querySelector<HTMLInputElement>("#toggle-course-menu")?.addEventListener("change", (ev) => {
      settings.showCourseMenu = (ev.target as HTMLInputElement).checked;
      saveSettings();
    });

    app.querySelector<HTMLInputElement>("#toggle-endless-option")?.addEventListener("change", (ev) => {
      settings.endlessOptionEnabled = (ev.target as HTMLInputElement).checked;
      if (!settings.endlessOptionEnabled && settings.timeLimitMinutes === 0) {
        settings.timeLimitMinutes = DEFAULT_SETTINGS.timeLimitMinutes;
        settings.questionCount = DEFAULT_SETTINGS.questionCount;
      }
      saveSettings();
    });
  }

  app.querySelector<HTMLInputElement>("#toggle-personal-trainer")?.addEventListener("change", (ev) => {
    settings.personalTrainerEnabled = (ev.target as HTMLInputElement).checked;
    if (!settings.personalTrainerEnabled && settings.demoSpeed === "trainer") {
      settings.demoSpeed = DEFAULT_SETTINGS.demoSpeed;
    }
    saveSettings(true);
    syncUsbPolling();
    void tryLoadExternalWordSets();
    render();
  });

  app.querySelector<HTMLButtonElement>("#settings-import-usb-btn")?.addEventListener("click", () => {
    void openManualUsbImportFlow();
  });

  app.querySelector<HTMLButtonElement>("#settings-clear-trainer-btn")?.addEventListener("click", () => {
    if (!window.confirm("パーソナルトレーナーの練習履歴をすべて削除しますか？")) return;
    clearTrainerHistory();
    usbImportStatus = "";
    syncUsbPolling();
    render();
  });

  app.querySelector<HTMLInputElement>("#toggle-show-keyboard")?.addEventListener("change", (ev) => {
    if (settings.classroomMode) return;
    settings.showKeyboard = (ev.target as HTMLInputElement).checked;
    saveSettings();
  });

  app.querySelector<HTMLInputElement>("#toggle-finger-color-kb")?.addEventListener("change", (ev) => {
    if (settings.classroomMode) return;
    settings.fingerColorKeyboard = (ev.target as HTMLInputElement).checked;
    saveSettings();
    if (document.getElementById("settings-keycap-preview")) {
      showSettingsKeycapPreview();
    }
  });

  bindCycleControl(app.querySelector("#keycap-style-cycle-btn"), (delta) => {
    if (settings.classroomMode) return;
    settings.keycapStyle = cycleValue(KEYCAP_STYLES, settings.keycapStyle, delta);
    saveSettings();
    const labelEl = app.querySelector("#keycap-style-cycle-btn strong");
    if (labelEl) labelEl.textContent = keycapStyleLabel(settings.keycapStyle);
    showSettingsKeycapPreview();
  });

  app.querySelector<HTMLInputElement>("#toggle-gaze-check")?.addEventListener("change", (ev) => {
    settings.gazeCheckEnabled = (ev.target as HTMLInputElement).checked;
    cameraTempMuted = false;
    gazeSettingsStatus = "";
    saveSettings();
  });

  bindCycleControl(app.querySelector("#gaze-sensitivity-chip"), (delta) => {
    const order: readonly GazeSensitivity[] = ["gentle", "normal", "strict"];
    settings.gazeSensitivity = cycleValue(order, settings.gazeSensitivity, delta);
    gazeTracker.setSensitivity(settings.gazeSensitivity);
    saveSettings();
    render();
  });

  bindCycleControl(app.querySelector("#gaze-device-chip"), (delta) => {
    if (gazeVideoDevices.length <= 1) return;
    const ids = ["", ...gazeVideoDevices.map((d) => d.deviceId)];
    settings.gazeDeviceId = cycleValue(ids, settings.gazeDeviceId, delta);
    saveSettings();
    if (gazeSettingsTesting) {
      stopAllGaze();
    }
    render();
  });

  app.querySelector<HTMLButtonElement>("#settings-gaze-test-btn")?.addEventListener("click", () => {
    if (gazeSettingsTesting) {
      stopAllGaze();
      gazeSettingsStatus = "";
      render();
      return;
    }
    gazeSettingsTesting = true;
    gazeSettingsStatus = "カメラを起動しています...";
    render();
    void (async () => {
      const videoEl = document.getElementById("settings-gaze-video") as HTMLVideoElement | null;
      const started = await gazeTracker.start({
        deviceId: settings.gazeDeviceId || undefined,
        videoEl,
        sensitivity: settings.gazeSensitivity,
      });
      if (!gazeSettingsTesting || screen !== "settings") {
        gazeTracker.stop();
        return;
      }
      if (!started) {
        gazeSettingsTesting = false;
        gazeSettingsStatus = gazeTracker.getLastError() || "カメラを起動できませんでした。";
        render();
        return;
      }
      gazeVideoDevices = await gazeTracker.listVideoDevices();
      gazeSettingsStatus = "画面を見たまま 1.5 秒ほどお待ちください...";
      const statusEl = app.querySelector<HTMLElement>(".gaze-settings-status");
      if (statusEl) statusEl.textContent = gazeSettingsStatus;
      const ok = await gazeTracker.calibrate(1500, 4500);
      if (!gazeSettingsTesting || screen !== "settings") return;
      gazeSettingsStatus = ok
        ? "基準あわせ完了！画面を見たりキーボードを見たりして反応を確認できます。"
        : "顔がうまく検出できませんでした。明るい場所で正面を向いてお試しください。";
      const statusEl2 = app.querySelector<HTMLElement>(".gaze-settings-status");
      if (statusEl2) statusEl2.textContent = gazeSettingsStatus;
    })();
  });

  app.querySelector<HTMLButtonElement>("#settings-gaze-recalib-btn")?.addEventListener("click", () => {
    if (!gazeSettingsTesting || !gazeTracker.isRunning()) return;
    gazeSettingsStatus = "画面を見たまま 1.5 秒ほどお待ちください...";
    const statusEl = app.querySelector<HTMLElement>(".gaze-settings-status");
    if (statusEl) statusEl.textContent = gazeSettingsStatus;
    void (async () => {
      const ok = await gazeTracker.calibrate(1500, 4500);
      if (!gazeSettingsTesting || screen !== "settings") return;
      gazeSettingsStatus = ok
        ? "基準をあわせ直しました！"
        : "顔がうまく検出できませんでした。正面を向いてもう一度お試しください。";
      const statusEl2 = app.querySelector<HTMLElement>(".gaze-settings-status");
      if (statusEl2) statusEl2.textContent = gazeSettingsStatus;
    })();
  });

  app.querySelector<HTMLButtonElement>("#settings-gaze-reset-perm-btn")?.addEventListener("click", () => {
    void handleResetCameraPermission("settings");
  });

  app.querySelector<HTMLButtonElement>("#settings-gaze-win-settings-btn")?.addEventListener("click", () => {
    void handleOpenWindowsCameraSettings("settings");
  });

  app.querySelector<HTMLInputElement>("#toggle-fullscreen")?.addEventListener("change", (ev) => {
    void toggleFullscreen((ev.target as HTMLInputElement).checked);
  });

  if (!locked) {
    app.querySelector<HTMLInputElement>("#toggle-auto-update")?.addEventListener("change", (ev) => {
      settings.autoCheckUpdate = (ev.target as HTMLInputElement).checked;
      saveSettings();
    });
  }

  app.querySelector<HTMLInputElement>("#toggle-demo-enabled")?.addEventListener("change", (ev) => {
    settings.demoEnabled = (ev.target as HTMLInputElement).checked;
    saveSettings();
  });

  app.querySelector<HTMLButtonElement>("#demo-play-now-btn")?.addEventListener("click", () => {
    savedSettingsScrollTop = app.querySelector<HTMLElement>(".settings-card")?.scrollTop ?? 0;
    startDemo(true);
  });

  bindCycleControl(
    app.querySelector("#demo-idle-chip"),
    (delta) => {
      settings.demoIdleMinutes = cycleValue([1, 2, 3, 5, 10] as const, settings.demoIdleMinutes, delta);
      saveSettings();
      render();
    },
    false
  );

  bindCycleControl(
    app.querySelector("#demo-speed-chip"),
    (delta) => {
      const order: readonly GameSettings["demoSpeed"][] = settings.personalTrainerEnabled
        ? [...DEMO_SPEED_TIERS, "random", "trainer"]
        : [...DEMO_SPEED_TIERS, "random"];
      settings.demoSpeed = cycleValue(order, settings.demoSpeed, delta);
      saveSettings();
      render();
    },
    false
  );

  if (!(settings.demoSpeed === "trainer" && settings.personalTrainerEnabled)) {
    bindCycleControl(
      app.querySelector("#demo-typo-chip"),
      (delta) => {
        const order: readonly DemoTypoRate[] = [...DEMO_TYPO_RATES, "random"];
        settings.demoTypoRate = cycleValue(order, settings.demoTypoRate, delta);
        saveSettings();
        render();
      },
      false
    );
  }

  app.querySelector<HTMLButtonElement>("#open-editor-btn")?.addEventListener("click", () => {
    stopAllGaze();
    gazeSettingsStatus = "";
    openEditorScreen();
  });

  app.querySelector<HTMLButtonElement>("#check-update-btn")?.addEventListener("click", () => {
    void checkForAppUpdate(true);
  });

  if (IS_DEV_BUILD) {
    app.querySelector<HTMLButtonElement>("#dev-reset-init-btn")?.addEventListener("click", () => {
      if (
        !window.confirm(
          "設定とローカルデータを初期化しますか？\n次回起動時に初期設定ポップアップが表示されます。"
        )
      ) {
        return;
      }
      try {
        localStorage.clear();
      } catch {
        // ignore
      }
      updateStatus = "初期化しました（次回起動時に初期設定が表示されます）";
      render();
    });
  }

  app.querySelector("#settings-back-btn")?.addEventListener("click", () => {
    stopAllGaze();
    gazeSettingsStatus = "";
    savedSettingsScrollTop = 0;
    screen = "title";
    render();
  });
}

function openEditorScreen(selectName?: string) {
  editorStatus = "";
  const target =
    selectName !== undefined
      ? externalWordSets.find((s) => s.name === selectName)
      : externalWordSets[0];
  if (target) {
    editorSelectedName = target.name;
    editorSetName = target.name;
    editorEntries = target.phrases.map((p) => ({
      kana: p.chunks.map((c) => c.kana).join(""),
      display: p.chunks.map((c) => c.display).join(""),
    }));
  } else {
    editorSelectedName = "";
    editorSetName = "";
    editorEntries = [];
  }
  screen = "editor";
  render();
}

function renderEditor() {
  app.innerHTML = `
    <div class="card editor-card">
      <div class="header">
        <div class="title-wrap">
          <h1>お題エディタ</h1>
          <p>保存先: ${escapeHtml(wordsetsDirPath || "実行ファイル配下の wordsets フォルダ")}</p>
        </div>
        <div class="editor-top-actions">
          <button
            class="secondary-btn tooltip-below"
            id="editor-new-btn"
            data-tooltip="入力欄をクリアして新しい単語セットを作成します。.csv / .txt / .json のドラッグ＆ドロップでも追加できます"
          >＋ 新規セット</button>
          <button
            class="secondary-btn"
            id="editor-back-btn"
          >${launchedAsEditor ? "本編へ" : "戻る"}</button>
        </div>
      </div>

      <div class="editor-layout">
        <div class="editor-sidebar">
          <div class="editor-sidebar-title">登録済みセット（${externalWordSets.length}）</div>
          <div class="editor-set-list">
            ${
              externalWordSets.length > 0
                ? externalWordSets
                    .map(
                      (s) => `
                  <button
                    class="editor-set-item ${editorSelectedName === s.name ? "active" : ""}"
                    data-edit-set="${escapeHtml(s.name)}"
                    title="クリックして「${escapeHtml(s.name)}」を読み込みます"
                  >
                    <span>${escapeHtml(s.name)}</span>
                    <small>${s.phrases.length}問</small>
                  </button>`
                    )
                    .join("")
                : `<div class="editor-empty-hint">まだ外部セットがありません。<br>右側から作成して保存してください。</div>`
            }
          </div>
        </div>

        <div class="editor-main">
          <div class="editor-name-row">
            <label for="editor-set-name">セット名</label>
            <input
              type="text"
              id="editor-set-name"
              class="editor-input"
              placeholder="例：パソコン用語、地元グルメ"
              value="${escapeHtml(editorSetName)}"
            />
          </div>

          <div class="editor-add-row">
            <input
              type="text"
              id="editor-kana-input"
              class="editor-input"
              placeholder="よみがな（例：くりっく）"
            />
            <input
              type="text"
              id="editor-disp-input"
              class="editor-input"
              placeholder="表示（例：クリック）"
            />
            <button
              class="secondary-btn editor-add-btn tooltip-right"
              id="editor-add-btn"
              data-tooltip="入力したよみがなと表示を一覧に追加します"
            >追加</button>
          </div>

          <div class="editor-entries-list">
            ${
              editorEntries.length > 0
                ? editorEntries
                    .map(
                      (e, idx) => `
                  <div class="editor-entry-row">
                    <span class="editor-entry-num">${idx + 1}.</span>
                    <span class="editor-entry-kana">${escapeHtml(e.kana)}</span>
                    <span class="editor-entry-arrow">→</span>
                    <span class="editor-entry-disp">${escapeHtml(e.display)}</span>
                    <button class="editor-del-row-btn" data-del-entry="${idx}" title="この単語を一覧から削除します">×</button>
                  </div>`
                    )
                    .join("")
                : `<div class="editor-empty-hint">上の入力欄から追加するか、<br>.csv / .txt / .json ファイルをここへドラッグ＆ドロップしてください。</div>`
            }
          </div>

          ${editorStatus ? `<div class="editor-status">${escapeHtml(editorStatus)}</div>` : ""}

          <div class="editor-footer-actions">
            <button
              class="primary-btn"
              id="editor-save-btn"
              data-tooltip="現在の単語セットを保存し、単語モードで使えるようにします"
            >wordsets に保存（${editorEntries.length}問）</button>
            ${
              editorSelectedName
                ? `<button
              class="secondary-btn exit-btn tooltip-right"
              id="editor-delete-set-btn"
              data-tooltip="選択中の単語セットを wordsets フォルダから削除します"
            >削除</button>`
                : ""
            }
          </div>
        </div>
      </div>
    </div>
  `;

  const nameInput = app.querySelector<HTMLInputElement>("#editor-set-name");
  const kanaInput = app.querySelector<HTMLInputElement>("#editor-kana-input");
  const dispInput = app.querySelector<HTMLInputElement>("#editor-disp-input");

  nameInput?.addEventListener("input", () => {
    editorSetName = nameInput.value;
  });

  const addEntry = () => {
    const kana = (kanaInput?.value ?? "").trim();
    const display = (dispInput?.value ?? "").trim() || kana;
    if (!kana) {
      editorStatus = "よみがなを入力してください。";
      render();
      return;
    }
    editorEntries.push({ kana, display });
    editorStatus = "";
    render();
    app.querySelector<HTMLInputElement>("#editor-kana-input")?.focus();
  };

  app.querySelector("#editor-add-btn")?.addEventListener("click", addEntry);
  dispInput?.addEventListener("keydown", (ev) => {
    if (ev.key === "Enter") {
      ev.preventDefault();
      addEntry();
    }
  });

  app.querySelectorAll<HTMLButtonElement>("[data-del-entry]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const idx = Number(btn.dataset.delEntry);
      editorEntries.splice(idx, 1);
      render();
    });
  });

  app.querySelectorAll<HTMLButtonElement>("[data-edit-set]").forEach((btn) => {
    btn.addEventListener("click", () => {
      openEditorScreen(btn.dataset.editSet ?? "");
    });
  });

  app.querySelector("#editor-new-btn")?.addEventListener("click", () => {
    editorSelectedName = "";
    editorSetName = "";
    editorEntries = [];
    editorStatus = "";
    render();
    app.querySelector<HTMLInputElement>("#editor-set-name")?.focus();
  });

  app.querySelector("#editor-save-btn")?.addEventListener("click", async () => {
    const cleanName = editorSetName.trim();
    if (!cleanName) {
      editorStatus = "セット名を入力してください。";
      render();
      return;
    }
    if (editorEntries.length === 0) {
      editorStatus = "単語を1つ以上追加してください。";
      render();
      return;
    }
    const csv = editorEntries.map((e) => `${e.kana},${e.display}`).join("\n") + "\n";
    try {
      await invoke<string>("save_external_wordset", { name: cleanName, content: csv });
      await tryLoadExternalWordSets();
      editorSelectedName = cleanName;
      settings.wordSet = `ext:${cleanName}` as WordSet;
      saveSettings();
      editorStatus = `「${cleanName}」を保存しました！単語モードからすぐ遊べます。`;
      render();
    } catch (err) {
      editorStatus = `保存エラー: ${String(err)}`;
      render();
    }
  });

  app.querySelector("#editor-delete-set-btn")?.addEventListener("click", async () => {
    if (!editorSelectedName) return;
    if (!window.confirm(`「${editorSelectedName}」を削除してもよろしいですか？`)) return;
    try {
      await invoke("delete_external_wordset", { name: editorSelectedName });
      await tryLoadExternalWordSets();
      openEditorScreen();
    } catch (err) {
      editorStatus = `削除エラー: ${String(err)}`;
      render();
    }
  });

  app.querySelector("#editor-back-btn")?.addEventListener("click", () => {
    screen = "title";
    render();
  });
}

function buildActionHint(s: ImeSession): string {
  void feedbackMessage;
  if (wrongBuffer.length > 0) {
    return "";
  }

  if (s.hasConverted()) {
    return `<span class="keycap enter">Enter</span>`;
  }

  if (s.allTyped) {
    if (s.bufferNeedsConversion()) {
      return `<span class="keycap space">Space</span>`;
    }
    if (s.bufferIsAllHiragana()) {
      return `<span class="keycap enter">Enter</span>`;
    }
  }

  if (s.mustConvertBeforeNext() || s.canConvertNow()) {
    return `<span class="keycap space">Space</span>`;
  }

  if (s.canCommitNow()) {
    return `<span class="keycap enter">Enter</span>`;
  }

  return "";
}

function renderSessionSegmentsHtml(s: ImeSession): string {
  const renderOne = (seg: ImeSession["segments"][number]) => {
    const punctClass = seg.isPunct ? " punct" : "";
    switch (seg.state) {
      case "committed":
        return `<span class="chunk done${punctClass}">${escapeHtml(seg.display)}</span>`;
      case "converted":
        return `<span class="chunk active-await-enter${punctClass}">${escapeHtml(seg.display)}</span>`;
      case "unconverted":
        return `<span class="chunk unconverted${punctClass}">${escapeHtml(seg.kana)}</span>`;
      case "typing": {
        const typedKana = s.getTypedKana();
        const restKana = s.getRemainingKana();
        return `<span class="chunk active-typing${punctClass}"><span class="kana-typed">${escapeHtml(typedKana)}</span><span class="kana-rest">${escapeHtml(restKana)}</span></span>`;
      }
      default:
        return `<span class="chunk pending${punctClass}">${escapeHtml(seg.display)}</span>`;
    }
  };

  // 直後の句読点セグメント（。、！？）を直前の語と1ユニットにまとめ、行末での単独折り返しや分離を防ぐ
  const out: string[] = [];
  const segs = s.segments;
  for (let i = 0; i < segs.length; i++) {
    const seg = segs[i];
    const next = segs[i + 1];
    if (!seg.isPunct && next && next.isPunct) {
      out.push(`<span class="chunk-unit">${renderOne(seg)}${renderOne(next)}</span>`);
      i += 1;
    } else {
      out.push(renderOne(seg));
    }
  }
  return out.join("");
}

const FINGER_CLASS_BY_KEY: Record<string, string> = {
  // 小指
  "1": "finger-pinky", q: "finger-pinky", a: "finger-pinky", z: "finger-pinky",
  "0": "finger-pinky", "-": "finger-pinky", p: "finger-pinky", "/": "finger-pinky",
  // 薬指
  "2": "finger-ring", w: "finger-ring", s: "finger-ring", x: "finger-ring",
  "9": "finger-ring", o: "finger-ring", l: "finger-ring", ".": "finger-ring",
  // 中指
  "3": "finger-middle", e: "finger-middle", d: "finger-middle", c: "finger-middle",
  "8": "finger-middle", i: "finger-middle", k: "finger-middle", ",": "finger-middle",
  // 左手人差し指
  "4": "finger-index-l", "5": "finger-index-l",
  r: "finger-index-l", t: "finger-index-l",
  f: "finger-index-l", g: "finger-index-l",
  v: "finger-index-l", b: "finger-index-l",
  // 右手人差し指
  "6": "finger-index-r", "7": "finger-index-r",
  y: "finger-index-r", u: "finger-index-r",
  h: "finger-index-r", j: "finger-index-r",
  n: "finger-index-r", m: "finger-index-r",
};

function buildFingerColorLegendHtml(): string {
  if (!settings.showKeyboard || !settings.fingerColorKeyboard) {
    return `<span></span>`;
  }
  return `<div class="kb-finger-legend" aria-hidden="true">
    <span><i class="fl-dot fl-pinky"></i>小指</span>
    <span><i class="fl-dot fl-ring"></i>薬指</span>
    <span><i class="fl-dot fl-middle"></i>中指</span>
    <span><i class="fl-dot fl-index-l"></i>左人差し指</span>
    <span><i class="fl-dot fl-index-r"></i>右人差し指</span>
    <span><i class="fl-dot fl-thumb"></i>親指</span>
  </div>`;
}

function renderKeyboard(
  activeKeys: string[],
  special: { space?: boolean; enter?: boolean; backspace?: boolean } = {}
): string {
  if (!settings.showKeyboard) {
    const overlay = buildCountdownOverlayHtml();
    return overlay
      ? `<div class="keyboard keyboard-hidden-mode">${overlay}</div>`
      : "";
  }
  const effectiveActiveKeys = waitingForFJ
    ? (["f", "j"] as const).filter((k) => !heldFJKeys.has(k))
    : activeKeys;
  const effectiveSpecial = waitingForFJ ? {} : special;
  const activeSet = new Set(effectiveActiveKeys.map((k) => k.toLowerCase()));
  const useFingerColors = settings.fingerColorKeyboard;
  const key = (ch: string, label?: string, extraClass = "") => {
    const lower = ch.toLowerCase();
    const isHit = activeSet.has(lower);
    const isHomeAnchor = lower === "f" || lower === "j";
    const fingerCls = useFingerColors ? (FINGER_CLASS_BY_KEY[lower] ?? "") : "";
    const cls = ["kb-key", fingerCls, extraClass, isHit ? "active" : "", isHomeAnchor ? "home-anchor" : ""]
      .filter(Boolean)
      .join(" ");
    return `<span class="${cls}" data-key="${escapeHtml(lower)}">${escapeHtml(label ?? ch.toUpperCase())}</span>`;
  };

  const spaceCls = [
    "kb-key",
    "kb-space",
    useFingerColors ? "finger-thumb" : "",
    effectiveSpecial.space ? "active-space" : "",
  ]
    .filter(Boolean)
    .join(" ");
  const enterCls = [
    "kb-key",
    "kb-enter",
    useFingerColors ? "finger-pinky" : "",
    effectiveSpecial.enter ? "active-enter" : "",
  ]
    .filter(Boolean)
    .join(" ");
  const bkspCls = [
    "kb-key",
    "kb-bksp",
    useFingerColors ? "finger-pinky" : "",
    effectiveSpecial.backspace ? "active-bksp" : "",
  ]
    .filter(Boolean)
    .join(" ");

  const resolvedKeycapStyle = resolveKeycapStyle(settings.keycapStyle);
  return `
    <div class="keyboard ${useFingerColors ? "keyboard-finger-colored" : ""} kb-style-${resolvedKeycapStyle} ${gazeCalibPhase !== "none" ? "kb-calib-blurred" : ""}">
      ${buildCountdownOverlayHtml()}
      <div class="kb-row">
        ${["1", "2", "3", "4", "5", "6", "7", "8", "9", "0", "-"].map((c) => key(c)).join("")}
        <span class="${bkspCls}" data-key="backspace">BS</span>
      </div>
      <div class="kb-row">
        ${["q", "w", "e", "r", "t", "y", "u", "i", "o", "p"].map((c) => key(c)).join("")}
      </div>
      <div class="kb-row">
        ${["a", "s", "d", "f", "g", "h", "j", "k", "l"].map((c) => key(c)).join("")}
        <span class="${enterCls}" data-key="enter">Enter</span>
      </div>
      <div class="kb-row">
        ${["z", "x", "c", "v", "b", "n", "m", ",", ".", "/"].map((c) => key(c)).join("")}
      </div>
      <div class="kb-row">
        <span class="${spaceCls}" data-key="space">Space</span>
      </div>
    </div>
  `;
}

function renderHomePlay() {
  const total = homeLetters.length;
  const progress = isTimedMode()
    ? Math.min(100, Math.round((elapsedMs / Math.max(1, getActiveTimeLimitMs())) * 100))
    : total > 0
      ? Math.round((homeIdx / total) * 100)
      : 0;
  const { accuracy } = computeMetrics();
  const current = homeLetters[homeIdx] ?? "";
  const prevLetters = homeLetters.slice(Math.max(0, homeIdx - 3), homeIdx);
  const nextLetters = homeLetters.slice(homeIdx + 1, homeIdx + 6);

  app.innerHTML = `
    <div class="card play-card">
      <div class="play-topbar">
        <div>
          <span class="badge">${escapeHtml(difficultyLabel(settings.difficulty))}</span>
        </div>
        <div class="stats-pills">
          <span class="pill">${isTimedMode() ? `打った文字 <strong>${homeIdx}</strong>` : `進捗 <strong>${homeIdx + 1} / ${total}</strong>`}</span>
          <span class="pill">正確率 <strong>${accuracy}%</strong></span>
          <span class="pill">${isTimedMode() ? "残り" : "時間"} <strong id="live-timer">${getDisplayTimerText()}</strong></span>
          ${buildGazeMiniIndicatorHtml()}
        </div>
      </div>

      <div class="progress-track">
        <div class="progress-fill" style="width: ${progress}%"></div>
      </div>

      <div class="stage ${stageFlash === "miss" ? "flash-miss" : ""}">
        ${buildFJStartOverlayHtml()}
        <div class="home-letter-row">
          <span class="home-letter-prev">${prevLetters.map((c) => escapeHtml(c.toUpperCase())).join(" ")}</span>
          <span class="home-letter-current">${escapeHtml(current.toUpperCase())}</span>
          <span class="home-letter-next">${nextLetters.map((c) => escapeHtml(c.toUpperCase())).join(" ")}</span>
        </div>
        <div class="action-hint"></div>
      </div>

      ${renderKeyboard(current ? [current] : [])}

      <div class="play-footer">
        ${buildFingerColorLegendHtml()}
        <button class="secondary-btn" id="quit-btn">${
          gazeCalibPhase !== "none"
            ? "Esc でスキップ"
            : timeUpActive
              ? "Esc でリザルトへ"
              : "Esc でタイトルへ"
        }</button>
      </div>
    </div>
  `;

  app.querySelector("#quit-btn")?.addEventListener("click", () => {
    if (gazeCalibPhase !== "none") {
      skipGazeCalibrationToPlay();
      return;
    }
    if (timeUpActive) {
      finishGame();
      return;
    }
    stopCountdown();
    stopAllGaze();
    if (timerId !== null) {
      window.clearInterval(timerId);
      timerId = null;
    }
    screen = "title";
    render();
  });

  mountGazeCalibEyeAvatar();
}

function buildPlayOptionBadgesHtml(): string {
  if (demoActive) {
    return `<span class="badge badge-opt">${escapeHtml(getActiveDemoSpeedTitle())}</span>`;
  }
  if (!calibrationActive && !activeRabLesson && isHomeMode(settings.difficulty)) return "";
  const badges: string[] = [];
  if (calibrationActive) {
    badges.push(`<span class="badge badge-opt badge-level">1分間計測</span>`);
  } else if (usesUserSettings()) {
    badges.push(`<span class="badge badge-opt badge-level">${escapeHtml(levelLabel(settings.level))}</span>`);
  }
  const activeConvert = getActiveConvertMode();
  if (activeConvert !== "none") {
    badges.push(`<span class="badge badge-opt">${escapeHtml(modeLabel(activeConvert))}</span>`);
    const activeSkip = getActiveMaxConvertSkip();
    if (activeSkip < 99) {
      badges.push(`<span class="badge badge-opt">${escapeHtml(`文節:${maxConvertSkipLabel(activeSkip as GameSettings["maxConvertSkip"])}`)}</span>`);
    }
  }
  if (isBackspaceRequired()) {
    badges.push(`<span class="badge badge-opt">${escapeHtml(`BS:${backspaceModeLabel(getActiveBackspaceMode())}`)}</span>`);
  }
  return badges.join("");
}

function renderPlay() {
  if (!calibrationActive && !activeRabLesson && isHomeMode(settings.difficulty)) {
    renderHomePlay();
    return;
  }
  if (!session) return;
  const phrase = queue[phraseIdx];
  const progress = isTimedMode()
    ? Math.min(100, Math.round((elapsedMs / Math.max(1, getActiveTimeLimitMs())) * 100))
    : isEndlessMode()
      ? 100
      : Math.round(((phraseIdx + session.getProgress()) / queue.length) * 100);
  const { accuracy } = computeMetrics();

  const segmentsHtml = renderSessionSegmentsHtml(session);

  const typed = session.getPrecedingTypedRomajiForPunct() + session.getTypedRomaji();
  const baseRest = session.getRemainingRomaji();
  const curSeg = session.segments[session.typingIndex];
  const nextSeg = session.segments[session.typingIndex + 1];
  const trailingPunctRomaji =
    !session.allTyped && curSeg && !curSeg.isPunct && nextSeg && nextSeg.isPunct
      ? new RomajiMatcher(nextSeg.kana).getRemainingRomaji()
      : "";
  const rest = baseRest + trailingPunctRomaji;
  const hintHtml = buildActionHint(session);
  const isWordPreviewMode =
    !activeRabLesson &&
    !calibrationActive &&
    (settings.difficulty === "word" ||
      settings.difficulty === "sokuon" ||
      settings.difficulty === "katakana-choon") &&
    !isAiueoMode(settings.difficulty);
  if (isWordPreviewMode && (isTimedMode() || isEndlessMode()) && phraseIdx >= queue.length - 1) {
    appendMorePhrasesIfNeeded();
  }
  const nextWordPhrase = isWordPreviewMode ? queue[phraseIdx + 1] : undefined;
  const nextWordDisplay = nextWordPhrase
    ? nextWordPhrase.chunks.map((c) => c.display).join("")
    : "";
  const nextWordKana = nextWordPhrase
    ? nextWordPhrase.chunks.map((c) => c.kana).join("")
    : "";
  const nextWordKanaChars =
    nextWordKana && nextWordKana !== nextWordDisplay ? Array.from(nextWordKana) : [];
  const nextWordKanaCharsHtml = nextWordKanaChars
    .map((ch) => `<span>${escapeHtml(ch)}</span>`)
    .join("");
  const nextWordPreviewHtml = nextWordPhrase
    ? `<div class="next-word-preview" aria-hidden="true">
        <div class="next-word-display">${escapeHtml(nextWordDisplay)}</div>
        ${
          nextWordKanaCharsHtml
            ? `<div class="next-word-kana${nextWordKanaChars.length <= 1 ? " single-char" : ""}">${nextWordKanaCharsHtml}</div>`
            : ""
        }
      </div>`
    : "";

  const fullSentence = phrase.chunks.map((c) => c.display).join("");

  app.innerHTML = `
    <div class="card play-card">
      <div class="play-topbar">
        <div class="play-badges">
          <span class="badge ${demoActive ? "demo-badge" : ""}"${
            demoActive
              ? ` style="animation-delay: -${Math.round((performance.now() - demoStartedAt) % 2400)}ms"`
              : ""
          }>${
            demoActive
              ? "DEMO"
              : calibrationActive
                ? "実力計測モード"
                : activeRabLesson
                  ? `基礎練習 ${String(activeRabLesson.number).padStart(2, "0")}・${escapeHtml(activeRabLesson.title)}`
                  : escapeHtml(difficultyLabel(settings.difficulty))
          }</span>
          ${buildPlayOptionBadgesHtml()}
        </div>
        <div class="stats-pills">
          <span class="pill">${
            demoActive
              ? `完了 <strong>${stats.phrasesCompleted} 語</strong>`
              : isTimedMode() || isEndlessMode()
                ? `完了 <strong>${stats.phrasesCompleted} ${!calibrationActive && isAiueoMode(settings.difficulty) ? "行" : "問"}</strong>`
                : `進捗 <strong>${phraseIdx + 1} / ${queue.length}</strong>`
          }</span>
          <span class="pill">正確率 <strong>${accuracy}%</strong></span>
          <span class="pill">${isTimedMode() ? "残り" : "時間"} <strong id="live-timer">${getDisplayTimerText()}</strong></span>
          ${buildGazeMiniIndicatorHtml()}
        </div>
      </div>

      <div class="progress-track">
        <div class="progress-fill" style="width: ${progress}%"></div>
      </div>

      <div class="stage ${stageFlash === "miss" ? "flash-miss" : stageFlash === "convert" ? "flash-convert" : ""}">
        ${buildFJStartOverlayHtml()}
        <div class="original-sentence original-sentence-viewport" id="play-orig-viewport">
          <span class="original-sentence-track" id="play-orig-track">${escapeHtml(fullSentence)}</span>
        </div>
        <div class="chunks-display">
          <div class="chunks-scroll-viewport" id="play-chunks-viewport">
            <div class="chunks-scroll-track" id="play-chunks-track">${segmentsHtml}</div>
          </div>
          ${nextWordPreviewHtml}
        </div>
        <div class="romaji-line">
          <span class="romaji-typed">${escapeHtml(typed)}</span>${
            wrongBuffer.length > 0
              ? `<span class="romaji-wrong">${escapeHtml(wrongBuffer)}</span>`
              : ""
          }${
            wrongBuffer.length === 0 && !session.mustConvertBeforeNext() && rest.length > 0
              ? `<span class="romaji-next">${escapeHtml(rest[0])}</span><span class="romaji-rest">${escapeHtml(rest.slice(1))}</span>`
              : `<span class="romaji-rest">${escapeHtml(rest)}</span>`
          }
        </div>
        <div class="action-hint">${hintHtml}</div>
      </div>

      ${renderKeyboard(
        wrongBuffer.length > 0 || session.mustConvertBeforeNext()
          ? []
          : session.getNextExpectedChar()
            ? [session.getNextExpectedChar()]
            : [],
        {
          space: wrongBuffer.length === 0 && session.canConvertNow(),
          enter: wrongBuffer.length === 0 && session.canCommitNow(),
          backspace: wrongBuffer.length > 0,
        }
      )}

      <div class="play-footer">
        ${
          demoActive
            ? `<span>デモ再生中：マウス操作 または いずれかのキーで${demoReturnScreen === "settings" ? "設定" : "タイトル"}へ戻ります</span>`
            : buildFingerColorLegendHtml()
        }
        <button class="secondary-btn" id="quit-btn">${
          demoActive
            ? demoReturnScreen === "settings"
              ? "設定へ戻る"
              : "タイトルへ戻る"
            : gazeCalibPhase !== "none"
              ? "Esc でスキップ"
              : timeUpActive
                ? "Esc でリザルトへ"
                : isEndlessMode()
                  ? "Esc で結果を見る"
                  : "Esc でタイトルへ"
        }</button>
      </div>
    </div>
  `;

  app.querySelector("#quit-btn")?.addEventListener("click", () => {
    if (gazeCalibPhase !== "none") {
      skipGazeCalibrationToPlay();
      return;
    }
    if (timeUpActive) {
      finishGame();
      return;
    }
    stopCountdown();
    stopAllGaze();
    if (demoActive) {
      stopDemoAndReturnToTitle();
      return;
    }
    if (isEndlessMode()) {
      finishGame();
      return;
    }
    if (timerId !== null) {
      window.clearInterval(timerId);
      timerId = null;
    }
    calibrationActive = false;
    screen = "title";
    render();
  });

  syncPlaySentenceScroll();
  mountGazeCalibEyeAvatar();
}

function syncPlaySentenceScroll() {
  const viewport = app.querySelector<HTMLElement>("#play-chunks-viewport");
  const track = app.querySelector<HTMLElement>("#play-chunks-track");
  if (!viewport || !track) return;

  const viewW = viewport.clientWidth;
  const trackW = track.scrollWidth;
  const maxScroll = Math.max(0, trackW - viewW);

  let targetX = 0;
  if (maxScroll > 2) {
    viewport.classList.add("is-overflowing");
    const trackRect = track.getBoundingClientRect();
    let caretX = 0;

    const restEl = track.querySelector<HTMLElement>(".active-typing .kana-rest");
    const typedEl = track.querySelector<HTMLElement>(".active-typing .kana-typed");
    const typingEl = track.querySelector<HTMLElement>(".active-typing");

    if (restEl && restEl.textContent && restEl.textContent.length > 0) {
      caretX = restEl.getBoundingClientRect().left - trackRect.left;
    } else if (typedEl) {
      caretX = typedEl.getBoundingClientRect().right - trackRect.left;
    } else if (typingEl) {
      caretX = typingEl.getBoundingClientRect().left - trackRect.left;
    } else {
      const convertedEls = track.querySelectorAll<HTMLElement>(".active-await-enter");
      const unconvertedEls = track.querySelectorAll<HTMLElement>(".unconverted");
      const doneEls = track.querySelectorAll<HTMLElement>(".done");
      const anchor =
        convertedEls[convertedEls.length - 1] ??
        unconvertedEls[unconvertedEls.length - 1] ??
        doneEls[doneEls.length - 1];
      if (anchor) {
        caretX = anchor.getBoundingClientRect().right - trackRect.left;
      }
    }

    targetX = Math.max(0, Math.min(maxScroll, Math.round(caretX - viewW / 2)));

    // 直前の位置から滑らかにスライドさせる
    const startX = Math.max(0, Math.min(maxScroll, lastPlayScrollX));
    track.style.transition = "none";
    track.style.transform = `translateX(${-startX}px)`;
    if (Math.abs(targetX - startX) >= 1) {
      void track.offsetWidth;
      track.style.transition = "transform 0.18s ease-out";
      track.style.transform = `translateX(${-targetX}px)`;
    }
    lastPlayScrollX = targetX;
  } else {
    viewport.classList.remove("is-overflowing");
    track.style.transition = "none";
    track.style.transform = "translateX(0px)";
    lastPlayScrollX = 0;
  }

  // 上の見本文も長文ではみ出す場合は1行のまま同じ進捗比率で連動スライド
  const origViewport = app.querySelector<HTMLElement>("#play-orig-viewport");
  const origTrack = app.querySelector<HTMLElement>("#play-orig-track");
  if (origViewport && origTrack) {
    const origViewW = origViewport.clientWidth;
    const origTrackW = origTrack.scrollWidth;
    const origMaxScroll = Math.max(0, origTrackW - origViewW);
    if (origMaxScroll > 2) {
      origViewport.classList.add("is-overflowing");
      const ratio = maxScroll > 0 ? targetX / maxScroll : 0;
      const origTargetX = Math.round(origMaxScroll * ratio);
      const origStartX = Math.max(0, Math.min(origMaxScroll, lastOrigScrollX));
      origTrack.style.transition = "none";
      origTrack.style.transform = `translateX(${-origStartX}px)`;
      if (Math.abs(origTargetX - origStartX) >= 1) {
        void origTrack.offsetWidth;
        origTrack.style.transition = "transform 0.18s ease-out";
        origTrack.style.transform = `translateX(${-origTargetX}px)`;
      }
      lastOrigScrollX = origTargetX;
    } else {
      origViewport.classList.remove("is-overflowing");
      origTrack.style.transition = "none";
      origTrack.style.transform = "translateX(0px)";
      lastOrigScrollX = 0;
    }
  }
}

function renderResult() {
  const {
    kpm,
    accuracy,
    score,
    accuracyScore,
    speedScore,
    isPerfect,
  } = computeMetrics();
  const speedRankTitle = getKpmRankTitle(kpm);
  const topMissed = Object.entries(stats.missedCharCounts)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 8);

  const activeLevelForGaze = calibrationActive
    ? calibrationRecommendedLevel
    : activeRabLesson || isHomeMode(settings.difficulty)
      ? 1
      : settings.level;
  const gazeAdvice = buildGazeResultAdvice(stats, activeLevelForGaze);
  const gazeDetailPillsHtml = gazeAdvice
    ? `<span class="pill pill-gaze">画面注視率 <strong>${gazeAdvice.screenRate}%</strong></span>
       <span class="pill pill-gaze-sub">押す前に確認 <strong>${gazeAdvice.peekedKeys} 回</strong></span>
       <span class="pill pill-gaze-sub">下を見ながら <strong>${gazeAdvice.keyboardKeys} 回</strong></span>`
    : "";
  const topPeekedKeys = Object.entries(stats.gazePeekedCharCounts)
    .filter(([, count]) => count > 0)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 5);
  const topLookDownKeys = Object.entries(stats.gazeKeyboardCharCounts)
    .filter(([, count]) => count > 0)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 5);

  const gazeWeakKeysHtml =
    gazeAdvice && (topPeekedKeys.length > 0 || topLookDownKeys.length > 0)
      ? `<div class="missed-keys result-gaze-keys">
          ${topPeekedKeys
            .map(
              ([ch, count]) =>
                `<span class="missed-badge peek-key-badge" title="押す前に手元をチラ見した回数">チラ見 ${escapeHtml(ch === "-" ? "ー" : ch.toUpperCase())} : ${count}</span>`
            )
            .join("")}
          ${topLookDownKeys
            .map(
              ([ch, count]) =>
                `<span class="missed-badge lookdown-key-badge" title="下を見ながら押した回数">下見 ${escapeHtml(ch === "-" ? "ー" : ch.toUpperCase())} : ${count}</span>`
            )
            .join("")}
        </div>`
      : "";

  const now = new Date();
  const todayStr = `${now.getMonth() + 1}月${now.getDate()}日`;

  if (calibrationActive) {
    const recReg = getLevelRegulation(calibrationRecommendedLevel);
    const kpmPct = Math.min(100, Math.round((kpm / 300) * 100));
    const accBarPct = Math.min(100, Math.round(accuracy));
    const recRuleSummary = [
      `目標 ${recReg.targetKpm} KPM`,
      `必要正確率 ${recReg.minAccuracy}%`,
      `変換: ${modeLabel(recReg.convertMode)}`,
      recReg.convertMode !== "none" ? `文節飛ばし: ${maxConvertSkipLabel(recReg.maxConvertSkip)}` : null,
      `ミス時BS: ${backspaceModeLabel(recReg.backspaceMode)}`,
    ]
      .filter(Boolean)
      .join(" ／ ");

    app.innerHTML = `
      <div class="card result-card">
        <div class="header result-header">
          <div class="title-wrap">
            <h1>実力計測の結果</h1>
            <p>${escapeHtml(todayStr)} ／ パーソナルトレーナー初回計測</p>
          </div>
        </div>

        <div class="result-score-hero rank-excellent calibration-hero">
          <div class="score-dial-box calibration-level-box">
            <div class="calibration-level-label">おすすめ開始レベル</div>
            <div class="score-big-row">
              <span class="score-big-num rainbow-score">レベル${calibrationRecommendedLevel}</span>
            </div>
            <div class="calibration-level-sub">${escapeHtml(recReg.summary)}</div>
          </div>

          <div class="score-breakdown">
            <div class="breakdown-item">
              <div class="breakdown-head">
                <span class="breakdown-label">入力速度</span>
                <span class="breakdown-val accent">
                  <span class="speed-rank-badge">${escapeHtml(speedRankTitle)}</span>
                  <strong>${kpm} KPM</strong>
                </span>
              </div>
              <div class="breakdown-track">
                <div class="breakdown-fill fill-spd" style="width: ${kpmPct}%"></div>
              </div>
            </div>

            <div class="breakdown-item">
              <div class="breakdown-head">
                <span class="breakdown-label">正確率</span>
                <span class="breakdown-val good"><strong>${accuracy}%</strong></span>
              </div>
              <div class="breakdown-track">
                <div class="breakdown-fill fill-acc" style="width: ${accBarPct}%"></div>
              </div>
            </div>
          </div>
        </div>

        <div class="result-stepup-note achieved">
          <span class="stepup-rainbow-text">✨ おすすめ設定 レベル${calibrationRecommendedLevel}：${escapeHtml(recRuleSummary)}</span>
        </div>

        <div class="result-sub-grid">
          <div class="sub-panel result-mini-panel">
            <h3>計測詳細</h3>
            <div class="result-detail-pills">
              <span class="pill">完了 <strong>${stats.phrasesCompleted} 問</strong></span>
              <span class="pill">通常ミス <strong>${stats.missKeys} 回</strong></span>
              <span class="pill">変換・確定ミス <strong>${stats.convertMisses + stats.enterMisses} 回</strong></span>
              ${gazeDetailPillsHtml}
            </div>
          </div>

          <div class="sub-panel result-mini-panel">
            <h3>苦手キー</h3>
            ${
              topMissed.length > 0
                ? `<div class="missed-keys">
                    ${topMissed
                      .map(
                        ([ch, count]) =>
                          `<span class="missed-badge">${escapeHtml(ch.toUpperCase())} : ${count}</span>`
                      )
                      .join("")}
                  </div>`
                : `<span class="nomiss-text">タイプミスはありませんでした！すばらしい！</span>`
            }
            ${gazeWeakKeysHtml}
          </div>
        </div>

        ${
          usbSavePendingRetry
            ? `<div class="usb-retry-banner">
                <div class="usb-retry-text">
                  ${escapeHtml(
                    usbRetryFeedback ||
                      "USBメモリが見つからないため、今回の記録は保存できませんでした。USBを挿し直すと再保存できます。"
                  )}
                </div>
                <button class="secondary-btn usb-retry-btn" id="usb-retry-save-btn">USBへ再保存</button>
              </div>`
            : usbRetryFeedback
              ? `<div class="usb-retry-banner success">${escapeHtml(usbRetryFeedback)}</div>`
              : ""
        }

        <div class="result-actions">
          <button class="primary-btn" id="cal-apply-start-btn">レベル${calibrationRecommendedLevel} で練習を始める</button>
          <button class="secondary-btn" id="cal-apply-title-btn">レベル${calibrationRecommendedLevel} に設定してタイトルへ</button>
          <button class="secondary-btn" id="cal-retry-btn">もう一度計測する</button>
          ${
            isTrainerFeatureActive()
              ? `<button class="secondary-btn trainer-action-btn" id="result-trainer-btn">トレーナー分析</button>`
              : ""
          }
        </div>
      </div>
    `;

    app.querySelector("#usb-retry-save-btn")?.addEventListener("click", () => {
      void retryPendingUsbSave();
    });
    app.querySelector("#cal-apply-start-btn")?.addEventListener("click", () => {
      clearPendingUsbSave();
      applyLevelRegulation(calibrationRecommendedLevel);
      calibrationActive = false;
      startGame(calibrationRecommendedLevel <= 3 ? "easy" : "normal");
    });
    app.querySelector("#cal-apply-title-btn")?.addEventListener("click", () => {
      clearPendingUsbSave();
      applyLevelRegulation(calibrationRecommendedLevel);
      calibrationActive = false;
      screen = "title";
      render();
    });
    app.querySelector("#cal-retry-btn")?.addEventListener("click", () => {
      clearPendingUsbSave();
      startCalibration();
    });
    app.querySelector("#result-trainer-btn")?.addEventListener("click", () => {
      clearPendingUsbSave();
      applyLevelRegulation(calibrationRecommendedLevel);
      calibrationActive = false;
      openTrainerScreen("title");
    });
    return;
  }

  const gradeInfo = isPerfect
    ? {
        rank: "PERFECT!",
        cls: "rank-perfect",
        msg: "すばらしい！正確さも速さも完璧です！ぜひ次のステップへ挑戦しましょう！",
      }
    : score >= 90
      ? {
          rank: "EXCELLENT!",
          cls: "rank-excellent",
          msg: "とても上手に打てました！この調子で記録を積み重ねて次のレベルを目指しましょう！",
        }
      : score >= 80
        ? {
            rank: "GREAT!",
            cls: "rank-great",
            msg: "安定して入力できています！3回連続でクリアできたら次のレベルに挑戦してみましょう！",
          }
        : score >= 65
          ? {
              rank: "GOOD!",
              cls: "rank-good",
              msg: "順調に成長しています！まずはミスを減らして正確に打つとスコアが大きく伸びます。",
            }
          : {
              rank: "NICE TRY!",
              cls: "rank-try",
              msg: "焦らず1文字ずつ丁寧に打つのが上達の近道です。もう一度チャレンジしてみましょう！",
            };

  const isClearGoal = score >= 85;
  const celebrate = score >= 95;
  const confettiColors = ["#f472b6", "#38bdf8", "#34d399", "#fbbf24", "#a78bfa", "#fb923c"];
  const confettiHtml = celebrate
    ? `<div class="confetti-layer" aria-hidden="true">${Array.from({ length: 28 })
        .map((_, i) => {
          const left = ((i * 37) % 96) + 2;
          const delay = ((i * 130) % 1100) / 1000;
          const duration = 2.0 + ((i * 7) % 12) * 0.12;
          const color = confettiColors[i % confettiColors.length];
          const rot = (i * 47) % 360;
          return `<span class="confetti-piece" style="left:${left}%;background:${color};animation-delay:${delay}s;animation-duration:${duration}s;--rot:${rot}deg"></span>`;
        })
        .join("")}</div>`
    : "";

  const isFireworkWordSet =
    settings.difficulty === "word" &&
    settings.wordSet !== "aiueo" &&
    settings.wordSet !== "sokuon" &&
    settings.wordSet !== "katakana-choon";
  const showFireworks =
    isPerfect &&
    !activeRabLesson &&
    (isFireworkWordSet ||
      settings.difficulty === "easy" ||
      settings.difficulty === "normal" ||
      settings.difficulty === "hard");

  const fireworksHtml = showFireworks
    ? `<div class="fireworks-layer" aria-hidden="true">${[
        { x: 14, y: 20, color: "#f43f5e", delay: 0 },
        { x: 86, y: 18, color: "#38bdf8", delay: 0.55 },
        { x: 24, y: 74, color: "#facc15", delay: 1.1 },
        { x: 78, y: 72, color: "#a855f7", delay: 1.65 },
        { x: 50, y: 14, color: "#34d399", delay: 2.15 },
        { x: 90, y: 46, color: "#fb923c", delay: 2.6 },
      ]
        .map(
          (fw) =>
            `<div class="firework" style="left:${fw.x}%;top:${fw.y}%;--fw-color:${fw.color};--fw-delay:${fw.delay}s">${Array.from(
              { length: 12 }
            )
              .map(
                (_, idx) =>
                  `<span class="fw-spark" style="--angle:${idx * 30}deg"></span>`
              )
              .join("")}</div>`
        )
        .join("")}</div>`
    : "";

  const modeSummary = (() => {
    if (activeRabLesson) {
      return `基礎練習 ${String(activeRabLesson.number).padStart(2, "0")}・${activeRabLesson.title}`;
    }
    if (!usesUserSettings()) {
      return difficultyLabel(settings.difficulty);
    }
    const isCustomOrEndless = isEndlessMode() || settings.level === "custom";
    if (!isCustomOrEndless) {
      return levelLabel(settings.level);
    }
    const parts: string[] = [difficultyLabel(settings.difficulty), levelLabel(settings.level)];
    if (isEndlessMode()) {
      parts.push("エンドレス");
    }
    const activeConvert = getActiveConvertMode();
    parts.push(modeLabel(activeConvert));
    if (activeConvert !== "none") {
      parts.push(`文節飛ばし:${maxConvertSkipLabel(getActiveMaxConvertSkip() as GameSettings["maxConvertSkip"])}`);
    }
    parts.push(`ミス時BS:${backspaceModeLabel(getActiveBackspaceMode())}`);
    return parts.join(" ／ ");
  })();

  const accPct = Math.min(100, Math.round((accuracyScore / 60) * 100));
  const spdPct = Math.min(100, Math.round((speedScore / 40) * 100));

  const stepupMessage = (() => {
    if (!usesUserSettings()) {
      return "✨ 85点以上クリア！ 3回連続で85点以上達成なら次のレベルに挑戦しましょう";
    }
    if (settings.level === "custom") {
      return "✨ カスタムを85点以上でクリア！すばらしい実力です！";
    }
    if (settings.level >= 16) {
      return "✨ 最高レベル レベル16 を85点以上でクリア！達人級のタイピングです！";
    }
    return `✨ 85点以上クリア！ 3回連続で85点以上達成なら レベル${settings.level + 1} に挑戦しましょう`;
  })();

  app.innerHTML = `
    <div class="card result-card ${celebrate ? "result-celebrate" : ""}">
      ${confettiHtml}
      ${fireworksHtml}

      <div class="header result-header">
        <div class="title-wrap">
          <h1>結果発表</h1>
          <p>${escapeHtml(todayStr)} ／ ${escapeHtml(modeSummary)}</p>
        </div>
      </div>

      <div class="result-score-hero ${gradeInfo.cls}">
        <div class="score-dial-box">
          ${isPerfect ? `<div class="perfect-mega-banner">PERFECT</div>` : ""}
          <div class="score-big-row">
            <span class="score-big-num ${isClearGoal ? "rainbow-score" : ""}">${score}</span>
            <span class="score-big-unit">点</span>
          </div>
        </div>

        <div class="score-breakdown">
          <div class="breakdown-item">
            <div class="breakdown-head">
              <span class="breakdown-label">正確性</span>
              <span class="breakdown-val good"><strong>${accuracy}%</strong></span>
            </div>
            <div class="breakdown-track">
              <div class="breakdown-fill fill-acc" style="width: ${accPct}%"></div>
            </div>
          </div>

          <div class="breakdown-item">
            <div class="breakdown-head">
              <span class="breakdown-label">速さ</span>
              <span class="breakdown-val accent">
                <span class="speed-rank-badge">${escapeHtml(speedRankTitle)}</span>
                <strong>${spdPct}%</strong>
              </span>
            </div>
            <div class="breakdown-track">
              <div class="breakdown-fill fill-spd" style="width: ${spdPct}%"></div>
            </div>
          </div>
        </div>
      </div>

      <div class="result-sub-grid">
        <div class="sub-panel result-mini-panel">
          <h3>入力詳細</h3>
          <div class="result-detail-pills">
            <span class="pill">速さ <strong>${kpm} KPM</strong></span>
            <span class="pill">通常ミス <strong>${stats.missKeys} 回</strong></span>
            <span class="pill">変換・確定ミス <strong>${stats.convertMisses + stats.enterMisses} 回</strong></span>
            ${gazeDetailPillsHtml}
          </div>
        </div>

        <div class="sub-panel result-mini-panel">
          <h3>苦手キー</h3>
          ${
            topMissed.length > 0
              ? `<div class="missed-keys">
                  ${topMissed
                    .map(
                      ([ch, count]) =>
                        `<span class="missed-badge">${escapeHtml(ch.toUpperCase())} : ${count}</span>`
                    )
                    .join("")}
                </div>`
              : `<span class="nomiss-text">タイプミスはありませんでした！すばらしい！</span>`
          }
          ${gazeWeakKeysHtml}
        </div>
      </div>

      ${
        isClearGoal
          ? `<div class="result-stepup-note achieved">
        <span class="stepup-rainbow-text">${escapeHtml(stepupMessage)}</span>
      </div>`
          : `<div class="result-stepup-note">${escapeHtml(gradeInfo.msg)}</div>`
      }

      ${
        usbSavePendingRetry
          ? `<div class="usb-retry-banner">
              <div class="usb-retry-text">
                ${escapeHtml(
                  usbRetryFeedback ||
                    "USBメモリが見つからないため、今回の記録は保存できませんでした。USBを挿し直すと再保存できます。"
                )}
              </div>
              <button class="secondary-btn usb-retry-btn" id="usb-retry-save-btn">USBへ再保存</button>
            </div>`
          : usbRetryFeedback
            ? `<div class="usb-retry-banner success">${escapeHtml(usbRetryFeedback)}</div>`
            : ""
      }

      <div class="result-actions">
        <button class="primary-btn" id="retry-btn">もう一度チャレンジ</button>
        ${
          isTrainerFeatureActive()
            ? `<button class="secondary-btn trainer-action-btn" id="result-trainer-btn">トレーナー分析</button>`
            : ""
        }
        <button class="secondary-btn" id="back-btn">タイトルへ戻る</button>
        <button class="secondary-btn exit-btn" id="result-exit-btn">終了</button>
      </div>
    </div>
  `;

  app.querySelector("#usb-retry-save-btn")?.addEventListener("click", () => {
    void retryPendingUsbSave();
  });
  app.querySelector("#retry-btn")?.addEventListener("click", () => {
    clearPendingUsbSave();
    if (activeRabLesson) startRabLesson(activeRabLesson.number);
    else startGame();
  });
  app.querySelector("#result-trainer-btn")?.addEventListener("click", () => {
    clearPendingUsbSave();
    openTrainerScreen("result");
  });
  app.querySelector("#back-btn")?.addEventListener("click", () => {
    clearPendingUsbSave();
    screen = "title";
    render();
  });
  app.querySelector("#result-exit-btn")?.addEventListener("click", () => {
    void exitApp();
  });
}

function openTrainerScreen(from: "title" | "result") {
  trainerReturnScreen = from;
  trainerCopyFeedback = "";
  screen = "trainer";
  render();
}

let hmTimelineTimer: number | null = null;
let hmTimelinePlaying = false;

function stopHeatmapTimeline() {
  if (hmTimelineTimer !== null) {
    window.clearTimeout(hmTimelineTimer);
    hmTimelineTimer = null;
  }
  hmTimelinePlaying = false;
}

function computeHeatmapClasses(
  count: number,
  maxCount: number,
  totalGaze: number,
  maxGaze: number
): { heatClass: string; gazeClass: string } {
  const ratio = count > 0 ? count / maxCount : 0;
  let heatClass = "";
  if (count === 1) {
    heatClass = "heat-low";
  } else if (count === 2) {
    heatClass = ratio >= 0.3 ? "heat-mid" : "heat-low";
  } else if (count >= 3) {
    heatClass = ratio >= 0.65 ? "heat-high" : ratio >= 0.3 ? "heat-mid" : "heat-low";
  }

  const gazeRatio = totalGaze > 0 ? totalGaze / maxGaze : 0;
  let gazeClass = "";
  if (totalGaze === 1) {
    gazeClass = "gaze-low";
  } else if (totalGaze === 2) {
    gazeClass = gazeRatio >= 0.45 ? "gaze-mid" : "gaze-low";
  } else if (totalGaze >= 3) {
    gazeClass = gazeRatio >= 0.65 ? "gaze-high" : gazeRatio >= 0.3 ? "gaze-mid" : "gaze-low";
  }
  return { heatClass, gazeClass };
}

function applyHeatmapFrameToDom(
  boardEl: HTMLElement,
  missedTotals: Record<string, number>,
  gazeTotals: Record<string, number>
) {
  const maxCount = Math.max(1, ...Object.values(missedTotals));
  const maxGaze = Math.max(1, ...Object.values(gazeTotals));
  boardEl.querySelectorAll<HTMLElement>(".hm-key[data-hm-key]").forEach((keyEl) => {
    const ch = keyEl.dataset.hmKey ?? "";
    const count = missedTotals[ch] ?? 0;
    const totalGaze = gazeTotals[ch] ?? 0;
    const { heatClass, gazeClass } = computeHeatmapClasses(count, maxCount, totalGaze, maxGaze);
    keyEl.classList.remove("heat-low", "heat-mid", "heat-high", "gaze-low", "gaze-mid", "gaze-high");
    if (heatClass) keyEl.classList.add(heatClass);
    if (gazeClass) keyEl.classList.add(gazeClass);

    const missEl = keyEl.querySelector<HTMLElement>(".hm-count-miss");
    if (missEl) {
      missEl.textContent = count > 0 ? String(count) : "";
      missEl.classList.toggle("is-empty", count <= 0);
    }
    const gazeEl = keyEl.querySelector<HTMLElement>(".hm-count-gaze");
    if (gazeEl) {
      gazeEl.textContent = totalGaze > 0 ? String(totalGaze) : "";
      gazeEl.classList.toggle("is-empty", totalGaze <= 0);
    }
  });
}

function renderTrainerHeatmap(
  missedTotals: Record<string, number>,
  gazeKeyboardTotals: Record<string, number> = {},
  gazePeekedTotals: Record<string, number> = {}
): string {
  const maxCount = Math.max(1, ...Object.values(missedTotals));
  const rows = [
    ["1", "2", "3", "4", "5", "6", "7", "8", "9", "0", "-"],
    ["q", "w", "e", "r", "t", "y", "u", "i", "o", "p"],
    ["a", "s", "d", "f", "g", "h", "j", "k", "l"],
    ["z", "x", "c", "v", "b", "n", "m", ",", ".", "/"],
  ];

  let maxGaze = 1;
  for (const row of rows) {
    for (const ch of row) {
      const g = (gazeKeyboardTotals[ch] ?? 0) + (gazePeekedTotals[ch] ?? 0);
      if (g > maxGaze) maxGaze = g;
    }
  }

  const renderKey = (ch: string) => {
    const count = missedTotals[ch] ?? 0;
    const kbCount = gazeKeyboardTotals[ch] ?? 0;
    const peekCount = gazePeekedTotals[ch] ?? 0;
    const totalGaze = kbCount + peekCount;
    const { heatClass, gazeClass } = computeHeatmapClasses(count, maxCount, totalGaze, maxGaze);

    const label = ch === "-" ? "ー" : ch.toUpperCase();
    const titleParts = [`${label}: ミス ${count} 回`];
    if (peekCount > 0) titleParts.push(`押す前に確認 ${peekCount} 回`);
    if (kbCount > 0) titleParts.push(`下を見ながら ${kbCount} 回`);
    const titleText = titleParts.join(" ／ ");
    return `<span class="kb-key hm-key ${heatClass} ${gazeClass}" data-hm-key="${escapeHtml(ch)}" title="${escapeHtml(titleText)}">
      <span class="hm-key-label">${escapeHtml(label)}</span>
      <small class="hm-count hm-count-miss ${count <= 0 ? "is-empty" : ""}">${count > 0 ? count : ""}</small>
      <small class="hm-count hm-count-gaze ${totalGaze <= 0 ? "is-empty" : ""}">${totalGaze > 0 ? totalGaze : ""}</small>
    </span>`;
  };

  return `
    <div class="keyboard hm-keyboard" id="trainer-hm-keyboard">
      ${rows
        .map(
          (row) => `<div class="kb-row">${row.map((c) => renderKey(c)).join("")}</div>`
        )
        .join("")}
    </div>
  `;
}

function stopGrowthDemoTimers() {
  if (growthDemoPastLane?.timerId != null) {
    window.clearTimeout(growthDemoPastLane.timerId);
    growthDemoPastLane.timerId = null;
  }
  if (growthDemoCurrentLane?.timerId != null) {
    window.clearTimeout(growthDemoCurrentLane.timerId);
    growthDemoCurrentLane.timerId = null;
  }
}

function stopGrowthDemoAndReturnToTrainer() {
  stopGrowthDemoTimers();
  growthDemoPastLane = null;
  growthDemoCurrentLane = null;
  growthDemoPhrases = [];
  growthDemoEnded = false;
  screen = "trainer";
  render();
}

function buildGrowthDemoLaneProfile(
  label: string,
  kpm: number,
  missedTotals: Record<string, number>,
  missRatePct: number
): GrowthDemoLane {
  const maxMissedCount = Object.values(missedTotals).reduce((m, c) => (c > m ? c : m), 0);
  return {
    label,
    kpm: Math.max(25, Math.round(kpm)),
    missRatePct: Math.min(22, Math.max(0.5, missRatePct)),
    missedTotals,
    maxMissedCount,
    phraseIdx: 0,
    completed: 0,
    finished: false,
    session: null,
    wrongBuffer: "",
    flash: "",
    timerId: null,
  };
}

function setupGrowthLanePhrase(lane: GrowthDemoLane) {
  if (lane.phraseIdx >= growthDemoPhrases.length) {
    lane.finished = true;
    lane.session = null;
    lane.wrongBuffer = "";
    return;
  }
  const phrase = growthDemoPhrases[lane.phraseIdx];
  lane.session = new ImeSession(phrase.chunks, "space", 99);
  lane.wrongBuffer = "";
  lane.flash = "";
}

function getGrowthLaneTypoRate(lane: GrowthDemoLane, expectedChar: string): number {
  if (lane.maxMissedCount <= 0 || lane.missRatePct <= 0) return lane.missRatePct;
  const count = lane.missedTotals[expectedChar.toLowerCase()] ?? 0;
  if (count <= 0) return Math.max(0.3, lane.missRatePct * 0.45);
  const ratio = count / lane.maxMissedCount;
  return Math.min(36, lane.missRatePct * (1.0 + ratio * 2.0));
}

function scheduleGrowthLaneStep(lane: GrowthDemoLane, delayMs: number, isCurrent: boolean) {
  if (lane.timerId !== null) {
    window.clearTimeout(lane.timerId);
    lane.timerId = null;
  }
  if (screen !== "growth-demo" || growthDemoEnded || lane.finished) return;
  lane.timerId = window.setTimeout(() => {
    stepGrowthLane(lane, isCurrent);
  }, Math.max(30, Math.round(delayMs)));
}

function stepGrowthLane(lane: GrowthDemoLane, isCurrent: boolean) {
  if (screen !== "growth-demo" || growthDemoEnded || lane.finished || !lane.session) return;

  const tier = kpmToSpeedTier(lane.kpm);
  const base = Math.max(55, Math.round((60000 / lane.kpm) * 0.88));
  const phrasePause = Math.max(220, Math.min(480, Math.round(base * 1.55)));

  // 1) 誤入力の Backspace 修正
  if (lane.wrongBuffer.length > 0) {
    lane.wrongBuffer = "";
    lane.flash = "";
    renderGrowthDemo();
    scheduleGrowthLaneStep(lane, Math.max(75, base * 0.85), isCurrent);
    return;
  }

  // 2) Enter 確定（変換済み文節や末尾ひらがな文節の確定）
  if (lane.session.canCommitNow()) {
    lane.session.commitBuffer();
    lane.flash = "convert";
    if (lane.session.isPhraseComplete) {
      lane.completed += 1;
      if (isCurrent) sound.confirm();
      if (lane.phraseIdx + 1 >= growthDemoPhrases.length) {
        // 最終問題は確定色（committed）に変わったまま残して終了する
        lane.finished = true;
      } else {
        lane.phraseIdx += 1;
        setupGrowthLanePhrase(lane);
      }
      checkGrowthDemoCompletion();
      renderGrowthDemo();
      if (!growthDemoEnded) {
        scheduleGrowthLaneStep(lane, phrasePause, isCurrent);
      }
      return;
    }
    renderGrowthDemo();
    scheduleGrowthLaneStep(lane, base * 1.15, isCurrent);
    return;
  }

  // 3) Space 変換
  if (lane.session.canConvertNow()) {
    lane.session.convertBuffer();
    lane.flash = "convert";
    if (lane.session.isPhraseComplete) {
      lane.completed += 1;
      if (isCurrent) sound.convert();
      if (lane.phraseIdx + 1 >= growthDemoPhrases.length) {
        // 最終問題は確定色（committed）に変わったまま残して終了する
        lane.finished = true;
      } else {
        lane.phraseIdx += 1;
        setupGrowthLanePhrase(lane);
      }
      checkGrowthDemoCompletion();
      renderGrowthDemo();
      if (!growthDemoEnded) {
        scheduleGrowthLaneStep(lane, phrasePause, isCurrent);
      }
      return;
    }
    renderGrowthDemo();
    scheduleGrowthLaneStep(lane, base * 1.25, isCurrent);
    return;
  }

  // 4) 次の 1 文字入力
  const nextChar = lane.session.getNextExpectedChar();
  if (!nextChar) return;

  const typoRate = getGrowthLaneTypoRate(lane, nextChar);
  if (Math.random() * 100 < typoRate) {
    lane.wrongBuffer = pickTypoChar(nextChar);
    lane.flash = "miss";
    renderGrowthDemo();
    scheduleGrowthLaneStep(lane, Math.max(320, base * 2.1), isCurrent);
    return;
  }

  lane.session.inputChar(nextChar);
  lane.flash = "";

  if (lane.session.isPhraseComplete) {
    lane.completed += 1;
    if (isCurrent) sound.confirm();
    if (lane.phraseIdx + 1 >= growthDemoPhrases.length) {
      // 最終問題は確定色（committed）に変わったまま残して終了する
      lane.finished = true;
    } else {
      lane.phraseIdx += 1;
      setupGrowthLanePhrase(lane);
    }
    checkGrowthDemoCompletion();
    renderGrowthDemo();
    if (!growthDemoEnded) {
      scheduleGrowthLaneStep(lane, phrasePause, isCurrent);
    }
    return;
  }

  renderGrowthDemo();
  scheduleGrowthLaneStep(lane, demoKeyDelay(tier, base), isCurrent);
}

function checkGrowthDemoCompletion() {
  if (growthDemoEnded) return;
  const pastDone = Boolean(growthDemoPastLane?.finished);
  const curDone = Boolean(growthDemoCurrentLane?.finished);
  if (pastDone || curDone) {
    growthDemoEnded = true;
    stopGrowthDemoTimers();
  }
}

let growthDemoTarget: "oldest" | "middle" = "oldest";
let growthDemoCanToggleMiddle = false;

function calcMonthsDiff(curMonthKey?: string, refMonthKey?: string, fallbackMonths = 1): number {
  if (
    curMonthKey &&
    refMonthKey &&
    /^\d{4}-\d{2}$/.test(curMonthKey) &&
    /^\d{4}-\d{2}$/.test(refMonthKey)
  ) {
    const [cy, cm] = curMonthKey.split("-").map(Number);
    const [ry, rm] = refMonthKey.split("-").map(Number);
    return Math.max(1, (cy - ry) * 12 + (cm - rm));
  }
  return Math.max(1, fallbackMonths);
}

function getGrowthTargetLabels(seasonStore: TrainerSeasonStore) {
  const past = seasonStore.pastSeasons;
  const curKey = seasonStore.currentSeason.monthKey;
  const hasFullYear =
    past.length >= 11 ||
    (past.length > 0 && calcMonthsDiff(curKey, past[0]?.monthKey, past.length) >= 11);

  const formatPeriod = (target: "oldest" | "middle"): string => {
    if (past.length === 0) return "昔";
    if (hasFullYear) {
      return target === "oldest" ? "1年間" : "半年間";
    }
    const idx = target === "middle" ? Math.floor(past.length / 2) : 0;
    const ref = past[idx];
    const diff = calcMonthsDiff(curKey, ref?.monthKey, past.length - idx);
    if (diff >= 11) return "1年間";
    if (diff === 6) return "半年間";
    return `${diff}ヶ月間`;
  };

  return {
    canToggle: past.length >= 2,
    oldestText: formatPeriod("oldest"),
    middleText: formatPeriod("middle"),
  };
}

function startGrowthComparisonDemo(target: "oldest" | "middle" = growthDemoTarget) {
  const history = loadTrainerHistory();
  if (history.length < 2) return;
  const seasonStore = loadTrainerSeasons(history);

  stopDemoTimers();
  stopCountdown();
  stopAllGaze();
  stopGrowthDemoTimers();
  sound.enabled = settings.soundEnabled;
  sound.preload();

  const labels = getGrowthTargetLabels(seasonStore);
  growthDemoCanToggleMiddle = labels.canToggle;
  growthDemoTarget = growthDemoCanToggleMiddle ? target : "oldest";

  // 比較対象（一番古い保持シーズン または 中間シーズン。過去シーズンがない場合は履歴の前半）
  let pastKpm = 60;
  let pastMissed: Record<string, number> = {};
  let pastMissRate = 6;
  let refSeasonMonthKey: string | undefined;
  if (seasonStore.pastSeasons.length > 0) {
    const midIdx = Math.floor(seasonStore.pastSeasons.length / 2);
    const refSeason =
      growthDemoTarget === "middle" && growthDemoCanToggleMiddle
        ? seasonStore.pastSeasons[midIdx]
        : seasonStore.pastSeasons[0];
    refSeasonMonthKey = refSeason.monthKey;
    pastKpm = refSeason.avgKpm || 60;
    pastMissed = { ...refSeason.missedTotals };
    const totalMiss = Object.values(pastMissed).reduce((s, n) => s + n, 0);
    const estKeys = Math.max(100, refSeason.sessionCount * 160);
    pastMissRate = Math.min(18, Math.max(1.5, (totalMiss / estKeys) * 100));
  } else {
    const half = history.slice(0, Math.max(1, Math.floor(history.length / 2)));
    pastKpm = Math.round(half.reduce((s, r) => s + r.kpm, 0) / half.length);
    let totalK = 0;
    let totalM = 0;
    for (const r of half) {
      totalK += r.totalKeys;
      totalM += r.missKeys;
      for (const [k, c] of Object.entries(r.missedCharCounts)) {
        pastMissed[k.toLowerCase()] = (pastMissed[k.toLowerCase()] ?? 0) + c;
      }
    }
    pastMissRate = totalK > 0 ? (totalM / totalK) * 100 : 5;
  }

  // 今の自分（今月のベストスコア回：最高スコア・同点時は最高KPMで再生）
  let curKpm = 100;
  let curMissed: Record<string, number> = {};
  let curMissRate = 3;
  const curS = seasonStore.currentSeason;
  const curMonthKey = curS.monthKey ?? toLocalMonthKey(Date.now());
  const thisMonthRecords = history.filter((r) => toLocalMonthKey(r.timestamp) === curMonthKey);
  const pickBestRecord = (list: TrainerSessionRecord[]): TrainerSessionRecord | null => {
    let best: TrainerSessionRecord | null = null;
    for (const r of list) {
      if (
        !best ||
        r.score > best.score ||
        (r.score === best.score && r.kpm > best.kpm)
      ) {
        best = r;
      }
    }
    return best;
  };

  // 今月シーズン内の dailyBest からも最高スコア（同点時は最高KPM）を確認
  let seasonBestEntry: { score: number; kpm: number } | null = null;
  if (curS.dailyBest) {
    for (const d of Object.values(curS.dailyBest)) {
      if (
        !seasonBestEntry ||
        d.score > seasonBestEntry.score ||
        (d.score === seasonBestEntry.score && d.kpm > seasonBestEntry.kpm)
      ) {
        seasonBestEntry = d;
      }
    }
  }

  const bestMonthRecord = pickBestRecord(thisMonthRecords);
  if (bestMonthRecord) {
    const useSeasonEntry =
      seasonBestEntry &&
      (seasonBestEntry.score > bestMonthRecord.score ||
        (seasonBestEntry.score === bestMonthRecord.score &&
          seasonBestEntry.kpm > bestMonthRecord.kpm));
    curKpm = useSeasonEntry ? seasonBestEntry!.kpm : bestMonthRecord.kpm;
    for (const [k, c] of Object.entries(bestMonthRecord.missedCharCounts)) {
      curMissed[k.toLowerCase()] = (curMissed[k.toLowerCase()] ?? 0) + c;
    }
    curMissRate =
      bestMonthRecord.totalKeys > 0
        ? (bestMonthRecord.missKeys / bestMonthRecord.totalKeys) * 100
        : 0;
  } else if (seasonBestEntry && seasonBestEntry.kpm > 0) {
    curKpm = seasonBestEntry.kpm;
    curMissed = { ...curS.missedTotals };
    const totalMiss = Object.values(curMissed).reduce((s, n) => s + n, 0);
    const estKeys = Math.max(100, Math.max(1, curS.sessionCount) * 160);
    curMissRate = Math.min(18, Math.max(0.5, (totalMiss / estKeys) * 100));
  } else {
    const fallbackBest = pickBestRecord(history.slice(-5));
    if (fallbackBest) {
      curKpm = fallbackBest.kpm;
      for (const [k, c] of Object.entries(fallbackBest.missedCharCounts)) {
        curMissed[k.toLowerCase()] = (curMissed[k.toLowerCase()] ?? 0) + c;
      }
      curMissRate =
        fallbackBest.totalKeys > 0
          ? (fallbackBest.missKeys / fallbackBest.totalKeys) * 100
          : 0;
    }
  }

  // 短い文を固定順で取得し、約1分（55秒目安）で終わる問題数に自動調整
  const normalPool = phrases.filter((p) => p.difficulty === "normal");
  const refKpm = Math.max(pastKpm, curKpm, 60);
  const targetKeys = Math.round(refKpm * 0.92);
  const picked: Phrase[] = [];
  let accumKeys = 0;
  for (const p of normalPool) {
    const kanaLen = p.chunks.reduce((s, c) => s + c.kana.length, 0);
    const estRomaji = Math.max(14, Math.round(kanaLen * 1.95));
    picked.push(p);
    accumKeys += estRomaji;
    if (picked.length >= 3 && (accumKeys >= targetKeys || picked.length >= 12)) {
      break;
    }
  }

  const pastLabel = (() => {
    const past = seasonStore.pastSeasons;
    if (past.length === 0) return "昔のあなた";
    const curKey = seasonStore.currentSeason.monthKey;
    const hasFullYear =
      past.length >= 11 ||
      calcMonthsDiff(curKey, past[0]?.monthKey, past.length) >= 11;
    if (hasFullYear) {
      return growthDemoTarget === "middle" ? "半年前のあなた" : "1年前のあなた";
    }
    const idx =
      growthDemoTarget === "middle" && growthDemoCanToggleMiddle
        ? Math.floor(past.length / 2)
        : 0;
    const diff = calcMonthsDiff(curKey, refSeasonMonthKey, past.length - idx);
    if (diff >= 11) return "1年前のあなた";
    if (diff === 6) return "半年前のあなた";
    return `${diff}ヶ月前のあなた`;
  })();
  const curLabel = "今のあなた";

  growthDemoPhrases = picked.length > 0 ? picked : normalPool.slice(0, 5);
  growthDemoPastLane = buildGrowthDemoLaneProfile(pastLabel, pastKpm, pastMissed, pastMissRate);
  growthDemoCurrentLane = buildGrowthDemoLaneProfile(curLabel, curKpm, curMissed, curMissRate);
  setupGrowthLanePhrase(growthDemoPastLane);
  setupGrowthLanePhrase(growthDemoCurrentLane);

  growthDemoEnded = false;
  screen = "growth-demo";
  render();

  // 少し間を置いて上下同時にスタート
  scheduleGrowthLaneStep(growthDemoPastLane, 450, false);
  scheduleGrowthLaneStep(growthDemoCurrentLane, 450, true);
}

function renderGrowthDemoLaneHtml(lane: GrowthDemoLane, variant: "past" | "current"): string {
  const total = Math.max(1, growthDemoPhrases.length);
  const pct = lane.finished
    ? 100
    : Math.min(
        100,
        Math.round(((lane.phraseIdx + (lane.session ? lane.session.getProgress() : 0)) / total) * 100)
      );

  let stageInnerHtml = "";
  if (!lane.session) {
    stageInnerHtml = `
      <div class="growth-lane-done">
        <strong>完走しました！</strong>
      </div>
    `;
  } else {
    const phrase = growthDemoPhrases[Math.min(lane.phraseIdx, growthDemoPhrases.length - 1)];
    const fullSentence = phrase.chunks.map((c) => c.display).join("");
    const segmentsHtml = renderSessionSegmentsHtml(lane.session);

    stageInnerHtml = `
      <div class="original-sentence growth-fixed-line">${escapeHtml(fullSentence)}</div>
      <div class="chunks-display growth-fixed-chunks">${segmentsHtml}</div>
    `;
  }

  return `
    <div class="growth-lane growth-lane-${variant} ${lane.finished ? "growth-lane-finished" : ""}">
      <div class="growth-lane-head">
        <div class="growth-lane-title">
          <span class="badge ${variant === "current" ? "growth-badge-current" : "growth-badge-past"}">${escapeHtml(lane.label)}</span>
          <span class="growth-lane-kpm">${lane.kpm} KPM</span>
          ${lane.finished ? `<span class="badge growth-badge-done">完走！</span>` : ""}
        </div>
        <span class="pill">完了 <strong>${lane.completed} / ${total} 問</strong></span>
      </div>
      <div class="progress-track">
        <div class="progress-fill ${variant === "current" ? "growth-fill-current" : "growth-fill-past"}" style="width: ${pct}%"></div>
      </div>
      <div class="stage growth-lane-stage ${lane.flash === "miss" ? "flash-miss" : lane.flash === "convert" ? "flash-convert" : ""}">
        ${stageInnerHtml}
      </div>
    </div>
  `;
}

function renderGrowthDemo() {
  if (!growthDemoPastLane || !growthDemoCurrentLane) return;
  const total = growthDemoPhrases.length;
  const kpmDiff = growthDemoCurrentLane.kpm - growthDemoPastLane.kpm;
  const diffLabel =
    kpmDiff > 0 ? `+${kpmDiff} KPM アップ！` : kpmDiff < 0 ? `${kpmDiff} KPM` : "同じペース";

  const lanesHtml = `
    ${renderGrowthDemoLaneHtml(growthDemoPastLane, "past")}
    ${renderGrowthDemoLaneHtml(growthDemoCurrentLane, "current")}
  `;
  const footerText = growthDemoEnded
    ? `完了：${growthDemoPastLane.label} ${growthDemoPastLane.completed} / ${total} 問 ／ ${growthDemoCurrentLane.label} ${growthDemoCurrentLane.completed} / ${total} 問`
    : "";

  // 既に成長比較カードが描画済みならレーンとフッターのみ差分更新し、上部「成長比較」バッジの明滅を途切れさせない
  const existingStack = app.querySelector<HTMLElement>("#growth-lanes-stack");
  const existingFooter = app.querySelector<HTMLElement>("#growth-demo-footer-text");
  if (existingStack && existingFooter) {
    existingStack.innerHTML = lanesHtml;
    existingFooter.textContent = footerText;
    return;
  }

  app.innerHTML = `
    <div class="card play-card growth-demo-card">
      <div class="play-topbar">
        <div class="play-badges">
          <span class="badge demo-badge">成長比較</span>
          <span class="badge badge-opt">${escapeHtml(diffLabel)}</span>
        </div>
        <div class="stats-pills">
          <span class="pill">出題数 <strong>${total} 問</strong></span>
        </div>
      </div>

      <div class="growth-lanes-stack" id="growth-lanes-stack">
        ${lanesHtml}
      </div>

      <div class="play-footer">
        <span id="growth-demo-footer-text">${escapeHtml(footerText)}</span>
        <button class="secondary-btn" id="growth-demo-back-btn">Esc で戻る</button>
      </div>
    </div>
  `;

  app.querySelector("#growth-demo-back-btn")?.addEventListener("click", () => {
    stopGrowthDemoAndReturnToTrainer();
  });
}

function renderTrainer() {
  destroyTrainerAvatars();
  const prevScrollTop = app.querySelector<HTMLElement>(".trainer-card")?.scrollTop ?? 0;
  const history = loadTrainerHistory();
  const seasonStore = loadTrainerSeasons(history);
  const analysis = analyzeTrainerHistory(history, seasonStore);
  const promptText = buildAiTrainingPrompt(analysis, trainerPromptCount, trainerPromptTopic);

  if (analysis.sessionCount === 0) {
    const backLabel = trainerReturnScreen === "result" ? "結果へ戻る" : "タイトルへ戻る";
    app.innerHTML = `
      <div class="card trainer-card">
        <div class="header trainer-header settings-sticky-header">
          <div class="settings-title-left">
            <button
              class="settings-back-icon-btn"
              id="trainer-back-btn"
              type="button"
              title="${backLabel}"
              aria-label="${backLabel}"
            >
              <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                <path d="M19 12H5"></path>
                <path d="M12 19l-7-7 7-7"></path>
              </svg>
            </button>
            <div class="title-wrap">
              <h1>パーソナルトレーナー</h1>
              <p>まだ練習記録がありません</p>
            </div>
          </div>
          <div class="trainer-header-actions">
            ${
              IS_DEV_BUILD
                ? `<button class="secondary-btn" id="trainer-dummy-btn" data-tooltip="過去5シーズン＋今シーズンの確認用ダミーデータを投入します">ダミーデータ</button>`
                : ""
            }
          </div>
        </div>

        <div class="sub-panel trainer-panel trainer-recommend-panel calibration-cta-panel">
          <div class="trainer-recommend-box">
            <div class="trainer-recommend-info">
              <div class="trainer-recommend-label">初回おすすめ・実力計測モード</div>
              <div class="trainer-recommend-title">まずは 1 分間の実力計測から始めましょう</div>
              <div class="trainer-recommend-reason">
                現在の入力速度と正確率を計測し、あなたにぴったりの開始レベルを判定します。
              </div>
            </div>
            <button class="primary-btn trainer-rec-btn" id="trainer-start-calibration-btn">実力計測をはじめる（1分間）</button>
          </div>
        </div>

        ${buildMainModesGroupHtml(false)}
      </div>
    `;

    bindMainModesGroupEvents();
    app.querySelector("#trainer-start-calibration-btn")?.addEventListener("click", () => {
      startCalibration();
    });
    app.querySelector("#trainer-dummy-btn")?.addEventListener("click", () => {
      injectDummyTrainerSeasonData();
      render();
    });
    app.querySelector("#trainer-back-btn")?.addEventListener("click", () => {
      screen = trainerReturnScreen;
      render();
    });
    return;
  }

  const maxChartKpm = Math.max(80, ...analysis.recentRecords.map((r) => r.kpm));
  const totalHandMisses = analysis.handMisses.left + analysis.handMisses.right;
  const leftPct = totalHandMisses > 0 ? Math.round((analysis.handMisses.left / totalHandMisses) * 100) : 50;
  const rightPct = totalHandMisses > 0 ? 100 - leftPct : 50;

  const backLabel = trainerReturnScreen === "result" ? "結果へ戻る" : "タイトルへ戻る";

  app.innerHTML = `
    <div class="card trainer-card">
      <div class="header trainer-header settings-sticky-header">
        <div class="settings-title-left">
          <button
            class="settings-back-icon-btn"
            id="trainer-back-btn"
            type="button"
            title="${backLabel}"
            aria-label="${backLabel}"
          >
            <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <path d="M19 12H5"></path>
              <path d="M12 19l-7-7 7-7"></path>
            </svg>
          </button>
          <div class="title-wrap">
            <h1>パーソナルトレーナー</h1>
          </div>
        </div>
        <div class="trainer-header-actions">
          ${
            IS_DEV_BUILD
              ? `<button class="secondary-btn" id="trainer-dummy-btn" data-tooltip="過去5シーズン＋今シーズンの確認用ダミーデータを投入します">ダミーデータ</button>`
              : ""
          }
        </div>
      </div>

      <div class="trainer-summary-grid">
        <div class="trainer-stat-card">
          <span class="trainer-stat-label">平均スコア</span>
          <strong class="trainer-stat-val">${analysis.avgScore}<small>点</small></strong>
          <span class="trainer-stat-sub">最高 ${analysis.bestScore}点</span>
        </div>
        <div class="trainer-stat-card">
          <span class="trainer-stat-label">平均スピード <span class="speed-rank-badge">${escapeHtml(getKpmRankTitle(analysis.avgKpm))}</span></span>
          <strong class="trainer-stat-val accent">${analysis.avgKpm}<small> KPM</small></strong>
          <span class="trainer-stat-sub">最高 ${analysis.bestKpm} KPM（${escapeHtml(getKpmRankTitle(analysis.bestKpm))}）</span>
        </div>
        <div class="trainer-stat-card">
          <span class="trainer-stat-label">平均正確率</span>
          <strong class="trainer-stat-val good">${analysis.avgAccuracy}<small>%</small></strong>
          <span class="trainer-stat-sub">変換ミス累計 ${analysis.totalConvertMisses}回</span>
        </div>
        <div class="trainer-stat-card">
          <span class="trainer-stat-label">85点以上連続</span>
          <strong class="trainer-stat-val warn">${analysis.clearStreak}<small>回</small></strong>
          <span class="trainer-stat-sub">目標 3回連続クリア</span>
        </div>
      </div>

      <div class="trainer-two-col">
        <div class="sub-panel trainer-panel trainer-praise-panel">
          <h3>✨ 成長ポイント・よかった点</h3>
          <div class="trainer-panel-with-avatar">
            <ul class="trainer-bullet-list">
              ${analysis.praises.map((p) => `<li>${escapeHtml(p)}</li>`).join("")}
            </ul>
            ${
              settings.avatarMode !== "off"
                ? `<div class="trainer-inline-avatar" id="trainer-praise-avatar" aria-hidden="true"></div>`
                : ""
            }
          </div>
        </div>

        <div class="sub-panel trainer-panel trainer-advice-panel">
          <h3>💡 傾向とワンポイントアドバイス</h3>
          <div class="trainer-panel-with-avatar">
            <ul class="trainer-bullet-list">
              ${analysis.advices.map((a) => `<li>${escapeHtml(a)}</li>`).join("")}
            </ul>
            ${
              settings.avatarMode !== "off"
                ? `<div class="trainer-inline-avatar" id="trainer-advice-avatar" aria-hidden="true"></div>`
                : ""
            }
          </div>
        </div>
      </div>

      <div class="trainer-two-col">
        <div class="sub-panel trainer-panel" id="trainer-hm-panel">
          <div class="trainer-panel-head">
            <h3>⌨️ 苦手キーヒートマップ</h3>
            ${
              totalHandMisses > 0
                ? `<span class="trainer-mini-meta">左手 ${leftPct}% ／ 右手 ${rightPct}%</span>`
                : `<span class="trainer-mini-meta">ミスなし！</span>`
            }
          </div>
          ${renderTrainerHeatmap(
            analysis.missedTotals,
            analysis.gazeKeyboardTotals,
            analysis.gazePeekedTotals
          )}
          <div class="trainer-hm-footer">
            <div class="trainer-hm-legend" id="trainer-hm-legend">
              <span class="hm-legend-item" data-hm-layer="miss-low"><i class="hm-dot low"></i>少し</span>
              <span class="hm-legend-item" data-hm-layer="miss-mid"><i class="hm-dot mid"></i>やや多い</span>
              <span class="hm-legend-item" data-hm-layer="miss-high"><i class="hm-dot high"></i>要注意</span>
              ${
                Object.values(analysis.gazeKeyboardTotals).some((v) => v >= 1) ||
                Object.values(analysis.gazePeekedTotals).some((v) => v >= 1) ||
                analysis.topGazeKeyboardKeys.some(([, v]) => v >= 1) ||
                seasonStore.pastSeasons.some((s) => Object.values(s.gazeTotals ?? {}).some((v) => v >= 1))
                  ? `<span class="hm-legend-item" data-hm-layer="gaze"><i class="hm-dot gaze"></i>手元見がち</span>`
                  : ""
              }
            </div>
            ${
              seasonStore.pastSeasons.length >= 1
                ? `<button
                    class="secondary-btn hm-timeline-play-btn"
                    id="hm-timeline-play-btn"
                    type="button"
                    data-tooltip="記録を再生します"
                  >見る</button>`
                : ""
            }
          </div>
        </div>

        <div class="sub-panel trainer-panel">
          <div class="trainer-panel-head">
            <h3>📈 最近の成長グラフ</h3>
            <span class="trainer-mini-meta">棒：スコア ／ 下段：KPM</span>
          </div>
          <div class="trainer-chart">
            ${analysis.recentRecords
              .map((r) => {
                const barH = Math.max(8, Math.min(100, r.score));
                const kpmPct = Math.round((r.kpm / maxChartKpm) * 100);
                const barCls = r.score >= 85 ? "chart-bar-good" : "chart-bar-normal";
                return `
                  <div class="chart-col" title="${escapeHtml(`${r.dateLabel} ${r.modeLabel}：${r.score}点 / ${r.kpm} KPM / 正確率${r.accuracy}%`)}">
                    <span class="chart-val">${r.score}</span>
                    <div class="chart-track">
                      <div class="chart-bar ${barCls}" style="height:${barH}%"></div>
                    </div>
                    <span class="chart-kpm" style="opacity:${Math.max(0.55, kpmPct / 100)}">${r.kpm}</span>
                  </div>`;
              })
              .join("")}
          </div>
          ${(() => {
            if (seasonStore.pastSeasons.length < 1) return "";
            const gLabels = getGrowthTargetLabels(seasonStore);
            if (!gLabels.canToggle) {
              growthDemoTarget = "oldest";
              return `<div class="trainer-chart-footer">
                  <button
                    class="primary-btn trainer-growth-btn"
                    id="trainer-growth-demo-btn"
                    data-tooltip="昔の自分と今の自分を見比べます"
                  >成長を見る</button>
                </div>`;
            }
            const activePeriodText =
              growthDemoTarget === "middle" ? gLabels.middleText : gLabels.oldestText;
            const nextPeriodText =
              growthDemoTarget === "middle" ? gLabels.oldestText : gLabels.middleText;
            return `<div class="trainer-chart-footer">
                <div class="trainer-growth-split">
                  <button
                    class="secondary-btn trainer-growth-period-btn"
                    id="trainer-growth-period-btn"
                    type="button"
                    data-tooltip="クリックで「${escapeHtml(nextPeriodText)}」に切り替え"
                  >${escapeHtml(activePeriodText)}の</button>
                  <button
                    class="primary-btn trainer-growth-btn trainer-growth-split-main"
                    id="trainer-growth-demo-btn"
                    type="button"
                    data-tooltip="${escapeHtml(activePeriodText)}の成長を見比べます"
                  >成長を見る</button>
                </div>
              </div>`;
          })()}
        </div>
      </div>

      ${
        analysis.recommendation
          ? `<div class="sub-panel trainer-panel trainer-recommend-panel">
              <div class="trainer-recommend-box">
                <div class="trainer-recommend-info">
                  <div class="trainer-recommend-label">今日のおすすめ特訓</div>
                  <div class="trainer-recommend-title">${escapeHtml(analysis.recommendation.title)}</div>
                  <div class="trainer-recommend-reason">${escapeHtml(analysis.recommendation.reason)}</div>
                </div>
                <button class="primary-btn trainer-rec-btn" id="trainer-start-rec-btn">この練習を始める</button>
              </div>
            </div>`
          : ""
      }

      <div class="sub-panel trainer-panel trainer-prompt-panel">
        <div class="trainer-prompt-head">
          <div>
            <h3>🤖 AI特訓単語集の作成プロンプト</h3>
            <p class="trainer-prompt-desc">
              「今すぐ作る」で内蔵辞書から特訓セットを作成するか、プロンプトを AI に貼ってファイルを作成できます。
            </p>
          </div>
          <div class="trainer-prompt-controls">
            <button class="toggle-chip" id="trainer-prompt-topic-chip" data-tooltip="特訓単語集のテーマを切り替えます">
              <span class="chip-label">テーマ</span>
              <strong>${escapeHtml(promptTopicLabel(trainerPromptTopic))}</strong>
            </button>
            <button class="toggle-chip" id="trainer-prompt-count-chip" data-tooltip="作成する特訓単語の問題数を切り替えます">
              <span class="chip-label">問題数</span>
              <strong>${trainerPromptCount}問</strong>
            </button>
            <button class="secondary-btn trainer-local-json-btn" id="trainer-create-local-json-btn" data-tooltip="内蔵辞書から苦手キーと手元を見やすいキーを抽出して特訓セットを作成します">今すぐ作る</button>
            <button class="secondary-btn" id="trainer-editor-btn">お題エディタ</button>
            <button class="primary-btn trainer-copy-btn" id="trainer-copy-prompt-btn">プロンプトをコピー</button>
          </div>
        </div>
        <textarea class="trainer-prompt-box" id="trainer-prompt-text" readonly rows="6">${escapeHtml(promptText)}</textarea>
        ${
          trainerCopyFeedback
            ? `<div class="trainer-prompt-footer">
          <span class="trainer-copy-feedback">${escapeHtml(trainerCopyFeedback)}</span>
        </div>`
            : ""
        }
      </div>
    </div>
  `;

  const nextTrainerCard = app.querySelector<HTMLElement>(".trainer-card");
  if (nextTrainerCard && prevScrollTop > 0) {
    nextTrainerCard.scrollTop = prevScrollTop;
  }

  mountTrainerPanelAvatars();

  app.querySelector("#trainer-dummy-btn")?.addEventListener("click", () => {
    injectDummyTrainerSeasonData();
    render();
  });

  app.querySelector("#trainer-back-btn")?.addEventListener("click", () => {
    screen = trainerReturnScreen;
    render();
  });

  app.querySelector("#trainer-growth-period-btn")?.addEventListener("click", () => {
    growthDemoTarget = growthDemoTarget === "oldest" ? "middle" : "oldest";
    const gLabels = getGrowthTargetLabels(seasonStore);
    const activePeriodText =
      growthDemoTarget === "middle" ? gLabels.middleText : gLabels.oldestText;
    const nextPeriodText =
      growthDemoTarget === "middle" ? gLabels.oldestText : gLabels.middleText;
    const periodBtn = app.querySelector<HTMLButtonElement>("#trainer-growth-period-btn");
    const demoBtn = app.querySelector<HTMLButtonElement>("#trainer-growth-demo-btn");
    if (periodBtn) {
      periodBtn.textContent = `${activePeriodText}の`;
      periodBtn.dataset.tooltip = `クリックで「${nextPeriodText}」に切り替え`;
    }
    if (demoBtn) {
      demoBtn.dataset.tooltip = `${activePeriodText}の成長を見比べます`;
    }
  });

  app.querySelector("#trainer-growth-demo-btn")?.addEventListener("click", () => {
    startGrowthComparisonDemo(growthDemoTarget);
  });

  app.querySelector("#trainer-editor-btn")?.addEventListener("click", () => {
    openEditorScreen();
  });

  app.querySelector("#trainer-start-rec-btn")?.addEventListener("click", () => {
    if (!analysis.recommendation) return;
    if (analysis.recommendation.wordSet) {
      settings.wordSet = analysis.recommendation.wordSet;
      saveSettings();
    }
    startGame(analysis.recommendation.difficulty);
  });

  app.querySelector("#trainer-create-local-json-btn")?.addEventListener("click", () => {
    const allBuiltInWords = getAllBuiltInWordPoolUnique();
    const generated = buildLocalTrainingJson(analysis, allBuiltInWords, trainerPromptCount);
    void (async () => {
      try {
        if (settings.classroomMode && usbActiveDrive) {
          await invoke<string>("save_usb_wordset_json", {
            driveRoot: usbActiveDrive.root_path,
            name: generated.setName,
            content: generated.jsonText,
          });
        } else {
          await invoke<string>("save_external_wordset_json", {
            name: generated.setName,
            content: generated.jsonText,
          });
        }
        await tryLoadExternalWordSets();
        const keyInfo =
          generated.targetKeys.length > 0
            ? ` 対象：${generated.targetKeys
                .slice(0, 5)
                .map((k) => (k === "-" ? "ー" : k.toUpperCase()))
                .join("・")}`
            : "";
        trainerCopyFeedback = `「${generated.fileName}」を作成しました！${keyInfo}`;
      } catch {
        // ブラウザ環境フォールバック：JSON ファイルとしてダウンロード
        const blob = new Blob([generated.jsonText], { type: "application/json;charset=utf-8" });
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = generated.fileName;
        a.click();
        URL.revokeObjectURL(url);
        trainerCopyFeedback = `「${generated.fileName}」をダウンロードしました！`;
      }
      render();
    })();
  });

  stopHeatmapTimeline();
  const hmPanelEl = app.querySelector<HTMLElement>("#trainer-hm-panel");
  const hmBoardEl = app.querySelector<HTMLElement>("#trainer-hm-keyboard");
  const hmPlayBtn = app.querySelector<HTMLButtonElement>("#hm-timeline-play-btn");

  const latestGazeTotals: Record<string, number> = {};
  for (const [k, v] of Object.entries(analysis.gazeKeyboardTotals)) {
    latestGazeTotals[k] = (latestGazeTotals[k] ?? 0) + v;
  }
  for (const [k, v] of Object.entries(analysis.gazePeekedTotals)) {
    latestGazeTotals[k] = (latestGazeTotals[k] ?? 0) + v;
  }

  let hmTimelineActive = false;

  const restoreLatestHeatmap = () => {
    if (!hmTimelineActive && !hmTimelinePlaying) return;
    stopHeatmapTimeline();
    hmTimelineActive = false;
    hmBoardEl?.classList.remove("hm-timeline-active");
    if (hmPlayBtn) {
      hmPlayBtn.disabled = false;
      hmPlayBtn.classList.remove("playing");
      hmPlayBtn.dataset.tooltip = "記録を再生します";
    }
    if (hmBoardEl) {
      applyHeatmapFrameToDom(hmBoardEl, analysis.missedTotals, latestGazeTotals);
    }
  };

  if (hmPlayBtn && hmBoardEl && seasonStore.pastSeasons.length >= 1) {
    const frames: { missed: Record<string, number>; gaze: Record<string, number> }[] =
      seasonStore.pastSeasons.map((s) => ({
        missed: s.missedTotals,
        gaze: s.gazeTotals ?? {},
      }));
    if (seasonStore.currentSeason.sessionCount > 0) {
      frames.push({
        missed: seasonStore.currentSeason.missedTotals,
        gaze:
          Object.keys(seasonStore.currentSeason.gazeTotals ?? {}).length > 0
            ? (seasonStore.currentSeason.gazeTotals ?? {})
            : latestGazeTotals,
      });
    }

    const previewOldestFrame = () => {
      if (frames.length === 0 || hmTimelinePlaying) return;
      hmTimelineActive = true;
      hmBoardEl.classList.add("hm-timeline-active");
      applyHeatmapFrameToDom(hmBoardEl, frames[0].missed, frames[0].gaze);
    };

    const startTimelinePlayback = () => {
      if (frames.length === 0 || hmTimelinePlaying) return;
      stopHeatmapTimeline();
      hmTimelineActive = true;
      hmTimelinePlaying = true;
      hmBoardEl.classList.add("hm-timeline-active");
      hmPlayBtn.classList.add("playing");
      hmPlayBtn.disabled = true;
      delete hmPlayBtn.dataset.tooltip;
      let frameIdx = 0;

      const finishPlayback = () => {
        hmTimelineTimer = null;
        hmTimelinePlaying = false;
        if (screen !== "trainer") return;
        hmPlayBtn.disabled = false;
        hmPlayBtn.classList.remove("playing");
        hmPlayBtn.dataset.tooltip = "記録を再生します";
        // 再生終了時点で「見る」ボタンにマウスが乗ったままなら、すぐ一番古い記録へ表示を戻す
        if (hmPlayBtn.matches(":hover")) {
          previewOldestFrame();
        }
      };

      const step = () => {
        if (!hmTimelinePlaying || screen !== "trainer") {
          stopHeatmapTimeline();
          return;
        }
        const f = frames[frameIdx];
        applyHeatmapFrameToDom(hmBoardEl, f.missed, f.gaze);
        if (frameIdx + 1 >= frames.length) {
          // 最後の月のグラデーション完了を待ってから再生終了処理を行う
          hmTimelineTimer = window.setTimeout(finishPlayback, 760);
          return;
        }
        frameIdx += 1;
        hmTimelineTimer = window.setTimeout(step, 900);
      };
      step();
    };

    hmPlayBtn.addEventListener("mouseenter", () => {
      previewOldestFrame();
    });

    hmPlayBtn.addEventListener("mouseleave", () => {
      if (!hmTimelinePlaying) {
        restoreLatestHeatmap();
      }
    });

    hmPlayBtn.addEventListener("click", (ev) => {
      ev.stopPropagation();
      startTimelinePlayback();
    });

    hmPanelEl?.addEventListener("mouseleave", () => {
      restoreLatestHeatmap();
    });
  }

  app.querySelectorAll<HTMLElement>("#trainer-hm-legend .hm-legend-item").forEach((item) => {
    item.addEventListener("mouseenter", () => {
      if (!hmBoardEl) return;
      const layer = item.dataset.hmLayer ?? "";
      if (layer) hmBoardEl.dataset.layer = layer;
      item.classList.add("active");
    });
    item.addEventListener("mouseleave", () => {
      if (hmBoardEl) delete hmBoardEl.dataset.layer;
      item.classList.remove("active");
    });
  });

  bindCycleControl(app.querySelector("#trainer-prompt-topic-chip"), (delta) => {
    trainerPromptTopic = cycleValue(PROMPT_TOPICS, trainerPromptTopic, delta);
    trainerCopyFeedback = "";
    render();
  });

  bindCycleControl(app.querySelector("#trainer-prompt-count-chip"), (delta) => {
    trainerPromptCount = cycleValue([30, 50, 100] as const, trainerPromptCount, delta);
    trainerCopyFeedback = "";
    render();
  });

  app.querySelector("#trainer-copy-prompt-btn")?.addEventListener("click", async () => {
    try {
      await navigator.clipboard.writeText(promptText);
      trainerCopyFeedback = "✅ コピーしました！ChatGPT や Gemini の入力欄に貼り付けて送信してください。";
    } catch {
      const ta = app.querySelector<HTMLTextAreaElement>("#trainer-prompt-text");
      if (ta) {
        ta.select();
        document.execCommand("copy");
        trainerCopyFeedback = "✅ コピーしました！ChatGPT や Gemini に貼り付けてください。";
      } else {
        trainerCopyFeedback = "テキスト欄を選択して Ctrl+C でコピーしてください。";
      }
    }
    render();
  });
}

function render() {
  if (screen !== "trainer") {
    stopHeatmapTimeline();
    destroyTrainerAvatars();
  }
  if (screen !== "settings") {
    destroySettingsAvatarPreview();
    destroySettingsKeycapPreview();
  }
  if (screen === "title") {
    renderTitle();
    resetIdleTimer();
  } else {
    clearIdleTimer();
    if (screen === "course") renderCourse();
    else if (screen === "settings") renderSettings();
    else if (screen === "editor") renderEditor();
    else if (screen === "trainer") renderTrainer();
    else if (screen === "growth-demo") renderGrowthDemo();
    else if (screen === "play") renderPlay();
    else renderResult();
  }
  syncAvatarScreenAppearance();
  renderUsbPromptModal();
}

function parseExternalWordSetFile(file: ExternalWordSetFile): Phrase[] {
  const raw = file.content.replace(/^\uFEFF/, "");
  if (file.ext === "json") {
    try {
      const parsed = JSON.parse(raw);
      if (!Array.isArray(parsed)) return [];
      const out: Phrase[] = [];
      parsed.forEach((item, idx) => {
        if (item && Array.isArray(item.chunks) && item.chunks.length > 0) {
          out.push({
            id: `ext-${file.name}-${idx + 1}`,
            difficulty: "word",
            category: file.name,
            chunks: item.chunks,
          });
        } else if (item && typeof item.kana === "string" && item.kana.trim()) {
          const kana = item.kana.trim();
          const display = typeof item.display === "string" && item.display.trim() ? item.display.trim() : kana;
          out.push({
            id: `ext-${file.name}-${idx + 1}`,
            difficulty: "word",
            category: file.name,
            chunks: [{ kana, display }],
          });
        }
      });
      return out;
    } catch {
      return [];
    }
  }

  // CSV / TXT: 1行に「よみがな,表示」またはタブ区切り
  const lines = raw.split(/\r?\n/);
  const out: Phrase[] = [];
  lines.forEach((line, idx) => {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) return;
    const parts = trimmed.includes("\t") ? trimmed.split("\t") : trimmed.split(",");
    const kana = (parts[0] ?? "").trim();
    const display = (parts[1] ?? "").trim() || kana;
    if (!kana) return;
    if (idx === 0 && (kana === "よみがな" || kana.toLowerCase() === "kana")) return;
    out.push({
      id: `ext-${file.name}-${out.length + 1}`,
      difficulty: "word",
      category: file.name,
      chunks: [{ kana, display }],
    });
  });
  return out;
}

async function tryLoadExternalWordSets() {
  try {
    wordsetsDirPath = await invoke<string>("get_wordsets_dir");
    const files = await invoke<ExternalWordSetFile[]>("load_external_wordsets");
    const map = new Map<string, Phrase[]>();
    for (const f of files) {
      const parsed = parseExternalWordSetFile(f);
      if (parsed.length > 0) map.set(f.name, parsed);
    }
    if (settings.classroomMode && usbActiveDrive) {
      try {
        const usbFiles = await invoke<ExternalWordSetFile[]>("load_usb_wordsets", {
          driveRoot: usbActiveDrive.root_path,
        });
        for (const f of usbFiles) {
          const parsed = parseExternalWordSetFile(f);
          if (parsed.length > 0) map.set(f.name, parsed);
        }
      } catch {
        // USB 読み込み失敗時は無視
      }
    }
    externalWordSets = Array.from(map.entries()).map(([name, phrases]) => ({
      name,
      phrases,
    }));
    if (
      settings.wordSet.startsWith("ext:") &&
      !externalWordSets.some((s) => `ext:${s.name}` === settings.wordSet)
    ) {
      settings.wordSet = "basic";
      saveSettings();
    }
    if (screen === "title" || screen === "settings") render();
  } catch {
    // ブラウザ実行時など Tauri 未接続時は内蔵データのみ利用
  }
}

async function handleEditorDroppedFiles(paths: string[]) {
  const validFiles: ExternalWordSetFile[] = [];
  for (const p of paths) {
    try {
      const file = await invoke<ExternalWordSetFile>("read_wordset_file", { path: p });
      validFiles.push(file);
    } catch {
      // 非対応ファイルはスキップ
    }
  }
  if (validFiles.length === 0) {
    editorStatus = "対応形式（.csv / .txt / .json）のファイルをドロップしてください。";
    render();
    return;
  }

  // 1件・複数件ともドロップした瞬間に即座に wordsets へ保存・追加する
  let savedCount = 0;
  let lastSaved = "";
  let lastEntryCount = 0;
  for (const f of validFiles) {
    const parsed = parseExternalWordSetFile(f);
    if (parsed.length === 0) continue;
    const csv =
      parsed
        .map(
          (p) =>
            `${p.chunks.map((c) => c.kana).join("")},${p.chunks.map((c) => c.display).join("")}`
        )
        .join("\n") + "\n";
    try {
      await invoke<string>("save_external_wordset", { name: f.name, content: csv });
      savedCount += 1;
      lastSaved = f.name;
      lastEntryCount = parsed.length;
    } catch {
      // ignore individual error
    }
  }
  await tryLoadExternalWordSets();
  if (savedCount > 0) {
    openEditorScreen(lastSaved);
    editorStatus =
      savedCount === 1
        ? `「${lastSaved}」を追加しました（${lastEntryCount}問）！`
        : `${savedCount}件のファイルを追加しました！`;
    render();
  } else {
    editorStatus = "有効な単語データを読み込めませんでした。";
    render();
  }
}

async function setupEditorDragDrop() {
  try {
    const win = getCurrentWindow();
    await win.onDragDropEvent((event) => {
      if (screen !== "editor") return;
      const card = document.querySelector(".editor-card");
      if (event.payload.type === "over" || event.payload.type === "enter") {
        card?.classList.add("drop-active");
      } else if (event.payload.type === "leave") {
        card?.classList.remove("drop-active");
      } else if (event.payload.type === "drop") {
        card?.classList.remove("drop-active");
        void handleEditorDroppedFiles(event.payload.paths);
      }
    });
  } catch {
    // ブラウザ実行時は無視
  }
}

const APP_WINDOW_TITLE = IS_DEV_BUILD
  ? `日本語入力マスター v${pkg.version}`
  : "日本語入力マスター";
const EDITOR_WINDOW_TITLE = IS_DEV_BUILD
  ? `お題エディタ - 日本語入力マスター v${pkg.version}`
  : "お題エディタ - 日本語入力マスター";

async function showMainWindowReady() {
  try {
    const win = getCurrentWindow();
    await win.setTitle(launchedAsEditor ? EDITOR_WINDOW_TITLE : APP_WINDOW_TITLE);
    await new Promise<void>((resolve) =>
      requestAnimationFrame(() => requestAnimationFrame(() => resolve()))
    );
    await win.show();
  } catch {
    // ブラウザ実行時は無視
  }
}

function triggerStartupAvatarWave() {
  window.setTimeout(() => {
    if (!isTitleAvatarVisible()) return;
    leftAvatar?.playBye(1800);
    rightAvatar?.playBye(1800);
  }, 350);
}

async function initApp() {
  await tryLoadExternalWordSets();
  void setupEditorDragDrop();
  try {
    launchedAsEditor = await invoke<boolean>("is_editor_launch");
  } catch {
    launchedAsEditor = false;
  }
  if (launchedAsEditor) {
    document.title = EDITOR_WINDOW_TITLE;
    openEditorScreen();
  } else {
    if (settings.classroomMode || !hasLocalPersonalData()) {
      await pollUsbDrives();
      syncUsbPolling();
    }
    render();
    if (settings.autoCheckUpdate) {
      void checkForAppUpdate(false);
    }
  }
  await showMainWindowReady();
  triggerStartupAvatarWave();
}

document.title = APP_WINDOW_TITLE;
updateViewportScale();
syncAvatarStage();
startAvatarIdleMotion();
window.addEventListener("resize", () => {
  updateViewportScale();
  syncAvatarStage();
});
window.addEventListener("keydown", handleKeyDown);
window.addEventListener("mousemove", (e) => {
  if (demoActive) {
    if (performance.now() - demoStartedAt < demoMouseGraceMs) {
      demoLastMouseX = e.clientX;
      demoLastMouseY = e.clientY;
      return;
    }
    if (demoLastMouseX === null || demoLastMouseY === null) {
      demoLastMouseX = e.clientX;
      demoLastMouseY = e.clientY;
      return;
    }
    if (Math.hypot(e.clientX - demoLastMouseX, e.clientY - demoLastMouseY) >= 4) {
      stopDemoAndReturnToTitle();
    }
  } else if (screen === "title") {
    resetIdleTimer();
  }
});
window.addEventListener("mousedown", () => {
  if (demoActive) {
    if (performance.now() - demoStartedAt >= 300) {
      stopDemoAndReturnToTitle();
    }
  } else if (screen === "title") {
    resetIdleTimer();
  }
});
window.addEventListener("wheel", () => {
  if (demoActive) {
    if (performance.now() - demoStartedAt >= 300) {
      stopDemoAndReturnToTitle();
    }
  } else if (screen === "title") {
    resetIdleTimer();
  }
});
void initApp();
