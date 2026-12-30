import { describe, expect, it } from "vitest";
import { RomajiMatcher, tokenizeKana } from "../romaji";

function typeAll(matcher: RomajiMatcher, text: string) {
  for (const ch of text) {
    expect(matcher.inputChar(ch)).toBe("hit");
  }
}

describe("RomajiMatcher & tokenizeKana", () => {
  it("accepts multiple romaji variants for shi/si, chi/ti, tsu/tu, fu/hu, and youon", () => {
    const m1 = new RomajiMatcher("しちつふしゃちゃじゃ");
    typeAll(m1, "shichitsufushachaja");
    expect(m1.isComplete).toBe(true);

    const m2 = new RomajiMatcher("しちつふしゃちゃじゃ");
    typeAll(m2, "sitituhusyatyazya");
    expect(m2.isComplete).toBe(true);
  });

  it("handles sokuon (っ) via doubled consonant and xtu/ltu", () => {
    const m1 = new RomajiMatcher("きって");
    typeAll(m1, "kitte");
    expect(m1.isComplete).toBe(true);

    const m2 = new RomajiMatcher("きって");
    typeAll(m2, "kixtute");
    expect(m2.isComplete).toBe(true);

    const m3 = new RomajiMatcher("まっすぐ");
    typeAll(m3, "massugu");
    expect(m3.isComplete).toBe(true);
  });

  it("auto-completes single 'n' before non-vowel/y/n consonants, and requires 'nn' before vowels/y/n", () => {
    const m1 = new RomajiMatcher("かんたん");
    typeAll(m1, "kantann");
    expect(m1.isComplete).toBe(true);

    // 「ん」直後が母音「あ」なので単独 n + a はミスになる
    const m2 = new RomajiMatcher("あんあん");
    expect(m2.inputChar("a")).toBe("hit");
    expect(m2.inputChar("n")).toBe("hit");
    expect(m2.inputChar("a")).toBe("miss");
    expect(m2.inputChar("n")).toBe("hit");
    expect(m2.inputChar("a")).toBe("hit");
    expect(m2.inputChar("n")).toBe("hit");
    expect(m2.inputChar("n")).toBe("hit");
    expect(m2.isComplete).toBe(true);
  });

  it("supports pending trailing single 'n' commit for Space conversion", () => {
    const m = new RomajiMatcher("ほん");
    typeAll(m, "hon");
    expect(m.isComplete).toBe(false);
    expect(m.isPendingTrailingSingleN()).toBe(true);
    expect(m.commitPendingTrailingSingleN()).toBe(true);
    expect(m.isComplete).toBe(true);
  });

  it("handles punctuation and long vowel mark (ー)", () => {
    const m = new RomajiMatcher("こーひー、ください。");
    typeAll(m, "ko-hi-,kudasai.");
    expect(m.isComplete).toBe(true);
  });

  it("rolls back one character at a time via backspace() across tokens and stops at start", () => {
    const m = new RomajiMatcher("きょう");
    typeAll(m, "kyou");
    expect(m.isComplete).toBe(true);
    expect(m.getTypedRomaji()).toBe("kyou");

    expect(m.backspace()).toBe(true);
    expect(m.isComplete).toBe(false);
    expect(m.getTypedRomaji()).toBe("kyo");

    expect(m.backspace()).toBe(true);
    expect(m.getTypedRomaji()).toBe("ky");

    expect(m.backspace()).toBe(true);
    expect(m.getTypedRomaji()).toBe("k");

    expect(m.backspace()).toBe(true);
    expect(m.getTypedRomaji()).toBe("");
    expect(m.backspace()).toBe(false);

    // Re-type cleanly
    typeAll(m, "kyou");
    expect(m.isComplete).toBe(true);
  });

  it("respects nextCharAfterSegment when tokenizing trailing ん", () => {
    const tokensBeforeVowel = tokenizeKana("ほん", "あ");
    expect(tokensBeforeVowel[tokensBeforeVowel.length - 1].patterns[0]).toBe("nn");
  });
});
