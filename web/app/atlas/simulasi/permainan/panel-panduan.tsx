"use client";

import { createContext, useContext, useEffect, useId, useRef, useState, type HTMLAttributes, type ReactNode } from "react";
import { ChevronDown } from "lucide-react";
import type { Status, World } from "./mesin/jenis.ts";
import { normalisasiDunia, ringkasanData, type DuniaBerkas, type RingkasanData } from "./mesin/dunia.ts";
import { FAMILY_PARAMS } from "./mesin/parameter.ts";
import { AMBANG_KEYAKINAN_RENDAH, AMBANG_KEYAKINAN_TINGGI, AMBANG_PELUANG_BELUM, AMBANG_PELUANG_LAYAK } from "./mesin/ketidakpastian.ts";
import { gapColor, idAngka, nf0 } from "./format.ts";
import { aturanMesinAwam } from "./dampak-view.ts";
import "./panel-tambahan.css";

/** Istilah teknis dengan padanan awam. Dipakai Panduan (lengkap) dan Rumus/Model (ringkas). */
export interface Istilah { id: string; istilah: string; awam: string }

/** Ambang aturan keputusan dibaca dari mesin (bukan ditulis ulang), dalam persen utuh. */
const pers = (x: number) => `${nf0.format(Math.round(100 * x))}%`;

