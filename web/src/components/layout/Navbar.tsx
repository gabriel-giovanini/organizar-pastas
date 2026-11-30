import React from 'react';
import { Download, Calendar, RotateCcw } from 'lucide-react';

const MONTHS = [
  'JANEIRO',
  'FEVEREIRO',
  'MARCO',
  'ABRIL',
  'MAIO',
  'JUNHO',
  'JULHO',
  'AGOSTO',
  'SETEMBRO',
  'OUTUBRO',
  'NOVEMBRO',
  'DEZEMBRO',
];

const MAX_YEAR = Math.max(2050, new Date().getFullYear() + 15);
const YEARS = Array.from({ length: MAX_YEAR - 2024 + 1 }, (_, i) => String(2024 + i));

interface NavbarProps {
  onOpenExport: () => void;
  competenciaMes?: string;
  competenciaAno?: string;
  onChangeCompetencia?: (mes: string, ano?: string) => void;
  onResetWorkspace?: () => void;
  referenceStats?: { files: number; crs: number; employees: number };
}

export const Navbar: React.FC<NavbarProps> = ({
  onOpenExport,
  competenciaMes = '',
  competenciaAno = '2026',
  onChangeCompetencia,
  onResetWorkspace,
}) => {
  return (
    <header className="sticky top-0 z-30 h-16 bg-white/95 backdrop-blur-xs border-b border-slate-200/80 px-8 flex items-center justify-between gap-4">
      <div className="flex items-center gap-3 min-w-0">
        <span className="text-sm font-semibold text-slate-900 truncate">
          Organizador de Comprovantes e RE
        </span>
      </div>

      <div className="flex items-center gap-3 shrink-0">
        <div className="flex items-center gap-2 bg-slate-50 border border-slate-200 rounded-lg px-3 py-1 text-xs">
          <Calendar className="w-3.5 h-3.5 text-[#0369A1] shrink-0" />
          <span className="text-slate-500 font-medium hidden sm:inline">Competência:</span>
          <select
            value={competenciaMes}
            onChange={(e) => onChangeCompetencia?.(e.target.value, competenciaAno)}
            className="bg-white border border-slate-200 rounded px-2 py-1 font-semibold text-slate-900 focus:outline-none cursor-pointer text-xs"
            title="Selecione o mês da competência"
          >
            <option value="">Mês Automático</option>
            {MONTHS.map((m) => (
              <option key={m} value={m}>
                {m}
              </option>
            ))}
          </select>

          <select
            value={competenciaAno}
            onChange={(e) => onChangeCompetencia?.(competenciaMes, e.target.value)}
            className="bg-white border border-slate-200 rounded px-2 py-1 font-semibold text-slate-900 focus:outline-none cursor-pointer text-xs tabular-nums"
            title="Selecione o ano da competência"
          >
            {!YEARS.includes(competenciaAno) && competenciaAno && (
              <option value={competenciaAno}>{competenciaAno}</option>
            )}
            {YEARS.map((y) => (
              <option key={y} value={y}>
                {y}
              </option>
            ))}
          </select>
        </div>

        {onResetWorkspace && (
          <button
            type="button"
            onClick={onResetWorkspace}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-medium bg-white text-slate-600 hover:text-red-700 hover:bg-red-50 border border-slate-200 transition-colors cursor-pointer"
            title="Limpar todos os dados do mês atual e iniciar um novo mês do zero"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span className="hidden md:inline">Limpar Mês</span>
          </button>
        )}

        <button
          onClick={onOpenExport}
          className="inline-flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-semibold bg-[#0F172A] text-white hover:bg-slate-800 transition-colors duration-150 cursor-pointer"
        >
          <Download className="w-3.5 h-3.5 text-sky-400" />
          <span>
            Baixar Pacote{competenciaMes ? ` (${competenciaMes}/${competenciaAno})` : ` (${competenciaAno})`}
          </span>
        </button>
      </div>
    </header>
  );
};
