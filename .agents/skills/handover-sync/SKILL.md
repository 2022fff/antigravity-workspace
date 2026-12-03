---
name: handover-sync
description: >-
  Use this skill when the user wants to start/resume work from GitHub (especially when switching PCs, e.g., "前回の続きから", "最新化して再開して") or wrap up/save current progress and sync with GitHub (e.g., "作業を締めて", "引き継ぎメモを更新してプッシュして", "GitHubに同期して").
---

# Handover & GitHub Sync Skill

複数PC間で文脈を失わずに作業を引き継ぎ、きれいなコミット履歴を保つための手順書です。

## A. 作業開始・再開フロー（別PCからの引き継ぎ時）

1. **リモートの最新状態を取得**:
   - `git status` で未コミットのローカル変更がないか確認する（ある場合は上書きせずユーザーに確認する）。
   - `git pull --ff-only` を実行してGitHubから最新のコミットを取得する。
2. **前回の文脈を復元**:
   - `HANDOVER.md` を読み込む。
   - `git log -n 5 --oneline` で直近の履歴を確認する。
3. **再開ブリーフィングの提示**:
   - 前回完了したことと、`HANDOVER.md` の「次回やるべきタスク」を簡潔に要約し、どのタスクから着手するかユーザーに提案する。

## B. 作業終了・同期フロー（コミット＆プッシュ時）

1. **成果物の確認**:
   - 会話中に作成した重要なレポートや設計メモが `docs/` や適切なリポジトリ内ファイルに保存されているか確認する。
2. **`HANDOVER.md` の更新**:
   - 最終更新日を更新する。
   - 「現在のステータス」「完了したこと（関連ファイルパス付き）」「重要な決定事項・前提」「次回やるべきタスク」を最新の内容に書き換える。
3. **コミットとプッシュ**:
   - `git status` と `git diff --stat` でステージ対象を確認し、不要ファイルや機密情報が含まれていないか検証する。
   - `git add` で変更をステージし、変更内容が明確に伝わる日本語メッセージで `git commit` する。
   - `git push` でGitHubへ反映する。
4. **完了確認**:
   - `git status -sb` と `git log -n 1 --oneline` を確認し、リモートと同期済みであることをユーザーに報告する。
