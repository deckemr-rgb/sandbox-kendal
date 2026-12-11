from datetime import date

import pytest

from kendal.contract_v4 import validate
from kendal.theory import (
    REASON_CONFLICT, REASON_NO_RULE, RuleConflictError, detect_conflicts, held_indicators,
    indicator_id, resolve_indicator, value_or_raise,
)
from test_kendal_v4_ks15_support import rule

ARGS = ("pendidikan", "SD uji", "jarak_maks_uji", "Wilayah Uji")


def pair(**second):
    return [rule("aturan-a", value=3), rule("aturan-b", value=5, **second)]


def test_dua_hard_bertentangan_menghentikan_indikator_dan_pesan_menyebut_keduanya():
    rules = pair()
    (conflict,) = detect_conflicts(rules)
    validate("RuleConflict", conflict)
    assert conflict["rule_ids"] == ["aturan-a", "aturan-b"]
    assert "aturan-a" in conflict["message"] and "aturan-b" in conflict["message"]
    assert "nilai berbeda" in conflict["message"]
    assert conflict["period"] == {"from": "2020-01-01", "to": None}
    result = resolve_indicator(rules, *ARGS)
    assert result["held"] is True and result["status"] == "missing_input" and result["value"] is None
    assert result["reason_codes"] == [REASON_CONFLICT]
    assert result["rule_ids"] == ["aturan-a", "aturan-b"] and result["conflicts"] == [conflict]
    with pytest.raises(RuleConflictError) as raised:
        value_or_raise(rules, *ARGS)
    assert "aturan-a" in str(raised.value) and "aturan-b" in str(raised.value)
    assert held_indicators(rules) == [{"indicator_id": indicator_id(rules[0]), "reason_codes": [REASON_CONFLICT]}]


def test_held_indicators_sesuai_bentuk_diagnosis():
    (entry,) = held_indicators(pair())
    assert set(entry) == {"indicator_id", "reason_codes"} and entry["reason_codes"]


def test_satu_aturan_menghasilkan_nilai():
    result = resolve_indicator([rule("aturan-a", value=3)], *ARGS)
    assert (result["status"], result["held"], result["value"], result["unit"]) == ("computed", False, 3, "km")
    assert result["rule_ids"] == ["aturan-a"] and result["conflicts"] == []


def test_nilai_sama_adalah_duplikat_bukan_konflik():
    rules = [rule("aturan-a", value=3), rule("aturan-b", value=3)]
    assert detect_conflicts(rules) == []
    assert resolve_indicator(rules, *ARGS)["rule_ids"] == ["aturan-a", "aturan-b"]


def test_satuan_berbeda_adalah_konflik():
    rules = [rule("aturan-a", value=3, unit="km"), rule("aturan-b", value=3, unit="m")]
    (conflict,) = detect_conflicts(rules)
    assert "satuan berbeda" in conflict["message"]


@pytest.mark.parametrize("second", [
    {"region_scope": "Wilayah Lain"},
    {"level": "SMP uji"},
    {"variable": "variabel_lain"},
    {"family_id": "kesehatan"},
    {"kind": "preference"},
])
def test_tanpa_irisan_indikator_wilayah_atau_jenis_bukan_konflik(second):
    assert detect_conflicts(pair(**second)) == []


def test_wilayah_dibandingkan_tanpa_peka_huruf_dan_spasi():
    assert len(detect_conflicts(pair(region_scope="  wilayah   UJI "))) == 1


def test_periode_tidak_beririsan_bukan_konflik_dan_irisan_dilaporkan():
    first = rule("aturan-a", value=3, valid_from="2018-01-01", valid_to="2019-12-31")
    later = rule("aturan-b", value=5, valid_from="2020-01-01")
    assert detect_conflicts([first, later]) == []
    overlap = rule("aturan-c", value=9, valid_from="2019-06-01", valid_to="2021-05-31")
    conflicts = detect_conflicts([first, later, overlap])
    periods = {tuple(c["rule_ids"]): c["period"] for c in conflicts}
    assert periods[("aturan-a", "aturan-c")] == {"from": "2019-06-01", "to": "2019-12-31"}
    assert periods[("aturan-b", "aturan-c")] == {"from": "2020-01-01", "to": "2021-05-31"}


def test_ujung_periode_inklusif():
    a = rule("aturan-a", value=3, valid_to="2020-12-31")
    b = rule("aturan-b", value=5, valid_from="2020-12-31")
    assert len(detect_conflicts([a, b])) == 1


def test_konflik_hanya_menahan_indikator_pada_tanggal_yang_beririsan():
    first = rule("aturan-a", value=3, valid_from="2018-01-01", valid_to="2020-06-30")
    second = rule("aturan-b", value=5, valid_from="2020-01-01", valid_to="2020-12-31")
    assert resolve_indicator([first, second], *ARGS, on_date="2020-03-01")["held"] is True
    after = resolve_indicator([first, second], *ARGS, on_date=date(2020, 9, 1))
    assert after["held"] is False and after["value"] == 5 and after["rule_ids"] == ["aturan-b"]


def test_tanpa_aturan_hard_ditahan_dengan_alasan_bukan_nol():
    result = resolve_indicator([rule("aturan-p", kind="preference")], *ARGS)
    assert result["held"] and result["value"] is None and result["reason_codes"] == [REASON_NO_RULE]
    assert result["preferences"] == ["aturan-p"]
    assert resolve_indicator([], *ARGS)["value"] is None


def test_aturan_nilai_nol_adalah_nilai_terukur_bukan_kosong():
    result = resolve_indicator([rule("aturan-a", value=0)], *ARGS)
    assert result["status"] == "computed" and result["value"] == 0


def test_nilai_teks_yang_berbeda_konflik():
    rules = [rule("aturan-a", value="ya"), rule("aturan-b", value="tidak")]
    assert len(detect_conflicts(rules)) == 1


def test_tiga_aturan_menghasilkan_pasangan_berurutan():
    rules = [rule("aturan-c", value=7), rule("aturan-a", value=3), rule("aturan-b", value=5)]
    pairs = [tuple(c["rule_ids"]) for c in detect_conflicts(rules)]
    assert pairs == [("aturan-a", "aturan-b"), ("aturan-a", "aturan-c"), ("aturan-b", "aturan-c")]
