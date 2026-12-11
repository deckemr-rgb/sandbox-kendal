"""Pengurai ``robots.txt`` sesuai RFC 9309 (KS-10).

Menggantikan ``urllib.robotparser`` yang tidak mengenal wildcard ``*`` di dalam path maupun
jangkar ``$`` sehingga mengizinkan ``Disallow: /dataset/*/history`` dan ``/*.pdf$``.

Aturan yang diterapkan:

* Kelompok: satu atau lebih baris ``User-agent`` berurutan diikuti aturan. Baris ``User-agent``
  setelah aturan memulai kelompok baru. Aturan sebelum ``User-agent`` pertama diabaikan.
* Pemilihan kelompok: kelompok yang token produknya (bagian sebelum ``/``, tanpa peka huruf)
  sama dengan agen kita; jika ada, kelompok ``*`` diabaikan sama sekali. Beberapa kelompok untuk
  agen yang sama digabung. Tanpa kelompok yang cocok semuanya diizinkan.
* Pola path: ``*`` mencocokkan urutan karakter apa pun, ``$`` di akhir menjangkarkan akhir
  path. Pencocokan peka huruf besar-kecil, atas path ditambah query, setelah percent-decode
  pada pola dan path.
* Kecocokan terpanjang menang (panjang pola); bila panjang sama ``Allow`` menang. ``Disallow:``
  kosong tidak berarti apa pun. ``/robots.txt`` selalu boleh.
* ``Crawl-delay`` (di luar RFC, tetap didukung): nilai bilangan tak negatif pertama pada
  kelompok terpilih.
* Gagal urai = dilarang (aman): isi mengandung byte NUL, atau berupa halaman HTML, menimbulkan
  ``RobotsParseError``; pemanggil memperlakukannya sebagai dilarang.

Pencocokan dilakukan tanpa regex (potongan literal dicari berurutan) sehingga tidak ada
backtracking berlebih pada pola hostile.
"""

from dataclasses import dataclass, field
import math
from urllib.parse import unquote, urlsplit


class RobotsParseError(ValueError):
    """``robots.txt`` tidak dapat dipercaya untuk diurai."""


@dataclass
class _Group:
    agents: list = field(default_factory=list)
    rules: list = field(default_factory=list)  # (allow: bool, pattern: str)
    delay: float | None = None


def _token(value):
    return value.strip().split("/")[0].strip().lower()


def _matches(pattern, path):
    anchored = pattern.endswith("$")
    if anchored:
        pattern = pattern[:-1]
    pieces = pattern.split("*")
    if not path.startswith(pieces[0]):
        return False
    if len(pieces) == 1:
        return path == pieces[0] if anchored else True
    pos = len(pieces[0])
    for piece in pieces[1:-1]:
        found = path.find(piece, pos)
        if found < 0:
            return False
        pos = found + len(piece)
    last = pieces[-1]
    if anchored:
        return len(path) - len(last) >= pos and path.endswith(last)
    return path.find(last, pos) >= 0


class RobotsRules:
    """Aturan efektif untuk satu agen."""

    def __init__(self, rules, crawl_delay=None):
        self.rules = rules
        self.crawl_delay = crawl_delay

    def allowed(self, url_or_path):
        if "://" in url_or_path:
            parts = urlsplit(url_or_path)
            target = (parts.path or "/") + (f"?{parts.query}" if parts.query else "")
        else:
            target = url_or_path or "/"
        if urlsplit(target).path == "/robots.txt":
            return True
        target = unquote(target)
        best_length, allow = -1, True
        for is_allow, pattern in self.rules:
            if not _matches(pattern, target):
                continue
            if len(pattern) > best_length or (len(pattern) == best_length and is_allow):
                best_length, allow = len(pattern), is_allow
        return allow


def _lines(text):
    for raw in text.splitlines():
        line = raw.split("#", 1)[0].strip()
        if ":" in line:
            key, _, value = line.partition(":")
            yield key.strip().lower(), value.strip()


def parse_robots(body, agent):
    """Urai ``body`` (bytes atau str) untuk ``agent`` menjadi ``RobotsRules``."""
    if isinstance(body, (bytes, bytearray)):
        if b"\x00" in body:
            raise RobotsParseError("robots.txt biner")
        text = bytes(body).decode("utf-8", "replace").lstrip("﻿")
    else:
        text = body
    head = text.lstrip()[:200].lower()
    if head.startswith(("<!doctype", "<html", "<?xml", "<head", "<body")):
        raise RobotsParseError("robots.txt berupa halaman HTML")

    groups, current, collecting_agents = [], None, False
    for key, value in _lines(text):
        if key == "user-agent":
            if current is None or not collecting_agents:
                current = _Group()
                groups.append(current)
            current.agents.append(_token(value))
            collecting_agents = True
            continue
        if current is None:
            continue
        collecting_agents = False
        if key in ("allow", "disallow"):
            if value:  # "Disallow:" kosong = izinkan semua, "Allow:" kosong tidak berarti apa pun
                current.rules.append((key == "allow", unquote(value)))
        elif key == "crawl-delay" and current.delay is None:
            try:
                delay = float(value)
            except ValueError:
                continue
            if math.isfinite(delay) and delay >= 0:
                current.delay = delay

    mine = _token(agent)
    chosen = [g for g in groups if mine in g.agents] or [g for g in groups if "*" in g.agents]
    rules = [rule for g in chosen for rule in g.rules]
    delay = next((g.delay for g in chosen if g.delay is not None), None)
    return RobotsRules(rules, delay)
