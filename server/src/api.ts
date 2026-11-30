import express, { type Request, type Response } from 'express';
import multer from 'multer';
import fs from 'node:fs';
import path from 'node:path';
import { PDFDocument } from 'pdf-lib';
import * as XLSX from 'xlsx';
import { config, paths } from './config.js';
import { db, audit, getSettings, saveSettings, tx } from './db.js';
import { login, requireAuth, requireRole } from './auth.js';
import { clearQueue, enqueue, finishCheck, newId, queueStats, reclassifyPending, setBatchPace } from './processing/queue.js';
import { getExportValidation, resolveCompetenciaMonth, resolveCompetenciaYear, streamExport } from './export/zip.js';
import {
  ensureRegion,
  loadReferenceFile,
  referenceStatus,
  removeReferenceFile,
  setReferenceClassification,
  syncReferenceFolder,
} from './reference/service.js';
import {
  classifyRePageManually,
  getReSummary,
  processRePdfFile,
  reconcileRePagesWithBases,
  removeReFile,
} from './re/service.js';
import {
  getSpreadsheetsSummary,
  loadSpreadsheetFile,
  syncSpreadsheetsFromReferencesDir,
  deleteSpreadsheets,
  type SpreadsheetKind,
} from './spreadsheets/service.js';
import { invalidateIndex } from './matching/index.js';
import {
  formatCpf,
  formatCrFolderName,
  formatPaymentFileName,
  formatRegionalName,
  maskCpf,
  modalidadeToFolder,
  normalizeModalidadeBase,
  normalizeName,
  onlyDigits,
} from './util/text.js';
import { extractPdfsFromZip } from './util/unzip.js';

export const api = express.Router();
api.use(express.json({ limit: '5mb' }));

const str = (v: unknown): string => (Array.isArray(v) ? String(v[0] ?? '') : String(v ?? ''));
const num = (v: unknown, fallback = 0): number => {
  const n = Number(str(v));
  return Number.isFinite(n) ? n : fallback;
};

const wrap =
  (fn: (req: Request, res: Response) => any) =>
  async (req: Request, res: Response) => {
    try {
      await fn(req, res);
    } catch (e: any) {
      console.error(e);
      res.status(500).json({ error: e?.message ?? String(e) });
    }
  };

const ADMIN = requireRole('admin');
const WRITE = requireRole('admin', 'operador');
const cpfOut = (cpf: string | null) => (getSettings().maskCpf ? maskCpf(cpf) : cpf ? formatCpf(cpf) : null);

// ---------------------------------------------------------------- Autenticação
api.post(
  '/auth/login',
  wrap((req, res) => {
    const r = login(req.body?.email, req.body?.password);
    if (!r) return res.status(401).json({ error: 'E-mail ou senha inválidos.' });
    res.json(r);
  }),
);
api.use(requireAuth);
api.get('/auth/me', (req, res) => res.json({ user: req.user }));

// ---------------------------------------------------------------- Competência & Workflow Geral
api.get(
  '/workflow',
  wrap((_req, res) => {
    const settings = getSettings();
    const reSummary = getReSummary();
    const refStats = db
      .prepare(
        "SELECT COUNT(*) AS files, COALESCE(SUM(crs_count),0) AS crs, COALESCE(SUM(employees_count),0) AS employees FROM reference_files WHERE status <> 'erro'",
      )
      .get() as { files: number; crs: number; employees: number };
    const docCounts = Object.fromEntries(
      (db.prepare('SELECT status, COUNT(*) AS c FROM documents GROUP BY status').all() as any[]).map((r) => [r.status, r.c]),
    );
    const modCounts = Object.fromEntries(
      (
        db
          .prepare("SELECT COALESCE(modalidade, 'MENSAL') AS mod, COUNT(*) AS c FROM documents WHERE status = 'organizado' GROUP BY mod")
          .all() as any[]
      ).map((r) => [r.mod, r.c]),
    );
    const totalDocs = Object.values(docCounts).reduce((a: number, b: any) => a + b, 0) as number;
    const processedDocs = totalDocs - (docCounts.na_fila ?? 0) - (docCounts.processando ?? 0);

    res.json({
      competencia: {
        mes: resolveCompetenciaMonth(),
        mesConfigured: settings.competenciaMes,
        ano: settings.competenciaAno,
      },
      stages: {
        re: {
          completed: reSummary.stageCompleted,
          totalFiles: reSummary.totalFiles,
          totalPages: reSummary.totalPages,
          pagesProcessed: reSummary.pagesProcessed,
          crsIdentified: reSummary.crsIdentified,
          foldersCreated: reSummary.foldersCreated,
          pagesReview: reSummary.pagesReview,
        },
        bases: {
          unlocked: true,
          completed: refStats.files > 0,
          totalFiles: refStats.files,
          totalEmployees: refStats.employees,
        },
        comprovantes: {
          unlocked: true,
          completed: totalDocs > 0 && processedDocs === totalDocs,
          totalReceived: totalDocs,
          totalProcessed: processedDocs,
          organized: docCounts.organizado ?? 0,
          pending: (docCounts.revisao ?? 0) + (docCounts.nao_identificado ?? 0),
          duplicates: docCounts.duplicado ?? 0,
          errors: docCounts.erro ?? 0,
          byModality: {
            MENSAL:
              (modCounts.MENSAL ?? 0) +
              (modCounts['MENSAL 1ª JANELA'] ?? 0) +
              (modCounts['MENSAL 2ª JANELA'] ?? 0),
            ADIANTAMENTO: modCounts.ADIANTAMENTO ?? 0,
            FÉRIAS: (modCounts['FÉRIAS'] ?? 0) + (modCounts['FERIAS'] ?? 0),
            '13o': (modCounts['13o'] ?? 0) + (modCounts['13º'] ?? 0),
          },
        },
      },
    });
  }),
);

api.post(
  '/competencia',
  WRITE,
  wrap((req, res) => {
    const mes = String(req.body?.mes ?? '')
      .trim()
      .toUpperCase();
    const ano = String(req.body?.ano ?? new Date().getFullYear()).trim();
    const s = saveSettings({
      ...(req.body?.mes !== undefined ? { competenciaMes: mes } : {}),
      ...(req.body?.ano !== undefined ? { competenciaAno: ano } : {}),
    });
    audit(req.user!.email, 'competencia_definida', { mes: s.competenciaMes, ano: s.competenciaAno });
    res.json({
      competenciaMes: s.competenciaMes,
      competenciaAno: s.competenciaAno,
      resolved: resolveCompetenciaMonth(),
      resolvedYear: resolveCompetenciaYear(),
    });
  }),
);

api.post(
  '/workspace/reset',
  ADMIN,
  wrap((req, res) => {
    clearQueue();
    tx(() => {
      db.prepare('DELETE FROM documents').run();
      db.prepare('DELETE FROM batches').run();
      db.prepare('DELETE FROM employees').run();
      db.prepare('DELETE FROM overrides').run();
      db.prepare('DELETE FROM reference_files').run();
      db.prepare('DELETE FROM re_pages').run();
      db.prepare('DELETE FROM re_files').run();
      db.prepare('DELETE FROM colab_registry').run();
      db.prepare('DELETE FROM matriz_crs').run();
      db.prepare('DELETE FROM spreadsheet_files').run();
      db.prepare('DELETE FROM crs').run();
      db.prepare('DELETE FROM regions').run();
      if (req.body?.resetCompetencia) {
        saveSettings({ competenciaMes: '' });
      }
    });
    for (const dir of [paths.uploads, paths.re, paths.bases]) {
      try {
        fs.rmSync(dir, { recursive: true, force: true });
        fs.mkdirSync(dir, { recursive: true });
      } catch {
        /* ignore */
      }
    }
    invalidateIndex();
    audit(req.user!.email, 'workspace_limpo', {});
    res.json({ ok: true });
  }),
);

