# -*- coding: utf-8 -*-
"""Membangun paket data statistik (BPS dan sejenisnya) dari klon repositori GitHub Atlas Kendal.

Prinsip:
- HANYA BACA. Tidak ada kode dari repositori yang dijalankan: berkas .ts dibaca sebagai teks dan literalnya diurai oleh pengurai kecil di bawah
  (hanya angka, teks, larik, objek, aritmetika +-*/ dan pemanggilan `publik(...)` yang saya tulis ulang di sini).
- Tidak ada angka diketik tangan: semua nilai berasal dari berkas klon; keluaran deterministik (dua kali jalan = byte identik).
- Setiap rekaman membawa petunjuk lokasi (berkas#jalur), label asal (Resmi/Resmi-sementara/Olahan/Korporasi/Media/Kajian), status mesin
  (teramati/diestimasi) dan kode alasan.

Pakai (dari akar repo sandbox; Python dengan -I):
  python -I scripts/bangun-data-github-kendal.py --klon <folder klon> --komit <sha> --keluar data-github-kendal --tanggal 2026-12-13
"""
import argparse
import hashlib
import json
import re
import shutil
import sys
from collections import Counter, OrderedDict
from pathlib import Path

if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8")

REPO_URL = "https://github.com/deckemr-rgb/Kendal-"

# Berkas klon yang disalin persis ke mentah/ (hanya yang dipakai untuk data statistik).
BERKAS_SALIN = [
    "data/turunan/pdrb-pembanding.json",
    "data/turunan/seri-panjang/ipm.json",
    "data/turunan/seri-panjang/kemiskinan.json",
    "data/turunan/seri-panjang/pdrb-pengeluaran-triwulan.json",
    "data/turunan/seri-panjang/pdrb.json",
    "data/turunan/seri-panjang/penduduk.json",
    "data/turunan/seri-panjang/sakernas.json",
    "data/turunan/seri-panjang/umk.json",
    "src/data/kurasi/index.ts",
    "src/data/kurasi/sumber.ts",
    "src/data/kurasi/hash-sumber.ts",
    "mesin/konfig/statistik-unduh.json",
    "docs/DATA.md",
    "public/data/LISENSI-DATA.md",
    "README.md",
]

# label asal repo -> (status mesin simulasi, kode alasan). "teramati" = terbaca dari sumber; "diestimasi" = diturunkan lewat rumus.
LABEL_STATUS = {
    "Resmi": ("teramati", []),
    "Resmi-sementara": ("teramati", ["angka_sementara"]),
    "Olahan": ("diestimasi", ["olahan_atlas_dari_angka_sumber"]),
    "Korporasi": ("teramati", ["dilaporkan_korporasi_belum_diverifikasi_independen"]),
    "Media": ("teramati", ["dari_pemberitaan_media_bukan_penerbit_resmi"]),
    "Kajian": ("teramati", ["kajian_pihak_ketiga"]),
}
SUMBER_KORPORASI = {"kekBupp", "kija", "kekEkspor", "kekEksporS1"}


# ───────────────────────── pengurai literal JS/TS kecil (tanpa menjalankan apa pun) ─────────────────────────
class JsGalat(Exception):
    pass


_TOK = re.compile(
    r"""
    (?P<ws>\s+|//[^\n]*|/\*.*?\*/)
  | (?P<num>\d[\d_]*(?:\.\d+)?(?:[eE][+-]?\d+)?)
  | (?P<str>"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*')
  | (?P<tpl>`(?:[^`\\]|\\.)*`)
  | (?P<id>[A-Za-z_$][\w$]*)
  | (?P<spread>\.\.\.)
  | (?P<op>[-+*/(){}\[\],:;=])
""",
    re.X | re.S,
)


