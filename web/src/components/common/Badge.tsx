import React from 'react';
import type { DocumentStatus } from '../../types/index.js';

interface BadgeProps {
  status: DocumentStatus | string;
  label?: string;
  className?: string;
}

export const StatusBadge: React.FC<BadgeProps> = ({ status, label, className = '' }) => {
  const config: Record<string, { text: string; dot: string; defaultLabel: string }> = {
    organizado: {
      text: 'text-emerald-700',
      dot: 'bg-emerald-600',
      defaultLabel: 'Conciliado',
    },
    revisao: {
      text: 'text-amber-700',
      dot: 'bg-amber-600',
      defaultLabel: 'Divergência',
    },
    nao_identificado: {
      text: 'text-red-700',
      dot: 'bg-red-600',
      defaultLabel: 'Sem vínculo',
    },
    fora_da_base: {
      text: 'text-slate-500',
      dot: 'bg-slate-400',
      defaultLabel: 'Fora das bases',
    },
    duplicado: {
      text: 'text-slate-600',
      dot: 'bg-slate-400',
      defaultLabel: 'Duplicado',
    },
    erro: {
      text: 'text-red-700',
      dot: 'bg-red-600',
      defaultLabel: 'Falha de leitura',
    },
    processando: {
      text: 'text-[#0369A1]',
      dot: 'bg-[#0369A1]',
      defaultLabel: 'Em execução',
    },
    na_fila: {
      text: 'text-slate-500',
      dot: 'bg-slate-400',
      defaultLabel: 'Na fila',
    },
    carregado: {
      text: 'text-emerald-700',
      dot: 'bg-emerald-600',
      defaultLabel: 'Ativo',
    },
    concluido: {
      text: 'text-emerald-700',
      dot: 'bg-emerald-600',
      defaultLabel: 'Concluído',
    },
    pendente: {
      text: 'text-slate-500',
      dot: 'bg-slate-400',
      defaultLabel: 'Pendente',
    },
  };

  const item = config[status] || {
    text: 'text-slate-700',
    dot: 'bg-slate-400',
    defaultLabel: status,
  };

  return (
    <span className={`inline-flex items-center gap-1.5 text-xs font-semibold ${item.text} ${className}`}>
      <span className={`w-1.5 h-1.5 rounded-xs ${item.dot} shrink-0`} />
      <span>{label || item.defaultLabel}</span>
    </span>
  );
};
