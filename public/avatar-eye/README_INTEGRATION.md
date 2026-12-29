# `romaji-typing` への Live2D風「目アバター」組み込みガイド

`Live2DEyeAvatar` は外部ライブラリ・外部画像アセット不要の純粋な TypeScript Canvas モジュールです。
既存の `live2dAvatar.ts` / `live2dAvatar2.ts` と共通のタイピング連動 API に加え、`setGaze(x, y)` による視線トラッキング直結 API を備えています。

## 配置済みファイル
- `romaji-typing/src/engine/live2dEyeAvatar.ts`

## 使用例

```ts
import { Live2DEyeAvatar } from "./engine/live2dEyeAvatar";

const eyeAvatar = new Live2DEyeAvatar({
  container: document.getElementById("eye-slot")!,
  trackMouse: true,
  autoGaze: false,
});

// 視線トラッキングや手動制御（x: -1左〜+1右, y: -1上〜+1下）
// y > 0（下向き）のときだけ黒目と重なる部分に下まぶたが表示されます
eyeAvatar.setGaze(0, 1);

// 瞬き
eyeAvatar.triggerBlink();

// キー位置への視線追従
eyeAvatar.lookAtClientPoint(clientX, clientY);
```
