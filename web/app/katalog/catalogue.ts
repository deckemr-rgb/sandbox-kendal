export const projectTypes = {
  pelabuhan: "Pelabuhan",
  sekolah: "Sekolah",
  puskesmas: "Puskesmas",
  pasar: "Pasar rakyat",
  "kantor-publik": "Kantor layanan publik",
} as const;

export type ProjectType = keyof typeof projectTypes;
export type Dimensions = {length: number; width: number; height: number};
type Limits = Record<keyof Dimensions, readonly [number, number]>;
export type ModelPart = {
  id: string; xMin: number; xMax: number; yMin: number; yMax: number;
  base: number; top: number; color: string;
};

const sources = {
  port: {title: "Ditjen Perhubungan Laut · Fasilitas Pelabuhan Kendal", url: "https://hubla.dephub.go.id/home/post/read/4393/dermaga-multipurpose-pelabuhan-kendal-resmi-dioperasikan-16-10-2019"},
  school: {title: "Standar sarana dan prasarana pendidikan · Permendikbudristek No. 22/2023", url: "https://peraturan.bpk.go.id/Details/263717/permendikbudriset-no-22-tahun-2023"},
  health: {title: "Penyelenggaraan Puskesmas · Permenkes No. 19/2024", url: "https://peraturan.bpk.go.id/Details/312837/permenkes-no-19-tahun-2024"},
  market: {title: "Sarana pasar rakyat · Kepmendag No. 152/2024", url: "https://jdih.kemendag.go.id/peraturan/keputusan-menteri-perdagangan-nomor-152-tahun-2024-tentang-petunjuk-teknis-pelaksanaan-identifikasi-dan-verifikasi-pembangunanrevitalisasi-pasar-rakyat-yang-didanai-melalui-anggaran-kementerian-yang-menyelenggarakan-urusan-pemerintahan-di-bidang-pekerjaan-umum"},
  public: {title: "Pembangunan bangunan gedung negara · Permen PUPR No. 22/PRT/M/2018", url: "https://peraturan.bpk.go.id/Details/159730/permen-pupr-no-22prtm2018-tahun-2018"},
} as const;

export type BuildingTemplate = {
  id: string; version: number; type: ProjectType; variant: string; title: string; purpose: string;
  assetHash: string; shapeId: string; format: "cuboids-v1"; parts: readonly ModelPart[];
  defaults: Dimensions; bounds: Limits; source: (typeof sources)[keyof typeof sources];
  origin: "footprint-centre"; orientation: "clockwise-from-east"; license: "project-local";
  status: "conceptual";
};

function part(id: string, xMin: number, xMax: number, yMin: number, yMax: number, base: number, top: number, color: string): ModelPart {
  return {id, xMin, xMax, yMin, yMax, base, top, color};
}

const plinth = part("tapak", -.5, .5, -.5, .5, 0, .045, "#9e9a83");
const glass = "#395b62";

function windows(count: number, y: number, low: number, high: number, floor = 1) {
  return Array.from({length: count}, (_, index) => {
    const x = -.41 + .82 * ((index + .5) / count);
    return part(`jendela-${floor}-${index + 1}`, x - .24 / count, x + .24 / count, y - .014, y, low, high, glass);
  });
}

function roof(prefix: string, base: number, xMin: number, xMax: number, centerY: number, halfDepth: number, color: string) {
  return [
    part(prefix + "-bawah", xMin, xMax, centerY - halfDepth, centerY + halfDepth, base, base + (1 - base) * .34, color),
    part(prefix + "-tengah", xMin, xMax, centerY - halfDepth * .68, centerY + halfDepth * .68, base + (1 - base) * .34, base + (1 - base) * .69, color),
    part(prefix + "-bubung", xMin, xMax, centerY - halfDepth * .34, centerY + halfDepth * .34, base + (1 - base) * .69, 1, color),
  ];
}

function school(floors: 1 | 2) {
  return [plinth,
    part("ruang-kelas", -.48, .48, -.30, .37, .045, .72, "#e6cb97"),
    part("serambi", -.47, .47, -.45, -.30, .07, .15, "#c9bb98"),
    part("kanopi", -.48, .48, -.46, -.30, .44, .50, "#a46d56"),
    part("pintu", -.064, .064, -.314, -.30, .09, .39, "#765442"),
    ...windows(7, -.30, .22, .40),
    ...(floors === 2 ? windows(7, -.30, .52, .68, 2) : []),
    ...roof("atap", .72, -.49, .49, .035, .36, "#ab5f49"),
  ];
}