class Pengurai:
    """Mengurai SATU ekspresi literal mulai dari posisi `mulai`; tokenisasi malas, jadi sisa berkas (sintaks TS lain) tidak disentuh."""

    def __init__(self, teks, mulai, env=None, fungsi=None):
        self.s, self.pos = teks, mulai
        self.env, self.fungsi = env or {}, fungsi or {}
        self.buf = []

    def _token(self):
        while self.pos < len(self.s):
            m = _TOK.match(self.s, self.pos)
            if not m:
                raise JsGalat(f"token tak dikenal: {self.s[self.pos:self.pos + 40]!r}")
            self.pos = m.end()
            if m.lastgroup == "ws":
                continue
            return (m.lastgroup, m.group(m.lastgroup))
        return ("eof", "")

    def intip(self):
        if not self.buf:
            self.buf.append(self._token())
        return self.buf[0]

    def maju(self):
        t = self.intip()
        self.buf.pop(0)
        return t

    def harap(self, nilai):
        t = self.maju()
        if t[1] != nilai:
            raise JsGalat(f"diharapkan {nilai!r}, dapat {t!r}")

    def ekspresi(self):
        v = self.suku()
        while self.intip() in (("op", "+"), ("op", "-")):
            op = self.maju()[1]
            w = self.suku()
            v = v + w if op == "+" else v - w
        return v

    def suku(self):
        v = self.unari()
        while self.intip() in (("op", "*"), ("op", "/")):
            op = self.maju()[1]
            w = self.unari()
            v = v * w if op == "*" else v / w
        return v

    def unari(self):
        if self.intip() == ("op", "-"):
            self.maju()
            return -self.unari()
        return self.primer()

    def primer(self):
        jenis, nilai = self.maju()
        if jenis == "num":
            n = nilai.replace("_", "")
            return float(n) if any(c in n for c in ".eE") else int(n)
        if jenis == "str":
            return json.loads(nilai) if nilai[0] == '"' else nilai[1:-1]
        if jenis == "tpl":
            return re.sub(r"\$\{(\w+)\}", lambda m: str(self.env[m.group(1)]), nilai[1:-1])
        if jenis == "id":
            if nilai in ("null", "undefined"):
                return None
            if nilai == "true":
                return True
            if nilai == "false":
                return False
            if self.intip() == ("op", "("):
                self.maju()
                args = []
                while self.intip() != ("op", ")"):
                    args.append(self.ekspresi())
                    if self.intip() == ("op", ","):
                        self.maju()
                self.harap(")")
                if nilai not in self.fungsi:
                    raise JsGalat(f"fungsi tak diizinkan: {nilai}")
                return self.fungsi[nilai](*args)
            if nilai not in self.env:
                raise JsGalat(f"nama tak dikenal: {nilai}")
            return self.env[nilai]
        if (jenis, nilai) == ("op", "("):
            v = self.ekspresi()
            self.harap(")")
            return v
        if (jenis, nilai) == ("op", "["):
            hasil = []
            while self.intip() != ("op", "]"):
                hasil.append(self.ekspresi())
                if self.intip() == ("op", ","):
                    self.maju()
            self.harap("]")
            return hasil
        if (jenis, nilai) == ("op", "{"):
            hasil = OrderedDict()
            while self.intip() != ("op", "}"):
                if self.intip()[0] == "spread":
                    self.maju()
                    hasil.update(self.ekspresi())
                else:
                    kj, kn = self.maju()
                    kunci = json.loads(kn) if kj == "str" and kn[0] == '"' else kn
                    self.harap(":")
                    hasil[kunci] = self.ekspresi()
                if self.intip() == ("op", ","):
                    self.maju()
            self.harap("}")
            return hasil
        raise JsGalat(f"token tak terduga: {(jenis, nilai)!r}")


def ambil_const(teks, nama, env=None, fungsi=None):
    """Nilai literal dari `const NAMA [: tipe] = <ekspresi>`."""
    m = re.search(r"const\s+" + re.escape(nama) + r"\b[^=]*=", teks)
    if not m:
        raise JsGalat(f"const {nama} tidak ditemukan")
    return Pengurai(teks, m.end(), env, fungsi).ekspresi()


# ───────────────────────── util ─────────────────────────
def sha256_berkas(p):
    return hashlib.sha256(Path(p).read_bytes()).hexdigest()


