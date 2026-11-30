export type DocumentStatus =
  | 'na_fila'
  | 'processando'
  | 'organizado'
  | 'revisao'
  | 'nao_identificado'
  | 'fora_da_base'
  | 'duplicado'
  | 'erro';

export type ModalidadeBase = 'MENSAL 1ª JANELA' | 'MENSAL 2ª JANELA' | 'ADIANTAMENTO' | 'FÉRIAS' | '13º';
export type PastaModalidade = 'MENSAL 1ª JANELA' | 'MENSAL 2ª JANELA' | 'ADIANTAMENTO' | 'FÉRIAS' | '13o';

export interface DocumentItem {
  id: string;
  batch_id: string;
  original_name: string;
  relative_path?: string | null;
  status: DocumentStatus;
  reason?: string | null;
  confidence?: number | null;
  extraction_method?: string | null;
  model?: string | null;
  pages?: number | null;
  size?: number | null;
  favorecido?: string | null;
  employee_id?: number | null;
  employee_name?: string | null;
  cpf?: string | null;
  cpf_valid?: number | null;
  data_credito?: string | null;
  valor?: string | null;
  num_documento?: string | null;
  comp_banco?: string | null;
  comp_cliente?: string | null;
  tipo_servico?: string | null;
  remetente?: string | null;
  remetente_doc?: string | null;
  cr_code?: string | null;
  cr_name?: string | null;
  modalidade?: PastaModalidade | null;
  region?: string | null;
  region_id?: number | null;
  classified_by?: string | null;
  duplicate_of?: string | null;
  duplicate_decision?: 'pendente' | 'excluido' | 'mantido' | null;
  duplicateOriginal?: {
    id: string;
    original_name: string;
    standardized_name: string | null;
    favorecido: string | null;
    data_credito: string | null;
    valor: string | null;
    cr_code: string | null;
    modalidade: string | null;
  } | null;
  standardized_name?: string | null;
  processed_at?: string | null;
  processing_ms?: number | null;
  sha256?: string | null;
  extraction?: {
    model: string;
    fields: Record<string, string | null>;
    fieldSources: Record<string, string>;
    conflicts: string[];
    extractionScore: number;
    isPayroll: boolean;
  };
  match?: {
    status: DocumentStatus;
    reason: string;
    crCode: string | null;
    modalidade?: PastaModalidade | null;
    employeeId?: number | null;
    employeeName?: string | null;
    confidence: number;
    method: string;
    steps: { label: string; ok: boolean | null; detail: string }[];
    candidates: {
      employeeId?: number;
      name: string;
      cpfMatch: string;
      crCode: string;
      crName: string | null;
      region: string | null;
      modalidade?: PastaModalidade | null;
      valorLiquido?: string | null;
      similarity: number;
      source: string;
      referenceFile: string | null;
    }[];
  };
}

export interface BatchItem {
  id: string;
  name: string;
  status: string;
  total_expected: number;
  upload_complete: number;
  pace_ms: number;
  created_by?: string;
  created_at: string;
  started_at?: string | null;
  finished_at?: string | null;
  duration_ms?: number | null;
  counts: {
    received: number;
    queued: number;
    processing: number;
    organized: number;
    mensal?: number;
    adiantamento?: number;
    ferias?: number;
    decimoTerceiro?: number;
    review: number;
    unidentified: number;
    duplicates: number;
    errors: number;
    processed: number;
  };
}

export interface DashboardData {
  competenciaMes: string;
  competenciaConfigured: string;
  competenciaAno?: string;
  kpis: {
    reTotalPages: number;
    rePagesProcessed: number;
    rePagesReview: number;
    reCrsIdentified: number;
    reStageCompleted: boolean;
    total: number;
    processed: number;
    identified: number;
    organized: number;
    mensal: number;
    adiantamento: number;
    ferias: number;
    decimoTerceiro: number;
    pending: number;
    outOfBase?: number;
    review: number;
    unidentified: number;
    duplicates: number;
    errors: number;
    queued: number;
    regionsFound: number;
    crsFound: number;
    avgMs: number | null;
    batches: number;
  };
  byRegion: { region: string; docs: number; crs: number }[];
  topCrs: { code: string; name: string | null; region?: string | null; has_re?: number; docs: number }[];
  timeline: { day: string; processed: number; organized: number; pending: number }[];
  recent: DocumentItem[];
  references: { files: number; crs: number; employees: number };
  base: { regions: number; crs: number; employees: number };
  referenceStatus: { ready: boolean; lastSync: string | null; syncing: boolean };
}

export interface ReFile {
  id: number;
  filename: string;
  path: string;
  size: number;
  total_pages: number;
  crs_identified: number;
  pages_review: number;
  pages_ignored?: number;
  competencia_mes?: string | null;
  default_region: string | null;
  status: string;
  error: string | null;
  created_at: string;
}

