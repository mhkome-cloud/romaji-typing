import { describe, expect, it } from "vitest";
import {
  LEVEL_NUMBERS,
  LEVEL_REGULATIONS,
  MAX_LEVEL_REGULATION,
  computeAccuracyScore,
  computeLevelScore,
  getLevelRegulation,
  getLevelScoringTargets,
  isValidRegulationLevel,
  levelLabel,
  recommendLevelFromCalibration,
} from "../levels";

describe("levels regulation & scoring", () => {
  it("defines 12 monotonic levels with custom matching Lv12 targets", () => {
    expect(LEVEL_NUMBERS).toHaveLength(12);
    expect(LEVEL_REGULATIONS).toHaveLength(12);

    for (let i = 1; i < LEVEL_REGULATIONS.length; i++) {
      const prev = LEVEL_REGULATIONS[i - 1];
      const cur = LEVEL_REGULATIONS[i];
      expect(cur.targetKpm).toBeGreaterThanOrEqual(prev.targetKpm);
      expect(cur.minAccuracy).toBeGreaterThanOrEqual(prev.minAccuracy);
    }

    // Custom uses highest difficulty targets (Lv12)
    expect(getLevelScoringTargets("custom")).toEqual({
      targetKpm: MAX_LEVEL_REGULATION.targetKpm,
      minAccuracy: MAX_LEVEL_REGULATION.minAccuracy,
    });
  });

  it("holds KPM and minAccuracy steady on operation-addition steps (Lv3, Lv6, Lv8)", () => {
    // Lv2 -> Lv3: backspaceMode none -> once
    expect(getLevelRegulation(3).targetKpm).toBe(getLevelRegulation(2).targetKpm);
    expect(getLevelRegulation(3).minAccuracy).toBe(getLevelRegulation(2).minAccuracy);

    // Lv5 -> Lv6: convertMode space -> space-enter
    expect(getLevelRegulation(6).targetKpm).toBe(getLevelRegulation(5).targetKpm);
    expect(getLevelRegulation(6).minAccuracy).toBe(getLevelRegulation(5).minAccuracy);

    // Lv7 -> Lv8: backspaceMode once -> all
    expect(getLevelRegulation(8).targetKpm).toBe(getLevelRegulation(7).targetKpm);
    expect(getLevelRegulation(8).minAccuracy).toBe(getLevelRegulation(7).minAccuracy);
  });

  it("computes accuracy lower-bound curve properly", () => {
    expect(computeAccuracyScore(100, 90)).toBe(60);
    expect(computeAccuracyScore(90, 90)).toBe(50);
    expect(computeAccuracyScore(95, 90)).toBe(55);
    expect(computeAccuracyScore(86, 90)).toBe(40); // -4% * 2.5 = -10
    expect(computeAccuracyScore(70, 90)).toBe(0); // -20% * 2.5 = -50 -> 0
    expect(computeAccuracyScore(0, 90)).toBe(0);
    expect(computeAccuracyScore(120, 90)).toBe(60);
  });

  it("computes combined score capped at 100", () => {
    const perfect = computeLevelScore(250, 100, 200, 94);
    expect(perfect).toEqual({ accuracyScore: 60, speedScore: 40, score: 100 });

    const border = computeLevelScore(175, 94, 200, 94);
    expect(border.accuracyScore).toBe(50);
    expect(border.speedScore).toBe(35);
    expect(border.score).toBe(85);
  });

  it("recommends appropriate starting Level from calibration KPM & accuracy", () => {
    expect(recommendLevelFromCalibration(45, 80)).toBe(1);
    expect(recommendLevelFromCalibration(75, 86)).toBe(3);
    expect(recommendLevelFromCalibration(140, 92)).toBe(8);
    expect(recommendLevelFromCalibration(200, 96)).toBe(10);
    expect(recommendLevelFromCalibration(300, 98)).toBe(12);
  });

  it("validates and labels regulation levels", () => {
    expect(isValidRegulationLevel(1)).toBe(true);
    expect(isValidRegulationLevel(12)).toBe(true);
    expect(isValidRegulationLevel("custom")).toBe(true);
    expect(isValidRegulationLevel(0)).toBe(false);
    expect(isValidRegulationLevel(13)).toBe(false);
    expect(isValidRegulationLevel("invalid")).toBe(false);

    expect(levelLabel(5)).toBe("レベル5");
    expect(levelLabel("custom")).toBe("カスタム");
  });
});
