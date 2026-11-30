import { Worker } from 'node:worker_threads';
import crypto from 'node:crypto';
import { config } from '../config.js';
import { db, getSettings, tx } from '../db.js';
import { matchDocument, type MatchResult } from '../matching/matcher.js';
import { normalizeName, formatPaymentFileName } from '../util/text.js';
import type { WorkerJob, WorkerResult } from './worker.js';
import { referenceStatus } from '../reference/service.js';
import { reconcileRePagesWithBases } from '../re/service.js';

type Job = { id: string; path: string; batchId: string };
type Slot = { worker: Worker; busy: Job | null };

const queue: Job[] = [];
const slots: Slot[] = [];
const pacing = new Map<string, { inflight: boolean; next: number }>();
const paceCache = new Map<string, number>();
let pumpTimer: NodeJS.Timeout | null = null;
let ready = false;

/** Eventos simples para a camada HTTP (SSE / progresso). */
const listeners = new Set<(batchId: string) => void>();
export const onDocumentDone = (fn: (batchId: string) => void) => {
  listeners.add(fn);
  return () => listeners.delete(fn);
};

function spawn(): Slot {
  const worker = new Worker(new URL('./worker.ts', import.meta.url), { execArgv: ['--import', 'tsx'] });
  const slot: Slot = { worker, busy: null };
  worker.on('message', (res: WorkerResult) => {
    const job = slot.busy;
    slot.busy = null;
    if (job) {
      const p = pacing.get(job.batchId);
      if (p) {
        p.inflight = false;
        p.next = Date.now() + (paceCache.get(job.batchId) ?? 0);
      }
      try {
        handleResult(job, res);
      } catch (e) {
        console.error('[fila] erro ao gravar resultado', e);
      }
    }
    pump();
  });
  worker.on('error', (e) => {
    console.error('[fila] worker falhou', e);
    const job = slot.busy;
    if (job) handleResult(job, { id: job.id, ok: false, error: String(e), ms: 0 });
    const i = slots.indexOf(slot);
    if (i >= 0) slots.splice(i, 1, spawn());
    pump();
  });
  return slot;
}

export async function startQueue() {
  for (let i = 0; i < config.workers; i++) slots.push(spawn());
  ready = true;
  // Retoma documentos que estavam na fila (ex.: reinício do servidor)
  const pending = db
    .prepare("SELECT id, stored_path AS path, batch_id AS batchId FROM documents WHERE status IN ('na_fila','processando') ORDER BY created_at")
    .all() as unknown as Job[];
  db.prepare("UPDATE documents SET status = 'na_fila' WHERE status = 'processando'").run();
  for (const j of pending) queue.push(j);
  console.log(`[fila] ${slots.length} worker(s) de extração prontos; ${pending.length} documento(s) retomado(s).`);
  pump();
}

export function enqueue(jobs: Job[]) {
  queue.push(...jobs);
  pump();
}

export function clearQueue() {
  queue.length = 0;
}

export function setBatchPace(batchId: string, ms: number) {
  paceCache.set(batchId, ms);
  if (ms > 0 && !pacing.has(batchId)) pacing.set(batchId, { inflight: false, next: 0 });
}

function batchPace(batchId: string) {
  if (!paceCache.has(batchId)) {
    const r = db.prepare('SELECT pace_ms FROM batches WHERE id = ?').get(batchId) as { pace_ms: number } | undefined;
    setBatchPace(batchId, r?.pace_ms ?? 0);
  }
  return paceCache.get(batchId)!;
}

export const queueStats = () => ({
  queued: queue.length,
  busy: slots.filter((s) => s.busy).length,
  workers: slots.length,
  ready,
  referencesSyncing: referenceStatus.syncing,
});