export const ISTILAH: Istilah[] = [
  { id: "2sfca", istilah: "2SFCA (akses dua langkah)", awam: "Cara menghitung akses layanan dalam dua langkah: pertama tiap fasilitas membagi kapasitasnya kepada warga di sekitarnya (kapasitas dibagi kebutuhan sekitar), lalu bagian-bagian itu dijumlahkan untuk tiap desa." },
  { id: "kernel", istilah: "Kernel / jangkauan", awam: "Aturan seberapa cepat manfaat fasilitas menurun bila makin jauh: dibaca sebagai bagian warga yang bersedia menempuh jarak itu. Fasilitas di luar batas jangkauan (menit perjalanan) dianggap tidak melayani desa itu." },
  { id: "gaussian", istilah: "Kernel gaussian", awam: "Pola penurunan manfaat berbentuk lonceng: fasilitas yang dekat hampir penuh manfaatnya, lalu menurun makin cepat di jarak menengah, dan nol di luar batas menit. Pola lain: linear (turun lurus) dan langkah (penuh sampai batas, lalu nol)." },
  { id: "aliran", istilah: "Aliran maksimum", awam: "Cara menghitung paling banyak berapa warga yang dapat tertampung bila tiap desa mengirim warganya ke fasilitas yang bersedia ia tempuh dan tiap fasilitas punya batas kapasitas, seperti air yang mengalir lewat pipa berkapasitas terbatas." },
  { id: "moda", istilah: "Moda", awam: "Cara menempuh perjalanan: jalan kaki, motor, mobil, atau angkutan umum. Moda menentukan kecepatan dan waktu akses dalam menghitung waktu tempuh." },
  { id: "kalibrasi", istilah: "Kalibrasi", awam: "Kecocokan klaim dengan kenyataan. Rentang yang diklaim 80% disebut terkalibrasi bila pada kasus uji nilai sebenarnya memang berada di dalamnya sekitar 80% dari waktu (antara 75% dan 85%). Jenis layanan yang fasilitasnya sedikit diberi label \u201Cdata kurang\u201D: rentangnya sengaja lebar dan tidak pernah disebut terkalibrasi." },
  { id: "benih", istilah: "Benih (seed)", awam: "Angka awal pembangkit bilangan acak. Dengan benih yang sama, data buatan dan hasil latihan dapat diulang persis; memakai benih lain memeriksa apakah kesimpulan tetap bertahan." },
  { id: "ablasi", istilah: "Ablasi", awam: "Uji dengan membuang satu kelompok ciri lalu melihat seberapa buruk tebakan menjadi. Bila hampir tidak berubah, ciri itu tidak terbukti berguna." },
  { id: "kesenjangan", istilah: "Kesenjangan", awam: "Bagian kebutuhan desa yang belum terlayani. 40 poin persentase berarti 40% kebutuhan sasaran belum terpenuhi; turun 5 poin persentase berarti 5 poin persentase lebih baik." },
  { id: "poin_persentase", istilah: "Poin persentase", awam: "Selisih dua persentase. Kesenjangan yang turun dari 40% ke 35% berarti turun 5 poin persentase (bukan turun 5% dari 40%)." },
  { id: "jenis_layanan", istilah: "Jenis layanan", awam: "Kelompok fasilitas yang melayani kebutuhan sejenis, misalnya pendidikan, kesehatan, atau pasar rakyat. Di formulir proyek kotak pilihannya bernama Layanan; di bagian teknis disebut juga keluarga layanan." },
  { id: "rentang_wajar", istilah: "Kisaran wajar (8 dari 10 kemungkinan)", awam: "Hasil dari ratusan percobaan hitung dengan angka asumsi yang digoyang naik-turun dalam rentangnya. Rentang wajar adalah batas bawah dan batas atas yang mencakup 8 dari 10 percobaan (istilah teknisnya p10 sampai p90). Rentang lebar berarti hasil sangat bergantung pada asumsi; ini bukan kesalahan ramalan dan bukan data historis." },
  { id: "rasio_mb", istilah: "Perbandingan manfaat dan biaya", awam: "Juga disebut rasio manfaat-biaya. Nilai manfaat yang diperoleh dibagi biaya proyek, keduanya dinilai pada nilai sekarang (manfaat dan biaya tahun depan dihitung lebih kecil dari hari ini). Di atas 1: manfaat lebih besar daripada biaya menurut asumsi simulasi; di bawah 1: sebaliknya. Istilah teknisnya BCR." },
  { id: "peluang_mb", istilah: "Kemungkinan manfaat menutup biaya", awam: `Istilah teknisnya peluang manfaat ≥ biaya. Dari ratusan percobaan hitung (Monte Carlo), bagian yang memberi rasio manfaat-biaya sedikitnya 1. Sebagai contoh, peluang 38% berarti manfaat menutup biaya pada 38 dari 100 percobaan. Ini peluang di dalam simulasi yang berdasarkan asumsi, bukan peluang kejadian nyata. Dasar status: layak bila peluang sedikitnya ${pers(AMBANG_PELUANG_LAYAK)} dan rasio tengah sedikitnya 1; belum layak bila peluang di bawah ${pers(AMBANG_PELUANG_BELUM)} atau batas atas rentang wajar masih di bawah 1; selain itu layak bersyarat.` },
  { id: "keyakinan_data", istilah: "Kepercayaan pada data", awam: `Juga disebut keyakinan pada data. Seberapa kuat hasil bersandar pada data, bukan pada angka asumsi. Rendah bila lebih dari ${pers(AMBANG_KEYAKINAN_RENDAH)} ayunan hasil berasal dari angka asumsi yang tidak bersumber; tinggi bila ${pers(AMBANG_KEYAKINAN_TINGGI)} atau kurang; sedang di antaranya. Dilaporkan terpisah dan tidak mengubah status keputusan: proyek bisa tampil layak dengan keyakinan data rendah, artinya hasilnya hanya sekuat asumsinya.` },
  { id: "umur_ekonomis", istilah: "Masa pakai aset", awam: "Istilah teknisnya umur ekonomis. Lama sebuah aset (dermaga, terminal, gedung, jalan) dianggap memberi manfaat sebelum perlu diganti. Rasio manfaat-biaya dinilai selama umur ini ditambah jeda sampai proyek beroperasi, bukan hanya 10 tahun permainan, dan tanpa nilai sisa. Angka umurnya berasal dari templat proyek dan membawa status data (asumsi atau diestimasi)." },
  { id: "nilai_manfaat_bersih", istilah: "Nilai manfaat bersih", awam: "Manfaat dikurangi biaya, pada nilai sekarang. Positif berarti proyek menghasilkan lebih dari biayanya. Istilah teknisnya ENPV (nilai kini bersih yang diharapkan)." },
  { id: "zona_pengaruh", istilah: "Zona pengaruh", awam: "Desa-desa yang terhubung dengan proyek (sebagai tempat pekerja dan pemasok, atau pengguna layanan) menurut waktu tempuh: makin dekat makin kuat. Di peta tampil sebagai lingkaran berwarna kuning; di bagian teknis disebut halo." },
  { id: "titik_sempit", istilah: "Penghambat", awam: "Istilah teknisnya titik sempit. Tahap dalam rantai layanan yang kapasitasnya paling kecil sehingga menentukan hasil seluruh sistem. Menambah kapasitas tahap lain tidak menaikkan hasil sampai titik sempit itu diperlebar." },
  { id: "biaya_impas", istilah: "Batas biaya agar layak", awam: "Istilah teknisnya biaya impas. Biaya proyek tertinggi yang masih membuat proyek ini layak menurut aturan keputusan, dengan semua angka lain tetap sama. Bila biaya sekarang sudah di bawahnya, proyek sudah layak; bila di atasnya, biaya perlu turun sampai batas itu. Pada sebagian proyek menurunkan biaya saja tidak cukup, karena manfaatnya sendiri terlalu jarang positif; kartu menyebutnya." },
  { id: "cara_menilai", istilah: "Cara menilai manfaat (dua cara)", awam: "Manfaat satu proyek dapat dihitung dengan lebih dari satu cara, misalnya dari kapasitas dan antrean layanan, atau dari jumlah warga yang bertambah terlayani. Keputusan di kartu mengikuti cara utama; cara kedua hanya pembanding dan tidak dijumlahkan, karena keduanya mengukur manfaat yang sama. Bila dua cara memberi kesimpulan bertentangan, kartu bertanda “belum pasti”: periksa kapasitas dan kebutuhan setempat sebelum memutuskan." },
  { id: "galat_peluang", istilah: "Selisih hitungan peluang (angka dalam kurung)", awam: "Peluang dihitung dari sejumlah simulasi, bukan dari semua kemungkinan, jadi angkanya punya selisih hitungan kecil. “66% (± 2,4 poin)” berarti peluang sebenarnya kira-kira antara 2,4 poin di bawah dan di atas 66%; poin di sini adalah poin persentase (selisih dua persentase). Bila peluangnya sangat dekat 0% atau 100% (kurang dari 10 simulasi berhasil atau gagal), yang ditulis adalah selang 95%, misalnya “0% (selang 95%: 0–1%)”: peluang sebenarnya kemungkinan besar (95%) berada di antara kedua angka itu, sehingga tidak pernah ditulis pasti 0% atau pasti 100%. Makin banyak simulasi, makin kecil selisihnya. Hasil dengan simulasi lebih sedikit dari batas keputusan diberi label pratinjau cepat dan tidak dipakai untuk memutuskan." },
  { id: "biaya_per_satuan", istilah: "Biaya per satuan layanan", awam: "Biaya yang ditanggung pengguna untuk satu satuan layanan (misalnya satu ton kargo atau satu kunjungan), termasuk ongkos menunggu. Turun bila sistem lebih lancar." },
  { id: "status_data", istilah: "Status data", awam: "Label di setiap angka: teramati (tercatat di sumber data), diestimasi (dihitung dari data lain), asumsi (nilai sementara pilihan tim), atau belum tersedia (tidak ada datanya). Tanda “—” pada sebuah angka berarti angka itu tidak dapat dihitung (misalnya tidak ada warga sasaran), bukan nol. Hasil yang bergantung pada asumsi sebaiknya dibaca sebagai perbandingan, bukan angka pasti." },
  { id: "monte_carlo", istilah: "Monte Carlo", awam: "Menghitung ulang ratusan kali dengan angka asumsi yang diacak di dalam rentangnya, lalu melihat sebaran hasilnya. Dasar rentang wajar dan peluang yang tampil di ringkasan keputusan." },
  { id: "beban", istilah: "Beban teralokasi", awam: "Perbandingan kebutuhan warga yang dibagikan ke sebuah fasilitas dengan kapasitasnya. Di atas 1,2× dianggap penuh; kebutuhan tiap desa dibagi ke fasilitas yang terjangkau, jadi tidak dihitung dua kali." },
  { id: "terlayani", istilah: "Warga terlayani (ΔΦ)", awam: "Selisih jumlah warga yang kebutuhannya terpenuhi dengan dan tanpa proyek (di rumus ditulis ΔΦ). Dihitung sebagai aliran: tiap desa mengirim warganya ke fasilitas yang bersedia ia tempuh, dan tiap fasilitas hanya menampung sebanyak kapasitasnya. Angka positif berarti lebih banyak warga terlayani." },
  { id: "gbdt", istilah: "GBDT (model pohon keputusan)", awam: "Model belajar-mesin yang menyusun banyak pohon keputusan kecil secara bertahap untuk menebak rasio pemakaian fasilitas dari ciri-cirinya." },
  { id: "mae", istilah: "MAE / RMSE (rata-rata selisih)", awam: "Ukuran seberapa jauh tebakan dari nilai yang dianggap benar. MAE adalah rata-rata selisih; RMSE memberi bobot lebih besar pada selisih yang besar. Makin kecil makin baik." },
  { id: "interval", istilah: "Interval 80%", awam: "Rentang yang diharapkan memuat nilai sebenarnya pada 8 dari 10 kasus. Rentang lebar berarti tebakan kurang pasti. Di kartu fasilitas rentang ada untuk semua jenis layanan: di sekitar angka model bila model dipakai, selain itu di sekitar hitungan aturan tetap." },
  { id: "sintetis", istilah: "Benchmark sintetis", awam: "Uji pada data buatan (skenario gangguan yang disimulasikan), bukan data pemakaian nyata di Kendal. Berguna membandingkan metode, bukan meramal Kendal." },
  { id: "konformal", istilah: "Konformal", awam: "Cara menyesuaikan rentang tebakan memakai selisih pada data uji supaya rentang itu jujur: kira-kira 80% kasus uji benar-benar berada di dalamnya." },
  { id: "silang", istilah: "Validasi silang", awam: "Data dibagi beberapa bagian; model dilatih pada sebagian dan diuji pada bagian yang tidak pernah dilihatnya, bergiliran, sehingga nilai yang dilaporkan tidak terlalu optimistis." },
  { id: "promosi", istilah: "Promosi model", awam: "Syarat agar model dipakai menggantikan aturan ahli: lebih akurat dari aturan, rentangnya terkalibrasi, dan datanya cukup. Bila tidak lolos, permainan memakai aturan ahli dan menyebutnya." },
  { id: "f8", istilah: "F8 (aturan penyebab)", awam: "Rumus tetap di permainan untuk menentukan desa ini bermasalah karena jauh, penuh, jadwal, atau kapasitas kurang. Warga yang belum terlayani dipecah menjadi yang tidak bersedia menempuh jarak dan yang tidak tertampung kapasitas; penyebabnya yang lebih besar. Untuk keputusan di Kendal, F8 adalah rujukan; \"aturan ahli\" di kartu model hanyalah pembanding benchmark, bukan yang dipakai di permainan." },
];

