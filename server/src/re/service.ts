import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { PDFDocument } from 'pdf-lib';
import { paths } from '../config.js';
import { db, tx, audit } from '../db.js';
import { extractPdfText, type Line } from '../pdf/extract.js';
import {
  BR_STATES,
  formatRegionalName,
  normalizeName,
  onlyDigits,
  prettyState,
} from '../util/text.js';

export type ReWorker = {
  name: string;
  matricula: string | null;
  cpf: string;
};

type ParsedRePage = {
  pageNumber: number;
  endPage: number;
  pagesList: number[];
  explicitCrCode: string | null;
  explicitCrName: string | null;
  regionName: string | null;
  uf: string | null;
  estabelecimentoCnpj: string | null;
  tomadorCnpj: string | null;
  competenciaApuracao: string | null;
  hasTotalTomador: boolean;
  hasTotalEstabelecimento: boolean;
  workers: ReWorker[];
};

const statesByLength = [...BR_STATES].sort((a, b) => b.name.length - a.name.length);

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

export function ensureCanonicalRegion(rawName: string, source = 're'): { id: number; name: string } {
  const formatted = formatRegionalName(rawName);
  const existing = db
    .prepare('SELECT id, name FROM regions WHERE UPPER(name) = UPPER(?)')
    .get(formatted) as { id: number; name: string } | undefined;
  if (existing) return existing;
  const shortNorm = normalizeName(rawName).replace(/^REGIONAL\s+/i, '').trim();
  const byShort = db
    .prepare('SELECT id, name FROM regions WHERE UPPER(name) = UPPER(?)')
    .get(shortNorm) as { id: number; name: string } | undefined;
  if (byShort) {
    db.prepare('UPDATE regions SET name = ? WHERE id = ?').run(formatted, byShort.id);
    return { id: byShort.id, name: formatted };
  }
  const id = Number(
    db.prepare('INSERT INTO regions(name, source) VALUES(?, ?)').run(formatted, source).lastInsertRowid,
  );
  return { id, name: formatted };
}

function detectRegionFromContext(
  textLines: string[],
  relativePath?: string | null,
  filename?: string | null,
  defaultRegion?: string | null,
): { regionName: string | null; uf: string | null } {
  if (relativePath) {
    const mReg = relativePath.match(/Regional\s+([^\/\\]+)/i);
    if (mReg) {
      const regName = formatRegionalName(mReg[1]);
      const st = statesByLength.find((s) => normalizeName(mReg[1]).includes(s.name) || normalizeName(mReg[1]) === s.uf);
      return { regionName: regName, uf: st?.uf ?? null };
    }
  }
  if (filename) {
    const normFile = normalizeName(filename.replace(/[_\-.]+/g, ' '));
    for (const st of statesByLength) {
      if (new RegExp(`(^| )${st.name}( |$)`).test(normFile)) {
        return { regionName: formatRegionalName(prettyState(st.name)), uf: st.uf };
      }
    }
  }
  const joined = normalizeName(textLines.slice(0, 25).join(' '));
  const mText = joined.match(/(?:REGIONAL|ESTADO|FILIAL)\s+([A-Z]{2,25})/);
  if (mText) {
    for (const st of statesByLength) {
      if (mText[1].startsWith(st.name) || mText[1] === st.uf) {
        return { regionName: formatRegionalName(prettyState(st.name)), uf: st.uf };
      }
    }
  }
  if (defaultRegion && defaultRegion.trim()) {
    const st = statesByLength.find(
      (s) => normalizeName(defaultRegion).includes(s.name) || normalizeName(defaultRegion) === s.uf,
    );
    return { regionName: formatRegionalName(defaultRegion), uf: st?.uf ?? null };
  }
  return { regionName: null, uf: null };
}

function extractCrFromPathOrFilename(relativePath?: string | null, filename?: string | null): { code: string | null; name: string | null } {
  const candidates = [relativePath ?? '', filename ?? ''];
  for (const src of candidates) {
    if (!src) continue;
    const folderMatch = src.match(/CR[._\-\s]*(\d{5,10})(?:\s*[-–_]\s*([^\/\\]+?))?(?:[\/\\]|$|\.pdf)/i);
    if (folderMatch) {
      const code = folderMatch[1].trim();
      let rawName = (folderMatch[2] ?? '').trim();
      if (/^RE$/i.test(rawName) || /\.pdf$/i.test(rawName)) rawName = '';
      return { code, name: rawName ? rawName.replace(/_/g, ' ').trim().toUpperCase() : null };
    }
    const reMatch = src.match(/RE[_\-\s]*CR[._\-\s]*(\d{5,10})/i);
    if (reMatch) {
      return { code: reMatch[1].trim(), name: null };
    }
  }
  return { code: null, name: null };
}

