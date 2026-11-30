import { getIndex, prefixCandidates, type Emp } from './index.js';
import {
  modalidadeToFolder,
  normalizeName,
  onlyDigits,
  parseMoneyCents,
  similarity,
  type PastaModalidade,
} from '../util/text.js';
import { db, type Settings } from '../db.js';

export type MatchCandidate = {
  employeeId?: number;
  name: string;
  cpfMatch: 'igual' | 'divergente' | 'parcial' | 'nao_verificavel';
  crCode: string;
  crName: string | null;
  region: string | null;
  modalidade: PastaModalidade | null;
  valorLiquido: string | null;
  similarity: number;
  source: string;
  referenceFile: string | null;
};

export type MatchResult = {
  status: 'organizado' | 'revisao' | 'nao_identificado' | 'fora_da_base';
  crCode: string | null;
  modalidade: PastaModalidade | null;
  employeeId: number | null;
  employeeName: string | null;
  confidence: number;
  reason: string;
  method: string;
  steps: { label: string; ok: boolean | null; detail: string }[];
  candidates: MatchCandidate[];
};

export type ExtractedForMatch = {
  favorecido: string | null;
  cpf: string | null; // dígitos (11) ou máscara com * (ex.: ***456789**)
  valor?: string | null;
  dataCredito?: string | null;
  crHint?: string | null;
  modalidadeHint?: string | null;
  matriculaHint?: string | null;
  extractionMethod: string;
  conflicts: string[];
};

function cpfRelation(docCpf: string | null, empCpf: string | null): MatchCandidate['cpfMatch'] {
  if (!docCpf || !empCpf) return 'nao_verificavel';
  if (/^\d{11}$/.test(docCpf)) return docCpf === empCpf ? 'igual' : 'divergente';
  if (docCpf.length === 11) {
    let visible = 0;
    for (let i = 0; i < 11; i++) {
      if (docCpf[i] === '*') continue;
      visible++;
      if (docCpf[i] !== empCpf[i]) return 'divergente';
    }
    return visible >= 5 ? 'parcial' : 'nao_verificavel';
  }
  return 'nao_verificavel';
}

const toCand = (e: Emp, docCpf: string | null, sim: number): MatchCandidate => ({
  employeeId: e.id,
  name: e.name,
  cpfMatch: cpfRelation(docCpf, e.cpf),
  crCode: e.cr_code,
  crName: e.cr_name,
  region: e.region,
  modalidade: e.pasta_modalidade,
  valorLiquido: e.valor_liquido,
  similarity: Math.round(sim * 100) / 100,
  source: e.source,
  referenceFile: e.reference_file,
});

function uniqueByCr(c: MatchCandidate[]) {
  const m = new Map<string, MatchCandidate>();
  for (const x of c) if (!m.has(x.crCode)) m.set(x.crCode, x);
  return [...m.values()];
}

function pickBestCompleteName(favorecido: string | null, empName: string | null): string | null {
  if (!favorecido && !empName) return null;
  if (!favorecido) return empName;
  if (!empName) return favorecido;
  const fNorm = normalizeName(favorecido);
  const eNorm = normalizeName(empName);
  return eNorm.length >= fNorm.length ? empName : favorecido;
}

/**
 * Determina a modalidade de pagamento (MENSAL, ADIANTAMENTO, FÉRIAS, 13o)
 * cruzando as bases em que o funcionário consta no CR com o valor do comprovante,
 * a data do crédito e o código de compromisso bancário.
 */