const cari = (...id: string[]) => ISTILAH.filter(i => id.includes(i.id));

/** Tombol/tautan ke Panduan lengkap: memberi tahu host lewat peristiwa jendela, dan tetap aman bila tidak ada pendengar. */
export function TautPanduan({ istilah }: { istilah?: string }) {
  return <button type="button" className="rsc-taut" data-testid="taut-panduan"
    onClick={() => window.dispatchEvent(new CustomEvent("rs:buka-panduan", { detail: { istilah } }))}>Lihat Panduan lengkap</button>;
}

interface KonteksIstilahNilai { buka: string | null; ganti: (id: string) => void; idArti: string }
const KonteksIstilah = createContext<KonteksIstilahNilai | null>(null);

/**
 * Kalimat (paragraf) yang berisi istilah: arti istilah yang dibuka tampil sebagai catatan DI BAWAH kalimat itu, bukan di tengahnya, sehingga kalimat tetap terbaca utuh.
 * Satu catatan terbuka sekaligus per kalimat. Istilah di luar kalimat semacam ini menampilkan catatannya sendiri tepat sesudah tombolnya.
 */
export function KalimatIstilah({ children, ...sifat }: HTMLAttributes<HTMLParagraphElement>) {
  const [buka, setBuka] = useState<string | null>(null);
  const idArti = useId();
  const i = buka ? ISTILAH.find(x => x.id === buka) : undefined;
  return <p {...sifat}>
    <KonteksIstilah.Provider value={{ buka, ganti: id => setBuka(b => (b === id ? null : id)), idArti }}>{children}</KonteksIstilah.Provider>
    {i && <span id={idArti} className="rsc-istilah-arti" role="note"><b>{i.istilah}:</b> {i.awam}</span>}
  </p>;
}

