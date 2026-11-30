import React, { useState, useEffect, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  FileSpreadsheet,
  Upload,
  RefreshCw,
  Building,
  Users,
  Eye,
  Trash2,
  X,
  ArrowRight,
  CheckCircle2,
  Plus,
  Table2,
  Search,
} from 'lucide-react';
import { api } from '../api/client.js';
import { StatusBadge } from '../components/common/Badge.js';
import { extractFilesFromDropEvent, extractFilesFromInput } from '../utils/folderUpload.js';
import type {
  ReferenceFile,
  ModalidadeBase,
  SpreadsheetsSummary,
  MatrizCrRow,
} from '../types/index.js';

const MODALIDADES: ModalidadeBase[] = [
  'MENSAL 1ª JANELA',
  'MENSAL 2ª JANELA',
  'ADIANTAMENTO',
  'FÉRIAS',
  '13º',
];

const REGIONAIS_LIST = [
  'Regional Bahia',
  'Regional Curitiba',
  'Regional Escolas',
  'Regional Eventos',
  'Regional Goiás',
  'Regional Minas',
  'Regional Minas Gerais',
  'Regional Recife',
  'Regional Remotes',
  'Regional Rio',
  'Regional Rio de Janeiro',
  'Regional SPI',
  'Regional SPM',
  'Regional Sul',
  'Regional São Paulo',
  'Regional Sergipe',
  'Regional Amazonas',
  'Regional Acre',
  'Regional Alagoas',
  'Regional Amapá',
  'Regional Ceará',
  'Regional Distrito Federal',
  'Regional Espírito Santo',
  'Regional Maranhão',
  'Regional Mato Grosso',
  'Regional Mato Grosso do Sul',
  'Regional Pará',
  'Regional Paraíba',
  'Regional Paraná',
  'Regional Pernambuco',
  'Regional Piauí',
  'Regional Rio Grande do Norte',
  'Regional Rio Grande do Sul',
  'Regional Rondônia',
  'Regional Roraima',
  'Regional Santa Catarina',
  'Regional Tocantins',
];

function guessInitialClassification(filename: string): { regional: string; modalidade: ModalidadeBase } {
  const u = filename.toUpperCase();
  let modalidade: ModalidadeBase = 'MENSAL 1ª JANELA';
  if (u.includes('2 JANELA') || u.includes('2A JANELA') || u.includes('2_JANELA')) modalidade = 'MENSAL 2ª JANELA';
  else if (u.includes('1 JANELA') || u.includes('1A JANELA') || u.includes('1_JANELA')) modalidade = 'MENSAL 1ª JANELA';
  else if (u.includes('ADTO') || u.includes('ADIANTAMENTO')) modalidade = 'ADIANTAMENTO';
  else if (u.includes('FERIAS') || u.includes('FÉRIAS')) modalidade = 'FÉRIAS';
  else if (u.includes('13')) modalidade = '13º';

  const normFile = u.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[_\-.]+/g, ' ');

  // Ordena pelos nomes mais longos primeiro (ex: "Mato Grosso do Sul" antes de "Mato Grosso", "Rio Grande do Sul" antes de "Sul")
  const sortedList = [...REGIONAIS_LIST].sort((a, b) => b.length - a.length);
  for (const r of sortedList) {
    const statePart = r.replace(/^Regional\s+/i, '').toUpperCase();
    const normState = statePart.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[_\-.]+/g, ' ');
    if (new RegExp(`(^|\\s)${normState}(\\s|$)`).test(normFile)) {
      return { regional: r, modalidade };
    }
  }

  // Caso o nome do arquivo tenha "REGIONAL <QUALQUER NOME>" (ex: _REGIONAL_SERGIPE_MENSAL ou _REGIONAL_FILIAL_X_ADTO)
  const m = normFile.match(/REGIONAL\s+([A-Z0-9 ]+?)(?:\s+MENSAL|\s+ADTO|\s+ADIANTAMENTO|\s+FERIAS|\s+13|\s+QUINZENAL|\s+\d|$)/);
  if (m && m[1].trim().length >= 2) {
    const rawName = m[1].trim().toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase());
    return { regional: `Regional ${rawName}`, modalidade };
  }

  return { regional: 'Regional Bahia', modalidade };
}

type StagedBase = {
  file: File;
  regional: string;
  modalidade: ModalidadeBase;
};

