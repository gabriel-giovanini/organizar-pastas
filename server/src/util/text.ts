/** Remove acentos preservando 1 caractere por caractere (mantém índices alinhados). */
export function stripAccentsAligned(s: string): string {
  let out = '';
  for (const ch of s) {
    const base = ch.normalize('NFD')[0] ?? ch;
    out += base.length === ch.length ? base : ch;
  }
  return out;
}

/** Normalização de nomes de pessoas: maiúsculas, sem acentos, sem pontuação, espaços simples. */
export function normalizeName(s: string | null | undefined): string {
  if (!s) return '';
  return s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase()
    .replace(/[^A-Z ]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Normalização para nomes de pastas (ZIP / sistema de arquivos). */
export function folderName(s: string): string {
  return (
    s
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toUpperCase()
      .replace(/[^A-Z0-9]+/g, '_')
      .replace(/^_+|_+$/g, '') || 'SEM_NOME'
  );
}

export function onlyDigits(s: string | null | undefined): string {
  return (s ?? '').replace(/\D+/g, '');
}

export function isValidCpf(cpfRaw: string): boolean {
  const cpf = onlyDigits(cpfRaw);
  if (cpf.length !== 11 || /^(\d)\1{10}$/.test(cpf)) return false;
  const calc = (len: number) => {
    let sum = 0;
    for (let i = 0; i < len; i++) sum += Number(cpf[i]) * (len + 1 - i);
    const r = (sum * 10) % 11;
    return r === 10 ? 0 : r;
  };
  return calc(9) === Number(cpf[9]) && calc(10) === Number(cpf[10]);
}

export function formatCpf(cpf: string): string {
  const d = onlyDigits(cpf);
  if (d.length !== 11) return cpf;
  return `${d.slice(0, 3)}.${d.slice(3, 6)}.${d.slice(6, 9)}-${d.slice(9)}`;
}

/** Mascara CPF conforme boas práticas da LGPD: ***.456.789-** */
export function maskCpf(cpf: string | null | undefined): string | null {
  if (!cpf) return null;
  const d = cpf.replace(/[^\d*]/g, '');
  if (d.length !== 11) return cpf;
  return `***.${d.slice(3, 6)}.${d.slice(6, 9)}-**`;
}

/** Similaridade (0..1) baseada na distância de Levenshtein. */
export function similarity(a: string, b: string): number {
  if (a === b) return 1;
  const m = a.length, n = b.length;
  if (!m || !n) return 0;
  let prev = new Array(n + 1);
  let cur = new Array(n + 1);
  for (let j = 0; j <= n; j++) prev[j] = j;
  for (let i = 1; i <= m; i++) {
    cur[0] = i;
    for (let j = 1; j <= n; j++) {
      const cost = a.charCodeAt(i - 1) === b.charCodeAt(j - 1) ? 0 : 1;
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + cost);
    }
    [prev, cur] = [cur, prev];
  }
  return 1 - prev[n] / Math.max(m, n);
}

/** Converte "05/10/2026" -> "2026-10-05". */
export function brDateToIso(s: string | null | undefined): string | null {
  const m = (s ?? '').match(/(\d{2})[\/.-](\d{2})[\/.-](\d{4})/);
  return m ? `${m[3]}-${m[2]}-${m[1]}` : null;
}

/**
 * Formata o nome do arquivo no padrão solicitado:
 * NOME_DD-MM-YYYY_R$VALOR.PDF
 * Exemplo: LEONARDO_SANTANA_DE_BRITO_10-09-2026_R$6330,31.PDF
 */
export function formatPaymentFileName(
  favorecido: string | null | undefined,
  dataCredito: string | null | undefined,
  valor: string | null | undefined,
  fallbackOriginalName?: string | null
): string {
  // 1. Nome do Favorecido em maiúsculas com _
  let nome = '';
  let rawFav = favorecido ? favorecido.trim() : '';

  // Se o nome extraído estiver truncado (~28-30 caracteres, comum em BB e Relação Bancária)
  // e o nome do arquivo original contiver o nome completo começando pelo mesmo prefixo, recupera o nome completo
  if (rawFav && rawFav.length >= 27 && fallbackOriginalName) {
    const baseOrig = fallbackOriginalName
      .replace(/\.[^/.]+$/, '')
      .replace(/_\d{2}-\d{2}-\d{4}.*$/, '')
      .replace(/_/g, ' ')
      .trim();
    const normFav = normalizeName(rawFav);
    const normOrig = normalizeName(baseOrig);
    if (normOrig.length > normFav.length && normOrig.startsWith(normFav) && /^[A-Z ]+$/.test(normOrig)) {
      rawFav = normOrig;
    }
  }

  if (rawFav) {
    nome = rawFav
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toUpperCase()
      .replace(/[^A-Z0-9]+/g, '_')
      .replace(/^_+|_+$/g, '');
  }
  if (!nome && fallbackOriginalName) {
    const base = fallbackOriginalName.replace(/\.[^/.]+$/, '');
    nome = base
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toUpperCase()
      .replace(/[^A-Z0-9]+/g, '_')
      .replace(/^_+|_+$/g, '');
  }
  if (!nome) nome = 'SEM_NOME';

  // 2. Data no padrão DD-MM-YYYY
  let dataStr = 'SEM_DATA';
  if (dataCredito) {
    const mIso = dataCredito.match(/(\d{4})-(\d{2})-(\d{2})/);
    const mBr = dataCredito.match(/(\d{2})[\/.-](\d{2})[\/.-](\d{4})/);
    if (mBr) {
      dataStr = `${mBr[1]}-${mBr[2]}-${mBr[3]}`;
    } else if (mIso) {
      dataStr = `${mIso[3]}-${mIso[2]}-${mIso[1]}`;
    }
  }

  // 3. Valor no padrão R$6330,31
  let valorStr = 'SEM_VALOR';
  if (valor) {
    const clean = valor.replace(/[R$\s]/g, '').replace(/\./g, '').trim();
    if (clean) {
      const formatted = clean.includes(',') ? clean : `${clean},00`;
      valorStr = `R$${formatted}`;
    }
  }

  return `${nome}_${dataStr}_${valorStr}.PDF`;
}

export const BR_STATES: { uf: string; name: string }[] = [
  { uf: 'AC', name: 'ACRE' }, { uf: 'AL', name: 'ALAGOAS' }, { uf: 'AP', name: 'AMAPA' },
  { uf: 'AM', name: 'AMAZONAS' }, { uf: 'BA', name: 'BAHIA' }, { uf: 'CE', name: 'CEARA' },
  { uf: 'DF', name: 'DISTRITO FEDERAL' }, { uf: 'ES', name: 'ESPIRITO SANTO' }, { uf: 'GO', name: 'GOIAS' },
  { uf: 'MA', name: 'MARANHAO' }, { uf: 'MT', name: 'MATO GROSSO' }, { uf: 'MS', name: 'MATO GROSSO DO SUL' },
  { uf: 'MG', name: 'MINAS GERAIS' }, { uf: 'PA', name: 'PARA' }, { uf: 'PB', name: 'PARAIBA' },
  { uf: 'PR', name: 'PARANA' }, { uf: 'PE', name: 'PERNAMBUCO' }, { uf: 'PI', name: 'PIAUI' },
  { uf: 'RJ', name: 'RIO DE JANEIRO' }, { uf: 'RN', name: 'RIO GRANDE DO NORTE' }, { uf: 'RS', name: 'RIO GRANDE DO SUL' },
  { uf: 'RO', name: 'RONDONIA' }, { uf: 'RR', name: 'RORAIMA' }, { uf: 'SC', name: 'SANTA CATARINA' },
  { uf: 'SP', name: 'SAO PAULO' }, { uf: 'SE', name: 'SERGIPE' }, { uf: 'TO', name: 'TOCANTINS' },
];

const PRETTY: Record<string, string> = {
  AMAPA: 'AMAPÁ', CEARA: 'CEARÁ', 'ESPIRITO SANTO': 'ESPÍRITO SANTO', GOIAS: 'GOIÁS', MARANHAO: 'MARANHÃO',
  PARA: 'PARÁ', PARAIBA: 'PARAÍBA', PARANA: 'PARANÁ', PIAUI: 'PIAUÍ', RONDONIA: 'RONDÔNIA', 'SAO PAULO': 'SÃO PAULO',
};
export const prettyState = (n: string) => PRETTY[n] ?? n;

const SMALL_WORDS = new Set(['da', 'de', 'do', 'das', 'dos', 'e']);

function titleCasePt(s: string): string {
  return s
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean)
    .map((w, i) => (i > 0 && SMALL_WORDS.has(w) ? w : w.charAt(0).toUpperCase() + w.slice(1)))
    .join(' ');
}

