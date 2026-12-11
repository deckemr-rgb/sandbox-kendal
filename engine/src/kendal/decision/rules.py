"""Aturan status lembar pertimbangan (design.md bagian 5 langkah 11), berurutan dan berversi.

Murni: tanpa LLM, tanpa jaringan, tanpa berkas. Tidak ada nilai ambang yang dikarang: `theta` dan batas
lain datang dari masukan; bila kosong, aturan terkait tidak aktif dan hasilnya `verifikasi_lapangan`
dengan alasan `parameter_tidak_ada` (baris 5).
"""
from decimal import Decimal, InvalidOperation
from fractions import Fraction

POLICY_VERSION = "lembar-aturan-v1"

# Bukti penentu menurut urutan tetap; `housing` hanya berlaku bila opsi memerlukan relokasi.
DETERMINING = ("capacity", "land_status", "housing", "opex", "budget", "vulnerable_route")
LABELS = {
    "capacity": "kapasitas efektif",
    "land_status": "status lahan",
    "housing": "hunian relokasi",
    "opex": "biaya operasi",
    "budget": "pagu",
    "vulnerable_route": "rute kelompok rentan",
}
# Apa yang terhambat selama bukti itu belum terverifikasi.
BLOCKS = {
    "capacity": "menghambat semua keputusan karena ukuran kebutuhan dan manfaat bersandar pada kapasitas",
    "land_status": "menghambat keputusan lokasi dan pendanaan",
    "housing": "menghambat keputusan relokasi; hunian tidak dinyatakan layak",
    "opex": "menghambat keputusan pendanaan",
    "budget": "menghambat keputusan pendanaan",
    "vulnerable_route": "menghambat penilaian dampak bagi kelompok rentan",
}
# Langkah yang tetap aman dilanjutkan; hanya untuk bukti yang kekosongannya tidak membatalkan langkah tersebut.
SAFE_STEPS = {
    "opex": ["Lanjutkan penyaringan opsi dan perbandingan manfaat tanpa memutuskan pendanaan; "
             "kumpulkan biaya operasi dari pengelola layanan"],
    "housing": ["Lanjutkan opsi tanpa relokasi dan pemeriksaan hunian oleh petugas perumahan; "
                "jangan menyatakan hunian layak sebelum 10 syarat terverifikasi"],
}
# Kelas bukti yang boleh menjadi bukti penentu. Kelas lain (sintetis, diestimasi, imputasi, tak dikenal)
# membuat hasil illustrative dan bukan bukti penentu.
OBSERVED = frozenset({"observation", "observasi", "official", "resmi", "survey"})
KNOWN_NON_OBSERVED = frozenset({"synthetic", "sintetis", "estimated", "diestimasi", "imputed", "imputasi",
                                "assumption", "asumsi"})
VERIFIED = "terverifikasi"
STATUSES = ("verifikasi_lapangan", "lanjut_studi_kelayakan", "ubah_usulan", "pertimbangkan_penganggaran", "tunda")


def _number(value, name):
    if isinstance(value, dict):
        value = value.get("value")
    if value is None or value == "":
        return None
    try:
        return Fraction(Decimal(str(value)))
    except (InvalidOperation, ValueError):
        raise ValueError(f"{name} bukan bilangan: {value!r}")


def _entry(evidence, key):
    item = (evidence or {}).get(key) or {}
    return item.get("status", "tidak_ada"), item.get("class")


def _reliable(item):
    return item[0] == VERIFIED and item[1] in OBSERVED


def _basis(rule, detail, metric_id=None):
    return {"rule": rule, "metric_id": metric_id, "detail": detail}


PARAM_LABELS = {"theta_operational_vs_investment": "ambang manfaat opsi operasional terhadap investasi",
                "tolerance_default": "toleransi indikator utama", "cost": "biaya investasi"}
CLASS_WORDS = {"synthetic": "hanya data sintetis", "sintetis": "hanya data sintetis",
               "estimated": "baru berupa estimasi", "diestimasi": "baru berupa estimasi",
               "imputed": "baru berupa hasil imputasi", "imputasi": "baru berupa hasil imputasi",
               "assumption": "baru berupa asumsi", "asumsi": "baru berupa asumsi"}
IMPACT_WORDS = {"unknown": "belum diketahui", None: "belum diketahui", "within_limit": "dalam batas",
                "exceeds_verified": "melampaui batas"}


def _state_text(status, kelas, missing=False):
    """Kalimat awam tentang keadaan bukti, tanpa kunci atau enumerasi internal."""
    if missing or status == "tidak_ada":
        return "belum diketahui"
    if status != VERIFIED:
        return "belum terverifikasi"
    return CLASS_WORDS.get(kelas, "kelas buktinya belum jelas") + ", belum dapat dianggap terverifikasi"


def _money(value):
    return str(value.numerator) if value.denominator == 1 else format(Decimal(value.numerator) / Decimal(value.denominator), "f")


def _result(status, row, mode, reasons, blockers, steps, basis, reason_code=None, missing=()):
    out = {"status": status, "rule_row": row, "mode": mode, "blockers": list(blockers),
           "safe_next_steps": list(steps), "status_basis": basis, "illustrative_reasons": list(reasons),
           "policy_version": POLICY_VERSION}
    if reason_code:
        out["reason_code"] = reason_code
    if missing:
        out["missing_parameters"] = list(missing)
    return out


