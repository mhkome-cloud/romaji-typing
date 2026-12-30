import type {
  Difficulty,
  Phrase,
  TrainerSeasonRecord,
  TrainerSeasonStore,
  TrainerSessionRecord,
  WordSet,
} from "../types";
import { levelLabel, recommendLevelFromCalibration } from "./levels";
import { tokenizeKana } from "./romaji";

export const TRAINER_SEASON_SIZE = 20;
/** 今月 + 過去11ヶ月 = 最大1年間（12ヶ月分）を保持 */
export const TRAINER_MAX_PAST_SEASONS = 11;

export function toLocalMonthKey(ts: number): string {
  const d = new Date(ts);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  return `${y}-${m}`;
}

export function toLocalDateKey(ts: number): string {
  const d = new Date(ts);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

export function createEmptySeason(seasonNumber: number, monthKey?: string): TrainerSeasonRecord {
  return {
    seasonNumber,
    monthKey: monthKey ?? toLocalMonthKey(Date.now()),
    sessionCount: 0,
    kpmSum: 0,
    avgKpm: 0,
    avgScore: 0,
    dailyBest: {},
    missedTotals: {},
    gazeTotals: {},
  };
}

function cloneSeason(s: TrainerSeasonRecord): TrainerSeasonRecord {
  const clonedDaily: Record<string, { score: number; kpm: number }> = {};
  if (s.dailyBest) {
    for (const [k, v] of Object.entries(s.dailyBest)) {
      clonedDaily[k] = { score: v.score, kpm: v.kpm };
    }
  }
  return {
    ...s,
    dailyBest: clonedDaily,
    missedTotals: { ...s.missedTotals },
    gazeTotals: s.gazeTotals ? { ...s.gazeTotals } : {},
  };
}

export function appendRecordToSeasonStore(
  store: TrainerSeasonStore | null,
  record: TrainerSessionRecord
): TrainerSeasonStore {
  const seasonSize = store?.seasonSize ?? TRAINER_SEASON_SIZE;
  const recMonth = toLocalMonthKey(record.timestamp);
  const recDate = toLocalDateKey(record.timestamp);

  let pastSeasons = store ? store.pastSeasons.map(cloneSeason) : [];
  let cur: TrainerSeasonRecord = store
    ? cloneSeason(store.currentSeason)
    : createEmptySeason(1, recMonth);

  // 月が変わったら、データがある前月シーズンを過去リスト（最大11ヶ月分）へ確定移動
  if (!cur.monthKey) {
    cur.monthKey = recMonth;
  } else if (cur.monthKey !== recMonth) {
    if (cur.sessionCount > 0) {
      pastSeasons = [...pastSeasons, cur].slice(-TRAINER_MAX_PAST_SEASONS);
      cur = createEmptySeason(cur.seasonNumber + 1, recMonth);
    } else {
      cur.monthKey = recMonth;
    }
  }

  // ハイブリッド集計①：KPM・スコアは「その日のベスト回」を記録して月平均を算出
  const dailyBest = cur.dailyBest ?? {};
  const existingDay = dailyBest[recDate];
  if (
    !existingDay ||
    record.score > existingDay.score ||
    (record.score === existingDay.score && record.kpm > existingDay.kpm)
  ) {
    dailyBest[recDate] = { score: record.score, kpm: record.kpm };
  }
  cur.dailyBest = dailyBest;

  const dayEntries = Object.values(dailyBest);
  if (dayEntries.length > 0) {
    const bestKpmSum = dayEntries.reduce((s, d) => s + d.kpm, 0);
    const bestScoreSum = dayEntries.reduce((s, d) => s + d.score, 0);
    cur.kpmSum = bestKpmSum;
    cur.avgKpm = Math.round(bestKpmSum / dayEntries.length);
    cur.avgScore = Math.round(bestScoreSum / dayEntries.length);
  }

  // ハイブリッド集計②：総プレイ回数・苦手キー・画面注視率は全プレイ分を合算
  cur.sessionCount += 1;
  if (typeof record.gazeScreenRate === "number" && (record.gazeCheckedKeys ?? 0) >= 5) {
    cur.gazeRateSum = (cur.gazeRateSum ?? 0) + record.gazeScreenRate;
    cur.gazeSessionCount = (cur.gazeSessionCount ?? 0) + 1;
    cur.avgGazeScreenRate = Math.round(cur.gazeRateSum / cur.gazeSessionCount);
  }

  for (const [rawKey, count] of Object.entries(record.missedCharCounts)) {
    if (count <= 0) continue;
    const k = rawKey.toLowerCase();
    cur.missedTotals[k] = (cur.missedTotals[k] ?? 0) + count;
  }

  const gazeTotals = cur.gazeTotals ?? {};
  if (record.gazePeekedCharCounts) {
    for (const [rawKey, count] of Object.entries(record.gazePeekedCharCounts)) {
      if (count <= 0) continue;
      const k = rawKey.toLowerCase();
      gazeTotals[k] = (gazeTotals[k] ?? 0) + count;
    }
  }
  if (record.gazeKeyboardCharCounts) {
    for (const [rawKey, count] of Object.entries(record.gazeKeyboardCharCounts)) {
      if (count <= 0) continue;
      const k = rawKey.toLowerCase();
      gazeTotals[k] = (gazeTotals[k] ?? 0) + count;
    }
  }
  cur.gazeTotals = gazeTotals;

  return {
    seasonSize,
    currentSeason: cur,
    pastSeasons: pastSeasons.slice(-TRAINER_MAX_PAST_SEASONS),
  };
}

export function buildSeasonStoreFromHistory(records: TrainerSessionRecord[]): TrainerSeasonStore {
  let store: TrainerSeasonStore | null = null;
  for (const r of records) {
    store = appendRecordToSeasonStore(store, r);
  }
  return (
    store ?? {
      seasonSize: TRAINER_SEASON_SIZE,
      currentSeason: createEmptySeason(1),
      pastSeasons: [],
    }
  );
}

export interface KeyMeta {
  hand: "left" | "right";
  row: "number" | "upper" | "home" | "lower";
  finger: "pinky" | "ring" | "middle" | "index";
}

const KEY_META: Record<string, KeyMeta> = {
  // 数字段
  "1": { hand: "left", row: "number", finger: "pinky" },
  "2": { hand: "left", row: "number", finger: "ring" },
  "3": { hand: "left", row: "number", finger: "middle" },
  "4": { hand: "left", row: "number", finger: "index" },
  "5": { hand: "left", row: "number", finger: "index" },
  "6": { hand: "right", row: "number", finger: "index" },
  "7": { hand: "right", row: "number", finger: "index" },
  "8": { hand: "right", row: "number", finger: "middle" },
  "9": { hand: "right", row: "number", finger: "ring" },
  "0": { hand: "right", row: "number", finger: "pinky" },
  "-": { hand: "right", row: "number", finger: "pinky" },
  // 上段
  q: { hand: "left", row: "upper", finger: "pinky" },
  w: { hand: "left", row: "upper", finger: "ring" },
  e: { hand: "left", row: "upper", finger: "middle" },
  r: { hand: "left", row: "upper", finger: "index" },
  t: { hand: "left", row: "upper", finger: "index" },
  y: { hand: "right", row: "upper", finger: "index" },
  u: { hand: "right", row: "upper", finger: "index" },
  i: { hand: "right", row: "upper", finger: "middle" },
  o: { hand: "right", row: "upper", finger: "ring" },
  p: { hand: "right", row: "upper", finger: "pinky" },
  // 中段（ホームポジション）
  a: { hand: "left", row: "home", finger: "pinky" },
  s: { hand: "left", row: "home", finger: "ring" },
  d: { hand: "left", row: "home", finger: "middle" },
  f: { hand: "left", row: "home", finger: "index" },
  g: { hand: "left", row: "home", finger: "index" },
  h: { hand: "right", row: "home", finger: "index" },
  j: { hand: "right", row: "home", finger: "index" },
  k: { hand: "right", row: "home", finger: "middle" },
  l: { hand: "right", row: "home", finger: "ring" },
  // 下段
  z: { hand: "left", row: "lower", finger: "pinky" },
  x: { hand: "left", row: "lower", finger: "ring" },
  c: { hand: "left", row: "lower", finger: "middle" },
  v: { hand: "left", row: "lower", finger: "index" },
  b: { hand: "left", row: "lower", finger: "index" },
  n: { hand: "right", row: "lower", finger: "index" },
  m: { hand: "right", row: "lower", finger: "index" },
  ",": { hand: "right", row: "lower", finger: "middle" },
  ".": { hand: "right", row: "lower", finger: "ring" },
  "/": { hand: "right", row: "lower", finger: "pinky" },
};

export interface TrainerRecommendation {
  title: string;
  reason: string;
  difficulty: Difficulty;
  wordSet?: WordSet;
}

export interface TrainerAnalysis {
  sessionCount: number;
  totalKeys: number;
  avgScore: number;
  bestScore: number;
  avgKpm: number;
  bestKpm: number;
  avgAccuracy: number;
  clearStreak: number;
  recentRecords: TrainerSessionRecord[];
  missedTotals: Record<string, number>;
  topMissedKeys: [string, number][];
  handMisses: { left: number; right: number };
  rowMisses: { number: number; upper: number; home: number; lower: number };
  fingerMisses: { pinky: number; ring: number; middle: number; index: number };
  totalConvertMisses: number;
  gazeSessionCount: number;
  avgGazeScreenRate: number | null;
  gazePeekedTotals: Record<string, number>;
  gazeKeyboardTotals: Record<string, number>;
  topGazeKeyboardKeys: [string, number][];
  praises: string[];
  advices: string[];
  recommendation: TrainerRecommendation | null;
  seasonStore?: TrainerSeasonStore | null;
}

export const PROMPT_TOPICS = [
  "daily",
  "pc",
  "business",
  "food",
  "travel",
  "hobby",
  "nature",
  "school",
  "health",
  "news",
  "proverb",
  "mix",
] as const;

export type PromptTopic = (typeof PROMPT_TOPICS)[number];

export function promptTopicLabel(topic: PromptTopic): string {
  switch (topic) {
    case "daily":
      return "日常・暮らし";
    case "pc":
      return "パソコン・IT";
    case "business":
      return "ビジネス・事務";
    case "food":
      return "食べ物・料理";
    case "travel":
      return "旅行・地理";
    case "hobby":
      return "趣味・エンタメ";
    case "nature":
      return "自然・季節";
    case "school":
      return "学校・勉強";
    case "health":
      return "健康・スポーツ";
    case "news":
      return "ニュース・時事";
    case "proverb":
      return "ことわざ・四字熟語";
    case "mix":
      return "おまかせミックス";
  }
}

function formatKeyDisplay(key: string): string {
  return key === "-" ? "ー（長音）" : key.toUpperCase();
}

const DAY_MS = 24 * 60 * 60 * 1000;

function toLocalDayIndex(ts: number): number {
  const d = new Date(ts);
  const localMidnightUtc = Date.UTC(d.getFullYear(), d.getMonth(), d.getDate());
  return Math.floor(localMidnightUtc / DAY_MS);
}

function toLocalWeekIndex(ts: number): number {
  const d = new Date(ts);
  // 月曜始まり（月=0, 火=1, ..., 日=6）
  const dow = (d.getDay() + 6) % 7;
  const mondayUtc = Date.UTC(d.getFullYear(), d.getMonth(), d.getDate() - dow);
  return Math.floor(mondayUtc / (7 * DAY_MS));
}

function computePracticeStreaks(records: TrainerSessionRecord[], nowTs = Date.now()) {
  if (records.length === 0) {
    return { dailyStreak: 0, weeklyStreak: 0, daysSinceLatest: 0, gapBeforeLatest: 0 };
  }
  const daySet = new Set<number>();
  const weekSet = new Set<number>();
  for (const r of records) {
    if (typeof r.timestamp === "number" && Number.isFinite(r.timestamp)) {
      daySet.add(toLocalDayIndex(r.timestamp));
      weekSet.add(toLocalWeekIndex(r.timestamp));
    }
  }
  const todayIdx = toLocalDayIndex(nowTs);
  const thisWeekIdx = toLocalWeekIndex(nowTs);

  // 毎日連続：今日または昨日からさかのぼって連続している日数
  let dailyStreak = 0;
  let dayCursor = daySet.has(todayIdx) ? todayIdx : daySet.has(todayIdx - 1) ? todayIdx - 1 : null;
  while (dayCursor !== null && daySet.has(dayCursor)) {
    dailyStreak += 1;
    dayCursor -= 1;
  }

  // 毎週連続：今週または先週からさかのぼって連続している週数
  let weeklyStreak = 0;
  let weekCursor = weekSet.has(thisWeekIdx)
    ? thisWeekIdx
    : weekSet.has(thisWeekIdx - 1)
      ? thisWeekIdx - 1
      : null;
  while (weekCursor !== null && weekSet.has(weekCursor)) {
    weeklyStreak += 1;
    weekCursor -= 1;
  }

  const latestTs = records[records.length - 1].timestamp;
  const daysSinceLatest = Math.max(0, todayIdx - toLocalDayIndex(latestTs));
  const gapBeforeLatest =
    records.length >= 2
      ? Math.max(0, toLocalDayIndex(latestTs) - toLocalDayIndex(records[records.length - 2].timestamp))
      : 0;

  return { dailyStreak, weeklyStreak, daysSinceLatest, gapBeforeLatest };
}

export function analyzeTrainerHistory(
  records: TrainerSessionRecord[],
  seasonStore?: TrainerSeasonStore | null
): TrainerAnalysis {
  const sessionCount = records.length;
  if (sessionCount === 0) {
    return {
      sessionCount: 0,
      totalKeys: 0,
      avgScore: 0,
      bestScore: 0,
      avgKpm: 0,
      bestKpm: 0,
      avgAccuracy: 0,
      clearStreak: 0,
      recentRecords: [],
      missedTotals: {},
      topMissedKeys: [],
      handMisses: { left: 0, right: 0 },
      rowMisses: { number: 0, upper: 0, home: 0, lower: 0 },
      fingerMisses: { pinky: 0, ring: 0, middle: 0, index: 0 },
      totalConvertMisses: 0,
      gazeSessionCount: 0,
      avgGazeScreenRate: null,
      gazePeekedTotals: {},
      gazeKeyboardTotals: {},
      topGazeKeyboardKeys: [],
      praises: [],
      advices: [],
      recommendation: null,
      seasonStore: seasonStore ?? null,
    };
  }

  let totalKeys = 0;
  let scoreSum = 0;
  let kpmSum = 0;
  let accSum = 0;
  let bestScore = 0;
  let bestKpm = 0;
  let totalConvertMisses = 0;
  let gazeSessionCount = 0;
  let gazeRateSum = 0;

  const missedTotals: Record<string, number> = {};
  const gazePeekedTotals: Record<string, number> = {};
  const gazeKeyboardTotals: Record<string, number> = {};
  const gazeCombinedTotals: Record<string, number> = {};
  const handMisses = { left: 0, right: 0 };
  const rowMisses = { number: 0, upper: 0, home: 0, lower: 0 };
  const fingerMisses = { pinky: 0, ring: 0, middle: 0, index: 0 };

  for (const r of records) {
    totalKeys += r.totalKeys;
    scoreSum += r.score;
    kpmSum += r.kpm;
    accSum += r.accuracy;
    if (r.score > bestScore) bestScore = r.score;
    if (r.kpm > bestKpm) bestKpm = r.kpm;
    totalConvertMisses += r.convertMisses + r.enterMisses;

    if (typeof r.gazeScreenRate === "number" && (r.gazeCheckedKeys ?? 0) >= 5) {
      gazeSessionCount += 1;
      gazeRateSum += r.gazeScreenRate;
    }
    if (r.gazePeekedCharCounts) {
      for (const [rawKey, count] of Object.entries(r.gazePeekedCharCounts)) {
        if (count <= 0) continue;
        const k = rawKey.toLowerCase();
        gazePeekedTotals[k] = (gazePeekedTotals[k] ?? 0) + count;
        gazeCombinedTotals[k] = (gazeCombinedTotals[k] ?? 0) + count;
      }
    }
    if (r.gazeKeyboardCharCounts) {
      for (const [rawKey, count] of Object.entries(r.gazeKeyboardCharCounts)) {
        if (count <= 0) continue;
        const k = rawKey.toLowerCase();
        gazeKeyboardTotals[k] = (gazeKeyboardTotals[k] ?? 0) + count;
        gazeCombinedTotals[k] = (gazeCombinedTotals[k] ?? 0) + count;
      }
    }

    for (const [rawKey, count] of Object.entries(r.missedCharCounts)) {
      const k = rawKey.toLowerCase();
      missedTotals[k] = (missedTotals[k] ?? 0) + count;
      const meta = KEY_META[k];
      if (meta) {
        handMisses[meta.hand] += count;
        rowMisses[meta.row] += count;
        fingerMisses[meta.finger] += count;
      }
    }
  }

  // 85点以上の連続クリア回数（最新からさかのぼる）
  let clearStreak = 0;
  for (let i = records.length - 1; i >= 0; i--) {
    if (records[i].score >= 85) clearStreak += 1;
    else break;
  }

  const avgScore = Math.round(scoreSum / sessionCount);
  const avgKpm = Math.round(kpmSum / sessionCount);
  const avgAccuracy = Math.round(accSum / sessionCount);
  const avgGazeScreenRate =
    gazeSessionCount > 0 ? Math.round(gazeRateSum / gazeSessionCount) : null;
  const topMissedKeys = Object.entries(missedTotals)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 8);
  const topGazeKeyboardKeys = Object.entries(gazeCombinedTotals)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 6);

  const recentRecords = records.slice(-12);
  const latest = records[records.length - 1];
  const prevRecords = records.slice(0, -1);

  // ── ほめコメント生成 ──
  const praises: string[] = [];
  const { dailyStreak, weeklyStreak, daysSinceLatest, gapBeforeLatest } =
    computePracticeStreaks(records);

  if (dailyStreak >= 2) {
    praises.push(`毎日 ${dailyStreak} 日連続で練習できています！コツコツ続ける習慣が素晴らしいですね！`);
  } else if (weeklyStreak >= 2) {
    praises.push(`毎週 ${weeklyStreak} 週連続で練習を続けられています！安定したペースで力がついていますね！`);
  }

  if (clearStreak >= 3) {
    praises.push(`85点以上を ${clearStreak} 回連続で達成中！次のレベルへ挑戦する準備ができています。`);
  } else if (latest.score === 100) {
    praises.push("直近の練習で 100点満点を達成！正確さも速さも完璧です！");
  }

  if (prevRecords.length >= 1) {
    const prevAvgScore = prevRecords.reduce((s, r) => s + r.score, 0) / prevRecords.length;
    const prevAvgKpm = prevRecords.reduce((s, r) => s + r.kpm, 0) / prevRecords.length;
    const prevAvgAcc = prevRecords.reduce((s, r) => s + r.accuracy, 0) / prevRecords.length;
    const prevBestKpm = Math.max(...prevRecords.map((r) => r.kpm));

    if (latest.kpm > prevBestKpm && latest.kpm >= 40) {
      praises.push(`最新の入力速度が ${latest.kpm} KPM で自己ベストを更新しました！指の動きがどんどん滑らかになっています。`);
    } else if (latest.kpm - prevAvgKpm >= 8) {
      praises.push(`最新の入力速度 ${latest.kpm} KPM が、これまでの平均より +${Math.round(latest.kpm - prevAvgKpm)} KPM アップしています！`);
    }

    if (latest.score - prevAvgScore >= 5) {
      praises.push(`最新スコアがこれまでの平均より +${Math.round(latest.score - prevAvgScore)} 点アップ！着実に上達しています。`);
    }

    if (latest.accuracy >= 96 && latest.accuracy > prevAvgAcc) {
      praises.push(`正確率 ${latest.accuracy}% ととても丁寧な入力ができています！ミスが少ないのは大きな強みです。`);
    }

    // ── シーズン間の平均 KPM 成長を褒める ──
    if (seasonStore && seasonStore.pastSeasons.length > 0 && seasonStore.currentSeason.sessionCount >= 3) {
      const curSeason = seasonStore.currentSeason;
      const prevSeason = seasonStore.pastSeasons[seasonStore.pastSeasons.length - 1];
      const oldestSeason = seasonStore.pastSeasons[0];
      if (prevSeason.avgKpm > 0 && curSeason.avgKpm - prevSeason.avgKpm >= 5) {
        praises.push(
          `最近の平均スピードが ${curSeason.avgKpm} KPM へ伸びています！着実に地力がついていますね！`
        );
      } else if (
        oldestSeason.seasonNumber !== prevSeason.seasonNumber &&
        oldestSeason.avgKpm > 0 &&
        curSeason.avgKpm - oldestSeason.avgKpm >= 10
      ) {
        praises.push(
          `以前と比べて平均スピードが ${oldestSeason.avgKpm} から ${curSeason.avgKpm} KPM へアップしています！継続の成果ですね！`
        );
      }
    }

    // ── 苦手キーのタイプミス減少を褒める ──
    let praisedMissReduction = false;

    // 1) 過去シーズン（直近優先、なければ過去最大5シーズン） vs 今シーズン比較
    if (seasonStore && seasonStore.pastSeasons.length > 0 && seasonStore.currentSeason.sessionCount >= 3) {
      const curSeason = seasonStore.currentSeason;
      // 新しい過去シーズンから順に確認
      for (let idx = seasonStore.pastSeasons.length - 1; idx >= 0; idx--) {
        const refSeason = seasonStore.pastSeasons[idx];
        if (refSeason.sessionCount <= 0) continue;
        let bestImproved: { key: string; prevRate: number; curRate: number; curMiss: number; drop: number } | null = null;
        for (const [k, prevMiss] of Object.entries(refSeason.missedTotals)) {
          if (prevMiss < 3) continue;
          const prevRate = prevMiss / refSeason.sessionCount;
          const curMiss = curSeason.missedTotals[k] ?? 0;
          const curRate = curMiss / curSeason.sessionCount;
          const drop = prevRate - curRate;
          const reducedEnough = curMiss === 0 ? curSeason.sessionCount >= 5 : curRate <= prevRate * 0.55 && drop >= 0.12;
          if (reducedEnough && (!bestImproved || drop > bestImproved.drop)) {
            bestImproved = { key: k, prevRate, curRate, curMiss, drop };
          }
        }
        if (bestImproved) {
          const displayKey = formatKeyDisplay(bestImproved.key);
          if (bestImproved.curMiss === 0) {
            praises.push(
              `以前苦手だった「${displayKey}」キーが、ここ最近はノーミスで打てています！しっかり克服できていますね！`
            );
          } else {
            praises.push(
              `以前ミスが多かった「${displayKey}」キーのミスが大きく減っています！着実に上達しています！`
            );
          }
          praisedMissReduction = true;
          break;
        }
      }
    }

    // 2) 直近5回 vs その前の練習でのタイプミス減少比較（シーズン1の途中でも効く）
    if (!praisedMissReduction && records.length >= 6) {
      const recentWindow = records.slice(-5);
      const earlierWindow = records.slice(Math.max(0, records.length - 15), -5);
      if (earlierWindow.length >= 1) {
        const earlierMissed: Record<string, number> = {};
        const recentMissed: Record<string, number> = {};
        for (const r of earlierWindow) {
          for (const [k, c] of Object.entries(r.missedCharCounts)) {
            earlierMissed[k.toLowerCase()] = (earlierMissed[k.toLowerCase()] ?? 0) + c;
          }
        }
        for (const r of recentWindow) {
          for (const [k, c] of Object.entries(r.missedCharCounts)) {
            recentMissed[k.toLowerCase()] = (recentMissed[k.toLowerCase()] ?? 0) + c;
          }
        }
        let bestImproved: { key: string; drop: number; recentCount: number } | null = null;
        for (const [k, prevCount] of Object.entries(earlierMissed)) {
          if (prevCount < 3) continue;
          const prevRate = prevCount / earlierWindow.length;
          const recCount = recentMissed[k] ?? 0;
          const recRate = recCount / recentWindow.length;
          const drop = prevRate - recRate;
          if ((recCount === 0 || recRate <= prevRate * 0.5) && drop >= 0.15) {
            if (!bestImproved || drop > bestImproved.drop) {
              bestImproved = { key: k, drop, recentCount: recCount };
            }
          }
        }
        if (bestImproved) {
          const displayKey = formatKeyDisplay(bestImproved.key);
          if (bestImproved.recentCount === 0) {
            praises.push(`以前ミスが多かった「${displayKey}」キーを、直近5回の練習ではノーミスで打てています！指がしっかり覚えてきましたね。`);
          } else {
            praises.push(`ミスしやすかった「${displayKey}」キーのタイプミスが直近で減ってきています！丁寧な入力の成果が出ていますね。`);
          }
          praisedMissReduction = true;
        }
      }
    }

    // 3) フォールバック：過去によく間違えていたキーが最新回で 0 ミスになっていたら褒める
    if (!praisedMissReduction) {
      const prevMissed: Record<string, number> = {};
      for (const r of prevRecords) {
        for (const [k, c] of Object.entries(r.missedCharCounts)) {
          prevMissed[k.toLowerCase()] = (prevMissed[k.toLowerCase()] ?? 0) + c;
        }
      }
      const prevWorst = Object.entries(prevMissed).sort((a, b) => b[1] - a[1])[0];
      if (prevWorst && prevWorst[1] >= 3 && !(latest.missedCharCounts[prevWorst[0]] > 0)) {
        const displayKey = formatKeyDisplay(prevWorst[0]);
        praises.push(`これまで苦手だった「${displayKey}」キーを最新回ではノーミスでクリアできました！`);
      }
    }
  } else {
    if (latest.accuracy >= 95) {
      praises.push(`初回から正確率 ${latest.accuracy}% と、とても落ち着いた丁寧な入力です！`);
    } else {
      praises.push("パーソナルトレーナーの記録がスタートしました！これから毎回の成長を一緒に追いかけていきましょう。");
    }
  }

  if (sessionCount >= 5) {
    praises.push(`これまで合計 ${sessionCount} 回練習を積み上げています。継続は力なりです！`);
  }

  // ── 視線チェック（画面注視率アップ・タッチタイピング成長）のほめコメント ──
  let praisedGaze = false;
  if (seasonStore && seasonStore.pastSeasons.length > 0) {
    const curS = seasonStore.currentSeason;
    const curScreen = typeof curS.avgGazeScreenRate === "number" ? curS.avgGazeScreenRate : null;
    if (curScreen !== null && (curS.gazeSessionCount ?? 0) >= 3) {
      const validPast = seasonStore.pastSeasons.filter(
        (s) => (s.gazeSessionCount ?? 0) >= 3 && typeof s.avgGazeScreenRate === "number"
      );
      if (validPast.length > 0) {
        const prevS = validPast[validPast.length - 1];
        const prevScreen = prevS.avgGazeScreenRate!;
        const oldestS = validPast[0];
        const oldestScreen = oldestS.avgGazeScreenRate!;

        if (curScreen - prevScreen >= 5) {
          praises.unshift(
            `画面注視率が ${prevScreen}% から ${curScreen}% へアップしています！タッチタイピングが着実に身についていますね！`
          );
          praisedGaze = true;
        } else if (oldestS.seasonNumber !== prevS.seasonNumber && curScreen - oldestScreen >= 10) {
          praises.unshift(
            `以前と比べて画面注視率が ${oldestScreen}% から ${curScreen}% へ大きく伸びています！継続の成果ですね！`
          );
          praisedGaze = true;
        }
      }
    }
  }
  if (
    !praisedGaze &&
    typeof latest.gazeScreenRate === "number" &&
    (latest.gazeCheckedKeys ?? 0) >= 5 &&
    latest.gazeScreenRate >= 90
  ) {
    praises.unshift(
      `最新の練習では画面注視率 ${latest.gazeScreenRate}% と、ほとんど手元を見ずに素晴らしいタッチタイピングができています！`
    );
  }

  if (praises.length === 0) {
    praises.push(`最新の正確率は ${latest.accuracy}%、速さは ${latest.kpm} KPM です。コツコツ練習を続けていて素晴らしいです！`);
  }

  // ── 傾向アドバイス生成 ──
  const advices: string[] = [];
  const totalTrackedMisses = handMisses.left + handMisses.right;
  const notableMissedKeys = topMissedKeys.filter(([, count]) => count >= 3);

  if (totalTrackedMisses > 0) {
    // 苦手キー上位（累計3回以上ミスしたキーのみ「ミスが多い」と判定）
    if (notableMissedKeys.length > 0) {
      const topLabels = notableMissedKeys
        .slice(0, 3)
        .map(([k]) => (k === "-" ? "ー" : k.toUpperCase()))
        .join("・");
      advices.push(`特にミスが多いキーは「${topLabels}」です。下の特訓プロンプトで苦手キーを集中的に練習すると効果的です。`);
    }

    // 指の傾向
    const fingerEntries: [keyof typeof fingerMisses, number, string][] = [
      ["pinky", fingerMisses.pinky, "小指のミスが多めです。手首を固定しすぎず、小指を軽く伸ばす意識で打ってみましょう。"],
      ["ring", fingerMisses.ring, "薬指のミスが目立ちます。中指につられやすいので、1音ずつはっきり押すのがコツです。"],
      ["middle", fingerMisses.middle, "中指のミスが少し多めです。上下に動かしたあと中段へ戻すリズムを意識してみましょう。"],
      ["index", fingerMisses.index, "人差し指の担当範囲で迷いやすい傾向です。F と J の突起を指先で確かめながら打つと安定します。"],
    ];
    const worstFinger = fingerEntries.sort((a, b) => b[1] - a[1])[0];
    if (
      totalTrackedMisses >= 5 &&
      worstFinger &&
      worstFinger[1] >= 3 &&
      worstFinger[1] / totalTrackedMisses >= 0.34
    ) {
      advices.push(worstFinger[2]);
    }

    // 段の傾向
    if (rowMisses.upper >= 4 && rowMisses.upper > rowMisses.home && rowMisses.upper > rowMisses.lower) {
      advices.push("上段キーのミスが多めです。打った直後にホームポジションへ指を戻す癖をつけると正確性が上がります。");
    } else if (rowMisses.lower >= 4 && rowMisses.lower > rowMisses.home && rowMisses.lower > rowMisses.upper) {
      advices.push("下段キーのミスが多めです。指先を少し丸めて斜め下に下ろすイメージで打つと誤打が減ります。");
    } else if (rowMisses.number >= 3 && (missedTotals["-"] ?? 0) >= 3) {
      advices.push("長音「ー」キーのミスが多めです。右手小指で右上へ伸ばす感覚を「カタカナ長音」モードで掴みましょう。");
    }

    // 左右バランス
    if (totalTrackedMisses >= 8) {
      const leftRatio = handMisses.left / totalTrackedMisses;
      if (leftRatio >= 0.68) {
        advices.push(`ミスの約 ${Math.round(leftRatio * 100)}% が左手に集中しています。左手側のキーを意識して少しゆっくり打ってみましょう。`);
      } else if (leftRatio <= 0.32) {
        advices.push(`ミスの約 ${Math.round((1 - leftRatio) * 100)}% が右手に集中しています。右手側のキー位置を丁寧に確認してみましょう。`);
      }
    }

    // どの傾向条件にも当てはまらない場合（ミスが1〜2回程度・データが少ないなど）
    if (advices.length === 0) {
      if (sessionCount < 3) {
        advices.push("まだ練習回数が少ないため、明確な苦手傾向は出ていません。あと数回プレイすると、より詳しい弱点分析ができるようになります。");
      } else if (avgAccuracy >= 95) {
        advices.push("どのキーもミスがごくわずかで、偏りなく正確に打てています！この丁寧さを保ったまま、少しだけテンポを上げてみましょう。");
      } else {
        advices.push("特定のキーへの偏りはまだ見られません。全体のリズムを一定に保ちながら練習を続けてみましょう。");
      }
    }
  } else {
    advices.push("タイプミスが非常に少なく正確です！この丁寧さを保ったまま、少しだけテンポを上げてみましょう。");
  }

  // 変換・確定ミス傾向
  if (totalConvertMisses >= Math.max(3, sessionCount * 2)) {
    advices.push("Space の変換や Enter の確定ミスがやや多めです。文節の区切りで一拍置いて押すリズムを意識してみましょう。");
  }

  // 推奨適正レベルの案内
  const recommendedLevel = recommendLevelFromCalibration(avgKpm, avgAccuracy);
  const currentLevelNum = typeof latest.level === "number" ? latest.level : null;
  if (sessionCount >= 2) {
    if (currentLevelNum !== null && currentLevelNum >= recommendedLevel + 2) {
      advices.unshift(
        `現在の実力には「${levelLabel(recommendedLevel)}」が推奨適正レベルです。まずは${levelLabel(recommendedLevel)}で正確に打つ練習をすると効率よく上達します。`
      );
    } else if (currentLevelNum !== null && currentLevelNum <= recommendedLevel - 2) {
      advices.unshift(
        `現在の実力なら「${levelLabel(recommendedLevel)}」が推奨適正レベルです！レベルを上げて練習すると、さらにスピードと変換力が伸びます。`
      );
    } else if (advices.length < 3) {
      advices.push(
        `現在の実力に合った推奨適正レベルは「${levelLabel(recommendedLevel)}」です。このレベルを中心にコツコツ練習を続けてみましょう。`
      );
    }
  }

  // 視線チェック（手元見下ろし）傾向：ある程度レベルが上がってきたあたり（レベル3以上）から指摘を入れる
  const shouldAdviseGaze =
    recommendedLevel >= 3 || (currentLevelNum !== null && currentLevelNum >= 3);
  if (shouldAdviseGaze) {
    const notableGazeKeys = topGazeKeyboardKeys.filter(([, count]) => count >= 3);
    if (notableGazeKeys.length > 0) {
      const gazeKeyLabels = notableGazeKeys
        .slice(0, 3)
        .map(([k]) => (k === "-" ? "ー" : k.toUpperCase()))
        .join("・");
      advices.push(
        `「${gazeKeyLabels}」キーを打つときに手元を見やすい傾向があります。画面を見たまま打つ意識を持つとさらに安定します。`
      );
    } else if (avgGazeScreenRate !== null && avgGazeScreenRate < 75) {
      advices.push(
        `平均の画面注視率が ${avgGazeScreenRate}% と、入力時にキーボードを見下ろす場面が多めです。ホームポジション練習で指の位置を覚えるとぐっと楽になります。`
      );
    }
  }

  // 久々の練習の場合は継続練習を促すアドバイスを追加（高レベル帯は非表示）
  const isHighLevel =
    recommendedLevel >= 6 || (currentLevelNum !== null && currentLevelNum >= 6);
  if (!isHighLevel) {
    if (daysSinceLatest >= 7) {
      advices.push(
        `前回の練習から ${daysSinceLatest} 日ほど期間が空いています。1日5分でも週に数回続けると、指の感覚がぐっと定着しやすくなります。`
      );
    } else if (gapBeforeLatest >= 7) {
      advices.push(
        "しばらく期間が空いていましたが、また練習を再開できて素晴らしいです。1日5分でも週に数回続けると、指の感覚が定着しやすくなります。"
      );
    }
  }

  // ── おすすめ練習メニュー ──
  let recommendation: TrainerRecommendation | null = null;
  if ((missedTotals["-"] ?? 0) >= 3) {
    recommendation = {
      title: "単語・カタカナ長音",
      reason: "長音「ー」キーのミスを克服するためにおすすめです。",
      difficulty: "word",
      wordSet: "katakana-choon",
    };
  } else if (rowMisses.upper >= 4 && rowMisses.upper >= rowMisses.lower && rowMisses.upper >= rowMisses.home) {
    recommendation = {
      title: "ホームポジション練習・中段＋上段",
      reason: "上段キーの位置とホームポジションへの戻りを強化できます。",
      difficulty: "home-upper",
    };
  } else if (rowMisses.lower >= 4 && rowMisses.lower > rowMisses.upper) {
    recommendation = {
      title: "ホームポジション練習・中段＋下段",
      reason: "下段キーの打ち間違いを減らす基礎固めにぴったりです。",
      difficulty: "home-lower",
    };
  } else if (avgAccuracy < 88) {
    recommendation = {
      title: "単語・基本",
      reason: "まずは短い単語で正確率 95% 以上を安定させるのが上達の近道です。",
      difficulty: "word",
      wordSet: "basic",
    };
  } else if (clearStreak >= 3) {
    if (latest.difficulty === "word" || latest.difficulty === "home-mid" || latest.difficulty === "home-upper" || latest.difficulty === "home-lower" || latest.difficulty === "home-all") {
      recommendation = {
        title: "あいさつ文",
        reason: "3回連続85点以上クリア！文章入力の「あいさつ文」へステップアップしましょう。",
        difficulty: "easy",
      };
    } else if (latest.difficulty === "easy") {
      recommendation = {
        title: "短い文",
        reason: "あいさつ文が安定しています！「短い文」の日常会話にチャレンジしてみましょう。",
        difficulty: "normal",
      };
    } else if (latest.difficulty === "normal") {
      recommendation = {
        title: "長い文",
        reason: "短い文もバッチリです！仕上げの「長い文」に挑戦してみましょう。",
        difficulty: "hard",
      };
    } else {
      recommendation = {
        title: "長い文",
        reason: "素晴らしい実力です！さらなるスピードとノーミスを狙いましょう。",
        difficulty: "hard",
      };
    }
  } else {
    recommendation = {
      title: "あいさつ文",
      reason: "無理のないペースで正確性と速さのバランスを伸ばせます。",
      difficulty: "easy",
    };
  }

  return {
    sessionCount,
    totalKeys,
    avgScore,
    bestScore,
    avgKpm,
    bestKpm,
    avgAccuracy,
    clearStreak,
    recentRecords,
    missedTotals,
    topMissedKeys,
    handMisses,
    rowMisses,
    fingerMisses,
    totalConvertMisses,
    gazeSessionCount,
    avgGazeScreenRate,
    gazePeekedTotals,
    gazeKeyboardTotals,
    topGazeKeyboardKeys,
    praises: praises.slice(0, 3),
    advices: advices.slice(0, 3),
    recommendation,
    seasonStore: seasonStore ?? null,
  };
}

