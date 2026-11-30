import type { Line, Segment } from '../pdf/extract.js';
import { stripAccentsAligned, isValidCpf, onlyDigits, normalizeName } from '../util/text.js';

/**
 * Motor de extração de comprovantes baseado em rótulos (labels).
 * Cada campo aceita várias grafias de rótulo e o valor pode estar:
 *  (a) no mesmo trecho após ":"; (b) na coluna à direita; (c) na linha de baixo, alinhado ao rótulo.
 * Isso tolera pequenas variações de layout entre bancos/modelos.
 */

type Section = 'favorecido' | 'remetente' | null;
type Kind = 'text' | 'name' | 'date' | 'money' | 'cpf' | 'doc' | 'number';
type FieldDef = { key: string; label: string; kind: Kind; section?: Section; labels: RegExp[] };

const n = (s: string) => stripAccentsAligned(s).toLowerCase();

const FIELDS: FieldDef[] = [
  { key: 'comp_banco', label: 'Nº compromisso banco', kind: 'number', labels: [/^(numero|num\.?|n[º°o]?\.?)?\s*(do\s+)?compromisso\s*(do\s+)?banco/, /^documento\s*(do\s+)?banco/] },
  { key: 'comp_cliente', label: 'Nº compromisso cliente', kind: 'number', labels: [/^(numero|num\.?|n[º°o]?\.?)?\s*(do\s+)?compromisso\s*(do\s+)?cliente/, /^documento\s*(da\s+)?empresa/] },
  { key: 'data_credito', label: 'Data do crédito', kind: 'date', labels: [/^data\s*(do|de|da)?\s*(credito|pagamento|efetivacao|transacao|lancamento)/, /^credito em/] },
  { key: 'valor', label: 'Valor', kind: 'money', labels: [/^valor\s*(do\s+|de\s+)?(credito|pagamento|liquido|pago|total|transferido|\(r\$\))/, /^valor\b/, /^importancia/] },
  { key: 'tipo_servico', label: 'Tipo de serviço', kind: 'text', labels: [/^tipo\s*(de\s+)?(servico|pagamento)/, /^modalidade/, /^finalidade/] },
  { key: 'num_documento', label: 'Número do documento', kind: 'number', labels: [/^(numero|num\.?|n[º°o]?\.?)\s*(do\s+)?documento/, /^documento\s*(banco|n)/, /^n[º°o]?\s*doc\b/, /^autenticacao/] },
  { key: 'favorecido', label: 'Favorecido', kind: 'name', labels: [/^nome\s*(do\s+)?(favorecido|beneficiario|funcionario|empregado)/, /^favorecido\b/, /^beneficiario\b/] },
  { key: 'favorecido', label: 'Favorecido', kind: 'name', section: 'favorecido', labels: [/^nome\b/, /^razao social/] },
  { key: 'cpf', label: 'CPF/CNPJ', kind: 'cpf', section: 'favorecido', labels: [/^cpf\s*\/?\s*(cnpj)?/, /^cnpj\s*\/\s*cpf/, /^documento\b/] },
  { key: 'cpf', label: 'CPF/CNPJ', kind: 'cpf', labels: [/^cpf\s*(do\s+)?(favorecido|beneficiario)/, /^cpf\b(?!\s*\/?\s*cnpj\s*(do\s+)?remetente)/] },
  { key: 'remetente', label: 'Remetente', kind: 'text', section: 'remetente', labels: [/^nome\b/, /^razao social/, /^empresa\b/] },
  { key: 'remetente', label: 'Remetente', kind: 'text', labels: [/^(nome\s+do\s+)?remetente\b(?!\s*$)/, /^empresa pagadora/, /^pagador\b/] },
  { key: 'remetente_doc', label: 'CNPJ remetente', kind: 'doc', section: 'remetente', labels: [/^cnpj\b/, /^cpf\s*\/\s*cnpj/, /^cnpj\s*\/\s*cpf/] },
  { key: 'banco_favorecido', label: 'Banco', kind: 'text', section: 'favorecido', labels: [/^banco\b/] },
  { key: 'agencia_favorecido', label: 'Agência', kind: 'number', section: 'favorecido', labels: [/^agencia\b/] },
  { key: 'conta_favorecido', label: 'Conta', kind: 'number', section: 'favorecido', labels: [/^conta(\s+corrente)?\b/] },
];

