import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import * as XLSX from 'xlsx';
import { config } from '../config.js';
import { db, tx, audit } from '../db.js';
import { formatRegionalName, normalizeName, onlyDigits } from '../util/text.js';
import { invalidateIndex } from '../matching/index.js';

export type SpreadsheetKind = 'dados_colab' | 'matriz_auditoria';

function normalizeRowKeys(row: Record<string, unknown>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(row)) {
    const cleanKey = k.replace(/\s+/g, ' ').trim().toUpperCase();
    const val = v === null || v === undefined ? '' : String(v).replace(/\s+/g, ' ').trim();
    if (!out[cleanKey] || val !== '') {
      out[cleanKey] = val;
    }
  }
  return out;
}

export function normalizeCrCode(raw: unknown): string {
  const digits = onlyDigits(String(raw ?? ''));
  if (!digits) return '';
  // No padrão Sapore, CRs de 7 dígitos no Excel (ex: 7007385) perderam o zero à esquerda (07007385),
  // mas CRs de 8 dígitos (ex: 60103477, 11443116) permanecem com 8 dígitos.
  // Verificamos se já existe no banco sem zero ou com zero à esquerda.
  return digits;
}

export function detectSpreadsheetKind(wb: XLSX.WorkBook, filename: string): SpreadsheetKind {
  const upperNames = wb.SheetNames.map((s) => s.toUpperCase());
  if (
    upperNames.some((s) => s.includes('MATRIZ_SAP') || s.includes('MATRIZ_UNI') || s.includes('CR SEM COLABORADOR')) ||
    /MATRIZ/i.test(filename)
  ) {
    return 'matriz_auditoria';
  }
  for (const sn of wb.SheetNames) {
    const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(wb.Sheets[sn], { defval: '' }).slice(0, 5);
    if (rows.length > 0) {
      const keys = Object.keys(normalizeRowKeys(rows[0]));
      if (keys.includes('QUINZENAL') || keys.includes('ENCARGOS') || keys.includes('13º SALÁRIO')) {
        return 'matriz_auditoria';
      }
      if (keys.includes('MATRÍCULA') || keys.includes('MATRICULA') || keys.includes('CPF')) {
        return 'dados_colab';
      }
    }
  }
  return 'dados_colab';
}

function formatCnpjString(raw: string): string | null {
  const d = onlyDigits(raw);
  if (!d) return null;
  const padded = d.padStart(14, '0');
  if (padded.length !== 14) return raw;
  return `${padded.slice(0, 2)}.${padded.slice(2, 5)}.${padded.slice(5, 8)}/${padded.slice(8, 12)}-${padded.slice(12, 14)}`;
}

/**
 * Sincroniza nomes completos (não truncados) dos colaboradores e nomes/regionais oficiais dos CRs
 * usando os dados carregados de `colab_registry` e `matriz_crs`.
 * Importante: Atualiza apenas os CRs e funcionários que já existem na competência atual,
 * sem criar pastas vazias para CRs que não foram enviados nos Arquivos-Base!
 */