function resolveModalidadeForCr(
  crEmps: Emp[],
  docCents: number | null,
  dataCredito: string | null | undefined,
  modalidadeHint: string | null | undefined,
): {
  modalidade: PastaModalidade | null;
  matchedEmp: Emp;
  detail: string;
  ambiguous: boolean;
} {
  const hintFolder = modalidadeHint ? modalidadeToFolder(modalidadeHint) : null;

  // 1. Valor exato na base de referência (critério mais forte de modalidade)
  if (docCents !== null) {
    const byVal = crEmps.filter((e) => e.valor_cents !== null && e.valor_cents === docCents);
    if (byVal.length > 0) {
      const valMods = [...new Set(byVal.map((e) => e.pasta_modalidade))];
      if (valMods.length === 1) {
        return {
          modalidade: valMods[0],
          matchedEmp: byVal[0],
          detail: `${valMods[0]} (confirmado pelo valor exato R$ ${byVal[0].valor_liquido} na base)`,
          ambiguous: false,
        };
      }
      // Se houver empate de valor entre duas modalidades, usa o hint ou a data de crédito
      if (hintFolder && valMods.includes(hintFolder)) {
        const chosen = byVal.find((e) => e.pasta_modalidade === hintFolder)!;
        return {
          modalidade: hintFolder,
          matchedEmp: chosen,
          detail: `${hintFolder} (valor R$ ${chosen.valor_liquido} + prefixo do compromisso)`,
          ambiguous: false,
        };
      }
      if (dataCredito) {
        const byDate = byVal.filter((e) => e.data_credito === dataCredito);
        const dateMods = [...new Set(byDate.map((e) => e.pasta_modalidade))];
        if (dateMods.length === 1) {
          return {
            modalidade: dateMods[0],
            matchedEmp: byDate[0],
            detail: `${dateMods[0]} (valor + data de crédito ${dataCredito})`,
            ambiguous: false,
          };
        }
      }
    }
  }

  // 2. Hint explícito no compromisso cliente (ex.: SM = MENSAL, FE = FÉRIAS, AD = ADIANTAMENTO)
  if (hintFolder) {
    const byHint = crEmps.filter((e) => e.pasta_modalidade === hintFolder);
    if (byHint.length > 0) {
      return {
        modalidade: hintFolder,
        matchedEmp: byHint[0],
        detail: `${hintFolder} (identificado pelo código de compromisso e base ${hintFolder})`,
        ambiguous: false,
      };
    }
  }

  // 3. Data de crédito idêntica à declarada na base daquela modalidade
  if (dataCredito) {
    const byDate = crEmps.filter((e) => e.data_credito && e.data_credito === dataCredito);
    const dateMods = [...new Set(byDate.map((e) => e.pasta_modalidade))];
    if (dateMods.length === 1) {
      return {
        modalidade: dateMods[0],
        matchedEmp: byDate[0],
        detail: `${dateMods[0]} (confirmado pela data de crédito ${dataCredito} da base)`,
        ambiguous: false,
      };
    }
  }

  // 4. Funcionário consta em apenas uma modalidade neste CR
  const allMods = [...new Set(crEmps.map((e) => e.pasta_modalidade))];
  if (allMods.length === 1) {
    return {
      modalidade: allMods[0],
      matchedEmp: crEmps[0],
      detail: `${allMods[0]} (modalidade única do funcionário na base do CR)`,
      ambiguous: false,
    };
  }

  // 5. Se consta em múltiplas modalidades e nem valor, data ou compromisso desempatam -> revisão manual
  return {
    modalidade: null,
    matchedEmp: crEmps[0],
    detail: `Funcionário consta em múltiplas modalidades (${allMods.join(', ')}) sem desempate pelo valor`,
    ambiguous: true,
  };
}

/**
 * Classificação de Comprovantes:
 * Prioridade obrigatória (Seção 4 do Prompt):
 * 1. CPF, quando disponível nas bases e no comprovante.
 * 2. Nome completo normalizado, quando o CPF não estiver disponível.
 * 3. Outros dados auxiliares (matrícula, valor de referência, data, compromisso), quando confiáveis.
 */