export function buildAiTrainingPrompt(
  analysis: TrainerAnalysis,
  count: 30 | 50 | 100,
  topic: PromptTopic
): string {
  const weakKeysText =
    analysis.topMissedKeys.length > 0
      ? analysis.topMissedKeys
          .slice(0, 6)
          .map(([k, c]) => `${k === "-" ? "ー（長音・ハイフン）" : k.toUpperCase()}（ミス${c}回）`)
          .join("、")
      : "特定の苦手キーなし（バランスよく練習したい）";

  const hasChoonWeak = (analysis.missedTotals["-"] ?? 0) > 0;
  const topicDesc = promptTopicLabel(topic);
  const now = new Date();
  const yyyymmdd = `${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, "0")}${String(now.getDate()).padStart(2, "0")}`;
  const suggestedFileName = `特別メニュー_${yyyymmdd}.csv`;

  const gazeWeakKeys = analysis.topGazeKeyboardKeys
    .filter(([, c]) => c >= 2)
    .slice(0, 4)
    .map(([k]) => (k === "-" ? "ー" : k.toUpperCase()))
    .join("・");
  const gazeLine = gazeWeakKeys
    ? `\n- 入力時に手元を見やすいキー：${gazeWeakKeys}`
    : "";

  return `あなたは親切な日本語タイピングのパーソナルトレーナーです。
以下の私のタイピング練習データをもとに、苦手キーを楽しく克服できる「特訓用単語集」のファイルを作成してください。

【私の練習データ】
- 練習回数：${analysis.sessionCount}回
- 平均スコア：${analysis.avgScore}点 / 最高スコア：${analysis.bestScore}点
- 平均入力速度：${analysis.avgKpm} KPM / 最高速度：${analysis.bestKpm} KPM
- 平均正確率：${analysis.avgAccuracy}%
- よく間違えるキー（多い順）：${weakKeysText}${gazeLine}
- 希望する単語のテーマ：${topicDesc}
- 作成してほしい問題数：${count}問

【ファイル作成と出力のルール（厳守）】
1. ファイル名を「${suggestedFileName}」（または拡張子 .txt の「${suggestedFileName.replace(/\.csv$/, ".txt")}」）として、そのままダウンロードできる CSV またはテキストファイル（UTF-8）を作成してください。
   ※ファイル作成機能が使えない環境の場合は、同じ内容・ファイル名で保存できるようコードブロック内に出力してください。
2. ファイルの中身は 1行に「よみがな,表示」の形式で、ちょうど${count}行にしてください（ヘッダー行や番号は不要です）。
3. 「よみがな」は必ずすべて「ひらがな」と「ー（長音）」のみにしてください。カタカナ・漢字・英字・数字・スペースは絶対に入れないでください。
   - 良い例：ぱそこん,パソコン / いんたーねっと,インターネット / ありがとう,ありがとう
   - 悪い例：PC,パソコン / インターネット,インターネット
4. よく間違えるキー${gazeWeakKeys ? "や手元を見やすいキー" : ""}をローマ字入力で自然かつ多く打つことになる日本語の単語・短いフレーズを中心にしてください。${hasChoonWeak ? "長音「ー」を含むカタカナ語も多めに入れてください。" : ""}
5. 同じ単語は重複させず、シニアや初心者でも馴染みのある自然な言葉を選んでください。
6. ファイル作成のあとに、私の練習データに対する「良かった点・成長ポイントのほめコメント」と「苦手キー克服のワンポイントアドバイス」を3行程度でやさしく添えてください。
7. 最後に、作成した特訓ファイルをアプリ（「日本語入力マスター」）へ適用する手順を、初心者にも分かりやすく以下の流れで簡潔に案内してください：
   ① 作成したファイル（.csv または .txt）をパソコン（デスクトップなど）に保存する
   ② アプリの「設定」または「パーソナルトレーナー」画面から「お題エディタ」を開く
   ③ 保存したファイルを「お題エディタ」の画面へドラッグ＆ドロップする（そのまま自動で追加されます）
   ④ タイトル画面の「単語」モードで追加した特訓セットを選んで練習を始める`;
}