function isPureWorkerNameFragment(line: string): boolean {
  if (!line) return false;
  const clean = line.trim();
  if (clean.length < 2 || clean.length > 55) return false;
  if (/\d/.test(clean)) return false;
  if (
    /^(Detalhe|Empregador|Vencimento|N[uú]mero|Rela[cç][aã]o|Estabelecimento|Base|Comp\.|Nome Trabalhador|Apura[cç][aã]o|Total|Todos os valores)/i.test(
      clean,
    )
  ) {
    return false;
  }
  return /^[A-ZÀ-Ÿ][A-ZÀ-Ÿ'\s.\-]*$/i.test(clean);
}

function parseSingleRePage(
  pageNumber: number,
  pageLines: Line[],
  relativePath?: string | null,
  filename?: string | null,
  defaultRegion?: string | null,
): ParsedRePage {
  const rawTexts = pageLines.map((l) => l.text.replace(/\s+/g, ' ').trim());
  const pathCr = extractCrFromPathOrFilename(relativePath, filename);
  let explicitCrCode: string | null = pathCr.code;
  let explicitCrName: string | null = pathCr.name;
  let estabelecimentoCnpj: string | null = null;
  let tomadorCnpj: string | null = null;
  let competenciaApuracao: string | null = null;
  let hasTotalTomador = false;
  let hasTotalEstabelecimento = false;
  const workers: ReWorker[] = [];
  const seenCpfs = new Set<string>();

  for (let i = 0; i < rawTexts.length; i++) {
    const t = rawTexts[i];
    if (/Total do Tomador/i.test(t)) {
      hasTotalTomador = true;
    }
    if (/Total do Estabelecimento/i.test(t)) {
      hasTotalEstabelecimento = true;
    }

    if (!explicitCrCode) {
      const mCr =
        t.match(/(?:C\.\s?R\.|CR|CENTRO DE RESULTADO)\s*[:.\-–]?\s*(\d{5,10})(?:\s*[-–:]\s*([A-Z0-9À-Ÿ\s.&\/]+))?/i);
      if (mCr) {
        explicitCrCode = mCr[1].trim();
        if (mCr[2] && !explicitCrName) {
          explicitCrName = mCr[2].trim().toUpperCase();
        }
      }
    }

    const mEstab = t.match(/Estabelecimento:\s*(\d{2}\.\d{3}\.\d{3}\/\d{4}-\d{2})/i);
    if (mEstab && !estabelecimentoCnpj) estabelecimentoCnpj = mEstab[1];

    const mTom = t.match(/Tomador:\s*(\d{2}\.\d{3}\.\d{3}\/\d{4}-\d{2}|N[aã]o se aplica)/i);
    if (mTom && !tomadorCnpj) tomadorCnpj = mTom[1];

    const mComp = t.match(/Comp\.?\s*Apura[cç][aã]o:\s*(\d{2}\/\d{4})/i);
    if (mComp && !competenciaApuracao) competenciaApuracao = mComp[1];

    // Extração de trabalhadores na página do RE (FGTS Digital):
    // Caso 1 (linha única): "10/2026 REJANE FERREIRA DA SILVA SANTOS 99050481 317.062.768-69 101..."
    // Caso 2 (nome quebrado em 2 linhas):
    //   Linha i-1: "WAGNER DOS SANTOS MACHADO"
    //   Linha i  : "10/2026 99220682 097.467.357-99 101..."
    //   Linha i+1: "JUNIOR"
    const cpfMatch = t.match(/(?<![\d\/.])(\d{3}\.\d{3}\.\d{3}-\d{2})(?![\d\/.])/);
    if (cpfMatch) {
      const cpfDigits = onlyDigits(cpfMatch[1]);
      if (cpfDigits.length === 11 && !seenCpfs.has(cpfDigits)) {
        const beforeCpfRaw = t.slice(0, cpfMatch.index).trim();
        // Remove prefixos de competência "10/2026 " ou "10/2026 09/2026 "
        const compMatch = beforeCpfRaw.match(/^(\d{2}\/\d{4})(?:\s+\d{2}\/\d{4})?\s*(.*)$/);
        if (compMatch && !competenciaApuracao) {
          competenciaApuracao = compMatch[1];
        }
        const beforeCpf = (compMatch ? compMatch[2] : beforeCpfRaw).trim();

        // Verifica se tem Nome + Matrícula na mesma linha (mesmo colado ex: "MORAIS9100990")
        const singleLineMatch = beforeCpf.match(/^([A-ZÀ-Ÿ][A-ZÀ-Ÿ'\s.\-]+?)\s*(\d{4,11})$/i);
        if (singleLineMatch) {
          const name = singleLineMatch[1].replace(/\s+/g, ' ').trim().toUpperCase();
          const matricula = singleLineMatch[2].trim();
          if (name.length >= 3 && !/ESTABELECIMENTO|TOMADOR|IDENTIFICADOR|RUBRICA/i.test(name)) {
            seenCpfs.add(cpfDigits);
            workers.push({ name, matricula, cpf: cpfDigits });
          }
        } else if (/^\d{4,11}$/.test(beforeCpf)) {
          // O nome quebrou na linha anterior (i - 1) e possivelmente continua na linha seguinte (i + 1)
          const matricula = beforeCpf;
          const prevLine = i > 0 ? rawTexts[i - 1] : '';
          const nextLine = i + 1 < rawTexts.length ? rawTexts[i + 1] : '';
          const parts: string[] = [];
          if (isPureWorkerNameFragment(prevLine)) parts.push(prevLine.trim());
          if (isPureWorkerNameFragment(nextLine)) parts.push(nextLine.trim());
          const fullName = parts.join(' ').replace(/\s+/g, ' ').trim().toUpperCase();
          if (fullName.length >= 3) {
            seenCpfs.add(cpfDigits);
            workers.push({ name: fullName, matricula, cpf: cpfDigits });
          } else {
            seenCpfs.add(cpfDigits);
            workers.push({ name: `CPF ${cpfMatch[1]}`, matricula, cpf: cpfDigits });
          }
        } else {
          const nameOnly = beforeCpf.replace(/[\d\/]+/g, '').replace(/\s+/g, ' ').trim().toUpperCase();
          if (nameOnly.split(' ').length >= 2 && !/ESTABELECIMENTO|TOMADOR|IDENTIFICADOR|RUBRICA/i.test(nameOnly)) {
            seenCpfs.add(cpfDigits);
            workers.push({ name: nameOnly, matricula: null, cpf: cpfDigits });
          }
        }
      }
    }
  }

  const { regionName, uf } = detectRegionFromContext(rawTexts, relativePath, filename, defaultRegion);

  return {
    pageNumber,
    endPage: pageNumber,
    pagesList: [pageNumber],
    explicitCrCode,
    explicitCrName,
    regionName,
    uf,
    estabelecimentoCnpj,
    tomadorCnpj,
    competenciaApuracao,
    hasTotalTomador,
    hasTotalEstabelecimento,
    workers,
  };
}

/**
 * Retorna o conjunto de CRs que PRECISAM receber RE nesta competência:
 * - Regra oficial SAPORE (3 arquivos interligados: RE + Dados Colab + Matriz):
 *   Na Planilha Mestre (Matriz de Auditoria), a coluna `ENCARGOS` define quem precisa de RE (`SIM` = precisa de RE, `NÃO` = não precisa).
 * - Caso a Matriz ainda não tenha sido enviada, usa como fallback os CRs dos PDFs-Base enviados.
 */
function getActiveCompetenceCrMap(): Map<string, { code: string; name: string | null; regionName: string | null }> {
  const matrizCount = (db.prepare('SELECT COUNT(*) AS c FROM matriz_crs').get() as { c: number }).c;
  const map = new Map<string, { code: string; name: string | null; regionName: string | null }>();

  if (matrizCount > 0) {
    // Fonte oficial de quem pede RE: coluna ENCARGOS = SIM na Matriz de Auditoria
    const matrizRows = db
      .prepare(
        `SELECT cr_code AS code, nome_cr AS name, regional AS region_name
         FROM matriz_crs
         WHERE UPPER(TRIM(COALESCE(encargos, ''))) LIKE 'SIM%'`,
      )
      .all() as { code: string; name: string | null; region_name: string | null }[];

    for (const r of matrizRows) {
      const reg = r.region_name ? formatRegionalName(r.region_name) : null;
      map.set(r.code, { code: r.code, name: r.name, regionName: reg });
      const stripped = r.code.replace(/^0+/, '');
      if (stripped) map.set(stripped, { code: r.code, name: r.name, regionName: reg });
    }
    return map;
  }

  // Fallback caso o usuário ainda não tenha subido a Matriz
  const rows = db
    .prepare(
      `SELECT DISTINCT c.code, c.name, r.name AS region_name
       FROM crs c
       LEFT JOIN regions r ON r.id = c.region_id
       WHERE c.source IN ('arquivo-base', 'manual')
          OR c.code IN (SELECT DISTINCT cr_code FROM employees WHERE reference_file_id IS NOT NULL AND cr_code IS NOT NULL)`,
    )
    .all() as { code: string; name: string | null; region_name: string | null }[];

  for (const r of rows) {
    map.set(r.code, { code: r.code, name: r.name, regionName: r.region_name });
    const stripped = r.code.replace(/^0+/, '');
    if (stripped) map.set(stripped, { code: r.code, name: r.name, regionName: r.region_name });
  }
  return map;
}

/**
 * Cruza os trabalhadores de uma página/unidade do RE contra os funcionários dos Arquivos-Base enviados
 * (pelo CPF, pelo Nome do Funcionário — inclusive prefixo de 30 caracteres — e pela Matrícula),
 * usando também a planilha `Dados Colab` (se carregada) para evitar falsos positivos de funcionários transferidos.
 */
function matchReWorkersAgainstActiveBases(
  workers: ReWorker[],
  estabelecimentoCnpj: string | null,
  tomadorCnpj: string | null,
  activeCrMap: Map<string, { code: string; name: string | null; regionName: string | null }>,
): {
  crCode: string;
  crName: string | null;
  regionName: string | null;
  matchedWorkers: number;
} | null {
  if (activeCrMap.size === 0) return null;

  if (workers.length > 0) {
    const votes = new Map<string, { count: number; crName: string | null; regionName: string | null }>();

    const empByCpf = db.prepare(`
      SELECT DISTINCT e.cr_code, c.name AS cr_name, r.name AS region_name
      FROM employees e
      LEFT JOIN crs c ON c.code = e.cr_code
      LEFT JOIN regions r ON r.id = c.region_id
      WHERE e.cpf = ?
    `);
    const empByMat = db.prepare(`
      SELECT DISTINCT e.cr_code, c.name AS cr_name, r.name AS region_name
      FROM employees e
      LEFT JOIN crs c ON c.code = e.cr_code
      LEFT JOIN regions r ON r.id = c.region_id
      WHERE e.matricula = ?
    `);
    const empByNameExact = db.prepare(`
      SELECT DISTINCT e.cr_code, c.name AS cr_name, r.name AS region_name
      FROM employees e
      LEFT JOIN crs c ON c.code = e.cr_code
      LEFT JOIN regions r ON r.id = c.region_id
      WHERE e.name_norm = ?
    `);
    const empByNamePrefix = db.prepare(`
      SELECT DISTINCT e.cr_code, c.name AS cr_name, r.name AS region_name
      FROM employees e
      LEFT JOIN crs c ON c.code = e.cr_code
      LEFT JOIN regions r ON r.id = c.region_id
      WHERE e.name_truncated = 1 AND e.name_norm = ?
    `);

    const colabByCpf = db.prepare(`
      SELECT DISTINCT cr_code, cr_name, regional AS region_name
      FROM colab_registry
      WHERE cpf = ?
    `);
    const colabByName = db.prepare(`
      SELECT DISTINCT cr_code, cr_name, regional AS region_name
      FROM colab_registry
      WHERE name_norm = ?
    `);
    const colabByMat = db.prepare(`
      SELECT DISTINCT cr_code, cr_name, regional AS region_name
      FROM colab_registry
      WHERE matricula = ?
    `);

    for (const w of workers) {
      let rows: { cr_code: string; cr_name: string | null; region_name: string | null }[] = [];
      // 1º: Procura na planilha de colaboradores (Dados Colab) para fazer a ponte RE -> Colaborador -> CR -> Matriz (ENCARGOS = SIM)
      if (w.cpf) {
        rows = colabByCpf.all(w.cpf) as any[];
        if (rows.length === 0) rows = empByCpf.all(w.cpf) as any[];
      }
      if (rows.length === 0 && w.name && !w.name.startsWith('CPF ')) {
        const wNorm = normalizeName(w.name);
        if (wNorm.length >= 5) {
          rows = colabByName.all(wNorm) as any[];
          if (rows.length === 0) rows = empByNameExact.all(wNorm) as any[];
          if (rows.length === 0 && wNorm.length >= 28) {
            rows = empByNamePrefix.all(wNorm.slice(0, 30).trim()) as any[];
          }
        }
      }
      if (rows.length === 0 && w.matricula) {
        rows = colabByMat.all(w.matricula) as any[];
        if (rows.length === 0) rows = empByMat.all(w.matricula) as any[];
      }

      for (const r of rows) {
        const activeInfo = activeCrMap.get(r.cr_code) || activeCrMap.get(r.cr_code.replace(/^0+/, ''));
        if (!activeInfo) continue;
        const canonicalCode = activeInfo.code;
        const cur = votes.get(canonicalCode) ?? {
          count: 0,
          crName: activeInfo.name || r.cr_name,
          regionName: activeInfo.regionName || r.region_name,
        };
        cur.count += 1;
        if (!cur.crName && r.cr_name) cur.crName = r.cr_name;
        if (!cur.regionName && r.region_name) cur.regionName = r.region_name;
        votes.set(canonicalCode, cur);
      }
    }

    if (votes.size > 0) {
      const sorted = [...votes.entries()].sort((a, b) => b[1].count - a[1].count);
      const [topCode, topInfo] = sorted[0];
      const secondCount = sorted.length > 1 ? sorted[1][1].count : 0;
      const ratio = topInfo.count / workers.length;

      // Para evitar falso positivo de 1 colaborador transferido em uma página grande de outro CR não enviado:
      // Aceita quando:
      // - Pelo menos 35% dos colaboradores da página do RE pertencem a este CR, OU
      // - Pelo menos 3 colaboradores da página pertencem a este CR (e representam >= 25% da página), OU
      // - A página tem até 2 colaboradores e pelo menos 1 bateu com o CR
      const isReliableMatch =
        ratio >= 0.35 ||
        (topInfo.count >= 3 && ratio >= 0.25) ||
        (workers.length <= 2 && topInfo.count >= 1);

      if (isReliableMatch && (secondCount === 0 || topInfo.count >= secondCount * 1.5)) {
        return {
          crCode: topCode,
          crName: topInfo.crName,
          regionName: topInfo.regionName,
          matchedWorkers: topInfo.count,
        };
      }
    }
  }

  // Fallback por CNPJ de Estabelecimento + Tomador (quando já vinculado a um CR ativo)
  if (estabelecimentoCnpj && tomadorCnpj && /\d{2}\.\d{3}/.test(tomadorCnpj)) {
    const existingCr = db
      .prepare(
        `SELECT c.code, c.name, r.name AS region_name
         FROM crs c
         LEFT JOIN regions r ON r.id = c.region_id
         WHERE c.estabelecimento_cnpj = ? AND c.tomador_cnpj = ?`,
      )
      .all(estabelecimentoCnpj, tomadorCnpj) as { code: string; name: string | null; region_name: string | null }[];
    if (existingCr.length === 1 && activeCrMap.has(existingCr[0].code)) {
      return {
        crCode: existingCr[0].code,
        crName: existingCr[0].name,
        regionName: existingCr[0].region_name,
        matchedWorkers: 0,
      };
    }
  }

  return null;
}

/**
 * Gera um único arquivo PDF `RE_CR.<crCode>.pdf` contendo todas as páginas do RE que pertencem àquele CR
 * (seja uma única página ou múltiplas páginas combinadas).
 */
async function buildMergedRePdfForCr(
  crCode: string,
  reFileId: number,
  srcPdf: PDFDocument,
  pageNumbers: number[],
): Promise<{ storedPdfPath: string; outFilename: string }> {
  const uniqueSortedPages = [...new Set(pageNumbers)].sort((a, b) => a - b);
  const singlePdf = await PDFDocument.create();
  const totalPages = srcPdf.getPageCount();
  const validIndices = uniqueSortedPages
    .filter((p) => p >= 1 && p <= totalPages)
    .map((p) => p - 1);

  const copiedPages = await singlePdf.copyPages(srcPdf, validIndices);
  for (const cp of copiedPages) singlePdf.addPage(cp);
  const singleBytes = await singlePdf.save();

  const outFilename = `RE_CR.${crCode}.pdf`;
  const pageTag =
    uniqueSortedPages.length === 1
      ? `p${uniqueSortedPages[0]}`
      : `p${uniqueSortedPages[0]}-${uniqueSortedPages[uniqueSortedPages.length - 1]}`;
  const storedPdfName = `RE_CR.${crCode}_f${reFileId}_${pageTag}.pdf`;
  const storedPdfPath = path.join(paths.re, storedPdfName);
  await fsp.writeFile(storedPdfPath, singleBytes);

  return { storedPdfPath, outFilename };
}

/**
 * Processa um arquivo PDF de RE (ex: `67945071_01261106711692953_RE_10.pdf` com 1.391 páginas):
 * 1. Extrai todos os trabalhadores (incluindo nomes quebrados em múltiplas linhas).
 * 2. Agrupa páginas consecutivas da mesma unidade (Estabelecimento + Tomador) em um único bloco.
 * 3. Vincula e gera o PDF `RE_CR.<NUMERO>.pdf` (mesclando todas as páginas daquele CR em um único PDF)
 *    APENAS para os CRs que constam nos Arquivos-Base enviados (os que solicitam comprovantes).
 *    Os demais CRs do RE que não foram enviados nos Arquivos-Base são marcados como `ignorado`.
 */
export async function processRePdfFile(
  filePath: string,
  opts: {
    originalFilename?: string;
    relativePath?: string | null;
    defaultRegion?: string | null;
    competenciaMes?: string | null;
    user?: string;
  } = {},
) {
  const filename = opts.originalFilename || path.basename(filePath);
  const buf = await fsp.readFile(filePath);
  const sha256 = crypto.createHash('sha256').update(buf).digest('hex');
  const size = buf.length;

  const reFileId = Number(
    db
      .prepare(
        `INSERT INTO re_files(filename, path, sha256, size, default_region, competencia_mes, status)
         VALUES(?, ?, ?, ?, ?, ?, 'processando')`,
      )
      .run(filename, filePath, sha256, size, opts.defaultRegion || null, opts.competenciaMes || null).lastInsertRowid,
  );

  try {
    const extracted = await extractPdfText(new Uint8Array(buf), { ocr: true, ocrMaxPages: 25 });
    const srcPdf = await PDFDocument.load(buf, { ignoreEncryption: true });
    const totalPages = srcPdf.getPageCount();

    const linesByPage = new Map<number, Line[]>();
    for (let p = 1; p <= totalPages; p++) linesByPage.set(p, []);
    for (const l of extracted.lines) {
      const arr = linesByPage.get(l.page);
      if (arr) arr.push(l);
    }

    // 1. Analisa cada página individualmente
    const rawPages: ParsedRePage[] = [];
    let detectedCompMes: string | null = opts.competenciaMes || null;
    for (let p = 1; p <= totalPages; p++) {
      const parsedPage = parseSingleRePage(p, linesByPage.get(p) ?? [], opts.relativePath, filename, opts.defaultRegion);
      if (!detectedCompMes && parsedPage.competenciaApuracao) {
        const mm = parsedPage.competenciaApuracao.slice(0, 2);
        if (MONTHS_BY_NUM[mm]) detectedCompMes = MONTHS_BY_NUM[mm];
      }
      rawPages.push(parsedPage);
    }

    // 2. Agrupa páginas consecutivas que pertencem à mesma unidade do RE:
    // - Mesmo CR explícito, OU
    // - Mesmo Estabelecimento + mesmo Tomador (quando Tomador é CNPJ), OU
    // - Página anterior sem Total do Estabelecimento / Total do Tomador seguida de mesmo Estabelecimento, OU
    // - Página de estouro sem trabalhadores (ex: página que só contém "Total FGTS" da unidade anterior)
    const groupedUnits: ParsedRePage[] = [];
    for (const pg of rawPages) {
      const prev = groupedUnits[groupedUnits.length - 1];
      const sameExplicitCr =
        prev && prev.explicitCrCode && pg.explicitCrCode && prev.explicitCrCode === pg.explicitCrCode;
      const sameEstabAndTomadorCnpj =
        prev &&
        prev.estabelecimentoCnpj &&
        pg.estabelecimentoCnpj === prev.estabelecimentoCnpj &&
        prev.tomadorCnpj &&
        pg.tomadorCnpj === prev.tomadorCnpj &&
        /\d{2}\.\d{3}/.test(prev.tomadorCnpj);
      const sameEstabContinuation =
        prev &&
        (!prev.hasTotalTomador || !prev.hasTotalEstabelecimento || pg.workers.length === 0) &&
        prev.estabelecimentoCnpj &&
        pg.estabelecimentoCnpj === prev.estabelecimentoCnpj &&
        prev.tomadorCnpj === pg.tomadorCnpj;

      if (sameExplicitCr || sameEstabAndTomadorCnpj || sameEstabContinuation) {
        prev.endPage = pg.pageNumber;
        prev.pagesList.push(pg.pageNumber);
        prev.hasTotalTomador = prev.hasTotalTomador || pg.hasTotalTomador;
        prev.hasTotalEstabelecimento = prev.hasTotalEstabelecimento || pg.hasTotalEstabelecimento;
        if (!prev.explicitCrName && pg.explicitCrName) prev.explicitCrName = pg.explicitCrName;
        if (!prev.regionName && pg.regionName) prev.regionName = pg.regionName;
        const existingCpfs = new Set(prev.workers.map((w) => w.cpf));
        for (const w of pg.workers) {
          if (!existingCpfs.has(w.cpf)) {
            existingCpfs.add(w.cpf);
            prev.workers.push(w);
          }
        }
      } else {
        groupedUnits.push({ ...pg, pagesList: [...pg.pagesList] });
      }
    }

    // 3. Registra as unidades do RE no banco
    tx(() => {
      const insPage = db.prepare(
        `INSERT INTO re_pages(
          re_file_id, original_filename, page_number, end_page, pages_list_json,
          cr_code, cr_name, region_name, uf,
          estabelecimento_cnpj, tomador_cnpj, competencia_apuracao, workers_count, workers_json,
          stored_pdf_path, output_filename, status, reason, classified_by
        ) VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      );

      for (const unit of groupedUnits) {
        const finalRegion = unit.regionName
          ? formatRegionalName(unit.regionName)
          : opts.defaultRegion
            ? formatRegionalName(opts.defaultRegion)
            : null;
        const explicitCode = unit.explicitCrCode;
        insPage.run(
          reFileId,
          filename,
          unit.pageNumber,
          unit.endPage,
          JSON.stringify(unit.pagesList),
          explicitCode,
          unit.explicitCrName,
          finalRegion,
          unit.uf,
          unit.estabelecimentoCnpj,
          unit.tomadorCnpj,
          unit.competenciaApuracao,
          unit.workers.length,
          JSON.stringify(unit.workers),
          '',
          explicitCode ? `RE_CR.${explicitCode}.pdf` : null,
          explicitCode ? 'identificado' : 'ignorado',
          explicitCode
            ? `Identificado diretamente no arquivo (${unit.pagesList.length} página(s)).`
            : 'Aguardando ou CR não incluído nos Arquivos-Base enviados nesta competência.',
          explicitCode ? 're_texto' : null,
        );
      }

      if (detectedCompMes) {
        db.prepare('UPDATE re_files SET competencia_mes = COALESCE(competencia_mes, ?) WHERE id = ?').run(
          detectedCompMes,
          reFileId,
        );
      }
      db.prepare("UPDATE re_files SET total_pages = ?, status = 'processado' WHERE id = ?").run(totalPages, reFileId);
    });

    // 4. Se o arquivo tinha CR explícito (ex: upload de um RE_CR.07007385.pdf individual), gera o PDF dele
    const explicitUnits = groupedUnits.filter((u) => u.explicitCrCode);
    for (const u of explicitUnits) {
      const crCode = u.explicitCrCode!;
      const { storedPdfPath, outFilename } = await buildMergedRePdfForCr(crCode, reFileId, srcPdf, u.pagesList);
      tx(() => {
        const pageRow = db
          .prepare('SELECT id, region_name, cr_name FROM re_pages WHERE re_file_id = ? AND page_number = ?')
          .get(reFileId, u.pageNumber) as { id: number; region_name: string | null; cr_name: string | null } | undefined;
        if (pageRow) {
          db.prepare('UPDATE re_pages SET stored_pdf_path = ?, output_filename = ? WHERE id = ?').run(
            storedPdfPath,
            outFilename,
            pageRow.id,
          );
          const regObj = pageRow.region_name ? ensureCanonicalRegion(pageRow.region_name, 're') : null;
          db.prepare(
            `INSERT INTO crs(code, name, region_id, source, has_re, re_page_id, re_pdf_path, estabelecimento_cnpj, tomador_cnpj, uf)
             VALUES(?, ?, ?, 're', 1, ?, ?, ?, ?, ?)
             ON CONFLICT(code) DO UPDATE SET
               name = COALESCE(NULLIF(excluded.name, ''), crs.name),
               region_id = COALESCE(excluded.region_id, crs.region_id),
               has_re = 1,
               re_page_id = excluded.re_page_id,
               re_pdf_path = excluded.re_pdf_path`,
          ).run(
            crCode,
            pageRow.cr_name ?? '',
            regObj?.id ?? null,
            pageRow.id,
            storedPdfPath,
            u.estabelecimentoCnpj,
            u.tomadorCnpj,
            u.uf,
          );
        }
      });
    }

    // 5. Reconcilia todas as páginas do RE com os CRs presentes nos Arquivos-Base enviados
    await reconcileRePagesWithBases(srcPdf, reFileId);

    const updatedFile = db.prepare('SELECT * FROM re_files WHERE id = ?').get(reFileId) as any;
    audit(opts.user, 're_processado', {
      filename,
      totalPages,
      units: groupedUnits.length,
      crsIdentified: updatedFile?.crs_identified ?? 0,
      pagesIgnored: updatedFile?.pages_ignored ?? 0,
    });
  } catch (e: any) {
    db.prepare("UPDATE re_files SET status = 'erro', error = ? WHERE id = ?").run(String(e?.message ?? e), reFileId);
    throw e;
  }

  return db.prepare('SELECT * FROM re_files WHERE id = ?').get(reFileId);
}

/**
 * Reconcilia automaticamente as páginas do RE com os CRs ativos dos Arquivos-Base enviados.
 * - Cruza cada unidade do RE pelos funcionários (CPF, Nome e Matrícula) contra os funcionários dos Arquivos-Base.
 * - Se um mesmo CR tiver 2 ou mais páginas no RE, junta todas as páginas daquele CR em UM ÚNICO PDF `RE_CR.<NUMERO>.pdf`!
 * - Apenas os CRs presentes nos Arquivos-Base (que solicitam comprovantes) recebem o RE e têm pasta criada;
 *   os demais CRs do RE que não foram subidos pelo usuário ficam como `ignorado` (sem gerar erro nem pastas inúteis).
 */
export async function reconcileRePagesWithBases(
  preloadedPdf?: PDFDocument,
  preloadedFileId?: number,
): Promise<{ resolved: number; enriched: number }> {
  const activeCrMap = getActiveCompetenceCrMap();
  const pages = db.prepare('SELECT * FROM re_pages ORDER BY re_file_id DESC, page_number ASC').all() as any[];
  if (pages.length === 0) return { resolved: 0, enriched: 0 };

  let resolved = 0;
  let enriched = 0;

  // Agrupa páginas que deram match por (re_file_id, crCode) para mesclar múltiplas páginas do mesmo CR em 1 único PDF
  const matchedByFileAndCr = new Map<
    string,
    {
      reFileId: number;
      crCode: string;
      crName: string | null;
      regionName: string | null;
      pageRows: any[];
      allPageNumbers: number[];
      totalMatchedWorkers: number;
    }
  >();

  for (const p of pages) {
    let workers: ReWorker[] = [];
    try {
      workers = JSON.parse(p.workers_json || '[]');
    } catch {
      workers = [];
    }
    let pageList: number[] = [];
    try {
      pageList = JSON.parse(p.pages_list_json || '[]');
    } catch {
      pageList = [];
    }
    if (pageList.length === 0) {
      for (let pg = p.page_number; pg <= (p.end_page || p.page_number); pg++) pageList.push(pg);
    }

    const match = matchReWorkersAgainstActiveBases(workers, p.estabelecimento_cnpj, p.tomador_cnpj, activeCrMap);
    const crCode = match?.crCode || (p.classified_by === 'manual' || p.classified_by === 're_texto' ? p.cr_code : null);

    if (!crCode) {
      // Se não pertence a nenhum CR enviado nos Arquivos-Base desta competência, marca como ignorado
      if (p.status !== 'ignorado') {
        db.prepare(
          `UPDATE re_pages
           SET status = 'ignorado',
               cr_code = NULL,
               reason = 'CR não consta nos Arquivos-Base enviados nesta competência — ignorado automaticamente.'
           WHERE id = ?`,
        ).run(p.id);
      }
      continue;
    }

    const key = `${p.re_file_id}|${crCode}`;
    const activeInfo = activeCrMap.get(crCode);
    const cur = matchedByFileAndCr.get(key) ?? {
      reFileId: p.re_file_id as number,
      crCode,
      crName: (activeInfo?.name || match?.crName || p.cr_name || null) as string | null,
      regionName: (activeInfo?.regionName || match?.regionName || p.region_name || null) as string | null,
      pageRows: [] as any[],
      allPageNumbers: [] as number[],
      totalMatchedWorkers: 0,
    };
    cur.pageRows.push(p);
    for (const num of pageList) {
      if (!cur.allPageNumbers.includes(num)) cur.allPageNumbers.push(num);
    }
    cur.totalMatchedWorkers += match?.matchedWorkers ?? 0;
    matchedByFileAndCr.set(key, cur);
  }

  // Carrega PDFs-fonte sob demanda para gerar os arquivos `RE_CR.<NUMERO>.pdf` (mesclando páginas quando houver >1 página)
  const pdfCache = new Map<number, PDFDocument>();
  if (preloadedPdf && preloadedFileId) {
    pdfCache.set(preloadedFileId, preloadedPdf);
  }

  // Limpa vínculo de RE em CRs que não estão mais no conjunto ativo que recebe comprovantes
  const matchedCrCodes = new Set([...matchedByFileAndCr.values()].map((g) => g.crCode));
  const allCrsWithRe = db.prepare('SELECT code FROM crs WHERE has_re = 1').all() as { code: string }[];
  for (const c of allCrsWithRe) {
    if (!matchedCrCodes.has(c.code)) {
      db.prepare('UPDATE crs SET has_re = 0, re_page_id = NULL, re_pdf_path = NULL WHERE code = ?').run(c.code);
    }
  }

  for (const group of matchedByFileAndCr.values()) {
    group.allPageNumbers.sort((a, b) => a - b);
    const primaryRow = group.pageRows[0];
    const startPage = group.allPageNumbers[0];
    const endPage = group.allPageNumbers[group.allPageNumbers.length - 1];
    const outFilename = `RE_CR.${group.crCode}.pdf`;

    // Verifica se o PDF mesclado já existe em disco com exatamente as mesmas páginas
    let storedPdfPath = primaryRow.stored_pdf_path;
    const expectedTag =
      group.allPageNumbers.length === 1 ? `p${startPage}` : `p${startPage}-${endPage}`;
    const needsPdfGeneration =
      !storedPdfPath ||
      !fs.existsSync(storedPdfPath) ||
      !storedPdfPath.includes(`_${expectedTag}.pdf`);

    if (needsPdfGeneration) {
      let srcPdf = pdfCache.get(group.reFileId);
      if (!srcPdf) {
        const rf = db.prepare('SELECT path FROM re_files WHERE id = ?').get(group.reFileId) as { path: string } | undefined;
        if (rf && fs.existsSync(rf.path)) {
          const buf = await fsp.readFile(rf.path);
          srcPdf = await PDFDocument.load(buf, { ignoreEncryption: true });
          pdfCache.set(group.reFileId, srcPdf);
        }
      }
      if (srcPdf) {
        const built = await buildMergedRePdfForCr(group.crCode, group.reFileId, srcPdf, group.allPageNumbers);
        storedPdfPath = built.storedPdfPath;
      }
    }

    const formattedRegion = group.regionName ? formatRegionalName(group.regionName) : null;
    const pagesDesc =
      group.allPageNumbers.length === 1
        ? `página ${startPage}`
        : `${group.allPageNumbers.length} páginas mescladas (${group.allPageNumbers.join(', ')})`;

    tx(() => {
      for (const pRow of group.pageRows) {
        const wasNotIdentified = pRow.status !== 'identificado';
        db.prepare(
          `UPDATE re_pages
           SET cr_code = ?,
               cr_name = COALESCE(?, cr_name),
               region_name = COALESCE(?, region_name),
               end_page = ?,
               pages_list_json = ?,
               stored_pdf_path = ?,
               output_filename = ?,
               status = 'identificado',
               classified_by = COALESCE(classified_by, 'cruzamento_base'),
               reason = ?
           WHERE id = ?`,
        ).run(
          group.crCode,
          group.crName,
          formattedRegion,
          endPage,
          JSON.stringify(group.allPageNumbers),
          storedPdfPath,
          outFilename,
          `Vinculado ao CR ${group.crCode} pelo cruzamento de funcionários com os Arquivos-Base (${pagesDesc}).`,
          pRow.id,
        );
        if (wasNotIdentified) resolved++;
        else enriched++;
      }

      const regObj = formattedRegion ? ensureCanonicalRegion(formattedRegion, 're') : null;
      db.prepare(
        `INSERT INTO crs(code, name, region_id, source, has_re, re_page_id, re_pdf_path, estabelecimento_cnpj, tomador_cnpj, uf)
         VALUES(?, ?, ?, 're', 1, ?, ?, ?, ?, ?)
         ON CONFLICT(code) DO UPDATE SET
           name = COALESCE(NULLIF(excluded.name, ''), crs.name),
           region_id = COALESCE(excluded.region_id, crs.region_id),
           has_re = 1,
           re_page_id = excluded.re_page_id,
           re_pdf_path = excluded.re_pdf_path,
           estabelecimento_cnpj = COALESCE(excluded.estabelecimento_cnpj, crs.estabelecimento_cnpj),
           tomador_cnpj = COALESCE(excluded.tomador_cnpj, crs.tomador_cnpj)`,
      ).run(
        group.crCode,
        group.crName ?? '',
        regObj?.id ?? null,
        primaryRow.id,
        storedPdfPath,
        primaryRow.estabelecimento_cnpj,
        primaryRow.tomador_cnpj,
        primaryRow.uf,
      );
    });
  }

  // Atualiza contadores dos arquivos RE
  tx(() => {
    const files = db.prepare('SELECT id FROM re_files').all() as { id: number }[];
    for (const f of files) {
      const idCount = (
        db
          .prepare("SELECT COUNT(DISTINCT cr_code) AS c FROM re_pages WHERE re_file_id = ? AND status = 'identificado'")
          .get(f.id) as { c: number }
      ).c;
      const revCount = (
        db.prepare("SELECT COUNT(*) AS c FROM re_pages WHERE re_file_id = ? AND status = 'revisao'").get(f.id) as { c: number }
      ).c;
      const ignCount = (
        db.prepare("SELECT COUNT(*) AS c FROM re_pages WHERE re_file_id = ? AND status = 'ignorado'").get(f.id) as { c: number }
      ).c;
      db.prepare('UPDATE re_files SET crs_identified = ?, pages_review = ?, pages_ignored = ? WHERE id = ?').run(
        idCount,
        revCount,
        ignCount,
        f.id,
      );
    }
  });

  return { resolved, enriched };
}

/**
 * Classifica ou edita manualmente uma página do RE (definindo CR, Empresa e Regional) e gera o PDF correspondente.
 */
export async function classifyRePageManually(
  pageId: number,
  input: { crCode: string; crName?: string; regionName: string; user?: string },
) {
  const page = db.prepare('SELECT * FROM re_pages WHERE id = ?').get(pageId) as any;
  if (!page) throw new Error('Página do RE não encontrada.');

  const cleanCode = String(input.crCode ?? '')
    .trim()
    .replace(/^CR[._\-\s]*/i, '');
  if (!cleanCode) throw new Error('Informe o número do CR.');
  if (!input.regionName || !input.regionName.trim()) throw new Error('Informe a Regional correspondente.');

  const cleanName = String(input.crName ?? '').trim().toUpperCase();
  const formattedRegion = formatRegionalName(input.regionName);
  const outFilename = `RE_CR.${cleanCode}.pdf`;

  let storedPdfPath = page.stored_pdf_path;
  if (!storedPdfPath || !fs.existsSync(storedPdfPath)) {
    const rf = db.prepare('SELECT path FROM re_files WHERE id = ?').get(page.re_file_id) as { path: string } | undefined;
    if (rf && fs.existsSync(rf.path)) {
      const buf = await fsp.readFile(rf.path);
      const srcPdf = await PDFDocument.load(buf, { ignoreEncryption: true });
      let pageList: number[] = [];
      try {
        pageList = JSON.parse(page.pages_list_json || '[]');
      } catch {
        pageList = [];
      }
      if (pageList.length === 0) {
        for (let p = page.page_number; p <= (page.end_page || page.page_number); p++) pageList.push(p);
      }
      const built = await buildMergedRePdfForCr(cleanCode, page.re_file_id, srcPdf, pageList);
      storedPdfPath = built.storedPdfPath;
    }
  }

  tx(() => {
    const regObj = ensureCanonicalRegion(formattedRegion, 'manual');
    db.prepare(
      `UPDATE re_pages
       SET cr_code = ?, cr_name = ?, region_name = ?, stored_pdf_path = ?, output_filename = ?,
           status = 'identificado', classified_by = 'manual',
           reason = ?
       WHERE id = ?`,
    ).run(
      cleanCode,
      cleanName || page.cr_name || null,
      formattedRegion,
      storedPdfPath,
      outFilename,
      `Classificado manualmente por ${input.user ?? 'operador'} em ${new Date().toLocaleString('pt-BR')}.`,
      pageId,
    );

    db.prepare(
      `INSERT INTO crs(code, name, region_id, source, has_re, re_page_id, re_pdf_path, estabelecimento_cnpj, tomador_cnpj, uf)
       VALUES(?, ?, ?, 're', 1, ?, ?, ?, ?, ?)
       ON CONFLICT(code) DO UPDATE SET
         name = COALESCE(NULLIF(excluded.name, ''), crs.name),
         region_id = excluded.region_id,
         has_re = 1,
         re_page_id = excluded.re_page_id,
         re_pdf_path = excluded.re_pdf_path`,
    ).run(
      cleanCode,
      cleanName || page.cr_name || '',
      regObj.id,
      pageId,
      storedPdfPath,
      page.estabelecimento_cnpj,
      page.tomador_cnpj,
      page.uf,
    );

    const idCount = (
      db
        .prepare("SELECT COUNT(DISTINCT cr_code) AS c FROM re_pages WHERE re_file_id = ? AND status = 'identificado'")
        .get(page.re_file_id) as { c: number }
    ).c;
    const revCount = (
      db.prepare("SELECT COUNT(*) AS c FROM re_pages WHERE re_file_id = ? AND status = 'revisao'").get(page.re_file_id) as { c: number }
    ).c;
    const ignCount = (
      db.prepare("SELECT COUNT(*) AS c FROM re_pages WHERE re_file_id = ? AND status = 'ignorado'").get(page.re_file_id) as { c: number }
    ).c;
    db.prepare('UPDATE re_files SET crs_identified = ?, pages_review = ?, pages_ignored = ? WHERE id = ?').run(
      idCount,
      revCount,
      ignCount,
      page.re_file_id,
    );
  });

  audit(input.user, 're_pagina_classificada', { pageId, crCode: cleanCode, crName: cleanName, region: formattedRegion });
}

export function removeReFile(fileId: number, user?: string) {
  const file = db.prepare('SELECT * FROM re_files WHERE id = ?').get(fileId) as any;
  if (!file) return false;
  const pages = db.prepare('SELECT id, stored_pdf_path, cr_code FROM re_pages WHERE re_file_id = ?').all(fileId) as any[];
  tx(() => {
    for (const p of pages) {
      db.prepare('UPDATE crs SET has_re = 0, re_page_id = NULL, re_pdf_path = NULL WHERE re_page_id = ?').run(p.id);
    }
    db.prepare('DELETE FROM re_pages WHERE re_file_id = ?').run(fileId);
    db.prepare('DELETE FROM re_files WHERE id = ?').run(fileId);
    db.prepare(`
      DELETE FROM crs
      WHERE source = 're'
        AND has_re = 0
        AND code NOT IN (SELECT DISTINCT cr_code FROM employees WHERE cr_code IS NOT NULL)
        AND code NOT IN (SELECT DISTINCT cr_code FROM documents WHERE cr_code IS NOT NULL)
    `).run();
  });
  for (const p of pages) {
    if (p.stored_pdf_path) {
      try { fs.unlinkSync(p.stored_pdf_path); } catch { /* ignore */ }
    }
  }
  try { fs.unlinkSync(file.path); } catch { /* ignore */ }
  audit(user, 're_arquivo_removido', { filename: file.filename });
  return true;
}

export function getReSummary() {
  const files = db.prepare('SELECT * FROM re_files ORDER BY created_at DESC').all() as any[];
  const totalPages = files.reduce((acc, f) => acc + (f.total_pages || 0), 0);
  const pages = db
    .prepare(
      `SELECT p.*, c.name AS registered_cr_name, r.name AS registered_region
       FROM re_pages p
       LEFT JOIN crs c ON c.code = p.cr_code
       LEFT JOIN regions r ON r.id = c.region_id
       ORDER BY
         CASE WHEN p.status = 'identificado' THEN 0 WHEN p.status = 'revisao' THEN 1 ELSE 2 END,
         p.re_file_id DESC,
         p.page_number ASC`,
    )
    .all() as any[];

  const formattedPages = pages.map((p) => {
    let workers: ReWorker[] = [];
    try { workers = JSON.parse(p.workers_json || '[]'); } catch { /* ignore */ }
    let pagesList: number[] = [];
    try { pagesList = JSON.parse(p.pages_list_json || '[]'); } catch { /* ignore */ }
    return {
      id: p.id,
      re_file_id: p.re_file_id,
      original_filename: p.original_filename,
      page_number: p.page_number,
      end_page: p.end_page,
      pages_list: pagesList.length > 0 ? pagesList : [p.page_number],
      cr_code: p.cr_code,
      cr_name: p.registered_cr_name || p.cr_name || null,
      region_name: p.registered_region || p.region_name || null,
      uf: p.uf,
      estabelecimento_cnpj: p.estabelecimento_cnpj,
      tomador_cnpj: p.tomador_cnpj,
      competencia_apuracao: p.competencia_apuracao,
      workers_count: p.workers_count,
      sample_workers: workers.slice(0, 5),
      output_filename: p.output_filename,
      status: p.status,
      reason: p.reason,
      classified_by: p.classified_by,
      created_at: p.created_at,
    };
  });

  const crsIdentified = (
    db.prepare("SELECT COUNT(DISTINCT cr_code) AS c FROM re_pages WHERE status = 'identificado' AND cr_code IS NOT NULL").get() as {
      c: number;
    }
  ).c;
  const totalCrsInDb = (db.prepare('SELECT COUNT(*) AS c FROM crs').get() as { c: number }).c;
  const pagesProcessed = pages.filter((p) => p.status === 'identificado').length;
  const pagesIgnored = pages.filter((p) => p.status === 'ignorado').length;
  const pagesReview = pages.filter((p) => p.status === 'revisao').length;

  const crsList = db
    .prepare(
      `SELECT c.code, c.name, r.name AS region, c.has_re, c.re_page_id, c.estabelecimento_cnpj, c.tomador_cnpj,
              p.page_number, p.end_page, p.pages_list_json, p.original_filename, p.workers_count, p.output_filename,
              (SELECT COUNT(DISTINCT e.cpf) FROM employees e WHERE e.cr_code = c.code) AS employees_count,
              (SELECT COUNT(*) FROM documents d WHERE d.cr_code = c.code AND d.status = 'organizado') AS docs_count
       FROM crs c
       LEFT JOIN regions r ON r.id = c.region_id
       LEFT JOIN re_pages p ON p.id = c.re_page_id
       ORDER BY r.name, c.code`,
    )
    .all();

  return {
    stageCompleted: files.some((f) => f.status === 'processado') || totalCrsInDb > 0,
    totalFiles: files.length,
    totalPages,
    totalUnits: pages.length,
    pagesProcessed,
    pagesIgnored,
    crsIdentified,
    foldersCreated: totalCrsInDb,
    pagesReview,
    files,
    pages: formattedPages,
    crs: crsList,
  };
}
