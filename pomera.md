# Pomera DM200/DM250 (Linux 6.18 / Debian 13 trixie) — `kmscon` + `tmux` + `Mozc` セットアップ

ベース環境: [Debian on Pomera DM200/DM250 更新](https://www.ekesete.net/log/?p=9565) (Kernel 6.18 / Debian 13 trixie, armhf)

この手順だけで、**ビルド済み `kmscon` バイナリ**を使って「HackGen フォント表示 + 日本語入力 (`tmux` + `uim-fep` + `Mozc`) + 画像表示 (Sixel / Kitty)」環境まで一気通貫でセットアップできます。

---

## この環境でできること

- **高精細コンソール (`kmscon`)**: 電源投入時から VT1 で自動起動（`HackGen35 Console NF` / 256色・TrueColor 対応）
- **日本語入力 (`tmux` ペイン内限定 `uim-fep` + `Mozc`)**:
  - ローカルログイン時のみ自動で `tmux` が起動し、ペイン内で Mozc が有効化（SSH 接続時は起動しない）
  - 最下段 1 行に「変換候補（変換時のみ） / IME バッジ (` Ａ ` / ` あ `) / JST 時刻 / バッテリー残量」を表示
  - 日本語入力 ON のまま **5 秒無入力で自動 OFF**（変換候補表示中はスキップ）
- **画像表示 (Sixel / Kitty Graphics Protocol)**: `tmux` 内外で Sixel 画像を表示可能（`yazi` / `chafa` / `mpv --vo=sixel` 等）
- **Pomera 固有ハードウェア対応済み（バイナリ組み込み）**:
  - 物理分離された修飾キー (`Shift` / `Ctrl` / `Alt`) の同期
  - 8×10 キーマトリクスのアンチゴースト＆ロールオーバー救済（`s, d, f` 同時押しでの `z` 誤入力防止、ログイン画面から有効）
  - VT 切り替え (`Ctrl + Alt + F1/F2`) 時の復帰・画面固まり修正

### 主なショートカット

| 操作 | 動作 |
| :--- | :--- |
| `Ctrl + Space` または `半角/全角` | 日本語入力 (Mozc) ON / OFF |
| `Ctrl + ;` / `Ctrl + -` / `Ctrl + 0` | フォント拡大 / 縮小 / デフォルト (`14`) リセット |
| `Menu/Help + ←` / `→` | `Home` / `End`（`Ctrl` 併用で `Ctrl + Home` / `Ctrl + End`） |
| `Menu/Help + ↑` / `↓` | `PgUp` / `PgDn`（`Shift` 併用で `kmscon` スクロールバック） |
| `Ctrl + Alt + F1` / `F2` | VT 切り替え（`tty1` `kmscon` ↔ `tty2` `getty`） |
| `Ctrl + \` | 手元 `tmux` のプレフィックス（`Ctrl+b` / SSH 先の `Ctrl+z` は素通し） |
| `Ctrl + \` → `d` | `tmux` をデタッチして Mozc なしの生コンソールへ戻る |

---

## セットアップ手順（Pomera 上で上から順に実行）

### Step 1. 必要パッケージの一括インストール

```bash
sudo apt update
sudo apt install -y --no-install-recommends \
    libxkbcommon0 libudev1 libdrm2 xkb-data \
    curl unzip fontconfig \
    tmux uim-fep uim-mozc mozc-server mozc-data
```

### Step 2. ビルド済み `kmscon` バイナリとモジュールの配置

Pomera 向けパッチ適用済みバイナリ（無保証・[kmscon MIT License](https://github.com/kmscon/kmscon?tab=License-1-ov-file)）を配置します。
（配置元: [kmscon](./kmscon) / [mod-freetype.so](./mod-freetype.so) / [mod-unifont.so](./mod-unifont.so)）

```bash
sudo curl -fSL https://tab4moji.github.io/mymemo/kmscon -o /usr/local/bin/kmscon
sudo chmod +x /usr/local/bin/kmscon

sudo mkdir -p /usr/local/lib/kmscon
sudo curl -fSL https://tab4moji.github.io/mymemo/mod-freetype.so -o /usr/local/lib/kmscon/mod-freetype.so
sudo curl -fSL https://tab4moji.github.io/mymemo/mod-unifont.so -o /usr/local/lib/kmscon/mod-unifont.so
```

### Step 3. フォント (`HackGen35 Console NF`) の導入

```bash
sudo mkdir -p /usr/local/share/fonts/hackgen
curl -fSL https://github.com/yuru7/HackGen/releases/download/v2.10.0/HackGen_NF_v2.10.0.zip -o /tmp/HackGen_NF.zip
sudo unzip -j -o /tmp/HackGen_NF.zip "*/HackGen35*" -d /usr/local/share/fonts/hackgen/
rm -f /tmp/HackGen_NF.zip
sudo fc-cache -fv

# 「HackGen35 Console NF」が出れば OK
fc-list : family | grep "HackGen35"
```

### Step 4. `kmscon` の自動起動設定 (`systemd`)

```bash
cat << 'EOF' | sudo tee /etc/systemd/system/kmsconvt@.service
[Unit]
Description=KMS System Console on %I
Documentation=man:kmscon(1)
After=systemd-user-sessions.service plymouth-quit-wait.service rc-local.service
Before=getty.target
Conflicts=getty@%i.service
OnFailure=getty@%i.service
IgnoreOnIsolate=yes
ConditionPathExists=/dev/tty0

[Service]
ExecStart=/usr/local/bin/kmscon --vt=%I --no-drm --font-name 'HackGen35 Console NF' --font-engine freetype --font-size 14 --term xterm-256color --xkb-model jp106 --xkb-layout jp --no-libseat --grab-zoom-in='<Ctrl>semicolon,<Ctrl><Shift>plus,<Ctrl>plus'
UtmpIdentifier=%I
TTYPath=/dev/%I
TTYReset=yes
TTYVHangup=yes
TTYVTDisallocate=yes
Restart=always

[Install]
Alias=autovt@.service
WantedBy=getty.target
DefaultInstance=tty1
EOF

sudo systemctl daemon-reload
sudo systemctl disable getty@tty1.service
sudo systemctl enable kmsconvt@tty1.service
```

### Step 5. `uim-fep` + `Mozc` + 5 秒自動 OFF + ステータスバー用スクリプトの配置

```bash
# ~/.uim (Mozc デフォルト + Ctrl+Space / 半角全角 で切替)
cat << 'EOF' > ~/.uim
(define default-im-name 'mozc)
(define-key generic-on-key? '("<Control> " "zenkaku-hankaku"))
(define-key generic-off-key? '("<Control> " "zenkaku-hankaku"))
EOF

mkdir -p ~/.local/bin

# 5秒無入力で日本語入力を自動 OFF にする監視スクリプト
cat << 'EOF' > ~/.local/bin/tmux-uim-idle-watch
#!/bin/bash
PANE_ID="${1:-}"
GETMODE="${2:-}"
SETMODE="${3:-}"
STAT="${4:-}"
WATCH_PID="${5:-}"
IDLE_TIMEOUT="${6:-5}"

[ -n "$PANE_ID" ] && [ -n "$GETMODE" ] && [ -n "$SETMODE" ] && [ -n "$WATCH_PID" ] || exit 1
trap 'exit 0' INT TERM

CAND_RE='^[^[:space:][]+[[]+[^]]*[]][[:space:]]+[^[:space:]]'
PREV_MODE="0"
LAST_ACT="${EPOCHSECONDS}"

while kill -0 "$WATCH_PID" 2>/dev/null; do
    CUR_MODE="0"
    [ -r "$GETMODE" ] && read -r CUR_MODE < "$GETMODE" 2>/dev/null || true

    if [ "$CUR_MODE" = "0" ] || [ -z "$CUR_MODE" ]; then
        PREV_MODE="0"
        sleep 1
        continue
    fi

    NOW="${EPOCHSECONDS}"
    if [ "$PREV_MODE" = "0" ]; then
        LAST_ACT="$NOW"
        PREV_MODE="$CUR_MODE"
    fi

    while read -r c_pane c_act; do
        if [ "$c_pane" = "$PANE_ID" ] && [[ "$c_act" =~ ^[0-9]+$ ]] && (( c_act > LAST_ACT )); then
            LAST_ACT="$c_act"
        fi
    done < <(tmux list-clients -F '#{pane_id} #{client_activity}' 2>/dev/null)

    if (( NOW - LAST_ACT >= IDLE_TIMEOUT )); then
        HAS_CAND=0
        if [ -r "$STAT" ]; then
            read -r stat_line < "$STAT" 2>/dev/null || true
            [[ "$stat_line" =~ $CAND_RE ]] && HAS_CAND=1
        fi
        if [ "$HAS_CAND" -eq 0 ] && [ -p "$SETMODE" ]; then
            timeout 2 sh -c 'printf "0\n" > "$1"' _ "$SETMODE" 2>/dev/null || true
            PREV_MODE="0"
            LAST_ACT="$NOW"
        fi
    fi

    sleep 1
done
EOF
chmod +x ~/.local/bin/tmux-uim-idle-watch

# tmux ペイン内ラッパー (uim-fep + 即時ステータス更新 + 自動 OFF 監視)
cat << 'EOF' > ~/.local/bin/tmux-uim-fep
#!/bin/bash
PANE_NUM="${TMUX_PANE#%}"
SOCK="/tmp/uim-fep-${PANE_NUM}"
STAT="/tmp/uim-fep-status-${PANE_NUM}"
FEP_SUFFIX="pane-${PANE_NUM}"
GETMODE="$HOME/.uim.d/fep/getmode-${FEP_SUFFIX}"
SETMODE="$HOME/.uim.d/fep/setmode-${FEP_SUFFIX}"
IDLE_TIMEOUT="${TMUX_UIM_IDLE_TIMEOUT:-5}"

rm -f "$SOCK" "$STAT" "$GETMODE" "$SETMODE"
echo "mozc" > "$STAT"

(
    LAST_MODE="mozc"
    stdbuf -o0 uim-fep-tick -s "$SOCK" 2>/dev/null | while IFS= read -r line; do
        if [[ "$line" =~ ^[a-zA-Z0-9_-]+\[.*\]$ ]]; then
            LAST_MODE="$line"
            printf "%s\n" "$LAST_MODE" > "$STAT"
        else
            printf "%s %s\n" "$LAST_MODE" "$line" > "$STAT"
        fi
        tmux refresh-client -S 2>/dev/null || true
    done
) &
WATCHER_PID=$!

"$HOME/.local/bin/tmux-uim-idle-watch" "$TMUX_PANE" "$GETMODE" "$SETMODE" "$STAT" "$$" "$IDLE_TIMEOUT" &
IDLE_PID=$!

for _ in $(seq 1 30); do
    [ -S "$SOCK" ] && break
    sleep 0.05
done

cleanup() {
    kill "$WATCHER_PID" "$IDLE_PID" 2>/dev/null || true
    rm -f "$SOCK" "$STAT"
}
trap cleanup EXIT

uim-fep -u mozc -s backtick -b "$SOCK" -f "$FEP_SUFFIX"
EOF
chmod +x ~/.local/bin/tmux-uim-fep

# 右端用: JST 時刻 + バッテリーアイコン
cat << 'EOF' > ~/.local/bin/tmux-status-right
#!/bin/bash
CAP=$(cat /sys/class/power_supply/BATTERY/capacity 2>/dev/null || echo "0")
STAT=$(cat /sys/class/power_supply/BATTERY/status 2>/dev/null)

if [ "$STAT" = "Charging" ]; then ICON="󰂄"
elif [ "$CAP" -ge 95 ]; then ICON="󰁹"
elif [ "$CAP" -ge 85 ]; then ICON="󰂂"
elif [ "$CAP" -ge 75 ]; then ICON="󰂁"
elif [ "$CAP" -ge 65 ]; then ICON="󰂀"
elif [ "$CAP" -ge 55 ]; then ICON="󰁿"
elif [ "$CAP" -ge 45 ]; then ICON="󰁾"
elif [ "$CAP" -ge 35 ]; then ICON="󰁽"
elif [ "$CAP" -ge 25 ]; then ICON="󰁼"
elif [ "$CAP" -ge 15 ]; then ICON="󰁻"
elif [ "$CAP" -ge 5 ];  then ICON="󰁺"
else ICON="󰂎"
fi

TIME=$(TZ=Asia/Tokyo date "+%m/%d %H:%M JST")
echo "${TIME} ${ICON} ${CAP}%"
EOF
chmod +x ~/.local/bin/tmux-status-right
```

### Step 6. `~/.tmux.conf` と `~/.profile` の設定

```bash
cat << 'EOF' > ~/.tmux.conf
# Default terminal
set -g default-terminal "tmux-256color"
set -ga terminal-overrides ",xterm-256color:Tc"

# Sixel & Kitty passthrough
set -as terminal-features ",xterm-256color:sixel"
set -g allow-passthrough on

# Use Ctrl+\ as prefix so Ctrl+b and Ctrl+z (remote tmux) pass through cleanly
unbind C-b
unbind C-z
set -g prefix "C-\\"
bind "C-\\" send-prefix

# Run uim-fep (mozc) inside tmux panes only
set-option -g default-command "$HOME/.local/bin/tmux-uim-fep"

# Bottom-most 1 line status bar: <<candidates(if any)    IME + JST time + battery>>
set -g status on
set -g status-position bottom
set -g status-interval 10
set -g status-style "bg=colour235,fg=colour255"

set -g status-left-length 80
set -g status-left "#[fg=colour46,bold]#(sed -E 's/^[^ []+[[]+[^]]*[]][ ]*//; s/^mozc$//' /tmp/uim-fep-status-#{s/%//:pane_id} 2>/dev/null)#[default]"

set -g status-right-length 50
set -g status-right "#(grep -qE '^[^ []+[[]Mz[^-a ]' /tmp/uim-fep-status-#{s/%//:pane_id} 2>/dev/null && printf '\\043[bg=colour231,fg=colour235,bold] あ \\043[default]\\n' || printf '\\043[bg=colour235,fg=colour220,bold] Ａ \\043[default]\\n') #[fg=colour220]#($HOME/.local/bin/tmux-status-right)#[default]"

# Hide window list (no 0:bash)
set -g window-status-format ""
set -g window-status-current-format ""

# Mouse & vi copy mode
set -g mouse on
setw -g mode-keys vi
EOF

# ローカル kmscon ログイン時のみ tmux を自動起動 (SSH では起動しない)
cat << 'EOF' >> ~/.profile

# Auto-start tmux on local kmscon login (Mozc runs inside tmux only)
if [ -z "$TMUX" ] && [ -z "$SSH_CONNECTION" ] && [ -z "$SSH_TTY" ] && [ -t 0 ]; then
    tmux new-session -A -s main
fi
EOF
```

### Step 7. 起動と動作確認

```bash
# いますぐ kmscon を起動する場合 (または sudo reboot)
sudo systemctl start kmsconvt@tty1.service
```

ログインして `tmux` が立ち上がったら、以下で 256 色表示と Sixel 画像表示を確認できます：

```bash
# 256色テスト
bash -c 'for i in {0..255}; do printf "\x1b[48;5;%dm%3d\x1b[0m " "$i"; (((i+1)%16==0)) && echo; done'

# Sixel カラーバーテスト (赤・緑・青の横帯が出れば OK)
printf '\033P0;1q"1;1;240;72#1;2;100;0;0!240~-!240~-!240~-!240~-#2;2;0;100;0!240~-!240~-!240~-!240~-#3;2;0;0;100!240~-!240~-!240~-!240~\033\\\n'
```

---

## 補足・カスタマイズ

- **自動 OFF 秒数の変更**: 環境変数 `TMUX_UIM_IDLE_TIMEOUT`（既定 `5` 秒）で変更できます。
- **起動オプションを変更する場合の注意点**: Pomera は `--no-drm`（32bpp `fbdev`）で安定動作します。内蔵ディスプレイは Platform バスデバイスのため、`--gpus=primary` は付けないでください（付けると画面が真っ暗になります）。
