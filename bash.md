## シェルを便利にしたい

bash を日常的に使いやすくするための小ネタ集。テーマごとにまとめてある。

| 章 | 内容 |
| --- | --- |
| [1. alias の基本](#1-alias-の基本) | 引数を取れる alias の作り方 |
| [2. 端末とプロンプト](#2-端末とプロンプト) | 端末の復旧、色付きプロンプト、TTY ログの解析、CTRL-R |
| [3. プロセスの実行制御](#3-プロセスの実行制御) | timeout、spawn、優先度を下げて実行、ps の絞り込み |
| [4. grep / find を vim で開く](#4-grep--find-を-vim-で開く) | quickfix で一覧しながら移動 |
| [5. 日付とログ](#5-日付とログ) | 時刻フォーマット、ログへのタイムスタンプ |
| [6. cp の拡張 (xcp)](#6-俺が考えた最強の-cp-xcp) | 進捗表示つき cp |
| [7. ssh の自動操作 (sshauto)](#7-ssh-の自動操作-sshauto) | 複数コマンドを同一セッションで実行 |
| [8. bash スクリプトの書き方](#8-bash-スクリプトの書き方) | 対話シェルで実行する shebang、引数解析のテンプレート |
| [9. 文字列処理](#9-文字列処理) | extglob、パラメータ展開、perl -pe |
| [10. 環境設定のメモ](#10-環境設定のメモ) | 鍵、hosts と dig、sudo、yazi、curl、フォント |

---

### 1. alias の基本

#### 俺が考えた最強の alias 構築法

alias は「コマンドの先頭を置き換えるだけ」で、引数を途中に差し込めない。そこで **関数を定義して、その場で呼ぶ** 形にする。alias の後ろに付けた引数は、末尾の `_` にそのまま渡る。以降の alias も、すべてこの形で書いている。

```bash:alias構築法 (関数を定義してすぐ呼ぶ)
_() { local MYVAR="$1"; echo "${MYVAR}"; }; _ 'hello, world!'
```

```bash:alias構築例 (alias にして引数を渡す)
alias myecho='_() { local MYVAR="$1"; echo "${MYVAR}"; }; _'
myecho 'hello, world!'
```

---

### 2. 端末とプロンプト

#### 俺が考えた最強の reset

`cat` でバイナリを表示するなどして端末が壊れたときの復旧用。`reset` より速く、画面をクリアしない。

- `stty ...` : 入力モード (行編集、エコー、Ctrl-C、改行変換、出力処理) を通常に戻す。`-istrip` は 8 ビット目を落とさない設定 (UTF-8 に必要)。stdin が端末のときだけ実行する
- `\033>` : テンキーを通常モードに戻す
- `\033[?25h` : カーソルを表示する
- `\033%G` : 文字コードを UTF-8 に戻す (`printf` 内なので `%` は `%%` と書く)

```bash:ResetTty (端末の復旧)
alias resetty="_() { [ -t 0 ] && stty icanon echo echoe isig iexten icrnl opost -echok -istrip; printf '\033>\033[?25h\033%%G'; }; _"
```

#### ホスト色々 (色付きプロンプト)

ユーザー名とホスト名から色を決める `PS1`。同じ名前なら必ず同じ色になるので、ssh 先を色で見分けられる。

- ユーザー名は、ハッシュから決めた 1 色
- ホスト名は、1 文字ごとに色相をずらしたグラデーション (色の向きと幅もホスト名のハッシュで決まる)
- 24 色のパステル調のパレットから補間するので、明るい背景でも暗い背景でも読める
- 24 ビットカラー (`38;2;R;G;B`) 対応の端末が前提

```bash:ホスト色々 (名前ごとに色が決まる PS1)
_pastel_rgb() {
  local -a _pr=(247 252 252 248 240 227 209 188 162 133  97  50  34  34  34  33  77 118 144 166 188 208 225 238)
  local -a _pg=(132 132 136 141 149 159 169 178 187 194 199 202 200 198 195 191 184 177 170 162 151 144 138 134)
  local -a _pb=(170 144 118  91  66  44  34  46  69  96 123 151 177 198 217 238 252 252 252 252 252 237 217 195)
  local _ph=$(( (($1 % 360) + 360) % 360 ))
  local _pi=$(( _ph / 15 )) _pf=$(( _ph % 15 ))
  local _pj=$(( (_pi + 1) % 24 ))
  local _cr=$(( (_pr[_pi] * (15 - _pf) + _pr[_pj] * _pf + 7) / 15 ))
  local _cg=$(( (_pg[_pi] * (15 - _pf) + _pg[_pj] * _pf + 7) / 15 ))
  local _cb=$(( (_pb[_pi] * (15 - _pf) + _pb[_pj] * _pf + 7) / 15 ))
  if [[ -n "${2:-}" ]]; then
    printf -v "$2" '38;2;%d;%d;%d' "$_cr" "$_cg" "$_cb"
  else
    printf '38;2;%d;%d;%d' "$_cr" "$_cg" "$_cb"
  fi
}

_pastel_hue() {
  local hash
  hash=$(printf '%s' "$1" | sha256sum)
  _pastel_rgb $(( 16#${hash:0:8} % 360 ))
}

_pastel_grad() {
  local seed="$1" text="${2:-$1}"
  local n=${#text}
  if (( n == 0 )); then
    return 0
  fi
  local hash h1 mag delta
  hash=$(printf '%s' "$seed" | sha256sum)
  h1=$(( 16#${hash:0:8} % 360 ))
  mag=$(( 80 + 16#${hash:8:8} % 71 ))
  if (( 16#${hash:16:2} & 1 )); then
    delta=$mag
  else
    delta=$((-mag))
  fi
  local i h code
  for (( i = 0; i < n; i++ )); do
    if (( n == 1 )); then
      h=$h1
    elif (( delta >= 0 )); then
      h=$(( h1 + (delta * i * 2 + (n - 1)) / (2 * (n - 1)) ))
    else
      h=$(( h1 + (delta * i * 2 - (n - 1)) / (2 * (n - 1)) ))
    fi
    _pastel_rgb "$h" code
    printf '\\[\\e[%sm\\]%s' "$code" "${text:i:1}"
  done
  printf '\\[\\e[0m\\]'
}

_ps_host_full="${HOSTNAME:-$(hostname)}"
_ps_host="${_ps_host_full%%.*}"
export PS1="\[\e[$(_pastel_hue "${USER:-$(whoami)}")m\]\u\[\e[0m\]@$(_pastel_grad "$_ps_host_full" "$_ps_host"):\W\\$ "
```

#### TTY ログの解析

`script` などで取った、エスケープシーケンスだらけのログを読むための 2 つのコマンド。

##### ログ中のエスケープシーケンスの全種類 (tty2esc)

どんな制御列が使われているかを、重複なしで一覧する。

```bash:tty2esc ログ中のエスケープシーケンスの全種類
cat log.tty | grep -oE $'\x1B\\[[0-9;]*[a-zA-Z]' | cat -v | sort -u
```

##### TTY ログから最終結果だけを表示する (tty2txt)

仮想端末 (pyte) にログを流し込み、最終的に画面に見えるテキストだけを取り出す。`cat log.tty | (下のコマンド)` の形で使う。

- 画面は 2000 桁 × 4000 行、スクロールバックは 20000 行
- 桁数いっぱいで折り返された行は、1 行につなげ直す
- 連続する空行は 1 つにまとめる
- 事前に `python3 -m pip install -U pip pyte` が必要

同じ内容を、1 行版と複数行版で書いている (中身は同じ)。

```bash:tty2txt (1 行版) TTYログから最終結果だけを表示する(要: python3 -m pip install -U pip pyte)
python3 -c $'import sys, pyte\n\nWIDTH = 2000\nHEIGHT = 4000\nHIST = 20000\n\nd = sys.stdin.read()\ns = pyte.HistoryScreen(WIDTH, HEIGHT, history=HIST)\npyte.Stream(s).feed(d)\n\nrows = list(s.history.top) + s.display\n\nout = []\nfor row in rows:\n    row = row.rstrip(" ")\n    if not out:\n        out.append(row)\n        continue\n\n    prev = out[-1]\n    if prev != "" and row != "" and len(prev) >= WIDTH:\n        out[-1] = prev + row\n    else:\n        out.append(row)\n\nprev_blank = False\nfor line in out:\n    blank = (line == "")\n    if blank and prev_blank:\n        continue\n    sys.stdout.write(line + "\\n")\n    prev_blank = blank\n'
```

```bash:tty2txt (複数行版) TTYログから最終結果だけを表示する(要: python3 -m pip install -U pip pyte)
python3 -c '
import sys, pyte

WIDTH = 2000
HEIGHT = 4000
HIST = 20000

d = sys.stdin.read()
s = pyte.HistoryScreen(WIDTH, HEIGHT, history=HIST)
pyte.Stream(s).feed(d)

rows = list(s.history.top) + s.display

out = []
for row in rows:
    row = row.rstrip(" ")
    if not out:
        out.append(row)
        continue

    prev = out[-1]
    if prev != "" and row != "" and len(prev) >= WIDTH:
        out[-1] = prev + row
    else:
        out.append(row)

prev_blank = False
for line in out:
    blank = (line == "")
    if blank and prev_blank:
        continue
    sys.stdout.write(line + "\n")
    prev_blank = blank
'
```

#### CTRL-R (fzf)

履歴検索を fzf のあいまい検索にする。`Ctrl-R` で履歴、`Ctrl-T` でファイル、`Alt-C` でディレクトリ移動が使えるようになる。

```bash:fzf のインストール
sudo apt install fzf -y
```

```bash:~/.bashrc に追記 (fzf のキーバインドと補完)
# ~/.bashrc に追記
[ -f /usr/share/doc/fzf/examples/key-bindings.bash ] && source /usr/share/doc/fzf/examples/key-bindings.bash
[ -f /usr/share/bash-completion/completions/fzf ] && source /usr/share/bash-completion/completions/fzf
```

---

### 3. プロセスの実行制御

#### 俺が考えた最強の timeout

標準の `timeout` は、そのままだと対話的なコマンドや Ctrl-C との相性が悪い。次の 3 点を既定にする。

- `--foreground` : 端末を使うコマンドでも動くようにする (Ctrl-C も効く)。代わりに、コマンドが起こした子プロセスは時間切れの対象外になる
- `--signal=INT` : 時間切れには TERM ではなく INT を送る (Ctrl-C と同じ扱い)
- `--kill-after=3s` : それでも終わらなければ 3 秒後に KILL する

```bash:timeout (既定オプション)
alias timeout='timeout --foreground --signal=INT --kill-after=3s'
```

#### nohup の代わり (spawn)

コマンドを端末から切り離して実行し、出力をファイルに残す。ログアウトしても止まらない。**コマンドは 1 つの文字列で渡す** (`spawn echo a b` のように分けると、2 番目以降は `$0` `$1` になり、出力が空になる)。

- 標準出力と標準エラーは `/tmp/spawn.<PID>.stdout` と `.stderr` に書かれる
- 実行中だけ `/tmp/spawn.<PID>.running` があり、中身は実体プロセスの PID。終了すると (SIGKILL を除き) 消える
- 起動時に、PID とログのパスを画面に表示する

```bash:nohup (spawn)
function spawn () {
    if [[ $# -eq 0 ]]
    then
        echo "Usage: spawn <command> [args...]" >&2
        return 1
    fi

    function __INTERNAL_FUNCTION_spawn () {
        # execを使わず、bashの機能(wait, trap)を利用して終了検知とクリーンアップを行う
        setsid -f bash -c '
            pid=$$
            out="/tmp/spawn.${pid}.stdout"
            err="/tmp/spawn.${pid}.stderr"
            run_file="/tmp/spawn.${pid}.running"

            echo "[INFO] Detached wrapper started. PID: ${pid}" >&3
            echo "[INFO] STDOUT: ${out}" >&3
            echo "[INFO] STDERR: ${err}" >&3

            # 正常終了・強制終了(SIGKILL除く)の際に必ず .running を消すトラップ
            trap "rm -f ${run_file}" EXIT

            # 実際のコマンドをバックグラウンド実行して実プロセスのPIDを取得
            "$@" > "${out}" 2> "${err}" < /dev/null 3>&- &
            child_pid=$!

            # .runningファイルを作成し、実体プロセスのPIDを記録しておく
            echo "${child_pid}" > "${run_file}"

            # 子プロセスの終了を待機する
            wait "${child_pid}"

        ' _ "$@" 3>&1
    }

    __INTERNAL_FUNCTION_spawn bash -c "$@"
}
```

```bash:使用例 (コマンドは 1 つの文字列で渡す)
spawn 'sleep 60; echo done'
ls /tmp/spawn.*        # .stdout .stderr と、実行中だけ .running
```

#### 優先度を下げて実行 (relax)

重い処理を、他の作業の邪魔にならないように実行する。

- `chrt -i 0` : CPU スケジューラを SCHED_IDLE にする
- `ionice -c 3` : I/O もアイドル時だけ
- `nice -n 19` : 最低の優先度
- `taskset -c "$c"` : 1 つの CPU に固定する。CPU 0 を避け、tty の番号で分散する (`nproc` が 1 のときは 0)

I/O スケジューラは `bfq` にしておくと、`ionice` の効きがよい (下の例は `sdc` の場合)。

```bash:I/O スケジューラを bfq にする (対象デバイスは適宜変える)
echo bfq | sudo tee /sys/block/*sdc*/queue/scheduler
```

```bash:relax (優先度を下げて実行する alias)
alias relax='f(){ local t=$(tty | tr -dc 0-9); local n=$(nproc); local c=$(( n > 1 ? 1 + (${t:-$$} % (n - 1)) : 0 )); chrt -i 0 ionice -c 3 nice -n 19 taskset -c "$c" "$@"; }; f'
```

```bash:sleepで試す。
relax sleep 3
```

#### 見たいプロセスだけを表示する (pp)

`ps ax` から、WSL や systemd が常駐させているプロセスと、`-bash`・`sshd:` などを除いて表示する。

```bash:ps (常駐プロセスを除いて表示する alias)
alias pp='ps ax | grep -vw "\(systemd\|rsyslogd\|plan9\|wsl-pro-service\|snapd\|snapfuse\|cron\|init\|agetty\|login\|polkit\|unattended-upgrades\|sd-pam\)" | grep -v "\-bash" | grep -v "ps ax" | grep -v "sshd:"'
```

---

### 4. grep / find を vim で開く

grep と find の結果を、vim の quickfix リストで開く。結果の一覧が下に出て、`j` / `k` で動くと上のウィンドウが該当箇所にジャンプする。

| 操作 (quickfix ウィンドウ内) | 動作 |
| --- | --- |
| `j` / `k` | 次 / 前の項目へ移動し、上のウィンドウにその箇所を表示 (カーソルは一覧に残る) |
| `e` | その箇所に移動して編集に入る (カーソルが上のウィンドウに移る) |

- `vimgrep` : 最初の「`-` で始まらない引数」を検索パターンとして拾い、vim の検索語 (`/` レジスタ) に設定して `hlsearch` で強調する。`\grep` のバックスラッシュは、grep 自体の alias を避けるため
- `vimfind` : 各行がファイル名なので `efm=%f` で解釈する

```bash:grep と find を vim で開く (vimgrep と vimfind の定義)
alias vimgrep='_() { local p=""; for a in "$@"; do if [[ "$a" != -* ]]; then p="$a"; break; fi; done; vim -q <(\grep "$@") -c "let @/='\''\v${p}'\''" -c "set hlsearch" -c "autocmd FileType qf nnoremap <buffer> j j<CR>:setlocal cursorline<CR><C-w>p" -c "autocmd FileType qf nnoremap <buffer> k k<CR>:setlocal cursorline<CR><C-w>p" -c "autocmd FileType qf nnoremap <buffer> e <CR>" -c "botright copen" -c "autocmd VimEnter * wincmd j"; }; _'
alias vimfind='_() { vim --cmd "set efm=%f" -q <(\find "$@") -c "autocmd FileType qf nnoremap <buffer> j j<CR><C-w>p" -c "autocmd FileType qf nnoremap <buffer> k k<CR><C-w>p" -c "autocmd FileType qf nnoremap <buffer> e <CR>" -c "cw" -c "autocmd VimEnter * wincmd j"; }; _'
```

```bash:使用例 (vimgrep は行番号が必要なので -n を付ける)
vimgrep -n 'pattern' *.md
vimfind . -name '*.py'
```

---

### 5. 日付とログ

#### 時刻フォーマット

ファイル名に使える時刻文字列。辞書順に並べると時系列順になる。

```bash:ファイル名向けのタイムスタンプ
date +%Y_%m%d_%H%M_%S
```

```text:実行結果の例
2026_1201_0953_25
```

#### ログにタイムスタンプ

コマンドの出力の各行に、時刻を付けてリアルタイムに流す。進捗バー (`\r` による上書き) も崩さない。

- **`timestamp`** (下の Python スクリプト) : このコマンドを `~/.local/bin/timestamp` にでも保存して使う。標準入力を 1 バイトずつ読み、行頭に `[%Y-%m-%d %H:%M:%S %Z]` を付ける。`read1` で読むので、パイプで詰まらない
- **`ts`** : `timestamp` を `ts` という名前でも使う (moreutils の `ts` と同名)。ここに載せた版は書式の引数を無視して固定書式で出す。書式の引数・環境変数 `TS_FORMAT`・ミリ秒 (`%.3S`) に対応した版は、rcs リポジトリの `timestamp` (`ts` はそのシンボリックリンク)

##### ログを取る一連のコマンド

まとめて実行する例。

- `nice` `ionice` : 低い優先度で実行する
- `trickle -d 500` : 通信帯域を絞る (下り 500 KB/s)
- `source ~/.bashrc; time unbuffer ...` : alias を効かせ、実行時間を測る。`unbuffer` (expect パッケージ) は、パイプ越しでも端末として振る舞わせて色を残す
- `timestamp` : 各行に時刻を付ける
- `tee >(ansifilter > runlog.<日時>.log)` : 画面にはそのまま、ファイルには色の制御列を除いて保存する

```bash:使用例 (低優先度で実行し、時刻付きでログに残す)
_() { local __CMD_LINE="$@"; nice -n 19 ionice -c 3 trickle -d 500 -t 0.1 -l 2 bash -c "{ source ~/.bashrc; time unbuffer ${__CMD_LINE}; }" 2>&1 | timestamp '[%Y-%m-%d %H:%M:%S.%.3S %Z]' | tee >(ansifilter > runlog.$(date +%Y_%m%d_%H%M_%S).log); }; _ 'ls -alF --color=auto ./'
```

```python:timestamp
#!/usr/bin/env python3

"""
filename: timestamp
標準入力からデータを1文字ずつ読み込み、改行直後にタイムスタンプを付与してリアルタイム出力する。
使用例: <元コマンド> | timestamp

目的: 標準入力からのデータにタイムスタンプを付与しリアルタイム出力する。
機能: \rによるプログレスバー上書き維持、空行(\nのみ)へのタイムスタンプ付与。
      バイナリストリームの直接操作により、パイプ処理時のバッファ目詰まりを完全解消。
更新履歴:
- 002: 2026-04-25 パイプ処理時のバッファリング問題をバイナリI/O(sys.stdin.buffer.read1)で解消
- 001: 2026-04-25 空行へのタイムスタンプ出力バグ修正とルール適用
"""

import sys
import time

def process_stream() -> None:
    ts_format = "[%Y-%m-%d %H:%M:%S %Z] ".encode("utf-8")
    is_start_of_line = True
    result = None

    # sys.stdin/stdout.buffer はバイナリの生のストリームを扱う
    stdin_buf = sys.stdin.buffer
    stdout_buf = sys.stdout.buffer

    while True:
        try:
            # read1(1) でOSから直接1バイト取得。ブロックを最小限に抑える
            char_bytes = stdin_buf.read1(1)

            # ガード節: EOF
            if not char_bytes:
                raise EOFError("入力が終了しました")

            # \r (0x0D) と \n (0x0A) の判定
            is_cr = (char_bytes == b'\r')
            is_lf = (char_bytes == b'\n')

            # 行の先頭かつ \r でない場合にタイムスタンプ挿入
            if is_start_of_line and not is_cr:
                stdout_buf.write(time.strftime("[%Y-%m-%d %H:%M:%S %Z] ").encode("utf-8"))
                is_start_of_line = False

            # 1文字出力して即時フラッシュ（目詰まり防止）
            stdout_buf.write(char_bytes)
            stdout_buf.flush()

            # 改行が来たら次の文字を行頭として扱う
            if is_lf:
                is_start_of_line = True

        except EOFError:
            break
        except KeyboardInterrupt:
            break
        except Exception as e:
            sys.stderr.write(f"処理エラー: {e}\n")
            break

    return result

def main() -> None:
    process_stream()
    return None

if __name__ == "__main__":
    main()
```

##### 任意のコマンドの後ろに付ける

```bash:パイプの後ろに付ける部分
2>&1 | timestamp '[%Y-%m-%d %H:%M:%S %Z]' | tee runlog.$(date +%Y_%m%d_%H%M_%S).log
```

##### ping で試す

- `-O` : 応答がないときも表示する (タイムアウトが見える)
- `-c 3` : 3 回で終了、`-i 2` : 2 秒間隔、`-W 1` : 応答は 1 秒待つ

```bash:pingで試す
ping -O -c 3 -i 2 -W 1 8.8.8.8 2>&1 | timestamp '[%Y-%m-%d %H:%M:%S %Z]' | tee runlog.$(date +%Y_%m%d_%H%M_%S).log
```

##### ts で試す (ミリ秒つき、複数コマンド)

`ts` に書式 `%.3S` (ミリ秒) を渡す例。`set -eo pipefail` で途中の失敗を拾い、`ping` と `sleep` をそれぞれ `time` で測る。

```bash:ts で試す (ミリ秒つき)
mkdir -p tmp && nice -n 19 ionice -c 3 bash -c '{ source ~/.bashrc; set -eo pipefail; time unbuffer ping -O -c 3 -i 2 -W 1 8.8.8.8; time unbuffer sleep 3; }' 2>&1 | ts '[%Y-%m-%d %H:%M:%S.%.3S %Z]' | tee >(ansifilter > tmp/runlog.$(date +%Y_%m%d_%H%M_%S).log)
```

---

### 6. 俺が考えた最強の cp (xcp)

#### cp を便利化したい

普通の `cp` に対する不満と、その解決方針。

| 不満 | 欲しい挙動 |
| --- | --- |
| 存在しないディレクトリへのコピーに失敗する | `mkdir -p` を勝手にやってほしい |
| 進捗が分からない。大きいファイルや遅いストレージにコピーし始めてから後悔する | 後からでも進捗を知りたい |
| 実行中の `cp` が何をしているか分からない | `cp --status` で全 `cp` の状況を一覧したい |

進捗の仕組み (実装の方針)。

1. **先回りでサイズを調べる** : コピー前に、ワイルドカードや再帰を展開して全ファイルの合計サイズを求める
2. **速度と残り時間の予測** : コピーした累積バイト数と経過時間から、直線 `y = ax + b` の傾き `a` (= 速度) を最小二乗法で求める。直近 20 サンプルだけを使う
3. **状況を保持** : `/tmp/xcp_status_<PID>.json` に常に更新して書き、終了したら消す
4. **プログレスバー** : 標準出力が tty のときだけ出す。パイプ先やシェルスクリプト内など、表示すると問題がありそうなときは出さない。処理が 2 秒を超えそうなときに初めて出す
5. **`--status`** : `/tmp` の状況ファイルを拾い、動作中のプロセスだけを一覧にする

#### ソースコード: `xcp.py`

```python:xcp.py
#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
xcp: Extended cp command.
Ver: 1.8.0
Date: 2026-12-01
Note: GNU cp 互換のオプション解析 (任意引数は '=' のみ / 引数の並べ替え / 値の検証 / 終了コード) と、
      --preserve=LIST / --no-preserve=LIST / --backup=CONTROL / -S / -v の動作を追加。
"""
import sys
import os
import time
import shutil
import argparse
import json
import fcntl
import struct
import math
import hashlib
import fnmatch
import re
import stat
from collections import deque

# --- Constants ---
STATUS_DIR = "/tmp"
STATUS_PREFIX = "xcp_status_"
CHUNK_SIZE = 1024 * 1024
HISTORY_LEN = 20
PROGRESS_THRESHOLD_SEC = 2.0

# --- Utils ---
def get_terminal_size():
    try:
        s = struct.unpack('HH', fcntl.ioctl(sys.stdout.fileno(), 0x5413, b'    '))
        return s[1]
    except Exception: return 80

def format_size(size):
    for unit in ['B', 'KiB', 'MiB', 'GiB']:
        if size < 1024: return f"{size:.2f} {unit}"
        size /= 1024
    return f"{size:.2f} TiB"

def format_time(seconds):
    if seconds is None or math.isinf(seconds) or math.isnan(seconds): return "--:--"
    m, s = divmod(int(seconds), 60)
    h, m = divmod(m, 60)
    return f"{h}:{m:02d}:{s:02d}" if h else f"{m:02d}:{s:02d}"

def update_status_file(pid, current, total, src, dst, speed, eta, phase="copy"):
    data = {
        "pid": pid, "phase": phase,
        "current_bytes": current, "total_bytes": total,
        "source": src, "dest": dst,
        "speed_bps": speed, "eta_sec": eta, "timestamp": time.time()
    }
    try:
        with open(os.path.join(STATUS_DIR, f"{STATUS_PREFIX}{pid}.json"), 'w') as f:
            json.dump(data, f)
    except OSError: pass

def print_progress(current, total, speed, eta, width, phase=""):
    if total <= 0: return
    percent = min(1.0, current / total)
    bar_len = max(5, width - 45)
    filled = int(bar_len * percent)
    bar = '=' * filled + '-' * (bar_len - filled)
    msg = f"\r{phase[:1]} [{bar}] {percent*100:5.1f}% | {format_size(speed)}/s | ETA {format_time(eta)}"
    sys.stdout.write(msg)
    sys.stdout.flush()

def clear_progress(width):
    sys.stdout.write("\r" + " " * width + "\r")
    sys.stdout.flush()

def update_ui(state, total_size, force_speed=None, force_eta=None, force=False):
    now = time.time()
    state['history'].append((now, state['copied']))
    if len(state['history']) > HISTORY_LEN: state['history'].popleft()
    
    if now - state['last_update'] > 0.1 or force:
        n = len(state['history'])
        if n > 1:
            sx = sum(t for t,b in state['history'])
            sy = sum(b for t,b in state['history'])
            sxy = sum(t*b for t,b in state['history'])
            sxx = sum(t*t for t,b in state['history'])
            div = (n*sxx - sx*sx)
            a = (n*sxy - sx*sy) / div if div!=0 else 0
            speed = a if a>0 else 0
        else: speed = 0
        
        if force_speed is not None: speed = force_speed
        eta = (total_size - state['copied']) / speed if speed > 0 else 0
        if force_eta is not None: eta = force_eta

        elapsed = now - state['start_time']
        if not state['show_bar']:
            if (eta > PROGRESS_THRESHOLD_SEC) or (elapsed > PROGRESS_THRESHOLD_SEC):
                state['show_bar'] = True

        if state['is_tty'] and state['show_bar']:
            print_progress(state['copied'], total_size, speed, eta, state['term_width'])
        
        update_status_file(state['pid'], state['copied'], total_size, "...", "...", speed, eta)
        state['last_update'] = now

# --- Logic ---
# --- Option parsing helpers (GNU cp compatible) ---
PROG = "xcp"

def die(msg, status=1, hint=True):
    print(f"{PROG}: {msg}", file=sys.stderr)
    if hint: print(f"Try '{PROG} --help' for more information.", file=sys.stderr)
    sys.exit(status)

class GnuParser(argparse.ArgumentParser):
    """argparse のエラーを GNU 風 (終了コード 1) にする。"""
    def error(self, message):
        die(message)

def _argmatch(opt, value, table):
    """GNU の XARGMATCH 相当: 完全一致 → 一意な前方一致 → エラー。table は 別名 -> 正規名。"""
    if value in table: return table[value]
    found = {table[k] for k in table if k.startswith(value)} if value else set()
    if len(found) == 1: return found.pop()
    kind = "ambiguous" if found else "invalid"
    names = ", ".join(f"'{k}'" for k in table)
    die(f"{kind} argument '{value}' for '{opt}'\nValid arguments are: {names}")

BACKUP_CONTROLS = {"none": "none", "off": "none", "numbered": "numbered", "t": "numbered",
                   "existing": "existing", "nil": "existing", "simple": "simple", "never": "simple"}
UPDATE_MODES = {k: k for k in ("all", "none", "none-fail", "older")}
REFLINK_MODES = {k: k for k in ("always", "auto", "never")}
SPARSE_MODES = {k: k for k in ("auto", "always", "never")}
PRESERVE_ATTRS = {k: k for k in ("mode", "ownership", "timestamps", "links", "context", "xattr", "all")}
PRESERVE_DEFAULT = frozenset({"mode", "ownership", "timestamps"})                       # -p / --preserve (値なし)
PRESERVE_ALL = frozenset({"mode", "ownership", "timestamps", "links", "context", "xattr"})  # --preserve=all / -a

# 任意引数を取るオプション: GNU は '--opt=値' の形だけを値として扱い、次の単語は取らない。
# argparse の nargs='?' は次の単語を食うので、値なしの形を事前に '--opt=既定値' へ書き換える。
OPTIONAL_ARG_DEFAULTS = {"--backup": "", "--update": "older", "--preserve": "", "--reflink": "always", "--context": ""}

def backup_type(v): return "" if v == "" else _argmatch("--backup", v, BACKUP_CONTROLS)
def update_type(v): return _argmatch("--update", v, UPDATE_MODES)
def reflink_type(v): return _argmatch("--reflink", v, REFLINK_MODES)
def sparse_type(v): return _argmatch("--sparse", v, SPARSE_MODES)

def preserve_type(opt):
    def conv(v):
        if v == "": return PRESERVE_DEFAULT if opt == "--preserve" else frozenset()
        attrs = set()
        for item in v.split(","):
            a = _argmatch(opt, item, PRESERVE_ATTRS)
            attrs |= PRESERVE_ALL if a == "all" else {a}
        return frozenset(attrs)
    return conv

def normalize_argv(argv, parser):
    """任意引数オプションの値なし形 (略称も) を '--opt=既定値' に書き換える。'--' 以降は触らない。"""
    longs = [o for o in parser._option_string_actions if o.startswith("--")]
    out = []
    for i, a in enumerate(argv):
        if a == "--":
            out.extend(argv[i:]); break
        if a.startswith("--") and "=" not in a:
            name = a if a in longs else None
            if name is None:
                m = [o for o in longs if o.startswith(a)]
                name = m[0] if len(m) == 1 else None
            if name in OPTIONAL_ARG_DEFAULTS:
                a = f"{name}={OPTIONAL_ARG_DEFAULTS[name]}"
        out.append(a)
    return out

def compute_preserve(args):
    """-p / -a / -d / --preserve / --no-preserve から、保持する属性の集合を決める。"""
    s = set()
    if args.p: s |= PRESERVE_DEFAULT
    if args.archive: s |= PRESERVE_ALL
    if args.d: s.add("links")
    for a in args.preserve or []: s |= a
    for a in args.no_preserve or []: s -= a
    return frozenset(s)

def resolve_backup(args):
    """バックアップを取るなら (control, suffix)、取らないなら None。-S だけでも取る (GNU 同様)。"""
    if not (args.b or args.backup_control is not None or args.suffix is not None): return None
    control = args.backup_control
    if not control:  # -b / --backup (値なし) / -S のみ: VERSION_CONTROL、なければ existing
        control = BACKUP_CONTROLS.get(os.environ.get("VERSION_CONTROL", ""), "existing")
    if control == "none": return None
    return control, args.suffix or os.environ.get("SIMPLE_BACKUP_SUFFIX") or "~"

def _max_backup_number(path):
    d, b = os.path.split(path)
    pat = re.compile(re.escape(b) + r"\.~(\d+)~")
    nums = []
    try:
        for f in os.listdir(d or "."):
            m = pat.fullmatch(f)
            if m: nums.append(int(m.group(1)))
    except OSError: pass
    return max(nums, default=0)

def backup_path_for(path, control, suffix):
    if control == "existing":  # 番号付きが既にあれば番号付き、なければ simple
        control = "numbered" if _max_backup_number(path) > 0 else "simple"
    if control == "numbered":
        return f"{path}.~{_max_backup_number(path) + 1}~"
    return path + suffix

def make_backup(path, control, suffix):
    """path を退避し、退避先を返す。失敗時は None。"""
    bk = backup_path_for(path, control, suffix)
    try:
        if os.path.lexists(bk): os.remove(bk)
        shutil.move(path, bk)
        return bk
    except OSError as e:
        print(f"{PROG}: backup failed for '{path}': {e}", file=sys.stderr)
        return None

def copy_xattrs(src, dst):
    try:
        for name in os.listxattr(src):
            try: os.setxattr(dst, name, os.getxattr(src, name))
            except OSError: pass
    except (OSError, AttributeError): pass

def apply_attrs(src, dst, pres, umask, new_file, no_mode=False):
    """コピー後の属性。保持指定がなければ GNU cp と同じく 元モード & ~umask (新規作成時のみ)。"""
    st = os.stat(src)
    if "ownership" in pres:
        try: os.chown(dst, st.st_uid, st.st_gid)
        except OSError: pass
    if "mode" in pres:
        os.chmod(dst, stat.S_IMODE(st.st_mode))
    elif new_file:
        base = 0o666 if no_mode else stat.S_IMODE(st.st_mode)  # --no-preserve=mode は既定権限
        os.chmod(dst, base & ~umask)
    if "xattr" in pres: copy_xattrs(src, dst)
    if "timestamps" in pres:
        os.utime(dst, ns=(st.st_atime_ns, st.st_mtime_ns))

FICLONE = 0x40049409  # linux/fs.h: ioctl(dst_fd, FICLONE, src_fd)

class CloneError(Exception):
    pass

class IgnoreRule:
    def __init__(self, pattern, base_path):
        self.pattern = pattern
        self.base_path = base_path

def parse_gitignore(folder):
    path = os.path.join(folder, '.gitignore')
    rules = []
    if os.path.exists(path):
        try:
            with open(path, 'r', encoding='utf-8') as f:
                for line in f:
                    line = line.strip()
                    if not line or line.startswith('#'): continue
                    rules.append(IgnoreRule(line, folder))
        except OSError: pass
    return rules

def is_rule_match(path, rule, is_dir):
    """
    path: absolute path of the file/dir
    rule: IgnoreRule object
    """
    rel_path = os.path.relpath(path, rule.base_path)
    if rel_path.startswith('..'): return False # Should not happen if logic is correct

    pattern = rule.pattern
    
    # Negative patterns not supported in this lightweight version
    if pattern.startswith('!'): return False

    # Directory match check
    if pattern.endswith('/'):
        if not is_dir: return False
        pattern = pattern[:-1]

    # Handle **/ prefix (recursive match)
    if pattern.startswith('**/'):
        pattern = pattern[3:]
        # If pattern is just "tmp", it matches "tmp" basename anywhere
        # If pattern is "dir/file", it matches "**/dir/file"
        if '/' in pattern:
            return fnmatch.fnmatch(rel_path, pattern) or fnmatch.fnmatch(rel_path, f"*/{pattern}")
        else:
            return fnmatch.fnmatch(os.path.basename(rel_path), pattern)
    
    # If pattern contains /, it matches against path relative to .gitignore location
    if '/' in pattern:
        # Handle root slash
        if pattern.startswith('/'): pattern = pattern[1:]
        return fnmatch.fnmatch(rel_path, pattern)
    else:
        # If no slash, matches basename
        return fnmatch.fnmatch(os.path.basename(rel_path), pattern)

def is_ignored(path, rules, is_dir):
    # Iterate rules in reverse (bottom-up precedence usually, but here simple cumulative)
    # Standard gitignore: later rules override earlier, but we just check if ANY ignore matches (no negation support)
    for rule in rules:
        if is_rule_match(path, rule, is_dir):
            return True
    return False

def scan_files(sources, args):
    total_size = 0
    file_list = []
    
    ignore_enabled = getattr(args, 'ignore', False)
    
    # Rule stack: path -> list of IgnoreRules
    # To properly handle inheritance and local .gitignores
    rule_cache = {} 

    for src in sources:
        if os.path.isfile(src):
            s = os.path.getsize(src)
            total_size += s
            file_list.append((src, 'file', s))
        elif os.path.isdir(src):
            # Start walk
            for root, dirs, files in os.walk(src, topdown=True):
                current_rules = []
                if ignore_enabled:
                    # Inherit from parent
                    parent = os.path.dirname(root)
                    if parent in rule_cache:
                        current_rules.extend(rule_cache[parent])
                    
                    # Add local rules
                    current_rules.extend(parse_gitignore(root))
                    rule_cache[root] = current_rules

                    # Filter directories (in-place)
                    # Iterate backwards
                    for i in range(len(dirs) - 1, -1, -1):
                        dname = dirs[i]
                        dpath = os.path.join(root, dname)
                        if dname == '.git': 
                            del dirs[i]; continue
                        if is_ignored(dpath, current_rules, is_dir=True):
                            del dirs[i]
                
                for f in files:
                    path = os.path.join(root, f)
                    if ignore_enabled:
                        if is_ignored(path, current_rules, is_dir=False):
                            continue

                    if not os.path.islink(path):
                        try:
                            s = os.path.getsize(path)
                            total_size += s
                            file_list.append((path, 'dir_file', s))
                        except OSError: pass
    
    return total_size, file_list

def copy_file_worker(src, dst, state, total_size, file_size, args):
    def skip():
        state['copied'] += file_size
        update_ui(state, total_size, 0, 0, force=True)

    def clear_bar():
        if state['is_tty'] and state['show_bar']: clear_progress(state['term_width'])

    def report(note=""):
        if args.verbose:
            clear_bar()
            print(f"'{src}' -> '{dst}'{note}"); sys.stdout.flush()

    def fail(msg):
        clear_bar()
        print(f"{PROG}: {msg}", file=sys.stderr)
        state['errors'] += 1

    pres = state['preserve']
    bk = None
    if os.path.exists(dst):
        if args.no_clobber:
            skip(); return
        if args.interactive:
            sys.stdout.write(f"\r{PROG}: overwrite '{dst}'? (y/n [n]) ")
            sys.stdout.flush()
            if sys.stdin.read(1).lower() != 'y':
                skip(); return

        mode = state['update_mode']
        if mode == 'none':
            skip(); return
        if mode == 'none-fail':
            fail(f"not replacing '{dst}'"); skip(); return
        if mode == 'older' and os.path.getmtime(dst) >= os.path.getmtime(src):
            skip(); return

        if state['backup']:
            bk = make_backup(dst, *state['backup'])
    note = f" (backup: '{bk}')" if bk else ""

    if args.symbolic_link:
        if os.path.lexists(dst):
            if not args.force:
                fail(f"{dst}: File exists"); skip(); return
            os.remove(dst)
        report(note); os.symlink(src, dst); skip(); return
    if args.link:
        if os.path.exists(dst): os.remove(dst)
        report(note); os.link(src, dst)
        skip(); return

    if args.checksum and os.path.exists(dst):
        if os.path.getsize(src) == os.path.getsize(dst):
            try:
                h1 = hashlib.md5(open(src,'rb').read()).digest()
                h2 = hashlib.md5(open(dst,'rb').read()).digest()
                if h1 == h2:
                    skip(); return
            except: pass

    if args.attributes_only:
        shutil.copystat(src, dst)
        skip(); return

    dst_dir = os.path.dirname(dst)
    if dst_dir and not os.path.exists(dst_dir):
        os.makedirs(dst_dir, exist_ok=True)

    # --preserve=links: 同じ inode のファイルは、先にコピーした側へのハードリンクにする
    st_src = os.stat(src)
    inode_key = (st_src.st_dev, st_src.st_ino)
    if "links" in pres and st_src.st_nlink > 1:
        first = state['inodes'].get(inode_key)
        if first and os.path.exists(first):
            try:
                if os.path.lexists(dst): os.remove(dst)
                report(note); os.link(first, dst); skip(); return
            except OSError: pass

    new_file = not os.path.lexists(dst)
    report(note)
    try:
        try:
            fdst = open(dst, 'wb')
        except OSError:
            if not args.force: raise
            os.remove(dst)  # -f: 開けないときだけ消して作り直す (GNU 同様)
            new_file = True
            fdst = open(dst, 'wb')
        with open(src, 'rb') as fsrc, fdst:
            cloned = False
            if args.reflink in ('always', 'auto'):
                try:
                    fcntl.ioctl(fdst.fileno(), FICLONE, fsrc.fileno())
                    cloned = True
                except OSError as e:
                    if args.reflink == 'always':
                        raise CloneError(f"failed to clone '{dst}' from '{src}': {e.strerror}")
            if cloned:
                state['copied'] += file_size
                update_ui(state, total_size, force=True)
            else:
                while True:
                    buf = fsrc.read(CHUNK_SIZE)
                    if not buf: break
                    fdst.write(buf)
                    state['copied'] += len(buf)
                    update_ui(state, total_size)

        apply_attrs(src, dst, pres, state['umask'], new_file, state['no_mode'])
        if "links" in pres and st_src.st_nlink > 1:
            state['inodes'].setdefault(inode_key, dst)

    except CloneError as e:
        if new_file:  # GNU 同様、失敗した新規ファイルは残さない
            try: os.remove(dst)
            except OSError: pass
        fail(str(e))
    except Exception as e:
        fail(f"cannot copy '{src}' to '{dst}': {e}")

def cmd_status():
    print(f"{'PID':<8} {'Progress':<8} {'Speed':<12} {'ETA':<10} {'File'}")
    print("-" * 60)
    found = False
    for filename in os.listdir(STATUS_DIR):
        if filename.startswith(STATUS_PREFIX) and filename.endswith(".json"):
            path = os.path.join(STATUS_DIR, filename)
            try:
                with open(path, 'r') as f: data = json.load(f)
                if os.path.exists(f"/proc/{data['pid']}"):
                    pct = (data['current_bytes']/data['total_bytes'])*100 if data['total_bytes'] else 0
                    print(f"{data['pid']:<8} {pct:5.1f}%    {format_size(data['speed_bps']):<12} {format_time(data['eta_sec']):<10} {os.path.basename(data['source'])}")
                    found = True
                else: os.remove(path)
            except: pass
    if not found: print("No active xcp processes.")

def build_parser():
    parser = GnuParser(prog=PROG, add_help=False)
    parser.add_argument("files", nargs="*", help="Sources and Destination")
    parser.add_argument("-a", "--archive", action="store_true")
    parser.add_argument("--attributes-only", action="store_true")
    parser.add_argument("-b", action="store_true")
    parser.add_argument("--backup", dest="backup_control", type=backup_type, metavar="CONTROL")
    parser.add_argument("--copy-contents", action="store_true")
    parser.add_argument("-d", action="store_true")
    parser.add_argument("-f", "--force", action="store_true")
    parser.add_argument("-i", "--interactive", action="store_true")
    parser.add_argument("--ignore", action="store_true", help="Ignore files listed in .gitignore")
    parser.add_argument("-n", "--no-clobber", action="store_true")
    parser.add_argument("-l", "--link", action="store_true")
    parser.add_argument("-L", "--dereference", action="store_true")
    parser.add_argument("-P", "--no-dereference", action="store_true")
    parser.add_argument("-H", action="store_true")
    parser.add_argument("-p", action="store_true")
    parser.add_argument("--preserve", action="append", type=preserve_type("--preserve"), metavar="ATTR_LIST")
    parser.add_argument("--no-preserve", action="append", type=preserve_type("--no-preserve"), metavar="ATTR_LIST")
    parser.add_argument("--parents", action="store_true")
    parser.add_argument("-R", "-r", "--recursive", action="store_true")
    parser.add_argument("--reflink", type=reflink_type, metavar="WHEN")
    parser.add_argument("--remove-destination", action="store_true")
    parser.add_argument("--sparse", type=sparse_type, metavar="WHEN")  # GNU 同様、値は必須
    parser.add_argument("--strip-trailing-slashes", action="store_true")
    parser.add_argument("-s", "--symbolic-link", action="store_true")
    parser.add_argument("-S", "--suffix")
    parser.add_argument("-t", "--target-directory")
    parser.add_argument("-T", "--no-target-directory", action="store_true")
    parser.add_argument("--update", dest="update_opt", type=update_type, metavar="UPDATE")
    parser.add_argument("-u", action="store_true")
    parser.add_argument("-v", "--verbose", action="store_true")
    parser.add_argument("-x", "--one-file-system", action="store_true")
    parser.add_argument("-Z", action="store_true")
    parser.add_argument("--context")
    parser.add_argument("--help", action="help")
    parser.add_argument("--status", action="store_true")
    parser.add_argument("-c", "--checksum", action="store_true")
    return parser

def main():
    parser = build_parser()
    # 任意引数は '=' 付きだけを値にし、オプションと引数の混在も許す (GNU getopt の挙動)
    args = parser.parse_intermixed_args(normalize_argv(sys.argv[1:], parser))

    if args.status:
        cmd_status(); return

    if args.archive:  # -a は -r -d -p 相当 (属性の保持は compute_preserve が処理)
        args.recursive = True

    if not args.files:
        die("missing file operand")

    if args.target_directory:
        dest = args.target_directory
        sources = args.files
    else:
        if len(args.files) < 2:
            die(f"missing destination file operand after '{args.files[0]}'")
        dest = args.files[-1]
        sources = args.files[:-1]

    target_exists = os.path.isdir(dest) or dest.endswith(os.sep) or args.target_directory

    if len(sources) > 1 and not target_exists:
        die(f"target '{dest}' is not a directory", hint=False)

    errors = 0
    for s in [s for s in sources if not os.path.lexists(s)]:
        print(f"{PROG}: cannot stat '{s}': No such file or directory", file=sys.stderr)
        errors += 1
        sources.remove(s)
    if not args.recursive:
        for s in [s for s in sources if os.path.isdir(s)]:
            print(f"{PROG}: -r not specified; omitting directory '{s}'", file=sys.stderr)
            errors += 1
        sources = [s for s in sources if not os.path.isdir(s)]

    if not sources: sys.exit(1 if errors else 0)

    umask = os.umask(0); os.umask(umask)
    state = {
        'copied': 0, 'history': deque(), 'last_update': 0,
        'pid': os.getpid(), 'is_tty': sys.stdout.isatty(),
        'term_width': get_terminal_size(), 'start_time': time.time(),
        'show_bar': False, 'errors': errors, 'umask': umask, 'inodes': {},
        'preserve': compute_preserve(args),
        'no_mode': any('mode' in a for a in args.no_preserve or []),
        'backup': resolve_backup(args),
        'update_mode': args.update_opt or ('older' if args.u else 'all'),
    }
    state['history'].append((state['start_time'], 0))

    total_size, file_list = scan_files(sources, args)

    status = 0
    try:
        for src, kind, size in file_list:
            if kind == 'dir_file':
                base_src = next((s for s in sources if src.startswith(s)), src)
                if target_exists:
                    rel = os.path.relpath(src, os.path.dirname(base_src))
                else:
                    rel = os.path.relpath(src, base_src)
                final_dst = os.path.join(dest, rel)
            else:
                if target_exists:
                    final_dst = os.path.join(dest, os.path.basename(src))
                else:
                    final_dst = dest

            copy_file_worker(src, final_dst, state, total_size, size, args)

        if state['is_tty'] and state['show_bar']:
            print_progress(total_size, total_size, 0, 0, state['term_width'])
            clear_progress(state['term_width'])

    except KeyboardInterrupt:
        print("\nCancelled.")
        status = 130
    finally:
        status_file = os.path.join(STATUS_DIR, f"{STATUS_PREFIX}{state['pid']}.json")
        if os.path.exists(status_file): os.remove(status_file)
    sys.exit(status or (1 if state['errors'] else 0))

if __name__ == "__main__":
    main()
```

#### マニュアルとの対応表

Python の制限や複雑さを避けるため、一部は「引数として受け取るが、詳細な動作は標準的または未実装」としている。

| オプション | 意味 | xcp での対応状況 |
| --- | --- | --- |
| `-a`, `--archive` | アーカイブモード | 実装済。`-r` と、`--preserve=all` 相当 (`-d` を含む) |
| `-b`, `--backup[=CONTROL]` | バックアップ作成 | 実装済。`none` `off` `numbered` `t` `existing` `nil` `simple` `never` (`VERSION_CONTROL` も参照) |
| `-S`, `--suffix` | バックアップの接尾辞 | 実装済。指定するとバックアップも有効になる (GNU と同じ) |
| `-f`, `--force` | 強制上書き | 実装済。開けないときだけ削除して作り直す |
| `-i`, `--interactive` | 上書き確認 | 実装済。y/n 入力待ち |
| `-l`, `--link` | ハードリンク | 実装済。データコピーの代わりにリンク作成 |
| `-n`, `--no-clobber` | 上書き禁止 | 実装済。ファイルがあればスキップ |
| `-s`, `--symbolic-link` | シンボリックリンク | 実装済。データコピーの代わりにリンク作成 |
| `-u`, `--update[=UPDATE]` | 更新された時のみ | 実装済。`all` `none` `none-fail` `older` |
| `-p`, `--preserve[=LIST]` | 属性の保持 | 実装済。`mode` `ownership` `timestamps` `links` `xattr` `all` を項目ごとに処理 |
| `--no-preserve=LIST` | 属性を保持しない | 実装済。`mode` を外すと、新規ファイルは `0666 & ~umask` になる |
| `--reflink[=WHEN]` | 参照コピー | 実装済。`always` は失敗時にエラー、`auto` は失敗したら通常コピー |
| `-v`, `--verbose` | 詳細表示 | 実装済。`'src' -> 'dst'` (バックアップ時は `(backup: 'b~')` つき) |
| `-r`, `-R`, `--recursive` | ディレクトリを再帰コピー | 実装済 |
| `-t`, `-T` | 宛先ディレクトリの指定 / 宛先をファイル扱い | 実装済 |
| `--attributes-only` | 属性のみ | 実装済。データコピーせず `copystat` のみ |
| `-c`, `--checksum` | (xcp 独自) 内容が同じならスキップ | 実装済。サイズが同じものを MD5 で比較 |
| `--ignore` | (xcp 独自) `.gitignore` に載っているものを除外 | 実装済。否定パターン (`!`) は未対応 |
| `--status` | (xcp 独自) 動作中の xcp を一覧 | 実装済 |
| 上記以外 (`-d` `-L` `-P` `-H` `-x` `-Z` `--sparse` `--context` など) | — | 引数として受け取るだけで、動作には影響しない |

#### GNU cp との互換性 (オプション引数まわり)

オプションの解釈は GNU cp に合わせてある。

- 任意引数のオプション (`--backup` `--update` `--preserve` `--reflink`) は、`=` で付けた値だけを引数にする。`--backup a b` は、`a` を `b` にバックアップつきでコピーする (次の単語を値として食わない)
- オプションと引数は混在してよい (`xcp a -f b`、`xcp a -t dir`)
- 値は検証する。不正な値や曖昧な略称は、メッセージを出して終了コード 1 で終わる (`--backup=bogus` など)
- エラー (引数不足、存在しないコピー元、コピー失敗) の終了コードは 1
- 実行ビットも保たれる (新規ファイルは、元のモード & ~umask で作る)

既知の違い。

- ディレクトリ内のシンボリックリンクは、`-r` でコピーされない (cp はシンボリックリンクとしてコピーする)
- 空のディレクトリは作られない。`-v` もディレクトリの行は出さない
- `-n` `-i` `-f` は、後に書いたものが勝つ動作にはなっていない

これで、`cp` のオプション体系を保ちつつ、便利なプログレスバーや予測機能を組み合わせることができる。

---

### 7. ssh の自動操作 (sshauto)

`ssh host cmd` は手軽だが、次の点が不便。

- 非対話シェルで動くので、`.bashrc` の alias や関数が使えない
- 1 コマンドごとに別セッションになるので、`cd` や変数を持ち越せない
- ログイン時のメッセージやプロンプト、色が見えない

そこで、**対話シェルを 1 本張り、そこにコマンドを順に打ち込んで、終了コードを返す** ツールを作った。元は expect で書いた `essh` で、`sshauto.py` はその Python 版。標準ライブラリ (`pty` / `select`) だけで動く。

#### 使い方

```bash:使用例
# 1 コマンドを実行して、終了コードを受け取る
./sshauto.py myhost 'ls -l /etc | head -3'; echo "rc=$?"

# 複数コマンドを同じセッションで順に実行 (cd や変数が引き継がれる)
./sshauto.py -x 'cd /tmp' -x 'pwd' -x 'ls | wc -l' myhost

# 出力だけが欲しいとき (ウェルカムとプロンプトを消す)
./sshauto.py -HP myhost 'hostname' | tr a-z A-Z

# ssh のオプションはそのまま渡せる
./sshauto.py -p 2222 -i ~/.ssh/key myhost 'make test'

# 実行後に、そのままセッションを対話で続ける
./sshauto.py --stay myhost 'cd /var/log'
```

`uv` があれば、`uv run --script sshauto.py ...` でも動く (先頭の PEP 723 メタデータにより、依存なしで起動する)。

| オプション | 意味 |
| --- | --- |
| `-x CMD`, `--exec CMD` | コマンドを追加 (繰り返し可、同一セッションで順に実行)。host の **前** に書く |
| `-k`, `--keep-going` | 失敗しても次のコマンドを実行する (既定は最初の失敗で止まる) |
| `-H`, `--no-welcome` | ログイン時のメッセージ (MOTD など) を出さない |
| `-P`, `--no-prompt` | プロンプトとコマンド行を出さない |
| `-Z`, `--plain` | 上の 2 つに加えて `TERM=dumb` (パイプ向け) |
| `--stay` | コマンドの後に対話へ移行する |
| `--idle SEC` | 無出力タイムアウト秒 (既定 300)。超えると終了コード 124 |
| `--debug` | 受信データを stderr に出す |

host の後ろに書いた引数は、空白で連結して 1 コマンドとして実行する (`essh` 互換)。終了コードは、最後に実行したコマンドのもの。

#### 仕組み

`essh` は、pty のエコーに sentinel (UUID) が 2 回出ることを利用し、2 回待って捨てていた。エコーが折り返されると破綻するので、`sshauto.py` では構造的に解決している。

1. **マーカーを分割して送る** : `printf '%s%s' '@@SSHAUTO-E-' '<uuid>'` のように送るので、エコーには UUID が連続して現れない。マッチするのは実際の出力だけ
2. **開始・終了マーカーで出力を挟む** : 内側だけを stdout に流す。エコー、プロンプト、MOTD は除外される
3. **終了マーカーは RS (0x1e) で始め、改行で終わる** : 出力に改行を足さないので、末尾の改行を推測せずに済む。保留するのはマーカーの断片だけで、出力はストリーミングで流れる (`sleep` の前に前のコマンドの出力が出る)
4. **コマンドは base64 + `eval` で送る** : 構文エラー、末尾 `&`、`#` コメント、改行を含んでいても、終了マーカーは必ず出る
5. **接続完了は `LocalCommand` で検出する** : ssh が接続成功後にマーカーを出す。プロンプトの正規表現に依存しない。パスワード入力はそのまま端末に中継する
6. **ウェルカムは通常ログインの出力を再現する** : リモートコマンドなしでログインするので、sshd と `.bash_profile` の出力が色付きで出る。最初のプロンプトが出るまで読み、プロンプトを捨てて stderr に流す
7. **端末への問い合わせには代わりに答える** : `pwsh.exe` などはカーソル位置の問い合わせ (`ESC[6n`) を出し、返事が来るまで止まる。sshauto が `ESC[1;1R` と答え、問い合わせは出力から除く
8. **Windows の .exe (ConPTY) の出力は描き直す** : WSL から端末で .exe を動かすと、出力は ConPTY が絶対座標 (`ESC[r;cH`) やカーソル移動で描いた画面差分になる。`ESC[?9001h` ～ `ESC[?9001l` の区間を小さな仮想画面で描き直し、普通の行 (色は残す) として流す。端末幅での自動折り返しは 1 行につなぎ直し、タイトル設定やフォーカス通知は捨てる
9. **改行と文字コードを整える** : `\r\n` や Windows 由来の `\r\r\n` は `\n` にする。UTF-8 として読めない行は CP932 とみなして UTF-8 に変換する (`pwsh "ls" | cat` のようにパイプしたときの日本語)

```text:実行例 (プロンプトとコマンドは stderr、出力は stdout)
pi@host:~$ cd /tmp
pi@host:tmp$ echo hi; sleep 1; ls -d /tmp
hi
/tmp
```

#### 制約

- リモートの stderr も stdout に合流する (pty を使うため)
- `cmd &` では、`[1] 1234` のような job 通知が混ざる
- コマンド内で `exit` すると、`exit` と `Connection to ... closed.` が出力に残る (終了コードは正しい)
- リモートシェルは bash などの POSIX 系を想定している
- ConPTY の出力は、カーソルが次の行に進んで行が確定してから出すので、少し遅れて表示されることがある。確定済みの行を ConPTY が後から書き換えても反映しない
- ウェルカムの終了は「プロンプトを検出して 0.3 秒、検出できなければ 5 秒の無出力」で判定する
- `-x` と `-k` は、ssh の同名オプションとは別物。sshauto 自身のオプションは host の前の先頭位置でしか解釈しない

#### ソースコード: `sshauto.py`

```python:sshauto.py
#!/usr/bin/env -S uv run --script
# /// script
# requires-python = ">=3.9"
# dependencies = []
# ///
"""sshauto.py - essh の Python 版。

ssh -tt で対話シェルを 1 本張り、複数コマンドを同一セッションで順に実行して
終了コードを返す。cd / 環境変数 / alias などのセッション状態は持ち越される。

essh との違い (UUID ワークアラウンドの置き換え):
  * sentinel を「分割して」送る。pty のエコーには UUID が連続して現れないので、
    出力側の 1 回だけを待てばよい (エコー読み捨ての 2 段待ちが不要)。
  * 開始 / 終了マーカーで出力を挟み、その内側だけを stdout に流す。
    エコー、プロンプト、MOTD は構造的に除外される (stdout がパイプで使える)。
  * コマンドは base64 + eval で送る。構文エラー・末尾 &・コメント・改行・
    クォートがあっても終了マーカーは必ず出る。
  * 終了コードはマーカー行 (改行終端) から取る。数字の途中読みが起きない。
  * 接続完了は ssh の LocalCommand が出す ready マーカーで検出する。
    リモートは remote command なしの通常ログインなので、MOTD / lastlog /
    プロファイルの出力が出る。それを色付きのまま stderr に再現する
    (--no-welcome で抑止、--plain で TERM=dumb・welcome なし)。
    パスワード入力はそのまま端末に中継する。

Update History:
  [001] essh を Python (stdlib の pty/select のみ) に移植。
  [002] 端末への問い合わせ (ESC[6n 等) に代理で応答 (pwsh.exe が止まる対策)。
        ConPTY (WSL の .exe) の出力を行に描き直す。CP932 の行は UTF-8 に変換。
"""
import argparse
import base64
import codecs
import fcntl
import os
import re
import select
import signal
import struct
import sys
import termios
import time
import tty
import unicodedata
import uuid

# 値を取る ssh オプション (host の位置を決めるために必要)
SSH_OPTS_WITH_ARG = set("-b -c -D -E -e -F -I -i -J -L -l -m -O -o -p -Q -R -S -W -w -B".split())

EXIT_TIMEOUT = 124


class Timeout(Exception):
    pass


class ConPty:
    """Windows の ConPTY (WSL から .exe を端末で動かしたとき) の出力を行に直す。

    ConPTY は画面の差分を絶対座標 (ESC[r;cH) や ESC[nX / ESC[nC で描くので、
    そのまま流すと手元の端末やパイプでは崩れる。小さな仮想画面で描き直し、
    確定した行 (カーソルより上の行) から順に普通のテキスト行として出す。
    カーソル位置の問い合わせには 1;1 と答えているので、座標の原点は開始位置。
    """

    TOKEN = re.compile(
        rb"\x1b\[([0-?]*)[ -/]*([@-~])"          # CSI
        rb"|\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)"   # OSC (タイトル等): 捨てる
        rb"|\x1b[^\[\]]"                         # その他の ESC x: 捨てる
        rb"|([\x00-\x1a\x1c-\x1f\x7f])"          # 制御文字
        rb"|([^\x00-\x1f\x7f]+)"                 # 文字列
    )

    def __init__(self, out, rows, cols):
        self.out = out
        self.rows = max(rows, 1)
        self.cols = max(cols, 2)
        self.cont = set()  # 自動折り返しで続いている行 (出力では前の行とつなげる)
        self.buf = b""
        self.dec = codecs.getincrementaldecoder("utf-8")(errors="replace")
        self.row = self.top = self.next_out = 0  # 絶対行番号 (開始行 = 0)
        self.col = 0
        self.sgr = b""
        self.pending = {}  # まだ出していない行: row -> [(文字, sgr), ...]

    def _cells(self):
        if self.row < self.next_out:  # 出力済みの行への書き換えは捨てる
            return []
        return self.pending.setdefault(self.row, [])

    def _put(self, s):
        cells = self._cells()
        for ch in s:
            w = 2 if unicodedata.east_asian_width(ch) in "WF" else 1
            if unicodedata.combining(ch) and cells and self.col > 0:
                c, a = cells[self.col - 1]
                cells[self.col - 1] = (c + ch, a)
                continue
            if self.col + w > self.cols:  # 自動折り返し (ConPTY は改行を送らない)
                # 全角が入らない最終桁を ConPTY は空白で埋めてくる: 埋め草として捨てる
                if (w == 2 and self.col == self.cols and len(cells) >= 2
                        and cells[-1][0] == " " and cells[-2][0] == ""):
                    cells[-1] = ("", b"")
                self._goto(self.row + 1, 0)
                self.cont.add(self.row)
                cells = self._cells()
            while len(cells) < self.col + w:
                cells.append((" ", b""))
            cells[self.col] = (ch, self.sgr)
            if w == 2:
                cells[self.col + 1] = ("", self.sgr)
            self.col += w

    def _goto(self, row, col=None):
        self.row = max(row, self.top)
        if self.row >= self.top + self.rows:  # 画面下端を越えたらスクロール
            self.top = self.row - self.rows + 1
        if col is not None:
            self.col = max(col, 0)

    def _csi(self, params, final):
        p = params.decode()
        if p.startswith("?"):  # カーソル表示・マウス等のモード: 捨てる
            return
        nums = [int(x) if x.isdigit() else 0 for x in p.split(";")] if p else []
        n = (nums[0] if nums else 0) or 1
        if final == b"m":
            if not nums or nums == [0]:
                self.sgr = b""
            else:
                self.sgr += b"\x1b[" + params + b"m"
        elif final in b"Hf":
            r = (nums[0] if nums else 0) or 1
            c = (nums[1] if len(nums) > 1 else 0) or 1
            self._goto(self.top + r - 1, c - 1)
        elif final == b"A":
            self._goto(self.row - n)
        elif final in b"Be":
            self._goto(self.row + n)
        elif final in b"Ca":
            self.col += n
        elif final == b"D":
            self.col = max(self.col - n, 0)
        elif final in b"G`":
            self.col = n - 1
        elif final == b"d":
            self._goto(self.top + n - 1)
        elif final == b"X":  # 文字消去 (カーソルは動かない)
            cells = self._cells()
            for i in range(self.col, min(self.col + n, len(cells))):
                cells[i] = (" ", b"")
        elif final == b"K":
            cells = self._cells()
            mode = nums[0] if nums else 0
            if mode == 0:
                del cells[self.col:]
            elif mode == 1:
                for i in range(min(self.col + 1, len(cells))):
                    cells[i] = (" ", b"")
            else:
                cells.clear()
        elif final == b"J" and nums and nums[0] in (2, 3):
            for r in list(self.pending):
                if r >= self.top:
                    self.pending[r] = []

    def feed(self, data):
        self.buf += data
        pos = 0
        while pos < len(self.buf):
            m = self.TOKEN.match(self.buf, pos)
            if not m:
                break  # エスケープの途中で切れている: 次のチャンクを待つ
            pos = m.end()
            if m.group(4) is not None:
                self._put(self.dec.decode(m.group(4)))
            elif m.group(3) is not None:
                c = m.group(3)
                if c == b"\n":
                    self._goto(self.row + 1)
                elif c == b"\r":
                    self.col = 0
                elif c == b"\b":
                    self.col = max(self.col - 1, 0)
                elif c == b"\t":
                    self._put(" " * (8 - self.col % 8))
            elif m.group(2) is not None:
                self._csi(m.group(1), m.group(2))
        if len(self.buf) - pos > 4096:  # 壊れたエスケープで詰まらない
            pos = len(self.buf)
        self.buf = self.buf[pos:]
        self._commit(self.row)

    def _commit(self, upto):
        """upto より上の行を出力する。"""
        out = []
        while self.next_out < upto:
            r = self.next_out
            joined = r + 1 in self.cont
            out.append(self._render(self.pending.pop(r, []), trim=not joined))
            if not joined:
                out.append(b"\n")
            self.next_out += 1
        for r in [r for r in self.pending if r < self.next_out]:
            del self.pending[r]
        self.cont = {r for r in self.cont if r > self.next_out}
        if out:
            self.out.write(b"".join(out))
            self.out.flush()

    @staticmethod
    def _render(cells, trim=True):
        while trim and cells and cells[-1] == (" ", b""):
            cells = cells[:-1]
        res, cur = [], b""
        for ch, a in cells:
            if a != cur:
                res.append((b"\x1b[m" if cur else b"") + a)
                cur = a
            res.append(ch.encode())
        if cur:
            res.append(b"\x1b[m")
        return b"".join(res)

    def finish(self):
        last = max([r for r, c in self.pending.items() if c] + [self.row - 1])
        self.cont.discard(last + 1)
        self._commit(last + 1)


class Emitter:
    """コマンドの出力を stdout へ書く。

    * pty の改行 (\\r\\n、Windows 由来の \\r\\r\\n) を \\n に直す。チャンク境界の \\r は持ち越す。
    * UTF-8 として読めない行は CP932 (Windows の日本語) とみなして UTF-8 に直す。
    * ConPTY の区間 (ESC[?9001h ～ ESC[?9001l) は ConPty で描き直す。
    """
    CONPTY_ON = b"\x1b[?9001h"
    CONPTY_OFF = b"\x1b[?9001l"
    NEWLINE = re.compile(rb"\r+\n")
    FOCUS = re.compile(rb"\x1b\[\?1004[hl]")  # ConPTY の後始末。手元の端末に流さない

    def __init__(self, rows=24, cols=250):
        self.pend = b""
        self.tpend = b""  # 未完の行 (CP932 判定待ち・末尾の \r)
        self.rows, self.cols = rows, cols
        self.vt = None
        self.out = sys.stdout.buffer

    @staticmethod
    def _hold(data, tag):
        """data 末尾の tag の先頭部分と一致する長さ。"""
        for k in range(min(len(tag) - 1, len(data)), 0, -1):
            if data.endswith(tag[:k]):
                return k
        return 0

    def write(self, data: bytes):
        data = self.pend + data
        self.pend = b""
        while data:
            if self.vt is None:
                i = data.find(self.CONPTY_ON)
                if i < 0:
                    k = self._hold(data, self.CONPTY_ON)
                    self._text(data[:len(data) - k])
                    self.pend += data[len(data) - k:]
                    break
                self._text(data[:i], final=True)
                self.vt = ConPty(self.out, self.rows, self.cols)
                data = data[i + len(self.CONPTY_ON):]
            else:
                i = data.find(self.CONPTY_OFF)
                if i < 0:
                    k = self._hold(data, self.CONPTY_OFF)
                    self.vt.feed(data[:len(data) - k])
                    self.pend = data[len(data) - k:]
                    break
                self.vt.feed(data[:i])
                self.vt.finish()
                self.vt = None
                data = data[i + len(self.CONPTY_OFF):]

    def _text(self, data, final=False):
        data, self.tpend = self.tpend + data, b""
        j = data.rfind(b"\n") + 1
        lines, rest = data[:j], data[j:]
        if not final:
            if rest and not self._utf8(rest, partial=True):
                rest, self.tpend = b"", rest  # CP932 かも: 行末まで待つ
            elif rest.endswith(b"\r"):
                n = len(rest) - len(rest.rstrip(b"\r"))
                rest, self.tpend = rest[:-n], rest[-n:]
        out = self.FOCUS.sub(b"", self.NEWLINE.sub(b"\n", lines + rest))
        if out:
            self.out.write(b"".join(self._fix(l) for l in out.splitlines(keepends=True)))
            self.out.flush()

    @staticmethod
    def _utf8(b, partial=False):
        try:
            codecs.getincrementaldecoder("utf-8")().decode(b, final=not partial)
            return True
        except UnicodeDecodeError:
            return False

    def _fix(self, line):
        if line.isascii() or self._utf8(line):
            return line
        try:
            return line.decode("cp932").encode()
        except UnicodeDecodeError:
            return line

    def flush(self):
        if self.pend:
            if self.vt is None:
                self._text(self.pend, final=True)
            else:
                self.vt.feed(self.pend)
            self.pend = b""
        if self.vt is not None:
            self.vt.finish()
            self.vt = None
        self._text(b"", final=True)
        self.out.flush()


class Session:
    def __init__(self, argv, idle, debug=False, markers=False, plain=False, welcome=True,
                 prompt=True):
        self.idle = idle
        self.debug = debug
        self.buf = b""
        self.uid = uuid.uuid4().hex
        self.emit = Emitter()  # 行数は _spawn で設定
        self.status = None
        self.plain = plain
        self.show_welcome = welcome and not plain
        self.show_prompt = prompt and not plain
        self.prompt_pending = False
        self.prompt = b""  # 直近のプロンプト (リモートが描いたまま、色つき)
        if markers:
            # 認証完了の合図: ssh が接続成功後にローカルで echo する。
            # リモートはコマンドなしの通常ログインなので、MOTD / lastlog /
            # プロファイルの出力もそのまま流れてくる。
            argv = [argv[0], "-o", "PermitLocalCommand=yes",
                    "-o", f"LocalCommand=echo @@SSHAUTO-R-{self.uid}", *argv[1:]]
        self.pid, self.fd = self._spawn(argv)

    # ---- プロセス / pty ----------------------------------------------------
    def _spawn(self, argv):
        import pty
        pid, fd = pty.fork()
        if pid == 0:
            # 色を再現するため手元の TERM をそのまま渡す。--plain のときだけ dumb。
            if self.plain:
                os.environ["TERM"] = "dumb"
            elif os.environ.get("TERM", "dumb") == "dumb":
                os.environ["TERM"] = "xterm-256color"
            os.execvp(argv[0], argv)
        self.emit.rows, self.emit.cols = self._set_winsize(fd)
        return pid, fd

    @staticmethod
    def _set_winsize(fd):
        try:
            rows, cols = struct.unpack("hh", fcntl.ioctl(0, termios.TIOCGWINSZ, b"\0" * 4))[:2]
        except OSError:
            rows, cols = 24, 250
        fcntl.ioctl(fd, termios.TIOCSWINSZ, struct.pack("hhhh", rows or 24, cols or 250, 0, 0))
        return rows or 24, cols or 250

    def _read(self, timeout):
        """データを返す。timeout なら None。EOF は EOFError。"""
        r, _, _ = select.select([self.fd], [], [], timeout)
        if not r:
            return None
        try:
            data = os.read(self.fd, 65536)
        except OSError:
            raise EOFError
        if not data:
            raise EOFError
        if self.debug:
            sys.stderr.write(f"[sshauto] recv {data!r}\n")
        return self._answer_queries(data)

    # 端末への問い合わせ。pwsh などは返答が来るまで止まるので代わりに答える。
    #   ESC[6n (カーソル位置) -> ESC[1;1R、ESC[5n (状態) -> ESC[0n
    QUERY = re.compile(rb"\x1b\[[56]n")

    def _answer_queries(self, data: bytes) -> bytes:
        def reply(m):
            self._send("\x1b[1;1R" if m.group() == b"\x1b[6n" else "\x1b[0n")
            return b""
        return self.QUERY.sub(reply, data)

    def _send(self, text: str):
        os.write(self.fd, text.encode())

    def reap(self):
        if self.status is None:
            try:
                _, st = os.waitpid(self.pid, 0)
                self.status = os.waitstatus_to_exitcode(st)
            except ChildProcessError:
                self.status = 0
        return self.status

    def kill(self):
        try:
            os.kill(self.pid, signal.SIGHUP)
        except ProcessLookupError:
            pass
        self.reap()

    # ---- 接続 (認証が終わるまで端末を中継) -----------------------------------
    def handshake(self):
        ready = f"@@SSHAUTO-R-{self.uid}".encode()
        tty_in = os.isatty(0)
        saved = termios.tcgetattr(0) if tty_in else None
        if tty_in:
            tty.setraw(0)
        try:
            buf = b""
            last = time.monotonic()
            while True:
                rl = [self.fd] + ([0] if tty_in else [])
                r, _, _ = select.select(rl, [], [], 1.0)
                if not r:
                    if time.monotonic() - last > self.idle:
                        raise Timeout("connect")
                    continue
                last = time.monotonic()
                if 0 in r:  # パスワード等のキー入力を ssh へ
                    os.write(self.fd, os.read(0, 1024))
                if self.fd in r:
                    try:
                        data = os.read(self.fd, 65536)
                    except OSError:
                        data = b""
                    if not data:  # 認証失敗など: 保留していた末尾も出す
                        sys.stderr.buffer.write(buf)
                        sys.stderr.flush()
                        raise EOFError
                    buf += data
                    i = buf.find(ready)
                    if i >= 0:
                        sys.stderr.buffer.write(buf[:i])
                        sys.stderr.flush()
                        m = re.compile(rb"\r?\n").search(buf, i)
                        if not m:  # マーカー行の改行待ち
                            self.buf = b""
                            self._drain_line()
                        else:
                            self.buf = buf[m.end():]
                        return
                    keep = len(ready) - 1
                    if len(buf) > keep:
                        sys.stderr.buffer.write(buf[:-keep])
                        sys.stderr.flush()
                        buf = buf[-keep:]
        finally:
            if saved is not None:
                termios.tcsetattr(0, termios.TCSADRAIN, saved)

    ANSI = re.compile(rb"\x1b\[[0-?]*[ -/]*[@-~]|\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)|[\x01\x02\r]")
    # bracketed paste の ON/OFF は手元の端末に流すと副作用があるので除く
    BRACKET = re.compile(rb"\x1b\[\?2004[hl]")
    PROMPT_TAIL = re.compile(rb"(?:[#$%>]|\xe2\x9d\xaf|\xc2\xbb) *\Z")

    def welcome(self):
        """ログイン直後の出力 (MOTD など) を色付きのまま stderr に流す。

        最初のプロンプトが出る (出力が止まる) まで読み、最後の未完成行
        (= プロンプト) は捨てる。プロンプトが出たら 0.3 秒、出なければ 5 秒の
        無出力で終了と見なす (.bashrc が重いホスト対策)。ここで読み切るので、最初のコマンドはプロンプト
        後にタイプされ、エコーが welcome に混ざらない。
        """
        out = sys.stderr.buffer
        held, data, t0 = b"", self.buf, time.monotonic()
        self.buf = b""
        while True:
            if data:
                held += data
                j = held.rfind(b"\n")
                if j >= 0:
                    if self.show_welcome:
                        out.write(self.BRACKET.sub(b"", held[:j + 1]))
                        out.flush()
                    held = held[j + 1:]
            quiet = 0.3 if self.PROMPT_TAIL.search(self.ANSI.sub(b"", held)) else 5.0
            data = self._read(quiet)
            if data is None:
                break
            if time.monotonic() - t0 > self.idle:
                raise Timeout("welcome")
        self.prompt = held
        if self.show_welcome:
            out.write(b"\x1b[0m")  # 色の閉じ忘れ防止
            out.flush()

    def _drain_line(self):
        while True:
            d = self._read(self.idle)
            if d is None:
                raise Timeout("connect")
            if b"\n" in d:
                self.buf = d.split(b"\n", 1)[1]
                return

    # ---- コマンド実行 -------------------------------------------------------
    def show_command(self, cmd: str):
        """実ターミナルのように「プロンプト + コマンド」を stderr に出す。"""
        if self.prompt_pending:  # 2 回目以降: 前コマンド終了後に出たプロンプトを拾う
            data, self.buf = self.buf, b""
            while True:
                d = self._read(0.2)
                if d is None:
                    break
                data += d
            self.prompt = data
        out = sys.stderr.buffer
        out.write(self.BRACKET.sub(b"", self.prompt) + cmd.encode() + b"\x1b[0m\n")
        out.flush()
        self.prompt_pending = True

    def run(self, cmd: str) -> int:
        u = self.uid
        if self.show_prompt:
            self.show_command(cmd)
        b64 = base64.b64encode(cmd.encode()).decode()
        # マーカーは '前半' '後半' に分けて printf させる。
        # pty のエコーには連続した文字列が現れないので、出力側にしかマッチしない。
        line = (
            f"printf '%s%s\\n' '@@SSHAUTO-B-' '{u}'; "
            f"eval \"$(printf %s {b64} | base64 -d)\"; "
            f"__sshauto_rc=$?; "
            f"printf '\\036%s%s:%d\\n' '@@SSHAUTO-E-' '{u}' \"$__sshauto_rc\"\r"
        )
        self._send(line)

        begin = re.compile(re.escape(f"@@SSHAUTO-B-{u}".encode()) + rb"\r?\n")
        # 終了マーカーは RS(0x1e) で始める。出力に改行を足さないので末尾の改行を
        # 推測して剥がす必要がなく、保留するのはマーカーの断片だけで済む。
        end_tag = f"\x1e@@SSHAUTO-E-{u}:".encode()
        state = "begin"
        while True:
            if state == "begin":
                m = begin.search(self.buf)
                if m:
                    self.buf = self.buf[m.end():]
                    state = "body"
                else:  # エコー・プロンプトは捨てる (マーカー断片だけ残す)
                    self.buf = self.buf[-(len(end_tag) + 4):]
            if state == "body":
                i = self.buf.find(end_tag)
                if i >= 0:
                    m = re.match(rb"(\d+)\r?\n", self.buf[i + len(end_tag):])
                    if m:
                        self.emit.write(self.buf[:i])
                        self.emit.flush()
                        self.buf = self.buf[i + len(end_tag) + m.end():]
                        return int(m.group(1))
                else:  # マーカーの先頭部分と一致する末尾だけ保留し、残りは即出力
                    k = next((k for k in range(min(len(end_tag) - 1, len(self.buf)), 0, -1)
                              if self.buf.endswith(end_tag[:k])), 0)
                    if len(self.buf) > k:
                        self.emit.write(self.buf[:len(self.buf) - k])
                        self.buf = self.buf[len(self.buf) - k:]
            try:
                d = self._read(self.idle)
            except EOFError:  # コマンド内の exit 等でシェルが終了
                if state == "body":
                    # シェル終了時の定型文 ("exit" / ssh の "Connection ... closed.") は除く
                    tail = re.sub(rb"(exit\r?\n)?(Connection to .* closed\.\r?\n?)?\Z", b"", self.buf)
                    self.emit.write(tail)
                    self.buf = b""
                self.emit.flush()
                raise
            if d is None:
                raise Timeout("command")
            self.buf += d

    # ---- 対話 ---------------------------------------------------------------
    def interact(self):
        if not os.isatty(0):
            return self.reap()
        saved = termios.tcgetattr(0)
        tty.setraw(0)
        old = signal.signal(signal.SIGWINCH, lambda *_: self._set_winsize(self.fd))
        self._set_winsize(self.fd)
        try:
            self._send("\r")
            while True:
                r, _, _ = select.select([self.fd, 0], [], [])
                if 0 in r:
                    d = os.read(0, 4096)
                    if not d:
                        break
                    os.write(self.fd, d)
                if self.fd in r:
                    try:
                        d = os.read(self.fd, 65536)
                    except OSError:
                        break
                    if not d:
                        break
                    os.write(1, d)
        finally:
            termios.tcsetattr(0, termios.TCSADRAIN, saved)
            signal.signal(signal.SIGWINCH, old)
        return self.reap()

    def close(self):
        """シェルを正常終了させて ssh を回収する。"""
        try:
            self._send("exit\r")
            t0 = time.monotonic()
            while time.monotonic() - t0 < 3:
                if self._read(0.5) is None:
                    continue
        except (EOFError, OSError):
            pass
        self.kill()


def parse_args(argv):
    ap = argparse.ArgumentParser(
        prog="sshauto.py",
        usage="sshauto.py [--debug] [--stay] [-Z|--plain] [-H|--no-welcome] [-P|--no-prompt] [-k] [--idle SEC] [-x CMD]... "
              "[ssh-args...] host [command...]",
        add_help=True,
    )
    ap.add_argument("--debug", action="store_true")
    ap.add_argument("--stay", action="store_true", help="コマンド後に対話へ移行")
    ap.add_argument("-Z", "--plain", action="store_true", help="TERM=dumb・welcome / プロンプトなし (パイプ向け)")
    ap.add_argument("-H", "--no-welcome", action="store_true", help="ログイン時のメッセージを表示しない")
    ap.add_argument("-P", "--no-prompt", action="store_true", help="プロンプトとコマンド行を表示しない")
    ap.add_argument("-k", "--keep-going", action="store_true", help="失敗しても次のコマンドを実行")
    ap.add_argument("--idle", type=float, default=300.0, help="無出力タイムアウト秒 (既定 300)")
    ap.add_argument("-x", "--exec", dest="cmds", action="append", default=[], metavar="CMD",
                    help="コマンド (複数指定可、同一セッションで順に実行)")
    # 先頭の sshauto.py 自身のオプションだけを取る。以降は ssh の引数。
    own, rest = [], list(argv)
    while rest:
        a = rest[0]
        if a == "--":
            rest.pop(0)
            break
        if re.fullmatch(r"-[HPZk]{2,}", a):  # -HP のようなまとめ書き
            rest[0:1] = ["-" + c for c in a[1:]]
            continue
        if a in ("--debug", "--stay", "--plain", "-Z", "--no-welcome", "-H", "--no-prompt", "-P", "-k", "--keep-going", "-h", "--help"):
            own.append(rest.pop(0))
        elif a in ("--idle", "-x", "--exec"):
            own += [rest.pop(0), rest.pop(0) if rest else ap.error(f"{a} needs a value")]
        elif a.startswith(("--idle=", "--exec=")):
            own.append(rest.pop(0))
        else:
            break
    opts = ap.parse_args(own)

    ssh_args, host, tail, need = [], None, [], False
    for a in rest:
        if host is not None:
            tail.append(a)
        elif need:
            ssh_args.append(a)
            need = False
        elif a.startswith("-"):
            ssh_args.append(a)
            need = a in SSH_OPTS_WITH_ARG
        else:
            host = a
    if host is None:
        ap.error("host is required")
    cmds = list(opts.cmds)
    if tail:  # essh 互換: 残りの引数は空白で連結して 1 コマンド
        cmds.append(" ".join(tail))
    return opts, ssh_args, host, cmds


def main(argv):
    opts, ssh_args, host, cmds = parse_args(argv)
    ssh = ["ssh", "-tt", "-o", "StrictHostKeyChecking=accept-new", *ssh_args, host]

    if not cmds:  # コマンドなし: 通常の対話 ssh
        sess = Session(ssh, opts.idle, opts.debug)
        return sess.interact()

    sess = Session(ssh, opts.idle, opts.debug, markers=True,
                   plain=opts.plain, welcome=not opts.no_welcome, prompt=not opts.no_prompt)

    rc = 0
    try:
        sess.handshake()
        sess.welcome()
        for c in cmds:
            rc = sess.run(c)
            if rc != 0 and not opts.keep_going:
                break
        if opts.stay:
            return sess.interact()
        sess.close()
        return rc
    except EOFError:
        # ssh / リモートシェルが先に終了した (認証失敗、コマンド内 exit など)
        return sess.reap()
    except Timeout as e:
        sys.stderr.write(f"sshauto.py: idle timeout ({e})\n")
        sess.kill()
        return EXIT_TIMEOUT
    except KeyboardInterrupt:
        sess.kill()
        return 130


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
```

---

### 8. bash スクリプトの書き方

#### shebang で対話シェルとして実行する

スクリプトを **対話シェル (`bash -i`) で `source` する** 形で実行する。`~/.bashrc` の alias や関数 (下の `ll` など) が、そのままスクリプト内で使える。

- `env -S` : shebang の引数を分割して渡す
- `set -eu` : エラーと未定義変数で止まる
- `set +m` : ジョブ制御を切る (ジョブの通知が混ざらない)
- `shopt -s lastpipe` : パイプの最後のコマンドを現在のシェルで実行する (`while read` で変数が残る)
- `shopt -s extglob` : 拡張 glob を使えるようにする

端末がない場所 (cron や `ssh host script`) で実行すると、`cannot set terminal process group` と `no job control in this shell` の警告が stderr に出る。動作には影響しない。

```bash:shebang (alias を使えるスクリプト)
#!/usr/bin/env -S bash -ic 'source "$0"'
set -eu
set +m; shopt -s lastpipe
shopt -s extglob

ll
```

#### Bash Argument Parsing Template

Python の `argparse` のように、**ショートオプション (`-f`)**、**ロングオプション (`--file`)**、**値の割り当て (`--file=test.txt` や `--file test.txt`)**、そして **ヘルプ** を処理できる、移植性の高い Bash のボイラープレート。

外部コマンドの `getopt` は環境 (BSD vs GNU) によって挙動が違うので、互換性を重視してビルトインの `while` と `case` で回すのが正解だ。

次の呼び出しを処理できる。

```bash:処理できる呼び出し方
script.sh -v --name=Gemini input.txt          # --name=値 形式
script.sh --verbose --name Gemini input.txt   # --name 値 形式
script.sh -- -file-starting-with-dash         # -- 以降はすべて位置引数
```

次は **処理できない** (エラーになる)。

```bash:未対応の呼び出し方
script.sh -vn Gemini input.txt   # ショートオプションの連結 → "Unknown option -vn"
script.sh -n -v                  # 値が "-" で始まる → "Argument for -n is missing"
```

連結は構造が複雑になるので、シンプルさを優先して見送った (`-v -n Gemini` と分けて書く)。必要なら `case` の前に `-[a-z][a-z]*)` を分解する処理を足せば拡張できる。

```bash:テンプレート本体
#!/bin/bash
set -euo pipefail

# 1. デフォルト値の設定
VERBOSE=false
TARGET_NAME="Guest"
OUTPUT_FILE=""
POSITIONAL_ARGS=()

# 2. ヘルプメッセージの定義
usage() {
    cat <<EOF
Usage: $(basename "${BASH_SOURCE[0]}") [OPTIONS] [ARGUMENTS]

Description:
  Pythonのargparse的なパラメータ解析を行うBashスクリプトのテンプレート。

Options:
  -n, --name NAME    名前を指定する (Default: Guest)
  -o, --output FILE  出力ファイルを指定する
  -v, --verbose      詳細ログを出力する
  -h, --help         このヘルプを表示する

Examples:
  $(basename "${BASH_SOURCE[0]}") --name="Gemini" -v input.dat
EOF
    exit 1
}

# 3. パラメータ解析ループ
parse_args() {
    while [[ $# -gt 0 ]]; do
        case "$1" in
            # --- フラグ (値なし) ---
            -h|--help)
                usage
                ;;
            -v|--verbose)
                VERBOSE=true
                shift
                ;;
            
            # --- 値付き引数 (-o val / --output=val / --output val) ---
            -n|--name)
                # "-n val" 形式
                if [[ -n "${2:-}" && ! ${2:-} =~ ^- ]]; then
                    TARGET_NAME="$2"
                    shift 2
                else
                    echo "Error: Argument for $1 is missing" >&2
                    exit 1
                fi
                ;;
            --name=*)
                # "--name=val" 形式
                TARGET_NAME="${1#*=}"
                shift
                ;;
            
            -o|--output)
                if [[ -n "${2:-}" && ! ${2:-} =~ ^- ]]; then
                    OUTPUT_FILE="$2"
                    shift 2
                else
                    echo "Error: Argument for $1 is missing" >&2
                    exit 1
                fi
                ;;
            --output=*)
                OUTPUT_FILE="${1#*=}"
                shift
                ;;

            # --- オプション終了 ---
            --)
                shift
                POSITIONAL_ARGS+=("$@")
                break
                ;;
            
            # --- 未知のオプション ---
            -*|--*)
                echo "Error: Unknown option $1" >&2
                usage
                ;;
            
            # --- 位置引数 (Positional Arguments) ---
            *)
                POSITIONAL_ARGS+=("$1")
                shift
                ;;
        esac
    done
}

# メイン処理実行
main() {
    parse_args "$@"
    
    # 位置引数を再セット (必要であれば)
    set -- "${POSITIONAL_ARGS[@]}"

    # --- デバッグ出力 (動作確認用) ---
    echo "--- Config ---"
    echo "VERBOSE     : ${VERBOSE}"
    echo "TARGET_NAME : ${TARGET_NAME}"
    echo "OUTPUT_FILE : ${OUTPUT_FILE:-<none>}"
    echo "POSITIONAL  : ${POSITIONAL_ARGS[*]}"
    echo "--------------"

    # ここにロジックを書く
    if [[ "$VERBOSE" == true ]]; then
        echo "Verbose mode is ON. Processing..."
    fi
}

main "$@"
```

---

### 9. 文字列処理

#### 拡張 glob

拡張グロブ (拡張ワイルドカード) を有効にし、`!(pattern)` や `@(a|b)`、`+([0-9])` (数字の 1 回以上) など、正規表現に近いパターンでファイルや文字列を簡潔に指定できるようにする。パラメータ展開の例で使う。

```bash:拡張Glob
shopt -s extglob
```

#### パラメータ展開 (Parameter Expansion)

外部コマンドを呼ばずに bash だけで置換できる。**速い** のが利点。

| 書式 | 動作 |
| --- | --- |
| `${var/パターン/置換}` | 文字列全体の中で、最初の 1 箇所だけを置換 |
| `${var//パターン/置換}` | すべて置換 (正規表現の `g` オプションと同じ) |

```bash:パラメータ展開(Parameter Expansion)
shopt -s extglob
var=$'スコア: 100点 20回\nスコア: 20点'
echo "${var/+([0-9])/99}"
echo "${var//+([0-9])/99}" # 正規表現の g オプションと同じ
echo "${var//$'\n'/ }" # 改行文字は $'\n' で表現
```

```text:実行結果
スコア: 99点 20回
スコア: 20点
スコア: 99点 99回
スコア: 99点
スコア: 100点 20回 スコア: 20点
```

最初の例が「文字列全体で最初の 1 箇所だけ」になっている点に注意 (1 行目の `100` だけが `99` になり、2 行目は変わらない)。

#### パラメータ展開よりも遅くていいなら perl -pe 一択

正規表現を本格的に使うなら perl のほうが素直。`-p` は 1 行ずつ読み、処理して出力する。

**パラメータ展開との違い**: perl は **1 行ごと** に処理するので、`s/…/…/` (g なし) でも **各行の最初の 1 箇所** が置換される。

```bash:perl -pe で同じ置換をする
echo -e "スコア: 100点 20回\nスコア: 20点"
echo -e "スコア: 100点 20回\nスコア: 20点" | perl -pe 's/[0-9]+/99/'
echo -e "スコア: 100点 20回\nスコア: 20点" | perl -pe 's/[0-9]+/99/g'
echo -e "スコア: 100点 20回\nスコア: 20点" | perl -pe 's/[0-9]+/99/g' | perl -pe 's/\n/ /g'; echo
```

```text:実行結果
スコア: 100点 20回
スコア: 20点
スコア: 99点 20回
スコア: 99点
スコア: 99点 99回
スコア: 99点
スコア: 99点 99回 スコア: 99点
```

最後の例は、各行の改行を空白に変えて 1 行にする。出力の末尾に改行が付かないので、最後に `echo` で改行する。

---

### 10. 環境設定のメモ

#### SSH 秘密鍵のパーミッション

秘密鍵は、自分だけが読み書きできる状態にしておく (`g` `o` に権限があると、ssh が鍵を拒否する)。

```bash:id_rsa (秘密鍵のパーミッションを 600 にする)
chmod u=rw,g=,o= ~/.ssh/id_rsa
```

#### hosts と dig

hosts に名前を登録しておくと、DNS を引かずに解決できる。Windows の場合は `C:\Windows\System32\drivers\etc\hosts` に書く。`dig` は DNS サーバーを指定して直接引くので、hosts や手元のリゾルバの影響を受けずに確認できる (`bind9-dnsutils` パッケージ)。

```text:hosts に追記する
# /etc/hosts (C:\Windows\System32\drivers\etc\hosts) に追記
8.8.8.8 dns.google
8.8.4.4 dns.google
```

```bash:DNS (dig:bind9-dnsutils)
dig @8.8.8.8 dns.google
dig +short @8.8.8.8 dns.google
dig +cdflag @8.8.8.8 dns.google
```

- `dig +short` : 答えだけを表示する
- `dig +cdflag` : DNSSEC の検証を無効にして問い合わせる (検証失敗でも答えを見たいとき)

#### sudo をパスワード無しにする

`/etc/sudoers.d/90-nopasswd` に、指定ユーザーの `NOPASSWD` 行を作る。ファイルがなければ新規作成、あって行がなければ追記、すでにあれば何もしない。最後にパーミッションを `0440` にする。

**注意** : そのユーザーは、パスワード無しで root 権限を取れるようになる。自分専用の環境でだけ使うこと。

```bash:sudo パスワード無しにする
_() {
    local u="$1"; \
    sudo_filename="/etc/sudoers.d/90-nopasswd"; \
    local c="$u ALL=(ALL) NOPASSWD: ALL"; \
    if [[ ! -f "$sudo_filename" ]]; then \
        echo "$c" | sudo tee "$sudo_filename" >/dev/null; \
        echo "Created: $sudo_filename"; \
    elif ! sudo grep -q "^$u .*NOPASSWD: ALL" "$sudo_filename"; then \
        echo "$c" | sudo tee -a "$sudo_filename" >/dev/null; \
        echo "Appended to: $sudo_filename"; \
    else \
        echo "Already exists."; \
    fi; \
    sudo chmod 0440 "$sudo_filename"; \
}; \
_ $(whoami) # 関数呼び出し
```

#### yazi のインストール

ターミナルのファイルマネージャー。apt のリポジトリを追加してから入れる。

```bash:yaziインストール その1 リポジトリの追加
\curl -fsSL https://yazi-rs.github.io/builds/yazi-keyring.gpg | sudo tee /usr/share/keyrings/yazi-keyring.gpg >/dev/null
echo 'deb [signed-by=/usr/share/keyrings/yazi-keyring.gpg] https://yazi-rs.github.io/builds/ stable main' | sudo tee /etc/apt/sources.list.d/yazi.list >/dev/null
sudo apt update
```

```bash:yaziインストール その2
sudo apt install yazi
```

#### curl でダウンロード (webget)

- `-J` : サーバーが指示するファイル名で保存する (Content-Disposition)
- `-O` : URL のファイル名で保存する
- `-L` : リダイレクトを追う
- `-w "%{filename_effective}\n"` : 保存したファイル名を表示する

```bash:webget (curl でダウンロードする alias)
alias webget='\curl -JOL -w "%{filename_effective}\n"'
```

#### 有名フォント

Hack と源柔ゴシックを合成したプログラミングフォント **白源 (はくげん／HackGen)**。

- https://github.com/yuru7/HackGen/releases
- **Nerd Fonts 合成版**: `HackGen_NF_v2.10.0.zip` (Nerd Fonts のアイコン類を含む。端末のプロンプトにアイコンを使うならこちら)

#### C-Z 黙らせる

```bash:Ctrl-Z無効化
if [[ -t 0 ]]; then
  stty susp undef
  bind -r '\C-z'
fi
```