// ---------------------------------------------------------------- Dashboard (Seção 8 — Painel em Tempo Real)
api.get(
  '/dashboard',
  wrap((_req, res) => {
    const counts = Object.fromEntries(
      (db.prepare('SELECT status, COUNT(*) AS c FROM documents GROUP BY status').all() as any[]).map((r) => [r.status, r.c]),
    );
    const modCounts = Object.fromEntries(
      (
        db
          .prepare("SELECT COALESCE(modalidade, 'MENSAL') AS mod, COUNT(*) AS c FROM documents WHERE status = 'organizado' GROUP BY mod")
          .all() as any[]
      ).map((r) => [r.mod, r.c]),
    );
    const total = Object.values(counts).reduce((a: number, b: any) => a + b, 0) as number;
    const processed = total - (counts.na_fila ?? 0) - (counts.processando ?? 0);
    const regionsFound = (
      db
        .prepare(`SELECT COUNT(DISTINCT c.region_id) AS c FROM crs c WHERE c.region_id IS NOT NULL`)
        .get() as any
    ).c;
    const crsFound = (db.prepare(`SELECT COUNT(*) AS c FROM crs`).get() as any).c;
    const reSummary = getReSummary();

    const byRegion = db
      .prepare(
        `SELECT r.name AS region,
                COUNT(DISTINCT c.code) AS crs,
                (SELECT COUNT(*) FROM documents d WHERE d.cr_code IN (SELECT c2.code FROM crs c2 WHERE c2.region_id = r.id) AND d.status = 'organizado') AS docs
         FROM regions r
         LEFT JOIN crs c ON c.region_id = r.id
         GROUP BY r.id
         HAVING crs > 0 OR docs > 0
         ORDER BY docs DESC, crs DESC`,
      )
      .all();

    const topCrs = db
      .prepare(
        `SELECT c.code, c.name, r.name AS region, c.has_re,
                (SELECT COUNT(*) FROM documents d WHERE d.cr_code = c.code AND d.status = 'organizado') AS docs
         FROM crs c
         LEFT JOIN regions r ON r.id = c.region_id
         ORDER BY docs DESC, c.code ASC
         LIMIT 10`,
      )
      .all();

    const timeline = db
      .prepare(
        `SELECT substr(processed_at, 1, 10) AS day, COUNT(*) AS processed, SUM(status = 'organizado') AS organized,
                SUM(status IN ('revisao','nao_identificado')) AS pending
         FROM documents WHERE processed_at IS NOT NULL GROUP BY day ORDER BY day DESC LIMIT 14`,
      )
      .all()
      .reverse();

    const recent = db
      .prepare(
        `SELECT d.id, d.original_name, d.standardized_name, d.status, d.favorecido, d.employee_name, d.cr_code, d.modalidade,
                c.name AS cr_name, r.name AS region, d.confidence, d.processed_at, d.extraction_method
         FROM documents d
         LEFT JOIN crs c ON c.code = d.cr_code
         LEFT JOIN regions r ON r.id = c.region_id
         WHERE d.processed_at IS NOT NULL ORDER BY d.processed_at DESC LIMIT 12`,
      )
      .all();

    const refs = db
      .prepare(
        `SELECT COUNT(*) AS files, COALESCE(SUM(crs_count),0) AS crs, COALESCE(SUM(employees_count),0) AS employees
         FROM reference_files WHERE status <> 'erro'`,
      )
      .get();

    const base = db
      .prepare(
        `SELECT (SELECT COUNT(*) FROM regions WHERE id IN (SELECT region_id FROM crs)) AS regions,
                (SELECT COUNT(*) FROM crs) AS crs,
                (SELECT COUNT(*) FROM employees) AS employees`,
      )
      .get();

    const avgMs = (db.prepare('SELECT AVG(processing_ms) AS a FROM documents WHERE processing_ms IS NOT NULL').get() as any).a;
    const batches = (db.prepare('SELECT COUNT(*) AS c FROM batches').get() as any).c;

    res.json({
      competenciaMes: resolveCompetenciaMonth(),
      competenciaConfigured: getSettings().competenciaMes,
      competenciaAno: resolveCompetenciaYear(),
      kpis: {
        reTotalPages: reSummary.totalPages,
        rePagesProcessed: reSummary.pagesProcessed,
        rePagesReview: reSummary.pagesReview,
        reCrsIdentified: reSummary.crsIdentified,
        reStageCompleted: reSummary.stageCompleted,
        total,
        processed,
        identified: counts.organizado ?? 0,
        organized: counts.organizado ?? 0,
        mensal:
          (modCounts.MENSAL ?? 0) +
          (modCounts['MENSAL 1ª JANELA'] ?? 0) +
          (modCounts['MENSAL 2ª JANELA'] ?? 0),
        adiantamento: modCounts.ADIANTAMENTO ?? 0,
        ferias: (modCounts['FÉRIAS'] ?? 0) + (modCounts['FERIAS'] ?? 0),
        decimoTerceiro: (modCounts['13o'] ?? 0) + (modCounts['13º'] ?? 0),
        pending: (counts.revisao ?? 0) + (counts.nao_identificado ?? 0),
        outOfBase: counts.fora_da_base ?? 0,
        review: counts.revisao ?? 0,
        unidentified: counts.nao_identificado ?? 0,
        duplicates: counts.duplicado ?? 0,
        errors: counts.erro ?? 0,
        queued: (counts.na_fila ?? 0) + (counts.processando ?? 0),
        regionsFound,
        crsFound,
        avgMs,
        batches,
      },
      byRegion,
      topCrs,
      timeline,
      recent,
      references: refs,
      base,
      queue: queueStats(),
      referenceStatus,
    });
  }),
);

// ---------------------------------------------------------------- ETAPA 1: Processamento do RE
const reUpload = multer({
  storage: multer.diskStorage({
    destination: (_req, _f, cb) => {
      fs.mkdirSync(paths.re, { recursive: true });
      cb(null, paths.re);
    },
    filename: (_req, f, cb) => {
      const ext = path.extname(f.originalname).toLowerCase() === '.zip' ? '.zip' : '.pdf';
      cb(null, `re_src_${newId()}${ext}`);
    },
  }),
  limits: { files: config.maxFilesPerUpload, fileSize: config.maxFileSizeMb * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    const lower = file.originalname.toLowerCase();
    cb(null, lower.endsWith('.pdf') || lower.endsWith('.zip'));
  },
});

api.get(
  '/re',
  wrap((_req, res) => {
    res.json(getReSummary());
  }),
);

api.post(
  '/re/upload',
  WRITE,
  reUpload.array('files', config.maxFilesPerUpload),
  wrap(async (req, res) => {
    const files = (req.files as Express.Multer.File[]) ?? [];
    if (!files.length) return res.status(400).json({ error: 'Envie ao menos um arquivo PDF ou ZIP do RE.' });

    const defaultRegion = req.body?.defaultRegion ? String(req.body.defaultRegion).trim() : null;
    let meta: { name: string; relativePath?: string }[] = [];
    try {
      meta = JSON.parse(req.body?.meta ?? '[]');
    } catch {
      /* opcional */
    }

    for (let i = 0; i < files.length; i++) {
      const f = files[i];
      const origName = meta[i]?.name ?? Buffer.from(f.originalname, 'latin1').toString('utf8');
      const relPath = meta[i]?.relativePath ?? null;

      if (origName.toLowerCase().endsWith('.zip')) {
        const extractedPdfs = await extractPdfsFromZip(f.path, paths.re, () => `re_uz_${newId()}`);
        try {
          fs.unlinkSync(f.path);
        } catch {
          /* ignore */
        }
        for (const entry of extractedPdfs) {
          await processRePdfFile(entry.storedPath, {
            originalFilename: entry.originalName,
            relativePath: entry.relativePath,
            defaultRegion,
            user: req.user!.email,
          });
        }
      } else {
        await processRePdfFile(f.path, {
          originalFilename: origName,
          relativePath: relPath,
          defaultRegion,
          user: req.user!.email,
        });
      }
    }

    invalidateIndex();
    res.json(getReSummary());
  }),
);

api.get(
  '/re/pages/:id/file',
  wrap((req, res) => {
    const pageId = num(req.params.id);
    const p = db.prepare('SELECT stored_pdf_path, output_filename, original_filename FROM re_pages WHERE id = ?').get(pageId) as any;
    if (!p || !fs.existsSync(p.stored_pdf_path)) return res.status(404).end();
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `inline; filename="${encodeURIComponent(p.output_filename || p.original_filename)}"`);
    res.setHeader('Cache-Control', 'private, no-store');
    fs.createReadStream(p.stored_pdf_path).pipe(res);
  }),
);

api.post(
  '/re/pages/:id/classify',
  WRITE,
  wrap(async (req, res) => {
    const pageId = num(req.params.id);
    const { crCode, crName, regionName } = req.body ?? {};
    await classifyRePageManually(pageId, {
      crCode: String(crCode ?? ''),
      crName: crName ? String(crName) : undefined,
      regionName: String(regionName ?? ''),
      user: req.user!.email,
    });
    invalidateIndex();
    res.json({ ok: true, summary: getReSummary() });
  }),
);

api.post(
  '/re/reconcile',
  WRITE,
  wrap(async (_req, res) => {
    const r = await reconcileRePagesWithBases();
    invalidateIndex();
    res.json({ ok: true, ...r, summary: getReSummary() });
  }),
);

api.delete(
  '/re/files/:id',
  ADMIN,
  wrap((req, res) => {
    const ok = removeReFile(num(req.params.id), req.user!.email);
    invalidateIndex();
    res.json({ ok, summary: getReSummary() });
  }),
);

