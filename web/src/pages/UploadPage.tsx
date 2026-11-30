import React, { useState, useEffect, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  UploadCloud,
  FolderUp,
  FileText,
  Play,
  CheckCircle2,
  Eye,
  Zap,
  FolderCheck,
  FileCheck2,
  AlertTriangle,
  ArrowRight,
  Archive,
  RotateCcw
} from 'lucide-react';
import { api } from '../api/client.js';
import { StatusBadge } from '../components/common/Badge.js';
import { extractFilesFromDropEvent, extractFilesFromInput } from '../utils/folderUpload.js';

export const UploadPage: React.FC = () => {
  const [workflow, setWorkflow] = useState<{ reCompleted: boolean; basesCompleted: boolean } | null>(null);
  const [selectedFiles, setSelectedFiles] = useState<{ file: File; relativePath?: string }[]>([]);
  const [batchName, setBatchName] = useState(
    `LOTE-${new Date().toLocaleDateString('pt-BR').replace(/\//g, '')}-${new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }).replace(':', '')}`
  );
  const [isPresentationMode, setIsPresentationMode] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [currentBatchId, setCurrentBatchId] = useState<string | null>(null);
  const [batchProgress, setBatchProgress] = useState<any>(null);
  const [uploadPercent, setUploadPercent] = useState(0);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const zipInputRef = useRef<HTMLInputElement>(null);
  const folderInputRef = useRef<HTMLInputElement>(null);
  const navigate = useNavigate();

  useEffect(() => {
    api.getWorkflow()
      .then((res) =>
        setWorkflow({
          reCompleted: !!res?.stages?.re?.completed,
          basesCompleted: !!res?.stages?.bases?.completed
        })
      )
      .catch(console.error);
  }, []);

  useEffect(() => {
    if (!currentBatchId) return;
    const interval = setInterval(() => {
      api.getBatchProgress(currentBatchId)
        .then((res) => {
          setBatchProgress(res);
          if (res.batch.status === 'concluido') {
            clearInterval(interval);
          }
        })
        .catch(console.error);
    }, 800);
    return () => clearInterval(interval);
  }, [currentBatchId]);

  const handleDrop = async (e: React.DragEvent) => {
    e.preventDefault();
    const files = await extractFilesFromDropEvent(e.dataTransfer, ['.pdf', '.zip']);
    if (files.length > 0) {
      setSelectedFiles((prev) => [...prev, ...files]);
    }
  };

  const handleFileSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = extractFilesFromInput(e.target.files, ['.pdf', '.zip']);
    if (files.length > 0) {
      setSelectedFiles((prev) => [...prev, ...files]);
    }
    e.target.value = '';
  };

  const startProcessing = async () => {
    if (selectedFiles.length === 0) return;
    setUploading(true);
    setUploadPercent(0);

    try {
      const batch = await api.createBatch({
        name: batchName,
        totalExpected: selectedFiles.length,
        presentation: isPresentationMode
      });
      setCurrentBatchId(batch.id);

      const CHUNK_SIZE = 30;
      const total = selectedFiles.length;
      let sent = 0;

      for (let i = 0; i < total; i += CHUNK_SIZE) {
        const chunk = selectedFiles.slice(i, i + CHUNK_SIZE);
        const filesOnly = chunk.map((c) => c.file);
        const meta = chunk.map((c) => ({ name: c.file.name, relativePath: c.relativePath }));

        await api.uploadBatchFiles(batch.id, filesOnly, meta);
        sent += chunk.length;
        setUploadPercent(Math.round((sent / total) * 100));
      }

      await api.finalizeBatch(batch.id);
    } catch (err: any) {
      alert(`Erro no envio: ${err.message}`);
    } finally {
      setUploading(false);
    }
  };

  const resetForm = () => {
    setSelectedFiles([]);
    setCurrentBatchId(null);
    setBatchProgress(null);
    setUploadPercent(0);
    setBatchName(
      `LOTE-${new Date().toLocaleDateString('pt-BR').replace(/\//g, '')}-${new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }).replace(':', '')}`
    );
  };

  const counts = batchProgress?.counts || {
    received: selectedFiles.length,
    queued: 0,
    processing: 0,
    organized: 0,
    review: 0,
    unidentified: 0,
    duplicates: 0,
    errors: 0,
    processed: 0,
    mensal: 0,
    adiantamento: 0,
    ferias: 0,
    decimoTerceiro: 0
  };

  const total = batchProgress?.batch?.total_expected || counts.received || selectedFiles.length;
  const progressPercent = total > 0 ? Math.min(100, Math.round((counts.processed / total) * 100)) : 0;
  const isFinished = batchProgress?.batch?.status === 'concluido';
  const zipCount = selectedFiles.filter((f) => f.file.name.toLowerCase().endsWith('.zip')).length;
  const pdfCount = selectedFiles.length - zipCount;

  return (
    <div className="space-y-5 max-w-7xl mx-auto pb-10">
      {/* Aviso se nenhuma base foi carregada ainda */}
      {workflow && !workflow.basesCompleted && (
        <div className="p-4 rounded bg-amber-50 border border-amber-300 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-2.5 text-xs text-amber-950">
            <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
            <div>
              <span className="font-bold block">Recomendação: Envie os Arquivos-Base antes dos comprovantes</span>
              <span>
                Nenhum Arquivo-Base foi carregado ainda. Envie as Relações Bancárias em "Arquivos-Base" para que o sistema crie os CRs e classifique automaticamente cada comprovante por CPF, nome e valor líquido.
              </span>
            </div>
          </div>
          <button
            onClick={() => navigate('/arquivos-referencia')}
            className="px-3.5 py-2 rounded text-xs font-semibold bg-[#0A0F0E] text-white hover:bg-slate-800 shrink-0 cursor-pointer flex items-center gap-1.5"
          >
            <span>Ir para Arquivos-Base</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Cabeçalho */}
      <div className="animate-reveal flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <span className="kicker block mb-2">Processamento</span>
          <h1 className="font-display text-2xl sm:text-3xl font-extrabold text-slate-900 tracking-[-0.03em] leading-tight">
            Comprovantes Bancários
          </h1>
          <p className="text-sm text-slate-600 mt-1.5">
            Envie PDFs, arquivos ZIP ou uma pasta inteira para conciliação por CPF, nome e modalidade.
          </p>
        </div>

        {/* Seletor de Cadência Operacional */}
        <div className="flex items-center gap-1 bg-white p-1.5 rounded-full border border-slate-900/[0.09] text-xs shrink-0">
          <button
            type="button"
            onClick={() => setIsPresentationMode(false)}
            className={`flex items-center gap-1.5 px-3.5 py-1.5 rounded-full font-semibold transition-all cursor-pointer ${
              !isPresentationMode ? 'bg-[#0A0F0E] text-white' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <Zap className="w-3.5 h-3.5" />
            <span>Alta Velocidade</span>
          </button>
          <button
            type="button"
            onClick={() => setIsPresentationMode(true)}
            className={`flex items-center gap-1.5 px-3.5 py-1.5 rounded-full font-semibold transition-all cursor-pointer ${
              isPresentationMode ? 'bg-[#0A0F0E] text-white' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <Eye className="w-3.5 h-3.5" />
            <span>Cadenciado</span>
          </button>
        </div>
      </div>

      {!currentBatchId ? (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
          {/* Área de Seleção de Arquivos */}
          <div className="lg:col-span-2">
            <div
              onDrop={handleDrop}
              onDragOver={(e) => e.preventDefault()}
              className="border-2 border-dashed border-slate-300 hover:border-[#0F5C4D] bg-white hover:bg-slate-50/70 rounded p-8 sm:p-10 text-center transition-colors cursor-pointer flex flex-col items-center justify-center min-h-[340px]"
              onClick={() => fileInputRef.current?.click()}
            >
              <div className="w-12 h-12 rounded bg-slate-100 border border-slate-200 text-slate-700 flex items-center justify-center mb-3">
                <UploadCloud className="w-6 h-6" />
              </div>
              <h3 className="text-sm font-bold text-slate-900">
                Selecione ou arraste comprovantes PDF, arquivos ZIP ou uma pasta inteira
              </h3>
              <p className="text-xs text-slate-500 mt-1 max-w-lg">
                Processamento em lotes particionados com controle de fila e armazenamento temporário seguro, sem sobrecarregar a memória do navegador.
              </p>

              <div className="flex flex-wrap items-center justify-center gap-2.5 mt-5">
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    fileInputRef.current?.click();
                  }}
                  className="px-3.5 py-2 rounded text-xs font-semibold bg-white border border-slate-300 text-slate-800 hover:bg-slate-50 cursor-pointer flex items-center gap-1.5"
                >
                  <FileText className="w-3.5 h-3.5 text-slate-600" />
                  <span>Selecionar PDFs</span>
                </button>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    zipInputRef.current?.click();
                  }}
                  className="px-3.5 py-2 rounded text-xs font-semibold bg-white border border-slate-300 text-slate-800 hover:bg-slate-50 cursor-pointer flex items-center gap-1.5"
                >
                  <Archive className="w-3.5 h-3.5 text-slate-600" />
                  <span>Enviar Arquivo ZIP</span>
                </button>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    folderInputRef.current?.click();
                  }}
                  className="px-3.5 py-2 rounded text-xs font-semibold bg-[#0F5C4D] text-white hover:bg-[#0B463B] flex items-center gap-1.5 cursor-pointer"
                >
                  <FolderUp className="w-3.5 h-3.5" />
                  <span>Carregar Pasta Inteira</span>
                </button>
              </div>

              {selectedFiles.length > 0 && (
                <div className="mt-5 px-4 py-2 rounded bg-[#EEF7F5] border border-[#0F5C4D]/25 text-xs text-sky-950 font-semibold flex items-center gap-3">
                  <span>
                    {pdfCount > 0 ? `${pdfCount.toLocaleString('pt-BR')} PDF(s)` : ''}
                    {pdfCount > 0 && zipCount > 0 ? ' + ' : ''}
                    {zipCount > 0 ? `${zipCount} arquivo(s) ZIP` : ''} prontos na fila
                  </span>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      setSelectedFiles([]);
                    }}
                    className="text-red-700 hover:underline font-bold cursor-pointer"
                  >
                    Limpar seleção
                  </button>
                </div>
              )}

              <input
                ref={fileInputRef}
                type="file"
                multiple
                accept=".pdf,.zip,application/pdf,application/zip"
                className="hidden"
                onChange={handleFileSelect}
              />
              <input
                ref={zipInputRef}
                type="file"
                multiple
                accept=".zip,application/zip"
                className="hidden"
                onChange={handleFileSelect}
              />
              <input
                ref={folderInputRef}
                type="file"
                {...({ webkitdirectory: '', directory: '' } as any)}
                className="hidden"
                onChange={handleFileSelect}
              />
            </div>
          </div>

          {/* Parâmetros de Execução */}
          <div className="bg-white rounded border border-slate-200 flex flex-col justify-between">
            <div>
              <div className="px-4 py-3 border-b border-slate-200 bg-slate-50">
                <h3 className="text-xs font-bold uppercase tracking-wider text-slate-800">
                  Especificação do Processamento
                </h3>
              </div>

              <div className="p-4 space-y-4">
                <div>
                  <label className="block text-[11px] font-semibold uppercase tracking-wider text-slate-600 mb-1">
                    Identificador do Lote
                  </label>
                  <input
                    type="text"
                    value={batchName}
                    onChange={(e) => setBatchName(e.target.value)}
                    className="w-full px-3 py-1.5 bg-white border border-slate-300 rounded text-xs font-mono font-semibold text-slate-900"
                  />
                </div>

                <div className="p-3 bg-slate-50 rounded border border-slate-200 space-y-1.5 text-xs tabular-nums">
                  <div className="flex justify-between text-slate-600">
                    <span>Arquivos selecionados:</span>
                    <span className="font-bold text-slate-900">{selectedFiles.length.toLocaleString('pt-BR')}</span>
                  </div>
                  <div className="flex justify-between text-slate-600">
                    <span>Padrão de saída:</span>
                    <span className="font-mono font-semibold text-slate-900 text-[10px]">
                      NOME_DD-MM-AAAA_R$VALOR.PDF
                    </span>
                  </div>
                </div>

                <div className="text-[11px] text-slate-600 space-y-1.5 bg-slate-50 p-3 rounded border border-slate-200">
                  <div className="flex items-center gap-1.5 font-semibold text-slate-900 mb-1">
                    <FileCheck2 className="w-3.5 h-3.5 text-slate-700" />
                    <span>Regras de Identificação e Destino:</span>
                  </div>
                  <p>1. Prioridade: <strong>CPF</strong> → <strong>Nome Completo Normalizado</strong> (c/ recuperação de nomes truncados em 30 caracteres) → <strong>Valor Líquido da Modalidade</strong>.</p>
                  <p>2. Classificação automática em <code>MENSAL</code>, <code>ADIANTAMENTO</code>, <code>FÉRIAS</code> ou <code>13o</code>.</p>
                  <p>3. Padronização: <code>NOME_COMPLETO_DD-MM-AAAA_R$VALOR.PDF</code> (com sufixo <code>_2</code>, <code>_3</code> em caso de mais de um pagamento legítimo).</p>
                </div>
              </div>
            </div>

            <div className="p-4 border-t border-slate-200 bg-slate-50">
              <button
                disabled={selectedFiles.length === 0 || uploading}
                onClick={startProcessing}
                className={`w-full py-2.5 rounded text-xs font-semibold flex items-center justify-center gap-2 transition-colors ${
                  selectedFiles.length > 0 && !uploading
                    ? 'bg-[#0A0F0E] hover:bg-slate-800 text-white cursor-pointer'
                    : 'bg-slate-200 text-slate-400 cursor-not-allowed'
                }`}
              >
                <Play className="w-3.5 h-3.5 fill-current" />
                <span>
                  {uploading
                    ? `Transmitindo Lote (${uploadPercent}%)...`
                    : `Iniciar Processamento (${selectedFiles.length.toLocaleString('pt-BR')})`}
                </span>
              </button>
            </div>
          </div>
        </div>
      ) : (
        /* Acompanhamento de Execução */
        <div className="space-y-5">
          <div className="bg-white rounded border border-slate-200 p-5 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-slate-200">
              <div>
                <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                  {isFinished ? 'Processamento do Lote Concluído' : 'Processamento em Execução'}
                </span>
                <h2 className="text-base font-bold text-slate-900 font-mono mt-0.5">{batchName}</h2>
              </div>

              <div className="flex flex-wrap items-center gap-2.5 text-xs tabular-nums">
                {batchProgress?.rate > 0 && !isFinished && (
                  <span className="text-slate-700 bg-slate-100 px-2.5 py-1 rounded border border-slate-200 font-mono">
                    Velocidade: <strong>{batchProgress.rate.toFixed(1)} PDFs/s</strong>
                  </span>
                )}
                <button
                  onClick={resetForm}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded text-xs font-semibold bg-white border border-slate-300 text-slate-700 hover:bg-slate-50 cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>Enviar Novo Lote</span>
                </button>
                {isFinished && (
                  <button
                    onClick={() => navigate('/revisao-manual')}
                    className="btn-primary-brand px-4 py-2 text-xs cursor-pointer"
                  >
                    <AlertTriangle className="w-3.5 h-3.5" />
                    <span>Avançar para Revisão</span>
                    <span aria-hidden="true" className="text-sm leading-none opacity-80">›</span>
                  </button>
                )}
              </div>
            </div>

            {/* Barra de Progresso */}
            <div className="space-y-1.5 tabular-nums">
              <div className="flex justify-between text-xs font-semibold text-slate-700">
                <span>
                  Processados: {counts.processed.toLocaleString('pt-BR')} de {total.toLocaleString('pt-BR')} comprovantes
                </span>
                <span>{progressPercent}%</span>
              </div>
              <div className="h-2.5 w-full bg-slate-100 rounded overflow-hidden border border-slate-200">
                <div
                  className="h-full bg-[#0F5C4D] transition-all duration-200"
                  style={{ width: `${progressPercent}%` }}
                />
              </div>
            </div>

            {/* Aviso claro quando houver duplicados bloqueados */}
            {counts.duplicates > 0 && (
              <div className="p-3.5 rounded-[14px] bg-amber-50 border border-amber-300/80 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs text-amber-950">
                <div className="flex items-start gap-2.5">
                  <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
                  <div>
                    <strong className="block">
                      {counts.duplicates.toLocaleString('pt-BR')} comprovante(s) idêntico(s) bloqueado(s) como duplicados
                    </strong>
                    <span>
                      Estes arquivos já foram enviados anteriormente (neste ou em outro lote) e{' '}
                      <strong>não foram contabilizados</strong> nos conciliados nem adicionados nas pastas finais.
                    </span>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => navigate('/revisao-manual')}
                  className="btn-secondary px-3.5 py-1.5 text-xs shrink-0 cursor-pointer"
                >
                  Ver Duplicados
                </button>
              </div>
            )}

            {/* Contadores Principais e por Modalidade */}
            <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-8 gap-2.5 pt-1 tabular-nums">
              <div className="p-2.5 bg-slate-50 border border-slate-200 border-l-4 border-l-emerald-700 rounded">
                <span className="text-[10px] font-semibold text-slate-600 uppercase block">Classificados</span>
                <div className="text-base font-bold text-slate-900 mt-0.5">{counts.organized}</div>
              </div>
              <div className="p-2.5 bg-slate-50 border border-slate-200 border-l-4 border-l-[#0F5C4D] rounded">
                <span className="text-[10px] font-semibold text-slate-600 uppercase block">MENSAL</span>
                <div className="text-base font-bold text-slate-900 mt-0.5">{counts.mensal || 0}</div>
              </div>
              <div className="p-2.5 bg-slate-50 border border-slate-200 border-l-4 border-l-[#0A0F0E] rounded">
                <span className="text-[10px] font-semibold text-slate-600 uppercase block">ADIANTAMENTO</span>
                <div className="text-base font-bold text-slate-900 mt-0.5">{counts.adiantamento || 0}</div>
              </div>
              <div className="p-2.5 bg-slate-50 border border-slate-200 border-l-4 border-l-teal-700 rounded">
                <span className="text-[10px] font-semibold text-slate-600 uppercase block">FÉRIAS</span>
                <div className="text-base font-bold text-slate-900 mt-0.5">{counts.ferias || 0}</div>
              </div>
              <div className="p-2.5 bg-slate-50 border border-slate-200 border-l-4 border-l-[#499789] rounded">
                <span className="text-[10px] font-semibold text-slate-600 uppercase block">13º SALÁRIO</span>
                <div className="text-base font-bold text-slate-900 mt-0.5">{counts.decimoTerceiro || 0}</div>
              </div>
              <div className="p-2.5 bg-slate-50 border border-slate-200 border-l-4 border-l-amber-600 rounded">
                <span className="text-[10px] font-semibold text-slate-600 uppercase block">Pendentes Rev.</span>
                <div className="text-base font-bold text-slate-900 mt-0.5">
                  {(counts.review || 0) + (counts.unidentified || 0)}
                </div>
              </div>
              <div className="p-2.5 bg-slate-50 border border-slate-200 border-l-4 border-l-slate-500 rounded">
                <span className="text-[10px] font-semibold text-slate-600 uppercase block">Duplicados</span>
                <div className="text-base font-bold text-slate-900 mt-0.5">{counts.duplicates}</div>
              </div>
              <div className="p-2.5 bg-slate-50 border border-slate-200 border-l-4 border-l-red-600 rounded">
                <span className="text-[10px] font-semibold text-slate-600 uppercase block">Erros Leitura</span>
                <div className="text-base font-bold text-slate-900 mt-0.5">{counts.errors}</div>
              </div>
            </div>
          </div>

          {/* Monitor de Extração e Lotação por CR */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            <div className="bg-white rounded border border-slate-200 flex flex-col">
              <div className="px-4 py-2.5 border-b border-slate-200 bg-slate-50 flex items-center justify-between">
                <h3 className="text-xs font-bold uppercase tracking-wider text-slate-800 flex items-center gap-2">
                  <span className={`w-2 h-2 rounded-full ${isFinished ? 'bg-emerald-600' : 'bg-[#0F5C4D]'}`} />
                  Fila de Extração de Texto
                </h3>
                <span className="text-[11px] text-slate-500 font-mono">Parser PDF + OCR</span>
              </div>

              <div className="p-4 flex-1 flex flex-col">
                {batchProgress?.current && batchProgress.current.length > 0 ? (
                  <div className="space-y-2 flex-1">
                    {batchProgress.current.map((curr: any) => (
                      <div
                        key={curr.id}
                        className="p-2.5 rounded bg-slate-50 border border-slate-200 flex items-center justify-between"
                      >
                        <div className="flex items-center gap-2 truncate">
                          <FileText className="w-4 h-4 text-slate-600 shrink-0" />
                          <span className="text-xs font-mono font-medium text-slate-900 truncate">
                            {curr.original_name}
                          </span>
                        </div>
                        <span className="text-[11px] font-mono text-[#0F5C4D] shrink-0">Processando...</span>
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="flex-1 flex flex-col items-center justify-center text-slate-500 text-xs py-10">
                    {isFinished ? (
                      <div className="text-center">
                        <CheckCircle2 className="w-7 h-7 text-emerald-700 mx-auto mb-1.5" />
                        <span className="font-semibold text-slate-800">
                          Processamento de fila finalizado integralmente.
                        </span>
                      </div>
                    ) : (
                      <span>Aguardando próximo arquivo da fila...</span>
                    )}
                  </div>
                )}
              </div>
            </div>

            <div className="bg-white rounded border border-slate-200 flex flex-col">
              <div className="px-4 py-2.5 border-b border-slate-200 bg-slate-50 flex items-center justify-between">
                <h3 className="text-xs font-bold uppercase tracking-wider text-slate-800">
                  Pastas de CR Alimentadas neste Lote
                </h3>
                <span className="text-[11px] text-slate-600 tabular-nums">
                  {batchProgress?.tree?.length || 0} CR(s)
                </span>
              </div>

              <div className="p-4 flex-1 max-h-60 overflow-y-auto space-y-1.5 font-mono text-xs">
                {batchProgress?.tree && batchProgress.tree.length > 0 ? (
                  batchProgress.tree.map((node: any, idx: number) => (
                    <div
                      key={idx}
                      className="flex items-center justify-between px-2.5 py-1.5 rounded bg-slate-50 border border-slate-200"
                    >
                      <div className="flex items-center gap-2 truncate">
                        <span className="text-[10px] px-1.5 py-0.5 rounded bg-slate-200 text-slate-800 font-bold">
                          {node.region || 'REGIONAL'}
                        </span>
                        <span className="text-slate-900 font-semibold truncate">
                          CR.{node.code}{node.cr_name ? `-${node.cr_name}` : ''}
                        </span>
                      </div>
                      <span className="text-emerald-800 font-bold shrink-0 tabular-nums">{node.docs} arq.</span>
                    </div>
                  ))
                ) : (
                  <div className="h-full flex items-center justify-center text-slate-400 text-xs py-10 font-sans">
                    Nenhuma unidade alimentada até o momento.
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* Tabela de Lote */}
          <div className="bg-white rounded border border-slate-200">
            <div className="px-4 py-2.5 border-b border-slate-200 bg-slate-50 flex items-center justify-between">
              <h3 className="text-xs font-bold uppercase tracking-wider text-slate-800">
                Log de Conciliação e Nomenclatura Padronizada
              </h3>
              <span className="text-[11px] text-slate-500 font-mono">
                NOME_COMPLETO_DD-MM-AAAA_R$VALOR.PDF
              </span>
            </div>
            <div className="overflow-x-auto max-h-80 overflow-y-auto">
              <table className="w-full text-left text-xs">
                <thead className="sticky top-0 bg-slate-50 border-b border-slate-200 text-slate-600 font-semibold uppercase text-[11px]">
                  <tr>
                    <th className="py-2 px-3">Nome Padronizado / Original</th>
                    <th className="py-2 px-3">Favorecido</th>
                    <th className="py-2 px-3">CPF</th>
                    <th className="py-2 px-3">Data / Valor</th>
                    <th className="py-2 px-3">Modalidade</th>
                    <th className="py-2 px-3">CR Destino</th>
                    <th className="py-2 px-3">Situação</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {batchProgress?.recent?.map((doc: any) => (
                    <tr key={doc.id} className="hover:bg-slate-50">
                      <td className="py-2 px-3 font-mono max-w-[240px]">
                        <div className="text-slate-900 font-semibold truncate" title={doc.standardized_name || doc.original_name}>
                          {doc.standardized_name || doc.original_name}
                        </div>
                        {doc.standardized_name && (
                          <div className="text-[10px] text-slate-400 truncate" title={doc.original_name}>
                            Orig: {doc.original_name}
                          </div>
                        )}
                      </td>
                      <td className="py-2 px-3 text-slate-900 font-semibold">{doc.favorecido || '—'}</td>
                      <td className="py-2 px-3 text-slate-600 font-mono">{doc.cpf || '—'}</td>
                      <td className="py-2 px-3 text-slate-900 font-semibold tabular-nums">
                        <div>{doc.valor ? `R$ ${doc.valor}` : '—'}</div>
                        <div className="text-[10px] text-slate-500 font-normal">{doc.data_credito || '—'}</div>
                      </td>
                      <td className="py-2 px-3">
                        {doc.modalidade ? (
                          <span className="text-slate-800 font-semibold text-xs">
                            {doc.modalidade}
                          </span>
                        ) : (
                          '—'
                        )}
                      </td>
                      <td className="py-2 px-3 text-slate-900 font-mono font-semibold">
                        {doc.cr_code ? `CR.${doc.cr_code} (${doc.region || ''})` : '—'}
                      </td>
                      <td className="py-2 px-3">
                        <StatusBadge status={doc.status} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
