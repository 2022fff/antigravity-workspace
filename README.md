# Antigravity Workspace

Antigravityでの作業成果物をGitで履歴管理し、複数のPC間でシームレスに作業を引き継ぐためのワークスペースです。

## フォルダ構成

```text
antigravity-workspace/
├── AGENTS.md                           # Antigravity共通ルール（全PCで自動適用）
├── HANDOVER.md                         # 作業進捗・引き継ぎメモ
├── .agents/
│   └── skills/
│       └── handover-sync/SKILL.md      # 作業再開・締め（GitHub同期）用スキル
├── docs/                               # 調査レポート・設計書・仕様書などの成果物
└── README.md
```

## 使い方（日常フロー）

### 1. 作業を終えるとき（今のPC）
Antigravityのチャットで以下のように伝えます：
> 「今日の作業を締めてGitHubに同期して」

### 2. 別のPCで作業を始めるとき
1. **初回のみ**：
   ```powershell
   git clone https://github.com/2022fff/antigravity-workspace.git
   ```
   クローンしたフォルダを Antigravity の **Projects / Workspace** で開きます。
2. **2回目以降（再開時）**：
   チャットで以下のように伝えます：
   > 「GitHubから最新を取得して、前回の続きから再開しよう」