function pump() {
  if (!ready) return;
  let waitUntil = Infinity;
  for (const slot of slots) {
    if (slot.busy) continue;
    let idx = -1;
    const now = Date.now();
    for (let i = 0; i < Math.min(queue.length, 500); i++) {
      const j = queue[i];
      if (batchPace(j.batchId) > 0) {
        const p = pacing.get(j.batchId)!;
        if (p.inflight) continue;
        if (now < p.next) {
          waitUntil = Math.min(waitUntil, p.next);
          continue;
        }
        p.inflight = true;
      }
      idx = i;
      break;
    }
    if (idx < 0) break;
    const [job] = queue.splice(idx, 1);
    slot.busy = job;
    db.prepare("UPDATE documents SET status = 'processando' WHERE id = ?").run(job.id);
    db.prepare(
      "UPDATE batches SET status = 'processando', started_at = COALESCE(started_at, ?) WHERE id = ? AND status IN ('recebendo','aguardando')",
    ).run(new Date().toISOString(), job.batchId);
    const msg: WorkerJob = { id: job.id, path: job.path, ocr: getSettings().ocrEnabled };
    slot.worker.postMessage(msg);
  }
  if (waitUntil !== Infinity && !pumpTimer) {
    pumpTimer = setTimeout(
      () => {
        pumpTimer = null;
        pump();
      },
      Math.max(10, waitUntil - Date.now()),
    );
  }
}

