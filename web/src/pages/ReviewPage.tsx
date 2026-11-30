import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  AlertTriangle,
  CheckCircle2,
  RefreshCw,
  Eye,
  Check,
  Copy,
  Trash2,
  FolderPlus,
  FolderCheck,
} from 'lucide-react';
import { api } from '../api/client.js';
import { StatusBadge } from '../components/common/Badge.js';
import { PdfViewerModal } from '../components/common/PdfViewerModal.js';
import type { DocumentItem, Region, CR } from '../types/index.js';

export const ReviewPage: React.FC = () => {
  const navigate = useNavigate();
  const [activeTab, setActiveTab] = useState<'pendentes' | 'fora_da_base' | 'duplicados'>('pendentes');
  const [documents, setDocuments] = useState<DocumentItem[]>([]);
  const [outOfBaseDocs, setOutOfBaseDocs] = useState<DocumentItem[]>([]);
  const [duplicates, setDuplicates] = useState<DocumentItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [selectedDoc, setSelectedDoc] = useState<DocumentItem | null>(null);
  const [regions, setRegions] = useState<Region[]>([]);
  const [crs, setCrs] = useState<CR[]>([]);

  // Seletores manuais da Seção 9 (Regional, CR, Funcionário, Modalidade)
  const [selectedRegionId, setSelectedRegionId] = useState<number | ''>('');
  const [selectedCrCode, setSelectedCrCode] = useState('');
  const [manualFavorecido, setManualFavorecido] = useState('');
  const [selectedModalidade, setSelectedModalidade] = useState<'MENSAL' | 'ADIANTAMENTO' | 'FÉRIAS' | '13o'>('MENSAL');
  const [rememberOverride, setRememberOverride] = useState(true);

  const [reclassifying, setReclassifying] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [searchTerm, setSearchTerm] = useState('');
  const [viewingPdf, setViewingPdf] = useState<{ id: string; name: string } | null>(null);

  const loadData = () => {
    setLoading(true);
    Promise.all([
      api.getDocuments({ status: 'revisao,nao_identificado', pageSize: 200 }),
      api.getDocuments({ status: 'fora_da_base', pageSize: 200 }),
      api.getDocuments({ status: 'duplicado', pageSize: 200 }),
    ])
      .then(([pendRes, outRes, dupRes]) => {
        setDocuments(pendRes.rows);
        setOutOfBaseDocs(outRes.rows);
        setDuplicates(dupRes.rows);
        const currentList =
          activeTab === 'pendentes'
            ? pendRes.rows
            : activeTab === 'fora_da_base'
              ? outRes.rows
              : dupRes.rows;
        if (currentList.length > 0) {
          loadDocDetail(currentList[0].id);
        } else {
          setSelectedDoc(null);
        }
      })
      .catch(console.error)
      .finally(() => setLoading(false));
  };

  const loadDocDetail = (id: string) => {
    api.getDocument(id)
      .then((doc) => {
        setSelectedDoc(doc);
        setManualFavorecido(doc.favorecido || '');
        if (doc.modalidade && ['MENSAL', 'ADIANTAMENTO', 'FÉRIAS', '13o'].includes(doc.modalidade)) {
          setSelectedModalidade(doc.modalidade as any);
        } else {
          setSelectedModalidade('MENSAL');
        }
        if (doc.cr_code) {
          setSelectedCrCode(doc.cr_code);
        } else if (doc.match?.candidates && doc.match.candidates.length > 0) {
          setSelectedCrCode(doc.match.candidates[0].crCode);
          if (doc.match.candidates[0].name) {
            setManualFavorecido(doc.match.candidates[0].name);
          }
        } else {
          setSelectedCrCode('');
        }
      })
      .catch(console.error);
  };

  useEffect(() => {
    loadData();
    api.getRegions().then(setRegions).catch(console.error);
    api.getCrs().then(setCrs).catch(console.error);
  }, [activeTab]);

  const handleClassify = async () => {
    if (!selectedDoc || !selectedCrCode) return;
    setSubmitting(true);
    try {
      const res = await api.classifyDocument(selectedDoc.id, selectedCrCode, rememberOverride, {
        modalidade: selectedModalidade,
        employeeName: manualFavorecido.trim() || undefined
      });
      alert(
        res.learned?.organizados
          ? `Classificação confirmada (${res.standardizedName}). Regra aplicada automaticamente a mais ${res.learned.organizados} comprovante(s) pendente(s).`
          : `Classificação manual confirmada com sucesso: ${res.standardizedName || ''}`
      );
      loadData();
    } catch (err: any) {
      alert(`Erro: ${err.message}`);
    } finally {
      setSubmitting(false);
    }
  };

  const handleDuplicateDecision = async (action: 'manter' | 'descartar') => {
    if (!selectedDoc) return;
    if (action === 'manter' && !selectedCrCode) {
      alert('Selecione o CR de destino para manter este comprovante.');
      return;
    }
    setSubmitting(true);
    try {
      await api.decideDuplicate(
        selectedDoc.id,
        action === 'descartar' ? 'excluido' : 'mantido',
        {
          crCode: selectedCrCode || undefined,
          modalidade: selectedModalidade
        }
      );
      loadData();
    } catch (err: any) {
      alert(`Erro: ${err.message}`);
    } finally {
      setSubmitting(false);
    }
  };

  const handleReclassifyAll = async () => {
    setReclassifying(true);
    try {
      const res = await api.reclassifyAll();
      alert(`Reprocessamento concluído: ${res.organizados} de ${res.analisados} pendentes foram conciliados.`);
      loadData();
    } catch (err: any) {
      alert(`Erro: ${err.message}`);
    } finally {
      setReclassifying(false);
    }
  };

  const filteredCrs = selectedRegionId
    ? crs.filter((c) => c.region_id === Number(selectedRegionId))
    : crs;

  const handleDiscardAllDuplicates = async () => {
    if (!confirm('Descartar todos os arquivos duplicados pendentes de uma só vez?')) return;
    setSubmitting(true);
    try {
      const res = await api.discardAllDuplicates();
      alert(`${res.discarded} duplicado(s) descartado(s) em lote.`);
      loadData();
    } catch (err: any) {
      alert(`Erro: ${err.message}`);
    } finally {
      setSubmitting(false);
    }
  };

  const rawList =
    activeTab === 'pendentes' ? documents : activeTab === 'fora_da_base' ? outOfBaseDocs : duplicates;
  const listToDisplay = searchTerm.trim()
    ? rawList.filter((d) => {
        const q = searchTerm.toLowerCase();
        return (
          (d.favorecido || '').toLowerCase().includes(q) ||
          (d.original_name || '').toLowerCase().includes(q) ||
          (d.cpf || '').includes(q)
        );
      })
    : rawList;

  return (
    <div className="space-y-5 max-w-7xl mx-auto pb-10">
      {/* Cabeçalho e Abas (Revisão Manual / Duplicidades) */}
      <div className="animate-reveal flex flex-col lg:flex-row lg:items-end justify-between gap-4">
        <div>
          <span className="kicker block mb-2">Auditoria e Exceções</span>
          <h1 className="font-display text-2xl sm:text-3xl font-extrabold text-[#0A0F0E] tracking-[-0.03em] leading-tight">
            Revisão e Duplicados
          </h1>
          <p className="text-sm text-slate-600 mt-1.5">
            Classificação assistida de pendências reais, consulta aos fora das bases e limpeza de arquivos duplicados.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <div className="flex items-center bg-white p-1.5 rounded-full border border-[#0A0F0E]/[0.1] text-xs">
            <button
              type="button"
              onClick={() => setActiveTab('pendentes')}
              className={`px-3.5 py-1.5 rounded-full font-semibold transition-all cursor-pointer flex items-center gap-1.5 ${
                activeTab === 'pendentes' ? 'bg-[#0A0F0E] text-white' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <AlertTriangle className="w-3.5 h-3.5" />
              <span>Revisão Real ({documents.length})</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('fora_da_base')}
              className={`px-3.5 py-1.5 rounded-full font-semibold transition-all cursor-pointer flex items-center gap-1.5 ${
                activeTab === 'fora_da_base' ? 'bg-[#0A0F0E] text-white' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <span>Fora das Bases ({outOfBaseDocs.length})</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('duplicados')}
              className={`px-3.5 py-1.5 rounded-full font-semibold transition-all cursor-pointer flex items-center gap-1.5 ${
                activeTab === 'duplicados' ? 'bg-[#0A0F0E] text-white' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Copy className="w-3.5 h-3.5" />
              <span>Duplicados ({duplicates.length})</span>
            </button>
          </div>

          {activeTab === 'duplicados' && duplicates.length > 0 && (
            <button
              onClick={handleDiscardAllDuplicates}
              disabled={submitting}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded text-xs font-semibold bg-red-600 text-white hover:bg-red-700 transition-colors cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>Descartar todos os duplicados</span>
            </button>
          )}

          <button
            onClick={handleReclassifyAll}
            disabled={reclassifying}
            className="btn-secondary px-3.5 py-2 text-xs cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 text-slate-700 ${reclassifying ? 'animate-spin' : ''}`} />
            <span>Reprocessar Fila</span>
          </button>

          <button
            onClick={() => navigate('/documentos-organizados')}
            className="btn-primary-brand px-4 py-2 text-xs cursor-pointer"
          >
            <FolderCheck className="w-3.5 h-3.5" />
            <span>Avançar para Pastas Finais</span>
            <span aria-hidden="true" className="text-sm leading-none opacity-80">›</span>
          </button>
        </div>
      </div>

      {rawList.length === 0 && !loading ? (
        <div className="bg-white rounded border border-slate-200 p-12 text-center">
          <CheckCircle2 className="w-10 h-10 text-emerald-700 mx-auto mb-2.5" />
          <h3 className="text-sm font-bold text-slate-900">
            {activeTab === 'pendentes'
              ? 'Nenhum comprovante pendente de revisão manual'
              : activeTab === 'fora_da_base'
                ? 'Nenhum comprovante fora das bases'
                : 'Nenhuma duplicidade pendente de análise'}
          </h3>
          <p className="text-xs text-slate-500 mt-1 max-w-md mx-auto">
            {activeTab === 'pendentes'
              ? 'Todos os comprovantes das bases foram classificados automaticamente.'
              : activeTab === 'fora_da_base'
                ? 'Todos os comprovantes enviados pertencem a CRs presentes nos Arquivos-Base.'
                : 'Não há comprovantes marcados como duplicados aguardando decisão.'}
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 min-h-[620px]">
          {/* Fila Lateral */}
          <div className="lg:col-span-4 bg-white rounded border border-slate-200 flex flex-col">
            <div className="px-4 py-3 border-b border-slate-200 bg-slate-50 space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-slate-800">
                  {activeTab === 'pendentes'
                    ? `Revisão Real (${documents.length})`
                    : activeTab === 'fora_da_base'
                      ? `Fora das Bases (${outOfBaseDocs.length})`
                      : `Duplicados (${duplicates.length})`}
                </span>
                {activeTab === 'fora_da_base' && (
                  <span className="text-[11px] text-slate-500">Clique p/ classificar manualmente</span>
                )}
              </div>
              <input
                type="text"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder="Buscar por nome, CPF ou arquivo..."
                className="w-full px-2.5 py-1.5 bg-white border border-slate-200 rounded text-xs text-slate-900"
              />
            </div>

            <div className="p-3 flex-1 overflow-y-auto space-y-2 max-h-[650px]">
              {listToDisplay.map((doc) => {
                const isSelected = selectedDoc?.id === doc.id;
                return (
                  <div
                    key={doc.id}
                    onClick={() => loadDocDetail(doc.id)}
                    className={`p-3 rounded border text-xs cursor-pointer transition-colors ${
                      isSelected
                        ? 'border-[#0F5C4D] bg-[#EEF7F5]/40 ring-1 ring-[#0F5C4D]'
                        : 'border-slate-200 hover:bg-slate-50'
                    }`}
                  >
                    <div className="flex items-center justify-between mb-1">
                      <span className="font-semibold text-slate-900 truncate max-w-[180px]">
                        {doc.favorecido || doc.original_name}
                      </span>
                      <StatusBadge status={doc.status} />
                    </div>
                    <div className="text-[10px] text-slate-500 font-mono truncate mb-1.5">
                      Arquivo: {doc.original_name}
                    </div>
                    <div className="text-[11px] text-slate-600 font-mono flex items-center justify-between tabular-nums">
                      <span>CPF: {doc.cpf || '—'}</span>
                      <span className="font-sans font-bold text-slate-900">
                        {doc.valor ? `R$ ${doc.valor}` : ''}
                      </span>
                    </div>
                    <p className="text-[11px] text-amber-900 mt-2 line-clamp-2 bg-amber-50/70 p-1.5 rounded border border-amber-200">
                      {doc.reason}
                    </p>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Painel de Decisão */}
          <div className="lg:col-span-8 bg-white rounded border border-slate-200 flex flex-col justify-between">
            {selectedDoc ? (
              <div>
                <div className="px-5 py-4 border-b border-slate-200 bg-slate-50 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2 mb-1">
                      <StatusBadge status={selectedDoc.status} />
                      <span className="text-xs text-slate-600 font-mono font-semibold">
                        {selectedDoc.original_name}
                      </span>
                    </div>
                    <h2 className="text-base font-bold text-slate-900">
                      {selectedDoc.favorecido || 'Favorecido não identificado'}
                    </h2>
                  </div>

                  <button
                    onClick={() => setViewingPdf({ id: selectedDoc.id, name: selectedDoc.original_name })}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded text-xs font-semibold bg-[#0A0F0E] text-white hover:bg-slate-800 transition-colors shrink-0 cursor-pointer"
                  >
                    <Eye className="w-3.5 h-3.5" />
                    <span>Visualizar PDF do Comprovante</span>
                  </button>
                </div>

                <div className="p-5 space-y-5">
                  {/* Motivo da Pendência */}
                  <div className="p-3.5 rounded bg-amber-50 border border-amber-300 text-xs text-amber-950 space-y-1">
                    <div className="flex items-center gap-1.5 font-bold">
                      <AlertTriangle className="w-4 h-4 text-amber-700" />
                      <span>Motivo da Pendência / Divergência:</span>
                    </div>
                    <p className="leading-relaxed pl-5 font-medium">{selectedDoc.reason}</p>
                  </div>

                  {/* Dados Extraídos Automaticamente */}
                  <div>
                    <h3 className="text-[11px] font-bold uppercase tracking-wider text-slate-600 mb-2">
                      Dados Extraídos Automaticamente do PDF
                    </h3>
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs tabular-nums">
                      <div className="p-2.5 bg-slate-50 rounded border border-slate-200">
                        <span className="text-slate-500 block text-[10px] uppercase">CPF Favorecido</span>
                        <span className="font-mono font-bold text-slate-900 mt-0.5 block">
                          {selectedDoc.cpf || 'Não localizado'}
                        </span>
                      </div>
                      <div className="p-2.5 bg-slate-50 rounded border border-slate-200">
                        <span className="text-slate-500 block text-[10px] uppercase">Data do Crédito</span>
                        <span className="font-bold text-slate-900 mt-0.5 block">{selectedDoc.data_credito || '—'}</span>
                      </div>
                      <div className="p-2.5 bg-slate-50 rounded border border-slate-200">
                        <span className="text-slate-500 block text-[10px] uppercase">Valor do Crédito</span>
                        <span className="font-bold text-emerald-800 mt-0.5 block">
                          {selectedDoc.valor ? `R$ ${selectedDoc.valor}` : '—'}
                        </span>
                      </div>
                      <div className="p-2.5 bg-slate-50 rounded border border-slate-200">
                        <span className="text-slate-500 block text-[10px] uppercase">Nº Documento / Comp.</span>
                        <span className="font-mono font-semibold text-slate-900 mt-0.5 block truncate">
                          {selectedDoc.num_documento || selectedDoc.comp_cliente || '—'}
                        </span>
                      </div>
                    </div>
                  </div>

                  {/* Sugestões de Classificação quando existirem */}
                  {selectedDoc.match?.candidates && selectedDoc.match.candidates.length > 0 && (
                    <div>
                      <h3 className="text-[11px] font-bold uppercase tracking-wider text-slate-600 mb-2">
                        Sugestões Encontradas nas Bases de Referência (Clique para selecionar)
                      </h3>
                      <div className="space-y-2">
                        {selectedDoc.match.candidates.map((cand, idx) => (
                          <div
                            key={idx}
                            onClick={() => {
                              setSelectedCrCode(cand.crCode);
                              if (cand.name) setManualFavorecido(cand.name);
                              if (cand.modalidade && ['MENSAL', 'ADIANTAMENTO', 'FÉRIAS', '13o'].includes(cand.modalidade)) {
                                setSelectedModalidade(cand.modalidade as any);
                              }
                            }}
                            className={`p-3 rounded border text-xs flex items-center justify-between cursor-pointer transition-colors ${
                              selectedCrCode === cand.crCode
                                ? 'border-[#0F5C4D] bg-[#EEF7F5]/50 ring-1 ring-[#0F5C4D]'
                                : 'border-slate-200 hover:bg-slate-50'
                            }`}
                          >
                            <div>
                              <div className="font-bold text-slate-900 font-mono">
                                CR.{cand.crCode}{cand.crName ? `-${cand.crName}` : ''}
                              </div>
                              <div className="text-[11px] text-slate-600 mt-0.5">
                                Regional: <strong>{cand.region || '—'}</strong> • Funcionário: <strong>{cand.name}</strong>
                                {cand.modalidade ? ` • Modalidade: ${cand.modalidade}` : ''}
                                {cand.valorLiquido ? ` • Líquido Base: R$ ${cand.valorLiquido}` : ''}
                              </div>
                            </div>
                            <span className="px-2.5 py-1 rounded text-xs font-semibold bg-[#0A0F0E] text-white">
                              Usar Sugestão
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* Seletores Manuais Obrigatórios (Regional, CR, Funcionário, Modalidade) */}
                  <div className="p-4 rounded bg-slate-50 border border-slate-200 space-y-4">
                    <h3 className="text-xs font-bold uppercase tracking-wider text-slate-800">
                      Seletores de Classificação Manual
                    </h3>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                      <div>
                        <label className="block text-xs font-semibold text-slate-700 mb-1">
                          1. Regional
                        </label>
                        <select
                          value={selectedRegionId}
                          onChange={(e) => setSelectedRegionId(e.target.value ? Number(e.target.value) : '')}
                          className="w-full px-3 py-1.5 bg-white border border-slate-300 rounded text-xs font-medium text-slate-900"
                        >
                          <option value="">Todas as Regionais</option>
                          {regions.map((r) => (
                            <option key={r.id} value={r.id}>
                              {r.name}
                            </option>
                          ))}
                        </select>
                      </div>

                      <div>
                        <label className="block text-xs font-semibold text-slate-700 mb-1">
                          2. Centro de Resultado (CR) *
                        </label>
                        <select
                          value={selectedCrCode}
                          onChange={(e) => setSelectedCrCode(e.target.value)}
                          className="w-full px-3 py-1.5 bg-white border border-slate-300 rounded text-xs font-medium text-slate-900 font-mono"
                        >
                          <option value="">-- Selecione o CR --</option>
                          {filteredCrs.map((c) => (
                            <option key={c.code} value={c.code}>
                              CR.{c.code}{c.name ? `-${c.name}` : ''} ({c.region || 'S/ Reg.'})
                            </option>
                          ))}
                        </select>
                      </div>

                      <div>
                        <label className="block text-xs font-semibold text-slate-700 mb-1">
                          3. Nome Completo do Funcionário (para renomeação do PDF)
                        </label>
                        <input
                          type="text"
                          value={manualFavorecido}
                          onChange={(e) => setManualFavorecido(e.target.value)}
                          placeholder="Ex: LEONARDO SANTANA DE BRITO"
                          className="w-full px-3 py-1.5 bg-white border border-slate-300 rounded text-xs font-semibold text-slate-900 uppercase"
                        />
                      </div>

                      <div>
                        <label className="block text-xs font-semibold text-slate-700 mb-1">
                          4. Modalidade de Pagamento *
                        </label>
                        <select
                          value={selectedModalidade}
                          onChange={(e) => setSelectedModalidade(e.target.value as any)}
                          className="w-full px-3 py-1.5 bg-white border border-slate-300 rounded text-xs font-mono font-bold text-slate-900"
                        >
                          <option value="MENSAL">MENSAL (Pasta MENSAL/)</option>
                          <option value="ADIANTAMENTO">ADIANTAMENTO (Pasta ADIANTAMENTO/)</option>
                          <option value="FÉRIAS">FÉRIAS (Pasta FÉRIAS/)</option>
                          <option value="13o">13º SALÁRIO (Pasta 13o/)</option>
                        </select>
                      </div>
                    </div>

                    {activeTab === 'pendentes' && (
                      <div className="flex items-center gap-2 pt-1">
                        <input
                          type="checkbox"
                          id="remember-cb"
                          checked={rememberOverride}
                          onChange={(e) => setRememberOverride(e.target.checked)}
                          className="w-3.5 h-3.5 rounded text-[#0F5C4D]"
                        />
                        <label htmlFor="remember-cb" className="text-xs text-slate-700 font-medium cursor-pointer">
                          <strong>Memorizar vínculo para este funcionário</strong> (classifica automaticamente outros comprovantes pendentes deste mesmo favorecido)
                        </label>
                      </div>
                    )}
                  </div>

                  {/* Botões de Ação */}
                  {activeTab === 'pendentes' ? (
                    <div className="flex items-center justify-end gap-3 pt-1">
                      <button
                        disabled={!selectedCrCode || submitting}
                        onClick={handleClassify}
                        className={`inline-flex items-center gap-2 px-5 py-2.5 rounded text-xs font-semibold transition-colors ${
                          selectedCrCode && !submitting
                            ? 'bg-[#0F5C4D] hover:bg-[#0B463B] text-white cursor-pointer'
                            : 'bg-slate-200 text-slate-400 cursor-not-allowed'
                        }`}
                      >
                        <Check className="w-3.5 h-3.5" />
                        <span>Confirmar e Aplicar Classificação</span>
                      </button>
                    </div>
                  ) : (
                    <div className="flex flex-wrap items-center justify-end gap-3 pt-1">
                      <button
                        disabled={submitting}
                        onClick={() => handleDuplicateDecision('descartar')}
                        className="inline-flex items-center gap-2 px-4 py-2 rounded text-xs font-semibold bg-red-50 border border-red-300 text-red-800 hover:bg-red-100 transition-colors cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span>Confirmar Exclusão da Duplicidade</span>
                      </button>
                      <button
                        disabled={!selectedCrCode || submitting}
                        onClick={() => handleDuplicateDecision('manter')}
                        className={`inline-flex items-center gap-2 px-4 py-2 rounded text-xs font-semibold transition-colors ${
                          selectedCrCode && !submitting
                            ? 'bg-[#0A0F0E] hover:bg-slate-800 text-white cursor-pointer'
                            : 'bg-slate-200 text-slate-400 cursor-not-allowed'
                        }`}
                      >
                        <FolderPlus className="w-3.5 h-3.5" />
                        <span>Manter Documento no CR Selecionado</span>
                      </button>
                    </div>
                  )}
                </div>
              </div>
            ) : (
              <div className="flex flex-col items-center justify-center h-64 text-slate-400 text-xs">
                Selecione um comprovante na fila à esquerda para análise.
              </div>
            )}
          </div>
        </div>
      )}

      <PdfViewerModal
        docId={viewingPdf?.id || null}
        filename={viewingPdf?.name || ''}
        onClose={() => setViewingPdf(null)}
      />
    </div>
  );
};
