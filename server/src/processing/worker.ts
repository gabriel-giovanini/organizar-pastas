import { parentPort } from 'node:worker_threads';
import fs from 'node:fs/promises';
import crypto from 'node:crypto';
import { extractPdfText } from '../pdf/extract.js';
import { extractReceipt } from '../receipts/extractor.js';

export type WorkerJob = { id: string; path: string; ocr: boolean };
export type WorkerResult = {
  id: string;
  ok: boolean;
  error?: string;
  sha256?: string;
  size?: number;
  pages?: number;
  method?: string;
  ocrError?: string;
  chars?: number;
  receipt?: ReturnType<typeof extractReceipt>;
  ms: number;
};

/** Thread de extração: lê 1 PDF por vez — o arquivo nunca é carregado inteiro no navegador. */
parentPort!.on('message', async (job: WorkerJob) => {
  const t0 = Date.now();
  try {
    const buf = await fs.readFile(job.path);
    const sha256 = crypto.createHash('sha256').update(buf).digest('hex');
    const text = await extractPdfText(new Uint8Array(buf), { maxPages: 3, ocr: job.ocr, ocrMaxPages: 1 });
    const receipt = extractReceipt(text.lines);
    const res: WorkerResult = { id: job.id, ok: true, sha256, size: buf.length, pages: text.pages, method: text.method, ocrError: text.ocrError, chars: text.chars, receipt, ms: Date.now() - t0 };
    parentPort!.postMessage(res);
  } catch (e: any) {
    parentPort!.postMessage({ id: job.id, ok: false, error: String(e?.message ?? e), ms: Date.now() - t0 } satisfies WorkerResult);
  }
});

