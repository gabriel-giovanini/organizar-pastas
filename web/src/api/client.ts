import type {
  DashboardData,
  BatchItem,
  DocumentItem,
  ReferenceFile,
  Region,
  CR,
  Employee,
  TreeData,
  ReSummary,
  ExportValidation,
  SpreadsheetsSummary,
  MatrizCrRow,
} from '../types/index.js';

const TOKEN_KEY = 'smartdocs_token';
const USER_KEY = 'smartdocs_user';

export interface User {
  id: number;
  email: string;
  name: string;
  role?: string;
}

class ApiClient {
  private token: string | null = null;
  private user: User | null = null;

  constructor() {
    this.token = localStorage.getItem(TOKEN_KEY);
    const u = localStorage.getItem(USER_KEY);
    if (u) {
      try {
        this.user = JSON.parse(u);
      } catch {
        this.user = null;
      }
    }
  }

  getToken(): string | null {
    return this.token;
  }

  getUser(): User | null {
    return this.user;
  }

  setSession(token: string, user: User) {
    this.token = token;
    this.user = user;
    localStorage.setItem(TOKEN_KEY, token);
    localStorage.setItem(USER_KEY, JSON.stringify(user));
  }

  clearSession() {
    this.token = null;
    this.user = null;
    localStorage.removeItem(TOKEN_KEY);
    localStorage.removeItem(USER_KEY);
  }

  async ensureDemoAuth(): Promise<User> {
    if (this.token && this.user) return this.user;
    return await this.login('usuario@smartdocs.local', 'smartdocs');
  }

  async login(email = 'usuario@smartdocs.local', password = 'smartdocs'): Promise<User> {
    const res = await fetch('/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password }),
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw new Error(err.error || 'Falha no login');
    }
    const data = await res.json();
    this.setSession(data.token, data.user);
    return data.user;
  }

