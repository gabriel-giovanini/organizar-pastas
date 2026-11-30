import { DatabaseSync } from 'node:sqlite';
import { paths } from './config.js';

export const db = new DatabaseSync(paths.db);

db.exec(`
PRAGMA journal_mode = WAL;
PRAGMA synchronous = NORMAL;
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  email TEXT UNIQUE NOT NULL,
  name TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'operador',
  salt TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS re_files (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  filename TEXT NOT NULL,
  path TEXT NOT NULL,
  sha256 TEXT,
  size INTEGER,
  total_pages INTEGER DEFAULT 0,
  crs_identified INTEGER DEFAULT 0,
  pages_review INTEGER DEFAULT 0,
  default_region TEXT,
  status TEXT NOT NULL DEFAULT 'processando',
  error TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS re_pages (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  re_file_id INTEGER NOT NULL REFERENCES re_files(id) ON DELETE CASCADE,
  original_filename TEXT NOT NULL,
  page_number INTEGER NOT NULL,
  end_page INTEGER NOT NULL,
  cr_code TEXT,
  cr_name TEXT,
  region_name TEXT,
  uf TEXT,
  estabelecimento_cnpj TEXT,
  tomador_cnpj TEXT,
  competencia_apuracao TEXT,
  workers_count INTEGER DEFAULT 0,
  workers_json TEXT,
  stored_pdf_path TEXT NOT NULL,
  output_filename TEXT,
  status TEXT NOT NULL DEFAULT 'identificado',
  reason TEXT,
  classified_by TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_re_pages_cr ON re_pages(cr_code);
CREATE INDEX IF NOT EXISTS idx_re_pages_status ON re_pages(status);

CREATE TABLE IF NOT EXISTS reference_files (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  filename TEXT NOT NULL,
  path TEXT NOT NULL,
  sha256 TEXT,
  size INTEGER,
  state TEXT,
  state_detected_from TEXT,
  modalidade TEXT NOT NULL DEFAULT 'MENSAL',
  pasta_modalidade TEXT NOT NULL DEFAULT 'MENSAL',
  competencia TEXT,
  data_credito TEXT,
  pages INTEGER,
  parser TEXT,
  crs_count INTEGER DEFAULT 0,
  employees_count INTEGER DEFAULT 0,
  declared_total INTEGER,
  status TEXT NOT NULL DEFAULT 'pendente',
  error TEXT,
  loaded_at TEXT
);

CREATE TABLE IF NOT EXISTS regions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT UNIQUE NOT NULL,
  source TEXT NOT NULL DEFAULT 'manual',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS crs (
  code TEXT PRIMARY KEY,
  name TEXT,
  region_id INTEGER REFERENCES regions(id) ON DELETE SET NULL,
  source TEXT NOT NULL DEFAULT 'manual',
  reference_file_id INTEGER,
  has_re INTEGER NOT NULL DEFAULT 0,
  re_page_id INTEGER,
  re_pdf_path TEXT,
  estabelecimento_cnpj TEXT,
  tomador_cnpj TEXT,
  uf TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS employees (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  matricula TEXT,
  name TEXT NOT NULL,
  name_norm TEXT NOT NULL,
  name_truncated INTEGER NOT NULL DEFAULT 0,
  cpf TEXT,
  cr_code TEXT NOT NULL,
  modalidade TEXT NOT NULL DEFAULT 'MENSAL',
  pasta_modalidade TEXT NOT NULL DEFAULT 'MENSAL',
  valor_liquido TEXT,
  valor_cents INTEGER,
  data_credito TEXT,
  banco TEXT,
  agencia TEXT,
  conta TEXT,
  source TEXT NOT NULL DEFAULT 'manual',
  reference_file_id INTEGER,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_emp_name ON employees(name_norm);
CREATE INDEX IF NOT EXISTS idx_emp_cpf ON employees(cpf);
CREATE INDEX IF NOT EXISTS idx_emp_cr ON employees(cr_code);
CREATE INDEX IF NOT EXISTS idx_emp_ref ON employees(reference_file_id);

CREATE TABLE IF NOT EXISTS overrides (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name_norm TEXT NOT NULL,
  cpf TEXT,
  cr_code TEXT NOT NULL,
  modalidade TEXT,
  created_by TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_ovr_name ON overrides(name_norm);

CREATE TABLE IF NOT EXISTS batches (
  id TEXT PRIMARY KEY,
  name TEXT,
  status TEXT NOT NULL DEFAULT 'recebendo',
  total_expected INTEGER DEFAULT 0,
  upload_complete INTEGER NOT NULL DEFAULT 0,
  pace_ms INTEGER NOT NULL DEFAULT 0,
  created_by TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  started_at TEXT,
  finished_at TEXT,
  duration_ms INTEGER
);

CREATE TABLE IF NOT EXISTS documents (
  id TEXT PRIMARY KEY,
  batch_id TEXT NOT NULL REFERENCES batches(id) ON DELETE CASCADE,
  original_name TEXT NOT NULL,
  relative_path TEXT,
  stored_path TEXT NOT NULL,
  size INTEGER,
  sha256 TEXT,
  status TEXT NOT NULL DEFAULT 'na_fila',
  reason TEXT,
  confidence REAL,
  extraction_method TEXT,
  model TEXT,
  pages INTEGER,
  favorecido TEXT,
  favorecido_norm TEXT,
  cpf TEXT,
  cpf_valid INTEGER,
  data_credito TEXT,
  valor TEXT,
  num_documento TEXT,
  comp_banco TEXT,
  comp_cliente TEXT,
  tipo_servico TEXT,
  remetente TEXT,
  remetente_doc TEXT,
  fields_json TEXT,
  match_json TEXT,
  cr_code TEXT,
  modalidade TEXT,
  employee_id INTEGER,
  employee_name TEXT,
  classified_by TEXT,
  duplicate_of TEXT,
  duplicate_decision TEXT DEFAULT 'pendente',
  standardized_name TEXT,
  processing_ms INTEGER,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  processed_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_doc_batch_status ON documents(batch_id, status);
CREATE INDEX IF NOT EXISTS idx_doc_status ON documents(status);
CREATE INDEX IF NOT EXISTS idx_doc_cr ON documents(cr_code);
CREATE INDEX IF NOT EXISTS idx_doc_sha ON documents(sha256);
CREATE INDEX IF NOT EXISTS idx_doc_processed ON documents(processed_at);

CREATE TABLE IF NOT EXISTS audit_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  at TEXT NOT NULL DEFAULT (datetime('now')),
  user TEXT,
  action TEXT NOT NULL,
  details TEXT
);

CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS spreadsheet_files (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  kind TEXT NOT NULL,
  filename TEXT NOT NULL,
  path TEXT NOT NULL,
  sha256 TEXT,
  size INTEGER,
  rows_count INTEGER DEFAULT 0,
  crs_count INTEGER DEFAULT 0,
  active_crs_count INTEGER DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'processado',
  summary_json TEXT,
  error TEXT,
  loaded_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS matriz_crs (
  cr_code TEXT PRIMARY KEY,
  cr_raw TEXT,
  cr_reduzido TEXT,
  empresa TEXT,
  regional TEXT,
  nome_cr TEXT,
  cnpj TEXT,
  divisao TEXT,
  status_cr TEXT,
  encargos TEXT,
  quinzenal TEXT,
  mensal TEXT,
  ferias TEXT,
  decimo_terceiro TEXT,
  extrato_fgts TEXT,
  disponivel TEXT,
  primeira_janela TEXT,
  segunda_janela TEXT,
  sistema_gerenciamento TEXT,
  analista_auditoria TEXT,
  solicita_comprovantes INTEGER NOT NULL DEFAULT 0,
  sheet_origin TEXT,
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_matriz_regional ON matriz_crs(regional);
CREATE INDEX IF NOT EXISTS idx_matriz_solicita ON matriz_crs(solicita_comprovantes);

CREATE TABLE IF NOT EXISTS colab_registry (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  spreadsheet_id INTEGER REFERENCES spreadsheet_files(id) ON DELETE CASCADE,
  matricula TEXT,
  cpf TEXT NOT NULL,
  pis TEXT,
  name TEXT NOT NULL,
  name_norm TEXT NOT NULL,
  cr_code TEXT NOT NULL,
  cr_name TEXT,
  regional TEXT,
  cnpj TEXT,
  status TEXT,
  cargo TEXT,
  banco_codigo TEXT,
  banco_nome TEXT,
  agencia TEXT,
  conta TEXT
);
CREATE INDEX IF NOT EXISTS idx_colab_cpf ON colab_registry(cpf);
CREATE INDEX IF NOT EXISTS idx_colab_name ON colab_registry(name_norm);
CREATE INDEX IF NOT EXISTS idx_colab_mat ON colab_registry(matricula);
CREATE INDEX IF NOT EXISTS idx_colab_cr ON colab_registry(cr_code);
`);