export function matchDocument(doc: ExtractedForMatch, settings: Settings): MatchResult {
  const ix = getIndex();
  const steps: MatchResult['steps'] = [];
  const nameNorm = normalizeName(doc.favorecido);
  const cpf = doc.cpf ? doc.cpf.replace(/[^\d*]/g, '') : null;
  const cpfFull = cpf && /^\d{11}$/.test(cpf) ? cpf : null;
  const docCents = parseMoneyCents(doc.valor);
  const threshold = settings.confidenceThreshold / 100;

  const out = (status: MatchResult['status'], reason: string, extra: Partial<MatchResult> = {}): MatchResult => ({
    status,
    reason,
    crCode: null,
    modalidade: null,
    employeeId: null,
    employeeName: doc.favorecido ?? null,
    confidence: 0,
    method: '—',
    steps,
    candidates: [],
    ...extra,
  });

  steps.push({ label: 'Favorecido extraído', ok: !!nameNorm, detail: doc.favorecido ?? 'não encontrado no documento' });
  steps.push({
    label: 'CPF extraído',
    ok: cpf ? true : null,
    detail: cpf ? (cpfFull ? 'CPF completo (11 dígitos)' : 'CPF parcialmente mascarado') : 'não encontrado',
  });

  if (ix.size === 0 && ix.overrides.size === 0) {
    return out('nao_identificado', 'Base de referência ainda não carregada (nenhum arquivo-base ou cadastro de funcionários).');
  }
  if (!nameNorm && !cpf) {
    return out('nao_identificado', 'Não foi possível extrair o nome do favorecido nem o CPF do documento.');
  }
  if (doc.conflicts.length) {
    steps.push({ label: 'Consistência do documento', ok: false, detail: doc.conflicts.join('; ') });
  }

  // 0) Vínculos confirmados manualmente em revisões anteriores (aprendizado)
  const ovs = (ix.overrides.get(nameNorm) ?? []).filter((o) => !o.cpf || !cpfFull || o.cpf === cpfFull);
  if (nameNorm && ovs.length) {
    const crs = [...new Set(ovs.map((o) => o.cr_code))];
    if (crs.length === 1) {
      const o = ovs[0];
      const mod: PastaModalidade = o.modalidade ? modalidadeToFolder(o.modalidade) : 'MENSAL 1ª JANELA';
      steps.push({ label: 'Vínculo confirmado em revisão anterior', ok: true, detail: `CR ${o.cr_code} – ${mod}` });
      const conf = doc.conflicts.length ? 0.7 : 0.98;
      const c: MatchCandidate = {
        name: doc.favorecido!,
        cpfMatch: o.cpf && cpfFull ? 'igual' : 'nao_verificavel',
        crCode: o.cr_code,
        crName: o.cr_name,
        region: o.region,
        modalidade: mod,
        valorLiquido: doc.valor ?? null,
        similarity: 1,
        source: 'revisao-manual',
        referenceFile: null,
      };
      if (conf < threshold) {
        return out('revisao', `Documento com informações conflitantes: ${doc.conflicts.join('; ')}`, {
          candidates: [c],
          confidence: conf,
          method: 'vínculo manual',
        });
      }
      return out('organizado', 'Classificado por vínculo confirmado manualmente em revisão anterior.', {
        crCode: o.cr_code,
        modalidade: mod,
        employeeName: doc.favorecido,
        confidence: conf,
        method: 'vínculo manual',
        candidates: [c],
      });
    }
  }

  // 1) PRIORIDADE 1: Busca por CPF completo (11 dígitos) quando disponível na base e no comprovante
  let emps: Emp[] = [];
  let method = '';
  let base = 0.9;

  if (cpfFull) {
    const byCpf = ix.byCpf.get(cpfFull) ?? [];
    if (byCpf.length > 0) {
      // Verifica se o nome no comprovante é compatível com o(s) registro(s) do CPF
      const compatibleByCpf = byCpf.filter((e) => {
        if (!nameNorm) return true;
        if (e.name_norm === nameNorm) return true;
        if (e.name_truncated && nameNorm.startsWith(e.name_norm)) return true;
        if (nameNorm.length >= 27 && e.name_norm.startsWith(nameNorm)) return true;
        return similarity(nameNorm, e.name_norm) >= 0.75;
      });
      if (compatibleByCpf.length > 0) {
        emps = compatibleByCpf;
        method = 'CPF exato (11 dígitos)';
        base = 0.96;
      } else {
        // CPF existe na base, mas o nome é totalmente diferente -> alerta de conflito para revisão!
        const cands = uniqueByCr(byCpf.map((e) => toCand(e, cpf, similarity(nameNorm, e.name_norm))));
        steps.push({ label: 'Consulta por CPF', ok: false, detail: `CPF pertence a "${byCpf[0].name}", divergente de "${doc.favorecido}"` });
        return out(
          'revisao',
          `Conflito de identificação: o CPF do comprovante pertence a "${byCpf[0].name}", mas o favorecido extraído é "${doc.favorecido}". Confirme manualmente.`,
          { candidates: cands, confidence: 0.5, method: 'CPF (divergência de nome)' },
        );
      }
    }
  }

  // 2) PRIORIDADE 2: Busca pelo Nome Completo Normalizado (exato ou truncado em 30 chars)
  if (emps.length === 0 && nameNorm) {
    emps = ix.byName.get(nameNorm) ?? [];
    if (emps.length > 0) {
      method = 'nome completo normalizado (exato)';
      base = 0.91;
    } else {
      emps = prefixCandidates(nameNorm);
      if (emps.length > 0) {
        method = 'nome completo (tratamento de truncamento 30 caracteres)';
        base = 0.88;
      }
    }
  }

  // 3) PRIORIDADE 3: Dados auxiliares (matrícula no compromisso cliente OU CR+CPF explícito no compromisso cliente Santander)
  if (emps.length === 0 && doc.matriculaHint) {
    const byMat = ix.byMatricula.get(doc.matriculaHint) ?? [];
    const compatMat = byMat.filter((e) => !nameNorm || similarity(nameNorm, e.name_norm) >= 0.75 || e.name_norm.startsWith(nameNorm.slice(0, 15)));
    if (compatMat.length > 0) {
      emps = compatMat;
      method = 'matrícula + nome confirmado';
      base = 0.89;
    }
  }

  if (emps.length === 0 && doc.crHint && cpfFull && nameNorm) {
    const crInfo = ix.crsByCode.get(doc.crHint);
    if (crInfo && crInfo.region) {
      emps = [
        {
          id: 0,
          name: doc.favorecido!,
          name_norm: nameNorm,
          name_truncated: 0,
          cpf: cpfFull,
          matricula: null,
          cr_code: crInfo.code,
          cr_name: crInfo.name,
          region: crInfo.region,
          modalidade: doc.modalidadeHint ?? 'MENSAL 1ª JANELA',
          pasta_modalidade: doc.modalidadeHint ? modalidadeToFolder(doc.modalidadeHint) : 'MENSAL 1ª JANELA',
          valor_liquido: doc.valor ?? null,
          valor_cents: docCents,
          data_credito: doc.dataCredito ?? null,
          source: 'compromisso-cliente',
          reference_file: null,
        },
      ];
      method = `compromisso cliente (CR ${doc.crHint} + CPF ${cpfFull})`;
      base = 0.92;
    } else {
      return out(
        'revisao',
        `O compromisso do cliente no comprovante indica o CR ${doc.crHint} (CPF ${cpfFull}), porém este CR ainda não consta nas bases ou no RE carregado. Confirme manualmente.`,
        {
          crCode: doc.crHint,
          modalidade: doc.modalidadeHint ? modalidadeToFolder(doc.modalidadeHint) : 'MENSAL 1ª JANELA',
          employeeName: doc.favorecido,
          confidence: 0.75,
          method: 'compromisso cliente (sugestão)',
          candidates: [
            {
              name: doc.favorecido!,
              cpfMatch: 'igual',
              crCode: doc.crHint,
              crName: crInfo?.name ?? null,
              region: crInfo?.region ?? null,
              modalidade: doc.modalidadeHint ? modalidadeToFolder(doc.modalidadeHint) : 'MENSAL 1ª JANELA',
              valorLiquido: doc.valor ?? null,
              similarity: 1,
              source: 'compromisso-cliente',
              referenceFile: null,
            },
          ],
        },
      );
    }
  }

  steps.push({
    label: 'Consulta à base de funcionários',
    ok: emps.length > 0,
    detail: emps.length ? `${emps.length} registro(s) encontrado(s) por ${method}` : 'não localizado nos arquivos-base',
  });

  if (emps.length === 0) {
    // Nomes semelhantes -> apenas sugestão para revisão manual, NUNCA classifica por suposição
    if (nameNorm) {
      const first = nameNorm.split(' ')[0];
      const pool = ix.byFirstToken.get(first) ?? [];
      const similar = pool
        .map((e) => ({ e, s: similarity(e.name_truncated ? nameNorm.slice(0, e.name_norm.length) : nameNorm, e.name_norm) }))
        .filter((x) => x.s >= 0.82)
        .sort((a, b) => b.s - a.s)
        .slice(0, 5);
      if (similar.length) {
        steps.push({
          label: 'Nomes semelhantes',
          ok: null,
          detail: similar.map((x) => `${x.e.name} (${Math.round(x.s * 100)}%)`).join(', '),
        });
        return out(
          'revisao',
          `Favorecido não encontrado com exatidão. Há ${similar.length} nome(s) semelhante(s) na base — revisão manual obrigatória.`,
          {
            candidates: similar.map((x) => toCand(x.e, cpf, x.s)),
            confidence: similar[0].s * 0.6,
            method: 'similaridade (sugestão)',
          },
        );
      }
    }
    // Não consta nos PDFs-Base enviados (ex: os ~6.000 comprovantes de CRs que não pedem comprovante).
    // Se a planilha Dados Colab estiver carregada, informa de qual CR ele é apenas para auditoria.
    let colabHint = '';
    try {
      const colabRow = cpfFull
        ? (db.prepare('SELECT cr_code, regional FROM colab_registry WHERE cpf = ? LIMIT 1').get(cpfFull) as { cr_code: string; regional: string | null } | undefined)
        : nameNorm
          ? (db.prepare('SELECT cr_code, regional FROM colab_registry WHERE name_norm = ? LIMIT 1').get(nameNorm) as { cr_code: string; regional: string | null } | undefined)
          : undefined;
      if (colabRow?.cr_code) {
        colabHint = ` (CR ${colabRow.cr_code}${colabRow.regional ? ` - ${colabRow.regional}` : ''})`;
      }
    } catch {
      /* ignore */
    }
    return out(
      'fora_da_base',
      `Fora dos PDFs-Base enviados${colabHint} - ignorado automaticamente.`,
    );
  }

  // 4) Validação / filtro por CPF (completo ou parcialmente mascarado)
  let cpfStatus: 'igual' | 'parcial' | 'divergente' | 'ausente' = 'ausente';
  if (cpf) {
    const rels = emps.map((e) => ({ e, rel: cpfRelation(cpf, e.cpf) }));
    const iguais = rels.filter((x) => x.rel === 'igual').map((x) => x.e);
    const parciais = rels.filter((x) => x.rel === 'parcial').map((x) => x.e);
    if (iguais.length) {
      emps = iguais;
      cpfStatus = 'igual';
    } else if (parciais.length) {
      emps = parciais;
      cpfStatus = 'parcial';
    } else if (rels.every((x) => x.rel === 'divergente')) {
      cpfStatus = 'divergente';
    }
  }

  steps.push({
    label: 'Validação do CPF com a base',
    ok: cpfStatus === 'igual' || cpfStatus === 'parcial' ? true : cpfStatus === 'divergente' ? false : null,
    detail: {
      igual: 'CPF idêntico ao da base',
      parcial: 'dígitos visíveis do CPF conferem com a base',
      divergente: 'CPF divergente do cadastrado na base',
      ausente: 'comprovante sem CPF para validação adicional',
    }[cpfStatus],
  });

  if (cpfStatus === 'divergente') {
    const cands = uniqueByCr(emps.map((e) => toCand(e, cpf, 1)));
    return out('revisao', 'Informações conflitantes: o nome confere com a base, mas o CPF do comprovante diverge do cadastrado.', {
      candidates: cands,
      confidence: 0.4,
      method,
    });
  }

  // 5) Desempate de CR quando o funcionário (ou homônimo) aparece em mais de um CR
  let crCodes = [...new Set(emps.map((e) => e.cr_code))];
  if (crCodes.length > 1) {
    // 5a) Se o comprovante possui CR explícito no compromisso cliente (ex.: 07007385-06933044564)
    if (doc.crHint && crCodes.includes(doc.crHint)) {
      emps = emps.filter((e) => e.cr_code === doc.crHint);
      crCodes = [doc.crHint];
      steps.push({ label: 'Desempate de CR', ok: true, detail: `Confirmado pelo CR ${doc.crHint} no compromisso do cliente` });
    }
    // 5b) Se o funcionário é a MESMA pessoa (mesmo CPF ou matrícula) em 2 CRs e apenas 1 CR tem exatamente o valor líquido do comprovante
    else if (docCents !== null) {
      const distinctCpfs = new Set(emps.map((e) => e.cpf).filter(Boolean));
      const byExactVal = emps.filter((e) => e.valor_cents !== null && e.valor_cents === docCents);
      const valCrs = [...new Set(byExactVal.map((e) => e.cr_code))];
      // Só desempata por valor se não forem dois homônimos com CPFs diferentes sem CPF no comprovante
      if (valCrs.length === 1 && (cpfStatus === 'igual' || cpfStatus === 'parcial' || distinctCpfs.size <= 1)) {
        emps = byExactVal;
        crCodes = valCrs;
        steps.push({ label: 'Desempate de CR por valor de referência', ok: true, detail: `Valor R$ ${doc.valor} exclusivo no CR ${valCrs[0]}` });
      }
    }
  }

  const cands = emps.map((e) => toCand(e, cpf, 1));
  const distinctCrs = uniqueByCr(cands);

  if (distinctCrs.length > 1) {
    const regions = new Set(distinctCrs.map((c) => c.region));
    steps.push({
      label: 'Unicidade do vínculo de CR',
      ok: false,
      detail: `Consta em ${distinctCrs.length} CRs (${distinctCrs.map((c) => c.crCode).join(', ')})`,
    });
    return out(
      'revisao',
      `Funcionário/homônimo encontrado em ${distinctCrs.length} CRs diferentes (${distinctCrs.map((c) => c.crCode).join(', ')})${regions.size > 1 ? ' em regionais distintas' : ''}. Revisão manual necessária.`,
      { candidates: distinctCrs, confidence: 0.5, method },
    );
  }

  const chosenCrCode = distinctCrs[0].crCode;
  const crEmps = emps.filter((e) => e.cr_code === chosenCrCode);

  // Verifica se há homônimos dentro do mesmo CR (duas pessoas com CPFs diferentes no mesmo CR) quando o comprovante não tem CPF
  const distinctCpfsInCr = new Set(crEmps.map((e) => e.cpf).filter(Boolean));
  if (distinctCpfsInCr.size > 1 && cpfStatus === 'ausente') {
    // Tenta desempatar pelo valor líquido exato se apenas 1 dos homônimos tiver esse valor
    const byVal = docCents !== null ? crEmps.filter((e) => e.valor_cents === docCents) : [];
    const valCpfs = new Set(byVal.map((e) => e.cpf).filter(Boolean));
    if (valCpfs.size !== 1) {
      steps.push({ label: 'Homônimos no mesmo CR', ok: false, detail: `${distinctCpfsInCr.size} funcionários com mesmo nome/prefixo no CR ${chosenCrCode}` });
      return out(
        'revisao',
        `Há ${distinctCpfsInCr.size} funcionários homônimos no CR ${chosenCrCode} e o comprovante não possui CPF para diferenciá-los.`,
        { candidates: cands, confidence: 0.5, method },
      );
    }
  }

  steps.push({
    label: 'Unicidade do vínculo de CR',
    ok: true,
    detail: `CR ${chosenCrCode} – ${distinctCrs[0].region ?? 'sem regional'}`,
  });

  // 6) Classificação da Modalidade de Pagamento (MENSAL, ADIANTAMENTO, FÉRIAS, 13o)
  const modResolution = resolveModalidadeForCr(crEmps, docCents, doc.dataCredito, doc.modalidadeHint);
  steps.push({
    label: 'Modalidade de pagamento',
    ok: !modResolution.ambiguous,
    detail: modResolution.detail,
  });

  const bestName = pickBestCompleteName(doc.favorecido, modResolution.matchedEmp.name);
  const chosenCand: MatchCandidate = {
    ...toCand(modResolution.matchedEmp, cpf, 1),
    modalidade: modResolution.modalidade,
  };

  if (modResolution.ambiguous || !modResolution.modalidade) {
    return out(
      'revisao',
      `${modResolution.detail}. Selecione a modalidade manualmente na revisão.`,
      {
        crCode: chosenCrCode,
        employeeId: modResolution.matchedEmp.id,
        employeeName: bestName,
        candidates: cands,
        confidence: 0.65,
        method,
      },
    );
  }

  let confidence = base + (cpfStatus === 'igual' ? 0.08 : cpfStatus === 'parcial' ? 0.05 : 0);
  if (docCents !== null && modResolution.matchedEmp.valor_cents === docCents) {
    confidence = Math.min(0.99, confidence + 0.04);
  }
  if (doc.extractionMethod === 'ocr') confidence -= 0.06;
  if (doc.conflicts.length) confidence -= 0.25;
  confidence = Math.max(0, Math.min(0.99, confidence));

  if (!chosenCand.region || chosenCand.region === 'Regional Não Definida') {
    return out('revisao', `CR ${chosenCrCode} identificado, mas não está vinculado a uma Regional definida.`, {
      crCode: chosenCrCode,
      modalidade: modResolution.modalidade,
      employeeId: modResolution.matchedEmp.id,
      employeeName: bestName,
      candidates: [chosenCand],
      confidence,
      method,
    });
  }
  if (settings.requireCpf && cpfStatus !== 'igual' && cpfStatus !== 'parcial') {
    return out('revisao', 'Política exige confirmação por CPF, e o CPF está ausente no comprovante.', {
      crCode: chosenCrCode,
      modalidade: modResolution.modalidade,
      employeeId: modResolution.matchedEmp.id,
      employeeName: bestName,
      candidates: [chosenCand],
      confidence,
      method,
    });
  }
  if (doc.conflicts.length) {
    return out('revisao', `Documento com informações conflitantes: ${doc.conflicts.join('; ')}.`, {
      crCode: chosenCrCode,
      modalidade: modResolution.modalidade,
      employeeId: modResolution.matchedEmp.id,
      employeeName: bestName,
      candidates: [chosenCand],
      confidence,
      method,
    });
  }
  if (confidence < threshold) {
    return out(
      'revisao',
      `Confiança da identificação (${Math.round(confidence * 100)}%) abaixo do mínimo configurado (${settings.confidenceThreshold}%).`,
      {
        crCode: chosenCrCode,
        modalidade: modResolution.modalidade,
        employeeId: modResolution.matchedEmp.id,
        employeeName: bestName,
        candidates: [chosenCand],
        confidence,
        method,
      },
    );
  }

  return out(
    'organizado',
    `Identificado por ${method}${cpfStatus === 'igual' ? ' + CPF confirmado' : cpfStatus === 'parcial' ? ' + CPF parcialmente confirmado' : ''} → ${modResolution.detail}.`,
    {
      crCode: chosenCrCode,
      modalidade: modResolution.modalidade,
      employeeId: modResolution.matchedEmp.id,
      employeeName: bestName,
      confidence,
      method,
      candidates: [chosenCand],
    },
  );
}

export { onlyDigits };
