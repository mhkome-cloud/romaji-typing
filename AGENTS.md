---
description: 日本語入力マスターのバージョニング・3チャンネルリリース・ビルド運用・クレジット表記ルール
---

# プロジェクト運用ルール（日本語入力マスター）

## 1. バージョニングルール（未来版リリース時）
未来版（`romaji-typing` の `main` ブランチ）へリリースする際は、以下の基準でバージョン番号をカウントアップする（`package.json`・`src-tauri/tauri.conf.json`・`src-tauri/Cargo.toml` を揃えて更新）。

- **機能追加がある場合**：マイナーバージョンを **`+0.1`** する（例：`0.6.5` → `0.7.0` → `0.8.0`）。
- **バグ修正や微調整のみの場合**：パッチバージョンを **`+0.0.1`** する（例：`0.7.0` → `0.7.1` → `0.7.2`）。

## 2. 3 チャンネル構成とアイコン色分け
- **デベロップ版（ローカル開発 / `develop` ブランチ）**：青アイコン（`app-icon.png`）を維持する。
- **未来版（先行配布 / `mhkome-cloud/romaji-typing` `main`）** および **安定版（`mhkome-cloud/romaji-typing-stable` `main`）**：シャーベットアイコン（`app-icon-release.png`、GitHub Actions の `release.yml` で自動適用）を維持する。
- 安定版へ同期する際、`romaji-typing-stable/src-tauri/tauri.conf.json` の固有設定（`identifier`・`pubkey`・`endpoints`）は上書きせず、バージョン番号のみ更新する。

## 3. Git コミット時の注意事項
- `tools/online-installer/*.exe` のようなローカル生成済みインストーラー `.exe` は Git コミットに含めない。

## 4. クレジット表記
- プロダクト（アプリ UI・配布用 HTML・ドキュメント等）にはクレジット表記として **`KOME Lab.`**（例：`© KOME Lab.`）を記入する。
