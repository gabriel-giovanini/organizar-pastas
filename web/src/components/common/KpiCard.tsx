import React from 'react';
import type { LucideIcon } from 'lucide-react';
import { AnimatedNumber } from './AnimatedNumber.js';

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
      className={`surface-card p-6 transition-all duration-200 ${
        onClick
          ? 'cursor-pointer hover:-translate-y-0.5 hover:border-slate-900/15 hover:shadow-md hover:shadow-slate-900/[0.04]'
          : ''
      }`}
    >
      <div className="flex items-center justify-between gap-2">
        <span className="kicker truncate">{title}</span>
        <Icon className="w-4 h-4 text-slate-400 shrink-0" />
      </div>

      <div className="mt-3 font-display text-3xl font-extrabold text-slate-900 tracking-[-0.03em] tabular-nums">
        {typeof value === 'number' ? <AnimatedNumber value={value} /> : value}
      </div>

      {(subtitle || trend || badge) && (
        <div className="mt-3 flex items-center justify-between text-xs text-slate-500 tabular-nums">
          {subtitle && <span className="truncate">{subtitle}</span>}
          {badge && (
            <span className="ml-auto font-display text-[11px] font-bold text-slate-700">
              {badge}
            </span>
          )}
          {trend && (
            <span
              className={`ml-auto font-semibold ${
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