export interface LocalTrainingJsonResult {
  setName: string;
  fileName: string;
  jsonText: string;
  pickedCount: number;
  targetKeys: string[];
}

/**
 * 内蔵辞書（単語・短文など）から、苦手キーおよび手元を見るキー（押す前確認・下を見ながら）を
 * 多く含む単語を優先抽出して、お題エディタ／wordsets 互換の特訓用 JSON を生成する。
 */
export function buildLocalTrainingJson(
  analysis: TrainerAnalysis,
  dictionaryPhrases: Phrase[],
  count: 30 | 50 | 100
): LocalTrainingJsonResult {
  // 各キーの重みを算出（苦手ミス＋下を見ながら押した＋押す前に手元確認）
  const keyWeights: Record<string, number> = {};
  for (const [k, c] of Object.entries(analysis.missedTotals)) {
    if (c > 0) keyWeights[k.toLowerCase()] = (keyWeights[k.toLowerCase()] ?? 0) + c * 3.0;
  }
  for (const [k, c] of Object.entries(analysis.gazeKeyboardTotals)) {
    if (c > 0) keyWeights[k.toLowerCase()] = (keyWeights[k.toLowerCase()] ?? 0) + c * 2.5;
  }
  for (const [k, c] of Object.entries(analysis.gazePeekedTotals)) {
    if (c > 0) keyWeights[k.toLowerCase()] = (keyWeights[k.toLowerCase()] ?? 0) + c * 2.0;
  }

  const targetKeys = Object.entries(keyWeights)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 8)
    .map(([k]) => k);

  // 重複を除外してスコアリング
  const seen = new Set<string>();
  const scored: { kana: string; display: string; score: number; rand: number }[] = [];

  for (const p of dictionaryPhrases) {
    const kana = p.chunks.map((c) => c.kana).join("").trim();
    const display = p.chunks.map((c) => c.display).join("").trim() || kana;
    if (!kana || seen.has(kana)) continue;
    seen.add(kana);

    let romaji = "";
    try {
      romaji = tokenizeKana(kana)
        .map((t) => t.patterns[0] ?? "")
        .join("")
        .toLowerCase();
    } catch {
      romaji = "";
    }

    let score = 0;
    const hitKinds = new Set<string>();
    for (const ch of romaji) {
      const w = keyWeights[ch];
      if (w) {
        score += w;
        hitKinds.add(ch);
      }
    }
    // 複数のターゲットキーを含む単語に少しボーナス
    if (hitKinds.size >= 2) {
      score += hitKinds.size * 2.5;
    }

    scored.push({ kana, display, score, rand: Math.random() });
  }

  // スコア降順（同点はランダム）で上位 count 問を抽出
  scored.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    return a.rand - b.rand;
  });

  const picked = scored.slice(0, Math.min(count, scored.length)).map(({ kana, display }) => ({
    kana,
    display,
  }));

  const now = new Date();
  const yyyymmdd = `${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, "0")}${String(now.getDate()).padStart(2, "0")}`;
  const setName = `特別メニュー_${yyyymmdd}`;
  const fileName = `${setName}.json`;
  const jsonText = JSON.stringify(picked, null, 2) + "\n";

  return {
    setName,
    fileName,
    jsonText,
    pickedCount: picked.length,
    targetKeys,
  };
}
