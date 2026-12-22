## ssh cli

```python:ssh_cli.py
#!/usr/bin/env python3
# /// script
# dependencies = [
#   "cryptography",
#   "qrcode",
# ]
# ///
"""
目的: サーバーEd25519署名を検証し、安全にPinggy経由のSSHセッションを確立する。
機能: サーバー署名検証、poll=1によるURL取得、個別排他tmux、パススルー自動有効化、
      サーバーへの自動接続依頼(サーバーX25519鍵宛てに暗号化・Ed25519署名付き・nonce照合・
      再送のたびに暗号化し直し)、再接続時の継続的リサイズ補正、
      通知されたsshdホスト鍵のピン留め(中間者攻撃対策)、
      切断後の端末リセットと画面クリア。

更新履歴:
001 2026-05-26 初版 (recv_msg.py 外部連携版)
002 2026-05-26 recv_msg.py 組み込みによる単一ファイル化
003 2026-05-26 再接続時に鍵を再生成しないように修正
004 2026-08-31 公開鍵の UTF-8 QRコード表示機能を追加
005 2026-08-31 X25519 移行および単一スクリプト化 (PEP 723 対応)
006 2026-10-05 trzsz/tssh ダウンロード保存先パス自動指定機能を追加
007 2026-10-10 サーバーEd25519公開鍵引数の必須化と署名検証機能の追加
008 2026-10-19 古いキャッシュURL破棄と最新Pinggy URL自動追従の実装
009 2026-10-20 tmuxセッション個別排他名(pg_<topic>)への動的アタッチ対応
010 2026-10-25 再接続時のtmuxリサイズ初期化(window-size latest, aggressive-resize, attach -d)
011 2026-10-26 デッドロック解消(現行URL優先再試行+Keepalive追加)
012 2026-10-26 ntfy poll=1 パラメータ追加による無限ストリームブロック解消
013 2026-10-29 yazi/Sixelプレビュー用tmuxパススルー自動有効化(allow-passthrough on)
014 2026-11-04 サーバーへの自動接続依頼(nonce付き)、指紋表示、SIGWINCH遅延送信
015 2026-11-04 resize-window -A がwindow-sizeをmanual固定する問題を修正
                (ループ廃止、attach前にwindow単位のwindow-size上書きを解除)
016 2026-11-04 通知のホスト鍵を一時known_hostsに書き出して厳格検証(StrictHostKeyChecking=yes)、
                --allow-unpinned 追加、nonce無し通知をフォールバック候補として受理
017 2026-11-04 接続依頼にEd25519識別鍵の署名を付与(サーバー鍵・X25519鍵・nonceに束縛)、
                指紋を識別鍵基準に変更
018 2026-11-04 接続依頼本文をサーバーX25519鍵宛てに暗号化。--server-pubkey を
                Ed25519+X25519の64B連結形式に変更(旧形式は非互換)
019 2026-11-04 接続依頼を再送のたびに組み直し(使い捨て鍵とIVを毎回更新)し、
                同一暗号文が並ぶことを防止
020 2026-11-05 切断後(通信5秒以上持続時)に端末モード(代替画面・マウス等)を解除して
                画面を消してから再接続処理に入る。termios保存/復元を追加。
                リサイズ補正を固定3回から30秒間の毎秒送信へ変更し、
                tsshのラッパー経由でも届くようフォアグラウンドのプロセス
                グループへSIGWINCHを送る
021 2026-11-09 X11フォワーディング対応(既定で有効。-X相当。--x11-trusted で -Y、
                --no-x11 で無効化、-X/-Yの直接指定も可)。
                SSH圧縮(Compression=yes)を既定で有効化(X11描画の転送量削減)
                tmux再アタッチ時にDISPLAY/XAUTHORITYを更新対象に追加
022 2026-11-12 接続不能時(code=16)および現行URL再試行失敗時に古いURLを破棄して
                新規接続依頼へ移行するよう修正。~/.ssh/config自動作成による警告抑止。
023 2026-11-12 サーバー公開鍵のHex(128文字英数字)自動判別入力に対応。記号なしでコピー可能に。
033 2026-11-23 クリップボードブリッジ追加。接続中だけ手元のクリップボードを返すHTTPサーバーを
                127.0.0.1で起動し、ssh -R でリモートの接続ごとに一意なUnixソケットへ転送する。
                ソケットの場所はtmuxの @clip_sock に設定(.tmux.confの「Paste from Windows」が利用)。
                --no-clip で無効化。terminal-features/overridesを添字指定にし再接続時の重複を解消
038 2026-12-21 tsshの使用を廃止しOpenSSHのsshに固定。tsshはセル寸法を8x8px固定で送るため、
                リモートのyazi等のSixel画像が小さくなっていた。trzsz転送は使えなくなる
                (--download-path は互換のため受け取るが無視)。接続不能の判定は LocalCommand の印で行う
037 2026-12-15 表層tmuxに専用の空キーテーブルを設定。サーバー側のrootキー割り当て(C-z等)が
                表層で効いて内側tmuxに届かない問題を、.tmux.confの版によらず解消
036 2026-12-15 表層tmuxのprefixをNoneからCtrl+\\に変更(内側tmuxのC-zと使い分ける)
035 2026-12-12 ローカルポートフォワーディング(-L / --local-forward、既定なし・複数指定可)に正式対応。
                SSHオプションをhostより前に配置するよう修正(OpenSSHフォールバック時の互換性確保)
034 2026-12-01 クライアント鍵をEd25519にし、使い捨てSSHログイン鍵として -i で渡す(QRの鍵=SSH公開鍵)。
                接続情報の復号用X25519秘密鍵はシードから導出する。サーバーが承認時に authorized_keys へ追記する
032 2026-11-21 サーバー通知のポート開設時刻・TTLを利用し期限内の無駄な再発行を防止。記憶したデフォルトゲートウェイへのping疎通確認(約3秒)と回復待機(10秒)を追加し、未回復時はエラー停止
031 2026-11-19 表層tmuxのマウス無効化(mouse off)による内側tmuxへのマウス入力透過、
                およびOSC 52クリップボード転送の有効化(set-clipboard, terminal-features)
030 2026-11-17 承認済みセッションの自動再接続(サーバー再送の受信+再開依頼)。失敗時のみスマホ承認(QR)へ
029 2026-11-17 v5の承認待ちで古い通知を読まない(QR発行時刻以降のみ取得)・復号不能な通知は無視
028 2026-11-16 --server-pubkey 省略可(v5)。QRにクライアント鍵・nonce・期限・使い捨て秘密値のみ載せ、
                スマホが登録済みサーバーへ承認を送る。接続情報は秘密値で保護されて返る
027 2026-11-15 429受信時は30秒待機して再試行
026 2026-11-15 終了時にサーバーへ切断通知(DH共有鍵で暗号化、鍵保持者のみ作成可)
025 2026-11-15 sshの正常終了(終了コード0)では再接続せずに終了する
024 2026-11-14 --phone 追加(tsshが無い環境ではsshへフォールバック)。サーバーへ直接依頼せず、スマホ(生体認証署名)が読み取る
                承認用QR(サーバー受けトピック・サーバーX25519鍵・クライアント鍵・nonce・
                有効期限90秒)を表示する。期限切れごとにnonceとQRを更新する
"""

import atexit
import base64
import hashlib
import http.server
import json
import os
import re
import secrets
import shlex
import shutil
import signal
import socket
import struct
import subprocess
import sys
import tempfile
import threading
import time
import urllib.request

try:
    import termios
except ImportError:  # Windows には termios が無い
    termios = None

from cryptography.exceptions import InvalidSignature
from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import ed25519, x25519
from cryptography.hazmat.primitives.ciphers.aead import AESGCM
from cryptography.hazmat.primitives.kdf.hkdf import HKDF

RETRY_INTERVAL = 3
WAIT_POLL_INTERVAL = 6  # ntfy.sh の429(約1リクエスト/5秒)回避
RATE_LIMIT_WAIT = 30  # 429を受けたときの待機秒
URL_PATTERN = re.compile(r"^tcp://([^:|]+):(\d+)$")
HOSTKEY_PATTERN = re.compile(r"^ssh-ed25519 [A-Za-z0-9+/]+={0,2}$")
NTFY_BASE_URL = "https://ntfy.sh"
HKDF_INFO = b"pinggy-ssh-x25519"
REQUEST_HKDF_INFO = b"pinggy-req-x25519"
REQUEST_AAD = b"pinggy-req-v3"
BYE_HKDF_INFO = b"pinggy-bye-x25519"
BYE_AAD = b"pinggy-bye-v1"
BYE_HKDF_INFO_V5 = b"pinggy-bye-v5"
RESUME_HKDF_INFO = b"pinggy-resume-v5"
RESUME_AAD = b"pinggy-resume-v5"
RESUME_TIMEOUT = 90  # 自動再開を待つ秒数。過ぎたらスマホ承認(QR)へ切り替える
RESUME_RESEND_SECONDS = 30
V5_HKDF_INFO = b"pinggy-ssh-v5"
V5_AAD = b"pinggy-ssh-v5"
REQUEST_SIGN_PREFIX = "pinggy-req-v1"
REQUEST_RESEND_SECONDS = 60
PHONE_QR_LIFETIME = 90
PHONE_QR_REFRESH_MARGIN = 5
RESIZE_KICK_INTERVAL = 1.0
RESIZE_KICK_SECONDS = 30.0
QUICK_FAIL_SECONDS = 5.0
CONNECT_TIMEOUT_SECONDS = 15
CONNECT_FAIL_CODE = 16  # 接続・認証が成立しないまま ssh が失敗したことを表す(ssh 自体は切断時と同じ 255 を返す)
PINGGY_TTL_SECONDS = 3600
CLIP_READ_TIMEOUT = 10  # 手元クリップボード読み取りコマンドのタイムアウト秒
CLIP_REMOTE_DIR = "/tmp"  # リモート側Unixソケットの置き場(sshdのStreamLocalBindMaskで本人のみ可)
CURRENT_URL_MAX_RETRIES = 3  # ポート期限内かつGW疎通OK時の現行URL連続再試行上限
GW_PING_CHECK_SECONDS = 3.0  # 切断時のGW ping疎通確認時間(約3秒)
GW_RECOVERY_WAIT_SECONDS = 10.0  # GW不通時の回復待機上限(10秒)
GW_PING_STEP_SECONDS = 1.0  # 1回のpingプローブのタイムアウト/間隔
# 切断で取り残された端末状態を戻して画面を消す(スクロールバックは消さない)
TERM_RESET_SEQUENCE = (
    "\x1b[?1049l"  # 代替画面を抜ける
    "\x1b[?1000l\x1b[?1002l\x1b[?1003l"  # マウス追跡を解除
    "\x1b[?1005l\x1b[?1006l\x1b[?1015l"  # マウス座標形式を解除
    "\x1b[?1004l"  # フォーカス通知を解除
    "\x1b[?2004l"  # bracketed paste を解除
    "\x1b[?25h"  # カーソルを表示
    "\x1b[?1l\x1b>"  # カーソルキー・テンキーを通常モードへ
    "\x1b[?6l\x1b[?7h"  # 原点モード解除・自動折り返しを有効化
    "\x0f\x1b(B"  # 文字セットを ASCII へ
    "\x1b[0 q"  # カーソル形状を既定へ
    "\x1b[0m\x1b[r"  # 属性とスクロール領域を初期化
    "\x1b[2J\x1b[H"  # 画面を消してホームへ
)


def parse_server_pubkey(key_str: str) -> tuple:
    ret_keys = (None, None, "")
    try:
        s = key_str.strip()
        raw_bytes = None
        # Hex (128文字英数字) または Base64
        if len(s) == 128 and all(c in "0123456789abcdefABCDEF" for c in s):
            raw_bytes = bytes.fromhex(s)
            canonical_key = s.lower()
        else:
            pad = "=" * ((4 - len(s) % 4) % 4)
            raw_bytes = base64.urlsafe_b64decode(s + pad)
            canonical_key = s

        if len(raw_bytes) != 64:
            raise ValueError(
                f"鍵長不正 (期待値: 64B[Ed25519+X25519], 実測: {len(raw_bytes)}B)"
            )
        ret_keys = (
            ed25519.Ed25519PublicKey.from_public_bytes(raw_bytes[:32]),
            x25519.X25519PublicKey.from_public_bytes(raw_bytes[32:]),
            canonical_key,
        )
    except Exception as e:
        raise RuntimeError(f"サーバー公開鍵の解析失敗: {e}")
    return ret_keys


def generate_keys() -> tuple:
    """使い捨てのEd25519鍵を作る。公開鍵(QRに載せる)はそのままSSHログイン鍵になり、
    接続情報の復号にはシード(SHA-512の前半32B)から得たX25519秘密鍵を使う。
    戻り値は (X25519秘密鍵, 公開鍵Base64, トピック, Ed25519秘密鍵)"""
    ret_keys = (None, "", "", None)
    try:
        ssh_priv = ed25519.Ed25519PrivateKey.generate()
        seed = ssh_priv.private_bytes(
            encoding=serialization.Encoding.Raw,
            format=serialization.PrivateFormat.Raw,
            encryption_algorithm=serialization.NoEncryption(),
        )
        priv_key = x25519.X25519PrivateKey.from_private_bytes(hashlib.sha512(seed).digest()[:32])
        pub_bytes = ssh_priv.public_key().public_bytes(
            encoding=serialization.Encoding.Raw,
            format=serialization.PublicFormat.Raw,
        )
        pub_b64 = base64.urlsafe_b64encode(pub_bytes).decode("ascii")
        topic = hashlib.sha256(pub_b64.encode("ascii")).hexdigest()[:32]
        ret_keys = (priv_key, pub_b64, topic, ssh_priv)
    except Exception as e:
        raise RuntimeError(f"鍵生成エラー: {e}")
    return ret_keys


def generate_identity() -> tuple:
    ret_ident = (None, "")
    try:
        id_priv = ed25519.Ed25519PrivateKey.generate()
        pub_bytes = id_priv.public_key().public_bytes(
            encoding=serialization.Encoding.Raw,
            format=serialization.PublicFormat.Raw,
        )
        id_b64 = base64.urlsafe_b64encode(pub_bytes).decode("ascii")
        ret_ident = (id_priv, id_b64)
    except Exception as e:
        raise RuntimeError(f"識別鍵生成エラー: {e}")
    return ret_ident


def build_request_topic(server_key_str: str) -> str:
    ret_topic = hashlib.sha256(
        ("req:" + server_key_str.strip()).encode("ascii")
    ).hexdigest()[:32]
    return ret_topic


def fingerprint(pubkey: str) -> str:
    ret_fp = hashlib.sha256(pubkey.encode("ascii")).hexdigest()[:16]
    return ret_fp


def build_phone_qr_payload_v5(pub_b64: str, nonce: str, exp: int, secret: bytes) -> str:
    ret_text = ""
    try:
        ret_text = json.dumps(
            {
                "v": 5,
                "k": "cli",
                "ck": pub_b64,
                "n": nonce,
                "exp": exp,
                "s": base64.urlsafe_b64encode(secret).decode("ascii").rstrip("="),
            },
            separators=(",", ":"),
        )
    except Exception as e:
        raise RuntimeError(f"承認QR生成エラー: {e}")
    return ret_text


def build_phone_qr_payload(
    req_topic: str,
    server_x_pub: x25519.X25519PublicKey,
    pub_b64: str,
    nonce: str,
    exp: int,
) -> str:
    ret_text = ""
    try:
        sk = base64.urlsafe_b64encode(
            server_x_pub.public_bytes(
                encoding=serialization.Encoding.Raw,
                format=serialization.PublicFormat.Raw,
            )
        ).decode("ascii")
        ret_text = json.dumps(
            {"v": 4, "st": req_topic, "sk": sk, "ck": pub_b64, "n": nonce, "exp": exp},
            separators=(",", ":"),
        )
    except Exception as e:
        raise RuntimeError(f"承認QR生成エラー: {e}")
    return ret_text


def display_qr_code(data: str) -> None:
    ret = None
    try:
        try:
            import qrcode

            qr = qrcode.QRCode(
                version=None,
                error_correction=qrcode.constants.ERROR_CORRECT_L,
                box_size=1,
                border=1,
            )
            qr.add_data(data)
            qr.make(fit=True)
            qr.print_ascii(out=sys.stderr, tty=sys.stderr.isatty())
        except ImportError:
            qrencode_bin = shutil.which("qrencode")
            if not qrencode_bin:
                raise RuntimeError("QR表示にはqrcodeモジュールまたはqrencodeが必要だ")
            res = subprocess.run(
                [qrencode_bin, "-t", "UTF8", "-l", "L", "-m", "1", data],
                stdout=subprocess.PIPE,
                stderr=subprocess.PIPE,
                text=True,
                check=True,
            )
            print(res.stdout, file=sys.stderr)
    except Exception as e:
        raise RuntimeError(f"QRコード出力エラー: {e}")
    return ret


def decrypt_and_verify(
    priv_key: x25519.X25519PrivateKey,
    srv_pub: ed25519.Ed25519PublicKey,
    enc_b64: str,
) -> str:
    ret_text = ""
    try:
        raw_data = base64.urlsafe_b64decode(enc_b64)
        if len(raw_data) < 108:
            raise ValueError(f"データ長不正 (最低108B必要, 実測: {len(raw_data)}B)")

        signature = raw_data[:64]
        signed_payload = raw_data[64:]
        try:
            srv_pub.verify(signature, signed_payload)
        except InvalidSignature:
            raise ValueError("サーバー署名検証失敗 (改ざんまたは送信者不一致)")

        ephem_pub_bytes = signed_payload[:32]
        nonce = signed_payload[32:44]
        ciphertext = signed_payload[44:]

        ephem_pub = x25519.X25519PublicKey.from_public_bytes(ephem_pub_bytes)
        shared_secret = priv_key.exchange(ephem_pub)
        aes_key = HKDF(
            algorithm=hashes.SHA256(),
            length=32,
            salt=None,
            info=HKDF_INFO,
        ).derive(shared_secret)

        plaintext = AESGCM(aes_key).decrypt(nonce, ciphertext, None)
        ret_text = plaintext.decode("utf-8")
    except Exception as e:
        raise RuntimeError(f"復号・検証エラー: {e}")
    return ret_text


def decrypt_with_secret(
    priv_key: x25519.X25519PrivateKey,
    secret: bytes,
    enc_b64: str,
) -> str:
    """v5: クライアント鍵+QRの秘密値で保護された接続情報を復号する"""
    ret_text = ""
    try:
        pad = "=" * ((4 - len(enc_b64) % 4) % 4)
        raw = base64.urlsafe_b64decode(enc_b64 + pad)
        if len(raw) < 32 + 12 + 16:
            raise ValueError(f"データ長不正 (実測: {len(raw)}B)")
        ephem_pub = x25519.X25519PublicKey.from_public_bytes(raw[:32])
        aes_key = HKDF(
            algorithm=hashes.SHA256(), length=32, salt=None, info=V5_HKDF_INFO
        ).derive(priv_key.exchange(ephem_pub) + secret)
        ret_text = AESGCM(aes_key).decrypt(raw[32:44], raw[44:], V5_AAD).decode("utf-8")
    except Exception as e:
        raise RuntimeError(f"復号エラー(v5): {e}")
    return ret_text


def build_request_body(
    server_key_str: str,
    server_x_pub: x25519.X25519PublicKey,
    id_priv: ed25519.Ed25519PrivateKey,
    id_b64: str,
    pub_b64: str,
    nonce: str,
) -> str:
    ret_body = ""
    try:
        sign_data = (
            f"{REQUEST_SIGN_PREFIX}|{server_key_str.strip()}|{id_b64}|{pub_b64}|{nonce}"
        ).encode("utf-8")
        sig = base64.urlsafe_b64encode(id_priv.sign(sign_data)).decode("ascii")
        plaintext = json.dumps(
            {"v": 3, "id": id_b64, "pub": pub_b64, "nonce": nonce, "sig": sig}
        ).encode("utf-8")

        eph_priv = x25519.X25519PrivateKey.generate()
        eph_pub_bytes = eph_priv.public_key().public_bytes(
            encoding=serialization.Encoding.Raw,
            format=serialization.PublicFormat.Raw,
        )
        aes_key = HKDF(
            algorithm=hashes.SHA256(),
            length=32,
            salt=None,
            info=REQUEST_HKDF_INFO,
        ).derive(eph_priv.exchange(server_x_pub))
        iv = os.urandom(12)
        ciphertext = AESGCM(aes_key).encrypt(iv, plaintext, REQUEST_AAD)
        ret_body = base64.urlsafe_b64encode(eph_pub_bytes + iv + ciphertext).decode(
            "ascii"
        )
    except Exception as e:
        raise RuntimeError(f"接続依頼の署名・暗号化エラー: {e}")
    return ret_body


def send_bye(
    req_topic: str,
    server_x_pub,
    priv_key: x25519.X25519PrivateKey,
    pub_b64: str,
    secret: bytes = b"",
) -> None:
    """終了をサーバーへ通知する。従来はクライアント静的鍵×サーバー鍵のDH共有鍵、v5は承認時の
    秘密値で暗号化するため、鍵/秘密値の保持者だけが作れる"""
    ret = None
    try:
        if secret:
            key = HKDF(
                algorithm=hashes.SHA256(), length=32, salt=None, info=BYE_HKDF_INFO_V5
            ).derive(secret)
        else:
            key = HKDF(
                algorithm=hashes.SHA256(), length=32, salt=None, info=BYE_HKDF_INFO
            ).derive(priv_key.exchange(server_x_pub))
        iv = os.urandom(12)
        plain = json.dumps({"bye": 1, "ts": int(time.time())}).encode("utf-8")
        ck_raw = base64.urlsafe_b64decode(pub_b64)
        body = base64.urlsafe_b64encode(
            ck_raw + iv + AESGCM(key).encrypt(iv, plain, BYE_AAD)
        ).decode("ascii")
        req = urllib.request.Request(
            f"{NTFY_BASE_URL}/{req_topic}",
            data=body.encode("utf-8"),
            headers={"Content-Type": "text/plain; charset=utf-8", "Title": "bye"},
            method="POST",
        )
        with urllib.request.urlopen(req, timeout=5) as resp:
            resp.read()
        print("[pinggy_ssh] 切断をサーバーへ通知した", file=sys.stderr)
    except Exception as e:
        print(f"[pinggy_ssh] 切断通知の送信失敗(無視): {e}", file=sys.stderr)
    return ret


def send_resume(
    st: str,
    pub_b64: str,
    secret: bytes,
    nonce: str,
) -> None:
    """承認済みセッションの再開をサーバーへ依頼する(承認時の秘密値で暗号化。スマホ承認は不要)"""
    ret = None
    try:
        key = HKDF(
            algorithm=hashes.SHA256(), length=32, salt=None, info=RESUME_HKDF_INFO
        ).derive(secret)
        iv = os.urandom(12)
        plain = json.dumps({"resume": 1, "n": nonce, "ts": int(time.time())}).encode("utf-8")
        body = base64.urlsafe_b64encode(
            base64.urlsafe_b64decode(pub_b64)
            + iv
            + AESGCM(key).encrypt(iv, plain, RESUME_AAD)
        ).decode("ascii")
        req = urllib.request.Request(
            f"{NTFY_BASE_URL}/{st}",
            data=body.encode("utf-8"),
            headers={"Content-Type": "text/plain; charset=utf-8", "Title": "resume"},
            method="POST",
        )
        with urllib.request.urlopen(req, timeout=10) as resp:
            resp.read()
    except Exception as e:
        raise RuntimeError(f"再開依頼の送信失敗: {e}")
    return ret


def send_connect_request(req_topic: str, body: str) -> None:
    ret = None
    try:
        req = urllib.request.Request(
            f"{NTFY_BASE_URL}/{req_topic}",
            data=body.encode("utf-8"),
            headers={
                "Content-Type": "text/plain; charset=utf-8",
                "Title": "connect request",
            },
            method="POST",
        )
        with urllib.request.urlopen(req, timeout=10) as resp:
            resp.read()
    except Exception as e:
        raise RuntimeError(f"接続依頼の送信失敗: {e}")
    return ret


def normalize_hostkey(hostkey: str, allow_unpinned: bool) -> tuple[bool, str]:
    ret = (False, "")
    try:
        if HOSTKEY_PATTERN.match(hostkey):
            ret = (True, hostkey)
        elif allow_unpinned:
            ret = (True, "")
    except Exception as e:
        raise RuntimeError(f"ホスト鍵検証エラー: {e}")
    return ret


def _parse_proc_net_route(content: str) -> str:
    """Linux /proc/net/route から最小メトリックのデフォルトゲートウェイ(IPv4)を取得する。"""
    ret_gw = ""
    try:
        best_metric = None
        for line in content.splitlines()[1:]:
            fields = line.split()
            if len(fields) < 8:
                continue
            dest, gw_hex, flags_hex, metric_str, mask = (
                fields[1],
                fields[2],
                fields[3],
                fields[6],
                fields[7],
            )
            if dest != "00000000" or mask != "00000000" or gw_hex == "00000000":
                continue
            if (int(flags_hex, 16) & 0x3) != 0x3:
                continue
            metric = int(metric_str)
            if best_metric is None or metric < best_metric:
                best_metric = metric
                # LP64環境でも確実に4バイトに変換するため "=I" を使う
                ret_gw = socket.inet_ntoa(struct.pack("=I", int(gw_hex, 16)))
    except Exception:
        ret_gw = ""
    return ret_gw


def detect_default_gateway() -> str:
    """現在のデフォルトゲートウェイアドレスを検出する。取得できない場合は空文字。"""
    ret_gw = ""
    try:
        if sys.platform.startswith("linux"):
            try:
                with open("/proc/net/route", "r", encoding="ascii") as fp:
                    ret_gw = _parse_proc_net_route(fp.read())
            except OSError:
                ret_gw = ""
            if not ret_gw:
                for cmd in (
                    ["ip", "-4", "route", "show", "default"],
                    ["ip", "-6", "route", "show", "default"],
                ):
                    try:
                        res = subprocess.run(
                            cmd,
                            stdout=subprocess.PIPE,
                            stderr=subprocess.DEVNULL,
                            text=True,
                            timeout=2.0,
                            check=False,
                        )
                    except OSError:
                        continue
                    if res.returncode == 0:
                        m = re.search(r"\bvia\s+([0-9a-fA-F:.]+)", res.stdout)
                        if m:
                            gw = m.group(1)
                            if gw.lower().startswith("fe80:"):
                                dm = re.search(r"\bdev\s+(\S+)", res.stdout)
                                if dm:
                                    gw = f"{gw}%{dm.group(1)}"
                            ret_gw = gw
                            break
        elif sys.platform == "darwin" or "bsd" in sys.platform:
            res = subprocess.run(
                ["route", "-n", "get", "default"],
                stdout=subprocess.PIPE,
                stderr=subprocess.DEVNULL,
                text=True,
                timeout=2.0,
                check=False,
            )
            if res.returncode == 0:
                m = re.search(r"^\s*gateway:\s*(\S+)", res.stdout, re.MULTILINE)
                if m:
                    cand = m.group(1)
                    if not cand.startswith("link#") and cand != "default":
                        ret_gw = cand
        elif os.name == "nt":
            res = subprocess.run(
                ["route", "print", "0.0.0.0"],
                stdout=subprocess.PIPE,
                stderr=subprocess.DEVNULL,
                text=True,
                timeout=2.0,
                check=False,
            )
            if res.returncode == 0:
                best_metric = None
                for m in re.finditer(
                    r"^\s*0\.0\.0\.0\s+0\.0\.0\.0\s+(\d+\.\d+\.\d+\.\d+)\s+\S+\s+(\d+)",
                    res.stdout,
                    re.MULTILINE,
                ):
                    metric = int(m.group(2))
                    if best_metric is None or metric < best_metric:
                        best_metric = metric
                        ret_gw = m.group(1)
    except Exception:
        ret_gw = ""
    return ret_gw


def ping_host_once(host: str, timeout_sec: float = GW_PING_STEP_SECONDS) -> bool:
    """対象ホストへ ping を 1 パケットだけ送り、疎通できたら True を返す。"""
    ret_ok = False
    try:
        if not host:
            return False
        if os.name == "nt":
            cmd = ["ping", "-n", "1", "-w", str(max(1000, int(timeout_sec * 1000))), host]
        elif sys.platform == "darwin":
            if ":" in host:
                ping6_bin = shutil.which("ping6") or "ping"
                cmd = [ping6_bin, "-c", "1", host]
            else:
                cmd = [
                    "ping",
                    "-c",
                    "1",
                    "-W",
                    str(max(1000, int(timeout_sec * 1000))),
                    host,
                ]
        else:
            cmd = ["ping", "-c", "1", "-W", str(max(1, int(round(timeout_sec)))), host]
        res = subprocess.run(
            cmd,
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
            timeout=max(2.0, timeout_sec + 1.5),
            check=False,
        )
        ret_ok = res.returncode == 0
    except Exception:
        ret_ok = False
    return ret_ok


def wait_gateway_ping(remembered_gw: str, max_seconds: float) -> tuple[bool, str]:
    """最大 max_seconds 秒間ゲートウェイへ ping を試行し、(疎通可否, 有効だったGW) を返す。"""
    ret = (False, remembered_gw)
    try:
        deadline = time.monotonic() + max_seconds
        while True:
            current_gw = detect_default_gateway()
            target_gw = current_gw if current_gw else remembered_gw
            if not target_gw:
                break
            t0 = time.monotonic()
            if ping_host_once(target_gw, GW_PING_STEP_SECONDS):
                ret = (True, target_gw)
                break
            now = time.monotonic()
            if now >= deadline:
                break
            sleep_sec = GW_PING_STEP_SECONDS - (now - t0)
            if sleep_sec > 0:
                time.sleep(min(sleep_sec, max(0.0, deadline - now)))
    except Exception:
        pass
    return ret


def remember_gateway(prev_gw: str, prev_pingable: bool) -> tuple[str, bool]:
    """オンライン時にデフォルトゲートウェイを記憶し、ping応答可能かベースライン確認する。"""
    ret = (prev_gw, prev_pingable)
    try:
        gw = detect_default_gateway()
        if not gw:
            return ret
        if gw == prev_gw and prev_pingable:
            return (gw, True)
        ok, _ = wait_gateway_ping(gw, GW_PING_CHECK_SECONDS)
        if ok:
            print(
                f"[pinggy_ssh] ゲートウェイを記憶した: {gw} (ping疎通確認済)",
                file=sys.stderr,
            )
            ret = (gw, True)
        else:
            print(
                f"[pinggy_ssh] ゲートウェイを記憶した: {gw} (ping応答なしのため疎通監視は無効)",
                file=sys.stderr,
            )
            ret = (gw, False)
    except Exception:
        pass
    return ret


def check_gateway_before_retry(
    gateway_ip: str, gateway_pingable: bool
) -> tuple[bool, str]:
    """切断時に約3秒のping疎通確認を行い、不通なら10秒間回復を待機する。"""
    ret = (True, gateway_ip)
    try:
        if not gateway_ip or not gateway_pingable:
            return ret
        ok, active_gw = wait_gateway_ping(gateway_ip, GW_PING_CHECK_SECONDS)
        if ok:
            return (True, active_gw)
        print(
            f"[pinggy_ssh] ゲートウェイ ({gateway_ip}) へのping疎通なし。{int(GW_RECOVERY_WAIT_SECONDS)}秒間回復を待機する...",
            file=sys.stderr,
        )
        ok, active_gw = wait_gateway_ping(gateway_ip, GW_RECOVERY_WAIT_SECONDS)
        if ok:
            print(
                f"[pinggy_ssh] ゲートウェイ ({active_gw}) の疎通回復を確認した。",
                file=sys.stderr,
            )
            ret = (True, active_gw)
        else:
            ret = (False, gateway_ip)
    except Exception:
        pass
    return ret


def fetch_ntfy_url(
    priv_key: x25519.X25519PrivateKey,
    srv_pub: ed25519.Ed25519PublicKey,
    topic: str,
    nonce: str,
    allow_unpinned: bool,
    secret: bytes = b"",
    since: str = "all",
    extra_nonces: tuple = (),
    exclude: tuple = (),
) -> tuple[str, int, str, str, int, int]:
    ret_val = ("", 0, "", "", 0, PINGGY_TTL_SECONDS)
    try:
        url = f"{NTFY_BASE_URL}/{topic}/json?poll=1&since={since}"
        req = urllib.request.Request(url)
        matched = []
        fallback = []
        raw_msg_count = 0
        last_error = ""

        with urllib.request.urlopen(req, timeout=10) as resp:
            for line in resp:
                line_str = line.decode("utf-8").strip()
                if not line_str:
                    continue
                try:
                    msg = json.loads(line_str)
                    if msg.get("event", "message") != "message":
                        continue
                    raw_msg_count += 1
                    enc_body = msg.get("message", "")
                    if secret:
                        dec_body = decrypt_with_secret(priv_key, secret, enc_body)
                    else:
                        dec_body = decrypt_and_verify(priv_key, srv_pub, enc_body)
                    parts = dec_body.split("|")
                    got_nonce = parts[1] if len(parts) > 1 else ""
                    got_hostkey = parts[2] if len(parts) > 2 else ""
                    got_st = parts[3] if len(parts) > 3 else ""
                    got_opened_at = 0
                    if len(parts) > 4 and parts[4].isdigit():
                        got_opened_at = int(parts[4])
                    elif isinstance(msg.get("time"), int) and msg["time"] > 0:
                        got_opened_at = int(msg["time"])
                    got_ttl = PINGGY_TTL_SECONDS
                    if len(parts) > 5 and parts[5].isdigit() and int(parts[5]) > 0:
                        got_ttl = int(parts[5])
                    m = URL_PATTERN.match(parts[0])
                    if not m:
                        continue
                    ok, pinned = normalize_hostkey(got_hostkey, allow_unpinned)
                    if not ok:
                        last_error = "通知にピン留め用ホスト鍵が含まれていない"
                        continue
                    if got_opened_at > 0 and time.time() - got_opened_at >= got_ttl:
                        last_error = "通知されたポートは有効期限切れ"
                        continue
                    item = (
                        m.group(1),
                        int(m.group(2)),
                        pinned,
                        got_st,
                        got_opened_at,
                        got_ttl,
                    )
                    if exclude and (item[0], item[1]) == tuple(exclude):
                        continue  # 既に接続に失敗した古いURLは採用しない
                    if not nonce or got_nonce == nonce or got_nonce in extra_nonces:
                        matched.append(item)
                    elif not got_nonce:
                        fallback.append(item)
                except json.JSONDecodeError:
                    continue
                except RuntimeError as err:
                    if secret:
                        # v5: 古い接続や他者の通知は今回の秘密値で復号できないのが正常。無視する
                        raw_msg_count -= 1
                        continue
                    last_error = str(err)
                    continue

        candidates = matched if matched else fallback
        if candidates:
            ret_val = candidates[-1]
        else:
            if raw_msg_count > 0 and last_error:
                raise RuntimeError(
                    f"ntfyに {raw_msg_count}件受信したが採用不可: {last_error}"
                )
            raise RuntimeError(
                f"サーバー承認待ち (topic={topic}, 受信件数: {raw_msg_count})"
            )
    except Exception as e:
        raise RuntimeError(f"{e}")
    return ret_val


X11_FLAGS = ("-X", "-Y", "-XY", "-YX")


def is_x11_requested(extra_args: list[str]) -> bool:
    ret = False
    try:
        ret = any(a in X11_FLAGS for a in extra_args) or any(
            a.lower() == "forwardx11=yes" for a in extra_args
        )
    except Exception as e:
        raise RuntimeError(f"X11指定判定エラー: {e}")
    return ret


def read_local_clipboard() -> str:
    """手元PCのクリップボードを文字列で返す。読めなければ例外。"""
    ret = ""
    is_wsl = False
    if sys.platform.startswith("linux"):
        try:
            with open("/proc/version", encoding="utf-8", errors="replace") as f:
                is_wsl = "microsoft" in f.read().lower()
        except OSError:
            pass
    ps_script = (
        "[Console]::OutputEncoding = [System.Text.Encoding]::UTF8; "
        "[Console]::Out.Write((Get-Clipboard -Raw))"
    )
    candidates = []
    if os.name == "nt":
        candidates.append(["powershell.exe", "-NoProfile", "-Command", ps_script])
    elif is_wsl:
        candidates.append(
            [
                "/mnt/c/Windows/System32/WindowsPowerShell/v1.0/powershell.exe",
                "-NoProfile",
                "-Command",
                ps_script,
            ]
        )
    elif sys.platform == "darwin":
        candidates.append(["pbpaste"])
    else:
        candidates += [
            ["wl-paste", "--no-newline"],
            ["xclip", "-selection", "clipboard", "-o"],
            ["xsel", "--clipboard", "--output"],
        ]
    last_err = "クリップボード読み取りコマンドが見つからない"
    for cand in candidates:
        if not (os.path.isabs(cand[0]) and os.path.exists(cand[0])) and not shutil.which(cand[0]):
            continue
        try:
            res = subprocess.run(
                cand,
                stdin=subprocess.DEVNULL,
                capture_output=True,
                timeout=CLIP_READ_TIMEOUT,
            )
        except (OSError, subprocess.TimeoutExpired) as e:
            last_err = f"{cand[0]}: {e}"
            continue
        if res.returncode != 0:
            last_err = f"{cand[0]}: 終了コード {res.returncode}"
            continue
        ret = res.stdout.decode("utf-8", errors="replace").replace("\r\n", "\n")
        return ret
    raise RuntimeError(last_err)


class _ClipHandler(http.server.BaseHTTPRequestHandler):
    """GET /clip に手元のクリップボードを返すだけのハンドラ。"""

    def do_GET(self) -> None:  # noqa: N802 (http.server の規約)
        if self.path != "/clip":
            self.send_error(404)
            return
        try:
            body = read_local_clipboard().encode("utf-8")
        except Exception as e:
            self.send_error(500, explain=str(e))
            return
        self.send_response(200)
        self.send_header("Content-Type", "text/plain; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def log_message(self, format: str, *args) -> None:  # noqa: A002
        # ssh の画面を汚さないよう出力しない
        return


class ClipBridge:
    """手元のクリップボードを 127.0.0.1 のランダムポートで返すHTTPサーバー。
    ssh -R でリモートのUnixソケットへ転送して使う。"""

    def __init__(self) -> None:
        self.server = None
        self.thread = None
        self.port = 0

    def start(self) -> bool:
        ret = False
        try:
            self.server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), _ClipHandler)
            self.server.daemon_threads = True
            self.port = self.server.server_address[1]
            self.thread = threading.Thread(target=self.server.serve_forever, daemon=True)
            self.thread.start()
            ret = True
        except Exception as e:
            print(f"[pinggy_ssh] クリップボードブリッジを起動できない: {e}", file=sys.stderr)
            self.server = None
            self.port = 0
        return ret

    def stop(self) -> None:
        if self.server is not None:
            try:
                self.server.shutdown()
                self.server.server_close()
            except Exception:
                pass
            self.server = None
            self.port = 0


def build_tmux_cmd(session_name: str, x11: bool = False, clip_sock: str = "") -> str:
    # 再アタッチのたびにDISPLAY/XAUTHORITYを更新対象にする。
    # 既存シェルには反映されないため、新しいwindow/paneか
    # `eval "$(tmux show-environment -s DISPLAY)"` で取り込む
    x11_part = (
        f"tmux set-option -ga update-environment DISPLAY 2>/dev/null; "
        f"tmux set-option -ga update-environment XAUTHORITY 2>/dev/null; "
        f'[ -n "$DISPLAY" ] && tmux set-environment -g DISPLAY "$DISPLAY" 2>/dev/null; '
        f'[ -n "$XAUTHORITY" ] && tmux set-environment -g XAUTHORITY "$XAUTHORITY" 2>/dev/null; '
        if x11
        else ""
    )
    # 手元クリップボードへのUnixソケット。最後に接続したクライアントのものが有効になる
    clip_part = f"tmux set-option -s @clip_sock '{clip_sock}' 2>/dev/null; " if clip_sock else ""
    ret_cmd = (
        f"if command -v tmux >/dev/null 2>&1; then "
        f"tmux has-session -t {session_name} 2>/dev/null || "
        f"tmux new-session -d -s {session_name} 'unset TMUX; exec $SHELL'; "
        f"tmux set-option -g allow-passthrough on 2>/dev/null; "
        f"tmux set-option -t {session_name} allow-passthrough on 2>/dev/null; "
        f"tmux set-option -ga update-environment TERM 2>/dev/null; "
        f"tmux set-option -ga update-environment TERM_PROGRAM 2>/dev/null; "
        f"{x11_part}"
        f"tmux set-option -t {session_name} status off; "
        # 表層の操作は Ctrl+\ 、内側の操作は C-z (.tmux.conf が表層では C-z を素通しする)
        f"tmux set-option -t {session_name} prefix 'C-\\'; "
        # root のキー割り当ては全セッションに効くので、表層だけ専用の空のキーテーブルを使い、
        # サーバー側の .tmux.conf の内容によらず Ctrl+\ 以外のキーをすべて中へ流す
        f"tmux set-option -t {session_name} key-table ssh_cli_surface; "
        f"tmux set-option -t {session_name} mouse off 2>/dev/null; "
        f"tmux set-option -s set-clipboard on 2>/dev/null; "
        f"tmux set-option -g set-clipboard on 2>/dev/null; "
        f"tmux set-option -s 'terminal-features[20]' '*:clipboard' 2>/dev/null; "
        f"tmux set-option -s 'terminal-overrides[20]' '*:Ms=\\E]52;%p1%s;%p2%s\\007' 2>/dev/null; "
        f"{clip_part}"
        f"tmux set-option -w -u -t {session_name} window-size 2>/dev/null; "
        f"tmux set-option -t {session_name} window-size latest; "
        f"tmux set-window-option -t {session_name} aggressive-resize on 2>/dev/null; "
        f"tmux attach-session -d -t {session_name}; "
        f"else exec $SHELL; fi"
    )
    return ret_cmd


def send_winch(proc: subprocess.Popen) -> None:
    ret = None
    try:
        if proc.poll() is None:
            if hasattr(os, "killpg"):
                # 端末のリサイズ時にカーネルが行うのと同じく、フォア
                # グラウンドのプロセスグループ全体へ送る。sshが
                # ラッパー経由で起動されても本体に届く
                os.killpg(os.getpgrp(), signal.SIGWINCH)
            else:
                proc.send_signal(signal.SIGWINCH)
    except Exception as e:
        print(f"[pinggy_ssh] SIGWINCH送信失敗: {e}", file=sys.stderr)
    return ret


def resize_kick_loop(
    proc: subprocess.Popen, stop_event: threading.Event
) -> None:
    ret = None
    try:
        deadline = time.monotonic() + RESIZE_KICK_SECONDS
        while not stop_event.wait(RESIZE_KICK_INTERVAL):
            if time.monotonic() >= deadline:
                break
            send_winch(proc)
    except Exception as e:
        print(f"[pinggy_ssh] リサイズ補正ループ異常: {e}", file=sys.stderr)
    return ret


def start_resize_kicks(proc: subprocess.Popen) -> tuple:
    ret_handle = (None, None)
    try:
        if hasattr(signal, "SIGWINCH"):
            stop_event = threading.Event()
            thread = threading.Thread(
                target=resize_kick_loop,
                args=(proc, stop_event),
                daemon=True,
            )
            thread.start()
            ret_handle = (thread, stop_event)
    except Exception as e:
        raise RuntimeError(f"リサイズ補正スレッド起動エラー: {e}")
    return ret_handle


def stop_resize_kicks(handle: tuple) -> None:
    ret = None
    try:
        thread, stop_event = handle
        if stop_event is not None:
            stop_event.set()
            thread.join(timeout=2.0)
    except Exception as e:
        print(f"[pinggy_ssh] リサイズ補正の停止失敗: {e}", file=sys.stderr)
    return ret


def save_tty_state() -> list:
    ret_state = []
    try:
        if termios is not None and sys.stdin.isatty():
            ret_state = termios.tcgetattr(sys.stdin.fileno())
    except Exception as e:
        print(f"[pinggy_ssh] 端末状態の保存失敗: {e}", file=sys.stderr)
    return ret_state


def restore_tty_state(state: list) -> None:
    ret = None
    try:
        if state and termios is not None:
            fd = sys.stdin.fileno()
            # バックグラウンドからのtcsetattrはSIGTTOUで停止するため避ける
            if os.tcgetpgrp(fd) == os.getpgrp():
                termios.tcsetattr(fd, termios.TCSADRAIN, state)
    except Exception as e:
        print(f"[pinggy_ssh] 端末状態の復元失敗: {e}", file=sys.stderr)
    return ret


def reset_local_terminal() -> None:
    ret = None
    try:
        if sys.stderr.isatty():
            if os.name == "nt":
                os.system("")  # Windowsコンソールのエスケープ処理を有効化
            sys.stderr.write(TERM_RESET_SEQUENCE)
            sys.stderr.flush()
    except Exception as e:
        print(f"[pinggy_ssh] 画面クリア失敗: {e}", file=sys.stderr)
    return ret


def write_known_hosts(host: str, port: int, hostkey: str) -> str:
    ret_path = ""
    try:
        fd, path = tempfile.mkstemp(prefix="pg_kh_")
        with os.fdopen(fd, "w", encoding="ascii") as fp:
            fp.write(f"[{host}]:{port} {hostkey}\n")
        ret_path = path
    except Exception as e:
        raise RuntimeError(f"known_hosts作成エラー: {e}")
    return ret_path


def write_identity_file(ssh_priv: ed25519.Ed25519PrivateKey) -> str:
    """使い捨てSSH秘密鍵を一時ファイル(0600)へ書き、終了時に消す"""
    ret_path = ""
    try:
        fd, path = tempfile.mkstemp(prefix="pinggy_id_")
        os.chmod(path, 0o600)
        pem = ssh_priv.private_bytes(
            encoding=serialization.Encoding.PEM,
            format=serialization.PrivateFormat.OpenSSH,
            encryption_algorithm=serialization.NoEncryption(),
        )
        with os.fdopen(fd, "wb") as fp:
            fp.write(pem)
        atexit.register(remove_file, path)
        ret_path = path
    except Exception as e:
        raise RuntimeError(f"SSH鍵ファイル作成エラー: {e}")
    return ret_path


def file_has_data(path: str) -> bool:
    try:
        return os.path.getsize(path) > 0
    except OSError:
        return False


def remove_file(path: str) -> None:
    ret = None
    try:
        if path:
            os.remove(path)
    except FileNotFoundError:
        pass
    except Exception as e:
        print(f"[pinggy_ssh] 一時ファイル削除失敗: {e}", file=sys.stderr)
    return ret


def build_hostkey_options(host: str, port: int, hostkey: str) -> tuple[list, str]:
    ret = ([], "")
    try:
        if hostkey:
            kh_path = write_known_hosts(host, port, hostkey)
            opts = [
                "-o",
                "StrictHostKeyChecking=yes",
                "-o",
                f"UserKnownHostsFile={kh_path}",
                "-o",
                "GlobalKnownHostsFile=/dev/null",
                "-o",
                "HostKeyAlgorithms=ssh-ed25519",
            ]
            ret = (opts, kh_path)
        else:
            print(
                "[pinggy_ssh] 警告: ホスト鍵未ピン留めで接続する (中間者攻撃に無防備)",
                file=sys.stderr,
            )
            opts = [
                "-o",
                "StrictHostKeyChecking=no",
                "-o",
                "UserKnownHostsFile=/dev/null",
            ]
            ret = (opts, "")
    except Exception as e:
        raise RuntimeError(f"ホスト鍵オプション構築エラー: {e}")
    return ret


def ensure_ssh_config() -> None:
    try:
        cfg_path = os.path.expanduser("~/.ssh/config")
        if not os.path.exists(cfg_path):
            ssh_dir = os.path.dirname(cfg_path)
            os.makedirs(ssh_dir, mode=0o700, exist_ok=True)
            with open(cfg_path, "a", encoding="ascii"):
                pass
            os.chmod(cfg_path, 0o600)
    except OSError:
        pass


def run_ssh(
    host: str,
    port: int,
    session_name: str,
    extra_args: list[str],
    use_tmux: bool = True,
    verbose: bool = False,
    hostkey: str = "",
    clip_port: int = 0,
    identity_file: str = "",
    local_forwards: list[str] | None = None,
) -> int:
    ret_code = -1
    proc = None
    kicks = (None, None)
    kh_path = ""
    mark_path = ""
    try:
        ensure_ssh_config()
        # tssh は端末のピクセル寸法を 桁数x8・行数x8 と偽って送り、Sixel画像が縮むため使わない
        ssh_bin = shutil.which("ssh")
        if not ssh_bin:
            raise RuntimeError("ssh が見つかりません")

        # 認証成立時に ssh が LocalCommand で書き込む印。接続不能と使用中の切断を見分ける
        fd, mark_path = tempfile.mkstemp(prefix="pg_up_")
        os.close(fd)
        # ログインシェル(Windowsはcmd.exe)が解釈する。>> は noclobber でも既存ファイルに書ける
        mark_arg = f'"{mark_path}"' if os.name == "nt" else shlex.quote(mark_path)
        hk_opts, kh_path = build_hostkey_options(host, port, hostkey)
        cmd = [ssh_bin] + hk_opts + [
            "-o",
            "ServerAliveInterval=15",
            "-o",
            "ServerAliveCountMax=3",
            "-o",
            "Compression=yes",
            "-o",
            f"ConnectTimeout={CONNECT_TIMEOUT_SECONDS}",
            "-o",
            "PermitLocalCommand=yes",
            "-o",
            "LocalCommand=echo up>> " + mark_arg.replace("%", "%%"),
            "-p",
            str(port),
        ]
        if identity_file:
            # 使い捨て鍵を先に試す。既存の鍵・パスワードも(IdentitiesOnlyの範囲で)従来どおり使える
            cmd += ["-i", identity_file, "-o", "IdentitiesOnly=yes"]
        clip_sock = ""
        if clip_port and use_tmux:
            # sshd は既定で既存ソケットを消さない(StreamLocalBindUnlink=no)ため接続ごとに一意にする
            clip_sock = f"{CLIP_REMOTE_DIR}/clipbridge-{secrets.token_hex(8)}.sock"
            cmd += ["-R", f"{clip_sock}:127.0.0.1:{clip_port}"]
        for spec in local_forwards or []:
            cmd += ["-L", spec]

        x11 = is_x11_requested(extra_args)
        if x11 and not os.environ.get("DISPLAY"):
            print(
                "[pinggy_ssh] 警告: ローカルのDISPLAYが未設定。X11転送は機能しない可能性がある",
                file=sys.stderr,
            )

        if use_tmux:
            if "-t" not in extra_args and "-tt" not in extra_args:
                cmd.append("-t")
            cmd += extra_args
            cmd.append(host)
            tmux_script = build_tmux_cmd(session_name, x11, clip_sock)
            cmd.append(tmux_script)
        else:
            x11_opts = [a for a in extra_args if a in X11_FLAGS]
            rest_args = [a for a in extra_args if a not in X11_FLAGS]
            cmd += x11_opts
            cmd.append(host)
            cmd += rest_args

        if verbose:
            print(f"[pinggy_ssh] 実行: {' '.join(cmd)}", file=sys.stderr)

        t_start = time.monotonic()
        proc = subprocess.Popen(cmd)
        if use_tmux:
            kicks = start_resize_kicks(proc)
        ret_code = proc.wait()
        # 印が書けない環境でも、接続待ちの上限を十分超えて続いた接続は成立していたとみなす
        if (
            ret_code == 255
            and not file_has_data(mark_path)
            and time.monotonic() - t_start < CONNECT_TIMEOUT_SECONDS * 2
        ):
            ret_code = CONNECT_FAIL_CODE
    except KeyboardInterrupt:
        try:
            if proc is not None:
                proc.send_signal(signal.SIGINT)
                ret_code = proc.wait()
        except Exception:
            pass
    except Exception as e:
        raise RuntimeError(f"SSH実行エラー: {e}")
    finally:
        stop_resize_kicks(kicks)
        remove_file(kh_path)
        remove_file(mark_path)
    return ret_code


def parse_cli_args(
    raw_args: list[str],
) -> tuple[str, str, bool, bool, list[str], bool, bool, bool, list[str]]:
    ret = ("", "", True, False, [], False, False, True, [])
    try:
        srv_key_str = ""
        session_arg = ""
        use_tmux = True
        verbose = False
        allow_unpinned = False
        phone = False
        use_clip = True
        local_forwards: list[str] = []
        extra_args = []
        x11_mode = "-X"  # 既定でX11転送(信頼しない転送)を有効にする

        i = 0
        while i < len(raw_args):
            arg = raw_args[i]
            if arg == "--server-pubkey":
                if i + 1 >= len(raw_args):
                    raise ValueError("--server-pubkey の値が指定されていない")
                srv_key_str = raw_args[i + 1]
                i += 2
            elif arg.startswith("--server-pubkey="):
                srv_key_str = arg.split("=", 1)[1]
                i += 1
            elif arg == "--session":
                if i + 1 >= len(raw_args):
                    raise ValueError("--session の値が指定されていない")
                session_arg = raw_args[i + 1]
                i += 2
            elif arg.startswith("--session="):
                session_arg = arg.split("=", 1)[1]
                i += 1
            elif arg == "--download-path":
                if i + 1 >= len(raw_args):
                    raise ValueError("--download-path の値が指定されていない")
                print(
                    "[pinggy_ssh] 警告: --download-path は廃止した(tssh を使わないため無視する)",
                    file=sys.stderr,
                )
                i += 2
            elif arg == "--no-tmux":
                use_tmux = False
                i += 1
            elif arg == "--x11":
                x11_mode = "-X"
                i += 1
            elif arg == "--x11-trusted":
                x11_mode = "-Y"
                i += 1
            elif arg == "--no-x11":
                x11_mode = ""
                i += 1
            elif arg == "--allow-unpinned":
                allow_unpinned = True
                i += 1
            elif arg == "--phone":
                phone = True
                i += 1
            elif arg == "--no-clip":
                use_clip = False
                i += 1
            elif arg in ("-L", "--local-forward"):
                if i + 1 >= len(raw_args) or not raw_args[i + 1] or raw_args[i + 1].startswith("-"):
                    raise ValueError(f"{arg} の値が指定されていない")
                local_forwards.append(raw_args[i + 1])
                i += 2
            elif arg.startswith("-L") and len(arg) > 2:
                local_forwards.append(arg[2:])
                i += 1
            elif arg.startswith("--local-forward="):
                spec = arg.split("=", 1)[1]
                if not spec or spec.startswith("-"):
                    raise ValueError("--local-forward の値が指定されていない")
                local_forwards.append(spec)
                i += 1
            elif arg == "--verbose" or arg in ("-v", "-vv", "-vvv"):
                verbose = True
                i += 1
            else:
                extra_args.append(arg)
                i += 1

        # -X/-Y/ForwardX11=yes を直接指定済みならそれを尊重し重複追加しない
        if x11_mode and not is_x11_requested(extra_args):
            extra_args.append(x11_mode)

        ret = (
            srv_key_str,
            session_arg,
            use_tmux,
            verbose,
            extra_args,
            allow_unpinned,
            phone,
            use_clip,
            local_forwards,
        )
    except Exception as e:
        raise RuntimeError(f"引数解析エラー: {e}")
    return ret


def request_if_due(
    req_topic: str,
    srv_key_str: str,
    server_x_pub: x25519.X25519PublicKey,
    id_priv: ed25519.Ed25519PrivateKey,
    id_b64: str,
    pub_b64: str,
    nonce: str,
    last_sent: float,
) -> float:
    ret_sent = last_sent
    try:
        now = time.time()
        if now - last_sent >= REQUEST_RESEND_SECONDS:
            body = build_request_body(
                srv_key_str, server_x_pub, id_priv, id_b64, pub_b64, nonce
            )
            send_connect_request(req_topic, body)
            ret_sent = now
            print(
                f"\n[pinggy_ssh] 接続依頼を送信した (nonce={nonce})",
                file=sys.stderr,
            )
    except RuntimeError as e:
        print(f"\n[pinggy_ssh] {e}", file=sys.stderr)
    return ret_sent


def send_final_bye(bye: dict) -> None:
    ret = None
    try:
        if bye.get("connected") and bye.get("topic"):
            send_bye(
                bye["topic"],
                bye.get("x_pub"),
                bye["priv"],
                bye["pub"],
                bye.get("secret", b""),
            )
    except Exception as e:
        print(f"[pinggy_ssh] 切断通知の送信失敗(無視): {e}", file=sys.stderr)
    return ret


def main() -> None:
    ret = None
    bye = {}  # 終了時の切断通知に使う状態
    try:
        (
            srv_key_str,
            session_arg,
            use_tmux,
            verbose,
            extra_args,
            allow_unpinned,
            phone,
            use_clip,
            local_forwards,
        ) = parse_cli_args(sys.argv[1:])

        clip_bridge = ClipBridge()
        if use_clip and use_tmux:
            clip_bridge.start()

        # サーバー鍵なし(v5): スマホが登録済みサーバーへ承認を送る。スマホ承認が前提
        v5 = not srv_key_str
        if v5:
            phone = True
            server_pub, server_x_pub, req_topic = None, None, ""
        else:
            server_pub, server_x_pub, srv_key_str = parse_server_pubkey(srv_key_str)
            req_topic = build_request_topic(srv_key_str)
        priv_key, pub_b64, topic, ssh_priv = generate_keys()
        identity_file = write_identity_file(ssh_priv)
        id_priv, id_b64 = generate_identity()
        bye.update(topic=req_topic, x_pub=server_x_pub, priv=priv_key, pub=pub_b64)

        session_name = session_arg if session_arg else f"pg_{topic[:8]}"

        if not phone:
            print("【公開鍵 QRコード】", file=sys.stderr)
            display_qr_code(pub_b64)
            print(f"\n【クライアント公開鍵 (Base64)】\n{pub_b64}\n", file=sys.stderr)
        else:
            print(
                f"[pinggy_ssh] スマホ承認モード。スマホ表示の指紋と照合: {fingerprint(pub_b64)}",
                file=sys.stderr,
            )
        print(f"[pinggy_ssh] 指紋(サーバーのy/Nで照合): {fingerprint(id_b64)}", file=sys.stderr)
        print(f"[pinggy_ssh] トピック     : {topic}", file=sys.stderr)
        print(f"[pinggy_ssh] セッション名 : {session_name}", file=sys.stderr)
        if local_forwards:
            print(
                f"[pinggy_ssh] ローカル転送 : {', '.join(local_forwards)}",
                file=sys.stderr,
            )

        tty_state = save_tty_state()
        attempt = 0
        current_host = ""
        current_port = 0
        current_hostkey = ""
        current_opened_at = 0
        current_ttl = PINGGY_TTL_SECONDS
        current_retry_count = 0
        gateway_ip = ""
        gateway_pingable = False
        nonce = ""
        last_sent = 0.0
        phone_exp = 0
        secret = b""
        session = {}  # v5: 直近に接続情報を受け取った承認済みセッション(st/secret/nonces)
        resume_state = {}

        def begin_resume(host: str, port: int) -> None:
            if v5 and session:
                resume_state.clear()
                resume_state.update(
                    until=time.time() + RESUME_TIMEOUT,
                    failed=(host, port),
                    nonce="",
                    last_sent=0.0,
                    since=int(time.time()) - 60,
                    polled_once=False,
                    gave_up=False,
                )

        while True:
            attempt += 1

            if not current_host:
                poll_nonce, poll_secret = nonce, secret
                poll_since = str(int(phone_exp - PHONE_QR_LIFETIME - 30)) if v5 else "all"
                poll_extra, poll_exclude = (), ()

                resuming = bool(
                    v5 and session and resume_state and not resume_state["gave_up"]
                )
                if resuming and time.time() >= resume_state["until"]:
                    resume_state["gave_up"] = True
                    resuming = False
                    print(
                        "\n[pinggy_ssh] 自動再接続できなかった。スマホ承認(QR)に切り替える",
                        file=sys.stderr,
                    )

                if resuming:
                    # 承認済みセッションの自動再接続(スマホ承認は不要)
                    if not resume_state["nonce"]:
                        resume_state["nonce"] = os.urandom(16).hex()
                        print(
                            "\n[pinggy_ssh] 承認済みセッションの自動再接続を試みる(スマホ操作は不要)",
                            file=sys.stderr,
                        )
                    # 初回はまず既発の新URLが通知済みか確認し、見つからなかった場合のみ再開を依頼する
                    if (
                        resume_state["polled_once"]
                        and time.time() - resume_state["last_sent"]
                        >= RESUME_RESEND_SECONDS
                    ):
                        try:
                            send_resume(
                                session["st"],
                                pub_b64,
                                session["secret"],
                                resume_state["nonce"],
                            )
                            resume_state["last_sent"] = time.time()
                            print("[pinggy_ssh] 再開を依頼した", file=sys.stderr)
                        except RuntimeError as e:
                            print(f"\n[pinggy_ssh] {e}", file=sys.stderr)
                    poll_nonce = resume_state["nonce"]
                    poll_secret = session["secret"]
                    poll_since = str(resume_state["since"])
                    # サーバーがセッション中に再送した接続情報(元のnonce)も受け付ける
                    poll_extra = tuple(session["nonces"])
                    poll_exclude = resume_state["failed"]
                elif phone:
                    if not nonce or time.time() >= phone_exp - PHONE_QR_REFRESH_MARGIN:
                        nonce = os.urandom(16).hex()
                        secret = os.urandom(32) if v5 else b""
                        phone_exp = int(time.time()) + PHONE_QR_LIFETIME
                        print(
                            f"\n【承認用QR】 スマホで読み取り、生体認証で承認する ({PHONE_QR_LIFETIME}秒有効)",
                            file=sys.stderr,
                        )
                        if v5:
                            qr_text = build_phone_qr_payload_v5(
                                pub_b64, nonce, phone_exp, secret
                            )
                        else:
                            qr_text = build_phone_qr_payload(
                                req_topic, server_x_pub, pub_b64, nonce, phone_exp
                            )
                        display_qr_code(qr_text)
                        print(
                            f"[pinggy_ssh] 指紋: {fingerprint(pub_b64)} nonce={nonce[:8]}...",
                            file=sys.stderr,
                        )
                    poll_nonce, poll_secret = nonce, secret
                    poll_since = str(int(phone_exp - PHONE_QR_LIFETIME - 30)) if v5 else "all"
                elif not nonce:
                    nonce = os.urandom(8).hex()
                    last_sent = 0.0
                    poll_nonce = nonce
                if not phone:
                    last_sent = request_if_due(
                        req_topic,
                        srv_key_str,
                        server_x_pub,
                        id_priv,
                        id_b64,
                        pub_b64,
                        nonce,
                        last_sent,
                    )
                print(
                    f"[pinggy_ssh] サーバー応答待機中 (#{attempt})...",
                    end="\r",
                    file=sys.stderr,
                    flush=True,
                )
                try:
                    (
                        current_host,
                        current_port,
                        current_hostkey,
                        got_st,
                        current_opened_at,
                        current_ttl,
                    ) = fetch_ntfy_url(
                        priv_key,
                        server_pub,
                        topic,
                        poll_nonce,
                        allow_unpinned,
                        poll_secret,
                        poll_since,
                        poll_extra,
                        poll_exclude,
                    )
                    if current_opened_at <= 0:
                        current_opened_at = int(time.time())
                    current_retry_count = 0
                    if v5:
                        session = {
                            "st": got_st,
                            "secret": poll_secret,
                            "nonces": (poll_nonce,) + tuple(poll_extra),
                        }
                        resume_state.clear()
                        bye.update(topic=got_st, secret=poll_secret)
                    nonce = ""
                    print("", file=sys.stderr)
                    gateway_ip, gateway_pingable = remember_gateway(
                        gateway_ip, gateway_pingable
                    )
                except RuntimeError as e:
                    print(f"\n[pinggy_ssh] 待機中: {e}", file=sys.stderr)
                    limited = "429" in str(e)
                    if resuming:
                        resume_state["polled_once"] = True
                        if not limited and resume_state["last_sent"] == 0.0:
                            try:
                                send_resume(
                                    session["st"],
                                    pub_b64,
                                    session["secret"],
                                    resume_state["nonce"],
                                )
                                resume_state["last_sent"] = time.time()
                                print("[pinggy_ssh] 再開を依頼した", file=sys.stderr)
                            except RuntimeError as send_err:
                                print(f"\n[pinggy_ssh] {send_err}", file=sys.stderr)
                    time.sleep(RATE_LIMIT_WAIT if limited else WAIT_POLL_INTERVAL)
                    continue

            bye["connected"] = True
            pin_state = "ホスト鍵ピン留めあり" if current_hostkey else "ホスト鍵未ピン留め"
            opened_str = time.strftime("%H:%M:%S", time.localtime(current_opened_at))
            remain_sec = max(0, int(current_ttl - (time.time() - current_opened_at)))
            remain_min, remain_rem = divmod(remain_sec, 60)
            print(
                f"[pinggy_ssh] 接続先を取得: {current_host}:{current_port} ({pin_state}, 開設={opened_str}, 残り約{remain_min}分{remain_rem}秒)",
                file=sys.stderr,
            )

            t_start = time.time()
            exit_code = run_ssh(
                current_host,
                current_port,
                session_name,
                extra_args,
                use_tmux=use_tmux,
                verbose=verbose,
                hostkey=current_hostkey,
                clip_port=clip_bridge.port,
                identity_file=identity_file,
                local_forwards=local_forwards,
            )
            duration = time.time() - t_start

            restore_tty_state(tty_state)
            if duration >= QUICK_FAIL_SECONDS and exit_code != CONNECT_FAIL_CODE:
                # 実際に画面を使っていた接続のみ。即失敗時はsshの
                # エラー表示を残すため消さない
                reset_local_terminal()

            print(
                f"[pinggy_ssh] SSH 終了 (code={exit_code}, 通信持続={int(duration)}s)",
                file=sys.stderr,
            )

            if exit_code == 130:
                print("[pinggy_ssh] ユーザー割り込み終了。", file=sys.stderr)
                break

            if exit_code == 0:
                # exit/logout などの正常終了は意図的な終了なので再接続しない
                print("[pinggy_ssh] 正常終了。再接続しない。", file=sys.stderr)
                break

            was_established = duration >= QUICK_FAIL_SECONDS and exit_code != CONNECT_FAIL_CODE
            if was_established:
                current_retry_count = 0

            port_elapsed = (
                time.time() - current_opened_at
                if current_opened_at > 0
                else float(current_ttl)
            )
            port_within_ttl = current_opened_at > 0 and port_elapsed < current_ttl

            need_new_url = False
            if not port_within_ttl:
                print(
                    f"[pinggy_ssh] ポート有効期限超過 (経過={int(port_elapsed)}s / {current_ttl}s)。新規接続先を取得する...",
                    file=sys.stderr,
                )
                need_new_url = True
            else:
                gw_ok, gateway_ip = check_gateway_before_retry(
                    gateway_ip, gateway_pingable
                )
                if not gw_ok:
                    print(
                        f"[pinggy_ssh] エラー: ゲートウェイ ({gateway_ip}) の疎通が{int(GW_RECOVERY_WAIT_SECONDS)}秒以内に回復しなかったため、再接続依頼を行わず停止する。",
                        file=sys.stderr,
                    )
                    bye["connected"] = False
                    sys.exit(1)

                port_elapsed = time.time() - current_opened_at
                if port_elapsed >= current_ttl:
                    print(
                        f"[pinggy_ssh] ポート有効期限超過 (経過={int(port_elapsed)}s / {current_ttl}s)。新規接続先を取得する...",
                        file=sys.stderr,
                    )
                    need_new_url = True
                elif current_retry_count < CURRENT_URL_MAX_RETRIES:
                    current_retry_count += 1
                    remain_sec = max(0, int(current_ttl - port_elapsed))
                    print(
                        f"[pinggy_ssh] ポート有効期限内 (経過={int(port_elapsed)}s / {current_ttl}s, 残り約{remain_sec}s)。現行URL ({current_host}:{current_port}) へ再試行 ({current_retry_count}/{CURRENT_URL_MAX_RETRIES})...",
                        file=sys.stderr,
                    )
                else:
                    print(
                        f"[pinggy_ssh] 現行URL ({current_host}:{current_port}) への再試行上限 ({CURRENT_URL_MAX_RETRIES}回) に達した。新規接続先を取得する...",
                        file=sys.stderr,
                    )
                    need_new_url = True

            if need_new_url:
                begin_resume(current_host, current_port)
                current_host = ""
                current_port = 0
                current_hostkey = ""
                current_opened_at = 0
                current_retry_count = 0

            time.sleep(RETRY_INTERVAL)
    except KeyboardInterrupt:
        print("\n[pinggy_ssh] 割り込み終了", file=sys.stderr)
    except Exception as e:
        print(f"エラー: {e}", file=sys.stderr)
        send_final_bye(bye)
        sys.exit(1)
    send_final_bye(bye)
    return ret


if __name__ == "__main__":
    main()
```

