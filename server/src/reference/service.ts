import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { db, tx, audit } from '../db.js';
import { extractPdfText } from '../pdf/extract.js';
import { parseReference } from './parser.js';
import {
  formatRegionalName,
  modalidadeToFolder,
  normalizeModalidadeBase,
  normalizeName,
  parseMoneyCents,
} from '../util/text.js';
import { invalidateIndex } from '../matching/index.js';
import { reconcileRePagesWithBases } from '../re/service.js';
import { enrichExistingDataFromSpreadsheets } from '../spreadsheets/service.js';

export const UNDEFINED_REGION = 'Regional Não Definida';

const MONTHS_BY_NUM: Record<string, string> = {
  '01': 'JANEIRO',
  '02': 'FEVEREIRO',
  '03': 'MARCO',
  '04': 'ABRIL',
  '05': 'MAIO',
  '06': 'JUNHO',
  '07': 'JULHO',
  '08': 'AGOSTO',
  '09': 'SETEMBRO',
  '10': 'OUTUBRO',
  '11': 'NOVEMBRO',
  '12': 'DEZEMBRO',
};

function detectMonthFromBaseContext(filename: string, competencia: string | null, dataCredito: string | null): string | null {
  // 1. Verifica padrão no nome do arquivo ex: _09.2026 ou _10.2026
  const mFile = filename.match(/(?:^|[_\-\s])(0[1-9]|1[0-2])[._\-]20\d{2}/);
  if (mFile && MONTHS_BY_NUM[mFile[1]]) return MONTHS_BY_NUM[mFile[1]];

  // 2. Verifica nome do mês por extenso no arquivo
  const normFile = normalizeName(filename);
  for (const mName of Object.values(MONTHS_BY_NUM)) {
    if (normFile.includes(mName)) return mName;
  }

  // 3. Verifica "Competência: 01/09/2026 a 30/09/2026"
  if (competencia) {
    const mComp = competencia.match(/\d{2}\/(0[1-9]|1[0-2])\/20\d{2}/);
    if (mComp && MONTHS_BY_NUM[mComp[1]]) return MONTHS_BY_NUM[mComp[1]];
  }

  // 4. Verifica Data de Crédito
  if (dataCredito) {
    const mDc = dataCredito.match(/\d{2}\/(0[1-9]|1[0-2])\/20\d{2}/);
    if (mDc && MONTHS_BY_NUM[mDc[1]]) return MONTHS_BY_NUM[mDc[1]];
  }

  return null;
}

export function ensureRegion(name: string, source = 'manual'): number {
  const formatted = formatRegionalName(name);
  const row = db.prepare('SELECT id FROM regions WHERE UPPER(name) = UPPER(?)').get(formatted) as { id: number } | undefined;
  if (row) return row.id;
  return Number(db.prepare('INSERT INTO regions(name, source) VALUES(?, ?)').run(formatted, source).lastInsertRowid);
}

async function sha256File(p: string) {
  const h = crypto.createHash('sha256');
  await new Promise<void>((res, rej) =>
    fs.createReadStream(p).on('data', (d) => h.update(d)).on('end', () => res()).on('error', rej),
  );
  return h.digest('hex');
}

export type RefFileRow = {
  id: number;
  filename: string;
  path: string;
  sha256: string | null;
  state: string | null;
  modalidade: string;
  pasta_modalidade: string;
  competencia_mes?: string | null;
  status: string;
};

/**
 * Lê um PDF-base (Relação Bancária) e constrói REGIONAL → CR → FUNCIONÁRIO → DADOS DO PAGAMENTO.
 * Também enriquece os nomes truncados via planilha `Dados Colab` (se carregada) e aciona o
 * cruzamento automático com páginas do RE para gerar os `RE_CR.<NUMERO>.pdf` dos CRs enviados.
 */
