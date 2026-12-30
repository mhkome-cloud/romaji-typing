import { describe, expect, it } from "vitest";
import { ImeSession, expandChunksToSegments } from "../imeSession";

function typeText(session: ImeSession, text: string) {
  for (const ch of text) {
    expect(session.inputChar(ch)).toBe("hit");
  }
}

describe("ImeSession & expandChunksToSegments", () => {
  it("separates trailing punctuation into its own non-converting segment", () => {
    const segs = expandChunksToSegments([{ kana: "たべますか。", display: "食べますか。" }]);
    expect(segs).toHaveLength(2);
    expect(segs[0]).toMatchObject({ kana: "たべますか", display: "食べますか", isPunct: false, needsConvert: true });
    expect(segs[1]).toMatchObject({ kana: "。", display: "。", isPunct: true, needsConvert: false });
  });

  it("auto-commits segments in 'none' convertMode", () => {
    const s = new ImeSession(
      [
        { kana: "きょうは", display: "今日は" },
        { kana: "はれ。", display: "晴れ。" },
      ],
      "none"
    );
    typeText(s, "kyouhahare.");
    expect(s.isPhraseComplete).toBe(true);
  });

  it("enforces maxConvertSkip in 'space' mode", () => {
    const s = new ImeSession(
      [
        { kana: "きょうは", display: "今日は" },
        { kana: "いい", display: "良い" },
        { kana: "てんき", display: "天気" },
      ],
      "space",
      0 // 毎回変換必須
    );
    typeText(s, "kyouha");
    expect(s.canConvertNow()).toBe(true);
    expect(s.mustConvertBeforeNext()).toBe(true);
    expect(s.inputChar("i")).toBe("blocked");

    expect(s.convertBuffer()).toBe(true);
    expect(s.segments[0].state).toBe("committed");
    typeText(s, "ii");
    expect(s.convertBuffer()).toBe(true);
    typeText(s, "tenki");
    expect(s.convertBuffer()).toBe(true);
    expect(s.isPhraseComplete).toBe(true);
  });

  it("supports 'space-enter' mode with explicit commit and mid-phrase auto-commit", () => {
    const s = new ImeSession(
      [
        { kana: "きょうは", display: "今日は" },
        { kana: "はれ。", display: "晴れ。" },
      ],
      "space-enter",
      2
    );
    typeText(s, "kyouha");
    expect(s.convertBuffer()).toBe(true);
    expect(s.segments[0].state).toBe("converted");
    expect(s.canCommitNow()).toBe(true);

    // 途中で次の文字を打つと変換済みが自動確定される
    expect(s.inputChar("h")).toBe("hit");
    expect(s.segments[0].state).toBe("committed");

    typeText(s, "are.");
    expect(s.convertBuffer()).toBe(true);
    expect(s.isPhraseComplete).toBe(false);
    expect(s.commitBuffer()).toBe(true);
    expect(s.isPhraseComplete).toBe(true);
  });

  it("allows single 'n' + Space conversion at trailing ん in convert mode", () => {
    const s = new ImeSession([{ kana: "ほん", display: "本" }], "space", 99);
    typeText(s, "hon");
    expect(s.canConvertNow()).toBe(true);
    expect(s.convertBuffer()).toBe(true);
    expect(s.isPhraseComplete).toBe(true);
  });

  it("detects katakana-only (F7), ascii-only (F10), and direct digit input", () => {
    const sKata = new ImeSession([{ kana: "かふぇ", display: "カフェ" }], "space", 99);
    typeText(sKata, "kafe");
    expect(sKata.bufferIsKatakanaOnly()).toBe(true);
    expect(sKata.bufferIsAsciiOnly()).toBe(false);

    const sDigit = new ImeSession([{ kana: "じゅう", display: "10" }], "space-enter", 99);
    expect(sDigit.inputChar("1")).toBe("hit");
    expect(sDigit.inputChar("0")).toBe("hit");
    expect(sDigit.isPhraseComplete).toBe(true);
  });

  it("rolls back across committed segments all the way to phrase start via backspace()", () => {
    const s = new ImeSession(
      [
        { kana: "きょうは", display: "今日は" },
        { kana: "はれ。", display: "晴れ。" },
      ],
      "space-enter",
      2
    );
    typeText(s, "kyouha");
    s.convertBuffer();
    s.commitBuffer();
    expect(s.segments[0].state).toBe("committed");

    typeText(s, "ha");
    expect(s.backspace()).toBe(true); // 'a'
    expect(s.backspace()).toBe(true); // 'h'
    expect(s.backspace()).toBe(true); // crosses back into committed segment 0, removes 'a'
    expect(s.typingIndex).toBe(0);
    expect(s.segments[0].state).toBe("typing");
    expect(s.getTypedRomaji()).toBe("kyouh");

    for (let i = 0; i < 5; i++) {
      expect(s.backspace()).toBe(true);
    }
    expect(s.getTypedRomaji()).toBe("");
    expect(s.backspace()).toBe(false);

    // Can re-type and finish cleanly
    typeText(s, "kyouhahare.");
    expect(s.convertBuffer()).toBe(true);
    expect(s.commitBuffer()).toBe(true);
    expect(s.isPhraseComplete).toBe(true);
  });
});