## tmux

ssh_cli.py の接続先で使う tmux の設定一式。`~/.tmux.conf` から `~/myworks/rcs/` の補助スクリプトを呼ぶ。

```config:.tmux.conf
# 目的と機能: tmux Nerd Font対応およびモダンUI化設定 (Pill/カプセル型・即時決定誤爆防止策)
# 履歴: 26 2026-12-21 端末のセル寸法(px)がペインに伝わらず Sixel 画像が縮む問題を修正(tmux-cellsync.bash)
#       25 2026-12-15 ssh_cli.py の表層セッション(prefix は C-\)が C-z を横取りし、内側の tmux に届かない不具合を修正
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

# 端末のセル寸法(px)が変わってもペインに伝わらない tmux の問題を補正する (yazi の Sixel 画像の縮み対策)
# 再読込で重複しないよう添字を固定する
set-hook -g client-attached[90] "run-shell -b 'bash ~/myworks/rcs/tmux-cellsync.bash'"
set-hook -g client-resized[90] "run-shell -b 'bash ~/myworks/rcs/tmux-cellsync.bash'"
set-hook -g session-window-changed[90] "run-shell -b 'bash ~/myworks/rcs/tmux-cellsync.bash'"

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

```bash:tmux-cellsync.bash
#!/usr/bin/env bash
# 目的: 端末のセル寸法(px)を、表示中の tmux ウィンドウの全ペインへ伝え直す (yazi 等の Sixel 画像の縮み対策)
# 背景: tmux 3.6 は桁数・行数が同じならピクセル寸法だけの変化を無視し、ペインに古い値(8x8 や既定の 16x32)が残る。
#       桁数・行数が変わったときも、端末からの寸法の応答より先に既定値を配ってしまう。
# 機能: クライアントとウィンドウのセル寸法が違うときだけ、一瞬縮めて戻し、正しい寸法を配り直させる。
#       .tmux.conf のフック(client-attached, client-resized, session-window-changed)から呼ぶ
# 履歴: 001 2026-12-21 初版