/**
 * Istilah di dalam kalimat: tombol yang dapat dicapai dengan Tab dan dibuka dengan Enter atau Spasi; arti singkatnya terbaca pembaca layar
 * (bukan tooltip yang hanya muncul saat kursor melayang). Di dalam `KalimatIstilah` artinya tampil di bawah kalimat; selain itu tepat sesudah tombolnya.
 * Bila id tidak ada di daftar istilah, yang tampil hanya teksnya.
 */
export function Istilah({ id, children }: { id: string; children?: ReactNode }) {
  const kalimat = useContext(KonteksIstilah);
  const [bukaSendiri, setBukaSendiri] = useState(false);
  const idSendiri = useId();
  const i = ISTILAH.find(x => x.id === id);
  if (!i) return <>{children}</>;
  const buka = kalimat ? kalimat.buka === id : bukaSendiri;
  const idArti = kalimat ? kalimat.idArti : idSendiri;
  return <>
    <button type="button" className="rsc-istilah" data-istilah={id} aria-expanded={buka} aria-controls={buka ? idArti : undefined} onClick={() => (kalimat ? kalimat.ganti(id) : setBukaSendiri(b => !b))}>{children ?? i.istilah}</button>
    {!kalimat && buka && <span id={idArti} className="rsc-istilah-arti" role="note"><b>{i.istilah}:</b> {i.awam}</span>}
  </>;
}

