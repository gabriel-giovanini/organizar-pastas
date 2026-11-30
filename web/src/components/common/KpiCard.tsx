import React from 'react';
import type { LucideIcon } from 'lucide-react';

interface KpiCardProps {
  title: string;
  value: string | number;
  subtitle?: string;
  icon: LucideIcon;
  color?: 'blue' | 'emerald' | 'amber' | 'rose' | 'indigo' | 'slate';
  trend?: { text: string; positive?: boolean };
  badge?: string;
  onClick?: () => void;
}

export const KpiCard: React.FC<KpiCardProps> = ({
  title,
  value,
  subtitle,
  icon: Icon,
  trend,
  badge,
  onClick,
}) => {
  return (
    <div
      onClick={onClick}
      className={`bg-white rounded-xl border border-slate-200/90 p-5 transition-all duration-150 ${
        onClick
          ? 'cursor-pointer hover:-translate-y-0.5 hover:border-slate-300 hover:shadow-xs'
          : ''
      }`}
    >
      <div className="flex items-center justify-between gap-2">
        <span className="text-[13px] font-medium text-slate-500 truncate">
          {title}
        </span>
        <Icon className="w-4 h-4 text-slate-400 shrink-0" />
      </div>

      <div className="mt-2.5 text-2xl font-bold text-slate-900 tracking-tight tabular-nums">
        {value}
      </div>

      {(subtitle || trend || badge) && (
        <div className="mt-2.5 flex items-center justify-between text-xs text-slate-500 tabular-nums">
          {subtitle && <span className="truncate">{subtitle}</span>}
          {badge && (
            <span className="ml-auto inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-medium bg-slate-100 text-slate-700">
              {badge}
            </span>
          )}
          {trend && (
            <span
              className={`ml-auto font-medium ${
                trend.positive ? 'text-emerald-700' : 'text-slate-600'
              }`}
            >
              {trend.text}
            </span>
          )}
        </div>
      )}
    </div>
  );
};