function handleResult(job: Job, res: WorkerResult) {
  const now = new Date().toISOString();
  if (!res.ok || !res.receipt) {
    db.prepare("UPDATE documents SET status = 'erro', reason = ?, processed_at = ?, processing_ms = ? WHERE id = ?").run(
      `Falha na leitura do PDF: ${res.error ?? 'erro desconhecido'}. O arquivo pode estar corrompido ou protegido por senha.`,
      now,
      res.ms,
      job.id,
    );
    finishCheck(job.batchId);
    return;
  }
  const r = res.receipt;
  const f = r.fields;
  const sha = res.sha256!;
  const favNorm = normalizeName(f.favorecido);
  const fieldsJson = JSON.stringify({
    fields: f,
    fieldSources: r.fieldSources,
    model: r.model,
    conflicts: r.conflicts,
    extractionScore: r.extractionScore,
    isPayroll: r.isPayroll,
    chars: res.chars,
    ocrError: res.ocrError,
  });

  const docRow = db.prepare('SELECT original_name FROM documents WHERE id = ?').get(job.id) as { original_name: string } | undefined;
  const originalName = docRow?.original_name;

  let status: string;
  let reason: string;
  let confidence = 0;
  let crCode: string | null = null;
  let modalidade: string | null = null;
  let employeeId: number | null = null;
  let employeeName: string | null = null;
  let duplicateOf: string | null = null;
  let match: MatchResult | null = null;
  const notes: string[] = [];

  const sameHash = db
    .prepare(
      `SELECT d.id, d.original_name, d.batch_id, b.name AS batch_name
         FROM documents d
         LEFT JOIN batches b ON b.id = d.batch_id
        WHERE d.sha256 = ? AND d.id <> ?
          AND d.status NOT IN ('na_fila','processando','duplicado')
        LIMIT 1`,
    )
    .get(sha, job.id) as { id: string; original_name: string; batch_id: string; batch_name: string | null } | undefined;

  let sameContent: { id: string; original_name: string; batch_id: string; batch_name: string | null } | undefined;
  if (!sameHash && favNorm && f.data_credito && f.valor) {
    const docNum = f.num_documento ?? f.comp_banco;
    if (docNum) {
      sameContent = db
        .prepare(
          `SELECT d.id, d.original_name, d.batch_id, b.name AS batch_name
             FROM documents d
             LEFT JOIN batches b ON b.id = d.batch_id
            WHERE d.id <> ? AND d.favorecido_norm = ? AND d.data_credito = ? AND d.valor = ?
              AND COALESCE(d.num_documento, d.comp_banco) = ?
              AND d.status NOT IN ('na_fila','processando','duplicado')
            LIMIT 1`,
        )
        .get(job.id, favNorm, f.data_credito, f.valor, docNum) as typeof sameContent;
    } else {
      sameContent = db
        .prepare(
          `SELECT d.id, d.original_name, d.batch_id, b.name AS batch_name
             FROM documents d
             LEFT JOIN batches b ON b.id = d.batch_id
            WHERE d.id <> ? AND d.favorecido_norm = ? AND d.data_credito = ? AND d.valor = ?
              AND d.status NOT IN ('na_fila','processando','duplicado')
            LIMIT 1`,
        )
        .get(job.id, favNorm, f.data_credito, f.valor) as typeof sameContent;
    }
  }

  // Realiza o match mesmo em duplicados para exibir a sugestão de CR/Modalidade caso o usuário decida manter o documento
  match = matchDocument(
    {
      favorecido: f.favorecido,
      cpf: r.cpfDigits,
      valor: f.valor,
      dataCredito: f.data_credito,
      crHint: f.cr_hint,
      modalidadeHint: f.modalidade_hint,
      matriculaHint: f.matricula_hint,
      extractionMethod: res.method!,
      conflicts: r.conflicts,
    },
    getSettings(),
  );

  if (sameHash) {
    status = 'duplicado';
    duplicateOf = sameHash.id;
    confidence = 1;
    crCode = match.crCode;
    modalidade = match.modalidade;
    employeeId = match.employeeId;
    employeeName = match.employeeName;
    const fromOther = sameHash.batch_id !== job.batchId && sameHash.batch_name ? ` (lote "${sameHash.batch_name}")` : '';
    reason = `Arquivo duplicado (hash SHA-256 idêntico a "${sameHash.original_name}"${fromOther}).`;
  } else if (sameContent) {
    status = 'duplicado';
    duplicateOf = sameContent.id;
    confidence = 0.95;
    crCode = match.crCode;
    modalidade = match.modalidade;
    employeeId = match.employeeId;
    employeeName = match.employeeName;
    const fromOther = sameContent.batch_id !== job.batchId && sameContent.batch_name ? ` (lote "${sameContent.batch_name}")` : '';
    reason = `Comprovante duplicado: mesmo favorecido, data e valor de "${sameContent.original_name}"${fromOther}.`;
  } else if (res.method === 'sem_texto') {
    status = 'revisao';
    reason = res.ocrError
      ? `PDF digitalizado sem camada de texto e o OCR falhou (${res.ocrError}).`
      : 'PDF sem texto legível (digitalizado). OCR desativado ou sem resultado — revisão manual necessária.';
  } else if (!r.isReceipt && r.extractionScore === 0) {
    status = 'nao_identificado';
    reason = 'Documento não reconhecido como comprovante bancário (nenhum campo esperado encontrado).';
  } else {
    status = match.status;
    reason = match.reason;
    confidence = match.confidence;
    crCode = match.crCode;
    modalidade = match.modalidade;
    employeeId = match.employeeId;
    employeeName = match.employeeName;
  }
  if (notes.length) reason = `${reason} ${notes.join(' ')}`;

  const bestNameForFile = employeeName || f.favorecido;
  const stdName = formatPaymentFileName(bestNameForFile, f.data_credito, f.valor, originalName);

  db.prepare(
    `UPDATE documents SET
      status = ?, reason = ?, confidence = ?, extraction_method = ?, model = ?, pages = ?, size = ?, sha256 = ?,
      favorecido = ?, favorecido_norm = ?, cpf = ?, cpf_valid = ?, data_credito = ?, valor = ?,
      num_documento = ?, comp_banco = ?, comp_cliente = ?, tipo_servico = ?, remetente = ?, remetente_doc = ?,
      fields_json = ?, match_json = ?, cr_code = ?, modalidade = ?, employee_id = ?, employee_name = ?,
      classified_by = ?, duplicate_of = ?, duplicate_decision = ?, standardized_name = ?, processing_ms = ?, processed_at = ?
     WHERE id = ?`,
  ).run(
    status,
    reason,
    confidence,
    res.method ?? null,
    r.model,
    res.pages ?? null,
    res.size ?? null,
    sha,
    f.favorecido ?? null,
    favNorm || null,
    r.cpfDigits ?? f.cpf ?? null,
    r.cpfValid === null ? null : r.cpfValid ? 1 : 0,
    f.data_credito ?? null,
    f.valor ?? null,
    f.num_documento ?? null,
    f.comp_banco ?? null,
    f.comp_cliente ?? null,
    f.tipo_servico ?? null,
    f.remetente ?? null,
    f.remetente_doc ?? null,
    fieldsJson,
    match ? JSON.stringify(match) : null,
    crCode,
    modalidade,
    employeeId,
    employeeName,
    crCode && status === 'organizado' ? 'automatico' : null,
    duplicateOf,
    status === 'duplicado' ? 'pendente' : null,
    stdName,
    res.ms,
    now,
    job.id,
  );
  finishCheck(job.batchId);
}

