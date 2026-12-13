// Pembuat PDF sintetis untuk uji (tanpa pustaka): PDF berteks (Helvetica) dan PDF "pindai" (halaman berupa satu gambar JPEG, tanpa lapisan teks).
function rakit(objek: Array<Buffer | string>): Buffer {
  const bagian: Buffer[] = [Buffer.from("%PDF-1.4\n", "latin1")];
  const offset: number[] = [];
  let pos = bagian[0].length;
  objek.forEach((o, i) => {
    offset.push(pos);
    const b = Buffer.concat([Buffer.from(`${i + 1} 0 obj\n`, "latin1"), Buffer.isBuffer(o) ? o : Buffer.from(o, "latin1"), Buffer.from("\nendobj\n", "latin1")]);
    bagian.push(b); pos += b.length;
  });
  const xref = `xref\n0 ${objek.length + 1}\n0000000000 65535 f \n${offset.map(x => `${String(x).padStart(10, "0")} 00000 n \n`).join("")}trailer\n<< /Size ${objek.length + 1} /Root 1 0 R >>\nstartxref\n${pos}\n%%EOF\n`;
  bagian.push(Buffer.from(xref, "latin1"));
  return Buffer.concat(bagian);
}
const esc = (s: string) => s.replace(/\\/g, "\\\\").replace(/\(/g, "\\(").replace(/\)/g, "\\)");

/** Satu elemen daftar = satu halaman; tiap halaman = baris teks (ASCII). */
export function buatPdfTeks(halaman: string[][]): Buffer {
  const objek: Array<Buffer | string> = [];
  const n = halaman.length;
  objek.push("<< /Type /Catalog /Pages 2 0 R >>");
  objek.push(`<< /Type /Pages /Kids [${halaman.map((_, i) => `${4 + i * 2} 0 R`).join(" ")}] /Count ${n} >>`);
  objek.push("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>");
  halaman.forEach((baris, i) => {
    objek.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 3 0 R >> >> /Contents ${5 + i * 2} 0 R >>`);
    const isi = `BT /F1 12 Tf 50 740 Td 16 TL ${baris.map(b => `(${esc(b)}) Tj T*`).join(" ")} ET`;
    objek.push(`<< /Length ${isi.length} >>\nstream\n${isi}\nendstream`);
  });
  return rakit(objek);
}

/** Satu halaman berisi gambar JPEG saja (hasil pindai): tanpa teks yang dapat diekstrak. */
export function buatPdfPindai(jpeg: Buffer, lebar: number, tinggi: number): Buffer {
  const isi = `q ${lebar} 0 0 ${tinggi} 0 0 cm /Im0 Do Q`;
  return rakit([
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${lebar} ${tinggi}] /Resources << /XObject << /Im0 5 0 R >> >> /Contents 4 0 R >>`,
    `<< /Length ${isi.length} >>\nstream\n${isi}\nendstream`,
    Buffer.concat([Buffer.from(`<< /Type /XObject /Subtype /Image /Width ${lebar} /Height ${tinggi} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpeg.length} >>\nstream\n`, "latin1"), jpeg, Buffer.from("\nendstream", "latin1")]),
  ]);
}
