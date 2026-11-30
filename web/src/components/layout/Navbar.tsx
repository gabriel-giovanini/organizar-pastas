import React from 'react';
import { Download, Calendar, RotateCcw, Menu } from 'lucide-react';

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
  onOpenMobileMenu?: () => void;
  referenceStats?: { files: number; crs: number; employees: number };
}

export const Navbar: React.FC<NavbarProps> = ({
  onOpenExport,
  competenciaMes = '',
  competenciaAno = '2026',
  onChangeCompetencia,
  onResetWorkspace,
  onOpenMobileMenu,
}) => {
  return (
    <header className="sticky top-0 z-30 h-[74px] bg-[#F5F6F4]/88 backdrop-blur-md border-b border-[#0A0F0E]/[0.07] px-5 md:px-10 flex items-center justify-between gap-4">
      <div className="flex items-center gap-3 min-w-0">
        {onOpenMobileMenu && (
          <button
            type="button"
            onClick={onOpenMobileMenu}
            className="lg:hidden p-2 -ml-2 rounded-full text-slate-700 hover:bg-slate-900/[0.06] transition-colors cursor-pointer"
            aria-label="Abrir menu"
          >
            <Menu className="w-5 h-5" />
          </button>
        )}
        <div className="min-w-0">
          <span className="font-display text-[13px] font-bold text-slate-900 tracking-[-0.01em] truncate block">
            Organizador de Comprovantes e RE
          </span>
        </div>
      </div>

      <div className="flex items-center gap-2.5 shrink-0">
        <div className="flex items-center gap-2 bg-white border border-[#0A0F0E]/[0.09] rounded-full px-3.5 py-1.5 text-xs">
          <Calendar className="w-3.5 h-3.5 text-[#0F5C4D] shrink-0" />
          <span className="text-slate-500 font-medium hidden sm:inline">Competência</span>
          <select
            value={competenciaMes}
            onChange={(e) => onChangeCompetencia?.(e.target.value, competenciaAno)}
            className="bg-transparent font-display font-bold text-slate-900 focus:outline-none cursor-pointer text-xs pr-1"
            title="Selecione o mês da competência"
          >
            <option value="">Mês Automático</option>
            {MONTHS.map((m) => (
              <option key={m} value={m}>
                {m}
              </option>
            ))}
          </select>

          <span className="text-slate-300">/</span>

          <select
            value={competenciaAno}
            onChange={(e) => onChangeCompetencia?.(competenciaMes, e.target.value)}
            className="bg-transparent font-display font-bold text-slate-900 focus:outline-none cursor-pointer text-xs tabular-nums"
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
            className="btn-secondary px-3.5 py-2 text-xs text-slate-700 hover:text-red-700 hover:border-red-200 cursor-pointer"
            title="Limpar todos os dados do mês atual e iniciar um novo mês do zero"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span className="hidden md:inline">Limpar Mês</span>
          </button>
        )}

        <button
          onClick={onOpenExport}
          className="btn-primary px-5 py-2.5 text-xs cursor-pointer"
        >
          <Download className="w-3.5 h-3.5 text-[#7AB9AD] shrink-0" />
          <span className="hidden sm:inline">
            Baixar Pacote{competenciaMes ? ` (${competenciaMes}/${competenciaAno})` : ` (${competenciaAno})`}
          </span>
          <span className="sm:hidden">Baixar</span>
          <span aria-hidden="true" className="text-sm leading-none text-[#7AB9AD]">›</span>
        </button>
      </div>
    </header>
  );
};