export function enrichExistingDataFromSpreadsheets(): { enrichedEmployees: number; enrichedCrs: number } {
  let enrichedEmployees = 0;
  let enrichedCrs = 0;

  tx(() => {
    // 1. Recupera nomes completos (não truncados em 30 caracteres) na tabela `employees` via CPF
    const truncatedEmps = db
      .prepare('SELECT id, cpf, matricula, name FROM employees WHERE name_truncated = 1 OR LENGTH(name) >= 29')
      .all() as { id: number; cpf: string | null; matricula: string | null; name: string }[];

    const findColabByCpf = db.prepare('SELECT name, name_norm FROM colab_registry WHERE cpf = ? LIMIT 1');
    const findColabByMat = db.prepare('SELECT name, name_norm FROM colab_registry WHERE matricula = ? LIMIT 1');
    const updEmp = db.prepare('UPDATE employees SET name = ?, name_norm = ?, name_truncated = 0 WHERE id = ?');

    for (const emp of truncatedEmps) {
      let colab: { name: string; name_norm: string } | undefined;
      if (emp.cpf) {
        colab = findColabByCpf.get(onlyDigits(emp.cpf).padStart(11, '0')) as any;
      }
      if (!colab && emp.matricula) {
        colab = findColabByMat.get(onlyDigits(emp.matricula)) as any;
      }
      if (colab && colab.name.length > emp.name.length) {
        updEmp.run(colab.name, colab.name_norm, emp.id);
        enrichedEmployees++;
      }
    }

    // 2. Enriquece CRs existentes na competência atual com Nome Oficial, Regional e flag `solicita_comprovantes`
    const existingCrs = db.prepare('SELECT code, name, region_id FROM crs').all() as {
      code: string;
      name: string | null;
      region_id: number | null;
    }[];

    const findMatriz = db.prepare(
      `SELECT * FROM matriz_crs WHERE cr_code = ? OR LTRIM(cr_code, '0') = LTRIM(?, '0') LIMIT 1`,
    );
    const findColabCr = db.prepare(
      `SELECT cr_name, regional, cnpj FROM colab_registry WHERE cr_code = ? OR LTRIM(cr_code, '0') = LTRIM(?, '0') LIMIT 1`,
    );

    for (const cr of existingCrs) {
      const m = findMatriz.get(cr.code, cr.code) as any;
      const c = !m ? (findColabCr.get(cr.code, cr.code) as any) : null;

      const officialName = m?.nome_cr || c?.cr_name || null;
      const officialRegional = m?.regional || c?.regional || null;
      const officialCnpj = m?.cnpj || c?.cnpj || null;
      const solicita = m ? Number(m.solicita_comprovantes) : 1;

      let regionId = cr.region_id;
      if (!regionId && officialRegional) {
        const formattedReg = formatRegionalName(officialRegional);
        const existingReg = db
          .prepare('SELECT id FROM regions WHERE UPPER(name) = UPPER(?)')
          .get(formattedReg) as { id: number } | undefined;
        if (existingReg) {
          regionId = existingReg.id;
        } else {
          regionId = Number(
            db.prepare("INSERT INTO regions(name, source) VALUES(?, 'planilha')").run(formattedReg).lastInsertRowid,
          );
        }
      }

      if (
        (!cr.name && officialName) ||
        (!cr.region_id && regionId) ||
        m !== undefined
      ) {
        db.prepare(
          `UPDATE crs
           SET name = COALESCE(NULLIF(name, ''), ?),
               region_id = COALESCE(region_id, ?),
               estabelecimento_cnpj = COALESCE(estabelecimento_cnpj, ?),
               solicita_comprovantes = ?
           WHERE code = ?`,
        ).run(officialName ?? cr.name ?? '', regionId, officialCnpj, solicita, cr.code);
        enrichedCrs++;
      }
    }
  });

  if (enrichedEmployees > 0 || enrichedCrs > 0) {
    invalidateIndex();
  }
  return { enrichedEmployees, enrichedCrs };
}

/**
 * Processa e grava no banco uma planilha `.xlsx` (`Dados Colab SAPORE` ou `Matriz de Auditoria Documental`).
 */