/**
 * Arti istilah yang dipakai di satu bagian panel, sebagai rincian yang dapat dibuka dan dibaca dengan papan ketik (tombol ringkasan bawaan, bukan tooltip yang hanya muncul
 * saat kursor diam). Urutan mengikuti `id`; id yang tidak dikenal dilewati.
 */
export function ArtiIstilah({ id, judul = "Arti istilah", datar = false }: { id: string[]; judul?: string; /** tanpa pembungkus details (sudah berada di dalam rincian lain) */ datar?: boolean }) {
  const daftar = id.map(x => ISTILAH.find(i => i.id === x)).filter((i): i is Istilah => !!i);
  if (!daftar.length) return null;
  const dl = <dl className="rsc-istilah-dl">{daftar.map(i => <div key={i.id}><dt>{i.istilah}</dt><dd>{i.awam}</dd></div>)}</dl>;
  if (datar) return <div className="rsc-arti-istilah" data-testid="arti-istilah"><h4>{judul}</h4>{dl}</div>;
  return <details className="rsc-detail rsc-arti-istilah" data-testid="arti-istilah">
    <summary><ChevronDown size={14} className="rsc-chev" aria-hidden="true" /> {judul}</summary>
    {dl}
  </details>;
}

/** Daftar istilah ringkas untuk panel Rumus dan Model. */
export function IstilahRingkas({ id, judul = "Istilah" }: { id: string[]; judul?: string }) {
  return <section className="rsc-istilah" aria-label={judul} data-testid="istilah-ringkas">
    <h3>{judul}</h3>
    <dl>{cari(...id).map(i => <div key={i.id}><dt>{i.istilah}</dt><dd>{i.awam}</dd></div>)}</dl>
    <p className="rs-ok">Daftar istilah lengkap dan cara bermain ada di panel Panduan. <TautPanduan /></p>
  </section>;
}

const LANGKAH = [
  { j: "Klik desa merah di peta", t: "Desa berwarna merah punya kesenjangan layanan terbesar. Pilih jenis layanan (misalnya kesehatan) di panel kiri lebih dulu." },
  { j: "Baca penyebabnya", t: "Panel desa menyebut apakah desa terlalu jauh dari fasilitas, fasilitas terdekat penuh, jam buka tidak cocok, atau kapasitas total kurang." },
  { j: "Pasang proyek", t: "Tekan Pasang proyek di sini, pilih jenis proyek dan lokasi (klik peta, atau Cari tapak terbaik). Pratinjau menunjukkan dampaknya sebelum dipasang." },
  { j: "Atur anggaran", t: "Biaya dan tahun mulai harus muat dalam batas anggaran tahunan. Bila ditolak, pesannya tetap tampil di panel dan menyebut alasannya, lalu menawarkan tombol: \"Naikkan anggaran ke ...\" (dan bila ada, \"Mulai tahun ...\" yang layak). Anda juga bisa menurunkan biaya atau memperkecil proyek." },
  { j: "Putar tahun", t: "Tekan Putar atau geser tahun untuk melihat kesenjangan berubah: penduduk tumbuh, proyek mulai dibangun, lalu beroperasi bertahap." },
  { j: "Bandingkan A/B", t: "Simpan dua rancangan sebagai A dan B, lalu bandingkan warga terlayani, waktu tempuh, dan beban relokasi rumah tangga. Bila jumlah rumah tangga yang pindah belum diketahui, pilih \"Belum diketahui: bandingkan tanpa relokasi\" di formulir proyek; hasilnya diberi catatan asumsi." },
];