export interface RePage {
  id: number;
  re_file_id: number;
  original_filename: string;
  page_number: number;
  end_page: number;
  pages_list?: number[];
  cr_code: string | null;
  cr_name: string | null;
  region_name: string | null;
  uf: string | null;
  estabelecimento_cnpj: string | null;
  tomador_cnpj: string | null;
  competencia_apuracao: string | null;
  workers_count: number;
  sample_workers: { name: string; matricula: string | null; cpf: string }[];
  output_filename: string | null;
  status: 'identificado' | 'revisao' | 'ignorado';
  reason: string | null;
  classified_by: string | null;
  created_at: string;
}

export interface ReSummary {
  stageCompleted: boolean;
  totalFiles: number;
  totalPages: number;
  totalUnits?: number;
  pagesProcessed: number;
  pagesIgnored?: number;
  crsIdentified: number;
  foldersCreated: number;
  pagesReview: number;
  files: ReFile[];
  pages: RePage[];
  crs: {
    code: string;
    name: string | null;
    region: string | null;
    has_re: number;
    re_page_id: number | null;
    estabelecimento_cnpj: string | null;
    tomador_cnpj: string | null;
    page_number: number | null;
    end_page: number | null;
    pages_list?: number[];
    original_filename: string | null;
    workers_count: number | null;
    output_filename: string | null;
    employees_count: number;
    docs_count: number;
  }[];
}

export interface SpreadsheetsSummary {
  files: {
    id: number;
    kind: 'dados_colab' | 'matriz_auditoria';
    filename: string;
    rows_count: number;
    crs_count: number;
    active_crs_count: number;
    status: string;
    loaded_at: string;
  }[];
  matriz: {
    loaded: boolean;
    file: any | null;
    totalCrs: number;
    solicitaComprovantes: number;
    naoSolicitaComprovantes: number;
  };
  dadosColab: {
    loaded: boolean;
    file: any | null;
    totalEmployees: number;
    totalCrs: number;
  };
  availableInReferenceDir: string[];
}

export interface MatrizCrRow {
  cr_code: string;
  cr_raw: string;
  cr_reduzido: string;
  empresa: string;
  regional: string;
  nome_cr: string;
  cnpj: string | null;
  divisao: string;
  status_cr: string;
  encargos: string;
  quinzenal: string;
  mensal: string;
  ferias: string;
  decimo_terceiro: string;
  extrato_fgts: string;
  disponivel: string;
  primeira_janela: string;
  segunda_janela: string;
  sistema_gerenciamento: string;
  analista_auditoria: string;
  solicita_comprovantes: number;
  sheet_origin: string;
}

export interface ReferenceFile {
  id: number;
  filename: string;
  path: string;
  sha256: string | null;
  size: number | null;
  state: string | null;
  state_detected_from: string | null;
  modalidade: ModalidadeBase;
  pasta_modalidade: PastaModalidade;
  competencia: string | null;
  data_credito: string | null;
  pages: number | null;
  parser: string | null;
  crs_count: number;
  employees_count: number;
  declared_total: number | null;
  status: string;
  error: string | null;
  loaded_at: string | null;
}

export interface Region {
  id: number;
  name: string;
  source: string;
  crs: number;
  employees: number;
}

export interface CR {
  code: string;
  name: string | null;
  region_id: number | null;
  region: string | null;
  source: string;
  has_re?: number;
  re_page_id?: number | null;
  reference_file: string | null;
  employees: number;
}

export interface Employee {
  id: number;
  matricula: string | null;
  name: string;
  name_truncated: number;
  cpf: string | null;
  cr_code: string;
  modalidade?: ModalidadeBase;
  pasta_modalidade?: PastaModalidade;
  valor_liquido?: string | null;
  data_credito?: string | null;
  cr_name: string | null;
  region: string | null;
  region_id: number | null;
  source: string;
  reference_file: string | null;
}

export interface TreeData {
  competenciaMes: string;
  regions: {
    id: number;
    name: string;
    docs: number;
    baseFiles: { id: number; filename: string; modalidade: string }[];
    crs: {
      code: string;
      name: string | null;
      folderName: string;
      hasRe: boolean;
      rePageId: number | null;
      reFilename: string;
      docs: number;
      manual: number;
      byModality: Record<string, number>;
    }[];
  }[];
  special: Record<string, number>;
}

export interface ExportValidation {
  competenciaMes: string;
  competenciaConfigured?: string;
  competenciaAno?: string;
  detectedMonths?: {
    month: string;
    basesCount: number;
    reCount: number;
    docsCount: number;
  }[];
  allPassed: boolean;
  checks: {
    id: number;
    title: string;
    ok: boolean;
    status: 'ok' | 'atencao' | 'pendente';
    detail: string;
  }[];
  summary: {
    totalRePages: number;
    totalCrs: number;
    crsWithRe: number;
    crsMissingRe: number;
    totalBases: number;
    totalDocs: number;
    organizedDocs: number;
    pendingDocs: number;
    duplicateDocs: number;
    duplicatePendingDecision: number;
    byModality: {
      MENSAL: number;
      ADIANTAMENTO: number;
      FÉRIAS: number;
      '13o': number;
    };
  };
}