// ---------------------------------------------------------------- Planilhas Mestras (Dados Colab SAPORE & Matriz de Auditoria Documental)
const sheetUpload = multer({
  storage: multer.diskStorage({
    destination: (_r, _f, cb) => {
      fs.mkdirSync(paths.bases, { recursive: true });
      cb(null, paths.bases);
    },
    filename: (_r, f, cb) => {
      const ext = path.extname(f.originalname).toLowerCase() || '.xlsx';
      cb(null, `sheet_${newId()}${ext}`);
    },
  }),
  limits: { files: 10, fileSize: 100 * 1024 * 1024 },
});

api.get(
  '/spreadsheets',
  wrap((_req, res) => {
    res.json(getSpreadsheetsSummary());
  }),
);

api.get(
  '/spreadsheets/matriz',
  wrap((req, res) => {
    const where: string[] = [];
    const args: any[] = [];
    if (req.query.regional) {
      where.push('UPPER(regional) = UPPER(?)');
      args.push(str(req.query.regional));
    }
    if (req.query.solicita === '1') {
      where.push('solicita_comprovantes = 1');
    } else if (req.query.solicita === '0') {
      where.push('solicita_comprovantes = 0');
    }
    if (req.query.q) {
      const q = `%${str(req.query.q).trim().toUpperCase()}%`;
      where.push('(cr_code LIKE ? OR nome_cr LIKE ? OR regional LIKE ? OR cnpj LIKE ?)');
      args.push(q, q, q, q);
    }
    const w = where.length ? `WHERE ${where.join(' AND ')}` : '';
    const page = Math.max(1, num(req.query.page, 1));
    const pageSize = Math.min(200, Math.max(10, num(req.query.pageSize, 50)));

    const total = (db.prepare(`SELECT COUNT(*) AS c FROM matriz_crs ${w}`).get(...args) as { c: number }).c;
    const rows = db
      .prepare(`SELECT * FROM matriz_crs ${w} ORDER BY regional ASC, cr_code ASC LIMIT ? OFFSET ?`)
      .all(...args, pageSize, (page - 1) * pageSize);
    const regionals = (
      db.prepare("SELECT DISTINCT regional FROM matriz_crs WHERE regional <> '' ORDER BY regional").all() as { regional: string }[]
    ).map((r) => r.regional);

    res.json({ total, page, pageSize, rows, regionals });
  }),
);

api.post(
  '/spreadsheets/upload',
  WRITE,
  sheetUpload.any(),
  wrap(async (req, res) => {
    const files = (req.files as Express.Multer.File[]) ?? [];
    if (!files.length) return res.status(400).json({ error: 'Envie ao menos uma planilha (.xlsx ou .xls).' });

    const kindOverride =
      req.body?.kind === 'matriz_auditoria' || req.body?.kind === 'dados_colab'
        ? (req.body.kind as SpreadsheetKind)
        : undefined;

    const loaded = [];
    for (const f of files) {
      const origName = Buffer.from(f.originalname, 'latin1').toString('utf8');
      const row = await loadSpreadsheetFile(f.path, {
        originalFilename: origName,
        kindOverride: files.length === 1 ? kindOverride : undefined,
        user: req.user!.email,
      });
      loaded.push(row);
    }

    await reconcileRePagesWithBases();
    const re = reclassifyPending();
    res.json({ ok: true, loaded, reclassified: re, summary: getSpreadsheetsSummary() });
  }),
);

api.post(
  '/spreadsheets/sync-referencias',
  WRITE,
  wrap(async (req, res) => {
    const loaded = await syncSpreadsheetsFromReferencesDir(req.user!.email);
    await reconcileRePagesWithBases();
    const re = reclassifyPending();
    res.json({ ok: true, loaded, reclassified: re, summary: getSpreadsheetsSummary() });
  }),
);

api.delete(
  '/spreadsheets',
  WRITE,
  wrap(async (req, res) => {
    const rawKind = req.query.kind ? String(req.query.kind) : undefined;
    const kind: SpreadsheetKind | undefined =
      rawKind === 'dados_colab' || rawKind === 'matriz_auditoria' ? rawKind : undefined;
    const summary = deleteSpreadsheets(kind, req.user!.email);
    res.json({ ok: true, summary });
  }),
);

// ---------------------------------------------------------------- ETAPA 2: Arquivos-Base (Relações Bancárias)
const refUpload = multer({
  storage: multer.diskStorage({
    destination: (_r, _f, cb) => {
      fs.mkdirSync(paths.bases, { recursive: true });
      cb(null, paths.bases);
    },
    filename: (_r, f, cb) => {
      const ext = path.extname(f.originalname).toLowerCase() === '.zip' ? '.zip' : '.pdf';
      cb(null, `base_${newId()}${ext}`);
    },
  }),
  fileFilter: (_req, file, cb) => {
    const lower = file.originalname.toLowerCase();
    cb(null, file.mimetype === 'application/pdf' || lower.endsWith('.pdf') || lower.endsWith('.zip'));
  },
  limits: { files: 100, fileSize: 250 * 1024 * 1024 },
});

api.get(
  '/references',
  wrap((_req, res) => {
    const files = db.prepare('SELECT * FROM reference_files ORDER BY state, modalidade, filename').all() as any[];
    const regions = db.prepare('SELECT id, name FROM regions ORDER BY name').all() as { id: number; name: string }[];

    // Matriz de cobertura de modalidades por Regional
    const EXPECTED_MODALITIES = ['MENSAL', 'MENSAL 1ª JANELA', 'ADIANTAMENTO', 'FÉRIAS', '13º'];
    const coverageMap = new Map<string, Record<string, any>>();
    for (const r of regions) {
      const regName = formatRegionalName(r.name);
      if (regName === 'Regional Não Definida') continue;
      coverageMap.set(regName, { region: regName, modalities: {} });
    }
    for (const f of files) {
      const regName = formatRegionalName(f.state);
      if (!coverageMap.has(regName)) {
        coverageMap.set(regName, { region: regName, modalities: {} });
      }
      const entry = coverageMap.get(regName)!;
      entry.modalities[f.modalidade] = {
        id: f.id,
        filename: f.filename,
        status: f.status,
        crs_count: f.crs_count,
        employees_count: f.employees_count,
      };
    }

    res.json({
      files,
      coverage: [...coverageMap.values()],
      expectedModalities: EXPECTED_MODALITIES,
      status: referenceStatus,
      folder: paths.bases,
    });
  }),
);

api.get(
  '/references/:id/crs',
  wrap((req, res) => {
    const refId = num(req.params.id);
    const rows = db
      .prepare(
        `SELECT c.code, c.name, r.name AS region, COUNT(e.id) AS employees
         FROM employees e
         JOIN crs c ON c.code = e.cr_code
         LEFT JOIN regions r ON r.id = c.region_id
         WHERE e.reference_file_id = ?
         GROUP BY c.code
         ORDER BY c.code`,
      )
      .all(refId);
    res.json(rows);
  }),
);

