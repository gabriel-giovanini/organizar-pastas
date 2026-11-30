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
} from 'lucide-react';

interface SidebarProps {
  pendingReviewCount?: number;
  reStageCompleted?: boolean;
  basesCompleted?: boolean;
}

export const Sidebar: React.FC<SidebarProps> = ({
  pendingReviewCount = 0,
  reStageCompleted = false,
  basesCompleted = false,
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
      label: 'Arquivo RE',
      icon: FileStack,
      statusDot: reStageCompleted ? 'done' : undefined,
    },
    {
      to: '/arquivos-referencia',
      label: 'Bases e Planilhas',
      icon: FileSpreadsheet,
      statusDot: basesCompleted ? 'done' : undefined,
    },
    {
      to: '/novo-processamento',
      label: 'Comprovantes',
      icon: UploadCloud,
    },
    {
      to: '/documentos-organizados',
      label: 'Pastas Finais',
      icon: FolderCheck,
    },
  ];

  const governanceItems = [
    {
      to: '/revisao-manual',
      label: 'Revisão e Duplicados',
      icon: AlertCircle,
      badge: pendingReviewCount > 0 ? pendingReviewCount : undefined,
    },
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
        className={({ isActive }) =>
          `flex items-center justify-between px-3.5 py-2.5 rounded-lg text-[13px] font-medium transition-colors duration-150 ${
            isActive
              ? 'bg-[#0369A1] text-white font-semibold'
              : 'text-slate-300 hover:text-white hover:bg-slate-800/70'
          }`
        }
      >
        <div className="flex items-center gap-3 truncate">
          <Icon className="w-4 h-4 shrink-0 opacity-85" />
          <span className="truncate">{item.label}</span>
        </div>
        {item.badge !== undefined ? (
          <span className="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-amber-500 text-slate-950 tabular-nums">
            {item.badge}
          </span>
        ) : item.statusDot === 'done' ? (
          <span className="w-2 h-2 rounded-full bg-emerald-400 shrink-0" title="Concluído" />
        ) : null}
      </NavLink>
    );
  };

  return (
    <aside className="w-64 bg-[#0F172A] text-slate-300 flex flex-col shrink-0 border-r border-slate-800 select-none">
      <div className="h-16 px-5 flex items-center gap-3 border-b border-slate-800/80">
        <div className="w-8 h-8 rounded-lg bg-[#0369A1] flex items-center justify-center text-white shrink-0">
          <FileText className="w-4 h-4" />
        </div>
        <div className="flex flex-col min-w-0">
          <span className="text-sm font-semibold text-white leading-tight truncate">
            SmartDocs Sapore
          </span>
          <span className="text-xs text-slate-400 truncate">
            Folha de Pagamento
          </span>
        </div>
      </div>

      <nav className="flex-1 px-3.5 py-6 space-y-7 overflow-y-auto">
        <div className="space-y-1.5">
          <div className="px-3.5 pb-1 text-xs font-medium text-slate-400">
            Etapas do Mês
          </div>
          {workflowItems.map(renderLink)}
        </div>

        <div className="space-y-1.5">
          <div className="px-3.5 pb-1 text-xs font-medium text-slate-400">
            Controle e Consulta
          </div>
          {governanceItems.map(renderLink)}
        </div>
      </nav>
    </aside>
  );
};
