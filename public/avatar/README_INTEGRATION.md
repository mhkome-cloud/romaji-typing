# `romaji-typing` への Live2D風アバター組み込みガイド

必要なアセットと TypeScript モジュールは、すでに `romaji-typing` プロジェクト内の所定の位置に配置済みです（既存の `src/main.ts` や `src/styles.css` は未変更）。

---

## 配置済みファイル

1. **モジュール本体**：`romaji-typing/src/engine/live2dAvatar.ts`
2. **透過PNGパーツ一式（16枚）**：`romaji-typing/public/avatar/`
   - `body.png` / `head_base.png` / `sidetail.png`
   - `iris_left.png` / `iris_right.png` / `mouth_normal.png`
   - `body_wave_base.png` / `wave_hand_left.png` / `wave_arm_left.png` / `wave_hand_right.png` / `wave_arm_right.png`
   - `body_cheer.png` / `cheer_arm_right.png`
   - `body_thumbsup.png` / `body_receive.png` / `receive_arm_right.png`

---

## 初期化コード例（`src/main.ts`）

```ts
import { Live2DAvatar } from "./engine/live2dAvatar";

let avatar: Live2DAvatar | null = null;

function mountAvatar(container: HTMLElement | null) {
  if (!container) return;
  avatar?.destroy();
  avatar = new Live2DAvatar({
    container,
    assetBasePath: "/avatar",
    cropMode: "bust", // "bust" (バストアップ) または "full" (全身)
    trackMouse: true,
    flipX: false,     // true にすると左右反転（視線・光の飛ぶ向きも自動反転）
  });
}
```

---

## 公開 API 一覧（`romaji-typing` のイベント連動用）

| メソッド | 用途・動き |
| --- | --- |
| `avatar.onKeyHit(combo?)` | 正解タイプ時（`sound.keyTap()`）：軽快なうなずき・リズム揺れ・口角モーション・コンボ演出 |
| `avatar.onKeyMiss()` | ミスタイプ時（`sound.miss()`）：困り目＋小さくすぼめた口・首振り・汗エフェクト |
| `avatar.onWordComplete()` | 1問クリア時（`sound.phraseClear()`）：にっこり笑顔・小ジャンプ・眼鏡キラリ・キラキラ✨ |
| `avatar.onSessionComplete(accuracy)` | 終了・結果時（`sound.perfect()` / `sound.finish()`）：満面の笑顔・お辞儀・音符♪＆キラキラ |
| `avatar.playGanbatte(durationMs?)` | 「頑張って！」：胸の前で両手コブシを作ってキュッと2回引く応援モーション |
| `avatar.playBye(durationMs?)` | 「バイバイ」：顔のすぐ横で両手を軽やかに振るバイバイモーション |
| `avatar.playThumbsUpBlow()` | 「光を飛ばす」：手の先にナビィ風（羽なし）の光が灯り、息を吹きかけると左へ飛翔（`flipX: true` 時は右へ） |
| `avatar.playReceiveLight()` | 「光を受け取る」：左からナビィ風の光が飛んできて胸に吸い込まれ、両手を胸に添えて光の波紋が広がる（`flipX: true` 時は右から） |
| `avatar.setExpression(expr, durationMs?)` | 表情切替：`"normal" \| "focused" \| "happy" \| "cheer" \| "surprised" \| "miss" \| "blow"` |
| `avatar.setScreenState(state)` | 画面状態連動：`"title" \| "play" \| "result"` |
| `avatar.setCropMode(mode)` | 表示範囲切替：`"bust" \| "full"` |
| `avatar.setFlipX(flipped)` | 左右反転切替（`true` / `false`） |
| `avatar.setTrackMouse(enabled)` | マウス視線追従 ON / OFF |
| `avatar.destroy()` | アニメーション停止＆リソース解放 |

---

## `src/main.ts` のサウンド呼び出しとの対応箇所（参考）

- `sound.keyTap();` → `avatar?.onKeyHit();`
- `sound.miss();` → `avatar?.onKeyMiss();`
- `sound.phraseClear();` → `avatar?.onWordComplete();`
- `sound.perfect();` / `sound.finish();` → `avatar?.onSessionComplete(accuracy);`