/** Panduan dalam aplikasi: cara bermain, arti warna, status angka, batas klaim, dan istilah awam. */
export function PanelPanduan({ dunia }: { dunia?: World }) {
  const atas = useRef<HTMLSpanElement>(null);
  return <div className="rs-panduan rsc-panduan" data-testid="panel-panduan">
    <span ref={atas} className="rsc-sentinel" aria-hidden="true" />
    <p className="rs-peringatan" role="note"><b>Bukan prediksi resmi.</b> Ruang simulasi ini alat latihan untuk membandingkan pilihan proyek. Angkanya berasal dari asumsi dan estimasi yang bisa diperiksa di panel Rumus; bukan ramalan, bukan rekomendasi anggaran, dan bukan keputusan pemerintah daerah.</p>

    <h3>Cara bermain</h3>
    <ol className="rsc-langkah">{LANGKAH.map((l, i) => <li key={l.j}><b>{i + 1}. {l.j}</b><span>{l.t}</span></li>)}</ol>

    <h3>Arti warna</h3>
    <p className="rs-ok">Warna desa menunjukkan kesenjangan layanan menurut jenis layanan yang dipilih.</p>
    <ul className="rsc-warna" aria-label="Arti warna peta">
      <li><i style={{ background: gapColor(0) }} aria-hidden="true" /><span><b>Hijau-teal</b> (0 poin persentase): kebutuhan sasaran terlayani penuh.</span></li>
      <li><i style={{ background: gapColor(35) }} aria-hidden="true" /><span><b>Kuning</b> (sekitar 35 poin persentase): sebagian kebutuhan belum terlayani.</span></li>
      <li><i style={{ background: gapColor(100) }} aria-hidden="true" /><span><b>Merah</b> (100 poin persentase): hampir tidak terlayani.</span></li>
      <li><i style={{ background: gapColor(null) }} aria-hidden="true" /><span><b>Abu-abu</b>: desa tanpa kelompok sasaran untuk jenis layanan ini.</span></li>
    </ul>
    <p className="rs-ok">Pada tampilan Perubahan, hijau berarti membaik, abu-abu sama, merah memburuk dibanding tanpa proyek.</p>

    <h3>Asumsi dan estimasi</h3>
    <ul className="rsc-daftar">
      <li><b>Teramati</b>: tercatat di sumber data (misalnya letak fasilitas dari OpenStreetMap dan Overture).</li>
      <li><b>Diestimasi</b>: dihitung dari data lain (misalnya penduduk per desa).</li>
      <li><b>Asumsi</b>: nilai pilihan sementara yang belum diputuskan pemilik (misalnya kapasitas bawaan fasilitas, penyusutan kapasitas tanpa pemeliharaan, radius tapak proyek, pengganda belanja lokal). Laju pertumbuhan penduduk per kecamatan bukan asumsi murni: ia diestimasi dari statistik BPS dan melambat mengikuti proyeksi kabupaten.</li>
      <li><b>Belum tersedia</b>: tidak ada data; permainan tidak mengisinya diam-diam.</li>
    </ul>
    <p className="rs-ok">Karena kapasitas fasilitas belum tersedia dari sumber mana pun, hasil mutlak sebaiknya dibaca sebagai perbandingan antarpilihan, bukan angka pasti.</p>
    <StatusData dunia={dunia} pemicu={atas} />

    <section className="rsc-jujur-ml" data-testid="simulasi-vs-ml" aria-labelledby="rsc-sim-ml">
      <h3 id="rsc-sim-ml">Simulasi kebijakan atau pembelajaran mesin?</h3>
      <p><b>Simulasi kebijakan</b> adalah bagian utama ruang ini: rantai sebab-akibat (proyek, kapasitas, akses warga, biaya, belanja lokal) dihitung dengan rumus yang terbuka di bagian Rumus. Untuk dampak turunan, rentang wajar (80% skenario) diperoleh dengan mengacak parameter asumsi berulang kali (Monte Carlo), sehingga rentang itu menunjukkan ketidakpastian asumsi, bukan kesalahan ramalan.</p>
      <p><b>Pembelajaran mesin (machine learning)</b> hanya dipakai untuk satu hal: model pohon keputusan menebak tingkat pemakaian fasilitas, dilatih pada benchmark sintetis (dunia buatan). Model itu tidak dilatih pada data nyata Kendal, sehingga tidak dipakai untuk keputusan di Kendal.</p>
      <p><b>Dampak turunan</b> (investasi, tenaga kerja, penerimaan daerah, dan sejenisnya) adalah asumsi berlabel dengan rentang, bukan data teramati dan bukan prediksi.</p>
    </section>
    <KeputusanDibaca />
    <h3>Yang bukan klaim ruang ini</h3>
    <ul className="rsc-daftar">
      <li>Bukan prediksi pemakaian nyata fasilitas di Kendal. Model belajar-mesin dilatih pada skenario sintetis.</li>
      <li>Bukan hasil studi kelayakan, AMDAL, atau dokumen perencanaan resmi.</li>
      <li>Biaya dan dampak ekonomi lokal memakai pengganda asumsi; belum dikalibrasi dengan data Kendal.</li>
    </ul>

    <h3>Istilah</h3>
    <dl className="rsc-istilah-dl">{ISTILAH.map(i => <div key={i.id} id={`istilah-${i.id}`}><dt>{i.istilah}</dt><dd>{i.awam}</dd></div>)}</dl>
  </div>;
}