sock="${TMUX%%,*}"
exec 9>"${XDG_RUNTIME_DIR:-/tmp}/tmux-cellsync-$(id -u)-$(basename "${sock:-default}").lock" || exit 0
flock -w 10 9 || exit 0

list() {
    tmux list-clients -F '#{client_cell_width}x#{client_cell_height} #{window_cell_width}x#{window_cell_height} #{window_id} #{window_width} #{window_height} #{window_panes} #{window_zoomed_flag} #{window-size} #{window_layout}' 2>/dev/null
}

for _ in 1 2 3 4 5; do
    sleep 0.3    # 端末からの寸法の応答を待つ
    clients=$(list)
    pending=0
    while read -r cell wcell win w h panes zoomed mode layout; do
        [[ -z $win || $mode == manual || $cell == "$wcell" ]] && continue
        # 同じウィンドウを見ている別のクライアントの寸法に合っているなら触らない
        grep -q "^$wcell $wcell $win " <<< "$clients" && continue
        pending=1
        [[ $cell == 0x* || $cell == *x0 ]] && continue    # まだ応答が無い
        # 分割した全ペインの大きさが必ず変わるよう、ペイン数だけ縮める
        (( w > panes * 4 && h > panes * 3 )) || continue
        tmux resize-window -t "$win" -x $((w - panes)) -y $((h - panes))
        sleep 0.3
        tmux set-option -wu -t "$win" window-size    # resize-window が付けた manual を外すと元の大きさに戻る
        sleep 0.3
        (( zoomed )) || tmux select-layout -t "$win" "$layout" >/dev/null 2>&1
    done <<< "$clients"
    (( pending )) || break
done
exit 0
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
# 履歴: 7 2026-12-15 5週で終わる1月の空行に「1」が並ぶ不具合を修正
#       6 2026-12-14 必ず6週表示(足りない週は空行)
#       5 2026-12-14 必ず5週表示(6週目は1週目の空きに回す)。-O でマウス移動で閉じないように
#       4 2026-12-14 メニューの並びを 祝日説明→カレンダー の順に変更
#       3 2026-12-14 メニューの右端を日付カプセルの右端にそろえる
#       2 2026-12-14 display-popup から display-menu(tmux メニュー)に変更
#       1 2026-12-14 初版

import calendar
import datetime as dt
import os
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


# 日付カプセルのすぐ上: 右端の丸い端(1桁)を除いた位置にメニューの右端をそろえ、ステータス行の真上に出す
X_POS = "#{e|-:#{e|-:#{client_width},#{popup_width}},1}"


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
    subprocess.run(["tmux", "display-menu", "-O", "-c", client, "-T", f"#[align=centre] 󱛡 {y}年{m}月 ",
                    "-x", X_POS, "-y", "S", "--", *items], check=False)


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