// Suporta upload individual ('file') ou múltiplo ('files') com classificação manual de Regional e Modalidade
api.post(
  '/references',
  ADMIN,
  refUpload.any(),
  wrap(async (req, res) => {
    const uploadedFiles = (req.files as Express.Multer.File[]) ?? [];
    if (!uploadedFiles.length) return res.status(400).json({ error: 'Envie ao menos um arquivo PDF.' });

    const replaceId = Number(req.body?.replaceId || 0);
    if (replaceId && uploadedFiles.length === 1) {
      const old = db.prepare('SELECT path FROM reference_files WHERE id = ?').get(replaceId) as any;
      if (old && old.path !== uploadedFiles[0].path) await removeReferenceFile(replaceId, req.user!.email);
    }

    let classifications: { regional?: string; modalidade?: string; competenciaMes?: string; originalName?: string }[] = [];
    try {
      if (req.body?.classifications) classifications = JSON.parse(req.body.classifications);
    } catch {
      /* ignore */
    }

    const singleState = req.body?.state || req.body?.regional ? String(req.body.state || req.body.regional).trim() : undefined;
    const singleMod = req.body?.modalidade ? String(req.body.modalidade).trim() : undefined;
    const singleCompMes = req.body?.competenciaMes ? String(req.body.competenciaMes).trim() : undefined;

    const results = [];
    for (let i = 0; i < uploadedFiles.length; i++) {
      const f = uploadedFiles[i];
      const origName =
        classifications[i]?.originalName ||
        Buffer.from(f.originalname, 'latin1').toString('utf8').replace(/[\\/:*?"<>|]/g, '_');
      const stateOverride = classifications[i]?.regional || singleState;
      const modalidadeOverride = classifications[i]?.modalidade || singleMod;
      const competenciaMesOverride = classifications[i]?.competenciaMes || singleCompMes;

      if (origName.toLowerCase().endsWith('.zip') || f.path.toLowerCase().endsWith('.zip')) {
        const extractedPdfs = await extractPdfsFromZip(f.path, paths.bases, () => `base_uz_${newId()}`);
        try {
          fs.unlinkSync(f.path);
        } catch {
          /* ignore */
        }
        for (const entry of extractedPdfs) {
          const row = await loadReferenceFile(entry.storedPath, {
            user: req.user!.email,
            stateOverride,
            modalidadeOverride,
            competenciaMesOverride,
            originalFilename: entry.originalName,
          });
          results.push(row);
        }
      } else {
        const row = await loadReferenceFile(f.path, {
          user: req.user!.email,
          stateOverride,
          modalidadeOverride,
          competenciaMesOverride,
          originalFilename: origName,
        });
        results.push(row);
      }
    }

    const re = reclassifyPending();
    res.json({ file: results[0], files: results, reclassified: re });
  }),
);

api.patch(
  '/references/:id',
  ADMIN,
  wrap(async (req, res) => {
    const id = Number(req.params.id);
    const { state, regional, modalidade, competenciaMes } = req.body ?? {};
    const targetState = state || regional;
    if (!targetState && !modalidade && competenciaMes === undefined) {
      return res.status(400).json({ error: 'Informe a Regional, Modalidade ou Mês de Competência.' });
    }
    await setReferenceClassification(
      id,
      {
        state: targetState ? String(targetState) : undefined,
        modalidade: modalidade ? String(modalidade) : undefined,
        competenciaMes: competenciaMes !== undefined ? String(competenciaMes) : undefined,
      },
      req.user!.email,
    );
    const re = reclassifyPending();
    res.json({ ok: true, reclassified: re });
  }),
);

api.delete(
  '/references/:id',
  ADMIN,
  wrap(async (req, res) => {
    res.json({ ok: await removeReferenceFile(Number(req.params.id), req.user!.email) });
  }),
);

api.post(
  '/references/sync',
  ADMIN,
  wrap(async (req, res) => {
    db.prepare('UPDATE reference_files SET sha256 = NULL').run();
    await syncReferenceFolder();
    const re = reclassifyPending();
    audit(req.user!.email, 'arquivos_base_relidos', re);
    res.json({ ok: true, reclassified: re });
  }),
);

// ---------------------------------------------------------------- ETAPA 3: Lotes / Upload de Comprovantes (PDFs e ZIPs)
const upload = multer({
  storage: multer.diskStorage({
    destination: (req, _f, cb) => {
      const dir = path.join(paths.uploads, str(req.params.id));
      fs.mkdirSync(dir, { recursive: true });
      cb(null, dir);
    },
    filename: (_req, f, cb) => {
      const ext = path.extname(f.originalname).toLowerCase() === '.zip' ? '.zip' : '.pdf';
      cb(null, `${newId()}${ext}`);
    },
  }),
  limits: { files: config.maxFilesPerUpload, fileSize: config.maxFileSizeMb * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    const lower = file.originalname.toLowerCase();
    cb(null, file.mimetype === 'application/pdf' || lower.endsWith('.pdf') || lower.endsWith('.zip'));
  },
});

api.post(
  '/batches',
  WRITE,
  wrap((req, res) => {
    const id = newId();
    const name = String(req.body?.name || `Lote ${new Date().toLocaleString('pt-BR')}`);
    const pace = req.body?.presentation ? 450 : 0;
    db.prepare('INSERT INTO batches(id, name, total_expected, pace_ms, created_by, status) VALUES(?, ?, ?, ?, ?, ?)').run(
      id,
      name,
      Number(req.body?.totalExpected || 0),
      pace,
      req.user!.email,
      'recebendo',
    );
    setBatchPace(id, pace);
    audit(req.user!.email, 'lote_criado', { id, name, total: req.body?.totalExpected });
    res.json({ id, name });
  }),
);

api.post(
  '/batches/:id/files',
  WRITE,
  (req, res, next) => {
    const b = db.prepare('SELECT id FROM batches WHERE id = ?').get(str(req.params.id));
    if (!b) return res.status(404).json({ error: 'Lote não encontrado' });
    next();
  },
  upload.array('files', config.maxFilesPerUpload),
  wrap(async (req, res) => {
    const files = (req.files as Express.Multer.File[]) ?? [];
    let meta: { name: string; relativePath?: string }[] = [];
    try {
      meta = JSON.parse(req.body?.meta ?? '[]');
    } catch {
      /* opcional */
    }
    const ins = db.prepare(
      'INSERT INTO documents(id, batch_id, original_name, relative_path, stored_path, size, status) VALUES(?, ?, ?, ?, ?, ?, ?)',
    );
    const jobs: { id: string; path: string; batchId: string }[] = [];
    const batchId = str(req.params.id);
    const batchDir = path.join(paths.uploads, batchId);

    const enqueuePdfOrSplit = async (
      pdfPath: string,
      originalName: string,
      relativePath: string | null,
      fileSize: number,
    ) => {
      try {
        const buf = await fs.promises.readFile(pdfPath);
        const srcPdf = await PDFDocument.load(buf, { ignoreEncryption: true });
        const pageCount = srcPdf.getPageCount();
        if (pageCount > 1) {
          const baseName = originalName.replace(/\.pdf$/i, '');
          const splitRecords: { docId: string; origName: string; relPath: string | null; outPath: string; size: number }[] = [];
          for (let p = 0; p < pageCount; p++) {
            const singlePdf = await PDFDocument.create();
            const [copied] = await singlePdf.copyPages(srcPdf, [p]);
            singlePdf.addPage(copied);
            const singleBytes = await singlePdf.save();
            const docId = newId();
            const outPath = path.join(batchDir, `${docId}.pdf`);
            await fs.promises.writeFile(outPath, singleBytes);
            splitRecords.push({
              docId,
              origName: `${baseName}_pag_${String(p + 1).padStart(4, '0')}.pdf`,
              relPath: relativePath,
              outPath,
              size: singleBytes.length,
            });
          }
          try {
            fs.unlinkSync(pdfPath);
          } catch {
            /* ignore */
          }
          tx(() => {
            for (const rec of splitRecords) {
              ins.run(rec.docId, batchId, rec.origName, rec.relPath, rec.outPath, rec.size, 'na_fila');
              jobs.push({ id: rec.docId, path: rec.outPath, batchId });
            }
            db.prepare('UPDATE batches SET total_expected = MAX(total_expected, (SELECT COUNT(*) FROM documents WHERE batch_id = ?)) WHERE id = ?').run(
              batchId,
              batchId,
            );
          });
          return;
        }
      } catch {
        // Se falhar ao inspecionar páginas (ex: PDF corrompido), segue para a fila normal registrar erro de leitura
      }

      tx(() => {
        const id = path.basename(pdfPath, '.pdf');
        ins.run(id, batchId, originalName, relativePath, pdfPath, fileSize, 'na_fila');
        jobs.push({ id, path: pdfPath, batchId });
      });
    };

    for (let i = 0; i < files.length; i++) {
      const f = files[i];
      const original = meta[i]?.name ?? Buffer.from(f.originalname, 'latin1').toString('utf8');

      if (original.toLowerCase().endsWith('.zip') || f.path.toLowerCase().endsWith('.zip')) {
        const extracted = await extractPdfsFromZip(f.path, batchDir, () => newId());
        try {
          fs.unlinkSync(f.path);
        } catch {
          /* ignore */
        }
        for (const entry of extracted) {
          await enqueuePdfOrSplit(entry.storedPath, entry.originalName, entry.relativePath, entry.size);
        }
        db.prepare('UPDATE batches SET total_expected = MAX(total_expected, (SELECT COUNT(*) FROM documents WHERE batch_id = ?)) WHERE id = ?').run(
          batchId,
          batchId,
        );
      } else {
        await enqueuePdfOrSplit(f.path, original, meta[i]?.relativePath ?? null, f.size);
      }
    }

    enqueue(jobs);
    res.json({ received: jobs.length });
  }),
);

api.post(
  '/batches/:id/finalize',
  WRITE,
  wrap((req, res) => {
    const batchId = str(req.params.id);
    db.prepare('UPDATE batches SET upload_complete = 1 WHERE id = ?').run(batchId);
    finishCheck(batchId);
    res.json({ ok: true });
  }),
);

function batchCounts(id: string) {
  const rows = db.prepare('SELECT status, COUNT(*) AS c FROM documents WHERE batch_id = ? GROUP BY status').all(id) as any[];
  const c: Record<string, number> = Object.fromEntries(rows.map((r) => [r.status, r.c]));
  const modRows = db
    .prepare("SELECT COALESCE(modalidade, 'MENSAL') AS mod, COUNT(*) AS c FROM documents WHERE batch_id = ? AND status = 'organizado' GROUP BY mod")
    .all(id) as any[];
  const m: Record<string, number> = Object.fromEntries(modRows.map((r) => [r.mod, r.c]));
  const received = rows.reduce((a, r) => a + r.c, 0);
  return {
    received,
    queued: c.na_fila ?? 0,
    processing: c.processando ?? 0,
    organized: c.organizado ?? 0,
    mensal:
      (m.MENSAL ?? 0) +
      (m['MENSAL 1ª JANELA'] ?? 0) +
      (m['MENSAL 2ª JANELA'] ?? 0),
    adiantamento: m.ADIANTAMENTO ?? 0,
    ferias: (m['FÉRIAS'] ?? 0) + (m['FERIAS'] ?? 0),
    decimoTerceiro: (m['13o'] ?? 0) + (m['13º'] ?? 0),
    review: c.revisao ?? 0,
    unidentified: c.nao_identificado ?? 0,
    duplicates: c.duplicado ?? 0,
    errors: c.erro ?? 0,
    processed: received - (c.na_fila ?? 0) - (c.processando ?? 0),
  };
}

api.get(
  '/batches',
  wrap((_req, res) => {
    const list = db.prepare('SELECT * FROM batches ORDER BY created_at DESC LIMIT 500').all() as any[];
    res.json(list.map((b) => ({ ...b, counts: batchCounts(b.id) })));
  }),
);

api.get(
  '/batches/:id/progress',
  wrap((req, res) => {
    const batchId = str(req.params.id);
    const b = db.prepare('SELECT * FROM batches WHERE id = ?').get(batchId) as any;
    if (!b) return res.status(404).json({ error: 'Lote não encontrado' });
    const counts = batchCounts(b.id);
    const since = Number(req.query.since || 0);
    const recent = (
      db
        .prepare(
          `SELECT d.id, d.original_name, d.standardized_name, d.status, d.reason, d.favorecido, d.employee_name,
                  d.cpf, d.data_credito, d.valor, d.num_documento, d.confidence, d.cr_code, d.modalidade,
                  c.name AS cr_name, r.name AS region, d.extraction_method, d.model, d.processed_at, d.processing_ms
           FROM documents d
           LEFT JOIN crs c ON c.code = d.cr_code
           LEFT JOIN regions r ON r.id = c.region_id
           WHERE d.batch_id = ? AND d.processed_at IS NOT NULL ORDER BY d.processed_at DESC LIMIT 40`,
        )
        .all(b.id) as any[]
    ).map((d) => ({ ...d, cpf: cpfOut(d.cpf) }));
    const current = db.prepare("SELECT id, original_name FROM documents WHERE batch_id = ? AND status = 'processando' LIMIT 4").all(b.id);
    const elapsed = b.started_at ? (b.finished_at ? new Date(b.finished_at).getTime() : Date.now()) - new Date(b.started_at).getTime() : 0;
    const rate = elapsed > 0 ? counts.processed / (elapsed / 1000) : 0;
    const remaining = Math.max(0, (b.total_expected || counts.received) - counts.processed);
    const tree = db
      .prepare(
        `SELECT r.name AS region, d.cr_code AS code, c.name AS cr_name, d.modalidade, COUNT(*) AS docs
         FROM documents d
         JOIN crs c ON c.code = d.cr_code
         LEFT JOIN regions r ON r.id = c.region_id
         WHERE d.batch_id = ? AND d.status = 'organizado'
         GROUP BY d.cr_code, d.modalidade
         ORDER BY r.name, d.cr_code`,
      )
      .all(b.id);
    res.json({ batch: b, counts, recent, current, elapsedMs: elapsed, rate, etaSec: rate > 0 ? remaining / rate : null, tree, since, queue: queueStats() });
  }),
);

api.delete(
  '/batches/:id',
  ADMIN,
  wrap((req, res) => {
    const batchId = str(req.params.id);
    const dir = path.join(paths.uploads, batchId);
    db.prepare('DELETE FROM documents WHERE batch_id = ?').run(batchId);
    db.prepare('DELETE FROM batches WHERE id = ?').run(batchId);
    fs.rmSync(dir, { recursive: true, force: true });
    audit(req.user!.email, 'lote_excluido', { id: batchId });
    res.json({ ok: true });
  }),
);

// ---------------------------------------------------------------- Documentos / Revisão Manual / Duplicidades
const DOC_COLS = `d.id, d.batch_id, d.original_name, d.relative_path, d.status, d.reason, d.confidence, d.extraction_method, d.model, d.pages, d.size,
  d.favorecido, d.employee_id, d.employee_name, d.cpf, d.cpf_valid, d.data_credito, d.valor, d.num_documento, d.comp_banco, d.comp_cliente, d.tipo_servico, d.remetente, d.remetente_doc,
  d.cr_code, d.modalidade, c.name AS cr_name, r.name AS region, r.id AS region_id, d.classified_by, d.duplicate_of, d.duplicate_decision, d.standardized_name, d.processed_at, d.processing_ms, d.sha256`;

api.get(
  '/documents',
  wrap((req, res) => {
    const where: string[] = [];
    const args: any[] = [];
    const q = req.query;
    if (q.batch) {
      where.push('d.batch_id = ?');
      args.push(str(q.batch));
    }
    if (q.status) {
      const sts = str(q.status).split(',');
      where.push(`d.status IN (${sts.map(() => '?').join(',')})`);
      args.push(...sts);
    }
    if (q.cr) {
      where.push('d.cr_code = ?');
      args.push(str(q.cr));
    }
    if (q.modalidade) {
      where.push('d.modalidade = ?');
      args.push(modalidadeToFolder(str(q.modalidade)));
    }
    if (q.region) {
      where.push('r.id = ?');
      args.push(str(q.region));
    }
    if (q.q) {
      where.push('(d.original_name LIKE ? OR d.standardized_name LIKE ? OR d.favorecido_norm LIKE ? OR d.num_documento LIKE ? OR d.cr_code LIKE ?)');
      const like = `%${str(q.q)}%`;
      args.push(like, like, `%${normalizeName(str(q.q))}%`, like, like);
    }
    const page = Math.max(1, num(q.page, 1));
    const size = Math.min(200, Math.max(1, num(q.pageSize, 50)));
    const w = where.length ? `WHERE ${where.join(' AND ')}` : '';
    const from = `FROM documents d LEFT JOIN crs c ON c.code = d.cr_code LEFT JOIN regions r ON r.id = c.region_id ${w}`;
    const total = (db.prepare(`SELECT COUNT(*) AS c ${from}`).get(...args) as any).c;
    const rows = (
      db
        .prepare(`SELECT ${DOC_COLS} ${from} ORDER BY d.processed_at DESC, d.created_at DESC LIMIT ? OFFSET ?`)
        .all(...args, size, (page - 1) * size) as any[]
    ).map((d) => ({ ...d, cpf: cpfOut(d.cpf) }));
    res.json({ total, page, pageSize: size, rows });
  }),
);

api.get(
  '/documents/:id',
  wrap((req, res) => {
    const docId = str(req.params.id);
    const d = db
      .prepare(
        `SELECT ${DOC_COLS}, d.fields_json, d.match_json, b.name AS batch_name
         FROM documents d
         JOIN batches b ON b.id = d.batch_id
         LEFT JOIN crs c ON c.code = d.cr_code
         LEFT JOIN regions r ON r.id = c.region_id
         WHERE d.id = ?`,
      )
      .get(docId) as any;
    if (!d) return res.status(404).json({ error: 'Documento não encontrado' });
    const extraction = d.fields_json ? JSON.parse(d.fields_json) : null;
    if (extraction?.fields?.cpf) {
      extraction.fields.cpf = cpfOut(
        onlyDigits(extraction.fields.cpf).length === 11 ? onlyDigits(extraction.fields.cpf) : extraction.fields.cpf,
      );
    }
    const match = d.match_json ? JSON.parse(d.match_json) : null;
    let duplicateOriginal: any = null;
    if (d.duplicate_of) {
      duplicateOriginal = db
        .prepare('SELECT id, original_name, standardized_name, favorecido, data_credito, valor, cr_code, modalidade FROM documents WHERE id = ?')
        .get(d.duplicate_of);
    }
    delete d.fields_json;
    delete d.match_json;
    res.json({ ...d, cpf: cpfOut(d.cpf), extraction, match, duplicateOriginal });
  }),
);

api.post(
  '/documents/:id/reveal-cpf',
  ADMIN,
  wrap((req, res) => {
    const docId = str(req.params.id);
    const d = db.prepare('SELECT cpf, original_name FROM documents WHERE id = ?').get(docId) as any;
    audit(req.user!.email, 'cpf_revelado', { documento: d?.original_name });
    res.json({ cpf: d?.cpf ? formatCpf(d.cpf) : null });
  }),
);

api.get(
  '/documents/:id/file',
  wrap((req, res) => {
    const docId = str(req.params.id);
    const d = db.prepare('SELECT stored_path, original_name FROM documents WHERE id = ?').get(docId) as any;
    if (!d || !fs.existsSync(d.stored_path)) return res.status(404).end();
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `inline; filename="${encodeURIComponent(d.original_name)}"`);
    res.setHeader('Cache-Control', 'private, no-store');
    fs.createReadStream(d.stored_path).pipe(res);
  }),
);

api.post(
  '/documents/:id/classify',
  WRITE,
  wrap((req, res) => {
    const docId = str(req.params.id);
    const { crCode, modalidade, employeeId, employeeName, remember } = req.body ?? {};
    const cr = db
      .prepare('SELECT c.code, c.name, r.name AS region FROM crs c LEFT JOIN regions r ON r.id = c.region_id WHERE c.code = ?')
      .get(str(crCode)) as any;
    if (!cr) return res.status(400).json({ error: 'CR inválido.' });
    if (!cr.region) return res.status(400).json({ error: 'O CR selecionado não está vinculado a uma Regional.' });

    const d = db.prepare('SELECT * FROM documents WHERE id = ?').get(docId) as any;
    if (!d) return res.status(404).json({ error: 'Documento não encontrado' });

    const folderMod = modalidadeToFolder(modalidade || d.modalidade || 'MENSAL');
    let chosenEmpName = employeeName ? String(employeeName).trim().toUpperCase() : d.employee_name || d.favorecido;
    if (employeeId) {
      const empRow = db.prepare('SELECT name FROM employees WHERE id = ?').get(Number(employeeId)) as { name: string } | undefined;
      if (empRow?.name) chosenEmpName = empRow.name;
    }

    const stdName = formatPaymentFileName(chosenEmpName, d.data_credito, d.valor, d.original_name);

    db.prepare(
      `UPDATE documents
       SET status = 'organizado',
           cr_code = ?,
           modalidade = ?,
           employee_id = COALESCE(?, employee_id),
           employee_name = ?,
           standardized_name = ?,
           classified_by = 'manual',
           confidence = 1,
           reason = ?
       WHERE id = ?`,
    ).run(
      cr.code,
      folderMod,
      employeeId ? Number(employeeId) : null,
      chosenEmpName,
      stdName,
      `Classificado manualmente por ${req.user!.name} em ${new Date().toLocaleString('pt-BR')} (${folderMod}).`,
      d.id,
    );

    let learned = null;
    if (remember && d.favorecido_norm) {
      db.prepare("DELETE FROM overrides WHERE name_norm = ? AND COALESCE(cpf, '') = COALESCE(?, '')").run(
        d.favorecido_norm,
        d.cpf && /^\d{11}$/.test(d.cpf) ? d.cpf : null,
      );
      db.prepare('INSERT INTO overrides(name_norm, cpf, cr_code, modalidade, created_by) VALUES(?, ?, ?, ?, ?)').run(
        d.favorecido_norm,
        d.cpf && /^\d{11}$/.test(d.cpf) ? d.cpf : null,
        cr.code,
        folderMod,
        req.user!.email,
      );
      invalidateIndex();
      learned = reclassifyPending({ nameNorm: d.favorecido_norm });
    }
    audit(req.user!.email, 'classificacao_manual', {
      documento: d.original_name,
      cr: cr.code,
      modalidade: folderMod,
      memorizar: !!remember,
    });
    res.json({ ok: true, learned, standardized_name: stdName });
  }),
);

// Descartar todos os duplicados pendentes em 1 clique
api.post(
  '/documents/discard-all-duplicates',
  WRITE,
  wrap((req, res) => {
    const info = db
      .prepare(
        `UPDATE documents
         SET duplicate_decision = 'excluido',
             reason = COALESCE(reason, '') || ' (Descartado em lote)'
         WHERE status = 'duplicado' AND COALESCE(duplicate_decision, 'pendente') = 'pendente'`,
      )
      .run();
    audit(req.user!.email, 'duplicados_descartados_lote', { quantidade: info.changes });
    res.json({ ok: true, discarded: info.changes });
  }),
);

// Tratamento de Duplicidades (Seção 10): confirmar exclusão ou manter documento
api.post(
  '/documents/:id/duplicate-decision',
  WRITE,
  wrap((req, res) => {
    const docId = str(req.params.id);
    const { decision, crCode, modalidade } = req.body ?? {};
    const d = db.prepare('SELECT * FROM documents WHERE id = ?').get(docId) as any;
    if (!d) return res.status(404).json({ error: 'Documento não encontrado.' });

    if (decision === 'excluido') {
      db.prepare(
        `UPDATE documents
         SET status = 'duplicado',
             duplicate_decision = 'excluido',
             reason = ?
         WHERE id = ?`,
      ).run(`Duplicidade confirmada e descartada por ${req.user!.name}.`, docId);
      audit(req.user!.email, 'duplicado_excluido', { documento: d.original_name });
      return res.json({ ok: true, status: 'duplicado', duplicate_decision: 'excluido' });
    }

    if (decision === 'mantido') {
      const targetCr = crCode ? String(crCode) : d.cr_code;
      const targetMod = modalidadeToFolder(modalidade || d.modalidade || 'MENSAL');
      const newStatus = targetCr ? 'organizado' : 'revisao';
      db.prepare(
        `UPDATE documents
         SET status = ?,
             cr_code = ?,
             modalidade = ?,
             duplicate_decision = 'mantido',
             classified_by = 'manual',
             reason = ?
         WHERE id = ?`,
      ).run(
        newStatus,
        targetCr ?? null,
        targetMod,
        `Mantido após análise de duplicidade por ${req.user!.name}.`,
        docId,
      );
      audit(req.user!.email, 'duplicado_mantido', { documento: d.original_name, cr: targetCr, modalidade: targetMod });
      return res.json({ ok: true, status: newStatus, duplicate_decision: 'mantido' });
    }

    res.status(400).json({ error: 'Decisão inválida (use "excluido" ou "mantido").' });
  }),
);

api.post(
  '/documents/:id/unclassify',
  WRITE,
  wrap((req, res) => {
    const docId = str(req.params.id);
    db.prepare(`UPDATE documents SET status = 'revisao', cr_code = NULL, classified_by = NULL, reason = ? WHERE id = ?`).run(
      `Devolvido para revisão por ${req.user!.name}.`,
      docId,
    );
    audit(req.user!.email, 'classificacao_desfeita', { id: docId });
    res.json({ ok: true });
  }),
);

api.post(
  '/reclassify',
  WRITE,
  wrap((req, res) => {
    const r = reclassifyPending({ batchId: req.body?.batchId });
    audit(req.user!.email, 'reclassificacao', r);
    res.json(r);
  }),
);

// ---------------------------------------------------------------- Árvore Organizacional Completa (Seção 7)
api.get(
  '/tree',
  wrap((req, res) => {
    const args: any[] = [];
    let bw = '';
    if (req.query.batch) {
      bw = 'AND d.batch_id = ?';
      args.push(req.query.batch);
    }

    // Lista os CRs cadastrados
    const allCrs = db
      .prepare(
        `SELECT c.code, c.name AS cr_name, c.has_re, c.re_page_id, COALESCE(c.solicita_comprovantes, 1) AS solicita_comprovantes,
                r.id AS region_id, r.name AS region
         FROM crs c
         LEFT JOIN regions r ON r.id = c.region_id
         ORDER BY r.name, c.code`,
      )
      .all() as any[];

    const docStats = db
      .prepare(
        `SELECT d.cr_code, COALESCE(d.modalidade, 'MENSAL') AS modalidade,
                COUNT(*) AS docs, SUM(d.classified_by = 'manual') AS manual
         FROM documents d
         WHERE d.status = 'organizado' ${bw}
         GROUP BY d.cr_code, COALESCE(d.modalidade, 'MENSAL')`,
      )
      .all(...args) as any[];

    const totalOrganizedDocsInWorkspace = docStats.reduce((a, b) => a + b.docs, 0);

    const refFiles = db
      .prepare("SELECT id, filename, state, modalidade FROM reference_files WHERE status <> 'erro'")
      .all() as any[];

    const regionsMap = new Map<number, any>();

    for (const c of allCrs) {
      const regId = c.region_id ?? 0;
      const regName = formatRegionalName(c.region);
      if (!regionsMap.has(regId)) {
        const regBases = refFiles
          .filter((rf) => formatRegionalName(rf.state).toUpperCase() === regName.toUpperCase())
          .map((rf) => ({ id: rf.id, filename: rf.filename, modalidade: rf.modalidade }));
        regionsMap.set(regId, {
          id: regId,
          name: regName,
          docs: 0,
          baseFiles: regBases,
          crs: [],
        });
      }
      const g = regionsMap.get(regId)!;
      const crDocs = docStats.filter((s) => s.cr_code === c.code);
      const totalCrDocs = crDocs.reduce((a, b) => a + b.docs, 0);
      const totalManual = crDocs.reduce((a, b) => a + (b.manual || 0), 0);
      const byModality: Record<string, number> = {
        MENSAL: 0,
        ADIANTAMENTO: 0,
        FÉRIAS: 0,
        '13o': 0,
      };
      for (const s of crDocs) {
        byModality[s.modalidade] = (byModality[s.modalidade] ?? 0) + s.docs;
      }

      // Regra: A fonte única de verdade é o PDF-Base (planilha nunca bloqueia um CR da Base)
      const crReceivesComprovantes = totalOrganizedDocsInWorkspace === 0 || totalCrDocs > 0;

      g.docs += totalCrDocs;
      g.crs.push({
        code: c.code,
        name: c.cr_name,
        folderName: formatCrFolderName(c.code, c.cr_name),
        hasRe: Boolean(c.has_re) && crReceivesComprovantes,
        rePageId: crReceivesComprovantes ? c.re_page_id : null,
        reFilename: `RE_CR.${c.code}.pdf`,
        docs: totalCrDocs,
        manual: totalManual,
        byModality,
      });
    }

    const special = Object.fromEntries(
      (
        db
          .prepare(
            `SELECT status, COUNT(*) AS c FROM documents d WHERE status IN ('revisao','nao_identificado','duplicado','erro') ${bw} GROUP BY status`,
          )
          .all(...args) as any[]
      ).map((r) => [r.status, r.c]),
    );

    res.json({
      competenciaMes: resolveCompetenciaMonth(),
      regions: [...regionsMap.values()],
      special,
    });
  }),
);

// ---------------------------------------------------------------- Validação Pré-Exportação e Exportação ZIP (Seções 11 e 12)
api.get(
  '/export/validation',
  wrap((_req, res) => {
    res.json(getExportValidation());
  }),
);

api.get(
  '/export',
  wrap((req, res) => {
    const naming = (
      req.query.naming === 'original' ? 'original' : req.query.naming === 'padronizado' ? 'padronizado' : getSettings().namingPattern
    ) as 'original' | 'padronizado';
    const scope = (['completo', 'regional', 'cr', 'pendentes'].includes(String(req.query.scope))
      ? String(req.query.scope)
      : 'completo') as 'completo' | 'regional' | 'cr' | 'pendentes';

    streamExport(res, {
      batchId: req.query.batch ? String(req.query.batch) : undefined,
      scope,
      regionId: req.query.regionId ? Number(req.query.regionId) : undefined,
      crCode: req.query.crCode ? String(req.query.crCode) : undefined,
      competenciaMes: req.query.competenciaMes ? String(req.query.competenciaMes) : undefined,
      filterByMonth: req.query.filterByMonth === '1' || req.query.filterByMonth === 'true',
      naming,
      user: req.user!.email,
    });
  }),
);

// ---------------------------------------------------------------- Cadastro de Unidades e Funcionários
api.get(
  '/regions',
  wrap((_req, res) => {
    res.json(
      db
        .prepare(
          `SELECT r.id, r.name, r.source, COUNT(DISTINCT c.code) AS crs,
                  (SELECT COUNT(*) FROM employees e JOIN crs c2 ON c2.code = e.cr_code WHERE c2.region_id = r.id) AS employees
           FROM regions r LEFT JOIN crs c ON c.region_id = r.id GROUP BY r.id ORDER BY r.name`,
        )
        .all(),
    );
  }),
);

api.post(
  '/regions',
  ADMIN,
  wrap((req, res) => {
    const name = String(req.body?.name ?? '').trim();
    if (!name) return res.status(400).json({ error: 'Informe o nome da Regional.' });
    const id = ensureRegion(name, 'manual');
    audit(req.user!.email, 'regiao_criada', { name });
    invalidateIndex();
    res.json({ id, name: formatRegionalName(name) });
  }),
);

api.patch(
  '/regions/:id',
  ADMIN,
  wrap((req, res) => {
    const regId = num(req.params.id);
    const formatted = formatRegionalName(String(req.body.name));
    db.prepare('UPDATE regions SET name = ? WHERE id = ?').run(formatted, regId);
    audit(req.user!.email, 'regiao_renomeada', { id: regId, name: formatted });
    invalidateIndex();
    res.json({ ok: true });
  }),
);

api.delete(
  '/regions/:id',
  ADMIN,
  wrap((req, res) => {
    const regId = num(req.params.id);
    const c = (db.prepare('SELECT COUNT(*) AS c FROM crs WHERE region_id = ?').get(regId) as any).c;
    if (c) return res.status(400).json({ error: 'A regional possui CRs vinculados. Mova-os antes de excluir.' });
    db.prepare('DELETE FROM regions WHERE id = ?').run(regId);
    res.json({ ok: true });
  }),
);

api.get(
  '/crs',
  wrap((req, res) => {
    const args: any[] = [];
    let w = '';
    if (req.query.region) {
      w = 'WHERE c.region_id = ?';
      args.push(num(req.query.region));
    }
    res.json(
      db
        .prepare(
          `SELECT c.code, c.name, c.region_id, r.name AS region, c.source, c.has_re, c.re_page_id, rf.filename AS reference_file,
                  (SELECT COUNT(DISTINCT e.cpf) FROM employees e WHERE e.cr_code = c.code) AS employees
           FROM crs c
           LEFT JOIN regions r ON r.id = c.region_id
           LEFT JOIN reference_files rf ON rf.id = c.reference_file_id
           ${w}
           ORDER BY r.name, c.code`,
        )
        .all(...args),
    );
  }),
);

api.post(
  '/crs',
  ADMIN,
  wrap((req, res) => {
    const { code, name, regionId } = req.body ?? {};
    if (!code) return res.status(400).json({ error: 'Informe o código do CR.' });
    const cleanCode = String(code).trim().replace(/^CR[._\-\s]*/i, '');
    const exists = db.prepare('SELECT code FROM crs WHERE code = ?').get(cleanCode);
    if (exists) return res.status(400).json({ error: 'Já existe um CR com este código.' });
    db.prepare("INSERT INTO crs(code, name, region_id, source) VALUES(?, ?, ?, 'manual')").run(
      cleanCode,
      String(name ?? '').trim().toUpperCase(),
      regionId || null,
    );
    audit(req.user!.email, 'cr_criado', { code: cleanCode, name, regionId });
    invalidateIndex();
    res.json({ ok: true });
  }),
);

api.patch(
  '/crs/:code',
  ADMIN,
  wrap((req, res) => {
    const crCode = str(req.params.code);
    const { name, regionId } = req.body ?? {};
    db.prepare('UPDATE crs SET name = COALESCE(?, name), region_id = COALESCE(?, region_id) WHERE code = ?').run(
      name !== undefined ? String(name).trim().toUpperCase() : null,
      regionId ?? null,
      crCode,
    );
    audit(req.user!.email, 'cr_atualizado', { code: crCode, name, regionId });
    invalidateIndex();
    res.json({ ok: true });
  }),
);

api.get(
  '/employees',
  wrap((req, res) => {
    const where: string[] = [];
    const args: any[] = [];
    if (req.query.q) {
      const qn = normalizeName(str(req.query.q));
      const qd = onlyDigits(str(req.query.q));
      where.push(`(e.name_norm LIKE ? ${qd.length >= 3 ? 'OR e.cpf LIKE ? OR e.matricula LIKE ? OR e.cr_code LIKE ?' : ''})`);
      args.push(`%${qn}%`);
      if (qd.length >= 3) args.push(`%${qd}%`, `%${qd}%`, `%${qd}%`);
    }
    if (req.query.cr) {
      where.push('e.cr_code = ?');
      args.push(str(req.query.cr));
    }
    if (req.query.region) {
      where.push('c.region_id = ?');
      args.push(num(req.query.region));
    }
    if (req.query.modalidade) {
      where.push('e.modalidade = ?');
      args.push(normalizeModalidadeBase(str(req.query.modalidade)));
    }
    if (req.query.source) {
      where.push('e.source = ?');
      args.push(str(req.query.source));
    }
    const w = where.length ? `WHERE ${where.join(' AND ')}` : '';
    const page = Math.max(1, num(req.query.page, 1));
    const size = Math.min(200, num(req.query.pageSize, 50));
    const from = `FROM employees e LEFT JOIN crs c ON c.code = e.cr_code LEFT JOIN regions r ON r.id = c.region_id LEFT JOIN reference_files rf ON rf.id = e.reference_file_id ${w}`;
    const total = (db.prepare(`SELECT COUNT(*) AS c ${from}`).get(...args) as any).c;
    const rows = (
      db
        .prepare(
          `SELECT e.id, e.matricula, e.name, e.name_truncated, e.cpf, e.cr_code, e.modalidade, e.pasta_modalidade, e.valor_liquido, e.data_credito,
                  c.name AS cr_name, r.name AS region, r.id AS region_id, e.source, rf.filename AS reference_file
           ${from} ORDER BY e.name LIMIT ? OFFSET ?`,
        )
        .all(...args, size, (page - 1) * size) as any[]
    ).map((e) => ({ ...e, cpf: cpfOut(e.cpf) }));
    const dupNames = db
      .prepare(`SELECT COUNT(*) AS c FROM (SELECT name_norm FROM employees GROUP BY name_norm HAVING COUNT(DISTINCT cr_code) > 1)`)
      .get() as any;
    res.json({ total, page, pageSize: size, rows, homonyms: dupNames.c });
  }),
);

api.post(
  '/employees',
  WRITE,
  wrap((req, res) => {
    const { name, cpf, crCode, matricula, modalidade, valorLiquido } = req.body ?? {};
    if (!name || !crCode) return res.status(400).json({ error: 'Nome e CR são obrigatórios.' });
    const cr = db.prepare('SELECT code FROM crs WHERE code = ?').get(str(crCode));
    if (!cr) return res.status(400).json({ error: 'CR não cadastrado.' });
    const mod = normalizeModalidadeBase(modalidade || 'MENSAL');
    const pastaMod = modalidadeToFolder(mod);
    db.prepare(
      "INSERT INTO employees(matricula, name, name_norm, cpf, cr_code, modalidade, pasta_modalidade, valor_liquido, source) VALUES(?, ?, ?, ?, ?, ?, ?, ?, 'manual')",
    ).run(
      matricula || null,
      String(name).toUpperCase().trim(),
      normalizeName(name),
      onlyDigits(cpf) || null,
      str(crCode),
      mod,
      pastaMod,
      valorLiquido || null,
    );
    audit(req.user!.email, 'funcionario_criado', { name, crCode, modalidade: mod });
    invalidateIndex();
    res.json({ ok: true, reclassified: reclassifyPending({ nameNorm: normalizeName(name) }) });
  }),
);

api.patch(
  '/employees/:id',
  WRITE,
  wrap((req, res) => {
    const empId = num(req.params.id);
    const { name, cpf, crCode, modalidade } = req.body ?? {};
    const e = db.prepare('SELECT * FROM employees WHERE id = ?').get(empId) as any;
    if (!e) return res.status(404).json({ error: 'Funcionário não encontrado' });
    const newName = name ? String(name).toUpperCase().trim() : e.name;
    const newCpf = cpf !== undefined && !String(cpf).includes('*') ? onlyDigits(cpf) || null : e.cpf;
    const newMod = modalidade ? normalizeModalidadeBase(modalidade) : e.modalidade;
    const newPastaMod = modalidadeToFolder(newMod);
    db.prepare(
      "UPDATE employees SET name = ?, name_norm = ?, cpf = ?, cr_code = ?, modalidade = ?, pasta_modalidade = ?, source = 'manual', reference_file_id = NULL, updated_at = datetime('now') WHERE id = ?",
    ).run(newName, normalizeName(newName), newCpf, crCode ? str(crCode) : e.cr_code, newMod, newPastaMod, empId);
    audit(req.user!.email, 'funcionario_editado', { id: e.id, de: e.cr_code, para: crCode ?? e.cr_code });
    invalidateIndex();
    res.json({ ok: true, reclassified: reclassifyPending({ nameNorm: normalizeName(newName) }) });
  }),
);

api.delete(
  '/employees/:id',
  ADMIN,
  wrap((req, res) => {
    const empId = num(req.params.id);
    db.prepare('DELETE FROM employees WHERE id = ?').run(empId);
    audit(req.user!.email, 'funcionario_excluido', { id: empId });
    invalidateIndex();
    res.json({ ok: true });
  }),
);

const memUpload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 30 * 1024 * 1024 } });
api.post(
  '/employees/import',
  ADMIN,
  memUpload.single('file'),
  wrap(async (req, res) => {
    if (!req.file) return res.status(400).json({ error: 'Envie um arquivo .xlsx, .xls ou .csv' });
    const wb = XLSX.read(req.file.buffer, { type: 'buffer', codepage: 65001 });
    const sheet = wb.Sheets[wb.SheetNames[0]];
    const rows = XLSX.utils.sheet_to_json<Record<string, any>>(sheet, { defval: '', raw: false });
    const pick = (r: Record<string, any>, keys: string[]) => {
      for (const k of Object.keys(r)) if (keys.includes(normalizeName(k))) return String(r[k]).trim();
      return '';
    };
    let ok = 0;
    const errors: string[] = [];
    tx(() => {
      rows.forEach((r, i) => {
        const name = pick(r, ['NOME', 'FUNCIONARIO', 'NOME DO FUNCIONARIO', 'COLABORADOR', 'FAVORECIDO']);
        const cpf = onlyDigits(pick(r, ['CPF', 'CPF DO FUNCIONARIO']));
        const crCode = pick(r, ['CR', 'COD CR', 'CODIGO CR', 'CENTRO DE RESULTADO', 'UNIDADE', 'CODIGO DO CR']);
        const crName = pick(r, ['NOME CR', 'NOME DO CR', 'DESCRICAO CR', 'NOME UNIDADE', 'DESCRICAO']);
        const region = pick(r, ['REGIAO', 'ESTADO', 'UF', 'REGIONAL']);
        const matricula = pick(r, ['MATRICULA', 'CHAPA']);
        const modalidadeRaw = pick(r, ['MODALIDADE', 'TIPO', 'PROCESSO']);
        const mod = normalizeModalidadeBase(modalidadeRaw || 'MENSAL');
        const pastaMod = modalidadeToFolder(mod);
        if (!name || !crCode) {
          errors.push(`Linha ${i + 2}: nome ou CR ausente`);
          return;
        }
        const regionId = region ? ensureRegion(region, 'planilha') : null;
        db.prepare(
          `INSERT INTO crs(code, name, region_id, source) VALUES(?, ?, ?, 'planilha')
           ON CONFLICT(code) DO UPDATE SET name = COALESCE(NULLIF(excluded.name, ''), crs.name), region_id = COALESCE(excluded.region_id, crs.region_id)`,
        ).run(crCode, crName.toUpperCase(), regionId);
        db.prepare("DELETE FROM employees WHERE source = 'planilha' AND name_norm = ? AND cr_code = ? AND modalidade = ?").run(
          normalizeName(name),
          crCode,
          mod,
        );
        db.prepare(
          "INSERT INTO employees(matricula, name, name_norm, cpf, cr_code, modalidade, pasta_modalidade, source) VALUES(?, ?, ?, ?, ?, ?, ?, 'planilha')",
        ).run(matricula || null, name.toUpperCase(), normalizeName(name), cpf || null, crCode, mod, pastaMod);
        ok++;
      });
    });
    await reconcileRePagesWithBases();
    invalidateIndex();
    const re = reclassifyPending();
    audit(req.user!.email, 'planilha_importada', { arquivo: req.file.originalname, importados: ok, erros: errors.length });
    res.json({ imported: ok, errors: errors.slice(0, 50), totalErrors: errors.length, reclassified: re });
  }),
);

