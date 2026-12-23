## tmux で楽したい

### tmux のマウスメニューを便利にしたい

#### .tmux.conf

```config
# 目的と機能: tmux Nerd Font対応およびモダンUI化設定 (Pill/カプセル型・即時決定誤爆防止策)
# 履歴: 25 2026-12-15 ssh_cli.py の表層セッション(prefix は C-\)が C-z を横取りし、内側の tmux に届かない不具合を修正
#       24 2026-12-15 Prefix を押した直後に赤、以後0.5秒間隔で点滅するよう変更(tmux-prefix-blink.bash)
#       23 2026-12-14 全メニューに -O を付け、マウスを動かしただけでメニューが閉じないようにした
#       22 2026-12-14 メニューをマウスボタンを離したとき(MouseUp)に開くよう変更。押したままドラッグせずクリックで選べる
#       21 2026-12-14 ステータス右の日付をクリックすると祝日入りカレンダー(tmux-calendar.py)を tmux メニューで表示
#       20 2026-12-03 Ctrl-Z 連打時の suspend-client を抑止し Prefix 待機状態を維持するよう変更
#       19 2026-11-28 コピーモード右クリックメニューを「Copy to host (OSC52)」と「Copy to Windows (clip.exe)」の2択に分割(wt.exeのOSC 52固まり対策)
#       18 2026-11-23 「Paste from Windows」を tmux-winpaste.bash に分離。ssh経由時は ssh_cli.py のクリップボードブリッジから取得
#       17 2026-11-23 ssh先でもコピーできるよう「Copy to Windows」をOSC 52化。「Paste from Windows」はssh経由時に案内表示・末尾改行を付けない。terminal-features/overridesを添字指定にして再読込時の重複と上書き消失を解消
#       16 2026-11-19 OSC 52クリップボード連携(set-clipboard, terminal-features/overrides)を追加
#       15 2026-11-04 Meta+! (M-!) によるウィンドウ生成および不要なデフォルト!の割り当てを解除
#       14 2026-02-22 range機能と MouseDown1Status を用いて session領域のみ左クリックを有効化
################################

# Prefix は C-z。押した瞬間に点滅を開始するため、prefix オプションではなく root のキー割り当てで実現する
# (prefix オプションのキーにはコマンドを付けられない)
# root の割り当ては全セッションに効くので、prefix を個別に設定したセッションでは C-z を横取りせず中へ流す。
# ssh_cli.py は表層セッションの prefix を C-\ (旧版は None)にして、内側の tmux に C-z を渡している。
# 通常のセッションと区別するため、全体の既定値は、実際には押されないキー User999 にしておく
set -g prefix User999
set -g @prefix_gen 0
set -g @prefix_blink 0
bind-key -n C-z if -F '#{!=:#{prefix},User999}' { send-keys C-z } {
  set -g @prefix_blink 0
  set -gF @prefix_gen '#{e|+:#{@prefix_gen},1}'
  switch-client -T prefix
  refresh-client -S
  run-shell -b 'bash ~/myworks/rcs/tmux-prefix-blink.bash "#{client_name}" "#{@prefix_gen}"'
}

# Ctrl-Z 連打時の suspend-client を抑止し、Prefix 待機状態を維持する (点滅は赤からやり直し)
bind-key C-z {
  set -g @prefix_blink 0
  set -gF @prefix_gen '#{e|+:#{@prefix_gen},1}'
  switch-client -T prefix
  refresh-client -S
  run-shell -b 'bash ~/myworks/rcs/tmux-prefix-blink.bash "#{client_name}" "#{@prefix_gen}"'
}

# prefix オプションは使っていないので、C-z をペインへ送る Prefix C-b は明示的に割り当てる
bind-key C-b send-keys C-z

# ssh_cli.py の表層セッションで C-\ を2回押すと、C-\ を中へ送る
bind-key 'C-\' send-prefix

# Meta+! によるウィンドウ立ち上げや誤爆の無効化
unbind-key -n M-!
unbind-key !

# 画像などのエスケープシーケンスを親ターミナルに透過する
# DCS passthrough（エスケープシーケンスの通過）を有効化
set -g allow-passthrough on
set-option -g allow-passthrough on

# 端末情報環境変数を更新対象に追加
set -ga update-environment TERM
set -ga update-environment TERM_PROGRAM

# Windows Terminal等のSixel対応 + OSC 52 クリップボード連携 (親ターミナル/ssh元へのコピー同期)
# -a で追記すると source-file のたびに重複するため、添字を固定して設定する
set -s set-clipboard on
set -s terminal-features[10] '*:sixel:clipboard'

# ウィンドウサイズ計算を接続クライアント最大に同期
setw -g aggressive-resize on
set -g window-size latest

# # ターミナル識別用の環境変数を引き継ぐ
# set -ga update-environment TERM
# set -ga update-environment TERM_PROGRAM

setw -g mode-keys vi # コピーモードのキー操作をvi互換にする
bind -T copy-mode-vi v send -X begin-selection # コピーモードで v を押すと選択開始（Vimの v 挙動）
bind -T copy-mode-vi y send -X copy-selection-and-cancel # ついでに y でヤンク（コピー）も設定しておくと便利
# bind -T copy-mode-vi C-v send -X rectangle-toggle # 矩形選択も C-v でできるようにするならこれ

# プレフィックスキー（モードキー）後に Ctrl+n で下ペインへ移動、Ctrl+p で上ペインへ移動
bind-key -r h select-pane -L
bind-key -r j select-pane -D
bind-key -r k select-pane -U
bind-key -r l select-pane -R

bind % split-window -h -c '#{pane_current_path}'
bind \" split-window -v -c '#{pane_current_path}'

# ==============================================================================
# 🌟 Color Pallet
# ==============================================================================

#set-option -g default-terminal screen-256color
set -s terminal-overrides[0] 'xterm:colors=256'

set -g @status_fg "#11111b" # default
set -g @status_bg "#000000" # default
set -g @tmux_menu "#89b4fa"
set -g @tmux_menu_cmd_a "#f38ba8"
set -g @tmux_menu_cmd_b "#89f3a6"
set -g @window_inactive "#89b4fa"
set -g @window_active_bg "#8bf3a8"
set -g @unselectable_bg "#cecece"
set -g @window_bell_fg "#000000" # 警告用の赤系
set -g @window_bell_bg "#f38ba8" # 警告用の赤系
set -g @window_active_ico " "
set -g @window_inactive_ico " "

# ==============================================================================
# 🌟 Status Bar Appearance (Nerd Font & Pill Shape)
# ==============================================================================
set-option -g status-position bottom
# set -g window-style 'fg=colour240,bg=black'
set -g window-style 'fg=colour240,bg=default'
# set -g window-active-style 'fg=white,bg=black'
set -g window-active-style 'fg=white,bg=default'
set-option -g status-style bg=default,fg=white
set-option -g status-justify left

# ~/.tmux.conf に追記する内容

setw -g window-status-bell-style "fg=#{@status_bg},blink"
set -g bell-action other
set -g visual-bell off

# 左側 (Session & Host & Prefix Indicator)
set -g status-interval 1
# Prefix 待機中の色。@prefix_blink は tmux-prefix-blink.bash が 0.5 秒ごとに切り替える (0=赤, 1=緑)
set -g @tmux_menu_cmd "#{?@prefix_blink,#{@tmux_menu_cmd_b},#{@tmux_menu_cmd_a}}"
set-option -g status-left-length 80 # 最大表示文字数の上限
set -g @status-left-part-menu "#[fg=#{@tmux_menu}]#[bg=default]#[fg=#{@status_fg},bg=#{@tmux_menu}] 󰍜 #S#[fg=#{@tmux_menu}]#[bg=#{@unselectable_bg}]"
set -g @status-left-part-menu-active "#[fg=#{E:@tmux_menu_cmd}]#[bg=default]#[fg=#{@status_fg}]#[bg=#{E:@tmux_menu_cmd}]#[bold]  #S#[fg=#{@status_bg}]#[bg=#{E:@tmux_menu_cmd}]#[bold]#[fg=#{@status_fg}]#[bold] CMD #[fg=#{E:@tmux_menu_cmd}]#[bg=#{@unselectable_bg}]#[nobold]"
set-option -g status-left "#[range=user|session_menu]#{?client_prefix,#{E:@status-left-part-menu-active},#{E:@status-left-part-menu}}#[norange]#[bg=#{@unselectable_bg},fg=#{@status_fg}] #H#[fg=#{@unselectable_bg},bg=default]"

# 右側 (IME + Time) - 独立したカプセル
set-option -g status-right-length 100
set-option -g status-right "#[fg=#{@unselectable_bg},bg=default]#[fg=#{@status_fg},bg=#{@unselectable_bg}]#[range=user|calendar]󱛡 %m/%d %H:%M #[norange]#[fg=#{@unselectable_bg},bg=default]"

# ウィンドウ一覧用
## 隙間（セパレータ）無し
set-window-option -g window-status-separator ""
# ウィンドウ一覧用
## ウィンドウ一覧 (アクティブ)
# set-window-option -g window-status-current-format "#[fg=black,bg=default#{@window_active_bg}  ]#[fg=#{@status_fg},bg=#{@window_active_bg},bold] #{@window_active_ico}#I:#{=/10/󰇘/;b:pane_current_path}:#W#[fg=#{@window_active_bg},bg=#{@status_bg}  ]"
set-window-option -g window-status-current-format "#[fg=#{@window_active_bg},bg=default]#[fg=#{@status_fg},bg=#{@window_active_bg},bold]#{@window_active_ico}#I:#{=/10/󰇘/;b:pane_current_path}:#W#[fg=#{@window_active_bg},bg=default]"
## ウィンドウ一覧 (非アクティブ)
# set-window-option -g window-status-format "#{?window_bell_flag,#[fg=black]#[bg=#{@window_bell_bg}]#[blink]#[fg=#{@window_bell_fg}]#[bg=#{@window_bell_bg}]#[blink] #{@window_inactive_ico}#I:#{=/10/󰇘/;b:pane_current_path}:#W#[fg=#{@window_bell_bg}]#[bg=#{@status_bg}]#[noblink],#[fg=black]#[bg=#{@window_inactive}]#[fg=black]#[bg=#{@window_inactive}]  #I:#{=/10/󰇘/;b:pane_current_path}:#W#[fg=#{@window_inactive}]#[bg=#{@status_bg}]}"
set-window-option -g window-status-format "#{?window_bell_flag,#[fg=black]#[bg=#{@window_bell_bg}]#[blink]#[fg=#{@window_bell_fg}]#[bg=#{@window_bell_bg}]#[blink]#{@window_inactive_ico}#I:#{=/10/󰇘/;b:pane_current_path}:#W#[fg=#{@window_bell_bg}]#[bg=#{@status_bg}]#[noblink],#[fg=#{@window_inactive}]#[bg=default]#[fg=black]#[bg=#{@window_inactive}]  #I:#{=/10/󰇘/;b:pane_current_path}:#W#[fg=#{@window_inactive}]#[bg=default]}"

# ==============================================================================
# 🖱️ Mouse Context Menu with Quick Keys
# ==============================================================================

# マウス有効化
set -g mouse on

# --- 1. 通常時の右クリックメニュー (Root Context) ---
# 押した瞬間ではなく離したときに開く(押したままドラッグして選ぶ必要をなくし、開いた後にクリックで選ぶ)
unbind-key -n MouseDown3Pane
bind-key -n MouseUp3Pane display-menu -O -x M -y M -T " 󰍽 Context Menu " \
  "󰌑 Enter"                            n  "send-keys Enter" \
  "󰼨 Ctrl-P"                           ^  "send-keys C-p" \
  "󰼧 Ctrl-N"                           v  "send-keys C-n" \
  "󱊷 Escape"                           e  "send-keys Escape" \
  "󰅙 Ctrl-C"                           C  "send-keys C-c" \
  "󰍜 More Keys >"                      k  "display-menu -O -x M -y M -T \" 󰌌 Soft Keyboard \" \
    \"󰌒 Tab\" t \"send-keys Tab\" \
    \"󰌍 Backspace\" b \"send-keys BSpace\" \
    \"󰆴 Delete\" x \"send-keys DC\" \
    \"\" \
    \"󰁝 Up\" k \"send-keys Up\" \
    \"󰁅 Down\" j \"send-keys Down\" \
    \"󰁍 Left\" h \"send-keys Left\" \
    \"󰁔 Right\" l \"send-keys Right\" \
    \"\" \
    \"󰞂 PageUp\" u \"send-keys PageUp\" \
    \"󰞃 PageDown\" d \"send-keys PageDown\" \
    \"󰜰 Home\" ^ \"send-keys Home\" \
    \"󰜱 End\" $ \"send-keys End\" \
    \"\" \
    \"󰘖 F-Keys...\" f \"display-menu -O -x M -y M -T \\\" 󰘖 Function Keys \\\" \\\"F1\\\" \\\"\\\" \\\"send-keys F1\\\" \\\"F5\\\" \\\"\\\" \\\"send-keys F5\\\" \\\"F12\\\" \\\"\\\" \\\"send-keys F12\\\"\"" \
  "" \
  "󰅍 Paste [#{=20:buffer_sample}...]" p  paste-buffer \
  "󰖳 Paste from Windows"               P  "run-shell 'bash ~/myworks/rcs/tmux-winpaste.bash #{client_pid} #{pane_id}'" \
  "" \
  "󰚩 Toggle Gemini CLI"                y  "send-keys C-y" \
  "" \
  "󰉋 yazi 起動"                        z  "if-shell -F '#{m:*sh,#{pane_current_command}}' 'send-keys yazi Enter' 'display-popup -E -w 90% -h 90% -d \"#{pane_current_path}\" yazi'" \
  "󰅖 yazi 終了"                        Z  "if-shell -F '#{==:#{pane_current_command},yazi}' 'send-keys Escape ; run-shell -d 0.3 \"\" ; send-keys Escape ; run-shell -d 0.3 \"\" ; send-keys q' 'display-message \"このペインで yazi は動いていない\"'" \
  "" \
  "󰆏 Copy Mode"                        c  copy-mode \
  "" \
  "󰤻 Split Pane (↑Horz)"                "-" "split-window -vb -c '#{pane_current_path}'" \
  "󰤼 Split Pane (󰁍Vert)"                "|" "split-window -hfb -c '#{pane_current_path}'" \
  "󰤼 Split Pane (Vert󰁔)"                "|" "split-window -hf -c '#{pane_current_path}'" \
  "" \
  "󰗽 Logout Window shell"              d  "send-keys C-d" \

# --- 2. コピーモード（選択中）の右クリックメニュー ---
unbind-key -T copy-mode-vi MouseDown3Pane
bind-key -T copy-mode-vi MouseUp3Pane display-menu -O -x M -y M -T " 󰆏 Copy Mode " \
  "󰆏 Copy"              y  "send-keys -X copy-selection-and-cancel" \
  "󰖳 Copy to host (OSC52)"       Y  "send-keys -X copy-pipe-and-cancel \"tmux load-buffer -w -b osc52 -\"" \
  "󰖳 Copy to Windows (clip.exe)" W  "send-keys -X copy-pipe-and-cancel \"iconv -c -f utf-8 -t utf-16le | /mnt/c/Windows/System32/clip.exe\"" \
  "󰃢 Clear"             c  "send-keys -X clear-selection" \
  "" \
  "󰅙 Cancel"            q  "send-keys -X cancel" \

unbind-key -T copy-mode MouseDown3Pane
bind-key -T copy-mode MouseUp3Pane display-menu -O -x M -y M -T " 󰆏 Copy Mode " \
  "󰆏 Copy"              y  "send-keys -X copy-selection-and-cancel" \
  "󰖳 Copy to host (OSC52)"       Y  "send-keys -X copy-pipe-and-cancel \"tmux load-buffer -w -b osc52 -\"" \
  "󰖳 Copy to Windows (clip.exe)" W  "send-keys -X copy-pipe-and-cancel \"iconv -c -f utf-8 -t utf-16le | /mnt/c/Windows/System32/clip.exe\"" \
  "󰃢 Clear"             c  "send-keys -X clear-selection" \
  "" \
  "󰅙 Cancel"            q  "send-keys -X cancel" \

# --- 3. ドラッグ終了時の自動コピー無効化 ---
unbind-key -T copy-mode-vi MouseDragEnd1Pane
unbind-key -T copy-mode    MouseDragEnd1Pane

# --- 4. ステータスバーの右クリックメニュー (完全廃止) ---
unbind-key -n MouseDown3Status

# --- 5. ステータスバー左端 (Session Name領域) の左クリックメニュー ---
# ホスト名など、range外の左端をクリックした場合は何もしない
unbind-key -n MouseDown1StatusLeft

# range部分(session_menu/calendar)またはウィンドウタブをクリックした場合の処理
# 条件: クリックされた範囲が 'session_menu' ならメニューを展開、'calendar' ならカレンダーを tmux メニューで表示。それ以外(ウィンドウなど)なら標準のタブ切り替えを行う
# メニューはボタンを離したとき(MouseUp1Status)に開く。押したとき(MouseDown1Status)はウィンドウのタブ切り替えだけ
bind-key -n MouseDown1Status if -F '#{||:#{==:#{mouse_status_range},session_menu},#{==:#{mouse_status_range},calendar}}' \
  '' \
  'select-window -t ='
bind-key -n MouseUp1Status if -F '#{==:#{mouse_status_range},session_menu}' \
  'display-menu -O -T "#[align=centre] #{session_name} " -t = -x M -y W \
    " New Window"     w new-window \
    "" \
    "󰗽 Detach TMUX"    d detach-client' \
  { if -F '#{==:#{mouse_status_range},calendar}' \
      { run-shell -b 'python3 ~/myworks/rcs/tmux-calendar.py --menu "#{client_name}"' } \
      { } }
```