export async function loadReferenceFile(
  filePath: string,
  opts: {
    user?: string;
    stateOverride?: string;
    modalidadeOverride?: string;
    competenciaMesOverride?: string;
    originalFilename?: string;
  } = {},
) {
  const filename = opts.originalFilename || path.basename(filePath);
  const sha = await sha256File(filePath);
  const size = (await fsp.stat(filePath)).size;
  let row = db.prepare('SELECT * FROM reference_files WHERE path = ?').get(filePath) as RefFileRow | undefined;
  if (!row) {
    const id = Number(
      db
        .prepare('INSERT INTO reference_files(filename, path, status) VALUES(?, ?, ?)')
        .run(filename, filePath, 'lendo').lastInsertRowid,
    );
    row = db.prepare('SELECT * FROM reference_files WHERE id = ?').get(id) as RefFileRow;
  } else {
    db.prepare("UPDATE reference_files SET status = 'lendo', error = NULL WHERE id = ?").run(row.id);
  }
  const id = row.id;
  try {
    const text = await extractPdfText(new Uint8Array(await fsp.readFile(filePath)), { ocr: true, ocrMaxPages: 50 });
    const parsed = parseReference(filename, text.lines);

    const keepManualState = row.sha256 === sha && row.state && (row as any).state_detected_from === 'seleção manual';
    const rawState = opts.stateOverride?.trim()
      ? opts.stateOverride.trim()
      : keepManualState
        ? row.state!
        : parsed.state;
    const state = rawState ? formatRegionalName(rawState) : null;
    const stateFrom = opts.stateOverride?.trim()
      ? 'seleção manual'
      : keepManualState
        ? 'seleção manual'
        : parsed.stateDetectedFrom;

    const modalidade = normalizeModalidadeBase(
      opts.modalidadeOverride?.trim() || row.modalidade || parsed.detectedModalidade || 'MENSAL',
    );
    const pastaModalidade = modalidadeToFolder(modalidade);
    const competenciaMes =
      opts.competenciaMesOverride?.trim().toUpperCase() ||
      row.competencia_mes ||
      detectMonthFromBaseContext(filename, parsed.competencia, parsed.dataCredito);

    tx(() => {
      db.prepare('DELETE FROM employees WHERE reference_file_id = ?').run(id);
      const regionId = ensureRegion(state ?? UNDEFINED_REGION, 'arquivo-base');

      const upCr = db.prepare(`
        INSERT INTO crs(code, name, region_id, source, reference_file_id)
        VALUES(?, ?, ?, 'arquivo-base', ?)
        ON CONFLICT(code) DO UPDATE SET
          name = COALESCE(NULLIF(excluded.name, ''), crs.name),
          region_id = COALESCE(excluded.region_id, crs.region_id),
          reference_file_id = COALESCE(crs.reference_file_id, excluded.reference_file_id)
      `);
      for (const cr of parsed.crs) {
        upCr.run(cr.code, cr.name, regionId, id);
      }

      const insEmp = db.prepare(`
        INSERT INTO employees(
          matricula, name, name_norm, name_truncated, cpf, cr_code,
          modalidade, pasta_modalidade, valor_liquido, valor_cents, data_credito,
          banco, agencia, conta, source, reference_file_id
        ) VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'arquivo-base', ?)
      `);
      for (const e of parsed.employees) {
        insEmp.run(
          e.matricula,
          e.name,
          normalizeName(e.name),
          e.nameTruncated ? 1 : 0,
          e.cpf,
          e.crCode,
          modalidade,
          pastaModalidade,
          e.valorLiquido,
          parseMoneyCents(e.valorLiquido),
          parsed.dataCredito,
          e.banco,
          e.agencia,
          e.conta,
          id,
        );
      }

      db.prepare(`
        UPDATE reference_files
        SET filename = ?, sha256 = ?, size = ?, state = ?, state_detected_from = ?,
            modalidade = ?, pasta_modalidade = ?, competencia = ?, competencia_mes = ?, data_credito = ?,
            pages = ?, parser = ?, crs_count = ?, employees_count = ?, declared_total = ?,
            status = ?, error = ?, loaded_at = datetime('now')
        WHERE id = ?
      `).run(
        filename,
        sha,
        size,
        state ?? UNDEFINED_REGION,
        stateFrom,
        modalidade,
        pastaModalidade,
        parsed.competencia,
        competenciaMes,
        parsed.dataCredito,
        text.pages,
        parsed.parser,
        parsed.crs.length,
        parsed.employees.length,
        parsed.declaredTotal,
        parsed.employees.length ? (state && state !== UNDEFINED_REGION ? 'carregado' : 'atencao') : 'erro',
        [
          ...(state && state !== UNDEFINED_REGION ? [] : ['Regional não selecionada — defina a Regional correspondente.']),
          ...parsed.warnings,
          ...(text.method === 'ocr' ? ['Arquivo digitalizado: lido por OCR. Recomenda-se conferência.'] : []),
        ].join(' | ') || null,
        id,
      );
    });

    // Enriquece nomes truncados (30 chars) com o nome completo da planilha Dados Colab (se carregada)
    enrichExistingDataFromSpreadsheets();

    // Reconcilia páginas do RE com os novos funcionários/CRs extraídos da base
    await reconcileRePagesWithBases();

    audit(opts.user, 'arquivo_base_carregado', {
      filename,
      regional: state,
      modalidade,
      competenciaMes,
      crs: parsed.crs.length,
      funcionarios: parsed.employees.length,
    });
  } catch (e: any) {
    db.prepare("UPDATE reference_files SET status = 'erro', error = ? WHERE id = ?").run(String(e?.message ?? e), id);
  }
  invalidateIndex();
  return db.prepare('SELECT * FROM reference_files WHERE id = ?').get(id);
}

