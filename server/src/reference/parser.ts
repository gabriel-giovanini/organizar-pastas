import path from 'node:path';
import type { Line } from '../pdf/extract.js';
import {
  BR_STATES,
  formatRegionalName,
  normalizeModalidadeBase,
  normalizeName,
  onlyDigits,
  prettyState,
  type ModalidadeBase,
} from '../util/text.js';

export type ParsedEmployee = {
  matricula: string | null;
  name: string;
  nameTruncated: boolean;
  cpf: string | null;
  crCode: string;
  banco: string | null;
  agencia: string | null;
  conta: string | null;
  valorLiquido: string | null;
};

export type ParsedCr = { code: string; name: string };

export type ParsedReference = {
  parser: string;
  state: string | null;
  stateDetectedFrom: string | null;
  detectedModalidade: ModalidadeBase | null;
  competencia: string | null;
  dataCredito: string | null;
  crs: ParsedCr[];
  employees: ParsedEmployee[];
  declaredTotal: number | null;
  warnings: string[];
};

/** Largura máxima da coluna "Nome" na Relação Bancária: nomes com este tamanho podem estar truncados. */
const RELACAO_NAME_WIDTH = 30;

const statesByLength = [...BR_STATES].sort((a, b) => b.name.length - a.name.length);

export function detectState(filename: string, lines: Line[]): { state: string | null; from: string | null } {
  const base = normalizeName(path.basename(filename, path.extname(filename)).replace(/[_\-.]+/g, ' '));
  for (const st of statesByLength) {
    if (new RegExp(`(^| )${st.name}( |$)`).test(base)) return { state: formatRegionalName(prettyState(st.name)), from: 'nome do arquivo' };
  }
  const m = base.match(/REGIONAL ([A-Z ]+?)( MENSAL| QUINZENAL| SEMANAL| ADIANTAMENTO| ADTO| FERIAS| 13| \d|$)/);
  if (m) return { state: formatRegionalName(m[1].trim()), from: 'nome do arquivo (regional)' };
  for (const l of lines.slice(0, 40)) {
    const t = normalizeName(l.text);
    const r = t.match(/(?:REGIONAL|ESTADO|UF) ([A-Z ]{2,30})/);
    if (r) {
      for (const st of statesByLength) {
        if (r[1].startsWith(st.name) || r[1].trim() === st.uf) {
          return { state: formatRegionalName(prettyState(st.name)), from: 'conteúdo do documento' };
        }
      }
    }
  }
  return { state: null, from: null };
}

export function detectModalidade(filename: string, lines: Line[]): ModalidadeBase | null {
  const headerText = normalizeName(lines.slice(0, 35).map((l) => l.text).join(' '));
  const baseName = normalizeName(filename.replace(/[_\-.]+/g, ' '));

  if (baseName.includes('1 JANELA') || baseName.includes('1A JANELA') || headerText.includes('1 JANELA')) {
    return 'MENSAL 1ª JANELA';
  }
  if (baseName.includes('2 JANELA') || baseName.includes('2A JANELA') || headerText.includes('2 JANELA')) {
    return 'MENSAL 2ª JANELA';
  }
  if (headerText.includes('ADIANTAMENTO') || /\bADTO\b/.test(baseName) || baseName.includes('ADIANTAMENTO')) {
    return 'ADIANTAMENTO';
  }
  if (headerText.includes('FERIAS') || baseName.includes('FERIAS')) {
    return 'FÉRIAS';
  }
  if (headerText.includes('13 SALARIO') || headerText.includes('DECIMO TERCEIRO') || /\b13\b/.test(baseName)) {
    return '13º';
  }
  if (headerText.includes('FOLHA MENSAL') || headerText.includes('MENSAL') || baseName.includes('MENSAL')) {
    return 'MENSAL 1ª JANELA';
  }
  return null;
}

