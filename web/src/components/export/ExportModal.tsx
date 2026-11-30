import React, { useState, useEffect } from 'react';
import {
  X,
  Archive,
  Download,
  FolderTree,
  CheckCircle2,
  AlertTriangle,
  ShieldCheck,
  Calendar,
  ChevronDown,
  ChevronUp,
} from 'lucide-react';
import { api } from '../../api/client.js';
import type { BatchItem, ExportValidation, Region, CR } from '../../types/index.js';

const ALL_MONTHS = [
  { key: 'JANEIRO', short: 'JAN', num: '01' },
  { key: 'FEVEREIRO', short: 'FEV', num: '02' },
  { key: 'MARCO', short: 'MAR', num: '03' },
  { key: 'ABRIL', short: 'ABR', num: '04' },
  { key: 'MAIO', short: 'MAI', num: '05' },
  { key: 'JUNHO', short: 'JUN', num: '06' },
  { key: 'JULHO', short: 'JUL', num: '07' },
  { key: 'AGOSTO', short: 'AGO', num: '08' },
  { key: 'SETEMBRO', short: 'SET', num: '09' },
  { key: 'OUTUBRO', short: 'OUT', num: '10' },
  { key: 'NOVEMBRO', short: 'NOV', num: '11' },
  { key: 'DEZEMBRO', short: 'DEZ', num: '12' },
];

const MAX_YEAR = Math.max(2050, new Date().getFullYear() + 15);
const AVAILABLE_YEARS = Array.from({ length: MAX_YEAR - 2024 + 1 }, (_, i) => String(2024 + i));

interface ExportModalProps {
  isOpen: boolean;
  onClose: () => void;
  batches?: BatchItem[];
  defaultBatchId?: string;
  competenciaAno?: string;
  onCompetenciaChanged?: (mes: string, ano?: string) => void;
}

