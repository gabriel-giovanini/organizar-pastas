import React, { useState, useEffect, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  FileStack,
  UploadCloud,
  FolderUp,
  CheckCircle2,
  AlertTriangle,
  Eye,
  Trash2,
  ArrowRight,
  RefreshCw,
  Building,
  Check,
  X,
} from 'lucide-react';
import { api } from '../api/client.js';
import { SpreadsheetsPanel } from '../components/re/SpreadsheetsPanel.js';
import { extractFilesFromDropEvent, extractFilesFromInput } from '../utils/folderUpload.js';
import type { ReSummary, RePage as RePageType } from '../types/index.js';

const REGIONAIS_SUGESTOES = [
  'Regional Bahia',
  'Regional São Paulo',
  'Regional Sergipe',
  'Regional Rio de Janeiro',
  'Regional Minas Gerais',
  'Regional Paraná',
  'Regional Pernambuco',
  'Regional Ceará',
  'Regional Rio Grande do Sul',
  'Regional Santa Catarina',
  'Regional Goiás',
  'Regional Espírito Santo',
  'Regional Pará',
  'Regional Amazonas',
  'Regional Maranhão',
  'Regional Mato Grosso',
  'Regional Mato Grosso do Sul',
  'Regional Distrito Federal',
  'Regional Alagoas',
  'Regional Paraíba',
  'Regional Rio Grande do Norte',
  'Regional Piauí',
  'Regional Tocantins',
  'Regional Rondônia',
  'Regional Acre',
  'Regional Amapá',
  'Regional Roraima',
];

