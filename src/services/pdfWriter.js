// A small PDF writer (no library): one page, Helvetica / Helvetica-Bold text, lines, rectangles and JPEG images.
// Coordinates are in millimetres from the top-left corner of the page; a text's y is its baseline.

const PT = 72 / 25.4; // points per millimetre

// Character widths (/1000 of the font size) of Helvetica and Helvetica-Bold, characters 32 to 126 (Adobe AFM).
const HELVETICA = [278, 278, 355, 556, 556, 889, 667, 191, 333, 333, 389, 584, 278, 333, 278, 278, 556, 556, 556, 556, 556, 556, 556, 556, 556, 556, 278, 278, 584, 584, 584, 556, 1015, 667, 667, 722, 722, 667, 611, 778, 722, 278, 500, 667, 556, 833, 722, 778, 667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611, 278, 278, 278, 469, 556, 333, 556, 556, 500, 556, 556, 278, 556, 556, 222, 222, 500, 222, 833, 556, 556, 556, 556, 333, 500, 278, 556, 500, 722, 500, 500, 500, 334, 260, 334, 584];
const HELVETICA_BOLD = [278, 333, 474, 556, 556, 889, 722, 238, 333, 333, 389, 584, 278, 333, 278, 278, 556, 556, 556, 556, 556, 556, 556, 556, 556, 556, 333, 333, 584, 584, 584, 611, 975, 722, 722, 722, 722, 667, 611, 778, 722, 278, 556, 722, 611, 833, 722, 778, 667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611, 333, 278, 333, 584, 556, 333, 556, 611, 556, 611, 556, 333, 611, 611, 278, 278, 556, 278, 889, 611, 611, 611, 611, 389, 556, 333, 611, 556, 778, 556, 556, 500, 389, 280, 389, 584];

// Characters of WinAnsiEncoding outside Latin-1.
const WIN_ANSI = { '€': 0x80, '‚': 0x82, '„': 0x84, '…': 0x85, 'Œ': 0x8c, '‘': 0x91, '’': 0x92, '“': 0x93, '”': 0x94, '•': 0x95, '–': 0x96, '—': 0x97, 'œ': 0x9c };
const winAnsi = (text) => Array.from(String(text ?? '')).map((char) => {
  if (WIN_ANSI[char]) return String.fromCharCode(WIN_ANSI[char]);
  const code = char.charCodeAt(0);
  return code < 256 ? char : '?';
}).join('');

function charWidth(char, bold) {
  const table = bold ? HELVETICA_BOLD : HELVETICA;
  const base = char.normalize('NFD')[0]; // é is as wide as e
  const code = base.charCodeAt(0);
  return code >= 32 && code <= 126 ? table[code - 32] : 556;
}

const num = (value) => (Math.round(value * 100) / 100).toString();
const escapeText = (text) => text.replace(/[\\()]/g, (char) => `\\${char}`);
const latin1 = (text) => Uint8Array.from(text, (char) => char.charCodeAt(0) & 0xff);

export class PdfDocument {
  constructor({ width = 297, height = 210 } = {}) {
    this.width = width;
    this.height = height;
    this.pages = [[]];
    this.ops = this.pages[0]; // the page being drawn
    this.images = [];
  }

  // A new page: what is drawn next goes on it.
  addPage() {
    this.ops = [];
    this.pages.push(this.ops);
    return this;
  }

  // Width of a text in millimetres.
  textWidth(text, size = 10, bold = false) {
    return (Array.from(String(text ?? '')).reduce((sum, char) => sum + charWidth(char, bold), 0) / 1000) * size / PT;
  }

  // align: left (x is the start), center (x is the middle), right (x is the end). size in points.
  text(value, x, y, { size = 10, bold = false, align = 'left', color = [0, 0, 0] } = {}) {
    const content = String(value ?? '');
    if (!content) return this;
    const width = this.textWidth(content, size, bold);
    const left = align === 'center' ? x - width / 2 : align === 'right' ? x - width : x;
    this.ops.push(`BT ${color.map((c) => num(c)).join(' ')} rg /${bold ? 'F2' : 'F1'} ${num(size)} Tf ${num(left * PT)} ${num((this.height - y) * PT)} Td (${escapeText(winAnsi(content))}) Tj ET`);
    return this;
  }

  line(x1, y1, x2, y2, width = 0.25) {
    this.ops.push(`${num(width * PT)} w 0 0 0 RG ${num(x1 * PT)} ${num((this.height - y1) * PT)} m ${num(x2 * PT)} ${num((this.height - y2) * PT)} l S`);
    return this;
  }

