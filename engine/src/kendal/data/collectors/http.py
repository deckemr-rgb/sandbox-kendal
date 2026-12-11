"""Klien HTTP bersama untuk semua kolektor (KS-10).

Catatan desain
--------------
Satu-satunya jalur pengambilan data dari internet. Sinkron (``httpx.Client``); ``transport``
dapat disuntik (``httpx.MockTransport``) sehingga tes tidak menyentuh jaringan, dan ``clock``
dan ``sleep`` dapat disuntik agar jeda tidak memperlambat tes.

Yang ditegakkan pada setiap ``HttpClient.get(task)``:

* Allowlist ``contracts/kendal/sumber/allowlist.json`` (jalur dapat disuntik lewat
  ``allowlist_path``; bawaan relatif ke akar repo, bukan cwd). Allowlist tidak terbaca atau
  bentuknya rusak = tolak semua (``domain_tidak_diizinkan``, gagal tertutup). Host di luar daftar
  = ``domain_tidak_diizinkan``; ``proposed_mode`` selain ``boleh_ambil`` atau
  ``boleh_ambil_setelah_persetujuan`` = ``domain_ditahan``; ``include_subdomains`` dihormati.
  Setiap lompatan pengalihan (dan pengalihan robots.txt) diperiksa ulang. Semua penolakan tanpa
  permintaan jaringan dan tercatat di log (termasuk ``proposed_mode``). Pengambilan LANGSUNG
  (tanpa ``transport`` suntikan) ditolak selama ``approved_by`` null
  (``allowlist_belum_disetujui``) atau ``user_agent.contact`` null
  (``kontak_belum_ditetapkan``); transport suntikan (tes) tetap berjalan. User-Agent =
  ``<user_agent.project> (+<contact>)``, tanpa kontak hanya nama proyek.

* ``robots.txt`` per origin, diambil lewat klien yang sama (jeda, kunci dan log yang sama),
  disimpan di cache dalam proses. Diurai oleh ``robots.py`` (RFC 9309: wildcard ``*``, jangkar ``$``, kecocokan terpanjang, Allow menang bila sama panjang; gagal urai = dilarang). ``Disallow`` (juga
  ``/api/``) menghasilkan ``dilarang_robots`` TANPA permintaan data. ``robots.txt`` 404 atau
  4xx lain = diizinkan; 5xx, 429 atau gangguan jaringan = dilarang sementara (tidak
  di-cache lebih dari ``robots_retry_seconds``); 401/403 = dilarang. ``Crawl-Delay`` dipakai bila
  lebih besar dari jeda bawaan 2 detik.
* Satu permintaan aktif per domain lintas proses dan jeda minimal (``ratelimit.DomainLimiter``).
  Pengalihan diikuti manual (maksimum 5 lompatan), tiap lompatan diperiksa robots dan dibatasi
  laju pada domainnya.
* 429/503: tunggu ``Retry-After`` (detik atau tanggal HTTP) atau backoff bertahap
  ``backoff_base * 2**n``, dibatasi ``max_backoff``, hingga ``max_retries`` percobaan; sisa
  tunggu ditulis ke berkas kunci domain agar proses lain ikut menunggu. Habis percobaan =
  ``gagal``.
* Tidak pernah login, mengirim kredensial (tidak ada Authorization, cookie dibuang tiap respons,
  ``trust_env=False`` sehingga ``.netrc`` dan proxy lingkungan tidak dipakai, URL berisi
  ``user:pass@`` ditolak) atau menghindari pembatasan. 401/403, pengalihan ke jalur login,
  halaman dengan ``<input type=password>`` atau tantangan CAPTCHA = ``perlu_akun`` dan tidak
  ada percobaan alternatif (tanpa ganti User-Agent atau alamat).
* ``User-Agent`` generik ``SandboxKendalCollector/1.0``.
* Respons mentah dialirkan ke ``SANDBOX_DATA_DIR/mentah/<kelompok>/<YYYY-MM-DD>/<nama>``
  (berkas ``.part`` lalu ``os.replace``), dengan batas ukuran (bawaan 512 MiB) dan deteksi
  respons terpotong (galat baca, atau ``Content-Length`` tak terpenuhi). Isi tidak pernah
  dieksekusi atau di-import.
* Pemindaian data pribadi SEBELUM menyimpan: unduhan lebih dulu ditulis ke ``.sementara/`` (di
  luar ``mentah/``) dan, bila berupa teks (json, csv, html, txt, xml), dipindai bertahap oleh
  ``privasi.PersonalScanner`` (NIK, telepon, surel). Bila ditemukan, isi dibuang, status artefak
  ``ditolak`` dengan detail ``data_pribadi_terdeteksi:<jenis>``, dan hanya metadata (tanpa isi
  atau nilai) ditulis ke ``karantina/<kelompok>/<tanggal>/<nama>.json``. Berkas biner tidak dapat
  dipindai di sini; kolektor yang mengurainya memakai ``privasi.scan_personal``.
* Idempotensi: sidecar ``<nama>.meta.json`` menyimpan URL, ETag, Last-Modified, sha256 dan
  ukuran. Permintaan berikutnya memakai ``If-None-Match``/``If-Modified-Since`` dari sidecar
  terbaru. 304, ETag sama, atau isi dengan sha256 sama = ``tidak_berubah`` dan berkas mentah
  TIDAK ditulis ulang (direktori tanggal baru tidak dibuat). Isi berubah pada hari yang sama
  menggantikan berkas hari itu; hash lama tidak hilang karena ada di manifes sebelumnya.

Log: satu baris JSON per permintaan (termasuk ``robots.txt`` dan tiap percobaan) di
``SANDBOX_DATA_DIR/log/permintaan-<YYYY-MM-DD>.jsonl`` dengan kunci ``waktu_utc``, ``url``,
``domain``, ``kelompok``, ``status`` (kode HTTP atau null), ``hasil`` (status tugas,
``pengalihan`` atau ``backoff``), ``robots`` (``diizinkan``, ``dilarang``, ``robots_tidak_ada``,
``ditunda_sementara`` atau ``tidak_berlaku`` untuk robots.txt itu sendiri), ``jeda_detik``
(jeda minimal yang dipakai, termasuk Crawl-Delay), ``menunggu_detik`` (tunggu nyata),
``percobaan``, ``ukuran_byte`` dan ``keterangan``.
"""