export const RePage: React.FC = () => {
  const [summary, setSummary] = useState<ReSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [uploading, setUploading] = useState(false);
  const [uploadProgress, setUploadProgress] = useState('');
  const [defaultRegion, setDefaultRegion] = useState('Regional Bahia');
  const [activeTab, setActiveTab] = useState<'crs' | 'pages' | 'ignored' | 'review'>('crs');
  const [search, setSearch] = useState('');

  // Modal de edição/classificação manual de página do RE
  const [editingPage, setEditingPage] = useState<RePageType | null>(null);
  const [editCrCode, setEditCrCode] = useState('');
  const [editCrName, setEditCrName] = useState('');
  const [editRegion, setEditRegion] = useState('Regional Bahia');
  const [savingPage, setSavingPage] = useState(false);

  // Modal de visualização de PDF de página do RE
  const [viewingRePage, setViewingRePage] = useState<{ id: number; name: string } | null>(null);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const folderInputRef = useRef<HTMLInputElement>(null);
  const navigate = useNavigate();

  const loadSummary = () => {
    setLoading(true);
    api
      .getReSummary()
      .then((res) => {
        setSummary(res);
      })
      .catch(console.error)
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    loadSummary();
  }, []);

  const handleFilesSelected = async (filesList: { file: File; relativePath?: string }[]) => {
    if (!filesList.length) return;
    setUploading(true);
    try {
      const CHUNK = 25;
      let latestSummary: ReSummary | null = null;
      for (let i = 0; i < filesList.length; i += CHUNK) {
        const slice = filesList.slice(i, i + CHUNK);
        setUploadProgress(`Processando lote ${Math.min(i + CHUNK, filesList.length)} de ${filesList.length} arquivo(s)...`);
        latestSummary = await api.uploadReFiles(
          slice.map((s) => s.file),
          slice.map((s) => ({ name: s.file.name, relativePath: s.relativePath })),
          defaultRegion || undefined,
        );
      }
      if (latestSummary) setSummary(latestSummary);
      else loadSummary();
    } catch (e: any) {
      alert(`Erro no processamento do RE: ${e.message}`);
    } finally {
      setUploading(false);
      setUploadProgress('');
      if (fileInputRef.current) fileInputRef.current.value = '';
      if (folderInputRef.current) folderInputRef.current.value = '';
    }
  };

  const onInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const list = extractFilesFromInput(e.target.files, ['.pdf', '.zip']);
    handleFilesSelected(list);
  };

  const handleReconcile = async () => {
    try {
      const res = await api.reconcileRePages();
      setSummary(res.summary);
      alert(
        res.resolved > 0
          ? `${res.resolved} CR(s) do RE foram vinculados automaticamente às pastas dos Arquivos-Base pelo cruzamento de Nome/CPF dos colaboradores.`
          : 'Cruzamento do RE com os Arquivos-Base concluído.',
      );
    } catch (e: any) {
      alert(`Erro: ${e.message}`);
    }
  };

  const handleDeleteReFile = async (fileId: number, filename: string) => {
    if (!confirm(`Remover o arquivo RE "${filename}" e suas páginas separadas?`)) return;
    try {
      const res = await api.deleteReFile(fileId);
      setSummary(res.summary);
    } catch (e: any) {
      alert(`Erro: ${e.message}`);
    }
  };

  const openEditModal = (p: RePageType) => {
    setEditingPage(p);
    setEditCrCode(p.cr_code || '');
    setEditCrName(p.cr_name || '');
    setEditRegion(p.region_name || defaultRegion || 'Regional Bahia');
  };

  const handleSaveManualPage = async () => {
    if (!editingPage || !editCrCode.trim() || !editRegion.trim()) return;
    setSavingPage(true);
    try {
      const res = await api.classifyRePage(editingPage.id, {
        crCode: editCrCode.trim(),
        crName: editCrName.trim(),
        regionName: editRegion.trim(),
      });
      setSummary(res.summary);
      setEditingPage(null);
    } catch (e: any) {
      alert(`Erro: ${e.message}`);
    } finally {
      setSavingPage(false);
    }
  };

  const filteredCrs = (summary?.crs ?? []).filter((c) => {
    if (!search.trim()) return true;
    const q = search.toLowerCase();
    return (
      c.code.toLowerCase().includes(q) ||
      (c.name ?? '').toLowerCase().includes(q) ||
      (c.region ?? '').toLowerCase().includes(q)
    );
  });

  const matchedPagesCount = (summary?.pages ?? []).filter((p) => p.status === 'identificado').length;
  const ignoredPagesCount = (summary?.pages ?? []).filter((p) => p.status === 'ignorado').length;

  const filteredPages = (summary?.pages ?? []).filter((p) => {
    if (activeTab === 'pages' && p.status !== 'identificado') return false;
    if (activeTab === 'ignored' && p.status !== 'ignorado') return false;
    if (activeTab === 'review' && p.status !== 'revisao') return false;
    if (!search.trim()) return true;
    const q = search.toLowerCase();
    return (
      (p.cr_code ?? '').toLowerCase().includes(q) ||
      (p.cr_name ?? '').toLowerCase().includes(q) ||
      p.original_filename.toLowerCase().includes(q) ||
      p.sample_workers.some((w) => w.name.toLowerCase().includes(q) || w.cpf.includes(q))
    );
  });

  const formatPagesRange = (pageNumber?: number | null, endPage?: number | null, pagesList?: number[]) => {
    if (pagesList && pagesList.length > 1) {
      const min = Math.min(...pagesList);
      const max = Math.max(...pagesList);
      return `Págs. ${min}–${max} (${pagesList.length} págs. em 1 PDF)`;
    }
    if (pageNumber && endPage && endPage > pageNumber) {
      const count = endPage - pageNumber + 1;
      return `Págs. ${pageNumber}–${endPage} (${count} págs. em 1 PDF)`;
    }
    if (pageNumber) return `Pág. ${pageNumber}`;
    return '—';
  };

  return (
    <div className="space-y-7 max-w-[1360px] mx-auto pb-12">
      {/* Cabeçalho da Etapa 1 */}
      <div className="animate-reveal flex flex-col lg:flex-row lg:items-end justify-between gap-4">
        <div>
          <span className="kicker block mb-2">Etapa RE & Planilhas</span>
          <h1 className="font-display text-2xl sm:text-3xl font-extrabold text-slate-900 tracking-[-0.03em] leading-tight">
            Arquivo RE e Planilhas Mestras
          </h1>
          <p className="text-sm text-slate-600 mt-1.5">
            Suba as planilhas (Dados Colab e Matriz) e o PDF do RE para cruzar colaboradores e separar automaticamente os CRs com Encargos = SIM.
          </p>
        </div>

        <div className="flex items-center gap-3 shrink-0">
          {summary && summary.totalFiles > 0 && (
            <button
              onClick={handleReconcile}
              className="btn-secondary px-4 py-2.5 text-xs cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5 text-slate-500" />
              <span>Recruzar RE</span>
            </button>
          )}
          <button
            onClick={() => navigate('/arquivos-referencia')}
            className="btn-primary-brand px-5 py-2.5 text-xs cursor-pointer"
          >
            <span>Avançar para Arquivos-Base</span>
            <span aria-hidden="true" className="text-sm leading-none opacity-80">›</span>
          </button>
        </div>
      </div>

      {/* Planilhas Mestras (.xlsx) ligadas ao RE */}
      <div className="animate-reveal-1">
        <SpreadsheetsPanel onUpdated={loadSummary} />
      </div>

      {/* Área Limpa de Envio do RE */}
      <div className="animate-reveal-2 surface-card p-6">
        <div
          onClick={() => !uploading && fileInputRef.current?.click()}
          onDragOver={(e) => e.preventDefault()}
          onDrop={async (e) => {
            e.preventDefault();
            if (uploading) return;
            const list = await extractFilesFromDropEvent(e.dataTransfer, ['.pdf', '.zip']);
            handleFilesSelected(list);
          }}
          className="border-2 border-dashed border-slate-200 hover:border-[#0F5C4D] rounded-xl p-8 text-center bg-slate-50/40 hover:bg-slate-50 transition-colors cursor-pointer"
        >
          <UploadCloud className="w-8 h-8 text-slate-400 mx-auto mb-2.5" />
          <div className="text-sm font-semibold text-slate-900">
            {uploading
              ? uploadProgress || 'Lendo colaboradores do RE e cruzando com os Arquivos-Base...'
              : 'Arraste o arquivo RE (PDF consolidado ou ZIP) ou clique para selecionar'}
          </div>
          <p className="text-xs text-slate-500 mt-1">
            Apenas os CRs que possuem comprovantes/bases ativos recebem o arquivo RE_CR.&lt;NUMERO&gt;.pdf.
          </p>

          <div className="flex flex-wrap items-center justify-center gap-3 mt-5">
            <button
              type="button"
              disabled={uploading}
              onClick={(e) => {
                e.stopPropagation();
                fileInputRef.current?.click();
              }}
              className="px-4 py-2 rounded-lg text-xs font-semibold bg-[#0A0F0E] text-white hover:bg-slate-800 cursor-pointer"
            >
              Selecionar PDF ou ZIP
            </button>
            <button
              type="button"
              disabled={uploading}
              onClick={(e) => {
                e.stopPropagation();
                folderInputRef.current?.click();
              }}
              className="px-4 py-2 rounded-lg text-xs font-semibold bg-white border border-slate-200 text-slate-700 hover:bg-slate-50 inline-flex items-center gap-2 cursor-pointer"
            >
              <FolderUp className="w-3.5 h-3.5" />
              <span>Enviar Pasta</span>
            </button>
          </div>

          <input
            ref={fileInputRef}
            type="file"
            multiple
            accept=".pdf,.zip,application/pdf,application/zip"
            className="hidden"
            onChange={onInputChange}
          />
          <input
            ref={folderInputRef}
            type="file"
            {...({ webkitdirectory: '', directory: '' } as any)}
            className="hidden"
            onChange={onInputChange}
          />
        </div>
        <datalist id="regionais-list">
          {REGIONAIS_SUGESTOES.map((r) => (
            <option key={r} value={r} />
          ))}
        </datalist>
      </div>

      {/* Faixa Unificada de Indicadores do RE */}
      <div className="bg-white rounded-xl border border-slate-200/90 grid grid-cols-2 lg:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-slate-200/80 tabular-nums">
        <div className="p-5 px-6">
          <span className="text-xs font-medium text-slate-500">Total de Páginas no RE</span>
          <div className="text-2xl font-bold text-slate-900 mt-1.5">
            {(summary?.totalPages ?? 0).toLocaleString('pt-BR')}
          </div>
          <span className="text-xs text-slate-400 mt-1 block">{summary?.totalFiles ?? 0} arquivo(s)</span>
        </div>

        <div className="p-5 px-6">
          <span className="text-xs font-medium text-slate-500">REs Vinculados</span>
          <div className="text-2xl font-bold text-emerald-700 mt-1.5">
            {(summary?.crsIdentified ?? 0).toLocaleString('pt-BR')}
          </div>
          <span className="text-xs text-slate-400 mt-1 block">PDFs gerados nos CRs ativos</span>
        </div>

        <div className="p-5 px-6">
          <span className="text-xs font-medium text-slate-500">Pastas de CR Ativas</span>
          <div className="text-2xl font-bold text-slate-900 mt-1.5">
            {(summary?.foldersCreated ?? 0).toLocaleString('pt-BR')}
          </div>
          <span className="text-xs text-slate-400 mt-1 block">Presentes nas bases</span>
        </div>

        <div className="p-5 px-6">
          <span className="text-xs font-medium text-slate-500">Unidades Ignoradas</span>
          <div className="text-2xl font-bold text-slate-500 mt-1.5">
            {(summary?.pagesIgnored ?? ignoredPagesCount).toLocaleString('pt-BR')}
          </div>
          <span className="text-xs text-slate-400 mt-1 block">Sem envio de comprovantes</span>
        </div>
      </div>

      {/* Arquivos RE Enviados */}
      {summary && summary.files.length > 0 && (
        <div className="bg-white rounded border border-slate-200 p-4">
          <h3 className="text-xs font-bold uppercase tracking-wider text-slate-800 mb-2.5">
            Arquivos RE Carregados ({summary.files.length})
          </h3>
          <div className="flex flex-wrap gap-2">
            {summary.files.map((f) => (
              <div
                key={f.id}
                className="inline-flex items-center gap-2.5 px-3 py-1.5 rounded bg-slate-50 border border-slate-200 text-xs"
              >
                <FileStack className="w-3.5 h-3.5 text-[#0F5C4D]" />
                <span className="font-mono font-semibold text-slate-900">{f.filename}</span>
                <span className="text-slate-500 tabular-nums">({f.total_pages} pág.)</span>
                <button
                  onClick={() => handleDeleteReFile(f.id, f.filename)}
                  className="text-slate-400 hover:text-red-700 cursor-pointer"
                  title="Remover este arquivo RE"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Abas: Lista de CRs Ativos vs REs Vinculados vs Ignorados vs Revisão */}
      <div className="bg-white rounded border border-slate-200">
        <div className="px-4 py-3 border-b border-slate-200 bg-slate-50 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-1">
            <button
              onClick={() => setActiveTab('crs')}
              className={`px-3 py-1.5 rounded text-xs font-semibold cursor-pointer ${
                activeTab === 'crs' ? 'bg-[#0A0F0E] text-white' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              CRs Ativos nas Bases ({summary?.crs.length ?? 0})
            </button>
            <button
              onClick={() => setActiveTab('pages')}
              className={`px-3 py-1.5 rounded text-xs font-semibold cursor-pointer ${
                activeTab === 'pages' ? 'bg-[#0A0F0E] text-white' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              REs Vinculados ({matchedPagesCount})
            </button>
            <button
              onClick={() => setActiveTab('ignored')}
              className={`px-3 py-1.5 rounded text-xs font-semibold cursor-pointer ${
                activeTab === 'ignored' ? 'bg-slate-700 text-white' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Ignorados / Sem Base ({ignoredPagesCount})
            </button>
            {(summary?.pagesReview ?? 0) > 0 && (
              <button
                onClick={() => setActiveTab('review')}
                className={`px-3 py-1.5 rounded text-xs font-semibold flex items-center gap-1.5 cursor-pointer ${
                  activeTab === 'review' ? 'bg-amber-600 text-white' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <span>Aguardando Base</span>
                <span className="px-1.5 py-0.2 rounded bg-amber-100 text-amber-900 text-[10px] font-bold tabular-nums">
                  {summary?.pagesReview ?? 0}
                </span>
              </button>
            )}
          </div>

          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Filtrar por CR, empresa, colaborador ou CPF..."
            className="px-3 py-1.5 bg-white border border-slate-300 rounded text-xs w-full sm:w-64"
          />
        </div>

        {activeTab === 'crs' ? (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/60 text-slate-600 font-semibold uppercase tracking-wider text-[11px]">
                  <th className="py-2.5 px-4">Código CR</th>
                  <th className="py-2.5 px-4">Estabelecimento / Empresa</th>
                  <th className="py-2.5 px-4">Regional</th>
                  <th className="py-2.5 px-4">Arquivo RE Gerado</th>
                  <th className="py-2.5 px-4">Páginas no RE Original</th>
                  <th className="py-2.5 px-4">Trabalhadores</th>
                  <th className="py-2.5 px-4 text-right">Ações</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {filteredCrs.length > 0 ? (
                  filteredCrs.map((cr) => (
                    <tr key={cr.code} className="hover:bg-slate-50">
                      <td className="py-2.5 px-4 font-mono font-bold text-slate-900">CR.{cr.code}</td>
                      <td className="py-2.5 px-4 font-semibold text-slate-800">
                        {cr.name || <span className="text-slate-400 font-normal">Sem descrição</span>}
                      </td>
                      <td className="py-2.5 px-4 text-slate-700">{cr.region || '—'}</td>
                      <td className="py-2.5 px-4 font-mono text-xs">
                        {cr.has_re ? (
                          <span className="inline-flex items-center gap-1.5 text-emerald-700 font-semibold">
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            RE_CR.{cr.code}.pdf
                          </span>
                        ) : (
                          <span className="text-slate-400">
                            Sem RE vinculado
                          </span>
                        )}
                      </td>
                      <td className="py-2.5 px-4 font-mono text-slate-700 tabular-nums">
                        {cr.page_number ? (
                          <div>
                            <span className="font-semibold">
                              {formatPagesRange(cr.page_number, cr.end_page, cr.pages_list)}
                            </span>
                            {cr.original_filename && (
                              <span className="block text-[10px] text-slate-400 truncate max-w-[180px]">
                                {cr.original_filename}
                              </span>
                            )}
                          </div>
                        ) : (
                          '—'
                        )}
                      </td>
                      <td className="py-2.5 px-4 tabular-nums text-slate-700">
                        {cr.workers_count ?? cr.employees_count ?? 0}
                      </td>
                      <td className="py-2.5 px-4 text-right">
                        {cr.re_page_id && (
                          <button
                            onClick={() =>
                              setViewingRePage({
                                id: cr.re_page_id!,
                                name: `RE_CR.${cr.code}.pdf`,
                              })
                            }
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded text-xs font-semibold text-[#0F5C4D] hover:bg-slate-100 border border-transparent hover:border-slate-200 cursor-pointer"
                          >
                            <Eye className="w-3.5 h-3.5" />
                            <span>Abrir PDF</span>
                          </button>
                        )}
                      </td>
                    </tr>
                  ))
                ) : (
                  <tr>
                    <td colSpan={7} className="py-8 text-center text-slate-500">
                      {loading
                        ? 'Carregando CRs...'
                        : 'Nenhum CR ativo ainda. Envie os Arquivos-Base na Etapa 2 e o RE aqui para vincular automaticamente.'}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/60 text-slate-600 font-semibold uppercase tracking-wider text-[11px]">
                  <th className="py-2.5 px-4">Páginas no RE</th>
                  <th className="py-2.5 px-4">Status</th>
                  <th className="py-2.5 px-4">CR Vinculado</th>
                  <th className="py-2.5 px-4">Estabelecimento / Tomador</th>
                  <th className="py-2.5 px-4">Regional</th>
                  <th className="py-2.5 px-4">Trabalhadores na Unidade</th>
                  <th className="py-2.5 px-4 text-right">Operações</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {filteredPages.length > 0 ? (
                  filteredPages.map((p) => (
                    <tr key={p.id} className="hover:bg-slate-50">
                      <td className="py-2.5 px-4 font-mono text-slate-800 tabular-nums">
                        <div className="font-bold">
                          {formatPagesRange(p.page_number, p.end_page, p.pages_list)}
                        </div>
                        <div className="text-[10px] text-slate-500 truncate max-w-[160px]" title={p.original_filename}>
                          {p.original_filename}
                        </div>
                      </td>
                      <td className="py-2.5 px-4">
                        {p.status === 'identificado' ? (
                          <span className="inline-flex items-center gap-1.5 text-emerald-700 font-semibold text-xs">
                            <span className="w-1.5 h-1.5 rounded-xs bg-emerald-600" />
                            Vinculado à Base
                          </span>
                        ) : p.status === 'ignorado' ? (
                          <span className="inline-flex items-center gap-1.5 text-slate-500 font-medium text-xs">
                            <span className="w-1.5 h-1.5 rounded-xs bg-slate-400" />
                            Ignorado (Sem Base)
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1.5 text-amber-700 font-semibold text-xs">
                            <span className="w-1.5 h-1.5 rounded-xs bg-amber-600" />
                            Aguardando Base
                          </span>
                        )}
                      </td>
                      <td className="py-2.5 px-4 font-mono">
                        {p.cr_code ? (
                          <div>
                            <span className="font-bold text-slate-900">CR.{p.cr_code}</span>
                            {p.cr_name && <span className="block text-[11px] font-sans text-slate-600">{p.cr_name}</span>}
                          </div>
                        ) : (
                          <span className="text-slate-400 font-sans">Fora das bases enviadas</span>
                        )}
                      </td>
                      <td className="py-2.5 px-4 font-mono text-[11px] text-slate-600">
                        <div>Estab: {p.estabelecimento_cnpj || '—'}</div>
                        <div>Tomador: {p.tomador_cnpj || '—'}</div>
                      </td>
                      <td className="py-2.5 px-4 text-slate-700">{p.region_name || '—'}</td>
                      <td className="py-2.5 px-4">
                        <div className="font-semibold text-slate-900 tabular-nums">{p.workers_count} trabalhador(es)</div>
                        {p.sample_workers.length > 0 && (
                          <div className="text-[10px] text-slate-500 truncate max-w-[240px]">
                            Ex: {p.sample_workers.map((w) => w.name).join(', ')}
                          </div>
                        )}
                      </td>
                      <td className="py-2.5 px-4 text-right">
                        <div className="flex items-center justify-end gap-1.5">
                          {p.status === 'identificado' && (
                            <button
                              onClick={() =>
                                setViewingRePage({
                                  id: p.id,
                                  name: p.output_filename || `Pagina_${p.page_number}.pdf`,
                                })
                              }
                              className="px-2.5 py-1 rounded text-xs font-semibold bg-white border border-slate-300 text-slate-700 hover:bg-slate-50 cursor-pointer"
                            >
                              Ver PDF
                            </button>
                          )}
                          <button
                            onClick={() => openEditModal(p)}
                            className="px-2.5 py-1 rounded text-xs font-semibold bg-[#0A0F0E] text-white hover:bg-slate-800 cursor-pointer"
                          >
                            {p.status === 'identificado' ? 'Editar CR' : 'Ativar Manualmente'}
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))
                ) : (
                  <tr>
                    <td colSpan={7} className="py-8 text-center text-slate-500">
                      Nenhuma unidade do RE encontrada para este filtro.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Modal de Classificação Manual de Página do RE */}
      {editingPage && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4">
          <div className="w-full max-w-lg bg-white rounded border border-slate-300 shadow-xl overflow-hidden">
            <div className="px-5 py-3.5 bg-slate-50 border-b border-slate-200 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Building className="w-4 h-4 text-slate-700" />
                <h3 className="text-xs font-bold uppercase tracking-wider text-slate-900">
                  Classificar {formatPagesRange(editingPage.page_number, editingPage.end_page, editingPage.pages_list)} do RE
                </h3>
              </div>
              <button
                onClick={() => setEditingPage(null)}
                className="p-1 text-slate-400 hover:text-slate-700 rounded cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-4 text-xs">
              <div className="p-3 rounded bg-slate-50 border border-slate-200 space-y-1">
                <div className="font-mono text-slate-700">
                  Arquivo: <strong>{editingPage.original_filename}</strong> ({formatPagesRange(editingPage.page_number, editingPage.end_page, editingPage.pages_list)})
                </div>
                <div className="font-mono text-slate-600">
                  Estabelecimento: {editingPage.estabelecimento_cnpj || '—'} • Tomador: {editingPage.tomador_cnpj || '—'}
                </div>
                {editingPage.sample_workers.length > 0 && (
                  <div className="text-slate-600 pt-1">
                    <strong>Trabalhadores ({editingPage.workers_count}):</strong>{' '}
                    {editingPage.sample_workers.map((w) => `${w.name} (${w.cpf})`).join(', ')}
                  </div>
                )}
              </div>

              <div>
                <label className="block font-semibold text-slate-700 mb-1">Número do CR *</label>
                <input
                  type="text"
                  value={editCrCode}
                  onChange={(e) => setEditCrCode(e.target.value)}
                  placeholder="Ex: 10010001"
                  className="w-full px-3 py-1.5 border border-slate-300 rounded font-mono font-bold text-slate-900"
                />
              </div>

              <div>
                <label className="block font-semibold text-slate-700 mb-1">Nome da Empresa / Estabelecimento</label>
                <input
                  type="text"
                  value={editCrName}
                  onChange={(e) => setEditCrName(e.target.value)}
                  placeholder="Ex: UNIDADE CORPORATIVA EXEMPLO LTDA"
                  className="w-full px-3 py-1.5 border border-slate-300 rounded uppercase text-slate-900"
                />
              </div>

              <div>
                <label className="block font-semibold text-slate-700 mb-1">Regional *</label>
                <input
                  type="text"
                  list="regionais-list"
                  value={editRegion}
                  onChange={(e) => setEditRegion(e.target.value)}
                  placeholder="Ex: Regional Bahia"
                  className="w-full px-3 py-1.5 border border-slate-300 rounded font-semibold text-slate-900"
                />
              </div>
            </div>

            <div className="px-5 py-3 bg-slate-50 border-t border-slate-200 flex justify-end gap-2">
              <button
                onClick={() => setEditingPage(null)}
                className="px-3.5 py-1.5 rounded text-xs font-semibold text-slate-700 hover:bg-slate-200 cursor-pointer"
              >
                Cancelar
              </button>
              <button
                disabled={!editCrCode.trim() || !editRegion.trim() || savingPage}
                onClick={handleSaveManualPage}
                className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded text-xs font-semibold bg-[#0F5C4D] text-white hover:bg-[#0B463B] cursor-pointer"
              >
                <Check className="w-3.5 h-3.5" />
                <span>Confirmar CR e Gerar RE_CR.{editCrCode.trim() || 'XXXX'}.pdf</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal de Visualização de PDF Individual do RE */}
      {viewingRePage && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/70 p-4">
          <div className="w-full max-w-4xl h-[85vh] bg-white rounded border border-slate-300 shadow-xl flex flex-col overflow-hidden">
            <div className="px-4 py-3 bg-slate-900 text-white flex items-center justify-between">
              <span className="text-xs font-mono font-bold">{viewingRePage.name}</span>
              <button
                onClick={() => setViewingRePage(null)}
                className="p-1 text-slate-300 hover:text-white rounded cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <iframe
              src={api.getRePagePdfUrl(viewingRePage.id)}
              className="w-full flex-1 border-0"
              title={viewingRePage.name}
            />
          </div>
        </div>
      )}
    </div>
  );
};