  rect(x, y, w, h, width = 0.25) {
    this.ops.push(`${num(width * PT)} w 0 0 0 RG ${num(x * PT)} ${num((this.height - y - h) * PT)} ${num(w * PT)} ${num(h * PT)} re S`);
    return this;
  }

  // jpeg: { bytes (Uint8Array), width, height } in pixels. Drawn inside the box (x, y, w, h), keeping its proportions.
  image(jpeg, x, y, w, h) {
    if (!jpeg?.bytes?.length) return this;
    const scale = Math.min(w / jpeg.width, h / jpeg.height);
    const drawW = jpeg.width * scale;
    const drawH = jpeg.height * scale;
    const left = x + (w - drawW) / 2;
    const top = y + (h - drawH) / 2;
    const name = `Im${this.images.length + 1}`;
    this.images.push({ name, ...jpeg });
    this.ops.push(`q ${num(drawW * PT)} 0 0 ${num(drawH * PT)} ${num(left * PT)} ${num((this.height - top - drawH) * PT)} cm /${name} Do Q`);
    return this;
  }

  // The PDF file's bytes.
  output({ title = '' } = {}) {
    const chunks = [];
    const offsets = [];
    let length = 0;
    const push = (part) => { const bytes = typeof part === 'string' ? latin1(part) : part; chunks.push(bytes); length += bytes.length; };
    const object = (id, body, stream) => {
      offsets[id] = length;
      push(`${id} 0 obj\n${body}\n`);
      if (stream) { push('stream\n'); push(stream); push('\nendstream\n'); }
      push('endobj\n');
    };
    // objects: 1 catalog, 2 pages, 3 / 4 the fonts, then each page and its content, the images, the info
    const pageIds = this.pages.map((_, index) => 5 + index * 2);
    const imageIds = this.images.map((_, index) => 5 + this.pages.length * 2 + index);
    push('%PDF-1.4\n%\xe2\xe3\xcf\xd3\n');
    object(1, '<< /Type /Catalog /Pages 2 0 R >>');
    object(2, `<< /Type /Pages /Kids [${pageIds.map((id) => `${id} 0 R`).join(' ')}] /Count ${pageIds.length} >>`);
    object(3, '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>');
    object(4, '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>');
    const xobjects = this.images.map((image, index) => `/${image.name} ${imageIds[index]} 0 R`).join(' ');
    this.pages.forEach((ops, index) => {
      const content = latin1(ops.join('\n'));
      object(pageIds[index], `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${num(this.width * PT)} ${num(this.height * PT)}] /Contents ${pageIds[index] + 1} 0 R /Resources << /Font << /F1 3 0 R /F2 4 0 R >>${xobjects ? ` /XObject << ${xobjects} >>` : ''} >> >>`);
      object(pageIds[index] + 1, `<< /Length ${content.length} >>`, content);
    });
    this.images.forEach((image, index) => object(imageIds[index], `<< /Type /XObject /Subtype /Image /Width ${image.width} /Height ${image.height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${image.bytes.length} >>`, image.bytes));
    const infoId = 5 + this.pages.length * 2 + this.images.length;
    object(infoId, `<< /Title (${escapeText(winAnsi(title))}) /Producer (Gestion Assurances) >>`);
    const xref = length;
    const count = infoId + 1;
    push(`xref\n0 ${count}\n0000000000 65535 f \n${offsets.slice(1).map((offset) => `${String(offset).padStart(10, '0')} 00000 n \n`).join('')}`);
    push(`trailer\n<< /Size ${count} /Root 1 0 R /Info ${infoId} 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
    const out = new Uint8Array(length);
    let position = 0;
    chunks.forEach((bytes) => { out.set(bytes, position); position += bytes.length; });
    return out;
  }
}

// An image (data URL or URL) as JPEG for the PDF, on a white background (a transparent PNG signature stays readable).
// null when it cannot be loaded (no such file, no canvas).
export function loadJpeg(source, maxSide = 900) {
  return new Promise((resolve) => {
    if (!source || typeof Image === 'undefined') { resolve(null); return; }
    const image = new Image();
    image.onload = () => {
      try {
        const scale = Math.min(1, maxSide / Math.max(image.naturalWidth, image.naturalHeight));
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
        canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
        const context = canvas.getContext('2d');
        if (!context) { resolve(null); return; }
        context.fillStyle = '#fff';
        context.fillRect(0, 0, canvas.width, canvas.height);
        context.drawImage(image, 0, 0, canvas.width, canvas.height);
        const binary = atob(canvas.toDataURL('image/jpeg', 0.92).split(',')[1] || '');
        resolve(binary ? { bytes: latin1(binary), width: canvas.width, height: canvas.height } : null);
      } catch {
        resolve(null);
      }
    };
    image.onerror = () => resolve(null);
    image.src = source;
  });
}
