/**
 * 柔軟な日本語ローマ字判定エンジン
 * - si/shi, ti/chi, tu/tsu, zi/ji, hu/fu, sya/sha, tya/cha, jya/ja など複数パターン対応
 * - n / nn（「ん」の直後が母音・や行・な行のときは nn 必須）
 * - っ（促音）: 次子音の重ね打ち / xtu / ltu
 * - 小書き文字（ぁぃぅぇぉゃゅょ）の単体入力（xa/la 等）
 * - 句読点（。 / 、）や長音（ー）
 */

const BASE_TABLE: Record<string, string[]> = {
  // 基本母音
  あ: ["a"],
  い: ["i", "yi"],
  う: ["u", "wu", "whu"],
  え: ["e"],
  お: ["o"],
  // か行
  か: ["ka", "ca"],
  き: ["ki"],
  く: ["ku", "cu", "qu"],
  け: ["ke"],
  こ: ["ko", "co"],
  // さ行
  さ: ["sa"],
  し: ["si", "shi", "ci"],
  す: ["su"],
  せ: ["se", "ce"],
  そ: ["so"],
  // た行
  た: ["ta"],
  ち: ["ti", "chi"],
  つ: ["tu", "tsu"],
  て: ["te"],
  と: ["to"],
  // な行
  な: ["na"],
  に: ["ni"],
  ぬ: ["nu"],
  ね: ["ne"],
  の: ["no"],
  // は行
  は: ["ha"],
  ひ: ["hi"],
  ふ: ["fu", "hu"],
  へ: ["he"],
  ほ: ["ho"],
  // ま行
  ま: ["ma"],
  み: ["mi"],
  む: ["mu"],
  め: ["me"],
  も: ["mo"],
  // や行
  や: ["ya"],
  ゆ: ["yu"],
  よ: ["yo"],
  // ら行
  ら: ["ra"],
  り: ["ri"],
  る: ["ru"],
  れ: ["re"],
  ろ: ["ro"],
  // わ行
  わ: ["wa"],
  を: ["wo"],
  // が行
  が: ["ga"],
  ぎ: ["gi"],
  ぐ: ["gu"],
  げ: ["ge"],
  ご: ["go"],
  // ざ行
  ざ: ["za"],
  じ: ["ji", "zi"],
  ず: ["zu"],
  ぜ: ["ze"],
  ぞ: ["zo"],
  // だ行
  だ: ["da"],
  ぢ: ["di"],
  づ: ["du"],
  で: ["de"],
  ど: ["do"],
  // ば行
  ば: ["ba"],
  び: ["bi"],
  ぶ: ["bu"],
  べ: ["be"],
  ぼ: ["bo"],
  // ぱ行
  ぱ: ["pa"],
  ぴ: ["pi"],
  ぷ: ["pu"],
  ぺ: ["pe"],
  ぽ: ["po"],
  // 小書き
  ぁ: ["xa", "la"],
  ぃ: ["xi", "li"],
  ぅ: ["xu", "lu"],
  ぇ: ["xe", "le"],
  ぉ: ["xo", "lo"],
  ゃ: ["xya", "lya"],
  ゅ: ["xyu", "lyu"],
  ょ: ["xyo", "lyo"],
  っ: ["xtu", "ltu", "xtsu", "ltsu"],
  // 拗音（2文字）
  きゃ: ["kya"],
  きゅ: ["kyu"],
  きょ: ["kyo"],
  ぎゃ: ["gya"],
  ぎゅ: ["gyu"],
  ぎょ: ["gyo"],
  しゃ: ["sya", "sha"],
  しゅ: ["syu", "shu"],
  しょ: ["syo", "sho"],
  しぇ: ["sye", "she"],
  じゃ: ["ja", "zya", "jya"],
  じゅ: ["ju", "zyu", "jyu"],
  じょ: ["jo", "zyo", "jyo"],
  じぇ: ["je", "zye", "jye"],
  ちゃ: ["tya", "cha", "cya"],
  ちゅ: ["tyu", "chu", "cyu"],
  ちょ: ["tyo", "cho", "cyo"],
  ちぇ: ["tye", "che", "cye"],
  にゃ: ["nya"],
  にゅ: ["nyu"],
  にょ: ["nyo"],
  ひゃ: ["hya"],
  ひゅ: ["hyu"],
  ひょ: ["hyo"],
  びゃ: ["bya"],
  びゅ: ["byu"],
  びょ: ["byo"],
  ぴゃ: ["pya"],
  ぴゅ: ["pyu"],
  ぴょ: ["pyo"],
  みゃ: ["mya"],
  みゅ: ["myu"],
  みょ: ["myo"],
  りゃ: ["rya"],
  りゅ: ["ryu"],
  りょ: ["ryo"],
  // 外来語系
  ふぁ: ["fa", "fwa"],
  ふぃ: ["fi", "fwi"],
  ふぇ: ["fe", "fwe"],
  ふぉ: ["fo", "fwo"],
  ふゅ: ["fyu"],
  てぃ: ["thi", "t'i"],
  てゅ: ["thu"],
  でぃ: ["dhi", "d'i"],
  でゅ: ["dhu"],
  とぅ: ["twu", "t'u"],
  どぅ: ["dwu", "d'u"],
  つぁ: ["tsa"],
  つぃ: ["tsi"],
  つぇ: ["tse"],
  つぉ: ["tso"],
  くぁ: ["qa", "kwa"],
  くぃ: ["qi", "kwi"],
  くぇ: ["qe", "kwe"],
  くぉ: ["qo", "kwo"],
  ぐぁ: ["gwa"],
  うぃ: ["wi", "whi"],
  うぇ: ["we", "whe"],
  うぉ: ["who"],
  ヴぁ: ["va"],
  ヴぃ: ["vi"],
  ヴ: ["vu"],
  ヴぇ: ["ve"],
  ヴぉ: ["vo"],
  ゔぁ: ["va"],
  ゔぃ: ["vi"],
  ゔ: ["vu"],
  ゔぇ: ["ve"],
  ゔぉ: ["vo"],
  // 記号
  "、": [","],
  "。": ["."],
  ー: ["-"],
  "？": ["?"],
  "！": ["!"],
};