api.get('/employees/template.csv', (_req, res) => {
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="modelo_cadastro_funcionarios.csv"');
  res.send(
    '\ufeffnome;cpf;matricula;cr;nome_cr;regiao;modalidade\r\nNOME COMPLETO DO FUNCIONARIO;00000000000;12345;10010001;NOME DA EMPRESA EXEMPLO;Regional Bahia;MENSAL\r\n',
  );
});

api.get(
  '/overrides',
  wrap((_req, res) => {
    res.json(
      (
        db
          .prepare(
            `SELECT o.id, o.name_norm, o.cpf, o.cr_code, o.modalidade, c.name AS cr_name, r.name AS region, o.created_by, o.created_at
             FROM overrides o LEFT JOIN crs c ON c.code = o.cr_code LEFT JOIN regions r ON r.id = c.region_id ORDER BY o.id DESC`,
          )
          .all() as any[]
      ).map((o) => ({ ...o, cpf: cpfOut(o.cpf) })),
    );
  }),
);

api.delete(
  '/overrides/:id',
  ADMIN,
  wrap((req, res) => {
    db.prepare('DELETE FROM overrides WHERE id = ?').run(num(req.params.id));
    invalidateIndex();
    res.json({ ok: true });
  }),
);

// ---------------------------------------------------------------- Configurações / Auditoria
api.get('/settings', (_req, res) => res.json(getSettings()));
api.put(
  '/settings',
  ADMIN,
  wrap((req, res) => {
    const s = saveSettings(req.body ?? {});
    audit(req.user!.email, 'configuracoes_alteradas', req.body);
    res.json(s);
  }),
);
api.get(
  '/audit',
  ADMIN,
  wrap((_req, res) => {
    res.json(db.prepare('SELECT * FROM audit_log ORDER BY id DESC LIMIT 300').all());
  }),
);
api.get(
  '/system',
  wrap((_req, res) => {
    res.json({
      queue: queueStats(),
      workers: config.workers,
      ocr: fs.existsSync(path.join(config.tessdataDir, 'por.traineddata.gz')),
      referenceDir: paths.bases,
      referenceStatus,
    });
  }),
);

// Middleware global de tratamento de erros (incluindo erros do Multer) em formato JSON
api.use((err: any, _req: Request, res: Response, _next: any) => {
  console.error('[API Error]', err);
  res.status(err?.status || 400).json({ error: err?.message || String(err) });
});