  private async request<T>(endpoint: string, options: RequestInit = {}): Promise<T> {
    await this.ensureDemoAuth();
    const headers = new Headers(options.headers || {});
    if (this.token) {
      headers.set('Authorization', `Bearer ${this.token}`);
    }
    if (!(options.body instanceof FormData) && !headers.has('Content-Type')) {
      headers.set('Content-Type', 'application/json');
    }

    const res = await fetch(`/api${endpoint}`, { ...options, headers });
    if (res.status === 401) {
      this.clearSession();
      await this.ensureDemoAuth();
      headers.set('Authorization', `Bearer ${this.token}`);
      const retry = await fetch(`/api${endpoint}`, { ...options, headers });
      if (!retry.ok) {
        const err = await retry.json().catch(() => ({}));
        throw new Error(err.error || `Erro HTTP ${retry.status}`);
      }
      return retry.json();
    }
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw new Error(err.error || `Erro HTTP ${res.status}`);
    }
    return res.json();
  }

  // Workflow e Competência
  getWorkflow(): Promise<any> {
    return this.request<any>('/workflow');
  }

  setCompetencia(mes: string, ano?: string): Promise<{ competenciaMes: string; competenciaAno: string; resolved: string }> {
    return this.request('/competencia', {
      method: 'POST',
      body: JSON.stringify({ mes, ano }),
    });
  }

  resetWorkspace(resetCompetencia = false): Promise<{ ok: boolean }> {
    return this.request('/workspace/reset', {
      method: 'POST',
      body: JSON.stringify({ resetCompetencia }),
    });
  }

  // Dashboard
  getDashboard(): Promise<DashboardData> {
    return this.request<DashboardData>('/dashboard');
  }

  // Etapa 1: Processamento do RE
  getReSummary(): Promise<ReSummary> {
    return this.request<ReSummary>('/re');
  }

  async uploadReFiles(
    files: File[],
    meta: { name: string; relativePath?: string }[],
    defaultRegion?: string,
  ): Promise<ReSummary> {
    await this.ensureDemoAuth();
    const form = new FormData();
    files.forEach((f) => form.append('files', f));
    form.append('meta', JSON.stringify(meta));
    if (defaultRegion) form.append('defaultRegion', defaultRegion);

    const res = await fetch('/api/re/upload', {
      method: 'POST',
      headers: { Authorization: `Bearer ${this.token}` },
      body: form,
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw new Error(err.error || 'Falha no envio do RE');
    }
    return res.json();
  }

  getRePagePdfUrl(pageId: number): string {
    return `/api/re/pages/${pageId}/file?t=${this.token || ''}`;
  }

  classifyRePage(
    pageId: number,
    data: { crCode: string; crName?: string; regionName: string },
  ): Promise<{ ok: boolean; summary: ReSummary }> {
    return this.request(`/re/pages/${pageId}/classify`, {
      method: 'POST',
      body: JSON.stringify(data),
    });
  }

  reconcileRePages(): Promise<{ ok: boolean; resolved: number; enriched: number; summary: ReSummary }> {
    return this.request('/re/reconcile', { method: 'POST' });
  }

  deleteReFile(fileId: number): Promise<{ ok: boolean; summary: ReSummary }> {
    return this.request(`/re/files/${fileId}`, { method: 'DELETE' });
  }

  // Etapa 3: Lotes de Comprovantes
  getBatches(): Promise<BatchItem[]> {
    return this.request<BatchItem[]>('/batches');
  }

  createBatch(data: { name: string; totalExpected: number; presentation?: boolean }): Promise<{ id: string; name: string }> {
    return this.request<{ id: string; name: string }>('/batches', {
      method: 'POST',
      body: JSON.stringify(data),
    });
  }

  async uploadBatchFiles(
    batchId: string,
    files: File[],
    meta: { name: string; relativePath?: string }[],
  ): Promise<{ received: number }> {
    await this.ensureDemoAuth();
    const form = new FormData();
    files.forEach((f) => form.append('files', f));
    form.append('meta', JSON.stringify(meta));

    const res = await fetch(`/api/batches/${batchId}/files`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${this.token}` },
      body: form,
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw new Error(err.error || 'Falha no envio de arquivos');
    }
    return res.json();
  }

  finalizeBatch(batchId: string): Promise<{ ok: boolean }> {
    return this.request<{ ok: boolean }>(`/batches/${batchId}/finalize`, { method: 'POST' });
  }

  getBatchProgress(batchId: string): Promise<any> {
    return this.request<any>(`/batches/${batchId}/progress`);
  }

  deleteBatch(batchId: string): Promise<{ ok: boolean }> {
    return this.request<{ ok: boolean }>(`/batches/${batchId}`, { method: 'DELETE' });
  }

  // Documentos
  getDocuments(params: {
    batch?: string;
    status?: string;
    cr?: string;
    modalidade?: string;
    region?: number | string;
    q?: string;
    page?: number;
    pageSize?: number;
  }): Promise<{ total: number; page: number; pageSize: number; rows: DocumentItem[] }> {
    const sp = new URLSearchParams();
    if (params.batch) sp.set('batch', params.batch);
    if (params.status) sp.set('status', params.status);
    if (params.cr) sp.set('cr', params.cr);
    if (params.modalidade) sp.set('modalidade', params.modalidade);
    if (params.region) sp.set('region', String(params.region));
    if (params.q) sp.set('q', params.q);
    if (params.page) sp.set('page', String(params.page));
    if (params.pageSize) sp.set('pageSize', String(params.pageSize));
    return this.request(`/documents?${sp.toString()}`);
  }

  getDocument(id: string): Promise<DocumentItem> {
    return this.request<DocumentItem>(`/documents/${id}`);
  }

  classifyDocument(
    id: string,
    crCode: string,
    remember: boolean,
    opts?: { modalidade?: string; employeeId?: number | null; employeeName?: string },
  ): Promise<any> {
    return this.request<any>(`/documents/${id}/classify`, {
      method: 'POST',
      body: JSON.stringify({
        crCode,
        remember,
        modalidade: opts?.modalidade,
        employeeId: opts?.employeeId,
        employeeName: opts?.employeeName,
      }),
    });
  }

  decideDuplicate(
    id: string,
    decision: 'excluido' | 'mantido',
    opts?: { crCode?: string; modalidade?: string },
  ): Promise<any> {
    return this.request<any>(`/documents/${id}/duplicate-decision`, {
      method: 'POST',
      body: JSON.stringify({
        decision,
        crCode: opts?.crCode,
        modalidade: opts?.modalidade,
      }),
    });
  }

  unclassifyDocument(id: string): Promise<any> {
    return this.request<any>(`/documents/${id}/unclassify`, { method: 'POST' });
  }

  reclassifyAll(batchId?: string): Promise<{ analisados: number; organizados: number }> {
    return this.request('/reclassify', {
      method: 'POST',
      body: JSON.stringify({ batchId }),
    });
  }

  getTree(batchId?: string): Promise<TreeData> {
    const q = batchId ? `?batch=${batchId}` : '';
    return this.request<TreeData>(`/tree${q}`);
  }

  // Visualização e Download do PDF
  getPdfUrl(id: string): string {
    return `/api/documents/${id}/file?t=${this.token || ''}`;
  }

  // Validação e Exportação ZIP
  discardAllDuplicates(): Promise<{ ok: boolean; discarded: number }> {
    return this.request<{ ok: boolean; discarded: number }>('/documents/discard-all-duplicates', {
      method: 'POST',
    });
  }

  getExportValidation(): Promise<ExportValidation> {
    return this.request<ExportValidation>('/export/validation');
  }

  getExportUrl(params?: {
    batch?: string;
    scope?: 'completo' | 'regional' | 'cr' | 'pendentes';
    regionId?: number | string;
    crCode?: string;
    competenciaMes?: string;
    filterByMonth?: boolean;
    naming?: 'padronizado' | 'original';
  }): string {
    const sp = new URLSearchParams();
    if (params?.batch) sp.set('batch', params.batch);
    if (params?.scope) sp.set('scope', params.scope);
    if (params?.regionId) sp.set('regionId', String(params.regionId));
    if (params?.crCode) sp.set('crCode', params.crCode);
    if (params?.competenciaMes) sp.set('competenciaMes', params.competenciaMes);
    if (params?.filterByMonth) sp.set('filterByMonth', '1');
    if (params?.naming) sp.set('naming', params.naming);
    if (this.token) sp.set('t', this.token);
    return `/api/export?${sp.toString()}`;
  }

  // Planilhas Mestras (Dados Colab SAPORE & Matriz de Auditoria Documental)
  getSpreadsheets(): Promise<SpreadsheetsSummary> {
    return this.request<SpreadsheetsSummary>('/spreadsheets');
  }

  getMatrizCrs(params?: {
    regional?: string;
    solicita?: '1' | '0' | '';
    q?: string;
    page?: number;
    pageSize?: number;
  }): Promise<{ total: number; page: number; pageSize: number; rows: MatrizCrRow[]; regionals: string[] }> {
    const sp = new URLSearchParams();
    if (params?.regional) sp.set('regional', params.regional);
    if (params?.solicita !== undefined && params.solicita !== '') sp.set('solicita', params.solicita);
    if (params?.q) sp.set('q', params.q);
    if (params?.page) sp.set('page', String(params.page));
    if (params?.pageSize) sp.set('pageSize', String(params.pageSize));
    return this.request(`/spreadsheets/matriz?${sp.toString()}`);
  }

  async uploadSpreadsheets(
    files: File[],
    kind?: 'dados_colab' | 'matriz_auditoria',
  ): Promise<{ ok: boolean; loaded: any[]; summary: SpreadsheetsSummary }> {
    await this.ensureDemoAuth();
    const form = new FormData();
    files.forEach((f) => form.append('files', f));
    if (kind) form.append('kind', kind);

    const res = await fetch('/api/spreadsheets/upload', {
      method: 'POST',
      headers: { Authorization: `Bearer ${this.token}` },
      body: form,
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw new Error(err.error || 'Falha ao carregar planilha(s)');
    }
    return res.json();
  }

  syncSpreadsheetsFromReferencias(): Promise<{ ok: boolean; loaded: any[]; summary: SpreadsheetsSummary }> {
    return this.request('/spreadsheets/sync-referencias', { method: 'POST' });
  }

  deleteSpreadsheets(
    kind?: 'dados_colab' | 'matriz_auditoria',
  ): Promise<{ ok: boolean; summary: SpreadsheetsSummary }> {
    return this.request(
      kind ? `/spreadsheets?kind=${encodeURIComponent(kind)}` : '/spreadsheets',
      { method: 'DELETE' },
    );
  }

  // Etapa 2: Arquivos de Referência (Bases)
  getReferences(): Promise<{
    files: ReferenceFile[];
    coverage?: { region: string; modalities: Record<string, any> }[];
    expectedModalities?: string[];
    status: any;
    folder: string;
  }> {
    return this.request('/references');
  }

  getReferenceCrs(id: number): Promise<{ code: string; name: string; region: string; employees: number }[]> {
    return this.request(`/references/${id}/crs`);
  }

  async uploadReferences(
    items: { file: File; regional: string; modalidade: string }[],
    replaceId?: number,
  ): Promise<{ file: ReferenceFile; files: ReferenceFile[]; reclassified: any }> {
    await this.ensureDemoAuth();
    const uploadedFiles: ReferenceFile[] = [];
    let lastReclassified: any = null;

    for (let i = 0; i < items.length; i++) {
      const it = items[i];
      const form = new FormData();
      form.append('file', it.file);
      form.append('state', it.regional);
      form.append('regional', it.regional);
      form.append('modalidade', it.modalidade);
      form.append(
        'classifications',
        JSON.stringify([
          {
            regional: it.regional,
            modalidade: it.modalidade,
            originalName: it.file.name,
          },
        ]),
      );
      if (replaceId && i === 0) form.append('replaceId', String(replaceId));

      let res = await fetch('/api/references', {
        method: 'POST',
        headers: { Authorization: `Bearer ${this.token}` },
        body: form,
      });

      if (res.status === 401) {
        this.clearSession();
        await this.ensureDemoAuth();
        res = await fetch('/api/references', {
          method: 'POST',
          headers: { Authorization: `Bearer ${this.token}` },
          body: form,
        });
      }

      if (!res.ok) {
        const text = await res.text().catch(() => '');
        let errMsg = '';
        try {
          const parsed = JSON.parse(text);
          errMsg = parsed.error || parsed.message || '';
        } catch {
          errMsg = text.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 180);
        }
        throw new Error(errMsg || `Falha ao carregar arquivo-base (${it.file.name}) — HTTP ${res.status}`);
      }

      const data = await res.json();
      if (data.files && Array.isArray(data.files)) {
        uploadedFiles.push(...data.files);
      } else if (data.file) {
        uploadedFiles.push(data.file);
      }
      if (data.reclassified) {
        lastReclassified = data.reclassified;
      }
    }

    return {
      file: uploadedFiles[0],
      files: uploadedFiles,
      reclassified: lastReclassified,
    };
  }

  async uploadReference(file: File, replaceId?: number, regional?: string, modalidade?: string): Promise<{ file: ReferenceFile; reclassified: any }> {
    return this.uploadReferences(
      [{ file, regional: regional || '', modalidade: modalidade || 'MENSAL' }],
      replaceId,
    );
  }

  updateReferenceClassification(
    id: number,
    patch: { state?: string; modalidade?: string },
  ): Promise<{ ok: boolean; reclassified: any }> {
    return this.request(`/references/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(patch),
    });
  }

  updateReferenceState(id: number, state: string): Promise<{ ok: boolean }> {
    return this.updateReferenceClassification(id, { state });
  }

  deleteReference(id: number): Promise<{ ok: boolean }> {
    return this.request(`/references/${id}`, { method: 'DELETE' });
  }

  syncReferences(): Promise<{ ok: boolean; reclassified: any }> {
    return this.request('/references/sync', { method: 'POST' });
  }

  // Cadastro de Unidades
  getRegions(): Promise<Region[]> {
    return this.request<Region[]>('/regions');
  }

  createRegion(name: string): Promise<{ id: number; name?: string }> {
    return this.request('/regions', {
      method: 'POST',
      body: JSON.stringify({ name }),
    });
  }

  updateRegion(id: number, name: string): Promise<{ ok: boolean }> {
    return this.request(`/regions/${id}`, {
      method: 'PATCH',
      body: JSON.stringify({ name }),
    });
  }

  deleteRegion(id: number): Promise<{ ok: boolean }> {
    return this.request(`/regions/${id}`, { method: 'DELETE' });
  }

  getCrs(regionId?: number): Promise<CR[]> {
    const q = regionId ? `?region=${regionId}` : '';
    return this.request<CR[]>(`/crs${q}`);
  }

  createCr(data: { code: string; name: string; regionId?: number | null }): Promise<{ ok: boolean }> {
    return this.request('/crs', {
      method: 'POST',
      body: JSON.stringify(data),
    });
  }

  updateCr(code: string, data: { name?: string; regionId?: number | null }): Promise<{ ok: boolean }> {
    return this.request(`/crs/${code}`, {
      method: 'PATCH',
      body: JSON.stringify(data),
    });
  }

  getEmployees(params: {
    q?: string;
    cr?: string;
    region?: number;
    modalidade?: string;
    source?: string;
    page?: number;
    pageSize?: number;
  }): Promise<{ total: number; page: number; pageSize: number; rows: Employee[]; homonyms: number }> {
    const sp = new URLSearchParams();
    if (params.q) sp.set('q', params.q);
    if (params.cr) sp.set('cr', params.cr);
    if (params.region) sp.set('region', String(params.region));
    if (params.modalidade) sp.set('modalidade', params.modalidade);
    if (params.source) sp.set('source', params.source);
    if (params.page) sp.set('page', String(params.page));
    if (params.pageSize) sp.set('pageSize', String(params.pageSize));
    return this.request(`/employees?${sp.toString()}`);
  }

  createEmployee(data: {
    name: string;
    crCode: string;
    cpf?: string;
    matricula?: string;
    modalidade?: string;
    valorLiquido?: string;
  }): Promise<{ ok: boolean; reclassified: any }> {
    return this.request('/employees', {
      method: 'POST',
      body: JSON.stringify(data),
    });
  }

  updateEmployee(id: number, data: { name?: string; crCode?: string; cpf?: string; modalidade?: string }): Promise<{ ok: boolean; reclassified: any }> {
    return this.request(`/employees/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(data),
    });
  }

  deleteEmployee(id: number): Promise<{ ok: boolean }> {
    return this.request(`/employees/${id}`, { method: 'DELETE' });
  }

  async importEmployeesSpreadsheet(file: File): Promise<any> {
    await this.ensureDemoAuth();
    const form = new FormData();
    form.append('file', file);
    const res = await fetch('/api/employees/import', {
      method: 'POST',
      headers: { Authorization: `Bearer ${this.token}` },
      body: form,
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw new Error(err.error || 'Falha ao importar planilha');
    }
    return res.json();
  }

  getOverrides(): Promise<any[]> {
    return this.request<any[]>('/overrides');
  }

  deleteOverride(id: number): Promise<{ ok: boolean }> {
    return this.request(`/overrides/${id}`, { method: 'DELETE' });
  }

  // Configurações
  getSettings(): Promise<any> {
    return this.request('/settings');
  }

  saveSettings(patch: any): Promise<any> {
    return this.request('/settings', {
      method: 'PUT',
      body: JSON.stringify(patch),
    });
  }
}

export const api = new ApiClient();
