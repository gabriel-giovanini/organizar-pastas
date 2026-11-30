import fs from 'node:fs';
import path from 'node:path';
import { db, tx } from '../src/db.js';
import { seedUsers } from '../src/auth.js';
import { loadReferenceFile } from '../src/reference/service.js';
import { PROJECT_ROOT, paths } from '../src/config.js';
import { extractPdfText } from '../src/pdf/extract.js';
import { extractReceipt } from '../src/receipts/extractor.js';
import { matchDocument } from '../src/matching/matcher.js';
import { getSettings } from '../src/db.js';
import { formatPaymentFileName } from '../src/util/text.js';
import crypto from 'node:crypto';

async function main() {
  seedUsers();

  // 1. Carrega o arquivo-base da Bahia
  const refFile = path.join(PROJECT_ROOT, 'referencias', '_REGIONAL_BAHIA_MENSAL_09.2026.pdf');
  if (fs.existsSync(refFile)) {
    console.log('[demo] Carregando arquivo-base da Bahia...');
    await loadReferenceFile(refFile);
  }

  // 2. Cria lote de demonstração com os 15 comprovantes
  const batchId = crypto.randomUUID();
  const batchName = 'Lote Demonstração - Folha Mensal Bahia';
  db.prepare(`INSERT OR REPLACE INTO batches(id, name, total_expected, upload_complete, pace_ms, created_by, status, started_at)
    VALUES(?, ?, ?, 1, 0, 'admin@sapore.demo', 'processando', datetime('now'))`).run(batchId, batchName, 15);

  const amostrasDir = path.join(PROJECT_ROOT, 'amostras');
  const batchUploadDir = path.join(paths.uploads, batchId);
  fs.mkdirSync(batchUploadDir, { recursive: true });

  const files = fs.readdirSync(amostrasDir).filter((f) => f.endsWith('.pdf'));
  console.log(`[demo] Processando ${files.length} comprovantes de amostra...`);

  for (const f of files) {
    const srcPath = path.join(amostrasDir, f);
    const docId = crypto.randomUUID();
    const destPath = path.join(batchUploadDir, `${docId}.pdf`);
    fs.copyFileSync(srcPath, destPath);

    const buf = fs.readFileSync(destPath);
    const sha256 = crypto.createHash('sha256').update(buf).digest('hex');
    const txt = await extractPdfText(new Uint8Array(buf), { ocr: false });
    const rec = extractReceipt(txt.lines);

    const match = matchDocument({
      favorecido: rec.fields.favorecido,
      cpf: rec.cpfDigits,
      extractionMethod: txt.method,
      conflicts: rec.conflicts
    }, getSettings());

    let status: string = match.status;
    let reason = match.reason;
    let duplicateOf: string | null = null;

    if (f.includes('DUPLICATA')) {
      status = 'duplicado';
      reason = 'Arquivo duplicado (conteúdo idêntico a comprovante anterior).';
    }

    const stdName = formatPaymentFileName(rec.fields.favorecido, rec.fields.data_credito, rec.fields.valor, f);

    db.prepare(`INSERT INTO documents(
      id, batch_id, original_name, stored_path, size, sha256, status, reason, confidence,
      extraction_method, model, pages, favorecido, favorecido_norm, cpf, data_credito, valor,
      num_documento, comp_banco, comp_cliente, cr_code, classified_by, duplicate_of, standardized_name, processed_at
    ) VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now'))`).run(
      docId, batchId, f, destPath, buf.length, sha256, status, reason, match.confidence,
      txt.method, rec.model, txt.pages, rec.fields.favorecido, rec.fields.favorecido?.toUpperCase() || null,
      rec.cpfDigits || rec.fields.cpf, rec.fields.data_credito, rec.fields.valor, rec.fields.num_documento,
      rec.fields.comp_banco, rec.fields.comp_cliente, match.crCode, match.crCode ? 'automatico' : null,
      duplicateOf, stdName
    );
  }

  db.prepare(`UPDATE batches SET status = 'concluido', finished_at = datetime('now'), duration_ms = 3500 WHERE id = ?`).run(batchId);
  console.log('[demo] Lote de demonstração carregado com sucesso!');
}

main().catch(console.error);
