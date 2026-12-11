"""Tapak, preferensi tanpa relokasi dan kelayakan hunian (KS-23). Stub KS-00: diganti pemilik task."""
from kendal.contract_v4 import not_implemented


def prefer(input):
    """Preferensi tanpa relokasi -> PreferenceResult. Lihat f-pref.json dan f-tol.json."""
    return not_implemented("kendal.siting.prefer")


def check_housing(input):
    """Kelayakan hunian -> HousingCheckResult. Lihat f-house.json."""
    return not_implemented("kendal.siting.check_housing")
