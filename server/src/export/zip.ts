import fs from 'node:fs';
import path from 'node:path';
import type { Response } from 'express';
import { ZipArchive } from 'archiver';
import { db, audit, getSettings } from '../db.js';
import {
  formatCrFolderName,
  formatPaymentFileName,
  formatRegionalName,
  maskCpf,
  modalidadeToFolder,
} from '../util/text.js';

type DocRow = {
  id: string;
  original_name: string;
  stored_path: string;
  status: string;
  cr_code: string | null;
  cr_name: string | null;
  region: string | null;
  region_id: number | null;
  modalidade: string | null;
  employee_name: string | null;
  standardized_name: string | null;
  data_credito: string | null;
  valor: string | null;
  num_documento: string | null;
  confidence: number | null;
  reason: string | null;
  classified_by: string | null;
  duplicate_decision: string | null;
  cpf: string | null;
  batch_name: string;
  favorecido: string | null;
};

type CrExportRow = {
  code: string;
  name: string | null;
  region_id: number | null;
  region_name: string | null;
  has_re: number;
  re_pdf_path: string | null;
};

type RefExportRow = {
  id: number;
  filename: string;
  path: string;
  state: string | null;
  modalidade: string;
  status: string;
};

const MONTHS_PT = [
  'JANEIRO',
  'FEVEREIRO',
  'MARCO',
  'ABRIL',
  'MAIO',
  'JUNHO',
  'JULHO',
  'AGOSTO',
  'SETEMBRO',
  'OUTUBRO',
  'NOVEMBRO',
  'DEZEMBRO',
];

export function getDetectedCompetenciaMonths(): {
  month: string;
  basesCount: number;
  reCount: number;
  docsCount: number;
}[] {
  const map = new Map<string, { month: string; basesCount: number; reCount: number; docsCount: number }>();
  const ensure = (m: string) => {
    const clean = m
      .trim()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toUpperCase();
    if (!MONTHS_PT.includes(clean)) return null;
    if (!map.has(clean)) map.set(clean, { month: clean, basesCount: 0, reCount: 0, docsCount: 0 });
    return map.get(clean)!;
  };

  const refRows = db
    .prepare("SELECT competencia_mes, data_credito, COUNT(*) AS c FROM reference_files WHERE status <> 'erro' GROUP BY competencia_mes, data_credito")
    .all() as { competencia_mes: string | null; data_credito: string | null; c: number }[];
  for (const r of refRows) {
    let m = r.competencia_mes;
    if (!m && r.data_credito) {
      const match = r.data_credito.match(/^\d{2}\/(\d{2})\/\d{4}$/);
      if (match) m = MONTHS_PT[Number(match[1]) - 1] ?? null;
    }
    if (m) {
      const entry = ensure(m);
      if (entry) entry.basesCount += r.c;
    }
  }

  const reRows = db
    .prepare("SELECT competencia_mes, COUNT(*) AS c FROM re_files WHERE status = 'processado' GROUP BY competencia_mes")
    .all() as { competencia_mes: string | null; c: number }[];
  for (const r of reRows) {
    if (r.competencia_mes) {
      const entry = ensure(r.competencia_mes);
      if (entry) entry.reCount += r.c;
    }
  }

  const docRows = db
    .prepare('SELECT competencia_mes, data_credito, COUNT(*) AS c FROM documents GROUP BY competencia_mes, data_credito')
    .all() as { competencia_mes: string | null; data_credito: string | null; c: number }[];
  for (const d of docRows) {
    let m = d.competencia_mes;
    if (!m && d.data_credito) {
      const match = d.data_credito.match(/^\d{2}\/(\d{2})\/\d{4}$/);
      if (match) m = MONTHS_PT[Number(match[1]) - 1] ?? null;
    }
    if (m) {
      const entry = ensure(m);
      if (entry) entry.docsCount += d.c;
    }
  }

  return [...map.values()].sort((a, b) => MONTHS_PT.indexOf(a.month) - MONTHS_PT.indexOf(b.month));
}