const ALL_LABELS = FIELDS.flatMap((f) => f.labels.map((r) => new RegExp(r.source.replace(/^\^/, ''))));
const SECTION_HEADERS: { section: Exclude<Section, null>; re: RegExp }[] = [
  { section: 'remetente', re: /^(dados\s+(do|da)\s+)?(remetente|pagador|empresa pagadora|ordenante)\s*:?\s*$/ },
  { section: 'favorecido', re: /^(dados\s+(do|da)\s+)?(favorecido|beneficiario|recebedor)\s*:?\s*$/ },
];

function isLabel(text: string) {
  const t = n(text).trim();
  return FIELDS.some((f) => f.labels.some((r) => r.test(t) && t.replace(r, '').replace(/[\s:.\-]/g, '') === ''));
}

/** Quebra trechos que contêm vários "Rótulo: valor" juntos (comum em OCR). */
function splitSegments(lines: Line[]): Line[] {
  return lines.map((l) => {
    const segs: Segment[] = [];
    for (const s of l.segments) {
      const t = n(s.text);
      const cuts: number[] = [];
      for (const r of ALL_LABELS) {
        const g = new RegExp(`\\s(${r.source})\\s*:`, 'g');
        let m: RegExpExecArray | null;
        while ((m = g.exec(t))) if (m.index > 0) cuts.push(m.index + 1);
      }
      const uniq = [...new Set(cuts)].sort((a, b) => a - b);
      if (!uniq.length) { segs.push(s); continue; }
      const width = (s.x2 - s.x) / Math.max(1, s.text.length);
      let start = 0;
      for (const c of [...uniq, s.text.length]) {
        const part = s.text.slice(start, c).trim();
        if (part) segs.push({ x: s.x + start * width, x2: s.x + c * width, text: part });
        start = c;
      }
    }
    return { ...l, segments: segs };
  });
}

function findSections(lines: Line[]) {
  const marks: { idx: number; section: Exclude<Section, null> }[] = [];
  lines.forEach((l, idx) => {
    for (const seg of l.segments) {
      const t = n(seg.text).trim();
      for (const h of SECTION_HEADERS) if (h.re.test(t)) marks.push({ idx, section: h.section });
    }
  });
  const ranges: Record<string, [number, number][]> = { favorecido: [], remetente: [] };
  marks.forEach((m, i) => ranges[m.section].push([m.idx, i + 1 < marks.length ? marks[i + 1].idx : lines.length]));
  return ranges;
}