```bash:tmux-winpaste.bash
#!/bin/bash
# 目的: tmuxの「Paste from Windows」本体。操作しているクライアントの手元Windowsクリップボードを貼り付ける
#       - ssh経由: ssh_cli.py のクリップボードブリッジ(@clip_sock のUnixソケット)から取得
#       - ローカル(WSL): このホストの powershell.exe で Get-Clipboard
# 使い方: tmux-winpaste.bash <client_pid> <pane_id>   (.tmux.conf の run-shell から呼ぶ)
# 履歴: 1 2026-11-23 初版

set -o pipefail

client_pid="$1"
pane_id="$2"
buf="win_tmp"
ps_exe="/mnt/c/Windows/System32/WindowsPowerShell/v1.0/powershell.exe"

fail() {
    tmux display-message "Paste from Windows: $1"
    exit 1
}

# クライアントがssh経由かどうか(tmuxクライアントプロセスの環境変数で判定)
is_ssh=0
if [ -n "$client_pid" ] && grep -qz '^SSH_CONNECTION=' "/proc/$client_pid/environ" 2>/dev/null; then
    is_ssh=1
fi

if [ "$is_ssh" = 1 ]; then
    sock="$(tmux show-options -sv @clip_sock 2>/dev/null)"
    [ -n "$sock" ] || fail "クリップボードブリッジ未設定(ssh_cli.py で接続していない?)"
    [ -S "$sock" ] || fail "ブリッジのソケットが無い: $sock"
    curl -sSf --max-time 15 --unix-socket "$sock" http://clip/clip | tmux load-buffer -b "$buf" - \
        || fail "ブリッジから取得できない(切断済み?): $sock"
else
    [ -x "$ps_exe" ] || fail "powershell.exe が無い(WSLではない?)"
    "$ps_exe" -NoProfile -Command \
        '[Console]::OutputEncoding = [System.Text.Encoding]::UTF8; [Console]::Out.Write((Get-Clipboard -Raw))' \
        | tr -d '\r' | tmux load-buffer -b "$buf" - \
        || fail "Get-Clipboard に失敗"
fi

tmux paste-buffer -p -d -b "$buf" ${pane_id:+-t "$pane_id"}
```