export async function loadSpreadsheetFile(
  filePath: string,
  opts: {
    originalFilename?: string;
    kindOverride?: SpreadsheetKind;
    user?: string;
  } = {},
) {
  const filename = opts.originalFilename || path.basename(filePath);
  const buf = await fsp.readFile(filePath);
  const sha256 = crypto.createHash('sha256').update(buf).digest('hex');
  const size = buf.length;

  const wb = XLSX.read(buf, { type: 'buffer' });
  const kind = opts.kindOverride || detectSpreadsheetKind(wb, filename);

  let spreadsheetId = 0;

  if (kind === 'matriz_auditoria') {
    let totalRows = 0;
    let totalCrs = 0;
    let activeSolicitaCount = 0;
    const bySheet: Record<string, number> = {};

    tx(() => {
      // Remove versão anterior da Matriz para manter apenas a planilha atualizada
      db.prepare("DELETE FROM spreadsheet_files WHERE kind = 'matriz_auditoria'").run();
      db.prepare('DELETE FROM matriz_crs').run();

      spreadsheetId = Number(
        db
          .prepare(
            `INSERT INTO spreadsheet_files(kind, filename, path, sha256, size, status)
             VALUES('matriz_auditoria', ?, ?, ?, ?, 'processando')`,
          )
          .run(filename, filePath, sha256, size).lastInsertRowid,
      );

      const upsertMatriz = db.prepare(`
        INSERT INTO matriz_crs(
          cr_code, cr_raw, cr_reduzido, empresa, regional, nome_cr, cnpj, divisao, status_cr,
          encargos, quinzenal, mensal, ferias, decimo_terceiro, extrato_fgts,
          disponivel, primeira_janela, segunda_janela, sistema_gerenciamento, analista_auditoria,
          solicita_comprovantes, sheet_origin, updated_at
        ) VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now'))
        ON CONFLICT(cr_code) DO UPDATE SET
          empresa = COALESCE(NULLIF(excluded.empresa, ''), matriz_crs.empresa),
          regional = COALESCE(NULLIF(excluded.regional, ''), matriz_crs.regional),
          nome_cr = COALESCE(NULLIF(excluded.nome_cr, ''), matriz_crs.nome_cr),
          cnpj = COALESCE(NULLIF(excluded.cnpj, ''), matriz_crs.cnpj),
          status_cr = COALESCE(NULLIF(excluded.status_cr, ''), matriz_crs.status_cr),
          encargos = CASE WHEN excluded.encargos <> '' THEN excluded.encargos ELSE matriz_crs.encargos END,
          quinzenal = CASE WHEN excluded.quinzenal <> '' THEN excluded.quinzenal ELSE matriz_crs.quinzenal END,
          mensal = CASE WHEN excluded.mensal <> '' THEN excluded.mensal ELSE matriz_crs.mensal END,
          ferias = CASE WHEN excluded.ferias <> '' THEN excluded.ferias ELSE matriz_crs.ferias END,
          decimo_terceiro = CASE WHEN excluded.decimo_terceiro <> '' THEN excluded.decimo_terceiro ELSE matriz_crs.decimo_terceiro END,
          extrato_fgts = CASE WHEN excluded.extrato_fgts <> '' THEN excluded.extrato_fgts ELSE matriz_crs.extrato_fgts END,
          solicita_comprovantes = MAX(matriz_crs.solicita_comprovantes, excluded.solicita_comprovantes),
          updated_at = datetime('now')
      `);

      const seenCrCodes = new Set<string>();

      for (const sheetName of wb.SheetNames) {
        const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(wb.Sheets[sheetName], { defval: '' });
        let sheetValid = 0;

        for (const rawRow of rows) {
          const r = normalizeRowKeys(rawRow);
          const rawCr = r['CR'] || r['CR 1'] || r['CRR'] || '';
          const crCode = normalizeCrCode(rawCr);
          if (!crCode || crCode.length < 4) continue;

          const nomeCr = (r['NOME DO CR'] || r['NOME CR'] || '').toUpperCase();
          const rawReg = r['REGIONAL'] || '';
          const regional = rawReg ? formatRegionalName(rawReg) : '';
          const empresa = (r['EMPRESA'] || 'SAPORE').toUpperCase();
          const cnpj = formatCnpjString(r['CNPJ'] || '');
          const divisao = (r['DIVISÃO'] || r['DIVISAO'] || '').toUpperCase();
          const statusCr = (
            r['STATUS CR'] ||
            (sheetName.toUpperCase().includes('ENCERRADO')
              ? 'INATIVO'
              : sheetName.toUpperCase().includes('SEM COLABORADOR')
                ? 'SEM COLABORADOR'
                : 'ATIVO')
          ).toUpperCase();

          const encargos = (r['ENCARGOS'] || '-').toUpperCase();
          const quinzenal = (r['QUINZENAL'] || '-').toUpperCase();
          const mensal = (r['MENSAL'] || '-').toUpperCase();
          const ferias = (r['FÉRIAS'] || r['FERIAS'] || '-').toUpperCase();
          const decimo = (r['13º SALÁRIO'] || r['13º SALARIO'] || r['13 SALARIO'] || '-').toUpperCase();
          const fgts = (r['EXTRATO FGTS'] || '-').toUpperCase();

          const solicita = [encargos, quinzenal, mensal, ferias, decimo, fgts].some((v) => v.startsWith('SIM')) ? 1 : 0;

          upsertMatriz.run(
            crCode,
            rawCr,
            r['CRR'] || r['CR UNIF'] || r['CR - REDUZIDO'] || '',
            empresa,
            regional,
            nomeCr,
            cnpj,
            divisao,
            statusCr,
            encargos,
            quinzenal,
            mensal,
            ferias,
            decimo,
            fgts,
            r['DISPONÍVEL'] || r['DISPONIVEL'] || '',
            r['1ª JANELA'] || '',
            r['2ª JANELA'] || '',
            r['SISTEMA DE GERENCIAMENTO'] || '',
            r['RESPONSÁVEL (ANALISTA AUDITORIA)'] || r['ANALISTA RESPONSÁVEL - AUDITORIA'] || '',
            solicita,
            sheetName,
          );

          seenCrCodes.add(crCode);
          totalRows++;
          sheetValid++;
        }
        if (sheetValid > 0) bySheet[sheetName] = sheetValid;
      }

      totalCrs = (db.prepare('SELECT COUNT(*) AS c FROM matriz_crs').get() as { c: number }).c;
      activeSolicitaCount = (
        db.prepare('SELECT COUNT(*) AS c FROM matriz_crs WHERE solicita_comprovantes = 1').get() as { c: number }
      ).c;

      db.prepare(
        `UPDATE spreadsheet_files
         SET rows_count = ?, crs_count = ?, active_crs_count = ?, summary_json = ?, status = 'processado'
         WHERE id = ?`,
      ).run(totalRows, totalCrs, activeSolicitaCount, JSON.stringify({ bySheet }), spreadsheetId);
    });

    enrichExistingDataFromSpreadsheets();
    audit(opts.user, 'planilha_matriz_carregada', { filename, totalRows, totalCrs, activeSolicitaCount });
  } else {
    // kind === 'dados_colab'
    let totalRows = 0;
    const seenCrs = new Set<string>();
    const activeCrs = new Set<string>();

    tx(() => {
      db.prepare("DELETE FROM spreadsheet_files WHERE kind = 'dados_colab'").run();
      db.prepare('DELETE FROM colab_registry').run();

      spreadsheetId = Number(
        db
          .prepare(
            `INSERT INTO spreadsheet_files(kind, filename, path, sha256, size, status)
             VALUES('dados_colab', ?, ?, ?, ?, 'processando')`,
          )
          .run(filename, filePath, sha256, size).lastInsertRowid,
      );

      const insColab = db.prepare(`
        INSERT INTO colab_registry(
          spreadsheet_id, matricula, cpf, pis, name, name_norm,
          cr_code, cr_name, regional, cnpj, status, cargo,
          banco_codigo, banco_nome, agencia, conta
        ) VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `);

      for (const sheetName of wb.SheetNames) {
        const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(wb.Sheets[sheetName], { defval: '' });
        for (const rawRow of rows) {
          const r = normalizeRowKeys(rawRow);
          const rawName = (r['NOME'] || r['NOME TRABALHADOR'] || r['COLABORADOR'] || '').toUpperCase();
          const rawCpf = onlyDigits(r['CPF'] || '');
          const rawCr = normalizeCrCode(r['CR'] || '');
          if (!rawName || !rawCpf || !rawCr) continue;

          const cpf = rawCpf.padStart(11, '0');
          const matricula = onlyDigits(r['MATRÍCULA'] || r['MATRICULA'] || '');
          const pis = onlyDigits(r['PIS'] || '');
          const crName = (r['NOME CR'] || r['NOME DO CR'] || '').toUpperCase();
          const rawReg = r['REGIONAL'] || '';
          const regional = rawReg ? formatRegionalName(rawReg) : '';
          const cnpj = formatCnpjString(r['CNPJ'] || '');
          const status = (r['STATUS'] || 'ATIVO').toUpperCase();
          const cargo = (r['CARGO'] || '').toUpperCase();
          const bancoCodigo = r['CÓDIGO BACEN'] || r['CODIGO BACEN'] || '';
          const bancoNome = r['NOME _1'] || '';
          const agencia = r['AGÊNCIA'] || r['AGENCIA'] || '';
          const conta = r['CONTA'] ? `${r['CONTA']}${r['DIG.'] ? `-${r['DIG.']}` : ''}` : '';

          insColab.run(
            spreadsheetId,
            matricula || null,
            cpf,
            pis || null,
            rawName,
            normalizeName(rawName),
            rawCr,
            crName || null,
            regional || null,
            cnpj,
            status,
            cargo || null,
            bancoCodigo || null,
            bancoNome || null,
            agencia || null,
            conta || null,
          );

          totalRows++;
          seenCrs.add(rawCr);
          if (status === 'ATIVO' || status.startsWith('FERIAS') || status.startsWith('FÉRIAS')) {
            activeCrs.add(rawCr);
          }
        }
      }

      db.prepare(
        `UPDATE spreadsheet_files
         SET rows_count = ?, crs_count = ?, active_crs_count = ?, summary_json = ?, status = 'processado'
         WHERE id = ?`,
      ).run(
        totalRows,
        seenCrs.size,
        activeCrs.size,
        JSON.stringify({ totalColabs: totalRows, uniqueCrs: seenCrs.size }),
        spreadsheetId,
      );
    });

    enrichExistingDataFromSpreadsheets();
    audit(opts.user, 'planilha_dados_colab_carregada', {
      filename,
      totalRows,
      crsCount: seenCrs.size,
    });
  }

  return db.prepare('SELECT * FROM spreadsheet_files WHERE id = ?').get(spreadsheetId);
}

