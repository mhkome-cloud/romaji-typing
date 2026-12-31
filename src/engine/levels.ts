import type {
  BackspaceMode,
  ConvertMode,
  GameSettings,
  RegulationLevel,
  RegulationLevelNumber,
} from "../types";

export interface LevelRegulation {
  level: RegulationLevelNumber;
  targetKpm: number;
  minAccuracy: number;
  convertMode: ConvertMode;
  maxConvertSkip: GameSettings["maxConvertSkip"];
  backspaceMode: BackspaceMode;
  summary: string;
}

export const LEVEL_NUMBERS: readonly RegulationLevelNumber[] = [
  1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16,
] as const;

export const LEVEL_REGULATIONS: readonly LevelRegulation[] = [
  {
    level: 1,
    targetKpm: 60,
    minAccuracy: 80,
    convertMode: "none",
    maxConvertSkip: 0,
    backspaceMode: "none",
    summary: "入門・まずは打つことに慣れる",
  },
  {
    level: 2,
    targetKpm: 80,
    minAccuracy: 84,
    convertMode: "space",
    maxConvertSkip: 0,
    backspaceMode: "none",
    summary: "文節変換の初設定・小刻み速度UP",
  },
  {
    level: 3,
    targetKpm: 80,
    minAccuracy: 84,
    convertMode: "space",
    maxConvertSkip: 0,
    backspaceMode: "once",
    summary: "操作追加：BS 1回",
  },
  {
    level: 4,
    targetKpm: 100,
    minAccuracy: 88,
    convertMode: "space",
    maxConvertSkip: 1,
    backspaceMode: "once",
    summary: "小刻み速度UP・1文節飛ばし解放",
  },
  {
    level: 5,
    targetKpm: 120,
    minAccuracy: 88,
    convertMode: "space",
    maxConvertSkip: 2,
    backspaceMode: "once",
    summary: "120 KPM 挑戦・2文節飛ばし解放",
  },
  {
    level: 6,
    targetKpm: 140,
    minAccuracy: 90,
    convertMode: "space",
    maxConvertSkip: 2,
    backspaceMode: "once",
    summary: "実用速度 140 KPM 到達",
  },
  {
    level: 7,
    targetKpm: 140,
    minAccuracy: 90,
    convertMode: "space-enter",
    maxConvertSkip: 2,
    backspaceMode: "once",
    summary: "操作追加：Space + Enter 確定",
  },
  {
    level: 8,
    targetKpm: 140,
    minAccuracy: 90,
    convertMode: "space-enter",
    maxConvertSkip: 2,
    backspaceMode: "all",
    summary: "操作追加：BS 回数分",
  },
  {
    level: 9,
    targetKpm: 160,
    minAccuracy: 92,
    convertMode: "space-enter",
    maxConvertSkip: 2,
    backspaceMode: "all",
    summary: "160 KPM 挑戦・Enter確定の定着",
  },
  {
    level: 10,
    targetKpm: 180,
    minAccuracy: 93,
    convertMode: "space-enter",
    maxConvertSkip: 3,
    backspaceMode: "all",
    summary: "180 KPM 挑戦・3文節飛ばし解放",
  },
  {
    level: 11,
    targetKpm: 200,
    minAccuracy: 94,
    convertMode: "space-enter",
    maxConvertSkip: 3,
    backspaceMode: "all",
    summary: "200 KPM 到達・高速タイピング入門",
  },
  {
    level: 12,
    targetKpm: 220,
    minAccuracy: 95,
    convertMode: "space-enter",
    maxConvertSkip: 3,
    backspaceMode: "all",
    summary: "220 KPM・高速帯での精度向上",
  },
  {
    level: 13,
    targetKpm: 240,
    minAccuracy: 96,
    convertMode: "space-enter",
    maxConvertSkip: 99,
    backspaceMode: "all",
    summary: "240 KPM・文節飛ばし無制限解放",
  },
  {
    level: 14,
    targetKpm: 260,
    minAccuracy: 96,
    convertMode: "space-enter",
    maxConvertSkip: 99,
    backspaceMode: "all",
    summary: "260 KPM・さらなるスピードアップ",
  },
  {
    level: 15,
    targetKpm: 280,
    minAccuracy: 97,
    convertMode: "space-enter",
    maxConvertSkip: 99,
    backspaceMode: "all",
    summary: "280 KPM・300 KPM 目前の仕上げ",
  },
  {
    level: 16,
    targetKpm: 300,
    minAccuracy: 98,
    convertMode: "space-enter",
    maxConvertSkip: 99,
    backspaceMode: "all",
    summary: "最高難易度・300 KPM × 98%精度",
  },
] as const;