export function finishCheck(batchId: string) {
  const b = db
    .prepare('SELECT upload_complete, started_at, status FROM batches WHERE id = ?')
    .get(batchId) as { upload_complete: number; started_at: string | null; status: string } | undefined;
  if (b && b.upload_complete && b.status !== 'concluido') {
    const open = db
      .prepare("SELECT COUNT(*) AS c FROM documents WHERE batch_id = ? AND status IN ('na_fila','processando')")
      .get(batchId) as { c: number };
    if (open.c === 0) {
      const end = new Date();
      const start = b.started_at ? new Date(b.started_at) : end;
      db.prepare("UPDATE batches SET status = 'concluido', finished_at = ?, duration_ms = ? WHERE id = ?").run(
        end.toISOString(),
        end.getTime() - start.getTime(),
        batchId,
      );
      reconcileRePagesWithBases().catch((err) => console.error('[fila] erro ao reconciliar RE pós-lote', err));
    }
  }
  for (const l of listeners) l(batchId);
}

/** Reaplica a classificação (sem reler o PDF) em documentos pendentes após atualização da base/cadastro. */
export function reclassifyPending(filter: { batchId?: string; nameNorm?: string } = {}) {
  const where = ["status IN ('revisao','nao_identificado')", 'fields_json IS NOT NULL', "classified_by IS NOT 'manual'"];
  const args: any[] = [];
  if (filter.batchId) {
    where.push('batch_id = ?');
    args.push(filter.batchId);
  }
  if (filter.nameNorm) {
    where.push('favorecido_norm = ?');
    args.push(filter.nameNorm);
  }
  const docs = db
    .prepare(
      `SELECT id, original_name, favorecido, cpf, valor, data_credito, extraction_method, fields_json, reason
       FROM documents WHERE ${where.join(' AND ')}`,
    )
    .all(...args) as any[];
  const settings = getSettings();
  let changed = 0;
  tx(() => {
    for (const d of docs) {
      if (/digitalizado|não reconhecido/.test(d.reason ?? '')) continue;
      const fj = JSON.parse(d.fields_json);
      const m = matchDocument(
        {
          favorecido: d.favorecido,
          cpf: d.cpf && /^[\d*]{11}$/.test(d.cpf) ? d.cpf : null,
          valor: d.valor,
          dataCredito: d.data_credito,
          crHint: fj.fields?.cr_hint ?? null,
          modalidadeHint: fj.fields?.modalidade_hint ?? null,
          matriculaHint: fj.fields?.matricula_hint ?? null,
          extractionMethod: d.extraction_method,
          conflicts: fj.conflicts ?? [],
        },
        settings,
      );
      const stdName = formatPaymentFileName(m.employeeName || d.favorecido, d.data_credito, d.valor, d.original_name);
      db.prepare(
        `UPDATE documents
         SET status = ?, reason = ?, confidence = ?, cr_code = ?, modalidade = ?,
             employee_id = ?, employee_name = ?, standardized_name = ?, match_json = ?, classified_by = ?
         WHERE id = ?`,
      ).run(
        m.status,
        m.reason,
        m.confidence,
        m.crCode,
        m.modalidade,
        m.employeeId,
        m.employeeName,
        stdName,
        JSON.stringify(m),
        m.crCode && m.status === 'organizado' ? 'automatico' : null,
        d.id,
      );
      if (m.status === 'organizado') changed++;
    }
  });
  return { analisados: docs.length, organizados: changed };
}

export const newId = () => crypto.randomUUID();