import email.utils
import hashlib
import json
import os
from pathlib import Path
import re
import time
from urllib.parse import unquote, urljoin, urlsplit

import httpx

from .base import RawArtifact, Status, resolve_data_dir, utc_iso
from .privasi import PersonalScanner, is_text_like
from .ratelimit import DomainLimiter
from .robots import RobotsParseError, parse_robots

USER_AGENT = "SandboxKendalCollector/1.0"
DEFAULT_DELAY = 2.0
DEFAULT_MAX_BYTES = 512 * 1024 * 1024
MAX_REDIRECTS = 5
ROBOTS_MAX_BYTES = 512 * 1024
SNIFF_BYTES = 64 * 1024
_GROUP = re.compile(r"[a-z0-9][a-z0-9_-]{0,63}")
_LOGIN_PATH = re.compile(
    r"(?:^|/)(?:log-?in|sign-?in|sign_in|masuk|auth|sso|cas|account/login)(?:/|$|\.)", re.I)
_PASSWORD_INPUT = re.compile(rb"<input[^>]*type\s*=\s*[\"']?password", re.I)
_CAPTCHA = re.compile(rb"g-recaptcha|h-captcha|cf-turnstile|cf-challenge|data-sitekey", re.I)
_RESERVED = {"con", "prn", "aux", "nul", *(f"com{i}" for i in range(1, 10)),
             *(f"lpt{i}" for i in range(1, 10))}
_REDIRECTS = (301, 302, 303, 307, 308)


DEFAULT_ALLOWLIST = Path(__file__).resolve().parents[5] / "contracts" / "kendal" / "sumber" / "allowlist.json"
ALLOWED_MODES = frozenset({"boleh_ambil", "boleh_ambil_setelah_persetujuan"})