def decide_status(input):
    """Status lembar dari aturan berurutan baris 0-5. Lihat contracts/fixtures/kendal-v4/f-sheet.json."""
    evidence = input.get("evidence") or {}
    keys = [k for k in DETERMINING if k != "housing" or input.get("relocation")]
    items = {k: _entry(evidence, k) for k in keys}
    cost = _number(input.get("cost"), "cost")
    ceiling = _number(input.get("budget_ceiling"), "budget_ceiling")
    theta = _number(input.get("theta"), "theta")
    option = input.get("operational_option")
    impact = input.get("vulnerable_impact")
    beyond = input.get("benefit_beyond_tolerance")

    reasons = [f"{LABELS[k].capitalize()}: kelas bukti bukan observasi lapangan ({_state_text(VERIFIED, items[k][1])})"
               + ("" if items[k][1] in KNOWN_NON_OBSERVED else "; kelas_bukti_tidak_tegas")
               for k in keys if items[k][0] != "tidak_ada" and items[k][1] not in OBSERVED and not (k == "budget" and ceiling is None)]
    if input.get("demo") or input.get("mode") == "demo":
        reasons.append("mode demo: aturan teori usulan dipakai")
    mode = "illustrative" if reasons else "keputusan"
    unreliable = [k for k in keys if not _reliable(items[k])]
    missing_budget = ceiling is None
    blockers = [k for k in keys if k in unreliable or (k == "budget" and missing_budget)]

    # Baris 0: hanya bukti non-sintetis; tidak boleh ada bukti penentu sintetis/diestimasi pada lembar ini.
    if not reasons:
        vulnerable_hit = impact == "exceeds_verified" and _reliable(items["vulnerable_route"])
        benefit_hit = beyond is False and _reliable(items["capacity"])
        if vulnerable_hit or benefit_hit:
            basis = []
            if vulnerable_hit:
                basis.append(_basis("baris_0_dampak_rentan_melampaui_batas",
                                    "Dampak bagi kelompok rentan sudah terverifikasi melampaui batas."))
            if benefit_hit:
                basis.append(_basis("baris_0_manfaat_dalam_toleransi",
                                    "Selisih manfaat terhadap kondisi tanpa proyek berada dalam toleransi indikator utama."))
            return _result("tunda", 0, mode, reasons, [], [], basis)

    # Baris 1: bukti penentu belum terverifikasi atau sintetis/diestimasi.
    if blockers:
        basis = []
        for k in blockers:
            status, kelas = items[k]
            if k == "budget" and missing_budget and status == VERIFIED:
                status = "pagu_kosong"
            basis.append(_basis("baris_1_bukti_penentu_belum_terverifikasi",
                                f"{LABELS[k].capitalize()} {_state_text(status, kelas, missing=(k == 'budget' and missing_budget))}; {BLOCKS[k]}.", metric_id=k))
        steps = [s for k in blockers for s in SAFE_STEPS.get(k, [])]
        return _result("verifikasi_lapangan", 1, mode, reasons, blockers, steps, basis)

    # Baris 2.
    if input.get("financial_feasibility") == "missing_input":
        basis = [_basis("baris_2_kelayakan_finansial_belum_dihitung",
                        "Bukti penentu sudah lengkap, tetapi kelayakan finansial belum dihitung.")]
        return _result("lanjut_studi_kelayakan", 2, mode, reasons, [], [], basis)

    missing = []
    if beyond is None:
        missing.append("tolerance_default")
    if cost is None:
        missing.append("cost")

    # Baris 3: pagu kurang, atau opsi operasional >= theta pada biaya lebih rendah.
    if cost is not None and cost > ceiling:
        basis = [_basis("baris_3_pagu_kurang", f"Pagu {_money(ceiling)} lebih kecil dari biaya {_money(cost)}.")]
        return _result("ubah_usulan", 3, mode, reasons, [], [], basis)
    if option:
        if theta is None:
            missing.append("theta_operational_vs_investment")
        else:
            ratio = _number(option.get("benefit_ratio"), "benefit_ratio")
            if ratio is not None and ratio >= theta and option.get("cost_lower"):
                basis = [_basis("baris_3_opsi_operasional_unggul",
                                f"Opsi operasional memberi {float(ratio):g} dari manfaat investasi, di atas ambang usulan {float(theta):g}, "
                                "dengan biaya lebih rendah.")]
                return _result("ubah_usulan", 3, mode, reasons, [], [], basis)

    # Baris 4: semua gerbang terpenuhi.
    if not missing and beyond is True and impact == "within_limit" and cost <= ceiling:
        if input.get("inventory_cross_validated") is False:
            basis = [_basis("baris_4_inventaris_tak_lengkap",
                            "Inventaris belum divalidasi silang ke daftar resmi, sehingga status tidak melampaui studi kelayakan lanjutan.")]
            return _result("lanjut_studi_kelayakan", 2, mode, reasons, [], [], basis, reason_code="inventaris_tak_lengkap")
        basis = [_basis("baris_4_gerbang_terpenuhi",
                        f"Bukti penentu lengkap, manfaat di luar toleransi, dampak bagi kelompok rentan dalam batas, dan biaya {_money(cost)} muat dalam pagu {_money(ceiling)}.")]
        return _result("pertimbangkan_penganggaran", 4, mode, reasons, [], [], basis)

    # Baris 5.
    if missing:
        basis = [_basis("baris_5_parameter_tidak_ada",
                        "Aturan terkait tidak diaktifkan karena parameter belum ditetapkan: " + ", ".join(PARAM_LABELS[m] for m in missing) + ".")]
        return _result("verifikasi_lapangan", 5, mode, reasons, missing, [], basis,
                       reason_code="parameter_tidak_ada", missing=missing)
    basis = [_basis("baris_5_aturan_tidak_mencakup",
                    f"Tidak ada aturan 0 sampai 4 yang cocok; dampak bagi kelompok rentan {IMPACT_WORDS.get(impact, 'belum diketahui')}.")]
    return _result("verifikasi_lapangan", 5, mode, reasons, [], [], basis, reason_code="aturan_tidak_mencakup")
