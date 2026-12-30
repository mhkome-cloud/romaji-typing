import { describe, expect, it } from "vitest";
import {
  TRAINER_MAX_PAST_SEASONS,
  analyzeTrainerHistory,
  appendRecordToSeasonStore,
  buildAiTrainingPrompt,
  buildLocalTrainingJson,
  buildSeasonStoreFromHistory,
} from "../trainer";
import type { TrainerSessionRecord } from "../../types";

function makeRecord(overrides: Partial<TrainerSessionRecord> = {}): TrainerSessionRecord {
  const ts = overrides.timestamp ?? Date.now();
  return {
    id: `rec-${ts}-${Math.random().toString(36).slice(2, 6)}`,
    timestamp: ts,
    dateLabel: "12/30 10:00",
    modeLabel: "中級（Lv5）",
    difficulty: "normal",
    level: 5,
    convertMode: "space",
    score: 88,
    kpm: 140,
    accuracy: 94,
    totalKeys: 200,
    missKeys: 12,
    convertMisses: 1,
    enterMisses: 0,
    phrasesCompleted: 10,
    elapsedMs: 85000,
    missedCharCounts: { p: 4, "-": 3, k: 2 },
    ...overrides,
  };
}

describe("trainer analysis & season store", () => {
  it("returns clean empty analysis when history has no records", () => {
    const res = analyzeTrainerHistory([]);
    expect(res.sessionCount).toBe(0);
    expect(res.avgScore).toBe(0);
    expect(res.topMissedKeys).toEqual([]);
    expect(res.recommendation).toBeNull();
  });

  it("aggregates score, KPM, clearStreak, weak keys, and gaze stats", () => {
    const now = Date.now();
    const dayMs = 24 * 60 * 60 * 1000;
    const records: TrainerSessionRecord[] = [
      makeRecord({
        timestamp: now - 2 * dayMs,
        score: 86,
        kpm: 120,
        accuracy: 92,
        missedCharCounts: { p: 5, a: 2 },
        gazeScreenRate: 85,
        gazeCheckedKeys: 50,
        gazePeekedCharCounts: { p: 3 },
        gazeKeyboardCharCounts: { z: 4 },
      }),
      makeRecord({
        timestamp: now - 1 * dayMs,
        score: 90,
        kpm: 140,
        accuracy: 95,
        missedCharCounts: { p: 3, "-": 4 },
        gazeScreenRate: 95,
        gazeCheckedKeys: 60,
        gazePeekedCharCounts: { p: 2 },
        gazeKeyboardCharCounts: { z: 2 },
      }),
      makeRecord({
        timestamp: now,
        score: 94,
        kpm: 160,
        accuracy: 97,
        missedCharCounts: { "-": 2 },
      }),
    ];

    const analysis = analyzeTrainerHistory(records);
    expect(analysis.sessionCount).toBe(3);
    expect(analysis.bestScore).toBe(94);
    expect(analysis.bestKpm).toBe(160);
    expect(analysis.avgScore).toBe(90);
    expect(analysis.clearStreak).toBe(3);
    expect(analysis.topMissedKeys[0]).toEqual(["p", 8]);
    expect(analysis.gazeSessionCount).toBe(2);
    expect(analysis.avgGazeScreenRate).toBe(90);
    expect(analysis.gazeKeyboardTotals["z"]).toBe(6);
    expect(analysis.praises.length).toBeGreaterThan(0);
    expect(analysis.advices.length).toBeGreaterThan(0);
  });

  it("rolls over monthly seasons and caps pastSeasons to TRAINER_MAX_PAST_SEASONS", () => {
    let store = buildSeasonStoreFromHistory([]);
    for (let month = 0; month < 15; month++) {
      const ts = new Date(2025, month, 10, 12, 0, 0).getTime();
      store = appendRecordToSeasonStore(
        store,
        makeRecord({ timestamp: ts, score: 80 + (month % 10), kpm: 100 + month * 5 })
      );
    }
    expect(store.pastSeasons.length).toBeLessThanOrEqual(TRAINER_MAX_PAST_SEASONS);
    expect(store.currentSeason.sessionCount).toBe(1);
  });

  it("generates AI training prompt and local training JSON with valid structure", () => {
    const analysis = analyzeTrainerHistory([makeRecord()]);
    const prompt = buildAiTrainingPrompt(analysis, 30, "daily");
    expect(prompt).toContain("30問");
    expect(prompt).toContain("P");

    const sampleDict = [
      { id: "w1", difficulty: "word" as const, category: "test", chunks: [{ kana: "ぱそこん", display: "パソコン" }] },
      { id: "w2", difficulty: "word" as const, category: "test", chunks: [{ kana: "こーひー", display: "コーヒー" }] },
      { id: "w3", difficulty: "word" as const, category: "test", chunks: [{ kana: "りんご", display: "りんご" }] },
    ];
    const result = buildLocalTrainingJson(analysis, sampleDict, 30);
    expect(result.pickedCount).toBeGreaterThan(0);
    expect(result.targetKeys).toContain("p");
    const parsed = JSON.parse(result.jsonText);
    expect(Array.isArray(parsed)).toBe(true);
    expect(typeof parsed[0].kana).toBe("string");
    expect(typeof parsed[0].display).toBe("string");
  });

  it("formats daily and weekly streak praises naturally without redundant 毎日/毎週", () => {
    const now = Date.now();
    const dayMs = 24 * 60 * 60 * 1000;

    const dailyAnalysis = analyzeTrainerHistory([
      makeRecord({ timestamp: now - dayMs }),
      makeRecord({ timestamp: now }),
    ]);
    expect(dailyAnalysis.praises[0]).toContain("2 日連続で練習できています");
    expect(dailyAnalysis.praises[0]).not.toContain("毎日");

    const weeklyAnalysis = analyzeTrainerHistory([
      makeRecord({ timestamp: now - 7 * dayMs }),
      makeRecord({ timestamp: now }),
    ]);
    expect(weeklyAnalysis.praises[0]).toContain("2 週連続で練習を続けられています");
    expect(weeklyAnalysis.praises[0]).not.toContain("毎週");
  });
});
