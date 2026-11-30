import express from 'express';
import cors from 'cors';
import http from 'http';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { config } from './config.js';
import { db } from './db.js';
import { seedUsers } from './auth.js';
import { api } from './api.js';
import { startQueue } from './processing/queue.js';
import { syncSpreadsheetsFromReferencesDir } from './spreadsheets/service.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const server = http.createServer(app);

app.use(cors({ origin: true, credentials: true }));

// Log simplificado de requisições
app.use((req, res, next) => {
  const t0 = Date.now();
  res.on('finish', () => {
    if (!req.path.startsWith('/api/batches/') || !req.path.endsWith('/progress')) {
      // evitar poluir logs com polling de progresso
      const diff = Date.now() - t0;
      if (res.statusCode >= 400 || diff > 500) {
        console.log(`[HTTP] ${req.method} ${req.originalUrl} -> ${res.statusCode} (${diff}ms)`);
      }
    }
  });
  next();
});

// API Routes
app.use('/api', api);

// Servir frontend se compilado em web/dist
const webDist = path.resolve(__dirname, '../../web/dist');
if (fs.existsSync(webDist)) {
  app.use(express.static(webDist));
  app.get('*', (req, res, next) => {
    if (req.path.startsWith('/api')) return next();
    res.sendFile(path.join(webDist, 'index.html'));
  });
}

// Inicialização de serviços
async function bootstrap() {
  seedUsers();
  console.log('[smartdocs] Usuário padrão verificado (acesso único e direto)');
  await startQueue();
  
  const startServer = (port: number) => {
    server.listen(port, '0.0.0.0', () => {
      console.log(`=======================================================`);
      console.log(`🚀 SmartDocs API Server ouvindo na porta ${port}`);
      console.log(`🌐 Acesse no seu navegador: http://localhost:${port}`);
      console.log(`📂 Pasta de referências: ${config.referenceDir}`);
      console.log(`📂 Armazenamento de dados: ${config.dataDir}`);
      console.log(`=======================================================`);
    });
  };

  server.on('error', (err: any) => {
    if (err.code === 'EADDRINUSE') {
      console.warn(`[smartdocs] Porta ${config.port} ocupada. Tentando porta alternativa ${config.port + 1}...`);
      startServer(config.port + 1);
    } else {
      console.error('[smartdocs] Erro no servidor HTTP:', err);
    }
  });

  startServer(config.port);
}

bootstrap().catch((err) => {
  console.error('[smartdocs] Erro fatal na inicialização:', err);
  process.exit(1);
});