/**
 * Normaliza o nome de uma Regional para exibição e estrutura de pastas:
 * Ex.: "BAHIA" -> "Regional Bahia", "REGIONAL SAO PAULO" -> "Regional São Paulo"
 */
export function formatRegionalName(raw: string | null | undefined): string {
  if (!raw || !raw.trim()) return 'Regional Não Definida';
  const norm = normalizeName(raw).replace(/^REGIONAL\s+/i, '').trim();
  if (!norm || norm === 'REGIAO NAO DEFINIDA' || norm === 'NAO DEFINIDA') return 'Regional Não Definida';
  const pretty = prettyState(norm);
  return `Regional ${titleCasePt(pretty)}`;
}

/**
 * Formata o nome da pasta de um CR conforme padrão obrigatório:
 * CR.<NUMERO_DO_CR>-<NOME_DA_EMPRESA>
 */
export function formatCrFolderName(code: string, companyName?: string | null): string {
  const cleanCode = String(code ?? '')
    .trim()
    .replace(/^CR[._\-\s]*/i, '')
    .replace(/[\\/:*?"<>|\s]+/g, '');
  const cleanCompany = String(companyName ?? '')
    .trim()
    .toUpperCase()
    .replace(/[\\/:*?"<>|]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!cleanCompany || cleanCompany === cleanCode || cleanCompany === `CR.${cleanCode}`) {
    return `CR.${cleanCode}`;
  }
  return `CR.${cleanCode}-${cleanCompany}`;
}

export type ModalidadeBase = 'MENSAL 1ª JANELA' | 'MENSAL 2ª JANELA' | 'ADIANTAMENTO' | 'FÉRIAS' | '13º';
export type PastaModalidade = 'MENSAL 1ª JANELA' | 'MENSAL 2ª JANELA' | 'ADIANTAMENTO' | 'FÉRIAS' | '13o';

export function normalizeModalidadeBase(raw: string | null | undefined): ModalidadeBase {
  const u = normalizeName(raw ?? '');
  if (u.includes('2') && u.includes('JANELA')) return 'MENSAL 2ª JANELA';
  if (u.includes('1') && u.includes('JANELA')) return 'MENSAL 1ª JANELA';
  if (u.includes('ADIANTAMENTO') || u.includes('ADTO') || u === 'AD') return 'ADIANTAMENTO';
  if (u.includes('FERIAS') || u === 'FE') return 'FÉRIAS';
  if (u.includes('13') || u.includes('DECIMO') || String(raw).includes('13')) return '13º';
  return 'MENSAL 1ª JANELA';
}

export function modalidadeToFolder(mod: string | null | undefined): PastaModalidade {
  const m = normalizeModalidadeBase(mod);
  if (m === 'MENSAL 2ª JANELA') return 'MENSAL 2ª JANELA';
  if (m === 'MENSAL 1ª JANELA') return 'MENSAL 1ª JANELA';
  if (m === 'ADIANTAMENTO') return 'ADIANTAMENTO';
  if (m === 'FÉRIAS') return 'FÉRIAS';
  if (m === '13º') return '13o';
  return 'MENSAL 1ª JANELA';
}

export function parseMoneyCents(val: string | null | undefined): number | null {
  if (!val) return null;
  const clean = val.replace(/[R$\s]/g, '').replace(/\./g, '').replace(',', '.').trim();
  const num = Number(clean);
  if (!Number.isFinite(num)) return null;
  return Math.round(num * 100);
}