function stock(id: string, type: ProjectType, variant: string, title: string, purpose: string,
  dimensions: readonly [number, number, number], bounds: readonly [Limits["length"], Limits["width"], Limits["height"]],
  source: BuildingTemplate["source"], parts: readonly ModelPart[], assetHash: string): BuildingTemplate {
  return {id, version: 1, type, variant, title, purpose, defaults: {length: dimensions[0], width: dimensions[1], height: dimensions[2]},
    bounds: {length: bounds[0], width: bounds[1], height: bounds[2]}, source, parts, assetHash, shapeId: id + "@1",
    format: "cuboids-v1", origin: "footprint-centre", orientation: "clockwise-from-east", license: "project-local", status: "conceptual"};
}

// Version 1 shape hashes pin JSON.stringify([format, parts]). Keep published versions when adding stock revisions.
export const catalogue: readonly BuildingTemplate[] = [
  stock("gudang-multipurpose", "pelabuhan", "gudang", "Gudang pelabuhan", "Penyimpanan dan bongkar muat darat",
    [48, 24, 10], [[15, 150], [10, 85], [5, 32]], sources.port, [plinth,
      part("badan", -.48, .48, -.39, .41, .045, .72, "#ded4b9"),
      part("bukaan-kargo-kiri", -.37, -.16, -.405, -.39, .06, .57, "#658790"),
      part("bukaan-kargo-kanan", .10, .31, -.405, -.39, .06, .57, "#658790"),
      part("pintu-personel", .38, .45, -.41, -.39, .06, .34, glass),
      ...roof("atap", .72, -.49, .49, .01, .44, "#506f75"),
    ], "0cb8273231bed87a915cf388095171554fc234877d63692883b7f860453b1c88"),
  stock("dermaga-multipurpose", "pelabuhan", "dermaga", "Dermaga multipurpose", "Struktur sandar dan operasi di tepi air",
    [100, 20, 3], [[25, 400], [8, 70], [1, 10]], sources.port, [plinth,
      part("geladak", -.49, .49, -.45, .45, .36, .73, "#b8b5a8"),
      ...[-.43, -.21, .01, .23, .43].flatMap((x, i) => [
        part(`kolom-${i}`, x - .022, x + .022, -.38, -.21, .045, .36, "#6e7270"),
        part(`bolder-${i}`, x - .012, x + .012, -.45, -.37, .73, 1, "#4d5655"),
      ]),
      part("marka-tepi", -.44, .44, -.33, -.30, .73, .76, "#e2ba56"),
    ], "d5046168f29150b55d18adaaa0c10cd14664fb9ba2b1566febd100b5ffa7c6d3"),
  stock("terminal-layanan", "pelabuhan", "terminal", "Terminal layanan pelabuhan", "Ruang tunggu dan layanan penumpang",
    [36, 20, 8], [[18, 120], [10, 65], [4, 28]], sources.port, [plinth,
      part("aula", -.43, .43, -.34, .43, .045, .76, "#e4cfad"),
      part("fasad-kaca", -.33, .33, -.36, -.34, .13, .63, "#5c8b8d"),
      part("kanopi", -.47, .47, -.47, -.29, .62, .69, "#c78c51"),
      part("atap", -.46, .46, -.37, .47, .76, .89, "#69938c"),
      part("monitor-atap", -.29, .29, -.11, .22, .89, 1, "#496f6b"),
    ], "c5870afc548ceaa8d45a4491f9a45f8bcc3f2209d7db6a595b2e04126dc9513d"),
  stock("sekolah-satu-lantai", "sekolah", "satu-lantai", "Blok kelas satu lantai", "Ruang kelas berjajar dengan serambi",
    [30, 12, 6], [[15, 100], [8, 50], [3.5, 15]], sources.school, school(1), "8e055371f0af3e43b556c2afe8596856d3b28f62865e3f4dabc27e09a90de1e7"),
  stock("sekolah-dua-lantai", "sekolah", "dua-lantai", "Blok kelas dua lantai", "Ruang kelas bertingkat dengan serambi",
    [42, 15, 10], [[18, 110], [9, 52], [7, 21]], sources.school, school(2), "ea99941f56cc0d534b07846bf523180c4ac48e82edee96845e19240d5dd807e1"),
  stock("puskesmas-rawat-jalan", "puskesmas", "rawat-jalan", "Puskesmas rawat jalan", "Ruang periksa, loket dan akses ambulans",
    [32, 22, 7], [[16, 100], [10, 70], [4, 18]], sources.health, [plinth,
      part("blok-periksa", -.47, .42, -.28, .43, .045, .78, "#e8e4cb"),
      part("loket", -.18, .16, -.46, -.26, .045, .53, "#b5c7a2"),
      part("kanopi-ambulans", .19, .48, -.46, -.25, .44, .55, "#649584"),
      part("pintu", -.075, .065, -.475, -.46, .06, .45, glass),
      ...windows(4, -.28, .28, .53),
      part("atap", -.49, .44, -.30, .45, .78, .89, "#709989"),
      part("teras-atap", -.32, .24, -.13, .31, .89, 1, "#538473"),
    ], "82a0a93dc7d062191b5aef4db2db3a9ac1ea63d8be5e3cd169f5e3eb42e0266b"),
  stock("pasar-los-tertutup", "pasar", "los-tertutup", "Pasar los beratap", "Aula berdagang dengan akses di kedua ujung",
    [45, 30, 9], [[20, 140], [14, 90], [4.5, 24]], sources.market, [plinth,
      part("hall", -.46, .46, -.41, .41, .045, .64, "#e4cc9e"),
      ...windows(6, -.41, .12, .46),
      part("kanopi", -.46, .46, -.48, -.37, .48, .59, "#b7824c"),
      ...roof("atap-depan", .64, -.49, .49, -.212, .223, "#aa7650"),
      ...roof("atap-belakang", .64, -.49, .49, .212, .223, "#b68859"),
    ], "d59b766c60328aa0c95c0913beec0c0bb6c5eeb5c18c99259417a4c03dd5d5f9"),
  stock("kantor-layanan-terpadu", "kantor-publik", "layanan-terpadu", "Kantor layanan terpadu", "Loket layanan warga dan ruang administrasi",
    [28, 22, 10], [[14, 100], [10, 75], [5, 36]], sources.public, [plinth,
      part("sayap", -.47, .47, -.27, .42, .045, .70, "#d8d2b1"),
      part("portiko", -.20, .20, -.46, -.26, .06, .62, "#ece0c3"),
      part("pintu", -.11, .11, -.475, -.46, .065, .45, glass),
      ...windows(5, -.27, .24, .45),
      part("atap-sayap", -.49, .49, -.31, .46, .70, .82, "#7f7967"),
      ...roof("atap-utama", .82, -.22, .22, -.02, .39, "#8f6553"),
    ], "0e6867b30ae1152f15f720e0f030d6258d7a5a5c794107f194daf0925cb81065"),
];