class Allowlist:
    """Allowlist domain (``contracts/kendal/sumber/allowlist.json``). Gagal tertutup bila rusak."""

    def __init__(self, data=None, error=None):
        self.error = error
        self.approved_by = None
        self.project = None
        self.contact = None
        self._entries = []
        if error is None:
            self._parse(data)

    @classmethod
    def load(cls, path):
        try:
            data = json.loads(Path(path).read_text(encoding="utf-8"))
        except (OSError, ValueError) as exc:
            return cls(error=type(exc).__name__)
        return cls(data)

    def _parse(self, data):
        try:
            agent, domains = data["user_agent"], data["domains"]
            project = agent["project"]
            if not isinstance(project, str) or not project.strip():
                raise ValueError("project")
            contact = agent.get("contact")
            if contact is not None and (not isinstance(contact, str) or not contact.strip()):
                raise ValueError("contact")
            entries = []
            for row in domains:
                host = row["host"]
                if not isinstance(host, str) or not host.strip():
                    raise ValueError("host")
                entries.append({**row, "host": host.strip().lower(),
                                "include_subdomains": row.get("include_subdomains") is True})
            approved = data.get("approved_by")
        except (KeyError, TypeError, AttributeError, ValueError) as exc:
            self.error = f"bentuk_tidak_sah:{type(exc).__name__}"
            return
        self.project, self.contact = project.strip(), contact.strip() if contact else None
        self.approved_by = approved.strip() if isinstance(approved, str) and approved.strip() else None
        self._entries = entries

    def user_agent_string(self):
        """``Proyek/versi (+kontak)``; hanya nama proyek bila kontak belum ditetapkan."""
        if self.project is None:
            return None
        return f"{self.project} (+{self.contact})" if self.contact else self.project

    def match(self, host):
        """Entri untuk ``host`` (persis, atau subdomain bila ``include_subdomains``), atau ``None``."""
        if self.error or not host:
            return None
        host = host.lower().rstrip(".")
        best = None
        for entry in self._entries:
            name = entry["host"]
            if host == name:
                return entry
            if entry["include_subdomains"] and host.endswith("." + name):
                if best is None or len(name) > len(best["host"]):
                    best = entry
        return best


class _TooBig(Exception):
    pass


class _Hop:
    """Hasil satu permintaan: artefak akhir, pengalihan atau permintaan backoff."""

    def __init__(self, artifact=None, redirect=None, backoff=None, note=""):
        self.artifact, self.redirect, self.backoff, self.note = artifact, redirect, backoff, note


class _Robots:
    def __init__(self, verdict, parser=None, crawl_delay=None, expires=None, detail=""):
        self.verdict = verdict  # ada | bebas | dilarang | sementara
        self.parser, self.crawl_delay, self.expires, self.detail = parser, crawl_delay, expires, detail


def safe_filename(name):
    """Nama berkas aman: tanpa pemisah path, tanpa titik di awal, bukan nama cadangan Windows."""
    name = re.sub(r"[^A-Za-z0-9._-]+", "_", unquote(str(name))).strip("._") or "berkas"
    if name.lower().endswith((".meta.json", ".part")):
        name += ".dat"
    if name.split(".")[0].lower() in _RESERVED:
        name = "_" + name
    if len(name) > 120:
        stem, dot, ext = name.rpartition(".")
        name = (stem[:100] + dot + ext[:15]) if dot and len(ext) <= 15 else name[:120]
    return name


def derive_filename(url):
    parts = urlsplit(url)
    last = unquote(parts.path.rstrip("/").rsplit("/", 1)[-1]) or "index.html"
    name = safe_filename(last)
    if parts.query:
        stem, dot, ext = name.rpartition(".")
        tag = hashlib.sha256(parts.query.encode("utf-8")).hexdigest()[:8]
        name = f"{stem}_{tag}.{ext}" if dot else f"{name}_{tag}"
    return name


def _url_problem(url):
    try:
        parts = urlsplit(url)
        host = parts.hostname
        username, password = parts.username, parts.password
    except ValueError:
        return "url_tidak_valid"
    if parts.scheme not in ("http", "https"):
        return "skema_tidak_didukung"
    if not host:
        return "url_tanpa_host"
    if username or password:
        return "url_berisi_kredensial"
    return None


def _origin(url):
    parts = urlsplit(url)
    return f"{parts.scheme}://{parts.netloc.lower()}"