```python:tmux-calendar.py
#!/usr/bin/env python3
# 目的: tmux のステータスバーの日付をクリックしたときに出す、コンパクトな月カレンダー(tmux メニュー)
#       - 日曜始まり。土曜は青、日曜と日本の祝日は赤(赤が優先)。今日は反転表示
#       - 祝日は外部モジュールなしで法律の規則から計算する(振替休日・国民の休日も含む)
#       - メニューのキー h: 前月  l: 翌月  k: 前年  j: 翌年  t: 今月  q/Esc: 閉じる
# 使い方: tmux-calendar.py --menu <client_name> [YYYY MM]   (.tmux.conf の run-shell から呼ぶ)
#         tmux-calendar.py [YYYY MM]                        (端末に表示。確認用)
# 履歴: 8 2026-12-23 tmux 3.0a 対応 (3.2未満では -O を外し -x R を使うようバージョン判定を追加)
#       7 2026-12-15 5週で終わる1月の空行に「1」が並ぶ不具合を修正
#       6 2026-12-14 必ず6週表示(足りない週は空行)
#       5 2026-12-14 必ず5週表示(6週目は1週目の空きに回す)。-O でマウス移動で閉じないように
#       4 2026-12-14 メニューの並びを 祝日説明→カレンダー の順に変更
#       3 2026-12-14 メニューの右端を日付カプセルの右端にそろえる
#       2 2026-12-14 display-popup から display-menu(tmux メニュー)に変更
#       1 2026-12-14 初版

import calendar
import datetime as dt
import os
import re
import shlex
import subprocess
import sys

# 端末用(ANSI)と tmux メニュー用(#[...])の色
ANSI = dict(red="\x1b[91m", blue="\x1b[94m", dim="\x1b[2m", rev="\x1b[7m", rst="\x1b[0m")
TMUX = dict(red="#[fg=red]", blue="#[fg=blue]", dim="", rev="#[reverse]", rst="#[fg=default,noreverse]")


def nth_monday(y, m, n):
    first = dt.date(y, m, 1)
    return first + dt.timedelta(days=(7 - first.weekday()) % 7 + 7 * (n - 1))


def equinox(y, base):
    # 1980〜2099年で使える近似式
    return int(base + 0.242194 * (y - 1980) - (y - 1980) // 4)


def base_holidays(y):
    """振替休日・国民の休日を除く祝日 {date: 名前}"""
    d = dt.date
    h = {d(y, 1, 1): "元日"}
    h[nth_monday(y, 1, 2) if y >= 2000 else d(y, 1, 15)] = "成人の日"
    h[d(y, 2, 11)] = "建国記念の日"
    if y >= 2020:
        h[d(y, 2, 23)] = "天皇誕生日"
    h[d(y, 3, equinox(y, 20.8431))] = "春分の日"
    h[d(y, 4, 29)] = "昭和の日" if y >= 2007 else "みどりの日"
    h[d(y, 5, 3)] = "憲法記念日"
    if y >= 2007:
        h[d(y, 5, 4)] = "みどりの日"
    h[d(y, 5, 5)] = "こどもの日"
    # 海の日・山の日・スポーツの日は東京五輪の年に移動した
    umi = {2020: d(2020, 7, 23), 2021: d(2021, 7, 22)}
    yama = {2020: d(2020, 8, 10), 2021: d(2021, 8, 8)}
    sports = {2020: d(2020, 7, 24), 2021: d(2021, 7, 23)}
    if y >= 2003:
        h[umi.get(y, nth_monday(y, 7, 3))] = "海の日"
    if y >= 2016:
        h[yama.get(y, d(y, 8, 11))] = "山の日"
    h[nth_monday(y, 9, 3) if y >= 2003 else d(y, 9, 15)] = "敬老の日"
    h[d(y, 9, equinox(y, 23.2488))] = "秋分の日"
    h[sports.get(y, nth_monday(y, 10, 2) if y >= 2000 else d(y, 10, 10))] = (
        "スポーツの日" if y >= 2020 else "体育の日")
    h[d(y, 11, 3)] = "文化の日"
    h[d(y, 11, 23)] = "勤労感謝の日"
    if 1989 <= y <= 2018:
        h[d(y, 12, 23)] = "天皇誕生日"
    if y == 2019:
        h[d(2019, 5, 1)] = "即位の日"
        h[d(2019, 10, 22)] = "即位礼正殿の儀"
    return h


def holidays(y):
    h = base_holidays(y)
    one = dt.timedelta(days=1)
    # 国民の休日: 前日と翌日が祝日に挟まれた平日
    for day in sorted(h):
        mid = day + one
        if mid not in h and mid + one in h and mid.weekday() != 6:
            h[mid] = "国民の休日"
    # 振替休日: 日曜の祝日のあと、最初の祝日でない日
    for day in sorted(h):
        if day.weekday() == 6 and h[day] != "振替休日":
            sub = day + one
            while sub in h:
                sub += one
            h[sub] = "振替休日"
    return h


def render(y, m, today, c):
    """週の行のリストと、その月の祝日の行のリストを返す"""
    hol = {k: v for k, v in holidays(y).items() if k.month == m}
    weeks = [c["red"] + " 日" + c["rst"] + " 月 火 水 木 金" + c["blue"] + " 土" + c["rst"]]
    rows = calendar.Calendar(firstweekday=6).monthdatescalendar(y, m)  # 日曜始まり
    # 月によって高さが変わらないよう、足りない週は空行で埋めて必ず6週で表示する
    while len(rows) < 6:
        rows.append([None] * 7)
    for week in rows:
        line = ""
        for i, day in enumerate(week):
            if day is None or day.month != m:
                line += "   "
                continue
            color = c["red"] if (i == 0 or day in hol) else c["blue"] if i == 6 else ""
            cell = f"{day.day:2d}"
            if day == today:
                cell = c["rev"] + cell
            line += " " + color + cell + c["rst"]
        weeks.append(line)
    names = [f"{c['red']}{day.day:3d}{c['rst']} {c['dim']}{name}{c['rst']}" for day, name in sorted(hol.items())]
    return weeks, names


# 日付カプセルのすぐ上: 右端の丸い端(1桁)を除いた位置にメニューの右端をそろえ、ステータス行の真上に出す (tmux 3.2+)
X_POS = "#{e|-:#{e|-:#{client_width},#{popup_width}},1}"


def tmux_version():
    """tmux のバージョンを (major, minor) で返す (取得失敗時は (0, 0))"""
    try:
        out = subprocess.check_output(["tmux", "-V"], text=True, stderr=subprocess.DEVNULL)
        m = re.search(r"(\d+)\.(\d+)", out)
        return (int(m.group(1)), int(m.group(2))) if m else (0, 0)
    except OSError:
        return (0, 0)


def shift(y, m, months):
    n = y * 12 + (m - 1) + months
    return n // 12, n % 12 + 1


def show_menu(client, y, m, today):
    weeks, names = render(y, m, today, TMUX)
    me = shlex.quote(os.path.abspath(__file__))

    def go(yy, mm):
        return f"run-shell -b \"python3 {me} --menu {shlex.quote(client)} {yy} {mm}\""

    items = []
    if names:
        for line in names:
            items += ["-" + line, "", ""]  # 先頭の - で選択不可(薄く表示)
        items += [""]
    for line in weeks:
        items += [line, "", ""]  # 選んでも何もしない行
    items += [""]
    items += ["‹ 前月", "h", go(*shift(y, m, -1)), "› 翌月", "l", go(*shift(y, m, 1)),
              "« 前年", "k", go(y - 1, m), "» 翌年", "j", go(y + 1, m)]
    if (y, m) != (today.year, today.month):
        items += ["󰃭 今月", "t", go(today.year, today.month)]
    cmd = ["tmux", "display-menu"]
    if tmux_version() >= (3, 2):
        cmd += ["-O", "-x", X_POS]
    else:
        cmd += ["-x", "R"]
    cmd += ["-c", client, "-T", f"#[align=centre] 󱛡 {y}年{m}月 ", "-y", "S", "--", *items]
    subprocess.run(cmd, check=False)


def main():
    today = dt.date.today()
    args = sys.argv[1:]
    client = None
    if args[:1] == ["--menu"]:
        client, args = args[1], args[2:]
    y, m = (int(args[0]), int(args[1])) if len(args) >= 2 else (today.year, today.month)
    if client:
        show_menu(client, y, m, today)
    else:
        weeks, names = render(y, m, today, ANSI)
        print(f"{y}年{m}月".center(18))
        print("\n".join(weeks + names))


if __name__ == "__main__":
    main()
```