export function templatesFor(type: ProjectType) {
  return catalogue.filter(template => template.type === type && !catalogue.some(other => other.id === template.id && other.version > template.version));
}

export function templateAt(id: string, version: number) {
  return catalogue.find(template => template.id === id && template.version === version);
}

// SHA-256 of the canonical JSON stock metadata, including the separately hashed geometry.
export const templateHashes: Readonly<Record<string, string>> = {
  "gudang-multipurpose@1": "fd4d54becc4515874368bfba396b378e5f90a229f439a5cb6caad6f536984d30",
  "dermaga-multipurpose@1": "ba6c9d4863809aaeb01def928f409017ec00a14adfc6cd5ff472220f25cd323d",
  "terminal-layanan@1": "040fb53e3da3f8b1e2bb8d5a1601463a1a7136d3ee73d9916d7ea9186b269451",
  "sekolah-satu-lantai@1": "a66e14947ba52607543b6463c2ea09ea142a68305b5f2cd76b14e43f1275adba",
  "sekolah-dua-lantai@1": "f02f2ad2dce4b3033d370e359049a98512a8711e34d592c2fefd4e5e510d85b5",
  "puskesmas-rawat-jalan@1": "05f9152d714604fa3d9ca9eb8b9f3e4d4a2e19f27b2bb6f69a29f7c3951cbd24",
  "pasar-los-tertutup@1": "d37d506b62dc738e1ce32cd515a17d3c0d914ff09f58619804705decb7cba887",
  "kantor-layanan-terpadu@1": "433f369b4b82b5758507f98d5e409d5872a2471ce62541970698f6cb498c3e82",
};