/** Cara membaca kartu keputusan setelah proyek dipasang; ambang dibaca dari mesin (tidak ditulis ulang). */
function KeputusanDibaca() {
  const { versi, butir } = aturanMesinAwam();
  return <section className="rsc-baca-keputusan" data-testid="panduan-keputusan" aria-labelledby="rsc-baca-kep">
    <h3 id="rsc-baca-kep">Cara membaca ringkasan keputusan</h3>
    <p className="rs-ok">Setelah proyek dipasang, kartu keputusan menjawab satu pertanyaan: apakah manfaat bagi pengguna layanan melebihi biaya proyek menurut simulasi? Yang tampil di kartu:</p>
    <ul className="rsc-daftar">
      <li><b>Status</b> (Layak, Layak bersyarat, Belum layak): hasil aturan di bawah ini, bukan penilaian pejabat atau studi kelayakan resmi.</li>
      <li><b>Perbandingan manfaat dan biaya</b> (rasio manfaat-biaya) beserta kisaran wajarnya (8 dari 10 kemungkinan): di atas 1 berarti manfaat melebihi biaya.</li>
      <li><b>Kemungkinan manfaat menutup biaya</b> (peluang manfaat ≥ biaya): dari ratusan percobaan hitung dengan angka asumsi yang digoyang, berapa persen yang memberi rasio sedikitnya 1.</li>
      <li><b>Selisih hitungan</b> di samping peluang (angka dalam kurung, mis. “± 2,4 poin”, atau “selang 95%: 0–1%” di dekat 0% dan 100%): peluang dihitung dari sejumlah simulasi, jadi angkanya punya selisih kecil. Kartu berlabel <b>pratinjau cepat</b> dihitung dari simulasi yang lebih sedikit dan bukan dasar keputusan.</li>
      <li><b>Batas biaya agar layak</b> (biaya impas): biaya tertinggi yang masih membuat proyek layak, dengan angka lain tetap sama; kartu juga menyebut bila proyek sudah layak atau bila biaya bukan penentunya.</li>
      <li><b>Cara menilai lain</b>: manfaat dapat dihitung dengan dua cara (misalnya dari kapasitas dan antrean layanan, atau dari warga yang bertambah terlayani). Status kartu mengikuti cara utama; cara kedua hanya pembanding dan tidak dijumlahkan. Bila keduanya bertentangan, kartu bertanda “belum pasti”. Angka tiap cara dan semua sebab bedanya ada di lipatan “Rincian cara menilai”.</li>
      <li><b>Kepercayaan pada data</b> (keyakinan pada data): seberapa besar hasil bergantung pada angka asumsi tak bersumber. Dilaporkan terpisah dan tidak mengubah status.</li>
      <li><b>Lama penilaian</b>: perbandingan dinilai selama masa pakai aset (umur ekonomis) (ditambah jeda sampai proyek beroperasi), tanpa nilai sisa. Pembanding 10 tahun pertama tampil tetapi tidak dipakai untuk keputusan.</li>
      <li><b>Penghambat</b> (titik sempit) dan bagian kapasitas tambahan yang benar-benar menaikkan layanan: menambah tahap yang bukan penghambat tidak menaikkan hasil.</li>
    </ul>
    <h4>Aturan status (versi {versi})</h4>
    <ul className="rsc-daftar">{butir.map(x => <li key={x}>{x}</li>)}</ul>
  </section>;
}

const URUT_STATUS: Status[] = ["teramati", "diestimasi", "asumsi", "belum_tersedia"];
const JUDUL_STATUS: Record<Status, string> = { teramati: "Yang teramati", diestimasi: "Yang diestimasi", asumsi: "Yang berupa asumsi", belum_tersedia: "Yang belum tersedia" };
const DEFINISI_STATUS: Record<Status, string> = {
  teramati: "tercatat di sumber data publik, belum dicek di lapangan",
  diestimasi: "dihitung dari data lain, dengan kemungkinan galat",
  asumsi: "nilai sementara pilihan tim, belum diputuskan pemilik; bukan fakta Kendal",
  belum_tersedia: "tidak ada datanya; permainan tidak mengisinya diam-diam",
};