```bash:tmux-prefix-blink.bash
#!/bin/bash
# 目的: tmux の Prefix 待機中、ステータス左端の色を 0.5 秒間隔で切り替える
#       (status-interval は最短1秒なので、refresh-client -S で自前で再描画する)
# 使い方: tmux-prefix-blink.bash <client_name> <世代番号>   (.tmux.conf の run-shell -b から呼ぶ)
#       Prefix 待機が終わるか、Prefix が押し直されて世代番号が変わったら終了する
# 履歴: 1 2026-12-15 初版

client="$1"
gen="$2"
phase=0

while sleep 0.5; do
  tmux list-clients -F '#{client_name} #{client_prefix} #{@prefix_gen}' 2>/dev/null \
    | grep -qxF "$client 1 $gen" || exit 0
  phase=$(( 1 - phase ))
  tmux set -g @prefix_blink "$phase" \; refresh-client -S -t "$client" 2>/dev/null || exit 0
done
```

##### Windows Terminal 側の設定

[./windowsterminal_settings.png](./windowsterminal_settings.png)

#### .tmux.conf.30a (tmux 3.0a 専用)

tmux 3.0a では 3.1〜3.4 以降で追加されたオプション・構文がエラーになるため、以下を 3.0a 互換へ書き換えた専用版。