/**
 * Importa automaticamente as planilhas `.xlsx` que estiverem na pasta `/referencias` se ainda não tiverem sido carregadas
 * ou quando solicitado pelo usuário.
 */
export async function syncSpreadsheetsFromReferencesDir(user?: string) {
  if (!fs.existsSync(config.referenceDir)) return [];
  const entries = await fsp.readdir(config.referenceDir);
  const xlsxFiles = entries.filter((f) => /\.(xlsx|xls)$/i.test(f) && !f.startsWith('~$'));
  const loaded = [];
  for (const f of xlsxFiles) {
    const fullPath = path.join(config.referenceDir, f);
    const res = await loadSpreadsheetFile(fullPath, { originalFilename: f, user });
    loaded.push(res);
  }
  return loaded;
}

export function getSpreadsheetsSummary() {
  const files = db.prepare('SELECT * FROM spreadsheet_files ORDER BY loaded_at DESC').all() as any[];
  const matrizFile = files.find((f) => f.kind === 'matriz_auditoria') || null;
  const colabFile = files.find((f) => f.kind === 'dados_colab') || null;

  const matrizTotal = (db.prepare('SELECT COUNT(*) AS c FROM matriz_crs').get() as { c: number }).c;
  const matrizSolicita = (
    db.prepare('SELECT COUNT(*) AS c FROM matriz_crs WHERE solicita_comprovantes = 1').get() as { c: number }
  ).c;
  const matrizNaoSolicita = matrizTotal - matrizSolicita;

  const colabTotal = (db.prepare('SELECT COUNT(*) AS c FROM colab_registry').get() as { c: number }).c;
  const colabCrs = (db.prepare('SELECT COUNT(DISTINCT cr_code) AS c FROM colab_registry').get() as { c: number }).c;

  // Verifica se existem planilhas na pasta /referencias disponíveis para importação rápida
  let referenceDirFiles: string[] = [];
  try {
    if (fs.existsSync(config.referenceDir)) {
      referenceDirFiles = fs
        .readdirSync(config.referenceDir)
        .filter((f) => /\.(xlsx|xls)$/i.test(f) && !f.startsWith('~$'));
    }
  } catch {
    /* ignore */
  }

  return {
    files,
    matriz: {
      loaded: Boolean(matrizFile),
      file: matrizFile,
      totalCrs: matrizTotal,
      solicitaComprovantes: matrizSolicita,
      naoSolicitaComprovantes: matrizNaoSolicita,
    },
    dadosColab: {
      loaded: Boolean(colabFile),
      file: colabFile,
      totalEmployees: colabTotal,
      totalCrs: colabCrs,
    },
    availableInReferenceDir: referenceDirFiles,
  };
}