export const ReferencesPage: React.FC = () => {
  const [files, setFiles] = useState<ReferenceFile[]>([]);
  const [coverage, setCoverage] = useState<{ region: string; modalities: Record<string, any> }[]>([]);
  const [spreadsheets, setSpreadsheets] = useState<SpreadsheetsSummary | null>(null);
  const [, setLoading] = useState(true);
  const [syncing, setSyncing] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [uploadingSheet, setUploadingSheet] = useState(false);

  // Modal de consulta da Matriz de Auditoria Documental
  const [showMatrizModal, setShowMatrizModal] = useState(false);
  const [matrizRows, setMatrizRows] = useState<MatrizCrRow[]>([]);
  const [loadingMatriz, setLoadingMatriz] = useState(false);
  const [matrizSearch, setMatrizSearch] = useState('');
  const [matrizFilterSolicita, setMatrizFilterSolicita] = useState<'todos' | 'sim' | 'nao'>('todos');

  // Fila de preparação (staging) para classificar cada arquivo individualmente antes de enviar
  const [staged, setStaged] = useState<StagedBase[]>([]);

  // Substituição de base enviada incorretamente
  const [replaceTarget, setReplaceTarget] = useState<ReferenceFile | null>(null);
  const replaceInputRef = useRef<HTMLInputElement>(null);

  // Inspeção de CRs de uma base
  const [inspectingFile, setInspectingFile] = useState<ReferenceFile | null>(null);
  const [inspectingCrs, setInspectingCrs] = useState<any[]>([]);
  const [loadingCrs, setLoadingCrs] = useState(false);

  const uploadInputRef = useRef<HTMLInputElement>(null);
  const uploadFolderRef = useRef<HTMLInputElement>(null);
  const sheetInputRef = useRef<HTMLInputElement>(null);
  const navigate = useNavigate();

  const loadData = () => {
    setLoading(true);
    Promise.all([api.getReferences(), api.getSpreadsheets()])
      .then(([refRes, sheetRes]) => {
        setFiles(refRes.files || []);
        setCoverage(refRes.coverage ?? []);
        setSpreadsheets(sheetRes);
      })
      .catch(console.error)
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    loadData();
  }, []);

  const handleOpenMatrizModal = async () => {
    setShowMatrizModal(true);
    setLoadingMatriz(true);
    try {
      const res = await api.getMatrizCrs({
        pageSize: 2000,
      });
      setMatrizRows(res.rows || []);
    } catch (err) {
      console.error(err);
    } finally {
      setLoadingMatriz(false);
    }
  };

  const handleUploadSpreadsheetChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    if (!e.target.files || e.target.files.length === 0) return;
    const list: File[] = [];
    for (let i = 0; i < e.target.files.length; i++) {
      const f = e.target.files[i];
      const lower = f.name.toLowerCase();
      if (lower.endsWith('.xlsx') || lower.endsWith('.xls')) {
        list.push(f);
      }
    }
    if (!list.length) return;
    setUploadingSheet(true);
    try {
      const res = await api.uploadSpreadsheets(list);
      setSpreadsheets(res.summary);
      loadData();
      alert(`${list.length} planilha(s) mestra(s) atualizada(s) com sucesso.`);
    } catch (err: any) {
      alert(`Erro ao atualizar planilhas: ${err.message}`);
    } finally {
      setUploadingSheet(false);
      if (sheetInputRef.current) sheetInputRef.current.value = '';
    }
  };

  const handleSyncReferenciasFolder = async () => {
    setUploadingSheet(true);
    try {
      const res = await api.syncSpreadsheetsFromReferencias();
      setSpreadsheets(res.summary);
      loadData();
      alert(
        res.loaded.length > 0
          ? `${res.loaded.length} planilha(s) recarregada(s) diretamente da pasta /referencias.`
          : 'Nenhuma planilha encontrada na pasta /referencias.',
      );
    } catch (err: any) {
      alert(`Erro: ${err.message}`);
    } finally {
      setUploadingSheet(false);
    }
  };

  const handleSelectFilesForStaging = (e: React.ChangeEvent<HTMLInputElement>) => {
    const items = extractFilesFromInput(e.target.files, ['.pdf']);
    if (!items.length) return;
    const added: StagedBase[] = items.map((item) => {
      const guess = guessInitialClassification(item.relativePath || item.file.name);
      return {
        file: item.file,
        regional: guess.regional,
        modalidade: guess.modalidade,
      };
    });
    setStaged((prev) => [...prev, ...added]);
    if (uploadInputRef.current) uploadInputRef.current.value = '';
    if (uploadFolderRef.current) uploadFolderRef.current.value = '';
  };

  const handleDropBases = async (e: React.DragEvent) => {
    e.preventDefault();
    const items = await extractFilesFromDropEvent(e.dataTransfer, ['.pdf']);
    if (!items.length) return;
    const added: StagedBase[] = items.map((item) => {
      const guess = guessInitialClassification(item.relativePath || item.file.name);
      return {
        file: item.file,
        regional: guess.regional,
        modalidade: guess.modalidade,
      };
    });
    setStaged((prev) => [...prev, ...added]);
  };

  const handleUploadStaged = async () => {
    if (!staged.length) return;
    setUploading(true);
    try {
      const res = await api.uploadReferences(staged);
      setStaged([]);
      loadData();
      alert(
        `${res.files?.length || 1} arquivo(s)-base processado(s) com sucesso. ${
          res.reclassified?.organizados
            ? `${res.reclassified.organizados} comprovante(s) pendente(s) foram classificados automaticamente.`
            : ''
        }`,
      );
    } catch (err: any) {
      alert(`Erro no envio das bases: ${err.message}`);
    } finally {
      setUploading(false);
    }
  };

  const handleReplaceFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    if (!f || !replaceTarget) return;
    setUploading(true);
    try {
      await api.uploadReferences(
        [
          {
            file: f,
            regional: replaceTarget.state || 'Regional Bahia',
            modalidade: replaceTarget.modalidade || 'MENSAL',
          },
        ],
        replaceTarget.id,
      );
      setReplaceTarget(null);
      loadData();
    } catch (err: any) {
      alert(`Erro ao substituir base: ${err.message}`);
    } finally {
      setUploading(false);
      if (replaceInputRef.current) replaceInputRef.current.value = '';
    }
  };

  const handleUpdateClassification = async (
    id: number,
    patch: { state?: string; modalidade?: string },
  ) => {
    try {
      await api.updateReferenceClassification(id, patch);
      loadData();
    } catch (err: any) {
      alert(`Erro ao atualizar classificação: ${err.message}`);
    }
  };

  const handleSync = async () => {
    setSyncing(true);
    try {
      const res = await api.syncReferences();
      alert(
        `Bases reprocessadas com sucesso. ${res.reclassified.organizados} comprovante(s) reclassificado(s).`,
      );
      loadData();
    } catch (err: any) {
      alert(`Erro: ${err.message}`);
    } finally {
      setSyncing(false);
    }
  };

  const handleDelete = async (id: number, filename: string) => {
    if (!confirm(`Confirmar remoção do arquivo-base "${filename}" e seus registros?`)) return;
    try {
      await api.deleteReference(id);
      loadData();
    } catch (err: any) {
      alert(`Erro: ${err.message}`);
    }
  };

  const handleInspect = async (rf: ReferenceFile) => {
    setInspectingFile(rf);
    setLoadingCrs(true);
    try {
      const rows = await api.getReferenceCrs(rf.id);
      setInspectingCrs(rows);
    } catch (err: any) {
      console.error(err);
    } finally {
      setLoadingCrs(false);
    }
  };

  const totalEmployees = files.reduce((acc, f) => acc + (f.employees_count || 0), 0);
  const totalCrs = files.reduce((acc, f) => acc + (f.crs_count || 0), 0);

  const filteredMatrizRows = matrizRows.filter((r) => {
    if (matrizFilterSolicita === 'sim' && r.solicita_comprovantes !== 1) return false;
    if (matrizFilterSolicita === 'nao' && r.solicita_comprovantes !== 0) return false;
    if (!matrizSearch.trim()) return true;
    const q = matrizSearch.toLowerCase();
    return (
      r.cr_code.toLowerCase().includes(q) ||
      (r.nome_cr || '').toLowerCase().includes(q) ||
      (r.regional || '').toLowerCase().includes(q) ||
      (r.status_cr || '').toLowerCase().includes(q)
    );
  });

  return (
    <div className="space-y-7 max-w-[1360px] mx-auto pb-12">
      {/* Cabeçalho */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 bg-white p-6 rounded-xl border border-slate-200/90">
        <div>
          <h1 className="text-xl font-bold text-slate-900 tracking-tight">
            Planilhas da Folha e Arquivos-Base
          </h1>
          <p className="text-sm text-slate-500 mt-1">
            Planilhas mensais (Dados Colab e Matriz) e PDFs de Relação Bancária por regional.
          </p>
        </div>

        <div className="flex items-center gap-3 shrink-0">
          <button
            onClick={handleSync}
            disabled={syncing || files.length === 0}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg text-xs font-semibold bg-white border border-slate-200 text-slate-700 hover:bg-slate-50 transition-colors cursor-pointer disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 text-slate-500 ${syncing ? 'animate-spin' : ''}`} />
            <span>Reprocessar Bases</span>
          </button>

          {files.length > 0 && (
            <button
              onClick={() => navigate('/novo-processamento')}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg text-xs font-semibold bg-[#0369A1] text-white hover:bg-[#075985] transition-colors cursor-pointer"
            >
              <span>Avançar para Comprovantes</span>
              <ArrowRight className="w-4 h-4" />
            </button>
          )}
        </div>
      </div>

      {/* Painel das Planilhas Mestras (Dados Colab SAPORE & Matriz de Auditoria Documental) */}
      <div className="bg-white rounded-xl border border-slate-200/90 p-6 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="text-sm font-semibold text-slate-900">
              Planilhas Mestras do Mês (.xlsx)
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Dados Colab SAPORE e Matriz de Auditoria Documental para enriquecimento de nomes e filtro de CRs ativos.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={handleOpenMatrizModal}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold bg-white border border-slate-200 text-slate-700 hover:bg-slate-50 cursor-pointer"
            >
              <Eye className="w-3.5 h-3.5 text-[#0369A1]" />
              <span>Ver Matriz ({spreadsheets?.matriz?.totalCrs ?? 0} CRs)</span>
            </button>
            <button
              type="button"
              disabled={uploadingSheet}
              onClick={() => sheetInputRef.current?.click()}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-semibold bg-[#0F172A] text-white hover:bg-slate-800 cursor-pointer"
            >
              <Upload className="w-3.5 h-3.5" />
              <span>{uploadingSheet ? 'Atualizando...' : 'Subir Planilhas (.xlsx)'}</span>
            </button>
            <input
              ref={sheetInputRef}
              type="file"
              multiple
              accept=".xlsx,.xls"
              className="hidden"
              onChange={handleUploadSpreadsheetChange}
            />
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 tabular-nums">
          {/* Card 1: Dados Colab SAPORE */}
          <div className="p-4 rounded-xl bg-slate-50/70 border border-slate-200/80 flex items-start justify-between gap-3">
            <div className="space-y-1">
              <div className="text-xs font-semibold text-slate-700">
                Dados Colab (Folha)
              </div>
              <div className="text-xs font-mono font-medium text-slate-800">
                {spreadsheets?.files.find((f) => f.kind === 'dados_colab')?.filename || 'Nenhum arquivo carregado'}
              </div>
              <div className="text-xs text-slate-500">
                <strong>{(spreadsheets?.dadosColab?.totalEmployees ?? 0).toLocaleString('pt-BR')}</strong> colaboradores em{' '}
                <strong>{(spreadsheets?.dadosColab?.totalCrs ?? 0).toLocaleString('pt-BR')}</strong> CRs
              </div>
            </div>
          </div>

          {/* Card 2: Matriz de Auditoria Documental */}
          <div className="p-4 rounded-xl bg-slate-50/70 border border-slate-200/80 flex items-start justify-between gap-3">
            <div className="space-y-1">
              <div className="text-xs font-semibold text-slate-700">
                Matriz de Auditoria Documental
              </div>
              <div className="text-xs font-mono font-medium text-slate-800">
                {spreadsheets?.files.find((f) => f.kind === 'matriz_auditoria')?.filename || 'Nenhum arquivo carregado'}
              </div>
              <div className="text-xs text-slate-500">
                <strong>{(spreadsheets?.matriz?.totalCrs ?? 0).toLocaleString('pt-BR')}</strong> CRs ·{' '}
                <strong className="text-emerald-700">
                  {(spreadsheets?.matriz?.solicitaComprovantes ?? 0).toLocaleString('pt-BR')}
                </strong>{' '}
                solicitam comprovantes
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Área de Envio e Classificação Individual de Arquivos-Base */}
      <div className="bg-white rounded border border-slate-200 p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-200 pb-3">
          <div>
            <h2 className="text-xs font-bold uppercase tracking-wider text-slate-900">
              Enviar e Classificar Novos Arquivos-Base (PDF)
            </h2>
            <p className="text-[11px] text-slate-500 mt-0.5">
              Aceita qualquer nome de arquivo (ex: <code className="font-mono">documento_12345.pdf</code>). Selecione um ou vários PDFs e defina a Regional e a Modalidade em cada linha.
            </p>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => uploadFolderRef.current?.click()}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded text-xs font-semibold bg-white border border-slate-300 text-slate-800 hover:bg-slate-50 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Selecionar Pasta de Bases</span>
            </button>
            <button
              type="button"
              onClick={() => uploadInputRef.current?.click()}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded text-xs font-semibold bg-[#0F172A] text-white hover:bg-slate-800 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Selecionar PDFs de Base</span>
            </button>
          </div>
          <input
            ref={uploadInputRef}
            type="file"
            multiple
            accept=".pdf,application/pdf"
            className="hidden"
            onChange={handleSelectFilesForStaging}
          />
          <input
            ref={uploadFolderRef}
            type="file"
            {...({ webkitdirectory: '', directory: '' } as any)}
            className="hidden"
            onChange={handleSelectFilesForStaging}
          />
          <input
            ref={replaceInputRef}
            type="file"
            accept=".pdf,application/pdf"
            className="hidden"
            onChange={handleReplaceFile}
          />
        </div>

        {staged.length > 0 ? (
          <div className="space-y-3">
            <div className="overflow-x-auto border border-slate-200 rounded">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 border-b border-slate-200 text-slate-600 uppercase text-[11px] font-semibold">
                  <tr>
                    <th className="py-2 px-3">Arquivo Selecionado</th>
                    <th className="py-2 px-3">Regional Correspondente *</th>
                    <th className="py-2 px-3">Tipo / Modalidade da Base *</th>
                    <th className="py-2 px-3 text-right">Remover</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {staged.map((item, idx) => (
                    <tr key={idx} className="bg-sky-50/20">
                      <td className="py-2.5 px-3 font-mono font-semibold text-slate-900">
                        {item.file.name}{' '}
                        <span className="text-slate-400 font-normal">
                          ({(item.file.size / 1024).toFixed(0)} KB)
                        </span>
                      </td>
                      <td className="py-2.5 px-3">
                        <select
                          value={item.regional}
                          onChange={(e) => {
                            let v = e.target.value;
                            if (v === '__CUSTOM__') {
                              const custom = prompt('Digite o nome da Regional (ex: Regional Sergipe, Regional Amazonas, Regional Campinas):', 'Regional ');
                              if (!custom || !custom.trim()) return;
                              v = custom.trim().startsWith('Regional') ? custom.trim() : `Regional ${custom.trim()}`;
                            }
                            setStaged((prev) =>
                              prev.map((s, i) => (i === idx ? { ...s, regional: v } : s)),
                            );
                          }}
                          className="px-2.5 py-1.5 bg-white border border-slate-300 rounded text-xs font-semibold text-slate-900 w-56"
                        >
                          {!REGIONAIS_LIST.includes(item.regional) && item.regional && (
                            <option value={item.regional}>{item.regional}</option>
                          )}
                          {REGIONAIS_LIST.map((r) => (
                            <option key={r} value={r}>
                              {r}
                            </option>
                          ))}
                          <option value="__CUSTOM__">+ Digitar outra Regional...</option>
                        </select>
                      </td>
                      <td className="py-2.5 px-3">
                        <select
                          value={item.modalidade}
                          onChange={(e) => {
                            const v = e.target.value as ModalidadeBase;
                            setStaged((prev) =>
                              prev.map((s, i) => (i === idx ? { ...s, modalidade: v } : s)),
                            );
                          }}
                          className="px-2.5 py-1.5 bg-white border border-slate-300 rounded text-xs font-bold text-slate-900 w-48"
                        >
                          {MODALIDADES.map((m) => (
                            <option key={m} value={m}>
                              {m}
                            </option>
                          ))}
                        </select>
                      </td>
                      <td className="py-2.5 px-3 text-right">
                        <button
                          type="button"
                          onClick={() => setStaged((prev) => prev.filter((_, i) => i !== idx))}
                          className="text-slate-400 hover:text-red-700 cursor-pointer"
                        >
                          <X className="w-4 h-4" />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="flex items-center justify-end gap-2.5">
              <button
                type="button"
                onClick={() => setStaged([])}
                className="px-3.5 py-1.5 rounded text-xs font-semibold text-slate-600 hover:bg-slate-100 cursor-pointer"
              >
                Limpar Fila
              </button>
              <button
                type="button"
                disabled={uploading}
                onClick={handleUploadStaged}
                className="inline-flex items-center gap-2 px-4 py-2 rounded text-xs font-semibold bg-[#0369A1] text-white hover:bg-[#075985] cursor-pointer"
              >
                <Upload className="w-3.5 h-3.5" />
                <span>
                  {uploading
                    ? 'Lendo e Indexando Bases...'
                    : `Processar ${staged.length} Arquivo(s)-Base`}
                </span>
              </button>
            </div>
          </div>
        ) : (
          <div
            onClick={() => uploadInputRef.current?.click()}
            onDragOver={(e) => e.preventDefault()}
            onDrop={handleDropBases}
            className="border border-dashed border-slate-300 hover:border-[#0369A1] rounded p-5 text-center bg-slate-50/40 hover:bg-slate-50 cursor-pointer transition-colors"
          >
            <p className="text-xs font-semibold text-slate-700">
              Clique ou arraste PDFs ou uma pasta inteira com subpastas de Arquivos-Base (MENSAL, 1ª/2ª JANELA, ADIANTAMENTO, FÉRIAS, 13º)
            </p>
          </div>
        )}
      </div>

      {/* Matriz de Cobertura: Bases Enviadas vs Bases Faltantes por Regional */}
      {coverage.length > 0 && (
        <div className="bg-white rounded border border-slate-200 overflow-hidden">
          <div className="px-4 py-3 border-b border-slate-200 bg-slate-50 flex items-center justify-between">
            <h3 className="text-xs font-bold uppercase tracking-wider text-slate-800">
              Painel de Cobertura de Bases por Regional (Enviadas vs Faltantes)
            </h3>
            <span className="text-[11px] text-slate-500">
              MENSAL e MENSAL 1ª JANELA unificam na pasta MENSAL
            </span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50/60 border-b border-slate-200 text-[11px] font-semibold uppercase text-slate-600">
                <tr>
                  <th className="py-2.5 px-4">Regional</th>
                  {MODALIDADES.map((m) => (
                    <th key={m} className="py-2.5 px-3 text-center">
                      {m}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {coverage.map((row) => (
                  <tr key={row.region} className="hover:bg-slate-50">
                    <td className="py-2.5 px-4 font-bold text-slate-900">{row.region}</td>
                    {MODALIDADES.map((m) => {
                      const info = row.modalities?.[m];
                      return (
                        <td key={m} className="py-2.5 px-3 text-center">
                          {info ? (
                            <span
                              className="inline-flex items-center gap-1 text-emerald-700 text-xs font-semibold tabular-nums"
                              title={info.filename}
                            >
                              <CheckCircle2 className="w-3.5 h-3.5" />
                              {info.employees_count} func.
                            </span>
                          ) : (
                            <span className="text-slate-300">-</span>
                          )}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Resumo Técnico da Base */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 tabular-nums">
        <div className="bg-white rounded border border-slate-200 border-l-4 border-l-[#0369A1] p-4 flex items-center justify-between">
          <div>
            <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-600">
              Arquivos-Base Carregados
            </span>
            <div className="text-xl font-bold text-slate-900 mt-1">{files.length} arquivo(s)</div>
            <span className="text-[11px] text-slate-500 mt-1 block">Preservados na pasta da Regional</span>
          </div>
          <FileSpreadsheet className="w-5 h-5 text-slate-400 shrink-0" />
        </div>

        <div className="bg-white rounded border border-slate-200 border-l-4 border-l-emerald-700 p-4 flex items-center justify-between">
          <div>
            <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-600">
              Vínculos de CR nas Bases
            </span>
            <div className="text-xl font-bold text-slate-900 mt-1">{totalCrs.toLocaleString('pt-BR')} ocorrências</div>
            <span className="text-[11px] text-slate-500 mt-1 block">Cruzados com o RE automaticamente</span>
          </div>
          <Building className="w-5 h-5 text-slate-400 shrink-0" />
        </div>

        <div className="bg-white rounded border border-slate-200 border-l-4 border-l-slate-700 p-4 flex items-center justify-between">
          <div>
            <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-600">
              Registros de Pagamento Indexados
            </span>
            <div className="text-xl font-bold text-slate-900 mt-1">{totalEmployees.toLocaleString('pt-BR')} registros</div>
            <span className="text-[11px] text-slate-500 mt-1 block">Regional → CR → Funcionário → Valor</span>
          </div>
          <Users className="w-5 h-5 text-slate-400 shrink-0" />
        </div>
      </div>

      {/* Tabela de Arquivos-Base Enviados */}
      <div className="bg-white rounded border border-slate-200">
        <div className="px-4 py-3 border-b border-slate-200 bg-slate-50 flex items-center justify-between">
          <h2 className="text-xs font-bold uppercase tracking-wider text-slate-800">
            Arquivos-Base Enviados e Classificação Ativa
          </h2>
          <span className="text-[11px] text-slate-500">
            Altere Regional ou Modalidade a qualquer momento nos menus suspensos
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50/50 text-slate-600 font-semibold uppercase tracking-wider text-[11px]">
                <th className="py-2.5 px-4">Arquivo PDF</th>
                <th className="py-2.5 px-4">Regional (Seleção Manual)</th>
                <th className="py-2.5 px-4">Tipo / Modalidade</th>
                <th className="py-2.5 px-4">Data Crédito</th>
                <th className="py-2.5 px-4">CRs</th>
                <th className="py-2.5 px-4">Funcionários</th>
                <th className="py-2.5 px-4">Situação</th>
                <th className="py-2.5 px-4 text-right">Operações</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {files.length > 0 ? (
                files.map((f) => (
                  <tr key={f.id} className="hover:bg-slate-50 transition-colors">
                    <td className="py-3 px-4">
                      <div className="flex items-center gap-2">
                        <FileSpreadsheet className="w-4 h-4 text-slate-600 shrink-0" />
                        <div>
                          <div className="font-semibold text-slate-900 font-mono">{f.filename}</div>
                          <div className="text-[10px] text-slate-500 tabular-nums">
                            {f.pages} pág. • {f.size ? (f.size / 1024).toFixed(0) : 0} KB
                          </div>
                        </div>
                      </div>
                    </td>
                    <td className="py-3 px-4">
                      <select
                        value={f.state || 'Regional Bahia'}
                        onChange={(e) => {
                          let v = e.target.value;
                          if (v === '__CUSTOM__') {
                            const custom = prompt('Digite o nome da Regional:', f.state || 'Regional ');
                            if (!custom || !custom.trim()) return;
                            v = custom.trim().startsWith('Regional') ? custom.trim() : `Regional ${custom.trim()}`;
                          }
                          handleUpdateClassification(f.id, { state: v });
                        }}
                        className="px-2.5 py-1 bg-white border border-slate-300 rounded text-xs font-semibold text-slate-900 cursor-pointer"
                      >
                        {!REGIONAIS_LIST.includes(f.state || '') && f.state && (
                          <option value={f.state}>{f.state}</option>
                        )}
                        {REGIONAIS_LIST.map((r) => (
                          <option key={r} value={r}>
                            {r}
                          </option>
                        ))}
                        <option value="__CUSTOM__">+ Digitar outra Regional...</option>
                      </select>
                    </td>
                    <td className="py-3 px-4">
                      <select
                        value={f.modalidade || 'MENSAL'}
                        onChange={(e) => handleUpdateClassification(f.id, { modalidade: e.target.value })}
                        className="px-2.5 py-1 bg-white border border-slate-300 rounded text-xs font-bold text-[#0369A1] cursor-pointer"
                      >
                        {MODALIDADES.map((m) => (
                          <option key={m} value={m}>
                            {m}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td className="py-3 px-4 text-slate-700 font-mono tabular-nums">{f.data_credito || '—'}</td>
                    <td className="py-3 px-4 font-bold text-slate-900 tabular-nums">{f.crs_count}</td>
                    <td className="py-3 px-4 font-bold text-slate-900 tabular-nums">
                      {f.employees_count.toLocaleString('pt-BR')}
                    </td>
                    <td className="py-3 px-4">
                      <StatusBadge status={f.status} />
                    </td>
                    <td className="py-3 px-4 text-right">
                      <div className="flex items-center justify-end gap-1.5">
                        <button
                          onClick={() => {
                            setReplaceTarget(f);
                            replaceInputRef.current?.click();
                          }}
                          className="px-2 py-1 rounded text-[11px] font-semibold bg-white border border-slate-300 text-slate-700 hover:bg-slate-50 cursor-pointer"
                          title="Substituir este arquivo-base por outro PDF"
                        >
                          Substituir
                        </button>
                        <button
                          onClick={() => handleInspect(f)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded text-xs font-semibold bg-white border border-slate-300 text-slate-800 hover:bg-slate-50 transition-colors cursor-pointer"
                        >
                          <Eye className="w-3.5 h-3.5 text-slate-600" />
                          <span>CRs</span>
                        </button>
                        <button
                          onClick={() => handleDelete(f.id, f.filename)}
                          className="p-1 rounded text-slate-400 hover:text-red-700 hover:bg-red-50 transition-colors cursor-pointer"
                          title="Remover arquivo-base"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))
              ) : (
                <tr>
                  <td colSpan={8} className="py-8 text-center text-slate-500">
                    Nenhum arquivo-base enviado nesta competência. Selecione os PDFs acima para classificar e enviar.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Modal de Consulta da Matriz de Auditoria Documental */}
      {showMatrizModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4">
          <div className="relative w-full max-w-5xl bg-white rounded shadow-xl flex flex-col overflow-hidden border border-slate-300 max-h-[88vh]">
            <div className="flex items-center justify-between px-5 py-3.5 border-b border-slate-200 bg-slate-50">
              <div className="flex items-center gap-2.5">
                <Table2 className="w-4 h-4 text-[#0369A1]" />
                <div>
                  <h3 className="text-xs font-bold uppercase tracking-wider text-slate-900">
                    Matriz de Auditoria Documental — CRs que Solicitam vs Não Solicitam Comprovantes
                  </h3>
                  <p className="text-[11px] text-slate-500">
                    Total de {matrizRows.length} CRs carregados da planilha mestra
                  </p>
                </div>
              </div>
              <button
                onClick={() => setShowMatrizModal(false)}
                className="p-1 text-slate-500 hover:text-slate-900 hover:bg-slate-200 rounded cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="px-5 py-3 border-b border-slate-200 bg-white flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-center gap-1.5">
                <button
                  onClick={() => setMatrizFilterSolicita('todos')}
                  className={`px-3 py-1 rounded text-xs font-semibold cursor-pointer ${
                    matrizFilterSolicita === 'todos'
                      ? 'bg-[#0F172A] text-white'
                      : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                  }`}
                >
                  Todos ({matrizRows.length})
                </button>
                <button
                  onClick={() => setMatrizFilterSolicita('sim')}
                  className={`px-3 py-1 rounded text-xs font-semibold cursor-pointer ${
                    matrizFilterSolicita === 'sim'
                      ? 'bg-emerald-700 text-white'
                      : 'bg-emerald-50 text-emerald-800 hover:bg-emerald-100'
                  }`}
                >
                  Solicitam Comprovantes ({matrizRows.filter((r) => r.solicita_comprovantes === 1).length})
                </button>
                <button
                  onClick={() => setMatrizFilterSolicita('nao')}
                  className={`px-3 py-1 rounded text-xs font-semibold cursor-pointer ${
                    matrizFilterSolicita === 'nao'
                      ? 'bg-slate-700 text-white'
                      : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                  }`}
                >
                  Não Solicitam / Encerrados ({matrizRows.filter((r) => r.solicita_comprovantes === 0).length})
                </button>
              </div>

              <div className="relative w-full sm:w-72">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-2" />
                <input
                  type="text"
                  value={matrizSearch}
                  onChange={(e) => setMatrizSearch(e.target.value)}
                  placeholder="Buscar por CR, cliente ou regional..."
                  className="w-full pl-8 pr-3 py-1.5 bg-white border border-slate-300 rounded text-xs"
                />
              </div>
            </div>

            <div className="overflow-y-auto flex-1">
              {loadingMatriz ? (
                <div className="py-12 text-center text-xs text-slate-500">Carregando Matriz de Auditoria...</div>
              ) : (
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 border-b border-slate-200 text-[11px] font-semibold uppercase text-slate-600 sticky top-0">
                    <tr>
                      <th className="py-2.5 px-4">CR</th>
                      <th className="py-2.5 px-4">Descrição / Estabelecimento</th>
                      <th className="py-2.5 px-4">Regional</th>
                      <th className="py-2.5 px-4">Aba / Status</th>
                      <th className="py-2.5 px-4 text-center">Solicita Comprovantes?</th>
                      <th className="py-2.5 px-3 text-center">Mensal</th>
                      <th className="py-2.5 px-3 text-center">Adto</th>
                      <th className="py-2.5 px-3 text-center">Férias</th>
                      <th className="py-2.5 px-3 text-center">13º</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200">
                    {filteredMatrizRows.slice(0, 350).map((row) => (
                      <tr key={row.cr_code} className="hover:bg-slate-50">
                        <td className="py-2 px-4 font-mono font-bold text-slate-900">CR.{row.cr_code}</td>
                        <td className="py-2 px-4 font-semibold text-slate-800">{row.nome_cr || '—'}</td>
                        <td className="py-2 px-4 text-slate-700">{row.regional || '—'}</td>
                        <td className="py-2 px-4 text-[11px] text-slate-600">
                          {row.sheet_origin} • {row.status_cr}
                        </td>
                        <td className="py-2 px-4 text-center">
                          {row.solicita_comprovantes === 1 ? (
                            <span className="text-emerald-700 font-bold text-xs">
                              SIM
                            </span>
                          ) : (
                            <span className="text-slate-400 text-xs">
                              NÃO
                            </span>
                          )}
                        </td>
                        <td className="py-2 px-3 text-center text-[11px] text-slate-700">{row.mensal || '—'}</td>
                        <td className="py-2 px-3 text-center text-[11px] text-slate-700">{row.quinzenal || '—'}</td>
                        <td className="py-2 px-3 text-center text-[11px] text-slate-700">{row.ferias || '—'}</td>
                        <td className="py-2 px-3 text-center text-[11px] text-slate-700">{row.decimo_terceiro || '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>

            <div className="px-5 py-3 bg-slate-50 border-t border-slate-200 flex items-center justify-between text-xs text-slate-600">
              <span>
                Exibindo {Math.min(filteredMatrizRows.length, 350)} de {filteredMatrizRows.length} CRs filtrados
              </span>
              <button
                onClick={() => setShowMatrizModal(false)}
                className="px-4 py-1.5 rounded text-xs font-semibold bg-white border border-slate-300 text-slate-800 hover:bg-slate-100 cursor-pointer"
              >
                Fechar
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal de Inspeção de CRs */}
      {inspectingFile && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4">
          <div className="relative w-full max-w-3xl bg-white rounded shadow-xl flex flex-col overflow-hidden border border-slate-300 max-h-[85vh]">
            <div className="flex items-center justify-between px-5 py-3.5 border-b border-slate-200 bg-slate-50">
              <div className="flex items-center gap-2.5">
                <Building className="w-4 h-4 text-slate-700" />
                <div>
                  <h3 className="text-xs font-bold uppercase tracking-wider text-slate-900">
                    Centros de Resultado — {inspectingFile.state} ({inspectingFile.modalidade})
                  </h3>
                  <p className="text-[11px] text-slate-500 font-mono">{inspectingFile.filename}</p>
                </div>
              </div>
              <button
                onClick={() => setInspectingFile(null)}
                className="p-1 text-slate-500 hover:text-slate-900 hover:bg-slate-200 rounded cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 overflow-y-auto space-y-3">
              <div className="flex items-center justify-between text-xs text-slate-600 pb-2 border-b border-slate-200 tabular-nums">
                <span>Total de {inspectingCrs.length} CRs identificados no documento:</span>
                <span className="font-bold text-slate-900">{inspectingFile.employees_count} colaboradores</span>
              </div>

              {loadingCrs ? (
                <div className="py-8 text-center text-slate-500 text-xs">Carregando estrutura de CRs...</div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  {inspectingCrs.map((cr) => (
                    <div
                      key={cr.code}
                      className="p-2.5 rounded bg-slate-50 border border-slate-200 flex items-center justify-between text-xs"
                    >
                      <div className="truncate pr-2">
                        <span className="font-mono font-bold text-slate-900 block truncate">CR.{cr.code}</span>
                        <span className="text-[11px] text-slate-600 truncate block">{cr.name || 'Sem descrição'}</span>
                      </div>
                      <span className="text-slate-600 font-semibold shrink-0 text-xs tabular-nums">
                        {cr.employees} colab.
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="px-5 py-3 bg-slate-50 border-t border-slate-200 flex justify-end">
              <button
                onClick={() => setInspectingFile(null)}
                className="px-4 py-1.5 rounded text-xs font-semibold bg-white border border-slate-300 text-slate-800 hover:bg-slate-100 cursor-pointer"
              >
                Fechar
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
