# Pomera DM200/DM250 (Linux 6.18 / Debian 13 trixie) — `kmscon` + `tmux` + `Mozc` Setup

Base OS: [Debian on Pomera DM200/DM250 Update](https://www.ekesete.net/log/?p=9565) (Kernel 6.18 / Debian 13 trixie, armhf)

Follow this guide from top to bottom using the **pre-built `kmscon` binary** to get a complete HackGen font console + Japanese input (`tmux` + `uim-fep` + `Mozc`) + inline image display (Sixel / Kitty) setup.

---

## What You Get

- **Crisp TrueType console (`kmscon`)**: Auto-starts on VT1 at boot (`HackGen35 Console NF`, 256-color & TrueColor)
- **Japanese input (`uim-fep` + `Mozc`, inside `tmux` panes only)**:
  - Auto-starts `tmux` only on local `kmscon` login (never triggered over SSH)
  - Single bottom status bar: conversion candidates (only while converting) on the left; IME badge (` Ａ ` / ` あ `), JST clock, and battery gauge on the right
  - **5-second idle auto-OFF** when Japanese input is left ON (paused while a candidate list is open)
- **Inline image display (Sixel / Kitty Graphics Protocol)**: Works both outside and inside `tmux` (`yazi`, `chafa`, `mpv --vo=sixel`, etc.)
- **Pomera hardware fixes built into the binary**:
  - Cross-device modifier key sync (`Shift` / `Ctrl` / `Alt`)
  - 8×10 key-matrix anti-ghosting & roll-over de-ghosting (prevents `s, d, f` → `sdzf` ghosting, active from the login prompt)
  - Clean VT switching (`Ctrl + Alt + F1/F2`) without screen freeze

### Key Shortcuts

| Shortcut | Action |
| :--- | :--- |
| `Ctrl + Space` or `Zenkaku/Hankaku` | Toggle Japanese input (Mozc) ON / OFF |
| `Ctrl + ;` / `Ctrl + -` / `Ctrl + 0` | Font zoom in / out / reset to default (`14`) |
| `Menu/Help + ←` / `→` | `Home` / `End` (with `Ctrl` → `Ctrl + Home` / `Ctrl + End`) |
| `Menu/Help + ↑` / `↓` | `PgUp` / `PgDn` (with `Shift` → `kmscon` scrollback) |
| `Ctrl + Alt + F1` / `F2` | Switch VT (`tty1` `kmscon` ↔ `tty2` `getty`) |
| `Ctrl + \` | Local `tmux` prefix (`Ctrl+b` and remote `Ctrl+z` pass through) |
| `Ctrl + \` → `d` | Detach `tmux` to return to the raw console without Mozc |

---

## Setup Steps (Run in Order on Pomera)

### Step 1. Install Required Packages

```bash
sudo apt update
sudo apt install -y --no-install-recommends \
    libxkbcommon0 libudev1 libdrm2 xkb-data \
    curl unzip fontconfig \
    tmux uim-fep uim-mozc mozc-server mozc-data
```

### Step 2. Install Pre-built `kmscon` Binary and Font Modules

Download the Pomera-patched binaries (no warranty; see [kmscon MIT License](https://github.com/kmscon/kmscon?tab=License-1-ov-file)):
([kmscon](./kmscon) / [mod-freetype.so](./mod-freetype.so) / [mod-unifont.so](./mod-unifont.so))

```bash
sudo curl -fSL https://tab4moji.github.io/mymemo/kmscon -o /usr/local/bin/kmscon
sudo chmod +x /usr/local/bin/kmscon

sudo mkdir -p /usr/local/lib/kmscon
sudo curl -fSL https://tab4moji.github.io/mymemo/mod-freetype.so -o /usr/local/lib/kmscon/mod-freetype.so
sudo curl -fSL https://tab4moji.github.io/mymemo/mod-unifont.so -o /usr/local/lib/kmscon/mod-unifont.so
```

### Step 3. Install Font (`HackGen35 Console NF`)

```bash
sudo mkdir -p /usr/local/share/fonts/hackgen
curl -fSL https://github.com/yuru7/HackGen/releases/download/v2.10.0/HackGen_NF_v2.10.0.zip -o /tmp/HackGen_NF.zip
sudo unzip -j -o /tmp/HackGen_NF.zip "*/HackGen35*" -d /usr/local/share/fonts/hackgen/
rm -f /tmp/HackGen_NF.zip
sudo fc-cache -fv

# Verify "HackGen35 Console NF" is listed
fc-list : family | grep "HackGen35"
```

### Step 4. Enable `kmscon` Auto-Start on VT1 (`systemd`)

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

### Step 5. Configure `uim-fep`, `Mozc`, 5-Second Auto-OFF, and Status Scripts

```bash
# ~/.uim (default to Mozc, toggle with Ctrl+Space or Zenkaku/Hankaku)
cat << 'EOF' > ~/.uim
(define default-im-name 'mozc)
(define-key generic-on-key? '("<Control> " "zenkaku-hankaku"))
(define-key generic-off-key? '("<Control> " "zenkaku-hankaku"))
EOF

mkdir -p ~/.local/bin

# Auto-disable Mozc after 5 seconds of inactivity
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

# tmux pane wrapper (uim-fep + instant status update + idle watcher)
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

# Right status: JST clock + battery icon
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

### Step 6. Configure `~/.tmux.conf` and `~/.profile`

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

# Auto-start tmux only on local kmscon login (skipped for SSH)
cat << 'EOF' >> ~/.profile

# Auto-start tmux on local kmscon login (Mozc runs inside tmux only)
if [ -z "$TMUX" ] && [ -z "$SSH_CONNECTION" ] && [ -z "$SSH_TTY" ] && [ -t 0 ]; then
    tmux new-session -A -s main
fi
EOF
```

### Step 7. Start and Verify

```bash
# Start kmscon immediately (or run: sudo reboot)
sudo systemctl start kmsconvt@tty1.service
```

After logging in (inside `tmux`), verify 256-color and Sixel rendering:

```bash
# 256-color test
bash -c 'for i in {0..255}; do printf "\x1b[48;5;%dm%3d\x1b[0m " "$i"; (((i+1)%16==0)) && echo; done'

# Sixel color-bar test (should display red, green, and blue horizontal bars)
printf '\033P0;1q"1;1;240;72#1;2;100;0;0!240~-!240~-!240~-!240~-#2;2;0;100;0!240~-!240~-!240~-!240~-#3;2;0;0;100!240~-!240~-!240~-!240~\033\\\n'
```

---

## Notes & Customization

- **Auto-OFF timeout**: Override the default 5 seconds via `TMUX_UIM_IDLE_TIMEOUT`.
- **`kmscon` launch options**: Keep `--no-drm` (32bpp `fbdev`) and do **not** pass `--gpus=primary` (Pomera's display is on the platform bus, so `--gpus=primary` results in a blank screen).