export async function removeReferenceFile(id: number, user?: string) {
  const row = db.prepare('SELECT * FROM reference_files WHERE id = ?').get(id) as RefFileRow | undefined;
  if (!row) return false;
  tx(() => {
    db.prepare('DELETE FROM employees WHERE reference_file_id = ?').run(id);
    db.prepare('DELETE FROM reference_files WHERE id = ?').run(id);
    // Remove CRs que não possuem mais funcionários nos arquivos-base nem comprovantes
    db.prepare(`
      DELETE FROM crs
      WHERE code NOT IN (SELECT DISTINCT cr_code FROM employees WHERE cr_code IS NOT NULL)
        AND code NOT IN (SELECT DISTINCT cr_code FROM documents WHERE cr_code IS NOT NULL)
    `).run();
  });
  try { fs.unlinkSync(row.path); } catch { /* já removido */ }
  await reconcileRePagesWithBases();
  audit(user, 'arquivo_base_removido', { filename: row.filename });
  invalidateIndex();
  return true;
}

export async function setReferenceClassification(
  id: number,
  patch: { state?: string; modalidade?: string; competenciaMes?: string },
  user?: string,
) {
  const row = db.prepare('SELECT * FROM reference_files WHERE id = ?').get(id) as RefFileRow | undefined;
  if (!row) return false;

  const newState = patch.state ? formatRegionalName(patch.state) : row.state || UNDEFINED_REGION;
  const newMod = patch.modalidade ? normalizeModalidadeBase(patch.modalidade) : normalizeModalidadeBase(row.modalidade);
  const newPastaMod = modalidadeToFolder(newMod);
  const newCompMes =
    patch.competenciaMes !== undefined ? (patch.competenciaMes.trim().toUpperCase() || null) : row.competencia_mes ?? null;

  tx(() => {
    const regionId = ensureRegion(newState, 'arquivo-base');
    db.prepare(`
      UPDATE reference_files
      SET state = ?,
          state_detected_from = 'seleção manual',
          modalidade = ?,
          pasta_modalidade = ?,
          competencia_mes = ?,
          status = CASE WHEN employees_count > 0 THEN 'carregado' ELSE status END
      WHERE id = ?
    `).run(newState, newMod, newPastaMod, newCompMes, id);

    db.prepare('UPDATE employees SET modalidade = ?, pasta_modalidade = ? WHERE reference_file_id = ?').run(
      newMod,
      newPastaMod,
      id,
    );
    db.prepare(`
      UPDATE crs
      SET region_id = ?
      WHERE code IN (SELECT DISTINCT cr_code FROM employees WHERE reference_file_id = ?)
    `).run(regionId, id);
  });

  await reconcileRePagesWithBases();
  audit(user, 'arquivo_base_classificado', { id, regional: newState, modalidade: newMod, competenciaMes: newCompMes });
  invalidateIndex();
  return true;
}

export let referenceStatus = { ready: true, lastSync: null as string | null, syncing: false };

/**
 * Reprocessa todos os arquivos-base já enviados pelo usuário no banco atual.
 */
export async function syncReferenceFolder(): Promise<void> {
  if (referenceStatus.syncing) return;
  referenceStatus.syncing = true;
  try {
    const known = db.prepare('SELECT * FROM reference_files').all() as unknown as RefFileRow[];
    for (const k of known) {
      if (!fs.existsSync(k.path)) continue;
      await loadReferenceFile(k.path, {
        stateOverride: k.state ?? undefined,
        modalidadeOverride: k.modalidade,
        competenciaMesOverride: k.competencia_mes ?? undefined,
        originalFilename: k.filename,
      });
    }
    invalidateIndex();
    referenceStatus = { ready: true, lastSync: new Date().toISOString(), syncing: false };
  } finally {
    referenceStatus.syncing = false;
  }
}