export const MAX_LEVEL_REGULATION = LEVEL_REGULATIONS[LEVEL_REGULATIONS.length - 1];

export function getLevelRegulation(level: RegulationLevelNumber): LevelRegulation {
  return LEVEL_REGULATIONS[level - 1] ?? LEVEL_REGULATIONS[0];
}

export function getLevelScoringTargets(level: RegulationLevel): {
  targetKpm: number;
  minAccuracy: number;
} {
  if (level === "custom") {
    return {
      targetKpm: MAX_LEVEL_REGULATION.targetKpm,
      minAccuracy: MAX_LEVEL_REGULATION.minAccuracy,
    };
  }
  const reg = getLevelRegulation(level);
  return { targetKpm: reg.targetKpm, minAccuracy: reg.minAccuracy };
}

export function levelLabel(level: RegulationLevel): string {
  return level === "custom" ? "カスタム" : `レベル${level}`;
}

export function isValidRegulationLevel(v: unknown): v is RegulationLevel {
  return (
    v === "custom" ||
    (typeof v === "number" && Number.isInteger(v) && v >= 1 && v <= 16)
  );
}

/**
 * 必要正確率を使った下限カーブで正確性スコア（0〜60点）を計算する。
 * - accuracy >= minAccuracy: 50点 〜 60点（100%で満点）
 * - accuracy < minAccuracy: 1%下回るごとに -2.5点（緩やかな減点）
 */
export function computeAccuracyScore(accuracy: number, minAccuracy: number): number {
  const clampedAcc = Math.max(0, Math.min(100, accuracy));
  if (clampedAcc >= minAccuracy) {
    if (minAccuracy >= 100) return 60;
    const bonus = ((clampedAcc - minAccuracy) / (100 - minAccuracy)) * 10;
    return Math.min(60, Math.round(50 + bonus));
  }
  const drop = (minAccuracy - clampedAcc) * 2.5;
  return Math.max(0, Math.round(50 - drop));
}

export function computeLevelScore(
  kpm: number,
  accuracy: number,
  targetKpm: number,
  minAccuracy: number
): { accuracyScore: number; speedScore: number; score: number } {
  const accuracyScore = computeAccuracyScore(accuracy, minAccuracy);
  const speedRatio = Math.min(1, kpm / Math.max(1, targetKpm));
  const speedScore = Math.round(speedRatio * 40);
  const score = Math.min(100, accuracyScore + speedScore);
  return { accuracyScore, speedScore, score };
}

/**
 * 実力計測モードの結果（KPM・正確率）から推奨開始 Level（Lv1〜Lv12）を算出する。
 * 実測値で 80点以上（少し背伸びして85点クリアを狙える水準）となる最も高い Level を返す。
 */
export function recommendLevelFromCalibration(
  kpm: number,
  accuracy: number
): RegulationLevelNumber {
  let recommended: RegulationLevelNumber = 1;
  for (const reg of LEVEL_REGULATIONS) {
    const { score } = computeLevelScore(kpm, accuracy, reg.targetKpm, reg.minAccuracy);
    if (score >= 80) {
      recommended = reg.level;
    }
  }
  return recommended;
}
