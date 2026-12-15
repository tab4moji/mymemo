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
"""

import atexit
import base64
import hashlib
import http.server
import json
import os
import re
import secrets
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
                # グラウンドのプロセスグループ全体へ送る。tsshが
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
    download_path: str,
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
    try:
        ensure_ssh_config()
        ssh_bin = shutil.which("tssh")
        is_tssh = bool(ssh_bin)
        if not ssh_bin:
            ssh_bin = shutil.which("ssh")
            if not ssh_bin:
                raise RuntimeError("tssh も ssh も見つかりません")
            print(
                "[pinggy_ssh] tssh が無いため ssh で接続する (trzsz転送は使えない)",
                file=sys.stderr,
            )

        hk_opts, kh_path = build_hostkey_options(host, port, hostkey)
        cmd = [ssh_bin] + hk_opts + [
            "-o",
            "ServerAliveInterval=15",
            "-o",
            "ServerAliveCountMax=3",
            "-o",
            "Compression=yes",
            "-p",
            str(port),
        ]
        if identity_file:
            # 使い捨て鍵を先に試す。既存の鍵・パスワードも(IdentitiesOnlyの範囲で)従来どおり使える
            cmd += ["-i", identity_file, "-o", "IdentitiesOnly=yes"]
        if download_path and is_tssh:
            cmd += ["--download-path", download_path]
        clip_sock = ""
        if clip_port and use_tmux:
            # sshd/tssh とも既存ソケットを消さない(StreamLocalBindUnlink非対応)ため接続ごとに一意にする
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

        proc = subprocess.Popen(cmd)
        if use_tmux:
            kicks = start_resize_kicks(proc)
        ret_code = proc.wait()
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
    return ret_code


def parse_cli_args(
    raw_args: list[str],
) -> tuple[str, str, bool, bool, str, list[str], bool, bool, bool, list[str]]:
    ret = ("", "", True, False, "", [], False, False, True, [])
    try:
        srv_key_str = ""
        session_arg = ""
        download_path = ""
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
                download_path = os.path.abspath(os.path.expanduser(raw_args[i + 1]))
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

        if not download_path:
            fallback_dir = os.path.expanduser("~/Downloads")
            download_path = (
                fallback_dir if os.path.isdir(fallback_dir) else os.path.abspath(".")
            )

        ret = (
            srv_key_str,
            session_arg,
            use_tmux,
            verbose,
            download_path,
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
            download_path,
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
        print(f"[pinggy_ssh] ダウンロード先 : {download_path}", file=sys.stderr)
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
                download_path=download_path,
                use_tmux=use_tmux,
                verbose=verbose,
                hostkey=current_hostkey,
                clip_port=clip_bridge.port,
                identity_file=identity_file,
                local_forwards=local_forwards,
            )
            duration = time.time() - t_start

            restore_tty_state(tty_state)
            if duration >= QUICK_FAIL_SECONDS and exit_code != 16:
                # 実際に画面を使っていた接続のみ。即失敗時はtsshの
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

            was_established = duration >= QUICK_FAIL_SECONDS and exit_code != 16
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