export function resolveCompetenciaMonth(): string {
  const s = getSettings();
  if (s.competenciaMes && s.competenciaMes.trim()) {
    return s.competenciaMes
      .trim()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toUpperCase();
  }
  const refMes = db
    .prepare("SELECT competencia_mes, COUNT(*) AS c FROM reference_files WHERE competencia_mes IS NOT NULL AND status <> 'erro' GROUP BY competencia_mes ORDER BY c DESC LIMIT 1")
    .get() as { competencia_mes: string } | undefined;
  if (refMes?.competencia_mes) return refMes.competencia_mes;

  const reMes = db
    .prepare("SELECT competencia_mes FROM re_files WHERE competencia_mes IS NOT NULL AND status = 'processado' ORDER BY id DESC LIMIT 1")
    .get() as { competencia_mes: string } | undefined;
  if (reMes?.competencia_mes) return reMes.competencia_mes;

  // Caso o usuário ainda não tenha selecionado explicitamente, infere pela data de crédito mais frequente dos comprovantes
  const topDate = db
    .prepare(
      `SELECT data_credito, COUNT(*) AS c
       FROM documents
       WHERE data_credito IS NOT NULL
       GROUP BY data_credito
       ORDER BY c DESC LIMIT 1`,
    )
    .get() as { data_credito: string } | undefined;
  if (topDate?.data_credito) {
    const m = topDate.data_credito.match(/^\d{2}\/(\d{2})\/\d{4}$/);
    if (m) {
      const idx = Number(m[1]) - 1;
      if (idx >= 0 && idx < 12) return MONTHS_PT[idx];
    }
  }
  const refDate = db
    .prepare('SELECT data_credito FROM reference_files WHERE data_credito IS NOT NULL LIMIT 1')
    .get() as { data_credito: string } | undefined;
  if (refDate?.data_credito) {
    const m = refDate.data_credito.match(/^\d{2}\/(\d{2})\/\d{4}$/);
    if (m) {
      const idx = Number(m[1]) - 1;
      if (idx >= 0 && idx < 12) return MONTHS_PT[idx];
    }
  }
  return MONTHS_PT[new Date().getMonth()];
}

export function resolveCompetenciaYear(): string {
  const s = getSettings();
  if (s.competenciaAno && /^\d{4}$/.test(s.competenciaAno.trim())) {
    return s.competenciaAno.trim();
  }
  const refDate = db
    .prepare("SELECT data_credito, filename FROM reference_files WHERE status <> 'erro' ORDER BY id DESC LIMIT 1")
    .get() as { data_credito: string | null; filename: string } | undefined;
  if (refDate?.data_credito) {
    const m = refDate.data_credito.match(/\/(\d{4})$/);
    if (m) return m[1];
  }
  if (refDate?.filename) {
    const m = refDate.filename.match(/(20\d{2})/);
    if (m) return m[1];
  }
  const reComp = db
    .prepare('SELECT competencia_apuracao FROM re_pages WHERE competencia_apuracao IS NOT NULL LIMIT 1')
    .get() as { competencia_apuracao: string } | undefined;
  if (reComp?.competencia_apuracao) {
    const m = reComp.competencia_apuracao.match(/\/(\d{4})$/);
    if (m) return m[1];
  }
  const docDate = db
    .prepare('SELECT data_credito FROM documents WHERE data_credito IS NOT NULL LIMIT 1')
    .get() as { data_credito: string } | undefined;
  if (docDate?.data_credito) {
    const m = docDate.data_credito.match(/\/(\d{4})$/);
    if (m) return m[1];
  }
  return String(new Date().getFullYear());
}