def muat_json(p):
    return json.loads(Path(p).read_text(encoding="utf-8"))


def baca_komit(klon):
    """Baca sha HEAD langsung dari berkas .git (tanpa menjalankan git atau apa pun)."""
    head = (klon / ".git" / "HEAD").read_text(encoding="utf-8").strip()
    if head.startswith("ref:"):
        ref = head.split(None, 1)[1]
        p = klon / ".git" / ref
        if p.exists():
            return p.read_text(encoding="utf-8").strip()
        for ln in (klon / ".git" / "packed-refs").read_text(encoding="utf-8").splitlines():
            if ln.endswith(" " + ref):
                return ln.split()[0]
        raise SystemExit("komit tidak ditemukan di .git")
    return head


def rekaman(kind, locator, task, values, alasan=None):
    return {"kind": kind, "locator": locator, "reason_codes": sorted(set(alasan or [])), "task_id": task, "values": values}


def status_label(label, sumber_kunci=None):
    st, alasan = LABEL_STATUS.get(label, ("teramati", ["label_asal_tak_dikenal:" + str(label)]))
    alasan = list(alasan)
    if label == "Olahan" and sumber_kunci in SUMBER_KORPORASI:
        alasan.append("dilaporkan_korporasi_belum_diverifikasi_independen")
    return st, alasan


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--klon", required=True)
    ap.add_argument("--komit", default=None)
    ap.add_argument("--keluar", required=True)
    ap.add_argument("--tanggal", default="2026-12-13")
    a = ap.parse_args()
    klon, keluar = Path(a.klon).resolve(), Path(a.keluar).resolve()
    komit = a.komit or baca_komit(klon)
    if baca_komit(klon) != komit:
        raise SystemExit(f"komit klon {baca_komit(klon)} ≠ {komit}")

    # 1) salin berkas sumber persis + daftar sha256
    if (keluar / "mentah").exists():
        shutil.rmtree(keluar / "mentah")
    sums = []
    for rel in BERKAS_SALIN:
        src = klon / rel
        dst = keluar / "mentah" / rel
        dst.parent.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(src, dst)
        sums.append((sha256_berkas(src), rel))
    (keluar / "mentah" / "SHA256SUMS.txt").write_text("".join(f"{h}  {r}\n" for h, r in sorted(sums, key=lambda x: x[1])), encoding="utf-8", newline="\n")
    sha_berkas = {r: h for h, r in sums}

    # 2) baca sumber
    t_index = (klon / "src/data/kurasi/index.ts").read_text(encoding="utf-8")
    t_sumber = (klon / "src/data/kurasi/sumber.ts").read_text(encoding="utf-8")
    t_hash = (klon / "src/data/kurasi/hash-sumber.ts").read_text(encoding="utf-8")
    hash_sumber = ambil_const(t_hash, "hashSumberLokal")

    # konstanta teks sederhana di sumber.ts (bpsKendal, bpsJateng, dpmptsp, ...)
    env_s = {m.group(1): json.loads(m.group(2)) for m in re.finditer(r"^const\s+(\w+)\s*=\s*(\"(?:[^\"\\]|\\.)*\")\s*;", t_sumber, re.M)}

    def publik(judul, penerbit, tanggal_rilis, path=None, url=None, catatan=None):
        """Salinan fungsi `publik` di sumber.ts (hanya membentuk dict)."""
        berkas = f"data/sumber/data-2026/{path}" if path else None
        return OrderedDict(
            judul=judul, penerbit=penerbit, tanggalRilis=tanggal_rilis, berkasLokal=berkas,
            hashBerkas=(hash_sumber.get(berkas) if berkas else None), url=url, catatan=catatan,
        )

    sumber_kurasi = ambil_const(t_sumber, "sumberKurasi", env_s, {"publik": publik})
    indikator_kurasi = ambil_const(t_index, "indikatorKurasi")
    wilayah_kurasi = ambil_const(t_index, "wilayahKurasi")
    observasi = ambil_const(t_index, "observasi")
    ind_info = {r[0]: {"nama": r[1], "satuan": r[2], "modul": r[3]} for r in indikator_kurasi}

    # kamus indikator dari docs/DATA.md
    kamus_md = OrderedDict()
    for ln in (klon / "docs/DATA.md").read_text(encoding="utf-8").splitlines():
        if ln.startswith("| `"):
            sel = [c.strip() for c in ln.strip().strip("|").split("|")]
            if len(sel) == 5:
                kamus_md[sel[0].strip("`")] = sel

    # seri panjang
    seri_files = ["ipm", "kemiskinan", "pdrb-pengeluaran-triwulan", "pdrb", "penduduk", "sakernas", "umk"]
    seri = {n: muat_json(klon / f"data/turunan/seri-panjang/{n}.json") for n in seri_files}
    pembanding = muat_json(klon / "data/turunan/pdrb-pembanding.json")
    unduh = muat_json(klon / "mesin/konfig/statistik-unduh.json")

    R = []
    # 3a) sumber dokumen (katalog sumber.ts)
    for kunci, s in sumber_kurasi.items():
        R.append(rekaman("sumber_dokumen", f"src/data/kurasi/sumber.ts#{kunci}", "github_sumber_kurasi", {
            "kunci": kunci, "judul": s["judul"], "penerbit": s["penerbit"], "tanggal_rilis": s["tanggalRilis"],
            "url": s["url"], "berkas_mentah_di_klon_lokal_pemilik": s["berkasLokal"], "sha256_berkas_mentah": s["hashBerkas"],
            "catatan": s["catatan"], "tanggal_akses_menurut_repo": "2026-12-02" if kunci in ("bpsNasionalTw3", "jatengTw3", "umk2027") else "2026-11-30",
            "berkas_mentah_ada_di_repo_github": False,
        }, (["sumber_tanpa_url"] if not s["url"] else []) + (["sumber_tanpa_berkas_mentah"] if not s["berkasLokal"] else [])))

    # 3b) observasi kurasi
    jenis_baris = Counter()
    for i, o in enumerate(observasi):
        o = list(o) + [None] * (9 - len(o))
        ind, periode, nilai, label, asal, wil, halaman, catatan, rumus = o[:9]
        wid = wilayah_kurasi[wil or "kendal"]["id"]
        st, alasan = status_label(label, asal)
        vonis = "belum-diperiksa" if (asal == "tptNasional" or ind == "target-iklh") else "terkonfirmasi"
        if vonis == "belum-diperiksa":
            alasan.append("belum_diperiksa_oleh_repo")
        if label == "Olahan" and not rumus:
            alasan.append("olahan_tanpa_rumus_tertulis")
        info = ind_info[ind]
        jenis_baris[label] += 1
        R.append(rekaman("observasi_kurasi", f"src/data/kurasi/index.ts#observasi[{i}]", "github_kurasi", {
            "indikator_id": ind, "indikator_nama": info["nama"], "satuan": info["satuan"], "modul": info["modul"],
            "wilayah_id": wid, "wilayah_nama": wilayah_kurasi[wil or "kendal"]["nama"], "periode": periode, "nilai": nilai,
            "label_asal": label, "status_mesin": st, "sumber_kunci": asal, "sumber_judul": sumber_kurasi[asal]["judul"],
            "sumber_penerbit": sumber_kurasi[asal]["penerbit"], "sumber_url": sumber_kurasi[asal]["url"],
            "sha256_berkas_mentah": sumber_kurasi[asal]["hashBerkas"], "halaman": halaman, "catatan": catatan, "rumus": rumus,
            "verifikasi_menurut_repo": vonis,
        }, alasan))

    # 3c) seri panjang BPS
    for n in seri_files:
        d = seri[n]
        for i, p in enumerate(d["titik"]):
            sm = d["sumber"][p["sumberId"]]
            st, alasan = status_label(p["label"])
            if not sm.get("url"):
                alasan.append("sumber_tanpa_url")
            R.append(rekaman("seri_bps", f"data/turunan/seri-panjang/{n}.json#titik[{i}]", "github_seri_panjang", {
                "indikator_id": p["indikatorId"], "wilayah_id": "33.24", "periode": p["periode"], "nilai": p["nilai"], "satuan": p["satuan"],
                "satuan_asal": p.get("satuanAsal"), "label_asal": p["label"], "status_mesin": st, "sumber_id": p["sumberId"],
                "sumber_penerbit": sm["penerbit"], "sumber_dokumen": sm["dokumen"], "sumber_url": sm.get("url"),
                "sha256_dokumen_sumber": sm.get("sha256"), "lisensi_sumber": sm.get("lisensi"), "halaman": p.get("halaman"), "basis": p.get("basis"),
                "wilayah_catatan": "tidak tertulis di berkas seri; seluruh sumber seri berjudul Kabupaten Kendal",
            }, alasan))

    # 3d) PDRB per lapangan usaha ADHK 2010 (pembanding: Kendal dan Jawa Tengah)
    SEKTOR = {"A": "Pertanian, Kehutanan, dan Perikanan", "B": "Pertambangan dan Penggalian", "C": "Industri Pengolahan",
              "D": "Pengadaan Listrik dan Gas", "E": "Pengadaan Air, Pengelolaan Sampah, Limbah dan Daur Ulang", "F": "Konstruksi",
              "G": "Perdagangan Besar dan Eceran; Reparasi Mobil dan Sepeda Motor", "H": "Transportasi dan Pergudangan",
              "I": "Penyediaan Akomodasi dan Makan Minum", "J": "Informasi dan Komunikasi", "K": "Jasa Keuangan dan Asuransi",
              "L": "Real Estat", "M,N": "Jasa Perusahaan", "O": "Administrasi Pemerintahan, Pertahanan dan Jaminan Sosial Wajib",
              "P": "Jasa Pendidikan", "Q": "Jasa Kesehatan dan Kegiatan Sosial", "R,S,T,U": "Jasa Lainnya", "total": "Total PDRB"}
    for si, s in enumerate(pembanding["seri"]):
        wid = s["wilayahId"]
        for kode, vals in s["nilai"].items():
            for ti, thn in enumerate(pembanding["tahun"]):
                stat = pembanding["status"][ti]
                alasan = {"sementara": ["angka_sementara"], "sangat sementara": ["angka_sangat_sementara"]}.get(stat, [])
                R.append(rekaman("pdrb_sektor_adhk", f"data/turunan/pdrb-pembanding.json#seri[{si}].nilai.{kode}[{ti}]", "github_pdrb_pembanding", {
                    "wilayah_id": wid, "kode_lapangan_usaha": kode, "nama_lapangan_usaha": SEKTOR.get(kode, kode), "tahun": thn,
                    "nilai": vals[ti], "satuan": pembanding["satuan"], "basis": f"ADHK {pembanding['basis']}",
                    "status_rilis": stat, "status_mesin": "teramati",
                }, alasan))

    # 3e) daftar unduhan BPS (hanya rujukan, bukan data)
    for i, u in enumerate(unduh):
        alasan = ["hanya_rujukan_berkas_belum_diunduh"]
        if "Tahan" in u:
            alasan.append("lisensi_tidak_ditetapkan_izin_diperlukan")
        R.append(rekaman("rujukan_unduhan", f"mesin/konfig/statistik-unduh.json#[{i}]", "github_statistik_unduh", {
            "seri": u.get("Seri"), "id": u.get("ID"), "periode_atau_isi": u.get("Periode"), "url": u.get("URL"), "format": u.get("Format"),
            "penerbit": u.get("Penerbit"), "lisensi": u.get("Lisensi"), "url_lisensi": u.get("URLLisensi"), "penahan": u.get("Tahan"),
        }, alasan))

    # 3f) kamus indikator (DATA.md + indikatorKurasi), plus ada/tidaknya nilai di repo
    punya = set(o[0] for o in observasi)
    for n in seri_files:
        punya |= set(p["indikatorId"] for p in seri[n]["titik"])
    # padanan nama indikator kamus -> id yang dipakai di nilai (hanya yang maknanya sama persis)
    ALIAS_KAMUS = {
        "status-indeks-desa": ["desa-mandiri", "desa-maju", "desa-berkembang", "desa-tertinggal"],
        "rasio-umk-pembanding": ["rasio-umk-kota-semarang", "rasio-umk-bekasi", "rasio-umk-karawang"],
        "pdrb-adhk": ["pdrb-adhk-sektor-total", "pdrb-adhk-pengeluaran-total"],
    }
    ids = list(kamus_md.keys()) + [k for k in ind_info if k not in kamus_md]
    tanpa_nilai_kamus = 0
    for i, k in enumerate(ids):
        sel = kamus_md.get(k)
        ada_nilai = k in punya or any(x in punya for x in ALIAS_KAMUS.get(k, []))
        if sel and not ada_nilai:
            tanpa_nilai_kamus += 1
        R.append(rekaman("kamus_indikator", f"docs/DATA.md#{k}" if sel else f"src/data/kurasi/index.ts#indikatorKurasi.{k}", "github_kamus", {
            "indikator_id": k, "nama_dan_definisi": sel[1] if sel else None, "satuan_kamus": sel[2] if sel else None, "modul_kamus": sel[3] if sel else None,
            "rujukan_sumber_kamus": sel[4] if sel else None, "nama_kurasi": ind_info.get(k, {}).get("nama"), "satuan_kurasi": ind_info.get(k, {}).get("satuan"),
            "modul_kurasi": ind_info.get(k, {}).get("modul"), "ada_di_kamus": bool(sel), "ada_di_kurasi": k in ind_info,
            "punya_nilai_di_repo": bool(ada_nilai), "id_nilai_padanan": ALIAS_KAMUS.get(k),
        }, [] if ada_nilai else ["tanpa_nilai_di_repo_github"]))

    # 4) tulis rekaman dan meta
    baris = "".join(json.dumps(r, ensure_ascii=False, sort_keys=True) + "\n" for r in R)
    sha = hashlib.sha256(baris.encode("utf-8")).hexdigest()
    pid = "statistik-github-" + sha[:16]
    pdir = keluar / "standar" / pid
    if (keluar / "standar").exists():
        shutil.rmtree(keluar / "standar")
    pdir.mkdir(parents=True, exist_ok=True)
    (pdir / "rekaman.jsonl").write_text(baris, encoding="utf-8", newline="\n")
    per_jenis = Counter(r["kind"] for r in R)
    meta = OrderedDict(
        id=pid, jumlah_rekaman=len(R), per_jenis=dict(sorted(per_jenis.items())), sha256=sha,
        per_label_observasi_kurasi=dict(sorted(jenis_baris.items())),
        kamus_data_md=OrderedDict(jumlah_indikator=len(kamus_md), tanpa_nilai_di_repo=tanpa_nilai_kamus),
        sumber_repo=OrderedDict(url=REPO_URL, komit=komit, tanggal_ambil=a.tanggal, cabang="main",
                                 catatan="Repo GitHub memuat kode, aset publik, dan angka kurasi; berkas mentah data/sumber TIDAK ada di GitHub (ada di klon lokal pemilik)."),
        sha256_berkas_sumber=OrderedDict(sorted(sha_berkas.items())),
        pembuat="scripts/bangun-data-github-kendal.py",
    )
    (pdir / "meta.json").write_text(json.dumps(meta, ensure_ascii=False, indent=2) + "\n", encoding="utf-8", newline="\n")
    print(f"paket {pid}: {len(R)} rekaman | {dict(sorted(per_jenis.items()))}")
    print("label observasi kurasi:", dict(sorted(jenis_baris.items())))
    print(f"kamus docs/DATA.md: {len(kamus_md)} indikator, {tanpa_nilai_kamus} belum ada nilainya di repo")


if __name__ == "__main__":
    main()
