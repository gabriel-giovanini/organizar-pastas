import { db } from '../db.js';
import { normalizeName, type PastaModalidade } from '../util/text.js';

export type Emp = {
  id: number;
  name: string;
  name_norm: string;
  name_truncated: number;
  cpf: string | null;
  matricula: string | null;
  cr_code: string;
  cr_name: string | null;
  region: string | null;
  modalidade: string;
  pasta_modalidade: PastaModalidade;
  valor_liquido: string | null;
  valor_cents: number | null;
  data_credito: string | null;
  source: string;
  reference_file: string | null;
};

export type Override = {
  name_norm: string;
  cpf: string | null;
  cr_code: string;
  modalidade: string | null;
  cr_name: string | null;
  region: string | null;
};

export type CrInfo = {
  code: string;
  name: string | null;
  region: string | null;
};

type Index = {
  byName: Map<string, Emp[]>;
  byCpf: Map<string, Emp[]>;
  byMatricula: Map<string, Emp[]>;
  byPrefix: Map<string, Emp[]>; // indexado pelos 15 primeiros caracteres para truncamento (base ou comprovante BB)
  byFirstToken: Map<string, Emp[]>;
  crsByCode: Map<string, CrInfo>;
  overrides: Map<string, Override[]>;
  size: number;
  builtAt: number;
};

let index: Index | null = null;
const PREFIX = 15;

export function invalidateIndex() {
  index = null;
}

function push<K, V>(m: Map<K, V[]>, k: K, v: V) {
  const a = m.get(k);
  if (a) a.push(v);
  else m.set(k, [v]);
}

/** Índice em memória da base REGIONAL → CR → FUNCIONÁRIO → PAGAMENTO usado na classificação. */
export function getIndex(): Index {
  if (index) return index;
  const emps = db
    .prepare(
      `SELECT e.id, e.name, e.name_norm, e.name_truncated, e.cpf, e.matricula, e.cr_code,
              e.modalidade, e.pasta_modalidade, e.valor_liquido, e.valor_cents, e.data_credito, e.source,
              c.name AS cr_name, r.name AS region, rf.filename AS reference_file
       FROM employees e
       LEFT JOIN crs c ON c.code = e.cr_code
       LEFT JOIN regions r ON r.id = c.region_id
       LEFT JOIN reference_files rf ON rf.id = e.reference_file_id`,
    )
    .all() as unknown as Emp[];

  const crsRows = db
    .prepare('SELECT c.code, c.name, r.name AS region FROM crs c LEFT JOIN regions r ON r.id = c.region_id')
    .all() as unknown as CrInfo[];
  const crsByCode = new Map<string, CrInfo>();
  for (const c of crsRows) crsByCode.set(c.code, c);

  // Também inclui trabalhadores listados nas páginas do RE (para funcionários que não saíram na Relação Bancária padrão mas constam no RE do CR)
  const existingKeys = new Set(emps.map((e) => `${e.cr_code}|${e.cpf ?? e.name_norm}`));
  const rePages = db
    .prepare(
      `SELECT p.cr_code, p.original_filename, p.workers_json, c.name AS cr_name, r.name AS region
       FROM re_pages p
       LEFT JOIN crs c ON c.code = p.cr_code
       LEFT JOIN regions r ON r.id = c.region_id
       WHERE p.cr_code IS NOT NULL AND p.workers_json IS NOT NULL`,
    )
    .all() as any[];

  for (const rp of rePages) {
    try {
      const workers = JSON.parse(rp.workers_json || '[]') as { name: string; matricula: string | null; cpf: string }[];
      for (const w of workers) {
        const key = `${rp.cr_code}|${w.cpf || normalizeName(w.name)}`;
        if (existingKeys.has(key)) continue;
        existingKeys.add(key);
        const nNorm = normalizeName(w.name);
        emps.push({
          id: 0,
          name: w.name,
          name_norm: nNorm,
          name_truncated: w.name.length >= 30 ? 1 : 0,
          cpf: w.cpf || null,
          matricula: w.matricula || null,
          cr_code: rp.cr_code,
          cr_name: rp.cr_name,
          region: rp.region,
          modalidade: 'MENSAL 1ª JANELA',
          pasta_modalidade: 'MENSAL 1ª JANELA',
          valor_liquido: null,
          valor_cents: null,
          data_credito: null,
          source: 're',
          reference_file: rp.original_filename,
        });
      }
    } catch {
      /* ignore */
    }
  }

  const ix: Index = {
    byName: new Map(),
    byCpf: new Map(),
    byMatricula: new Map(),
    byPrefix: new Map(),
    byFirstToken: new Map(),
    crsByCode,
    overrides: new Map(),
    size: emps.length,
    builtAt: Date.now(),
  };

  for (const e of emps) {
    push(ix.byName, e.name_norm, e);
    if (e.cpf) push(ix.byCpf, e.cpf, e);
    if (e.matricula) push(ix.byMatricula, e.matricula, e);
    if (e.name_norm.length >= PREFIX) {
      push(ix.byPrefix, e.name_norm.slice(0, PREFIX), e);
    }
    push(ix.byFirstToken, e.name_norm.split(' ')[0], e);
  }

  const ovs = db
    .prepare(
      `SELECT o.name_norm, o.cpf, o.cr_code, o.modalidade, c.name AS cr_name, r.name AS region
       FROM overrides o
       LEFT JOIN crs c ON c.code = o.cr_code
       LEFT JOIN regions r ON r.id = c.region_id
       ORDER BY o.id DESC`,
    )
    .all() as unknown as Override[];

  for (const o of ovs) push(ix.overrides, o.name_norm, o);
  index = ix;
  return ix;
}

/**
 * Busca candidatos quando o nome está truncado (na Relação Bancária em 30 chars
 * OU no comprovante do Banco do Brasil em ~30 chars).
 */
export function prefixCandidates(nameNorm: string): Emp[] {
  if (nameNorm.length < PREFIX) return [];
  const ix = getIndex();
  const list = ix.byPrefix.get(nameNorm.slice(0, PREFIX)) ?? [];
  return list.filter((e) => {
    if (nameNorm === e.name_norm) return false;
    // Caso 1: nome na base está truncado em 30 chars e o comprovante traz o nome completo
    if (e.name_truncated && nameNorm.startsWith(e.name_norm)) return true;
    // Caso 2: nome no comprovante (ex: Banco do Brasil) está truncado (~28-30 chars) e a base tem mais caracteres
    if (nameNorm.length >= 27 && e.name_norm.startsWith(nameNorm)) return true;
    // Caso 3: ambos truncados em 28-30 chars com mesmo prefixo de 27+ chars
    if (e.name_truncated && nameNorm.length >= 27 && e.name_norm.slice(0, 27) === nameNorm.slice(0, 27)) return true;
    return false;
  });
}