export interface Token {
  kana: string;
  patterns: string[];
  /** 現在選択中・表示中のパターン index */
  activeIndex: number;
  /** このトークン内で入力済みの文字数 */
  typedLen: number;
}

const VOWEL_Y_N = new Set(["あ", "い", "う", "え", "お", "や", "ゆ", "よ", "な", "に", "ぬ", "ね", "の", "ん"]);
const TRAILING_PUNCT_CHARS = new Set(["、", "。", "！", "？"]);

/**
 * ひらがな文字列をローマ字トークン列へ分解する
 */
export function tokenizeKana(kana: string, nextCharAfterSegment = ""): Token[] {
  const tokens: Token[] = [];
  let i = 0;

  while (i < kana.length) {
    const ch = kana[i];
    const next = kana[i + 1] ?? "";
    const pair = ch + next;

    // 促音「っ」: 次の音の子音を重ね打ちするパターンも許可
    if (ch === "っ" && i + 1 < kana.length) {
      const nextPair = kana.slice(i + 1, i + 3);
      const nextCandidates = BASE_TABLE[nextPair] ?? BASE_TABLE[next] ?? [];
      const doubled = nextCandidates
        .map((p) => p[0])
        .filter((c) => /[bcdfghjklmpqrstvwxyz]/.test(c) && c !== "n");
      const uniqueDoubled = Array.from(new Set(doubled));

      // 次の文字自体も別トークンとして残し、促音トークンには重ね文字と xtu/ltu を入れる
      tokens.push({
        kana: "っ",
        patterns: [...uniqueDoubled, "xtu", "ltu", "xtsu", "ltsu"],
        activeIndex: 0,
        typedLen: 0,
      });
      i += 1;
      continue;
    }

    // 「ん」: 文末・句読点直前・次が母音/や行/な行/ん の場合は nn（または xn / n'）必須
    if (ch === "ん") {
      const following = next !== "" ? next : nextCharAfterSegment;
      const needsDouble =
        following === "" || VOWEL_Y_N.has(following) || TRAILING_PUNCT_CHARS.has(following);
      tokens.push({
        kana: "ん",
        patterns: needsDouble ? ["nn", "xn", "n'"] : ["n", "nn", "xn"],
        activeIndex: 0,
        typedLen: 0,
      });
      i += 1;
      continue;
    }

    // 2文字の拗音など
    if (next && BASE_TABLE[pair]) {
      tokens.push({
        kana: pair,
        patterns: [...BASE_TABLE[pair]],
        activeIndex: 0,
        typedLen: 0,
      });
      i += 2;
      continue;
    }

    // 1文字
    if (BASE_TABLE[ch]) {
      tokens.push({
        kana: ch,
        patterns: [...BASE_TABLE[ch]],
        activeIndex: 0,
        typedLen: 0,
      });
      i += 1;
      continue;
    }

    // 漢字や英数字が万一そのまま含まれていた場合のフォールバック
    tokens.push({
      kana: ch,
      patterns: [ch.toLowerCase()],
      activeIndex: 0,
      typedLen: 0,
    });
    i += 1;
  }

  return tokens;
}

export class RomajiMatcher {
  tokens: Token[];
  tokenIndex = 0;

  constructor(kana: string, nextCharAfterSegment = "") {
    this.tokens = tokenizeKana(kana, nextCharAfterSegment);
  }

  get isComplete(): boolean {
    return this.tokenIndex >= this.tokens.length;
  }

  /** これまで正しく打ち終わったひらがな文字列 */
  getTypedKana(): string {
    let out = "";
    for (let i = 0; i < this.tokenIndex && i < this.tokens.length; i++) {
      out += this.tokens[i].kana;
    }
    return out;
  }

