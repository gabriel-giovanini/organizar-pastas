import path from 'node:path';
import fs from 'node:fs';
import os from 'node:os';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));

/** Raiz do projeto (pasta que contém /server, /web e /referencias). */
export const PROJECT_ROOT = path.resolve(here, '..', '..');
export const SERVER_ROOT = path.resolve(here, '..');

export const config = {
  port: Number(process.env.PORT || 4000),
  /** Pasta monitorada com os PDFs-base (Relação Bancária por estado/regional). */
  referenceDir: process.env.REFERENCE_DIR || path.join(PROJECT_ROOT, 'referencias'),
  /** Dados da aplicação: banco SQLite, uploads e segredos. Nunca versionar. */
  dataDir: process.env.DATA_DIR || path.join(SERVER_ROOT, 'data'),
  /** Quantidade de workers de extração (threads). */
  workers: Math.max(1, Math.min(Number(process.env.WORKERS || 0) || os.cpus().length - 1, 8)),
  /** Dados de idioma do OCR (Tesseract) servidos localmente — nenhum documento sai do servidor. */
  tessdataDir: path.join(SERVER_ROOT, 'node_modules', '@tesseract.js-data', 'por', '4.0.0_best_int'),
  maxFilesPerUpload: 500,
  maxFileSizeMb: 250,
};

export const paths = {
  db: path.join(config.dataDir, 'smartdocs.db'),
  uploads: path.join(config.dataDir, 'uploads'),
  re: path.join(config.dataDir, 're'),
  bases: path.join(config.dataDir, 'bases'),
  secret: path.join(config.dataDir, '.secret'),
};

for (const dir of [config.dataDir, paths.uploads, paths.re, paths.bases, config.referenceDir]) {
  fs.mkdirSync(dir, { recursive: true });
}