function cleanValue(kind: Kind, raw: string): string | null {
  const v = raw.replace(/^[\s:.\-–]+/, '').trim();
  if (!v) return null;
  switch (kind) {
    case 'date': return v.match(/\d{2}[\/.-]\d{2}[\/.-]\d{4}/)?.[0].replace(/[.-]/g, '/') ?? null;
    case 'money': {
      const m = v.match(/(?:R\$\s*)?(\d{1,3}(?:\.\d{3})*,\d{2}|\d+,\d{2})/);
      return m ? m[1] : null;
    }
    case 'cpf': {
      const m = v.match(/([\d*]{3}\.?[\d*]{3}\.?[\d*]{3}-?[\d*]{2})(?![\d\/])/) ;
      return m ? m[1] : null;
    }
    case 'doc': return v.match(/\d{2}\.?\d{3}\.?\d{3}\/?\d{4}-?\d{2}|\d{3}\.?\d{3}\.?\d{3}-?\d{2}/)?.[0] ?? null;
    case 'number': return v.match(/[A-Z0-9][A-Z0-9.\-\/]*\d[A-Z0-9.\-\/]*/i)?.[0] ?? null;
    case 'name': {
      const cut = v.split(/\s{2,}|\s(?=cpf|cnpj|banco|ag[eê]ncia|conta)\b/i)[0];
      const name = cut.replace(/[^A-Za-zÀ-ÿ' ]+.*$/, '').trim();
      return normalizeName(name).split(' ').length >= 2 ? name.replace(/\s+/g, ' ') : null;
    }
    default: return v.length > 120 ? v.slice(0, 120) : v;
  }
}

type Found = { value: string; line: number; how: string };

function findField(lines: Line[], def: FieldDef, range: [number, number] | null): Found[] {
  const results: Found[] = [];
  const [from, to] = range ?? [0, lines.length];
  for (let li = from; li < to; li++) {
    const line = lines[li];
    for (let si = 0; si < line.segments.length; si++) {
      const seg = line.segments[si];
      const t = n(seg.text);
      for (const re of def.labels) {
        const m = t.match(re);
        if (!m) continue;
        const rest = seg.text.slice(m[0].length);
        let v = cleanValue(def.kind, rest);
        if (v) { results.push({ value: v, line: li, how: 'mesma linha' }); break; }
        if (rest.replace(/[\s:.\-]/g, '').length > 0 && def.kind !== 'text') {
          // há texto após o rótulo mas não é um valor válido → tenta vizinhos mesmo assim
        }
        const next = line.segments[si + 1];
        if (next && !isLabel(next.text)) {
          v = cleanValue(def.kind, next.text);
          if (v) { results.push({ value: v, line: li, how: 'coluna à direita' }); break; }
        }
        for (let k = 1; k <= 2 && li + k < lines.length; k++) {
          const below = lines[li + k].segments
            .filter((s) => s.x2 >= seg.x - 15 && s.x <= seg.x2 + 80 && !isLabel(s.text))
            .sort((a, b) => Math.abs(a.x - seg.x) - Math.abs(b.x - seg.x));
          const b = below[0];
          if (b) {
            v = cleanValue(def.kind, b.text);
            if (v) { results.push({ value: v, line: li + k, how: 'linha abaixo' }); break; }
          }
        }
        break;
      }
    }
  }
  return results;
}

export type ExtractedReceipt = {
  model: string;
  isReceipt: boolean;
  isPayroll: boolean;
  fields: Record<string, string | null>;
  fieldSources: Record<string, string>;
  cpfDigits: string | null; // 11 dígitos ou com *
  cpfValid: boolean | null;
  conflicts: string[];
  extractionScore: number;
};

export function extractReceipt(rawLines: Line[]): ExtractedReceipt {
  const lines = splitSegments(rawLines);
  const full = n(lines.map((l) => l.text).join('\n'));
  const sections = findSections(lines);
  const fields: Record<string, string | null> = {};
  const sources: Record<string, string> = {};
  const all: Record<string, Found[]> = {};

  for (const def of FIELDS) {
    if (fields[def.key]) continue;
    const ranges = def.section ? sections[def.section] : [null];
    for (const r of ranges) {
      const found = findField(lines, def, r);
      if (found.length) {
        all[def.key] = [...(all[def.key] ?? []), ...found];
        if (!fields[def.key]) {
          fields[def.key] = found[0].value;
          sources[def.key] = `${def.section ? `seção ${def.section}, ` : ''}${found[0].how}`;
        }
      }
    }
  }

  const conflicts: string[] = [];
  // Fallback de CPF: único CPF válido no documento fora da seção do remetente
  if (!fields.cpf) {
    const remRanges = sections.remetente;
    const cpfs = new Set<string>();
    lines.forEach((l, i) => {
      if (remRanges.some(([a, b]) => i >= a && i < b)) return;
      for (const m of l.text.matchAll(/(?<![\d\/.])(\d{3}\.\d{3}\.\d{3}-\d{2}|\*{3}\.\d{3}\.\d{3}-\*{2})(?![\d\/])/g)) cpfs.add(m[1]);
    });
    if (cpfs.size === 1) { fields.cpf = [...cpfs][0]; sources.cpf = 'padrão de CPF no texto'; }
    else if (cpfs.size > 1) conflicts.push(`Mais de um CPF encontrado no documento (${cpfs.size})`);
  }

  const favs = new Set((all.favorecido ?? []).map((f) => normalizeName(f.value)));
  if (favs.size > 1) {
    const arr = [...favs];
    const nested = arr.every((a) => arr.some((b) => b !== a && (b.startsWith(a) || a.startsWith(b))));
    if (!nested) conflicts.push(`Mais de um favorecido no documento (${[...favs].join(' / ')})`);
  }
  const cpfSet = new Set((all.cpf ?? []).map((f) => f.value.replace(/[^\d*]/g, '')).filter((v) => v.length === 11));
  if (cpfSet.size > 1) conflicts.push('CPFs diferentes no mesmo documento');

  let cpfDigits: string | null = null;
  let cpfValid: boolean | null = null;
  if (fields.cpf) {
    const d = fields.cpf.replace(/[^\d*]/g, '');
    if (d.length === 11) {
      cpfDigits = d;
      if (/^\d{11}$/.test(d)) {
        cpfValid = isValidCpf(d);
        if (!cpfValid) conflicts.push('CPF extraído com dígito verificador inválido (possível erro de leitura)');
      }
    } else if (onlyDigits(d).length === 14) {
      cpfDigits = null; // favorecido pessoa jurídica
      fields.cnpj_favorecido = fields.cpf;
    }
  }

  // Santander: "No. compromisso cliente" frequentemente traz "<CR>-<CPF>" (ex: 07007385-06933044564)
  // ou "<PREFIXO_MODALIDADE><PROCESSO><MATRICULA>" (ex: SM09001246999888651, FE09001106499976213)
  if (fields.comp_cliente) {
    const crCpfMatch = fields.comp_cliente.match(/^(\d{6,10})-(\d{11})$/);
    if (crCpfMatch && isValidCpf(crCpfMatch[2])) {
      fields.cr_hint = crCpfMatch[1];
      if (!cpfDigits || cpfDigits.includes('*')) {
        // Verifica compatibilidade se o CPF impresso estava mascarado
        const compatible = !cpfDigits || cpfDigits.split('').every((ch, idx) => ch === '*' || ch === crCpfMatch[2][idx]);
        if (compatible) {
          cpfDigits = crCpfMatch[2];
          cpfValid = true;
          sources.cpf = 'extraído do compromisso cliente';
        }
      }
    } else {
      const modMatMatch = fields.comp_cliente.match(/^(SM|FE|AD|13)\d*(\d{8})$/i);
      if (modMatMatch) {
        const prefix = modMatMatch[1].toUpperCase();
        fields.modalidade_hint = prefix === 'FE' ? 'FÉRIAS' : prefix === 'AD' ? 'ADIANTAMENTO' : prefix === '13' ? '13o' : 'MENSAL';
        fields.matricula_hint = modMatMatch[2];
      }
    }
  }

  const isReceipt = /comprovante|credito ao favorecido|transferencia|pagamento|favorecido/.test(full);
  const isPayroll = /folha de pagamento|salario|folha/.test(full);
  let model = 'Comprovante genérico (rótulos)';
  if (/comprovante de credito ao favorecido/.test(full)) model = 'Santander - Comprovante de Crédito ao Favorecido';
  else if (/auto-atendimento.*comprovante|documento empresa/.test(full)) model = 'Banco do Brasil - Comprovante de Pagamento';
  else if (/comprovante de (transferencia|pagamento)/.test(full)) model = 'Comprovante de transferência/pagamento';

  const keys = ['favorecido', 'cpf', 'data_credito', 'valor', 'num_documento', 'comp_banco'];
  const extractionScore = keys.filter((k) => fields[k]).length / keys.length;

  return { model, isReceipt, isPayroll, fields, fieldSources: sources, cpfDigits, cpfValid, conflicts, extractionScore };
}

