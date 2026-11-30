import fs from 'node:fs/promises';
import path from 'node:path';
import { createRequire } from 'node:module';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { config } from '../config.js';

const require = createRequire(import.meta.url);
const pdfjsRoot = path.dirname(require.resolve('pdfjs-dist/package.json'));
const standardFontDataUrl = path.join(pdfjsRoot, 'standard_fonts').replace(/\\/g, '/') + '/';
const cMapUrl = path.join(pdfjsRoot, 'cmaps').replace(/\\/g, '/') + '/';

/** Trecho contínuo de texto numa linha (colunas são separadas em segmentos distintos). */
export type Segment = { x: number; x2: number; text: string };
export type Line = { y: number; page: number; segments: Segment[]; text: string };

export type PdfText = {
  pages: number;
  lines: Line[];
  method: 'texto_nativo' | 'ocr' | 'sem_texto';
  chars: number;
  ocrError?: string;
};

type RawItem = { x: number; y: number; w: number; h: number; s: string };

function buildLines(items: RawItem[], page: number, yTol: number): Line[] {
  const sorted = items.filter((i) => i.s.trim() !== '' || i.s === ' ').sort((a, b) => b.y - a.y || a.x - b.x);
  const groups: RawItem[][] = [];
  for (const it of sorted) {
    const g = groups.find((gr) => Math.abs(gr[0].y - it.y) <= yTol);
    if (g) g.push(it);
    else groups.push([it]);
  }
  const lines: Line[] = [];
  for (const g of groups) {
    g.sort((a, b) => a.x - b.x);
    const segs: Segment[] = [];
    let cur: Segment | null = null;
    let lastEnd = 0;
    for (const it of g) {
      const h = it.h || 8;
      if (it.s.trim() === '') { continue; }
      if (cur && it.x - lastEnd <= h * 1.6) {
        const gap = it.x - lastEnd;
        cur.text += (gap > h * 0.12 && !cur.text.endsWith(' ') ? ' ' : '') + it.s;
        cur.x2 = it.x + it.w;
      } else {
        cur = { x: it.x, x2: it.x + it.w, text: it.s };
        segs.push(cur);
      }
      lastEnd = it.x + it.w;
    }
    for (const s of segs) s.text = s.text.replace(/\s+/g, ' ').trim();
    const clean = segs.filter((s) => s.text && !/^[¯_\-=]{3,}$/.test(s.text));
    if (!clean.length) continue;
    lines.push({ y: g[0].y, page, segments: clean, text: clean.map((s) => s.text).join('  ') });
  }
  return lines;
}

let ocrWorkerPromise: Promise<any> | null = null;
async function getOcrWorker() {
  if (!ocrWorkerPromise) {
    ocrWorkerPromise = (async () => {
      const { createWorker } = await import('tesseract.js');
      const cachePath = path.join(config.dataDir, 'ocr-cache');
      await fs.mkdir(cachePath, { recursive: true });
      return createWorker('por', 1, { langPath: config.tessdataDir, gzip: true, cachePath });
    })();
  }
  return ocrWorkerPromise;
}

export async function terminateOcr() {
  if (ocrWorkerPromise) {
    const w = await ocrWorkerPromise.catch(() => null);
    await w?.terminate?.();
    ocrWorkerPromise = null;
  }
}

/**
 * Extrai texto de um PDF com coordenadas. Usa a camada de texto nativa;
 * se o documento for digitalizado (sem texto), aplica OCR local (Tesseract, idioma português).
 */
export async function extractPdfText(
  data: Uint8Array,
  opts: { maxPages?: number; ocr?: boolean; ocrMaxPages?: number } = {},
): Promise<PdfText> {
  const doc = await getDocument({
    data,
    useSystemFonts: false,
    standardFontDataUrl,
    cMapUrl,
    cMapPacked: true,
    verbosity: 0,
  }).promise;
  try {
    const maxPages = Math.min(doc.numPages, opts.maxPages ?? doc.numPages);
    const lines: Line[] = [];
    let chars = 0;
    for (let p = 1; p <= maxPages; p++) {
      const page = await doc.getPage(p);
      const tc = await page.getTextContent();
      const items: RawItem[] = [];
      for (const it of tc.items as any[]) {
        if (typeof it.str !== 'string') continue;
        const rot = Math.abs(it.transform[0]) < Math.abs(it.transform[1]);
        const h = (rot ? Math.abs(it.transform[1]) : Math.abs(it.transform[3]) || Math.abs(it.transform[0])) || 8;
        const x = rot ? it.transform[5] : it.transform[4];
        const y = rot ? -it.transform[4] : it.transform[5];
        items.push({ x, y, w: it.width, h, s: it.str });
        chars += it.str.trim().length;
      }
      lines.push(...buildLines(items, p, 2.5));
      page.cleanup();
    }
    if (chars >= 25 || opts.ocr === false) {
      return { pages: doc.numPages, lines, method: chars ? 'texto_nativo' : 'sem_texto', chars };
    }

    // Documento digitalizado: OCR local.
    try {
      const worker = await getOcrWorker();
      const ocrLines: Line[] = [];
      let ocrChars = 0;
      const ocrPages = Math.min(doc.numPages, opts.ocrMaxPages ?? 2);
      for (let p = 1; p <= ocrPages; p++) {
        const page = await doc.getPage(p);
        const viewport = page.getViewport({ scale: 2.5 });
        const factory: any = (doc as any).canvasFactory;
        const { canvas, context } = factory.create(Math.ceil(viewport.width), Math.ceil(viewport.height));
        context.fillStyle = '#ffffff';
        context.fillRect(0, 0, canvas.width, canvas.height);
        await page.render({ canvasContext: context, viewport, canvas } as any).promise;
        const png: Buffer = canvas.toBuffer('image/png');
        const { data: res } = await worker.recognize(png, {}, { blocks: true, text: true });
        const items: RawItem[] = [];
        for (const b of res.blocks ?? []) for (const par of b.paragraphs ?? []) for (const ln of par.lines ?? []) {
          for (const w of ln.words ?? []) {
            if (!w.text?.trim() || (w.confidence ?? 100) < 30) continue;
            const { x0, y0, x1, y1 } = w.bbox;
            // converte para coordenadas "PDF" (y cresce para cima) em pontos
            items.push({ x: x0 / 2.5, y: (canvas.height - (y0 + y1) / 2) / 2.5, w: (x1 - x0) / 2.5, h: (y1 - y0) / 2.5, s: w.text });
            ocrChars += w.text.length;
          }
        }
        ocrLines.push(...buildLines(items, p, 3.5));
        page.cleanup();
      }
      return { pages: doc.numPages, lines: ocrLines, method: ocrChars ? 'ocr' : 'sem_texto', chars: ocrChars };
    } catch (e: any) {
      return { pages: doc.numPages, lines, method: 'sem_texto', chars, ocrError: String(e?.message ?? e) };
    }
  } finally {
    await doc.destroy();
  }
}