export const ExportModal: React.FC<ExportModalProps> = ({
  isOpen,
  onClose,
  competenciaAno,
  onCompetenciaChanged,
}) => {
  const [selectedMonth, setSelectedMonth] = useState<string>('OUTUBRO');
  const [selectedYear, setSelectedYear] = useState<string>(
    () => competenciaAno || localStorage.getItem('smartdocs_competencia_ano') || '2026',
  );
  const [filterByMonth, setFilterByMonth] = useState<boolean>(false);
  const [scope, setScope] = useState<'completo' | 'regional' | 'cr' | 'pendentes'>('completo');
  const [selectedRegionId, setSelectedRegionId] = useState<number | string>('');
  const [selectedCr, setSelectedCr] = useState<string>('');
  const [namingPattern, setNamingPattern] = useState<'padronizado' | 'original'>('padronizado');
  const [validation, setValidation] = useState<ExportValidation | null>(null);
  const [regions, setRegions] = useState<Region[]>([]);
  const [crs, setCrs] = useState<CR[]>([]);
  const [loadingValidation, setLoadingValidation] = useState(false);
  const [showChecklist, setShowChecklist] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    setLoadingValidation(true);
    Promise.all([
      api.getExportValidation(),
      api.getRegions(),
      api.getCrs(),
    ])
      .then(([valRes, regRes, crRes]) => {
        setValidation(valRes);
        if (valRes.competenciaMes) {
          setSelectedMonth(valRes.competenciaMes);
        }
        const savedAno = localStorage.getItem('smartdocs_competencia_ano');
        if (competenciaAno) {
          setSelectedYear(competenciaAno);
        } else if (savedAno) {
          setSelectedYear(savedAno);
        } else if (valRes.competenciaAno) {
          setSelectedYear(valRes.competenciaAno);
        }
        setRegions(regRes);
        setCrs(crRes);
        if (regRes.length > 0 && !selectedRegionId) {
          setSelectedRegionId(regRes[0].id);
        }
        if (crRes.length > 0 && !selectedCr) {
          setSelectedCr(crRes[0].code);
        }
      })
      .catch(console.error)
      .finally(() => setLoadingValidation(false));
  }, [isOpen]);

  if (!isOpen) return null;

  const handleSelectMonth = async (mes: string, ano = selectedYear) => {
    setSelectedMonth(mes);
    setSelectedYear(ano);
    localStorage.setItem('smartdocs_competencia_mes', mes);
    localStorage.setItem('smartdocs_competencia_ano', ano);
    onCompetenciaChanged?.(mes, ano);
    try {
      await api.setCompetencia(mes, ano);
    } catch {
      /* ignore */
    }
  };

  const detectedMonths = validation?.detectedMonths ?? [];
  const detectedMap = new Map(detectedMonths.map((d) => [d.month, d]));

  const downloadUrl = api.getExportUrl({
    scope,
    regionId: scope === 'regional' ? selectedRegionId : undefined,
    crCode: scope === 'cr' ? selectedCr : undefined,
    competenciaMes: selectedMonth,
    filterByMonth,
    naming: namingPattern,
  });

  const selectedRegionName = regions.find((r) => String(r.id) === String(selectedRegionId))?.name || 'Regional';

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-[2px] p-4 overflow-y-auto animate-backdrop-in">
      <div className="relative w-full max-w-3xl bg-white rounded-[28px] shadow-2xl flex flex-col overflow-hidden border border-slate-900/10 my-auto max-h-[92vh] animate-modal-in">
        {/* Header */}
        <div className="flex items-center justify-between px-7 py-5 border-b border-white/10 bg-[#0A0F0E] text-white shrink-0">
          <div className="flex items-center gap-3.5">
            <div className="w-10 h-10 rounded-[14px] bg-[#0F5C4D] flex items-center justify-center text-white shrink-0 shadow-md shadow-black/40">
              <Archive className="w-4 h-4" />
            </div>
            <div>
              <h3 className="font-display text-sm font-extrabold tracking-[-0.01em] text-white">
                Baixar Estrutura Organizada SAPORE — {selectedMonth}
              </h3>
              <p className="text-xs text-slate-300 mt-0.5">
                Selecione o mês de referência e o formato desejado para gerar o pacote ZIP
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-2 text-slate-300 hover:text-white hover:bg-white/10 rounded-full transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Content */}
        <div className="p-7 space-y-6 overflow-y-auto flex-1">
          {/* PASSO 1: ESCOLHA CLARA DO MÊS (SETEMBRO, OUTUBRO, ETC.) */}
          <div className="border border-[#0F5C4D]/20 rounded-[20px] bg-[#EEF7F5]/65 p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Calendar className="w-4 h-4 text-[#0F5C4D]" />
                <span className="text-xs font-semibold text-slate-900">
                  Mês e Ano da Competência
                </span>
                <select
                  value={selectedYear}
                  onChange={(e) => handleSelectMonth(selectedMonth, e.target.value)}
                  className="ml-1 px-2.5 py-1 rounded bg-white border border-slate-300 text-xs font-semibold text-slate-900 tabular-nums cursor-pointer"
                >
                  {!AVAILABLE_YEARS.includes(selectedYear) && selectedYear && (
                    <option value={selectedYear}>{selectedYear}</option>
                  )}
                  {AVAILABLE_YEARS.map((y) => (
                    <option key={y} value={y}>
                      Ano {y}
                    </option>
                  ))}
                </select>
              </div>
              <span className="text-xs font-mono font-semibold px-2.5 py-0.5 rounded bg-slate-100 text-slate-700 tabular-nums">
                SAPORE-{selectedYear} / {selectedMonth}
              </span>
            </div>

            {detectedMonths.length > 0 && (
              <div className="text-[11px] text-slate-700 bg-white border border-slate-200 rounded px-3 py-2 flex flex-wrap items-center gap-2">
                <span className="font-semibold text-slate-800">Meses identificados nos arquivos enviados:</span>
                {detectedMonths.map((dm) => {
                  const parts: string[] = [];
                  if (dm.basesCount > 0) parts.push(`${dm.basesCount} base(s)`);
                  if (dm.reCount > 0) parts.push(`${dm.reCount} RE`);
                  if (dm.docsCount > 0) parts.push(`${dm.docsCount} comprovante(s)`);
                  return (
                    <button
                      key={dm.month}
                      type="button"
                      onClick={() => handleSelectMonth(dm.month)}
                      className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded text-[11px] font-bold border transition-colors cursor-pointer ${
                        selectedMonth === dm.month
                          ? 'bg-[#0F5C4D] text-white border-[#0F5C4D]'
                          : 'bg-emerald-50 text-emerald-800 border-emerald-300 hover:bg-emerald-100'
                      }`}
                    >
                      <span>{dm.month}</span>
                      <span className="font-normal opacity-90">({parts.join(' • ')})</span>
                    </button>
                  );
                })}
              </div>
            )}

            <div className="grid grid-cols-3 sm:grid-cols-4 md:grid-cols-6 gap-2">
              {ALL_MONTHS.map((m) => {
                const isSelected = selectedMonth === m.key;
                const detected = detectedMap.get(m.key);
                return (
                  <button
                    key={m.key}
                    type="button"
                    onClick={() => handleSelectMonth(m.key)}
                    className={`relative px-2.5 py-2 rounded border text-left transition-all cursor-pointer ${
                      isSelected
                        ? 'bg-[#0A0F0E] text-white border-[#0A0F0E] shadow-sm ring-2 ring-[#0F5C4D]/40'
                        : detected
                          ? 'bg-white text-slate-900 border-emerald-400 hover:bg-emerald-50/40'
                          : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-100'
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-[10px] font-mono opacity-70">{m.num}/{selectedYear}</span>
                      {detected && (
                        <span
                          className={`w-2 h-2 rounded-full ${isSelected ? 'bg-emerald-400' : 'bg-emerald-500'}`}
                          title="Arquivos identificados neste mês"
                        />
                      )}
                    </div>
                    <div className="text-xs font-bold tracking-tight truncate mt-0.5">{m.key}</div>
                  </button>
                );
              })}
            </div>

            {detectedMonths.length > 1 && (
              <label className="flex items-center gap-2 pt-1 text-xs text-slate-800 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={filterByMonth}
                  onChange={(e) => setFilterByMonth(e.target.checked)}
                  className="rounded border-slate-300 text-[#0F5C4D] focus:ring-[#0F5C4D]"
                />
                <span>
                  <strong>Filtrar somente arquivos de {selectedMonth}:</strong> você enviou arquivos de mais de um mês. Marque esta opção se quiser incluir no ZIP apenas os documentos com data/competência de <strong>{selectedMonth}</strong>.
                </span>
              </label>
            )}
          </div>

          {/* ESCOPO DO PACOTE */}
          <div className="space-y-2.5">
            <label className="block text-xs font-semibold text-slate-800">
              Escopo do Download ({selectedMonth})
            </label>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
              <button
                type="button"
                onClick={() => setScope('completo')}
                className={`p-3 rounded-lg border text-left transition-colors cursor-pointer ${
                  scope === 'completo'
                    ? 'border-[#0F5C4D] bg-[#EEF7F5]/70 ring-1 ring-[#0F5C4D]'
                    : 'border-slate-200 hover:bg-slate-50'
                }`}
              >
                <div className="text-xs font-semibold text-slate-900">Mês Completo</div>
                <div className="text-[11px] text-slate-500 mt-0.5">
                  Todas as regionais, CRs, REs e comprovantes
                </div>
              </button>

              <button
                type="button"
                onClick={() => setScope('regional')}
                className={`p-3 rounded-lg border text-left transition-colors cursor-pointer ${
                  scope === 'regional'
                    ? 'border-[#0F5C4D] bg-[#EEF7F5]/70 ring-1 ring-[#0F5C4D]'
                    : 'border-slate-200 hover:bg-slate-50'
                }`}
              >
                <div className="text-xs font-semibold text-slate-900">Por Regional</div>
                <div className="text-[11px] text-slate-500 mt-0.5">
                  Somente os CRs de uma regional
                </div>
              </button>

              <button
                type="button"
                onClick={() => setScope('cr')}
                className={`p-3 rounded-lg border text-left transition-colors cursor-pointer ${
                  scope === 'cr'
                    ? 'border-[#0F5C4D] bg-[#EEF7F5]/70 ring-1 ring-[#0F5C4D]'
                    : 'border-slate-200 hover:bg-slate-50'
                }`}
              >
                <div className="text-xs font-semibold text-slate-900">Por CR</div>
                <div className="text-[11px] text-slate-500 mt-0.5">
                  Somente a pasta de um CR específico
                </div>
              </button>

              <button
                type="button"
                onClick={() => setScope('pendentes')}
                className={`p-3 rounded-lg border text-left transition-colors cursor-pointer ${
                  scope === 'pendentes'
                    ? 'border-[#0F5C4D] bg-[#EEF7F5]/70 ring-1 ring-[#0F5C4D]'
                    : 'border-slate-200 hover:bg-slate-50'
                }`}
              >
                <div className="text-xs font-semibold text-slate-900">Apenas Pendentes</div>
                <div className="text-[11px] text-slate-500 mt-0.5">
                  Documentos aguardando revisão
                </div>
              </button>
            </div>

            {scope === 'regional' && (
              <div className="pt-1">
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Selecione a Regional para Exportação:
                </label>
                <select
                  value={selectedRegionId}
                  onChange={(e) => setSelectedRegionId(e.target.value)}
                  className="w-full px-3 py-2 bg-white border border-slate-300 rounded text-xs font-semibold text-slate-900"
                >
                  {regions.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.name}
                    </option>
                  ))}
                </select>
              </div>
            )}

            {scope === 'cr' && (
              <div className="pt-1">
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Selecione o Centro de Resultado (CR) para Exportação:
                </label>
                <select
                  value={selectedCr}
                  onChange={(e) => setSelectedCr(e.target.value)}
                  className="w-full px-3 py-2 bg-white border border-slate-300 rounded text-xs font-mono font-semibold text-slate-900"
                >
                  {crs.map((c) => (
                    <option key={c.code} value={c.code}>
                      CR.{c.code}{c.name ? `-${c.name}` : ''} ({c.region || 'Regional'})
                    </option>
                  ))}
                </select>
              </div>
            )}
          </div>

          {/* RESUMO DO CONTEÚDO DO PACOTE */}
          {validation && (
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
              <div className="p-2.5 rounded border border-slate-200 bg-slate-50">
                <span className="text-[10px] font-bold uppercase text-slate-500 block">CRs Ativos no Pacote</span>
                <span className="text-base font-bold font-mono text-slate-900">{validation.summary.totalCrs}</span>
              </div>
              <div className="p-2.5 rounded border border-slate-200 bg-slate-50">
                <span className="text-[10px] font-bold uppercase text-slate-500 block">REs Vinculados</span>
                <span className="text-base font-bold font-mono text-emerald-700">
                  {validation.summary.crsWithRe} / {validation.summary.totalCrs}
                </span>
              </div>
              <div className="p-2.5 rounded border border-slate-200 bg-slate-50">
                <span className="text-[10px] font-bold uppercase text-slate-500 block">Arquivos-Base</span>
                <span className="text-base font-bold font-mono text-slate-900">{validation.summary.totalBases}</span>
              </div>
              <div className="p-2.5 rounded border border-slate-200 bg-slate-50">
                <span className="text-[10px] font-bold uppercase text-slate-500 block">Comprovantes Prontos</span>
                <span className="text-base font-bold font-mono text-[#0F5C4D]">{validation.summary.organizedDocs}</span>
              </div>
            </div>
          )}

          {/* Padrão de Nomenclatura */}
          <div>
            <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-600 mb-1.5">
              Padrão de Nomenclatura dos Comprovantes Bancários
            </label>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <button
                type="button"
                onClick={() => setNamingPattern('padronizado')}
                className={`flex flex-col text-left p-2.5 rounded border transition-colors cursor-pointer ${
                  namingPattern === 'padronizado'
                    ? 'border-[#0F5C4D] bg-[#EEF7F5]/40 ring-1 ring-[#0F5C4D]'
                    : 'border-slate-200 hover:bg-slate-50'
                }`}
              >
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-slate-900">Padrão SAPORE</span>
                  {namingPattern === 'padronizado' && <CheckCircle2 className="w-3.5 h-3.5 text-[#0F5C4D]" />}
                </div>
                <span className="text-[11px] text-slate-600 mt-0.5 font-mono">
                  NOME_COMPLETO_DD-MM-AAAA_R$VALOR.PDF
                </span>
              </button>

              <button
                type="button"
                onClick={() => setNamingPattern('original')}
                className={`flex flex-col text-left p-2.5 rounded border transition-colors cursor-pointer ${
                  namingPattern === 'original'
                    ? 'border-[#0F5C4D] bg-[#EEF7F5]/40 ring-1 ring-[#0F5C4D]'
                    : 'border-slate-200 hover:bg-slate-50'
                }`}
              >
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-slate-900">Nome Original</span>
                  {namingPattern === 'original' && <CheckCircle2 className="w-3.5 h-3.5 text-[#0F5C4D]" />}
                </div>
                <span className="text-[11px] text-slate-500 mt-0.5">Mantém o nome original do PDF</span>
              </button>
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between gap-3 px-7 py-4 bg-[#F5F6F4] border-t border-[#0A0F0E]/[0.08] shrink-0">
          <div className="text-xs text-slate-600 font-mono truncate">
            Arquivo: <strong className="text-slate-900">SAPORE - {selectedMonth}.zip</strong>
          </div>
          <div className="flex items-center gap-2.5">
            <button
              onClick={onClose}
              className="btn-secondary px-4 py-2 text-xs cursor-pointer"
            >
              Fechar
            </button>
            <a
              href={downloadUrl}
              onClick={() => setTimeout(onClose, 800)}
              className="btn-primary-brand px-5 py-2.5 text-xs"
            >
              <Download className="w-4 h-4" />
              <span>
                Baixar SAPORE - {selectedMonth}.zip (
                {scope === 'completo'
                  ? 'Mês Completo'
                  : scope === 'regional'
                    ? selectedRegionName
                    : scope === 'cr'
                      ? `CR.${selectedCr}`
                      : 'Pendentes'}
                )
              </span>
              <span aria-hidden="true" className="text-sm leading-none opacity-80">›</span>
            </a>
          </div>
        </div>
      </div>
    </div>
  );
};