// Migrações seguras de colunas para bancos existentes
const safeMigrations = [
  "ALTER TABLE reference_files ADD COLUMN modalidade TEXT NOT NULL DEFAULT 'MENSAL'",
  "ALTER TABLE reference_files ADD COLUMN pasta_modalidade TEXT NOT NULL DEFAULT 'MENSAL'",
  "ALTER TABLE reference_files ADD COLUMN competencia_mes TEXT",
  "ALTER TABLE re_files ADD COLUMN competencia_mes TEXT",
  "ALTER TABLE re_files ADD COLUMN pages_ignored INTEGER DEFAULT 0",
  "ALTER TABLE re_pages ADD COLUMN pages_list_json TEXT",
  "ALTER TABLE crs ADD COLUMN has_re INTEGER NOT NULL DEFAULT 0",
  "ALTER TABLE crs ADD COLUMN re_page_id INTEGER",
  "ALTER TABLE crs ADD COLUMN re_pdf_path TEXT",
  "ALTER TABLE crs ADD COLUMN estabelecimento_cnpj TEXT",
  "ALTER TABLE crs ADD COLUMN tomador_cnpj TEXT",
  "ALTER TABLE crs ADD COLUMN uf TEXT",
  "ALTER TABLE crs ADD COLUMN solicita_comprovantes INTEGER DEFAULT 1",
  "ALTER TABLE employees ADD COLUMN modalidade TEXT NOT NULL DEFAULT 'MENSAL'",
  "ALTER TABLE employees ADD COLUMN pasta_modalidade TEXT NOT NULL DEFAULT 'MENSAL'",
  "ALTER TABLE employees ADD COLUMN valor_liquido TEXT",
  "ALTER TABLE employees ADD COLUMN valor_cents INTEGER",
  "ALTER TABLE employees ADD COLUMN data_credito TEXT",
  "ALTER TABLE employees ADD COLUMN banco TEXT",
  "ALTER TABLE employees ADD COLUMN agencia TEXT",
  "ALTER TABLE employees ADD COLUMN conta TEXT",
  "ALTER TABLE overrides ADD COLUMN modalidade TEXT",
  "ALTER TABLE batches ADD COLUMN competencia_mes TEXT",
  "ALTER TABLE documents ADD COLUMN modalidade TEXT",
  "ALTER TABLE documents ADD COLUMN employee_id INTEGER",
  "ALTER TABLE documents ADD COLUMN employee_name TEXT",
  "ALTER TABLE documents ADD COLUMN duplicate_decision TEXT DEFAULT 'pendente'",
  "ALTER TABLE documents ADD COLUMN competencia_mes TEXT",
];
for (const sql of safeMigrations) {
  try { db.exec(sql); } catch { /* coluna já existe */ }
}
try { db.exec('CREATE INDEX IF NOT EXISTS idx_doc_modalidade ON documents(modalidade)'); } catch { /* ignore */ }

