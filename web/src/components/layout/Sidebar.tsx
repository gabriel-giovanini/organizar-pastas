import React from 'react';
import { NavLink } from 'react-router-dom';
import {
  LayoutDashboard,
  FileStack,
  FileSpreadsheet,
  UploadCloud,
  FolderCheck,
  AlertCircle,
  Building2,
  History,
  FileText,
  X,
} from 'lucide-react';

interface SidebarProps {
  pendingReviewCount?: number;
  reStageCompleted?: boolean;
  basesCompleted?: boolean;
  mobileOpen?: boolean;
  onCloseMobile?: () => void;
}

export const Sidebar: React.FC<SidebarProps> = ({
  pendingReviewCount = 0,
  reStageCompleted = false,
  basesCompleted = false,
  mobileOpen = false,
  onCloseMobile,
}) => {
  const workflowItems: {
    to: string;
    label: string;
    icon: any;
    badge?: number;
    statusDot?: 'done' | 'active';
  }[] = [
    { to: '/', label: 'Visão Geral', icon: LayoutDashboard },
    {
      to: '/processamento-re',
      label: 'RE e Planilhas',
      icon: FileStack,
      statusDot: reStageCompleted ? 'done' : undefined,
    },
    {
      to: '/arquivos-referencia',
      label: 'Arquivos-Base',
      icon: FileSpreadsheet,
      statusDot: basesCompleted ? 'done' : undefined,
    },
    {
      to: '/novo-processamento',
      label: 'Comprovantes',
      icon: UploadCloud,
    },
    {
      to: '/revisao-manual',
      label: 'Revisão e Duplicados',
      icon: AlertCircle,
      badge: pendingReviewCount > 0 ? pendingReviewCount : undefined,
    },
    {
      to: '/documentos-organizados',
      label: 'Pastas Finais',
      icon: FolderCheck,
    },
  ];

  const governanceItems = [
    { to: '/cadastro-unidades', label: 'CRs e Colaboradores', icon: Building2 },
    { to: '/historico', label: 'Histórico de Lotes', icon: History },
  ];

  const renderLink = (item: {
    to: string;
    label: string;
    icon: any;
    badge?: number;
    statusDot?: 'done' | 'active';
  }) => {
    const Icon = item.icon;
    return (
      <NavLink
        key={item.to}
        to={item.to}
        end={item.to === '/'}
        onClick={onCloseMobile}
        className={({ isActive }) =>
          `group flex items-center justify-between px-4 py-2.5 rounded-full text-[13px] transition-all duration-200 ${
            isActive
              ? 'bg-[#0F5C4D] text-white font-semibold shadow-md shadow-black/30'
              : 'text-white/60 hover:text-white hover:bg-white/[0.06] font-medium'
          }`
        }
      >
        <div className="flex items-center gap-3 truncate">
          <Icon className="w-4 h-4 shrink-0 opacity-90 group-hover:opacity-100 transition-opacity" />
          <span className="truncate font-display tracking-[-0.01em]">{item.label}</span>
        </div>
        {item.badge !== undefined ? (
          <span className="text-[11px] font-display font-bold text-amber-300 tabular-nums shrink-0 pl-2">
            {item.badge}
          </span>
        ) : item.statusDot === 'done' ? (
          <span className="w-2 h-2 bg-[#7AB9AD] shrink-0" title="Concluído" />
        ) : null}
      </NavLink>
    );
  };

  const sidebarContent = (
    <aside className="w-[268px] bg-[#0A0F0E] text-white/70 flex flex-col shrink-0 h-full border-r border-white/[0.06] select-none">
      <div className="h-[74px] px-6 flex items-center justify-between border-b border-white/[0.06]">
        <div className="flex items-center gap-3.5 min-w-0">
          <div className="w-9 h-9 rounded-[12px] bg-[#0F5C4D] flex items-center justify-center text-white shrink-0 shadow-md shadow-black/40">
            <FileText className="w-4 h-4" />
          </div>
          <div className="flex flex-col min-w-0">
            <span className="font-display text-[14px] font-extrabold text-white tracking-[-0.01em] leading-tight truncate">
              SmartDocs
            </span>
            <span className="font-display text-[9.5px] font-bold uppercase tracking-[0.24em] text-[#7AB9AD] truncate mt-0.5">
              Sapore Folha
            </span>
          </div>
        </div>
        {onCloseMobile && (
          <button
            type="button"
            onClick={onCloseMobile}
            className="lg:hidden p-1.5 rounded-full text-slate-400 hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
            aria-label="Fechar menu"
          >
            <X className="w-4 h-4" />
          </button>
        )}
      </div>

      <nav className="flex-1 px-4 py-7 space-y-8 overflow-y-auto">
        <div className="space-y-1">
          <div className="px-4 pb-2 font-display text-[10px] font-bold uppercase tracking-[0.22em] text-slate-500">
            Etapas do Mês
          </div>
          {workflowItems.map(renderLink)}
        </div>

        <div className="space-y-1">
          <div className="px-4 pb-2 font-display text-[10px] font-bold uppercase tracking-[0.22em] text-slate-500">
            Controle e Consulta
          </div>
          {governanceItems.map(renderLink)}
        </div>
      </nav>
    </aside>
  );

  return (
    <>
      {/* Desktop sidebar */}
      <div className="hidden lg:flex h-full shrink-0">{sidebarContent}</div>

      {/* Mobile drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-slate-950/55 backdrop-blur-[2px] animate-backdrop-in"
            onClick={onCloseMobile}
          />
          <div className="relative z-10 h-full animate-reveal">{sidebarContent}</div>
        </div>
      )}
    </>
  );
};