/** Mengelompokkan atribut menurut status umumnya (dari ringkasanData): apa yang teramati, diestimasi, asumsi, dan belum tersedia. */
export function kelompokStatus(r: RingkasanData): Record<Status, string[]> {
  const hasil: Record<Status, string[]> = { teramati: [], diestimasi: [], asumsi: [], belum_tersedia: [] };
  const n = r.jumlahFasilitas;
  const label: Record<string, string> = { nama: "nama fasilitas", koordinat: "letak (koordinat) fasilitas", keluarga: "penggolongan ke jenis layanan", kapasitas: "kapasitas fasilitas", jam_buka: "jam buka fasilitas", waktu_tempuh: "waktu tempuh antardesa dan fasilitas" };
  for (const [atribut, h] of Object.entries(r.perAtribut)) {
    for (const s of URUT_STATUS) if (h[s] > 0) hasil[s].push(`${label[atribut] ?? atribut}: ${nf0.format(h[s])}${h[s] === n ? " (semua)" : ""} dari ${nf0.format(n)} fasilitas`);
  }
  for (const s of URUT_STATUS) if (r.penduduk[s] > 0) hasil[s].push(`penduduk per desa: ${nf0.format(r.penduduk[s])} dari ${nf0.format(r.jumlahZona)} desa`);
  hasil.asumsi.push("seluruh parameter jenis layanan (target per orang, jangkauan, biaya, pemeliharaan, kunjungan, penghematan) dan pengganda belanja lokal");
  hasil.belum_tersedia.push("data pemakaian atau kunjungan nyata fasilitas", "jumlah rumah tangga yang akan direlokasi (diisi pengguna per proyek)");
  return hasil;
}

/** Ringkasan status data dunia. Memakai dunia dari induk bila ada; selain itu memuat berkas dunia sendiri saat bagian ini pertama terlihat. */
export function StatusData({ dunia, pemicu }: { dunia?: World; pemicu?: React.RefObject<HTMLElement | null> }) {
  const [sendiri, setSendiri] = useState<World>();
  const [galat, setGalat] = useState(false);
  const jangkar = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (dunia || sendiri) return;
    const el = pemicu?.current ?? jangkar.current;
    if (!el || typeof IntersectionObserver === "undefined") return;
    const k = new AbortController();
    const o = new IntersectionObserver(([e]) => {
      if (!e.isIntersecting) return;
      o.disconnect();
      fetch("/data/permainan/dunia-kendal.v1.json", { signal: k.signal }).then(r => { if (!r.ok) throw new Error(String(r.status)); return r.json() as Promise<DuniaBerkas>; })
        .then(b => setSendiri(normalisasiDunia(b))).catch(() => { if (!k.signal.aborted) setGalat(true); });
    });
    o.observe(el);
    return () => { o.disconnect(); k.abort(); };
  }, [dunia, sendiri]);
  const w = dunia ?? sendiri;
  const ringkas = w ? ringkasanData(w) : null;
  const kelompok = ringkas ? kelompokStatus(ringkas) : null;
  return <section className="rsc-status-data" aria-label="Status data Kendal" data-testid="status-data" ref={jangkar}>
    <h3>Apa yang teramati, diestimasi, asumsi, dan belum tersedia</h3>
    {!kelompok ? <p className="rs-ok" data-testid="status-data-memuat" aria-busy={galat ? undefined : true}>{galat ? "Ringkasan data tidak dapat dimuat. Aturan umumnya: letak fasilitas teramati; penduduk per desa diestimasi; kapasitas, jam buka, dan parameter berupa asumsi atau belum tersedia." : "Memuat ringkasan data…"}</p>
      : <dl className="rsc-istilah-dl">{URUT_STATUS.map(s => <div key={s} data-status={s}><dt>{JUDUL_STATUS[s]} <small>({DEFINISI_STATUS[s]})</small></dt>
        <dd>{kelompok[s].length ? <ul className="rsc-daftar">{kelompok[s].map(t => <li key={t}>{t}</li>)}</ul> : "Tidak ada."}</dd></div>)}</dl>}
    {ringkas && (() => { const kurang = ringkas.keluarga.filter(k => k.dataKurang); return kurang.length > 0 && <div data-testid="keluarga-data-kurang"><h4>Jenis layanan dengan data kurang</h4><ul className="rsc-daftar">{kurang.map(k => <li key={k.family}>{FAMILY_PARAMS[k.family].label}: {k.alasan}. Tidak ikut rata-rata semua jenis layanan.</li>)}</ul></div>; })()}
    {w && w.catatan.length > 0 && <details className="rsc-detail" data-testid="catatan-dunia"><summary>Catatan penyusunan data ({w.catatan.length})</summary><ul className="rsc-daftar">{w.catatan.map(c => <li key={c}>{idAngka(c)}</li>)}</ul></details>}
  </section>;
}
