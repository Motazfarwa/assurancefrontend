// Reads every page of a PDF in the browser: the text layer when the PDF has one, OCR of the rendered page
// otherwise (scanned PDFs). Lines keep wide gaps as 3 spaces so table cells can still be told apart.

import { recognizePage } from './imageTools';
import { TESSERACT_PATHS } from './ocrAssets';

let pdfjsLib = null;
async function openPdf(file) {
  const pdfjs = await import('pdfjs-dist/build/pdf');
  pdfjs.GlobalWorkerOptions.workerSrc = (await import('./pdfWorker')).default;
  pdfjsLib = pdfjs;
  return pdfjs.getDocument({ data: await file.arrayBuffer() }).promise;
}

// A text piece's place on the page as it is seen (a landscape état is often stored as a portrait page turned 90°):
// x from the left, y from the bottom, and its letter height.
export function placeOnPage(transform, viewport, multiply) {
  const [, , c, d, x, y] = multiply(viewport.transform, transform);
  return { x, y: viewport.height - y, height: Math.hypot(c, d) || 10 };
}

// Text items -> lines, sorted top to bottom then left to right.
function layoutText(items) {
  const rows = [];
  items.filter((item) => item.str && item.str.trim()).forEach((item) => {
    const [, , , , x, y] = item.transform;
    const height = Math.abs(item.transform[3]) || 10;
    let row = rows.find((candidate) => Math.abs(candidate.y - y) < height * 0.5);
    if (!row) { row = { y, items: [] }; rows.push(row); }
    row.items.push({ x, end: x + (item.width || 0), str: item.str, height });
  });
  return rows
    .sort((a, b) => b.y - a.y)
    .map((row) => {
      const sorted = row.items.sort((a, b) => a.x - b.x);
      return sorted.reduce((line, item, index) => {
        if (index === 0) return item.str;
        const gap = item.x - sorted[index - 1].end;
        return line + (gap > item.height * 1.5 ? '   ' : gap > item.height * 0.15 ? ' ' : '') + item.str;
      }, '');
    })
    .join('\n');
}

// Text items in the order the PDF writes them: follows each column / block, so a label is followed by its value.
function streamText(items) {
  let text = '';
  let previousY = null;
  items.forEach((item) => {
    const y = item.transform[5];
    const height = Math.abs(item.transform[3]) || 10;
    if (text && !text.endsWith('\n')) text += previousY !== null && Math.abs(previousY - y) > height * 0.5 ? '\n' : ' ';
    text += item.str || '';
    if (item.hasEOL) text += '\n';
    previousY = y;
  });
  return text.split('\n').map((line) => line.replace(/\s{2,}/g, ' ').trim()).filter(Boolean).join('\n');
}

// A scanned page rendered at about 300 DPI (scale 4 of the PDF's 72 DPI), at most 4200 px on its longer side.
async function renderPage(page, scale = 4) {
  const base = page.getViewport({ scale: 1 });
  const viewport = page.getViewport({ scale: Math.min(scale, 4200 / Math.max(base.width, base.height)) });
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(viewport.width);
  canvas.height = Math.round(viewport.height);
  const context = canvas.getContext('2d');
  context.fillStyle = '#fff';
  context.fillRect(0, 0, canvas.width, canvas.height);
  await page.render({ canvasContext: context, viewport }).promise;
  return new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
}

// Returns two readings of all pages: [reading order, row by row]. A scanned page gives the same OCR text in both.
// Progress is reported as 0..1.
export async function pdfReadings(file, onProgress) {
  const pdf = await openPdf(file);
  const pages = [];
  const rows = [];
  const scanned = [];
  for (let number = 1; number <= pdf.numPages; number += 1) {
    const page = await pdf.getPage(number);
    const { items } = await page.getTextContent();
    const text = streamText(items);
    // Fewer than a few words: an image of a page, OCR it.
    if (text.replace(/\s/g, '').length < 30) scanned.push({ index: pages.length, image: await renderPage(page) });
    pages.push(text);
    rows.push(layoutText(items));
    if (onProgress) onProgress((number / pdf.numPages) * (scanned.length ? 0.2 : 1));
  }

  if (scanned.length) {
    const { createWorker } = await import('tesseract.js');
    let current = 0;
    let pass = 0;
    let passes = 2;
    const worker = await createWorker(['fra', 'ara'], 1, {
      ...TESSERACT_PATHS,
      logger: (message) => {
        if (message.status === 'recognizing text' && onProgress) onProgress(0.2 + ((current + (pass + message.progress) / passes) / scanned.length) * 0.8);
      },
    });
    try {
      // Each scanned page: the block reading and the scattered-text reading (boxes of a form), merged.
      const onPass = (index, total) => { pass = index; passes = total; };
      for (current = 0; current < scanned.length; current += 1) {
        const text = await recognizePage(worker, scanned[current].image, onPass);
        pages[scanned[current].index] = text;
        rows[scanned[current].index] = text;
      }
    } finally {
      await worker.terminate();
    }
  }
  return [pages.join('\n\n'), rows.join('\n\n')];
}

// The text layer of every page as lines of positioned pieces: [[{ y, items: [{ x, end, str }] }]] (top to bottom, left
// to right), for tables read by column position. Scanned PDFs (no text layer) give empty pages.
export async function pdfTextLines(file) {
  const pdf = await openPdf(file);
  const pages = [];
  for (let number = 1; number <= pdf.numPages; number += 1) {
    const page = await pdf.getPage(number);
    const viewport = page.getViewport({ scale: 1 });
    const multiply = pdfjsLib.Util.transform;
    const { items } = await page.getTextContent();
    pages.push(groupLines(items.filter((item) => item.str && item.str.trim()).map((item) => {
      const { x, y, height } = placeOnPage(item.transform, viewport, multiply);
      return { x, y, height, end: x + (item.width || 0), str: item.str.trim() };
    })));
  }
  return pages;
}

// Pieces { x, y, height, end, str } -> lines, top to bottom: pieces one under the other go on the same line while the
// step between them stays small (a row's pieces are a little up or down; a word wrapped under a title is a line apart).
export function groupLines(pieces) {
  const lines = [];
  [...pieces].sort((a, b) => b.y - a.y).forEach((piece) => {
    const line = lines[lines.length - 1];
    const last = line?.pieces[line.pieces.length - 1];
    if (last && last.y - piece.y <= Math.min(last.height, piece.height) * 0.3) line.pieces.push(piece);
    else lines.push({ pieces: [piece] });
  });
  return lines.map(({ pieces: group }) => ({
    y: group[0].y,
    height: Math.max(...group.map((piece) => piece.height)),
    items: group.map(({ x, end, str }) => ({ x, end, str })).sort((a, b) => a.x - b.x),
  }));
}
