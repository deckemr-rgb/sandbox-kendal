"""Penjalan kolektor lokal untuk POST /v4/kendal/collections (hanya mode lokal).

Pengambilan langsung ditolak klien KS-10 selama kontak User-Agent belum ditetapkan pemilik; penolakan itu
dicatat sebagai kesenjangan pada manifes dan TIDAK dihindari. Hanya kelompok `fasilitas` yang sudah
dihubungkan ke pipa inventaris KS-12; kelompok lain melaporkan kesenjangan `kolektor_belum_dihubungkan`.
"""

GROUPS = ("statistik", "fasilitas", "jaringan", "ekonomi", "regulasi")
OK_STATUSES = {"diambil", "tidak_berubah"}
GAP_STATUSES = ("dilarang_robots", "perlu_akun", "gagal", "dilewati_lisensi")


def _gap(source, status, requested_from):
    """Kesenjangan sesuai CollectionState: status di luar enumerasi kontrak menjadi `gagal` dan sebabnya
    dipindahkan ke nama sumber (tidak ada yang dibuang)."""
    if status not in GAP_STATUSES:
        source, status = f"{source} [{status}]", "gagal"
    return {"source": source, "status": status, "requested_from": requested_from}


normalize_gap = lambda gap: _gap(gap["source"], gap["status"], gap["requested_from"])  # noqa: E731


def run_group(group, period=None, data_dir=None):
    """Hasil {status, manifest, gaps}. Tidak pernah melempar: kegagalan menjadi status failed dengan kesenjangan."""
    if group != "fasilitas":
        return {"status": "succeeded", "manifest": {"files": 0, "period": period},
                "gaps": [_gap(group, "kolektor_belum_dihubungkan", "koordinator")]}
    try:
        from kendal.data.collectors import HttpClient
        from kendal.data.collectors.fasilitas import default_members, run_inventory, write_snapshot
        from kendal.facility.geo import Boundary

        boundary = Boundary.load_default()
        west, south, east, north = boundary.county.bounds
        client = HttpClient(data_dir)
        try:
            members = default_members(client, bbox=(south, west, north, east))
            inventory = run_inventory(members=members, boundary=boundary)
            path = write_snapshot(inventory, data_dir)
            statuses, details = inventory.task_status(), inventory.task_detail()
        finally:
            client.close()
    except Exception as error:  # kolektor tidak boleh menjatuhkan layanan; kegagalan dicatat sebagai kesenjangan
        return {"status": "failed", "manifest": None,
                "gaps": [_gap("fasilitas", f"galat_{type(error).__name__}", "pemilik data")]}
    gaps = [_gap(task + (f" ({details[task]})" if details.get(task) else ""), status, "pemilik data")
            for task, status in sorted(statuses.items()) if status not in OK_STATUSES]
    return {"status": "succeeded",
            "manifest": {"snapshot_id": inventory.registry.snapshot_id, "files": 2, "path": str(path),
                         "candidates": inventory.candidate_count, "period": period},
            "gaps": gaps}