export function deleteSpreadsheets(kind?: SpreadsheetKind, actor = 'operador') {
  const rows = (
    kind
      ? db.prepare('SELECT id, kind, filename, storage_path FROM spreadsheet_files WHERE kind = ?').all(kind)
      : db.prepare('SELECT id, kind, filename, storage_path FROM spreadsheet_files').all()
  ) as Array<{ id: number; kind: string; filename: string; storage_path: string | null }>;

  tx(() => {
    if (!kind || kind === 'dados_colab') {
      db.prepare('DELETE FROM colab_registry').run();
      db.prepare("DELETE FROM spreadsheet_files WHERE kind = 'dados_colab'").run();
    }
    if (!kind || kind === 'matriz_auditoria') {
      db.prepare('DELETE FROM matriz_crs').run();
      db.prepare("DELETE FROM spreadsheet_files WHERE kind = 'matriz_auditoria'").run();
    }
    audit(actor, 'spreadsheets.delete', {
      kind: kind || 'all',
      deletedFiles: rows.map((r) => r.filename),
    });
  });

  for (const r of rows) {
    if (r.storage_path) {
      try {
        if (fs.existsSync(r.storage_path)) fs.unlinkSync(r.storage_path);
      } catch {
        /* ignore */
      }
    }
  }

  invalidateIndex();
  return getSpreadsheetsSummary();
}

