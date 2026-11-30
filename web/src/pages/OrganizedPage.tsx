import React, { useState, useEffect } from 'react';
import { useOutletContext } from 'react-router-dom';
import {
  Folder,
  FolderOpen,
  ChevronRight,
  ChevronDown,
  Search,
  Eye,
  Building,
  MapPin,
  FileText,
  Download,
  FileCheck2,
  Layers,
  SlidersHorizontal,
} from 'lucide-react';
import { api } from '../api/client.js';
import { StatusBadge } from '../components/common/Badge.js';
import { PdfViewerModal } from '../components/common/PdfViewerModal.js';
import type { TreeData, DocumentItem, RePage, ReferenceFile } from '../types/index.js';

type TreeCrItem = TreeData['regions'][number]['crs'][number];

export const OrganizedPage: React.FC = () => {
  const outletCtx = useOutletContext<
    { selectedAno?: string; selectedMes?: string; openExportModal?: () => void } | undefined
  >();
  const [tree, setTree] = useState<TreeData | null>(null);
  const [rePages, setRePages] = useState<RePage[]>([]);
  const [references, setReferences] = useState<ReferenceFile[]>([]);
  const [expandedRegions, setExpandedRegions] = useState<Record<string, boolean>>({});
  const [selectedCr, setSelectedCr] = useState<(TreeCrItem & { region: string; regionId: number }) | null>(null);
  const [selectedModalidade, setSelectedModalidade] = useState<string>('');
  const [documents, setDocuments] = useState<DocumentItem[]>([]);
  const [loadingDocs, setLoadingDocs] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedDocDetails, setSelectedDocDetails] = useState<DocumentItem | null>(null);
  const [viewingPdf, setViewingPdf] = useState<{ id: string | null; name: string; customUrl?: string | null } | null>(null);

  const loadTree = () => {
    api.getTree()
      .then((res) => {
        setTree(res);
        if (res.regions.length > 0) {
          setExpandedRegions({ [res.regions[0].name]: true });
          if (res.regions[0].crs.length > 0) {
            const firstCr = res.regions[0].crs[0];
            setSelectedCr({ ...firstCr, region: res.regions[0].name, regionId: res.regions[0].id });
          }
        }
      })
      .catch(console.error);

    api.getReSummary()
      .then((res) => setRePages(res.pages || []))
      .catch(console.error);

    api.getReferences()
      .then((res) => setReferences(res.files || []))
      .catch(console.error);
  };

  useEffect(() => {
    loadTree();
  }, []);

  useEffect(() => {
    if (!selectedCr) return;
    setLoadingDocs(true);
    api.getDocuments({
      cr: selectedCr.code,
      modalidade: selectedModalidade || undefined,
      q: searchQuery,
      pageSize: 200
    })
      .then((res) => setDocuments(res.rows))
      .catch(console.error)
      .finally(() => setLoadingDocs(false));
  }, [selectedCr, selectedModalidade, searchQuery]);

  const toggleRegion = (regionName: string) => {
    setExpandedRegions((prev) => ({ ...prev, [regionName]: !prev[regionName] }));
  };

  const handleSelectCr = (cr: TreeCrItem, regionName: string, regionId: number) => {
    setSelectedCr({ ...cr, region: regionName, regionId });
    setSelectedDocDetails(null);
  };

  const crRePage = selectedCr
    ? rePages.find((p) => p.cr_code === selectedCr.code || p.id === selectedCr.rePageId)
    : undefined;

  const regionalBases = selectedCr
    ? references.filter(
        (r) =>
          (r.state || '').toUpperCase() === selectedCr.region.toUpperCase() ||
          r.crs_count > 0
      )
    : [];

  const activeMes = outletCtx?.selectedMes || tree?.competenciaMes || 'OUTUBRO';
  const activeAno =
    outletCtx?.selectedAno || localStorage.getItem('smartdocs_competencia_ano') || '2026';

  const totalRegions = tree?.regions?.length || 0;
  const totalCrs = tree?.regions?.reduce((acc, r) => acc + r.crs.length, 0) || 0;
  const totalDocs = tree?.regions?.reduce((acc, r) => acc + r.docs, 0) || 0;
  const totalRes = rePages.filter((p) => p.status === 'identificado').length;

  const fullMonthZipUrl = api.getExportUrl({
    scope: 'completo',
    competenciaMes: activeMes,
    naming: 'padronizado',
  });

  return (
    <div className="space-y-6 max-w-7xl mx-auto pb-12">
      {/* Cabeçalho e Filtro */}
      <div className="animate-reveal flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <span className="kicker block mb-2">Etapa Final · Entrega do Mês</span>
          <h1 className="font-display text-2xl sm:text-3xl font-extrabold text-slate-900 tracking-[-0.03em] leading-tight">
            Pastas Finais e Download
          </h1>
          <p className="text-sm text-slate-600 mt-1.5">
            Confira as pastas organizadas e baixe o pacote completo da competência {activeMes} / {activeAno}.
          </p>
        </div>

        <div className="relative w-full sm:w-80">
          <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            placeholder="Filtrar por favorecido, CPF ou valor..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="w-full pl-10 pr-4 py-2.5 bg-white border border-slate-900/[0.12] rounded-[14px] text-xs font-medium text-slate-900 placeholder:text-slate-400"
          />
        </div>
      </div>

      {/* Painel Principal de Fechamento e Download do Mês Completo */}
      <div className="animate-reveal-1 surface-card overflow-hidden">
        <div className="brand-hairline w-full" />
        <div className="p-6 flex flex-col lg:flex-row lg:items-center justify-between gap-6">
          <div className="space-y-2">
            <div className="flex flex-wrap items-center gap-2.5">
              <span className="font-mono text-xs font-bold text-[#0F5C4D]">
                SAPORE-{activeAno} / {activeMes}
              </span>
              <span className="text-slate-300">·</span>
              <span className="text-xs text-slate-500">
                Pastas <strong className="text-slate-700">RES</strong> e{' '}
                <strong className="text-slate-700">COMPROVANTES</strong> prontas para entrega
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-x-6 gap-y-2 text-xs text-slate-600 tabular-nums pt-1">
              <span>
                <strong className="font-display text-sm font-extrabold text-slate-900 mr-1">
                  {totalRegions}
                </strong>
                regionais
              </span>
              <span>
                <strong className="font-display text-sm font-extrabold text-slate-900 mr-1">
                  {totalCrs.toLocaleString('pt-BR')}
                </strong>
                CRs
              </span>
              <span>
                <strong className="font-display text-sm font-extrabold text-slate-900 mr-1">
                  {totalRes.toLocaleString('pt-BR')}
                </strong>
                REs vinculados
              </span>
              <span>
                <strong className="font-display text-sm font-extrabold text-emerald-700 mr-1">
                  {totalDocs.toLocaleString('pt-BR')}
                </strong>
                comprovantes organizados
              </span>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3 shrink-0">
            {outletCtx?.openExportModal && (
              <button
                type="button"
                onClick={outletCtx.openExportModal}
                className="btn-secondary px-4 py-2.5 text-xs cursor-pointer"
              >
                <SlidersHorizontal className="w-3.5 h-3.5 text-slate-600" />
                <span>Personalizar Exportação</span>
              </button>
            )}
            <a
              href={fullMonthZipUrl}
              className="btn-primary-brand px-6 py-3 text-xs"
            >
              <Download className="w-4 h-4" />
              <span>Baixar Pacote Completo ({activeMes}/{activeAno})</span>
              <span aria-hidden="true" className="text-sm leading-none opacity-80">›</span>
            </a>
          </div>
        </div>
      </div>

      {/* Visão Mestre-Detalhe */}
      <div className="animate-reveal-2 grid grid-cols-1 lg:grid-cols-12 gap-5 min-h-[640px]">
        {/* Árvore de Diretórios (4 colunas) */}
        <div className="lg:col-span-4 surface-card flex flex-col overflow-hidden">
          <div className="px-4 py-3 border-b border-slate-200 bg-slate-50 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Folder className="w-3.5 h-3.5 text-slate-700" />
              <span className="text-xs font-bold uppercase tracking-wider text-slate-800">
                SAPORE / {tree?.competenciaMes || 'OUTUBRO'}
              </span>
            </div>
            <span className="text-[10px] font-semibold text-slate-500">
              {tree?.regions?.reduce((acc, r) => acc + r.crs.length, 0) || 0} CRs
            </span>
          </div>

          <div className="p-3 flex-1 overflow-y-auto space-y-1 font-mono text-xs max-h-[680px]">
            {tree?.regions && tree.regions.length > 0 ? (
              tree.regions.map((reg) => {
                const isExpanded = !!expandedRegions[reg.name];
                return (
                  <div key={reg.id} className="space-y-0.5">
                    <div
                      onClick={() => toggleRegion(reg.name)}
                      className="flex items-center justify-between px-2 py-1.5 rounded hover:bg-slate-100 transition-colors cursor-pointer select-none text-slate-800"
                    >
                      <div className="flex items-center gap-1.5 truncate">
                        {isExpanded ? (
                          <ChevronDown className="w-3.5 h-3.5 text-slate-500" />
                        ) : (
                          <ChevronRight className="w-3.5 h-3.5 text-slate-500" />
                        )}
                        {isExpanded ? (
                          <FolderOpen className="w-3.5 h-3.5 text-slate-700" />
                        ) : (
                          <Folder className="w-3.5 h-3.5 text-slate-700" />
                        )}
                        <span className="font-bold text-slate-900 truncate">{reg.name}</span>
                      </div>
                      <div className="flex items-center gap-2 shrink-0 text-[11px] font-sans font-semibold tabular-nums">
                        <span className="text-slate-500">
                          {reg.crs.length} CRs
                        </span>
                        <span className="text-emerald-700">
                          {reg.docs} PDFs
                        </span>
                      </div>
                    </div>

                    {isExpanded && (
                      <div className="pl-4 space-y-0.5 border-l border-slate-200 ml-3 my-0.5">
                        {reg.crs.map((cr) => {
                          const isSelected = selectedCr?.code === cr.code;
                          return (
                            <div
                              key={cr.code}
                              onClick={() => handleSelectCr(cr, reg.name, reg.id)}
                              className={`flex items-center justify-between px-2 py-1.5 rounded text-xs cursor-pointer transition-colors ${
                                isSelected
                                  ? 'bg-[#0A0F0E] text-white font-semibold'
                                  : 'hover:bg-slate-100 text-slate-700'
                              }`}
                            >
                              <div className="flex items-center gap-1.5 truncate">
                                <Building className={`w-3 h-3 shrink-0 ${isSelected ? 'text-slate-300' : 'text-slate-400'}`} />
                                <span className="truncate" title={cr.folderName}>
                                  {cr.folderName}
                                </span>
                              </div>
                              <div className="flex items-center gap-1 shrink-0">
                                {cr.hasRe && (
                                  <span
                                    className={`text-[9px] px-1 rounded font-sans font-bold ${
                                      isSelected
                                        ? 'bg-emerald-800 text-emerald-100'
                                        : 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                                    }`}
                                    title="RE Individual presente"
                                  >
                                    RE
                                  </span>
                                )}
                                <span
                                  className={`text-[10px] font-sans px-1.5 rounded font-semibold tabular-nums ${
                                    isSelected ? 'bg-slate-800 text-slate-200' : 'text-slate-500'
                                  }`}
                                >
                                  {cr.docs}
                                </span>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                );
              })
            ) : (
              <div className="text-center py-12 text-slate-400 text-xs font-sans">
                Nenhum CR criado. Envie o arquivo RE na Etapa 1 para gerar a estrutura.
              </div>
            )}
          </div>
        </div>

        {/* Listagem e Estrutura Interna do CR (8 colunas) */}
        <div className="lg:col-span-8 space-y-4">
          {selectedCr ? (
            <>
              {/* Cabeçalho do CR e Download */}
              <div className="bg-white rounded border border-slate-200 p-4 space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-200 pb-3">
                  <div>
                    <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                      <MapPin className="w-3 h-3 text-slate-600" />
                      <span>
                        SAPORE / {tree?.competenciaMes || 'OUTUBRO'} / {selectedCr.region}
                      </span>
                    </div>
                    <h2 className="text-base font-bold text-slate-900 font-mono mt-0.5">
                      {selectedCr.folderName}
                    </h2>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <a
                      href={api.getExportUrl({ scope: 'regional', regionId: selectedCr.regionId })}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded text-xs font-semibold bg-white border border-slate-300 text-slate-700 hover:bg-slate-50 transition-colors"
                    >
                      <Download className="w-3.5 h-3.5" />
                      <span>ZIP Regional</span>
                    </a>
                    <a
                      href={api.getExportUrl({ scope: 'cr', crCode: selectedCr.code })}
                      className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded text-xs font-semibold bg-[#0F5C4D] text-white hover:bg-[#0B463B] transition-colors"
                    >
                      <Download className="w-3.5 h-3.5" />
                      <span>Baixar ZIP deste CR</span>
                    </a>
                  </div>
                </div>

                {/* Estrutura Interna Obrigatória do CR (RE + Bases + Modalidades) */}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
                  {/* Card RE Individual */}
                  <div className="p-3 rounded bg-slate-50 border border-slate-200 flex items-center justify-between">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <div className="p-2 rounded bg-emerald-100 text-emerald-800">
                        <FileCheck2 className="w-4 h-4" />
                      </div>
                      <div className="truncate">
                        <span className="text-[10px] font-bold uppercase text-slate-500 block">
                          Subpasta Obrigatória RE/
                        </span>
                        <span className="font-mono font-bold text-slate-900 truncate block">
                          RE/{selectedCr.reFilename || `RE_CR.${selectedCr.code}.pdf`}
                        </span>
                        <span className="text-[11px] text-slate-600">
                          {selectedCr.hasRe
                            ? `Extraído da página ${crRePage?.page_number || '—'} do RE`
                            : 'Aguardando processamento do RE'}
                        </span>
                      </div>
                    </div>

                    {(crRePage || selectedCr.rePageId) && (
                      <button
                        onClick={() =>
                          setViewingPdf({
                            id: null,
                            name: selectedCr.reFilename || `RE_CR.${selectedCr.code}.pdf`,
                            customUrl: api.getRePagePdfUrl((crRePage?.id || selectedCr.rePageId) as number)
                          })
                        }
                        className="px-2.5 py-1.5 rounded text-xs font-semibold bg-white border border-slate-300 text-slate-800 hover:bg-slate-100 shrink-0 cursor-pointer flex items-center gap-1"
                      >
                        <Eye className="w-3.5 h-3.5" />
                        <span>Abrir RE</span>
                      </button>
                    )}
                  </div>

                  {/* Card Arquivos-Base da Regional */}
                  <div className="p-3 rounded bg-slate-50 border border-slate-200 flex items-center justify-between">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <div className="p-2 rounded bg-sky-100 text-[#0B463B]">
                        <Layers className="w-4 h-4" />
                      </div>
                      <div className="truncate">
                        <span className="text-[10px] font-bold uppercase text-slate-500 block">
                          Arquivos-Base Salvos na Pasta da Regional ({selectedCr.region})
                        </span>
                        <span className="font-semibold text-slate-900 block">
                          {regionalBases.length} arquivo(s)-base na Regional
                        </span>
                        <span className="text-[11px] text-slate-600 truncate block">
                          {regionalBases.map((b) => b.modalidade || b.filename).join(', ') || 'Nenhuma base enviada'}
                        </span>
                      </div>
                    </div>
                  </div>
                </div>

                {/* Seletor de Subpastas de Modalidades */}
                <div>
                  <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500 block mb-1.5">
                    Pastas de Modalidades do CR (Comprovantes Diretos)
                  </span>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      onClick={() => setSelectedModalidade('')}
                      className={`px-3 py-1.5 rounded text-xs font-semibold border transition-colors cursor-pointer ${
                        selectedModalidade === ''
                          ? 'bg-[#0A0F0E] text-white border-[#0A0F0E]'
                          : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
                      }`}
                    >
                      Todas as Modalidades ({selectedCr.docs})
                    </button>
                    <button
                      onClick={() => setSelectedModalidade('MENSAL')}
                      className={`px-3 py-1.5 rounded text-xs font-mono font-semibold border transition-colors cursor-pointer ${
                        selectedModalidade === 'MENSAL'
                          ? 'bg-[#0F5C4D] text-white border-[#0F5C4D]'
                          : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
                      }`}
                    >
                      MENSAL/ ({selectedCr.byModality?.MENSAL || 0})
                    </button>
                    <button
                      onClick={() => setSelectedModalidade('ADIANTAMENTO')}
                      className={`px-3 py-1.5 rounded text-xs font-mono font-semibold border transition-colors cursor-pointer ${
                        selectedModalidade === 'ADIANTAMENTO'
                          ? 'bg-[#0F5C4D] text-white border-[#0F5C4D]'
                          : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
                      }`}
                    >
                      ADIANTAMENTO/ ({selectedCr.byModality?.ADIANTAMENTO || 0})
                    </button>
                    <button
                      onClick={() => setSelectedModalidade('FÉRIAS')}
                      className={`px-3 py-1.5 rounded text-xs font-mono font-semibold border transition-colors cursor-pointer ${
                        selectedModalidade === 'FÉRIAS'
                          ? 'bg-[#0F5C4D] text-white border-[#0F5C4D]'
                          : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
                      }`}
                    >
                      FÉRIAS/ ({selectedCr.byModality?.['FÉRIAS'] || 0})
                    </button>
                    <button
                      onClick={() => setSelectedModalidade('13o')}
                      className={`px-3 py-1.5 rounded text-xs font-mono font-semibold border transition-colors cursor-pointer ${
                        selectedModalidade === '13o'
                          ? 'bg-[#0F5C4D] text-white border-[#0F5C4D]'
                          : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
                      }`}
                    >
                      13o/ ({selectedCr.byModality?.['13o'] || 0})
                    </button>
                  </div>
                </div>
              </div>

              {/* Tabela de Comprovantes do CR */}
              <div className="bg-white rounded border border-slate-200">
                <div className="px-4 py-2.5 border-b border-slate-200 bg-slate-50 flex items-center justify-between">
                  <span className="text-xs font-bold uppercase tracking-wider text-slate-800">
                    Comprovantes Alocados ({documents.length})
                  </span>
                  <span className="text-[11px] font-mono text-slate-500">
                    Padrão: NOME_COMPLETO_DD-MM-AAAA_R$VALOR.PDF
                  </span>
                </div>

                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr className="border-b border-slate-200 bg-slate-50/50 text-slate-600 font-semibold uppercase tracking-wider text-[11px]">
                        <th className="py-2.5 px-3">Arquivo Padronizado</th>
                        <th className="py-2.5 px-3">Favorecido</th>
                        <th className="py-2.5 px-3">Modalidade</th>
                        <th className="py-2.5 px-3">CPF</th>
                        <th className="py-2.5 px-3">Data Crédito</th>
                        <th className="py-2.5 px-3">Valor</th>
                        <th className="py-2.5 px-3 text-right">PDF</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200">
                      {loadingDocs ? (
                        <tr>
                          <td colSpan={7} className="py-8 text-center text-slate-500">
                            Carregando comprovantes do CR...
                          </td>
                        </tr>
                      ) : documents.length > 0 ? (
                        documents.map((doc) => (
                          <tr
                            key={doc.id}
                            className={`hover:bg-slate-50 transition-colors cursor-pointer ${
                              selectedDocDetails?.id === doc.id ? 'bg-[#EEF7F5]/60' : ''
                            }`}
                            onClick={() => setSelectedDocDetails(doc)}
                          >
                            <td className="py-2.5 px-3 font-mono font-semibold text-slate-900 max-w-[230px] truncate" title={doc.standardized_name || doc.original_name}>
                              {doc.standardized_name || doc.original_name}
                            </td>
                            <td className="py-2.5 px-3 font-semibold text-slate-800 max-w-[180px] truncate">
                              {doc.favorecido || '—'}
                            </td>
                            <td className="py-2.5 px-3">
                              <span className="text-slate-800 font-semibold text-xs">
                                {doc.modalidade || 'MENSAL'}
                              </span>
                            </td>
                            <td className="py-2.5 px-3 font-mono text-slate-600">{doc.cpf || '—'}</td>
                            <td className="py-2.5 px-3 text-slate-700 tabular-nums">{doc.data_credito || '—'}</td>
                            <td className="py-2.5 px-3 font-semibold text-emerald-800 tabular-nums">
                              {doc.valor ? `R$ ${doc.valor}` : '—'}
                            </td>
                            <td className="py-2.5 px-3 text-right" onClick={(e) => e.stopPropagation()}>
                              <button
                                onClick={() =>
                                  setViewingPdf({
                                    id: doc.id,
                                    name: doc.standardized_name || doc.original_name
                                  })
                                }
                                className="p-1 rounded text-slate-600 hover:text-slate-900 hover:bg-slate-100 border border-transparent hover:border-slate-200 transition-colors cursor-pointer"
                                title="Visualizar comprovante PDF"
                              >
                                <Eye className="w-3.5 h-3.5" />
                              </button>
                            </td>
                          </tr>
                        ))
                      ) : (
                        <tr>
                          <td colSpan={7} className="py-8 text-center text-slate-500">
                            Nenhum comprovante bancário nesta modalidade para este CR. A pasta do CR e seu arquivo <code>RE/RE_CR.{selectedCr.code}.pdf</code> permanecem preservados na exportação conforme regra obrigatória.
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* Ficha Técnica de Inspeção do Comprovante */}
              {selectedDocDetails && (
                <div className="bg-white rounded border border-slate-300">
                  <div className="px-4 py-3 border-b border-slate-200 bg-slate-50 flex items-center justify-between">
                    <div>
                      <span className="text-[10px] font-bold text-slate-500 uppercase tracking-wider block">
                        Rastreabilidade e Metadados do Comprovante
                      </span>
                      <h3 className="text-sm font-bold text-slate-900 font-mono mt-0.5">
                        {selectedDocDetails.standardized_name || selectedDocDetails.original_name}
                      </h3>
                    </div>
                    <div className="flex items-center gap-2">
                      <StatusBadge status={selectedDocDetails.status} />
                      <button
                        onClick={() =>
                          setViewingPdf({
                            id: selectedDocDetails.id,
                            name: selectedDocDetails.standardized_name || selectedDocDetails.original_name
                          })
                        }
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded text-xs font-semibold bg-[#0A0F0E] text-white hover:bg-slate-800 transition-colors cursor-pointer"
                      >
                        <FileText className="w-3.5 h-3.5" />
                        <span>Abrir PDF Original</span>
                      </button>
                    </div>
                  </div>

                  <div className="p-4 space-y-3 text-xs tabular-nums">
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                      <div className="p-2.5 bg-slate-50 rounded border border-slate-200">
                        <span className="text-slate-500 block text-[11px]">Favorecido</span>
                        <span className="font-bold text-slate-900 mt-0.5 block">
                          {selectedDocDetails.favorecido || '—'}
                        </span>
                      </div>
                      <div className="p-2.5 bg-slate-50 rounded border border-slate-200">
                        <span className="text-slate-500 block text-[11px]">CPF</span>
                        <span className="font-mono font-bold text-slate-900 mt-0.5 block">
                          {selectedDocDetails.cpf || 'Não consta'}
                        </span>
                      </div>
                      <div className="p-2.5 bg-slate-50 rounded border border-slate-200">
                        <span className="text-slate-500 block text-[11px]">Modalidade / Pasta</span>
                        <span className="font-mono font-bold text-[#0F5C4D] mt-0.5 block">
                          {selectedDocDetails.modalidade || 'MENSAL'}/
                        </span>
                      </div>
                      <div className="p-2.5 bg-slate-50 rounded border border-slate-200">
                        <span className="text-slate-500 block text-[11px]">Data e Valor</span>
                        <span className="font-bold text-emerald-800 mt-0.5 block">
                          {selectedDocDetails.data_credito || '—'} • R$ {selectedDocDetails.valor || '—'}
                        </span>
                      </div>
                    </div>

                    <div className="pt-2 border-t border-slate-200 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-600">
                      <span>
                        Arquivo de entrada: <strong className="font-mono">{selectedDocDetails.original_name}</strong>
                      </span>
                      <span>
                        Critério de conciliação: <strong>{selectedDocDetails.reason || 'Automático'}</strong>
                      </span>
                    </div>
                  </div>
                </div>
              )}
            </>
          ) : (
            <div className="bg-white rounded border border-slate-200 p-12 text-center text-slate-400 text-xs">
              Selecione um Centro de Resultado (CR) na árvore à esquerda para inspecionar sua estrutura.
            </div>
          )}
        </div>
      </div>

      <PdfViewerModal
        docId={viewingPdf?.id || null}
        filename={viewingPdf?.name || ''}
        customUrl={viewingPdf?.customUrl || null}
        onClose={() => setViewingPdf(null)}
      />
    </div>
  );
};