  /** まだ打ち終わっていないひらがな文字列 */
  getRemainingKana(): string {
    let out = "";
    for (let i = this.tokenIndex; i < this.tokens.length; i++) {
      out += this.tokens[i].kana;
    }
    return out;
  }

  /** これまで正しく打ったローマ字文字列 */
  getTypedRomaji(): string {
    let out = "";
    for (let i = 0; i < this.tokens.length; i++) {
      const t = this.tokens[i];
      const pat = t.patterns[t.activeIndex];
      if (i < this.tokenIndex) {
        out += pat;
      } else if (i === this.tokenIndex) {
        out += pat.slice(0, t.typedLen);
      }
    }
    return out;
  }

  /** 残りのガイドローマ字文字列 */
  getRemainingRomaji(): string {
    let out = "";
    for (let i = this.tokenIndex; i < this.tokens.length; i++) {
      const t = this.tokens[i];
      const pat = t.patterns[t.activeIndex];
      if (i === this.tokenIndex) {
        out += pat.slice(t.typedLen);
      } else {
        out += pat;
      }
    }
    return out;
  }

  /** 次に期待される代表文字（苦手キー記録用） */
  getNextExpectedChar(): string {
    if (this.isComplete) return "";
    const t = this.tokens[this.tokenIndex];
    return t.patterns[t.activeIndex][t.typedLen] ?? "";
  }

  /**
   * 末尾トークンが「ん」で、1文字目の "n" だけ入力済み（2文字目待ち）の状態かどうか。
   * 変換モード ON のときに n → Space でそのまま変換へ進める判定に使う。
   */
  isPendingTrailingSingleN(): boolean {
    if (this.isComplete) return false;
    if (this.tokenIndex !== this.tokens.length - 1) return false;
    const t = this.tokens[this.tokenIndex];
    if (t.kana !== "ん" || t.typedLen !== 1) return false;
    const prefix = t.patterns[t.activeIndex].slice(0, t.typedLen);
    return prefix === "n";
  }

  /** 末尾の未確定 "n"（ん）を 1 文字で完了扱いにする */
  commitPendingTrailingSingleN(): boolean {
    if (!this.isPendingTrailingSingleN()) return false;
    const t = this.tokens[this.tokenIndex];
    t.typedLen = t.patterns[t.activeIndex].length;
    this.tokenIndex = this.tokens.length;
    return true;
  }

  /**
   * 1文字のキー入力を判定する
   * @returns "hit" | "miss"
   */
  inputChar(rawChar: string): "hit" | "miss" {
    if (this.isComplete) return "miss";
    const ch = rawChar.toLowerCase();
    const token = this.tokens[this.tokenIndex];
    const currentPrefix = token.patterns[token.activeIndex].slice(0, token.typedLen);

    // 現在候補とプレフィックスが一致し、次文字が ch のパターンを探す
    const matchIndex = token.patterns.findIndex(
      (pat) => pat.startsWith(currentPrefix) && pat[token.typedLen] === ch
    );

    if (matchIndex !== -1) {
      token.activeIndex = matchIndex;
      token.typedLen += 1;
      if (token.typedLen >= token.patterns[matchIndex].length) {
        this.tokenIndex += 1;
      }
      return "hit";
    }

    // もし「ん」が既に "n" 1文字入力済み状態で次トークンの先頭文字が来たら、自動的に「ん」を完了させて次へ進める
    if (
      token.kana === "ん" &&
      currentPrefix === "n" &&
      token.typedLen === 1 &&
      this.tokenIndex + 1 < this.tokens.length
    ) {
      const nextToken = this.tokens[this.tokenIndex + 1];
      if (!VOWEL_Y_N.has(nextToken.kana[0])) {
        const nextMatch = nextToken.patterns.findIndex((p) => p[0] === ch);
        if (nextMatch !== -1) {
          token.activeIndex = 0; // "n"
          token.typedLen = 1;
          this.tokenIndex += 1;
          nextToken.activeIndex = nextMatch;
          nextToken.typedLen = 1;
          if (nextToken.typedLen >= nextToken.patterns[nextMatch].length) {
            this.tokenIndex += 1;
          }
          return "hit";
        }
      }
    }

    return "miss";
  }

  /**
   * 入力済みのローマ字を 1 文字巻き戻す。
   * 先頭で戻せない場合は false を返す。
   */
  backspace(): boolean {
    if (this.tokenIndex < this.tokens.length) {
      const cur = this.tokens[this.tokenIndex];
      if (cur.typedLen > 0) {
        cur.typedLen -= 1;
        if (cur.typedLen === 0) {
          cur.activeIndex = 0;
        }
        return true;
      }
    }

    if (this.tokenIndex > 0) {
      this.tokenIndex -= 1;
      const prev = this.tokens[this.tokenIndex];
      const patLen = prev.patterns[prev.activeIndex]?.length ?? 1;
      prev.typedLen = Math.max(0, patLen - 1);
      if (prev.typedLen === 0) {
        prev.activeIndex = 0;
      }
      return true;
    }

    return false;
  }
}