- `allow-passthrough` (3.3+) を削除（3.0a は既定で DCS passthrough 有効）
- `terminal-features` (3.2+) を `terminal-overrides[10] '*:Ms=\E]52;c;%p2%s\007'` に変更（OSC 52 のみ対応、ネイティブ Sixel および `tmux-cellsync.bash` は除外）
- `window-status-bell-style` に `-F` を付けて読み込み時展開に変更（スタイル内フォーマット評価は 3.2+）
- Prefix 点滅の世代管理から `#{e|+:...}` (3.1+) を外し、`run-shell -b` 側の PID (`$$`) を `@prefix_gen` に設定
- `display-menu -O` (3.2+) の `-O` を除去、`display-popup` (3.1+) を `new-window` に、`run-shell -d` (3.1+) を `run-shell "sleep 0.3"` に代替
- `#[range=user|...]` / `#{mouse_status_range}` (3.4+) を外し、`MouseUp1StatusLeft` / `MouseUp1StatusRight` に変更
  - `tmux-calendar.py` 側もバージョン判定を追加し、tmux 3.2 未満では `-O` を外して `-x R` を使うよう 3.0a 対応済み

```config
# 目的と機能: tmux 3.0a 専用設定 (Nerd Font対応・モダンUI化・Pill/カプセル型)
#             .tmux.conf (tmux 3.6向け) をベースに、3.1〜3.4以降で追加された構文・オプションを
#             tmux 3.0a 互換へ書き換えたもの
# 履歴: 1 2026-12-23 .tmux.conf(履歴26)から tmux 3.0a 専用版を作成
################################

# Prefix は C-z。押した瞬間に点滅を開始するため、prefix オプションではなく root のキー割り当てで実現する
# (prefix オプションのキーにはコマンドを付けられない)
# root の割り当ては全セッションに効くので、prefix を個別に設定したセッションでは C-z を横取りせず中へ流す。
# ssh_cli.py は表層セッションの prefix を C-\ (旧版は None)にして、内側の tmux に C-z を渡している。
# 通常のセッションと区別するため、全体の既定値は、実際には押されないキー User999 にしておく
# (3.0a は算術フォーマット #{e|+:...} 未対応のため、世代番号は run-shell 側の PID で更新する)
set -g prefix User999
set -g @prefix_gen 0
set -g @prefix_blink 0
bind-key -n C-z if -F '#{!=:#{prefix},User999}' { send-keys C-z } {
  set -g @prefix_blink 0
  switch-client -T prefix
  refresh-client -S
  run-shell -b 'g=$$; tmux set -g @prefix_gen "$g"; exec bash ~/myworks/rcs/tmux-prefix-blink.bash "#{client_name}" "$g"'
}

# Ctrl-Z 連打時の suspend-client を抑止し、Prefix 待機状態を維持する (点滅は赤からやり直し)
bind-key C-z {
  set -g @prefix_blink 0
  switch-client -T prefix
  refresh-client -S
  run-shell -b 'g=$$; tmux set -g @prefix_gen "$g"; exec bash ~/myworks/rcs/tmux-prefix-blink.bash "#{client_name}" "$g"'
}

# prefix オプションは使っていないので、C-z をペインへ送る Prefix C-b は明示的に割り当てる
bind-key C-b send-keys C-z

# ssh_cli.py の表層セッションで C-\ を2回押すと、C-\ を中へ送る
bind-key 'C-\' send-prefix

# Meta+! によるウィンドウ立ち上げや誤爆の無効化
unbind-key -n M-!
unbind-key !

# DCS passthrough は tmux 3.0a ではオプション無しで既定有効 (allow-passthrough は 3.3 以降)

# 端末情報環境変数を更新対象に追加
set -ga update-environment TERM
set -ga update-environment TERM_PROGRAM

# OSC 52 クリップボード連携 (親ターミナル/ssh元へのコピー同期)
# 3.0a には terminal-features (3.2+) とネイティブ Sixel (3.4+) が無いため、terminal-overrides で Ms のみ指定する
# -a で追記すると source-file のたびに重複するため、添字を固定して設定する
set -s set-clipboard on
set -s terminal-overrides[10] '*:Ms=\E]52;c;%p2%s\007'

# ウィンドウサイズ計算を接続クライアント最大に同期
setw -g aggressive-resize on
set -g window-size latest

# (3.0a にはネイティブ Sixel が無いため tmux-cellsync.bash フックは不要)

setw -g mode-keys vi # コピーモードのキー操作をvi互換にする
bind -T copy-mode-vi v send -X begin-selection # コピーモードで v を押すと選択開始（Vimの v 挙動）
bind -T copy-mode-vi y send -X copy-selection-and-cancel # ついでに y でヤンク（コピー）も設定しておくと便利
# bind -T copy-mode-vi C-v send -X rectangle-toggle # 矩形選択も C-v でできるようにするならこれ

# プレフィックスキー（モードキー）後に vim 風にペイン移動
bind-key -r h select-pane -L
bind-key -r j select-pane -D
bind-key -r k select-pane -U
bind-key -r l select-pane -R

bind % split-window -h -c '#{pane_current_path}'
bind \" split-window -v -c '#{pane_current_path}'

# ==============================================================================
# 🌟 Color Pallet
# ==============================================================================

#set-option -g default-terminal screen-256color
set -s terminal-overrides[0] 'xterm:colors=256'

set -g @status_fg "#11111b" # default
set -g @status_bg "#000000" # default
set -g @tmux_menu "#89b4fa"
set -g @tmux_menu_cmd_a "#f38ba8"
set -g @tmux_menu_cmd_b "#89f3a6"
set -g @window_inactive "#89b4fa"
set -g @window_active_bg "#8bf3a8"
set -g @unselectable_bg "#cecece"
set -g @window_bell_fg "#000000" # 警告用の赤系
set -g @window_bell_bg "#f38ba8" # 警告用の赤系
set -g @window_active_ico " "
set -g @window_inactive_ico " "

# ==============================================================================
# 🌟 Status Bar Appearance (Nerd Font & Pill Shape)
# ==============================================================================
set-option -g status-position bottom
# set -g window-style 'fg=colour240,bg=black'
set -g window-style 'fg=colour240,bg=default'
# set -g window-active-style 'fg=white,bg=black'
set -g window-active-style 'fg=white,bg=default'
set-option -g status-style bg=default,fg=white
set-option -g status-justify left

# 3.0a はスタイルオプション内でのフォーマット展開に非対応のため -F で読み込み時に展開する
setw -gF window-status-bell-style "fg=#{@status_bg},blink"
set -g bell-action other
set -g visual-bell off

# 左側 (Session & Host & Prefix Indicator)
# 3.0a は #[range=user|...] 未対応のため除去し、MouseUp1StatusLeft でメニューを開く
set -g status-interval 1
# Prefix 待機中の色。@prefix_blink は tmux-prefix-blink.bash が 0.5 秒ごとに切り替える (0=赤, 1=緑)
set -g @tmux_menu_cmd "#{?@prefix_blink,#{@tmux_menu_cmd_b},#{@tmux_menu_cmd_a}}"
set-option -g status-left-length 80 # 最大表示文字数の上限
set -g @status-left-part-menu "#[fg=#{@tmux_menu}]#[bg=default]#[fg=#{@status_fg},bg=#{@tmux_menu}] 󰍜 #S#[fg=#{@tmux_menu}]#[bg=#{@unselectable_bg}]"
set -g @status-left-part-menu-active "#[fg=#{E:@tmux_menu_cmd}]#[bg=default]#[fg=#{@status_fg}]#[bg=#{E:@tmux_menu_cmd}]#[bold]  #S#[fg=#{@status_bg}]#[bg=#{E:@tmux_menu_cmd}]#[bold]#[fg=#{@status_fg}]#[bold] CMD #[fg=#{E:@tmux_menu_cmd}]#[bg=#{@unselectable_bg}]#[nobold]"
set-option -g status-left "#{?client_prefix,#{E:@status-left-part-menu-active},#{E:@status-left-part-menu}}#[bg=#{@unselectable_bg},fg=#{@status_fg}] #H#[fg=#{@unselectable_bg},bg=default]"

# 右側 (Time) - 独立したカプセル (MouseUp1StatusRight でカレンダーを開く)
set-option -g status-right-length 100
set-option -g status-right "#[fg=#{@unselectable_bg},bg=default]#[fg=#{@status_fg},bg=#{@unselectable_bg}]󱛡 %m/%d %H:%M #[fg=#{@unselectable_bg},bg=default]"

# ウィンドウ一覧用
## 隙間（セパレータ）無し
set-window-option -g window-status-separator ""
## ウィンドウ一覧 (アクティブ)
set-window-option -g window-status-current-format "#[fg=#{@window_active_bg},bg=default]#[fg=#{@status_fg},bg=#{@window_active_bg},bold]#{@window_active_ico}#I:#{=/10/󰇘/;b:pane_current_path}:#W#[fg=#{@window_active_bg},bg=default]"
## ウィンドウ一覧 (非アクティブ)
set-window-option -g window-status-format "#{?window_bell_flag,#[fg=black]#[bg=#{@window_bell_bg}]#[blink]#[fg=#{@window_bell_fg}]#[bg=#{@window_bell_bg}]#[blink]#{@window_inactive_ico}#I:#{=/10/󰇘/;b:pane_current_path}:#W#[fg=#{@window_bell_bg}]#[bg=#{@status_bg}]#[noblink],#[fg=#{@window_inactive}]#[bg=default]#[fg=black]#[bg=#{@window_inactive}]  #I:#{=/10/󰇘/;b:pane_current_path}:#W#[fg=#{@window_inactive}]#[bg=default]}"

# ==============================================================================
# 🖱️ Mouse Context Menu with Quick Keys
# ==============================================================================

# マウス有効化
set -g mouse on

# --- 1. 通常時の右クリックメニュー (Root Context) ---
# 3.0a は display-menu -O (3.2+) / display-popup (3.1+) / run-shell -d (3.1+) 未対応のため代替
unbind-key -n MouseDown3Pane
bind-key -n MouseUp3Pane display-menu -x M -y M -T " 󰍽 Context Menu " \
  "󰌑 Enter"                            n  "send-keys Enter" \
  "󰼨 Ctrl-P"                           ^  "send-keys C-p" \
  "󰼧 Ctrl-N"                           v  "send-keys C-n" \
  "󱊷 Escape"                           e  "send-keys Escape" \
  "󰅙 Ctrl-C"                           C  "send-keys C-c" \
  "󰍜 More Keys >"                      k  "display-menu -x M -y M -T \" 󰌌 Soft Keyboard \" \
    \"󰌒 Tab\" t \"send-keys Tab\" \
    \"󰌍 Backspace\" b \"send-keys BSpace\" \
    \"󰆴 Delete\" x \"send-keys DC\" \
    \"\" \
    \"󰁝 Up\" k \"send-keys Up\" \
    \"󰁅 Down\" j \"send-keys Down\" \
    \"󰁍 Left\" h \"send-keys Left\" \
    \"󰁔 Right\" l \"send-keys Right\" \
    \"\" \
    \"󰞂 PageUp\" u \"send-keys PageUp\" \
    \"󰞃 PageDown\" d \"send-keys PageDown\" \
    \"󰜰 Home\" ^ \"send-keys Home\" \
    \"󰜱 End\" $ \"send-keys End\" \
    \"\" \
    \"󰘖 F-Keys...\" f \"display-menu -x M -y M -T \\\" 󰘖 Function Keys \\\" \\\"F1\\\" \\\"\\\" \\\"send-keys F1\\\" \\\"F5\\\" \\\"\\\" \\\"send-keys F5\\\" \\\"F12\\\" \\\"\\\" \\\"send-keys F12\\\"\"" \
  "" \
  "󰅍 Paste [#{=20:buffer_sample}...]" p  paste-buffer \
  "󰖳 Paste from Windows"               P  "run-shell 'bash ~/myworks/rcs/tmux-winpaste.bash #{client_pid} #{pane_id}'" \
  "" \
  "󰚩 Toggle Gemini CLI"                y  "send-keys C-y" \
  "" \
  "󰉋 yazi 起動"                        z  "if-shell -F '#{m:*sh,#{pane_current_command}}' 'send-keys yazi Enter' 'new-window -c \"#{pane_current_path}\" yazi'" \
  "󰅖 yazi 終了"                        Z  "if-shell -F '#{==:#{pane_current_command},yazi}' 'send-keys Escape ; run-shell \"sleep 0.3\" ; send-keys Escape ; run-shell \"sleep 0.3\" ; send-keys q' 'display-message \"このペインで yazi は動いていない\"'" \
  "" \
  "󰆏 Copy Mode"                        c  copy-mode \
  "" \
  "󰤻 Split Pane (↑Horz)"                "-" "split-window -vb -c '#{pane_current_path}'" \
  "󰤼 Split Pane (󰁍Vert)"                "|" "split-window -hfb -c '#{pane_current_path}'" \
  "󰤼 Split Pane (Vert󰁔)"                "|" "split-window -hf -c '#{pane_current_path}'" \
  "" \
  "󰗽 Logout Window shell"              d  "send-keys C-d"

# --- 2. コピーモード（選択中）の右クリックメニュー ---
unbind-key -T copy-mode-vi MouseDown3Pane
bind-key -T copy-mode-vi MouseUp3Pane display-menu -x M -y M -T " 󰆏 Copy Mode " \
  "󰆏 Copy"              y  "send-keys -X copy-selection-and-cancel" \
  "󰖳 Copy to host (OSC52)"       Y  "send-keys -X copy-pipe-and-cancel \"tmux load-buffer -w -b osc52 -\"" \
  "󰖳 Copy to Windows (clip.exe)" W  "send-keys -X copy-pipe-and-cancel \"iconv -c -f utf-8 -t utf-16le | /mnt/c/Windows/System32/clip.exe\"" \
  "󰃢 Clear"             c  "send-keys -X clear-selection" \
  "" \
  "󰅙 Cancel"            q  "send-keys -X cancel"

unbind-key -T copy-mode MouseDown3Pane
bind-key -T copy-mode MouseUp3Pane display-menu -x M -y M -T " 󰆏 Copy Mode " \
  "󰆏 Copy"              y  "send-keys -X copy-selection-and-cancel" \
  "󰖳 Copy to host (OSC52)"       Y  "send-keys -X copy-pipe-and-cancel \"tmux load-buffer -w -b osc52 -\"" \
  "󰖳 Copy to Windows (clip.exe)" W  "send-keys -X copy-pipe-and-cancel \"iconv -c -f utf-8 -t utf-16le | /mnt/c/Windows/System32/clip.exe\"" \
  "󰃢 Clear"             c  "send-keys -X clear-selection" \
  "" \
  "󰅙 Cancel"            q  "send-keys -X cancel"

# --- 3. ドラッグ終了時の自動コピー無効化 ---
unbind-key -T copy-mode-vi MouseDragEnd1Pane
unbind-key -T copy-mode    MouseDragEnd1Pane

# --- 4. ステータスバーの右クリックメニュー (完全廃止) ---
unbind-key -n MouseDown3Status

# --- 5. ステータスバー左端・右端の左クリックメニュー ---
# 3.0a は range=user|... 未対応のため、status-left / status-right 全体のクリックで開く
unbind-key -n MouseDown1StatusLeft
bind-key -n MouseUp1StatusLeft display-menu -T "#[align=centre] #{session_name} " -t = -x M -y W \
  " New Window"     w new-window \
  "" \
  "󰗽 Detach TMUX"    d detach-client

unbind-key -n MouseDown1StatusRight
bind-key -n MouseUp1StatusRight run-shell -b 'python3 ~/myworks/rcs/tmux-calendar.py --menu "#{client_name}"'
```

#### 有名フォント
Hack と源柔ゴシックを合成したプログラミングフォント 白源 (はくげん／HackGen) https://github.com/yuru7/HackGen/releases Nerd Fonts 合成版: HackGen_NF_v2.10.0.zip

##