export function tx<T>(fn: () => T): T {
  db.exec('BEGIN');
  try {
    const r = fn();
    db.exec('COMMIT');
    return r;
  } catch (e) {
    db.exec('ROLLBACK');
    throw e;
  }
}

export type Settings = {
  confidenceThreshold: number;
  requireCpf: boolean;
  ocrEnabled: boolean;
  namingPattern: 'padronizado' | 'original';
  maskCpf: boolean;
  competenciaMes: string;
  competenciaAno: string;
};

const defaults: Settings = {
  confidenceThreshold: 85,
  requireCpf: false,
  ocrEnabled: true,
  namingPattern: 'padronizado',
  maskCpf: true,
  competenciaMes: '',
  competenciaAno: String(new Date().getFullYear()),
};

export function getSettings(): Settings {
  const rows = db.prepare('SELECT key, value FROM settings').all() as { key: string; value: string }[];
  const s: any = { ...defaults };
  for (const r of rows) {
    try { s[r.key] = JSON.parse(r.value); } catch { /* ignora */ }
  }
  return s as Settings;
}

export function saveSettings(patch: Partial<Settings>) {
  const stmt = db.prepare('INSERT INTO settings(key, value) VALUES(?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value');
  for (const [k, v] of Object.entries(patch)) {
    if (k in defaults && v !== undefined) stmt.run(k, JSON.stringify(v));
  }
  return getSettings();
}

export function audit(user: string | undefined, action: string, details?: unknown) {
  db.prepare('INSERT INTO audit_log(user, action, details) VALUES(?, ?, ?)').run(
    user ?? 'sistema', action, details === undefined ? null : JSON.stringify(details),
  );
}