/** Modelo 1 — "Relação Bancária" (Processo de Folha), formato usado nos arquivos regionais da Sapore. */
function parseRelacaoBancaria(lines: Line[]): Omit<ParsedReference, 'state' | 'stateDetectedFrom' | 'detectedModalidade'> | null {
  const crs = new Map<string, ParsedCr>();
  const employees: ParsedEmployee[] = [];
  const warnings: string[] = [];
  let currentCr: string | null = null;
  let competencia: string | null = null;
  let dataCredito: string | null = null;
  let declaredTotal: number | null = null;
  let inTotalGeral = false;
  let isRelacao = false;
  const seen = new Set<string>();

  for (const line of lines) {
    const t = line.text.replace(/\s+/g, ' ').trim();
    if (/Rela[cç][aã]o Banc[aá]ria/i.test(t)) isRelacao = true;
    const comp = t.match(/Compet[eê]ncia:\s*(\d{2}\/\d{2}\/\d{4})\s*a\s*(\d{2}\/\d{2}\/\d{4})/i);
    if (comp && !competencia) competencia = `${comp[1]} a ${comp[2]}`;
    const dc = t.match(/Data de Cr[eé]dito:\s*(\d{2}\/\d{2}\/\d{4})/i);
    if (dc && !dataCredito) dataCredito = dc[1];
    if (/^Total Geral/i.test(t)) { inTotalGeral = true; continue; }
    if (inTotalGeral && declaredTotal === null) {
      const tg = t.match(/^(\d+) ([\d.]+,\d{2})$/);
      if (tg) declaredTotal = Number(tg[1]);
    }
    const cr = t.match(/^C\.\s?R\.\s*:\s*([0-9A-Z]+)\s*-\s*(.+)$/i);
    if (cr) {
      currentCr = cr[1].trim();
      if (!crs.has(currentCr)) crs.set(currentCr, { code: currentCr, name: cr[2].trim().toUpperCase() });
      continue;
    }
    if (/^Total do C\.\s?R\./i.test(t)) { currentCr = null; continue; }
    const row = t.match(/^(\d{3,10}) (.+?) (\d{11}) (\d{1,3})\/ ?(\d{1,6})\s+(.+?)\s+([\d.]+,\d{2})$/);
    const rowFallback = !row ? t.match(/^(\d{3,10}) (.+?) (\d{11}) (\d{1,3})\/ ?(\d{1,6})\b/) : null;
    const m = row || rowFallback;
    if (m && currentCr) {
      const rawName = m[2].trim();
      const valorLiquido = row ? row[7].trim() : (t.match(/([\d.]+,\d{2})\s*$/)?.[1] ?? null);
      const conta = row ? row[6].trim() : null;
      const key = `${currentCr}|${m[1]}|${m[3]}|${valorLiquido ?? ''}`;
      if (seen.has(key)) continue; // mesma pessoa listada em quebra de página
      seen.add(key);
      employees.push({
        matricula: m[1],
        name: rawName,
        nameTruncated: rawName.length >= RELACAO_NAME_WIDTH,
        cpf: m[3],
        crCode: currentCr,
        banco: m[4] ?? null,
        agencia: m[5] ?? null,
        conta,
        valorLiquido,
      });
    } else if (m && !currentCr) {
      warnings.push(`Linha de funcionário sem CR associado ignorada (matrícula ${m[1]}).`);
    }
  }
  if (!isRelacao && employees.length === 0) return null;
  if (declaredTotal !== null && declaredTotal !== employees.length) {
    warnings.push(`Total declarado no documento (${declaredTotal}) difere do total extraído (${employees.length}). Pode haver funcionários repetidos em mais de uma conta/CR.`);
  }
  return {
    parser: 'Relação Bancária (Processo de Folha)',
    competencia,
    dataCredito,
    crs: [...crs.values()],
    employees,
    declaredTotal,
    warnings,
  };
}

/** Modelo 2 — lista simples: "CR 001 - NOME" seguido de linhas com nomes (e CPF/valor opcional). */
function parseListaSimples(lines: Line[]): Omit<ParsedReference, 'state' | 'stateDetectedFrom' | 'detectedModalidade'> | null {
  const crs = new Map<string, ParsedCr>();
  const employees: ParsedEmployee[] = [];
  let currentCr: string | null = null;
  for (const line of lines) {
    const t = line.text.replace(/\s+/g, ' ').trim();
    const cr = t.match(/^(?:C\.?\s?R\.?|CENTRO DE RESULTADO|UNIDADE)\s*[:\-nº°]*\s*([0-9]{2,10})\s*(?:[-–:]\s*(.*))?$/i);
    if (cr) {
      currentCr = cr[1];
      if (!crs.has(currentCr)) crs.set(currentCr, { code: currentCr, name: (cr[2] ?? '').trim().toUpperCase() });
      continue;
    }
    if (!currentCr) continue;
    const cpfM = t.match(/(\d{3}\.?\d{3}\.?\d{3}-?\d{2})/);
    const valM = t.match(/(?:R\$\s*)?([\d.]+,\d{2})\s*$/);
    const namePart = t
      .replace(/^[-•*\d.)\s]+/, '')
      .replace(/(\d{3}\.?\d{3}\.?\d{3}-?\d{2}).*$/, '')
      .replace(/(?:R\$\s*)?([\d.]+,\d{2})\s*$/, '')
      .trim();
    const norm = normalizeName(namePart);
    if (norm.split(' ').length >= 2 && /^[A-Za-zÀ-ÿ' ]+$/.test(namePart)) {
      employees.push({
        matricula: null,
        name: namePart.toUpperCase(),
        nameTruncated: false,
        cpf: cpfM ? onlyDigits(cpfM[1]) : null,
        crCode: currentCr,
        banco: null,
        agencia: null,
        conta: null,
        valorLiquido: valM ? valM[1] : null,
      });
    }
  }
  if (!employees.length) return null;
  return {
    parser: 'Lista simples de CRs e funcionários',
    competencia: null,
    dataCredito: null,
    crs: [...crs.values()],
    employees,
    declaredTotal: null,
    warnings: [],
  };
}

const MODELS = [parseRelacaoBancaria, parseListaSimples];

export function parseReference(filename: string, lines: Line[]): ParsedReference {
  const { state, from } = detectState(filename, lines);
  const detectedModalidade = detectModalidade(filename, lines);
  for (const model of MODELS) {
    const r = model(lines);
    if (r && r.employees.length) return { ...r, state, stateDetectedFrom: from, detectedModalidade };
  }
  return {
    parser: 'nenhum modelo reconhecido',
    state,
    stateDetectedFrom: from,
    detectedModalidade,
    competencia: null,
    dataCredito: null,
    crs: [],
    employees: [],
    declaredTotal: null,
    warnings: ['Nenhum CR/funcionário pôde ser extraído deste arquivo.'],
  };
}

export { normalizeModalidadeBase };