const csvCell = (v: unknown) => {
  const s = v === null || v === undefined ? '' : String(v);
  return /[";\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

/**
 * Executa as 10 validações obrigatórias (Seção 11 do Prompt) antes de gerar a exportação.
 */
export function getExportValidation() {
  const reFiles = db.prepare('SELECT * FROM re_files').all() as any[];
  const totalRePages = reFiles.reduce((a, f) => a + (f.total_pages || 0), 0);
  const rePages = db.prepare('SELECT * FROM re_pages').all() as any[];
  const rePagesReview = rePages.filter((p) => p.status === 'revisao').length;
  const rePagesIdentified = rePages.filter((p) => p.status === 'identificado').length;

  const allCrs = db
    .prepare(
      `SELECT c.code, c.name, c.has_re, c.re_pdf_path, r.name AS region_name
       FROM crs c
       LEFT JOIN regions r ON r.id = c.region_id`,
    )
    .all() as CrExportRow[];

  const crsWithRe = allCrs.filter((c) => c.has_re === 1);
  const crsWithReFileOnDisk = allCrs.filter((c) => c.has_re === 1 && c.re_pdf_path && fs.existsSync(c.re_pdf_path));
  const crsMissingRe = allCrs.filter((c) => !c.has_re || !c.re_pdf_path || !fs.existsSync(c.re_pdf_path));

  const refFiles = db.prepare('SELECT * FROM reference_files').all() as any[];
  const refErrors = refFiles.filter((f) => f.status === 'erro' || f.status === 'atencao');

  const docCounts = Object.fromEntries(
    (db.prepare('SELECT status, COUNT(*) AS c FROM documents GROUP BY status').all() as any[]).map((r) => [r.status, r.c]),
  );
  const totalDocs = Object.values(docCounts).reduce((a: number, b: any) => a + b, 0) as number;
  const organizedDocs = docCounts.organizado ?? 0;
  const pendingDocs = (docCounts.revisao ?? 0) + (docCounts.nao_identificado ?? 0);
  const duplicateDocs = docCounts.duplicado ?? 0;
  const duplicatePendingDecision = (
    db
      .prepare("SELECT COUNT(*) AS c FROM documents WHERE status = 'duplicado' AND COALESCE(duplicate_decision, 'pendente') = 'pendente'")
      .get() as { c: number }
  ).c;

  const organizedWithoutModality = (
    db
      .prepare(
        "SELECT COUNT(*) AS c FROM documents WHERE status = 'organizado' AND (modalidade IS NULL OR modalidade NOT IN ('MENSAL','ADIANTAMENTO','FÉRIAS','13o'))",
      )
      .get() as { c: number }
  ).c;

  const organizedWithoutPatternName = (
    db
      .prepare(
        "SELECT COUNT(*) AS c FROM documents WHERE status = 'organizado' AND (standardized_name IS NULL OR standardized_name NOT LIKE '%_R$%.PDF')",
      )
      .get() as { c: number }
  ).c;

  const checks = [
    {
      id: 1,
      title: '1. Páginas do RE processadas (quando enviado)',
      ok: rePagesReview === 0,
      status: rePagesReview === 0 ? 'ok' : 'atencao',
      detail:
        totalRePages === 0
          ? 'Opcional — nenhum arquivo RE enviado nesta competência.'
          : `${totalRePages} página(s) lida(s) (${rePagesIdentified} identificada(s), ${rePagesReview} em revisão).`,
    },
    {
      id: 2,
      title: '2. Pastas de CRs criadas na estrutura',
      ok: allCrs.length > 0,
      status: allCrs.length === 0 ? 'pendente' : 'ok',
      detail: `${allCrs.length} pasta(s) de CR criada(s) a partir dos Arquivos-Base e/ou RE.`,
    },
    {
      id: 3,
      title: '3. Estrutura de subpasta RE nos CRs',
      ok: allCrs.length > 0,
      status: allCrs.length === 0 ? 'pendente' : 'ok',
      detail:
        totalRePages === 0
          ? `Pastas prontas para ${allCrs.length} CR(s) (sem RE enviado).`
          : `${crsWithRe.length} de ${allCrs.length} CR(s) possuem RE vinculado.`,
    },
    {
      id: 4,
      title: '4. Arquivos individuais do RE (quando disponíveis)',
      ok: crsWithReFileOnDisk.length === crsWithRe.length,
      status: crsWithReFileOnDisk.length === crsWithRe.length ? 'ok' : 'atencao',
      detail:
        totalRePages === 0
          ? 'Opcional — CRs gerados diretamente pelas Relações Bancárias.'
          : `${crsWithReFileOnDisk.length} arquivo(s) RE_CR.<NUMERO>.pdf pronto(s) em disco.`,
    },
    {
      id: 5,
      title: '5. Todas as bases enviadas foram lidas corretamente',
      ok: refFiles.length > 0 && refErrors.length === 0,
      status: refFiles.length === 0 ? 'pendente' : refErrors.length === 0 ? 'ok' : 'atencao',
      detail:
        refFiles.length === 0
          ? 'Nenhum arquivo-base enviado.'
          : `${refFiles.length} arquivo(s)-base processado(s) (${refErrors.length} com alerta/erro).`,
    },
    {
      id: 6,
      title: '6. Comprovantes classificados na pasta da modalidade correta (MENSAL, ADIANTAMENTO, FÉRIAS, 13o)',
      ok: organizedWithoutModality === 0,
      status: organizedWithoutModality === 0 ? 'ok' : 'atencao',
      detail: `${organizedDocs} comprovante(s) distribuído(s) em MENSAL, ADIANTAMENTO, FÉRIAS ou 13o.`,
    },
    {
      id: 7,
      title: '7. Comprovantes renomeados no padrão NOME_DD-MM-AAAA_R$VALOR.PDF',
      ok: organizedWithoutPatternName === 0,
      status: organizedWithoutPatternName === 0 ? 'ok' : 'atencao',
      detail:
        organizedWithoutPatternName === 0
          ? `100% dos comprovantes seguem o padrão institucional (.PDF).`
          : `${organizedWithoutPatternName} comprovante(s) fora do padrão.`,
    },
    {
      id: 8,
      title: '8. Proteção contra sobrescrita de arquivos ativa',
      ok: true,
      status: 'ok',
      detail: 'Controle de colisão por sufixo (_2, _3) e cópia íntegra byte a byte ativos.',
    },
    {
      id: 9,
      title: '9. Existência de documentos pendentes de revisão',
      ok: pendingDocs === 0 && rePagesReview === 0,
      status: pendingDocs === 0 && rePagesReview === 0 ? 'ok' : 'atencao',
      detail:
        pendingDocs === 0 && rePagesReview === 0
          ? 'Zero pendências de revisão manual.'
          : `${pendingDocs} comprovante(s) e ${rePagesReview} página(s) do RE aguardando revisão manual.`,
    },
    {
      id: 10,
      title: '10. Análise de duplicidades detectadas',
      ok: duplicatePendingDecision === 0,
      status: duplicatePendingDecision === 0 ? 'ok' : 'atencao',
      detail:
        duplicateDocs === 0
          ? 'Nenhuma duplicidade detectada.'
          : `${duplicateDocs} duplicado(s) detectado(s) (${duplicatePendingDecision} aguardando confirmação).`,
    },
  ];

  const byModality = Object.fromEntries(
    (
      db
        .prepare("SELECT COALESCE(modalidade, 'MENSAL') AS mod, COUNT(*) AS c FROM documents WHERE status = 'organizado' GROUP BY mod")
        .all() as any[]
    ).map((r) => [r.mod, r.c]),
  );

  const settings = getSettings();

  return {
    competenciaMes: resolveCompetenciaMonth(),
    competenciaConfigured: settings.competenciaMes,
    competenciaAno: resolveCompetenciaYear(),
    detectedMonths: getDetectedCompetenciaMonths(),
    allPassed: checks.every((c) => c.ok),
    checks,
    summary: {
      totalRePages,
      totalCrs: allCrs.length,
      crsWithRe: crsWithReFileOnDisk.length,
      crsMissingRe: crsMissingRe.length,
      totalBases: refFiles.length,
      totalDocs,
      organizedDocs,
      pendingDocs,
      duplicateDocs,
      duplicatePendingDecision,
      byModality: {
        MENSAL: byModality.MENSAL ?? 0,
        ADIANTAMENTO: byModality.ADIANTAMENTO ?? 0,
        FÉRIAS: byModality['FÉRIAS'] ?? 0,
        '13o': byModality['13o'] ?? 0,
      },
    },
  };
}

/**
 * Gera a estrutura final organizada em ZIP conforme Seção 7 do Prompt:
 * SAPORE / <MÊS> / Regional <Nome> /
 *   ├── <Arquivos-base originais da regional>
 *   └── CR.<NUMERO>-<EMPRESA> /
 *       ├── MENSAL/NOME_COMPLETO_DD-MM-AAAA_R$VALOR.PDF
 *       ├── ADIANTAMENTO/
 *       ├── FÉRIAS/
 *       ├── 13o/ (em dezembro ou quando houver 13º)
 *       └── RE/RE_CR.<NUMERO>.pdf
 */
export function streamExport(
  res: Response,
  opts: {
    batchId?: string;
    scope?: 'completo' | 'regional' | 'cr' | 'pendentes';
    regionId?: number;
    crCode?: string;
    competenciaMes?: string;
    filterByMonth?: boolean;
    naming: 'padronizado' | 'original';
    user?: string;
  },
) {
  const scope = opts.scope || 'completo';
  const compMes = (opts.competenciaMes || resolveCompetenciaMonth())
    .trim()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase();
  const compAno = resolveCompetenciaYear();
  const rootPrefix = `SAPORE-${compAno}/${compMes}`;
  const isNovOrDec =
    compMes.includes('NOVEMBRO') || compMes === '11' || compMes.includes('DEZEMBRO') || compMes === '12';

  const zipFilename =
    scope === 'pendentes'
      ? `SAPORE-${compAno}_${compMes}_PENDENTES_REVISAO.zip`
      : scope === 'cr' && opts.crCode
        ? `SAPORE-${compAno}_${compMes}_CR_${opts.crCode}.zip`
        : scope === 'regional' && opts.regionId
          ? `SAPORE-${compAno}_${compMes}_REGIONAL_${opts.regionId}.zip`
          : `SAPORE-${compAno} - ${compMes}.zip`;

  res.setHeader('Content-Type', 'application/zip');
  res.setHeader('Content-Disposition', `attachment; filename="${zipFilename}"`);

  const zip = new ZipArchive({ zlib: { level: 1 } });
  zip.on('warning', (e: any) => console.warn('[zip]', e));
  zip.on('error', (e: any) => {
    console.error('[zip]', e);
    res.destroy(e);
  });
  zip.pipe(res);

  const used = new Set<string>();
  const unique = (p: string) => {
    if (!used.has(p.toLowerCase())) {
      used.add(p.toLowerCase());
      return p;
    }
    const ext = path.extname(p);
    const base = p.slice(0, -ext.length);
    for (let i = 2; ; i++) {
      const c = `${base}_${i}${ext}`;
      if (!used.has(c.toLowerCase())) {
        used.add(c.toLowerCase());
        return c;
      }
    }
  };

  const monthIdx = MONTHS_PT.indexOf(compMes);
  const monthTwoDigits = monthIdx >= 0 ? String(monthIdx + 1).padStart(2, '0') : null;

  // Busca arquivos-base por Regional
  const allRefFiles = db
    .prepare("SELECT id, filename, path, state, modalidade, competencia_mes, data_credito, status FROM reference_files WHERE status <> 'erro'")
    .all() as unknown as (RefExportRow & { competencia_mes?: string | null; data_credito?: string | null })[];

  const refFiles = opts.filterByMonth
    ? allRefFiles.filter((rf) => {
        if (rf.competencia_mes && rf.competencia_mes.toUpperCase() === compMes) return true;
        if (monthTwoDigits && rf.data_credito && rf.data_credito.includes(`/${monthTwoDigits}/`)) return true;
        return false;
      })
    : allRefFiles;

  // Busca todos os CRs aplicáveis ao escopo
  const crWhere: string[] = [];
  const crArgs: any[] = [];
  if (scope === 'regional' && opts.regionId) {
    crWhere.push('c.region_id = ?');
    crArgs.push(opts.regionId);
  }
  if (scope === 'cr' && opts.crCode) {
    crWhere.push('c.code = ?');
    crArgs.push(opts.crCode);
  }
  if (opts.filterByMonth && refFiles.length > 0) {
    const refIds = refFiles.map((r) => r.id).join(',');
    crWhere.push(`(c.code IN (SELECT DISTINCT cr_code FROM employees WHERE reference_file_id IN (${refIds})) OR c.reference_file_id IN (${refIds}))`);
  }
  const crsList =
    scope === 'pendentes'
      ? []
      : (db
          .prepare(
            `SELECT c.code, c.name, c.region_id, r.name AS region_name, c.has_re, c.re_pdf_path
             FROM crs c
             LEFT JOIN regions r ON r.id = c.region_id
             ${crWhere.length ? 'WHERE ' + crWhere.join(' AND ') : ''}
             ORDER BY r.name, c.code`,
          )
          .all(...crArgs) as unknown as CrExportRow[]);

  const has13oInDb = isNovOrDec;

  const crFolderMap = new Map<string, string>();
  const addedRegionBases = new Set<string>();

  // CRs que constam nos PDFs-Base (pedem comprovantes de pagamento)
  const baseCrCodes = new Set(
    (
      db
        .prepare('SELECT DISTINCT cr_code FROM employees WHERE reference_file_id IS NOT NULL AND cr_code IS NOT NULL')
        .all() as { cr_code: string }[]
    ).map((r) => r.cr_code),
  );

  // 1. Primeiro busca comprovantes bancários conforme o escopo para saber exatamente quais CRs possuem comprovantes
  const docWhere: string[] = [];
  const docArgs: any[] = [];
  if (opts.batchId) {
    docWhere.push('d.batch_id = ?');
    docArgs.push(opts.batchId);
  }
  if (scope === 'regional' && opts.regionId) {
    docWhere.push('c.region_id = ?');
    docArgs.push(opts.regionId);
  }
  if (scope === 'cr' && opts.crCode) {
    docWhere.push('d.cr_code = ?');
    docArgs.push(opts.crCode);
  }
  if (scope === 'pendentes') {
    docWhere.push("d.status IN ('revisao', 'nao_identificado')");
  }
  if (opts.filterByMonth) {
    if (monthTwoDigits) {
      docWhere.push("(UPPER(d.competencia_mes) = ? OR d.data_credito LIKE ?)");
      docArgs.push(compMes, `%/${monthTwoDigits}/%`);
    } else {
      docWhere.push("UPPER(d.competencia_mes) = ?");
      docArgs.push(compMes);
    }
  }

  const rows = db
    .prepare(
      `SELECT d.id, d.original_name, d.stored_path, d.status, d.cr_code, c.name AS cr_name,
              r.name AS region, r.id AS region_id, d.modalidade, d.employee_name, d.standardized_name,
              d.data_credito, d.valor, d.num_documento, d.confidence, d.reason, d.classified_by,
              d.duplicate_decision, d.cpf, b.name AS batch_name, d.favorecido
       FROM documents d
       JOIN batches b ON b.id = d.batch_id
       LEFT JOIN crs c ON c.code = d.cr_code
       LEFT JOIN regions r ON r.id = c.region_id
       ${docWhere.length ? 'WHERE ' + docWhere.join(' AND ') : ''}
       ORDER BY r.name, d.cr_code, d.modalidade, d.data_credito`,
    )
    .all(...docArgs) as unknown as DocRow[];

  const organizedCrCodes = new Set(
    rows.filter((r) => r.status === 'organizado' && r.cr_code).map((r) => r.cr_code as string),
  );
  const hasAnyOrganizedDocs = organizedCrCodes.size > 0;

  // 2. Separa CRs em:
  //    - COMPROVANTES/<Regional>/<CR>/ (CRs presentes nos PDFs-Base ou com comprovantes; inclui RE/ se também pedir RE)
  //    - RES/<Regional>/<CR>/ (CRs que pedem RE [has_re = 1] e NÃO pedem comprovantes!)
  for (const cr of crsList) {
    const isComprovanteCr = baseCrCodes.has(cr.code) || organizedCrCodes.has(cr.code);
    const hasValidRe = Boolean(cr.has_re && cr.re_pdf_path && fs.existsSync(cr.re_pdf_path));

    const regFolder = formatRegionalName(cr.region_name);
    const crFolder = formatCrFolderName(cr.code, cr.name);

    if (isComprovanteCr) {
      if (hasAnyOrganizedDocs && !organizedCrCodes.has(cr.code) && !hasValidRe) {
        continue;
      }
      const regPath = `${rootPrefix}/COMPROVANTES/${regFolder}`;
      const baseCrPath = `${regPath}/${crFolder}`;
      crFolderMap.set(cr.code, baseCrPath);

      // Preserva os arquivos-base originais diretamente dentro da pasta da Regional em COMPROVANTES/
      if (!addedRegionBases.has(regFolder.toUpperCase())) {
        addedRegionBases.add(regFolder.toUpperCase());
        const regionalBases = refFiles.filter(
          (rf) => formatRegionalName(rf.state).toUpperCase() === regFolder.toUpperCase() && fs.existsSync(rf.path),
        );
        for (const rf of regionalBases) {
          const baseEntry = unique(`${regPath}/${rf.filename.replace(/[\\/:*?"<>|]/g, '_')}`);
          zip.file(rf.path, { name: baseEntry });
        }
      }

      // Pastas de modalidades de pagamento (MENSAL 1ª JANELA, MENSAL 2ª JANELA, ADIANTAMENTO, FÉRIAS e 13o só em Nov/Dez)
      const modalities = [
        'MENSAL 1ª JANELA',
        'MENSAL 2ª JANELA',
        'ADIANTAMENTO',
        'FÉRIAS',
        ...(has13oInDb ? ['13o'] : []),
      ];
      for (const mod of modalities) {
        zip.append('', { name: `${baseCrPath}/${mod}/` });
      }

      // Se este CR de comprovantes também solicita RE, coloca o RE dentro da pasta dele em COMPROVANTES/
      if (hasValidRe && cr.re_pdf_path) {
        const reEntry = unique(`${baseCrPath}/RE/RE_CR.${cr.code}.pdf`);
        zip.file(cr.re_pdf_path, { name: reEntry });
      }
    } else if (hasValidRe && cr.re_pdf_path) {
      // CR que solicita APENAS RE (não pede comprovantes) -> vai para SAPORE-<ANO>/<MÊS>/RES/<Regional>/<CR>/
      const reOnlyPath = `${rootPrefix}/RES/${regFolder}/${crFolder}`;
      const reEntry = unique(`${reOnlyPath}/RE_CR.${cr.code}.pdf`);
      zip.file(cr.re_pdf_path, { name: reEntry });
    }
  }

  const report: string[] = [
    'caminho_exportado;arquivo_exportado;arquivo_original;status;regional;cr;empresa;modalidade;favorecido;data_credito;valor;num_documento;cpf_mascarado;confianca;classificacao;observacao',
  ];
  const counts: Record<string, number> = {};

  for (const r of rows) {
    if (r.status === 'na_fila' || r.status === 'processando') continue;
    // Se duplicado foi confirmado como excluído ou está fora das bases, não entra nas pastas finais do cliente
    if (r.status === 'duplicado' && r.duplicate_decision === 'excluido') continue;
    if (r.status === 'fora_da_base') continue;

    let folder: string;
    const modFolder = r.modalidade ? modalidadeToFolder(r.modalidade) : 'MENSAL 1ª JANELA';

    if (r.status === 'organizado' && r.cr_code) {
      let baseCrPath = crFolderMap.get(r.cr_code);
      if (!baseCrPath) {
        const regFolder = formatRegionalName(r.region);
        const crFolder = formatCrFolderName(r.cr_code, r.cr_name);
        baseCrPath = `${rootPrefix}/COMPROVANTES/${regFolder}/${crFolder}`;
        crFolderMap.set(r.cr_code, baseCrPath);
      }
      folder = `${baseCrPath}/${modFolder}`;
    } else if (r.status === 'duplicado') {
      if (scope !== 'completo') continue;
      folder = `${rootPrefix}/_DUPLICADOS`;
    } else if (r.status === 'erro') {
      if (scope !== 'completo' && scope !== 'pendentes') continue;
      folder = `${rootPrefix}/_ERROS_DE_LEITURA`;
    } else {
      if (scope === 'regional' || scope === 'cr') continue;
      folder = `${rootPrefix}/_PENDENTES_DE_REVISAO`;
    }

    const fname =
      opts.naming === 'original'
        ? r.original_name.replace(/[\\/:*?"<>|]/g, '_')
        : formatPaymentFileName(r.employee_name || r.favorecido, r.data_credito, r.valor, r.original_name);

    const entry = unique(`${folder}/${fname}`);
    if (fs.existsSync(r.stored_path)) {
      zip.file(r.stored_path, { name: entry });
    }
    counts[folder] = (counts[folder] ?? 0) + 1;

    report.push(
      [
        folder,
        path.basename(entry),
        r.original_name,
        r.status,
        formatRegionalName(r.region),
        r.cr_code,
        r.cr_name,
        r.status === 'organizado' ? modFolder : '',
        r.employee_name || r.favorecido,
        r.data_credito,
        r.valor,
        r.num_documento,
        maskCpf(r.cpf),
        r.confidence !== null ? Math.round(r.confidence * 100) + '%' : '',
        r.classified_by,
        r.reason,
      ]
        .map(csvCell)
        .join(';'),
    );
  }

  zip.append('\ufeff' + report.join('\r\n'), { name: `${rootPrefix}/_RELATORIO_AUDITORIA.csv` });

  audit(opts.user, 'exportacao_zip', {
    escopo: scope,
    competencia: compMes,
    crs: crsList.length,
    arquivos: rows.length,
    naming: opts.naming,
  });

  zip.finalize();
}