class HttpClient:
    """Klien HTTP sinkron yang patuh robots, jeda, kunci domain dan idempotensi."""

    def __init__(self, data_dir=None, *, transport=None, limiter=None, clock=time.time,
                 sleep=time.sleep, allowlist_path=None, default_delay=DEFAULT_DELAY,
                 max_bytes=DEFAULT_MAX_BYTES, max_retries=3, backoff_base=5.0,
                 max_backoff=300.0, timeout=30.0, robots_retry_seconds=300.0, pii_gate=True):
        self.data_dir = resolve_data_dir(data_dir)
        self.clock, self.sleep = clock, sleep
        # Tanpa transport suntikan = pengambilan langsung ke internet (dikenai gerbang persetujuan).
        self.direct = transport is None
        self.allowlist = Allowlist.load(DEFAULT_ALLOWLIST if allowlist_path is None else allowlist_path)
        self.robots_agent = self.allowlist.project or USER_AGENT
        self.user_agent = self.allowlist.user_agent_string() or USER_AGENT
        self.default_delay = default_delay
        self.max_bytes = max_bytes
        self.max_retries = max_retries
        self.backoff_base = backoff_base
        self.max_backoff = max_backoff
        self.robots_retry_seconds = robots_retry_seconds
        # Jangan dimatikan di produksi. Hanya untuk tes lapis kedua kolektor (pembuangan kolom/baris
        # pribadi saat normalize) yang membutuhkan fixture berisi data pribadi.
        self.pii_gate = pii_gate
        self.limiter = limiter or DomainLimiter(self.data_dir, clock=clock, sleep=sleep)
        self._robots = {}
        self._http = httpx.Client(
            transport=transport, follow_redirects=False, trust_env=False, timeout=timeout,
            headers={"User-Agent": self.user_agent, "Accept": "*/*"},
        )

    # -- allowlist ------------------------------------------------------------------------

    def preflight(self):
        """Gerbang global sebelum permintaan apa pun: ``None`` bila lolos, selain itu ``(Status, detail)``.

        Allowlist tidak terbaca = tolak semua. Pengambilan langsung (tanpa transport suntikan)
        ditolak selama allowlist belum disetujui atau kontak User-Agent belum ditetapkan.
        """
        if self.allowlist.error:
            return Status.DOMAIN_TIDAK_DIIZINKAN, f"allowlist_tidak_terbaca:{self.allowlist.error}"
        if self.direct:
            if not self.allowlist.approved_by:
                return Status.ALLOWLIST_BELUM_DISETUJUI, "approved_by_null_draf_allowlist"
            if not self.allowlist.contact:
                return Status.KONTAK_BELUM_DITETAPKAN, "user_agent_contact_null"
        return None

    def _host_gate(self, url):
        """Keputusan allowlist untuk host ``url``: ``None`` bila boleh, selain itu ``(Status, detail, mode)``."""
        entry = self.allowlist.match(urlsplit(url).hostname)
        if entry is None:
            return Status.DOMAIN_TIDAK_DIIZINKAN, "domain_tidak_terdaftar", None
        mode = entry.get("proposed_mode")
        if mode not in ALLOWED_MODES:
            return Status.DOMAIN_DITAHAN, f"domain_ditahan:{mode}", mode
        return None

    def _gated(self, task, url, status, detail, mode=None):
        self._log(url=url, status=None, hasil=status.value, robots="tidak_diperiksa",
                  group=task.group, keterangan=detail, proposed_mode=mode)
        return self._artifact(task, status, final_url=url, detail=detail)

    # -- siklus hidup -------------------------------------------------------------------

    def close(self):
        self._http.close()

    def __enter__(self):
        return self

    def __exit__(self, *exc):
        self.close()

    # -- log ------------------------------------------------------------------------------

    def _log(self, *, url, status, hasil, robots, group="", jeda=None, menunggu=None,
             percobaan=1, ukuran=None, keterangan="", proposed_mode=None):
        now = self.clock()
        line = {
            "proposed_mode": proposed_mode,
            "waktu_utc": utc_iso(now), "url": url, "domain": urlsplit(url).hostname,
            "kelompok": group, "metode": "GET", "status": status, "hasil": hasil,
            "robots": robots, "jeda_detik": jeda, "menunggu_detik": menunggu,
            "percobaan": percobaan, "ukuran_byte": ukuran, "keterangan": keterangan,
        }
        path = self.data_dir / "log" / f"permintaan-{utc_iso(now)[:10]}.jsonl"
        path.parent.mkdir(parents=True, exist_ok=True)
        with path.open("ab") as handle:
            handle.write((json.dumps(line, sort_keys=True, ensure_ascii=False) + "\n").encode("utf-8"))

    # -- robots ---------------------------------------------------------------------------

    def _robots_request(self, url, group):
        """Satu GET robots.txt (tanpa mengikuti pengalihan). Mengembalikan (status, header, isi, galat)."""
        domain = urlsplit(url).hostname
        status = body = headers = error = None
        with self.limiter.lock(domain, min_interval=self.default_delay) as permit:
            try:
                with self._http.stream("GET", url) as resp:
                    status, headers = resp.status_code, resp.headers
                    chunks, size = [], 0
                    for chunk in resp.iter_bytes():
                        chunks.append(chunk)
                        size += len(chunk)
                        if size > ROBOTS_MAX_BYTES:
                            break
                    body = b"".join(chunks)[:ROBOTS_MAX_BYTES]
            except (httpx.HTTPError, httpx.InvalidURL) as exc:
                error = type(exc).__name__
            finally:
                self._http.cookies.clear()
            self._log(url=url, status=status, hasil="robots", robots="tidak_berlaku", group=group,
                      jeda=self.default_delay, menunggu=permit.waited,
                      keterangan=error or f"http_{status}")
        return status, headers, body, error

    def _fetch_robots(self, origin, group):
        url = f"{origin}/robots.txt"
        retry = lambda detail: _Robots(  # noqa: E731
            "sementara", expires=self.clock() + self.robots_retry_seconds, detail=detail)
        for _ in range(MAX_REDIRECTS + 1):
            status, headers, body, error = self._robots_request(url, group)
            if error:
                return retry(f"robots_tidak_dapat_diambil:{error}")
            if status in _REDIRECTS and headers.get("location"):
                url = urljoin(url, headers["location"])
                if _url_problem(url):
                    return retry("robots_pengalihan_tidak_sah")
                if self._host_gate(url):
                    return retry("robots_pengalihan_host_tidak_diizinkan")
                continue
            break
        else:
            return retry("robots_terlalu_banyak_pengalihan")
        if status == 200:
            try:
                rules = parse_robots(body, self.robots_agent)
            except RobotsParseError:
                return _Robots("dilarang", detail="robots_tidak_dapat_diurai")  # gagal urai = aman
            return _Robots("ada", rules, rules.crawl_delay)
        if status in (401, 403):
            return _Robots("dilarang", detail=f"robots_{status}_ditolak")
        if status == 429 or (status is not None and status >= 500):
            return retry(f"robots_{status}_sementara")
        if status is not None and 400 <= status < 500:
            return _Robots("bebas", detail="robots_tidak_ada")
        return retry(f"robots_status_tak_dikenal_{status}")

    def _robots_for(self, url, group):
        origin = _origin(url)
        cached = self._robots.get(origin)
        if cached is not None and (cached.expires is None or self.clock() < cached.expires):
            return cached
        fresh = self._fetch_robots(origin, group)
        self._robots[origin] = fresh
        return fresh

    def _check_robots(self, url, group):
        robots = self._robots_for(url, group)
        if robots.verdict == "bebas":
            return True, robots, "robots_tidak_ada"
        if robots.verdict == "ada":
            if robots.parser.allowed(url):
                return True, robots, "diizinkan"
            robots.detail = "robots_disallow"
            return False, robots, "dilarang"
        if robots.verdict == "dilarang":
            return False, robots, "dilarang"
        return False, robots, "ditunda_sementara"

    # -- artefak --------------------------------------------------------------------------

    def _artifact(self, task, status, **fields):
        return RawArtifact(task_id=task.task_id, url=task.url, group=task.group, status=status,
                           accessed_at=utc_iso(self.clock()), **fields)

    def _unchanged(self, task, prev, final_url, *, http_status, robots, delay, detail):
        return self._artifact(
            task, Status.TIDAK_BERUBAH, http_status=http_status, final_url=final_url,
            sha256=prev["sha256"], size_bytes=prev["size_bytes"], path=prev["path"],
            etag=prev.get("etag"), last_modified=prev.get("last_modified"),
            content_type=prev.get("content_type"), robots=robots, detail=detail, delay_used=delay,
        )

    def _previous(self, group, filename, url):
        base = self.data_dir / "mentah" / group
        if not base.is_dir():
            return None
        for directory in sorted((p for p in base.iterdir() if p.is_dir()), key=lambda p: p.name,
                                reverse=True):
            meta, raw = directory / f"{filename}.meta.json", directory / filename
            if not (meta.is_file() and raw.is_file()):
                continue
            try:
                data = json.loads(meta.read_text(encoding="utf-8"))
            except ValueError:
                continue
            if (data.get("url") == url and data.get("sha256")
                    and raw.stat().st_size == data.get("size_bytes")):
                return {**data, "path": str(raw)}
        return None

    # -- pengambilan ----------------------------------------------------------------------

    def get(self, task):
        """Ambil satu ``FetchTask`` dan kembalikan ``RawArtifact`` (tidak pernah melempar karena jaringan)."""
        if not _GROUP.fullmatch(task.group or ""):
            raise ValueError("Nama kelompok harus huruf kecil, angka, - atau _")
        problem = _url_problem(task.url)
        if problem:
            self._log(url=task.url.split("@")[-1], status=None, hasil=Status.GAGAL.value,
                      robots="tidak_diperiksa", group=task.group, keterangan=problem)
            return self._artifact(task, Status.GAGAL, detail=problem)
        refusal = self.preflight()
        if refusal:
            return self._gated(task, task.url, *refusal)
        filename = safe_filename(task.filename) if task.filename else derive_filename(task.url)
        prev = self._previous(task.group, filename, task.url)
        current = task.url
        for _ in range(MAX_REDIRECTS + 1):
            hop = self._attempt(task, current, filename, prev)
            if hop.redirect is None:
                return hop.artifact
            current = hop.redirect
        return self._artifact(task, Status.GAGAL, final_url=current,
                              detail="terlalu_banyak_pengalihan")

    def _attempt(self, task, url, filename, prev):
        refusal = self._host_gate(url)  # tiap lompatan, termasuk pengalihan, diperiksa ulang
        if refusal:
            return _Hop(artifact=self._gated(task, url, *refusal))
        allowed, robots, decision = self._check_robots(url, task.group)
        delay = max(self.default_delay, robots.crawl_delay or 0.0)
        if not allowed:
            self._log(url=url, status=None, hasil=Status.DILARANG_ROBOTS.value, robots=decision,
                      group=task.group, jeda=delay, keterangan=robots.detail)
            return _Hop(artifact=self._artifact(
                task, Status.DILARANG_ROBOTS, final_url=url, robots=decision, detail=robots.detail,
                delay_used=delay))
        domain = urlsplit(url).hostname
        for attempt in range(self.max_retries + 1):
            with self.limiter.lock(domain, min_interval=delay) as permit:
                hop = self._request(task, url, filename, prev, permit, delay, decision, attempt)
                if hop.backoff is not None:
                    permit.not_before = self.clock() + min(hop.backoff, self.max_backoff)
            if hop.backoff is None:
                return hop
            if hop.backoff > self.max_backoff or attempt == self.max_retries:
                return _Hop(artifact=self._artifact(
                    task, Status.GAGAL, final_url=url, robots=decision, delay_used=delay,
                    http_status=int(hop.note.split("_")[1]),
                    detail=(f"{hop.note}_retry_after_melebihi_batas" if hop.backoff > self.max_backoff
                            else f"{hop.note}_setelah_{attempt + 1}_percobaan")))
        raise AssertionError("tidak tercapai")  # pragma: no cover

    def _request(self, task, url, filename, prev, permit, delay, decision, attempt):
        headers = {}
        if prev is not None:
            if prev.get("etag"):
                headers["If-None-Match"] = prev["etag"]
            if prev.get("last_modified"):
                headers["If-Modified-Since"] = prev["last_modified"]
        status = None
        try:
            with self._http.stream("GET", url, headers=headers) as resp:
                status = resp.status_code
                hop = self._handle(task, url, resp, filename, prev, delay, decision, attempt)
        except (httpx.HTTPError, httpx.InvalidURL) as exc:
            detail = "timeout" if isinstance(exc, httpx.TimeoutException) else (
                f"kesalahan_jaringan:{type(exc).__name__}")
            hop = _Hop(artifact=self._artifact(
                task, Status.GAGAL, final_url=url, robots=decision, delay_used=delay, detail=detail))
        finally:
            self._http.cookies.clear()
        artifact = hop.artifact
        self._log(
            url=url, status=status,
            hasil=artifact.status.value if artifact else ("pengalihan" if hop.redirect else "backoff"),
            robots=decision, group=task.group, jeda=delay, menunggu=permit.waited,
            percobaan=attempt + 1, ukuran=artifact.size_bytes if artifact else None,
            keterangan=(artifact.detail if artifact else hop.redirect or hop.note) or "",
        )
        return hop

    def _backoff_seconds(self, resp, attempt):
        value = resp.headers.get("retry-after")
        if value:
            value = value.strip()
            if value.isdigit():
                return float(value)
            try:
                when = email.utils.parsedate_to_datetime(value)
                return max(0.0, when.timestamp() - self.clock())
            except (TypeError, ValueError):
                pass
        return self.backoff_base * (2 ** attempt)

    def _handle(self, task, url, resp, filename, prev, delay, decision, attempt):
        code = resp.status_code
        base = {"final_url": url, "robots": decision, "delay_used": delay, "http_status": code}
        location = resp.headers.get("location")
        if code in _REDIRECTS and location:
            target = urljoin(url, location)
            problem = _url_problem(target)
            if problem:
                return _Hop(artifact=self._artifact(task, Status.GAGAL, **base,
                                                    detail=f"pengalihan_{problem}"))
            if _LOGIN_PATH.search(urlsplit(target).path):
                return _Hop(artifact=self._artifact(
                    task, Status.PERLU_AKUN, **base, detail="dialihkan_ke_halaman_login"))
            return _Hop(redirect=target)
        if code == 304:
            if prev is None:
                return _Hop(artifact=self._artifact(task, Status.GAGAL, **base,
                                                    detail="http_304_tanpa_berkas_sebelumnya"))
            return _Hop(artifact=self._unchanged(task, prev, url, http_status=code, robots=decision,
                                                 delay=delay, detail="http_304"))
        if code in (401, 403, 407):
            return _Hop(artifact=self._artifact(task, Status.PERLU_AKUN, **base, detail=f"http_{code}"))
        if code in (429, 503):
            return _Hop(backoff=self._backoff_seconds(resp, attempt), note=f"http_{code}")
        if code != 200:
            return _Hop(artifact=self._artifact(task, Status.GAGAL, **base, detail=f"http_{code}"))

        etag = resp.headers.get("etag")
        last_modified = resp.headers.get("last-modified")
        content_type = resp.headers.get("content-type")
        meta = {**base, "etag": etag, "last_modified": last_modified, "content_type": content_type}
        declared = resp.headers.get("content-length")
        declared = int(declared) if declared and declared.isdigit() else None
        if declared is not None and declared > self.max_bytes:
            return _Hop(artifact=self._artifact(task, Status.GAGAL, **meta,
                                                detail="ukuran_melebihi_batas"))
        if prev is not None and etag and etag == prev.get("etag"):
            return _Hop(artifact=self._unchanged(task, prev, url, http_status=code, robots=decision,
                                                 delay=delay, detail="etag_sama"))
        return _Hop(artifact=self._store(task, url, resp, filename, prev, meta, declared))

    def _quarantine(self, task, url, meta, accessed, kinds, size):
        """Catat metadata penolakan (tanpa isi, tanpa nilai yang ditemukan) di ``karantina/``."""
        directory = self.data_dir / "karantina" / task.group / utc_iso(accessed)[:10]
        directory.mkdir(parents=True, exist_ok=True)
        record = {
            "url": task.url, "final_url": url, "accessed_at": utc_iso(accessed),
            "http_status": meta["http_status"], "content_type": meta["content_type"],
            "alasan": "data_pribadi_terdeteksi", "jenis_terdeteksi": kinds,
            "byte_dibaca": size, "isi_disimpan": False,
        }
        name = safe_filename(task.filename) if task.filename else derive_filename(task.url)
        (directory / f"{name}.json").write_text(
            json.dumps(record, sort_keys=True, ensure_ascii=False, indent=2) + "\n",
            encoding="utf-8", newline="\n")

    def _store(self, task, url, resp, filename, prev, meta, declared):
        accessed = self.clock()
        directory = self.data_dir / "mentah" / task.group / utc_iso(accessed)[:10]
        target = directory / filename
        sidecar = directory / f"{filename}.meta.json"
        if sidecar.exists():
            try:
                clash = json.loads(sidecar.read_text(encoding="utf-8")).get("url") != task.url
            except ValueError:
                clash = False
            if clash:
                return self._artifact(task, Status.GAGAL, **meta, detail="nama_berkas_bentrok")
        # Unduhan ditulis dulu di area sementara di luar mentah/; mentah/ hanya menerima berkas
        # yang lolos pemindaian data pribadi, login, dan CAPTCHA.
        staging = self.data_dir / ".sementara" / task.group
        staging.mkdir(parents=True, exist_ok=True)
        part = staging / f"{filename}.{os.getpid()}.part"
        digest, size, sniff = hashlib.sha256(), 0, bytearray()
        html = "html" in (meta["content_type"] or "html").lower()
        scanner = (PersonalScanner() if self.pii_gate and is_text_like(meta["content_type"], filename)
                   else None)
        aborted_pii = False

        def tidy():
            for folder in (staging, staging.parent):
                try:
                    folder.rmdir()  # hanya berhasil bila kosong
                except OSError:
                    break

        def discard():
            part.unlink(missing_ok=True)
            tidy()

        try:
            with part.open("wb") as out:
                for chunk in resp.iter_bytes():
                    size += len(chunk)
                    if size > self.max_bytes:
                        raise _TooBig
                    digest.update(chunk)
                    out.write(chunk)
                    if html and len(sniff) < SNIFF_BYTES:
                        sniff += chunk[:SNIFF_BYTES - len(sniff)]
                    if scanner is not None:
                        scanner.feed(chunk)
                        if scanner.found:
                            aborted_pii = True
                            break
            if scanner is not None and not aborted_pii:
                scanner.finish()
                aborted_pii = scanner.found
            if not aborted_pii:
                # Content-Length menghitung byte mentah (sebelum dekompresi).
                encoded = resp.headers.get("content-encoding", "identity").lower() != "identity"
                actual = resp.num_bytes_downloaded if encoded else size
                if (declared is not None and not resp.headers.get("transfer-encoding")
                        and (actual or not encoded) and actual != declared):
                    raise httpx.ReadError("isi kurang dari Content-Length")
        except _TooBig:
            discard()
            return self._artifact(task, Status.GAGAL, **meta, detail="ukuran_melebihi_batas")
        except httpx.HTTPError:
            discard()
            return self._artifact(task, Status.GAGAL, **meta, detail="respons_terpotong")
        except BaseException:
            discard()
            raise

        if html and _PASSWORD_INPUT.search(bytes(sniff)):
            discard()
            return self._artifact(task, Status.PERLU_AKUN, **meta, detail="halaman_login_terdeteksi")
        if html and _CAPTCHA.search(bytes(sniff)):
            discard()
            return self._artifact(task, Status.PERLU_AKUN, **meta, detail="captcha_terdeteksi")
        if aborted_pii:
            discard()
            kinds = scanner.kinds
            self._quarantine(task, url, meta, accessed, kinds, size)
            return self._artifact(task, Status.DITOLAK, **meta,
                                  detail=f"data_pribadi_terdeteksi:{','.join(kinds)}")

        sha = digest.hexdigest()
        if prev is not None and prev["sha256"] == sha:
            discard()
            return self._unchanged(task, prev, url, http_status=meta["http_status"],
                                   robots=meta["robots"], delay=meta["delay_used"],
                                   detail="isi_sama")
        replaced = None
        if target.exists():
            replaced = hashlib.sha256(target.read_bytes()).hexdigest()
        directory.mkdir(parents=True, exist_ok=True)
        os.replace(part, target)
        tidy()
        record = {
            "url": task.url, "final_url": url, "sha256": sha,
            "size_bytes": size, "etag": meta["etag"], "last_modified": meta["last_modified"],
            "content_type": meta["content_type"], "accessed_at": utc_iso(accessed),
            "http_status": meta["http_status"], "menggantikan_sha256": replaced,
        }
        sidecar.write_text(json.dumps(record, sort_keys=True, ensure_ascii=False, indent=2) + "\n",
                           encoding="utf-8", newline="\n")
        return self._artifact(task, Status.DIAMBIL, **meta, sha256=sha, size_bytes=size,
                              path=str(target), detail="")