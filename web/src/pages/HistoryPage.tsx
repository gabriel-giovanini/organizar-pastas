import React, { useState, useEffect } from 'react';
import {
  Download,
  Trash2
} from 'lucide-react';
import { api } from '../api/client.js';
import { StatusBadge } from '../components/common/Badge.js';
import type { BatchItem } from '../types/index.js';

export const HistoryPage: React.FC = () => {
  const [batches, setBatches] = useState<BatchItem[]>([]);
  const [loading, setLoading] = useState(true);

  const loadBatches = () => {
    setLoading(true);
    api.getBatches()
      .then(setBatches)
      .catch(console.error)
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    loadBatches();
  }, []);

  const handleDelete = async (id: string, name: string) => {
    if (!confirm(`Confirmar exclusão definitiva do lote "${name}" e de seus comprovantes armazenados?`)) return;
    try {
      await api.deleteBatch(id);
      loadBatches();
    } catch (err: any) {
      alert(`Erro: ${err.message}`);
    }
  };

  return (
    <div className="space-y-5 max-w-7xl mx-auto pb-10">
      {/* Cabeçalho */}
      <div className="bg-white p-4 rounded border border-slate-200">
        <h1 className="text-lg font-bold text-slate-900 tracking-tight">Registro de Execuções de Lotes</h1>
        <p className="text-xs text-slate-600 mt-0.5">
          Histórico operacional de lotes processados com métricas de conciliação, tempo de processamento e expurgo de arquivos.
        </p>
      </div>

      <div className="bg-white rounded border border-slate-200">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs tabular-nums">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-slate-600 font-semibold uppercase tracking-wider text-[11px]">
                <th className="py-2.5 px-4">Identificador do Lote</th>
                <th className="py-2.5 px-4">Data / Hora</th>
                <th className="py-2.5 px-4">Recebidos</th>
                <th className="py-2.5 px-4">Conciliados</th>
                <th className="py-2.5 px-4">Divergências</th>
                <th className="py-2.5 px-4">Duração</th>
                <th className="py-2.5 px-4">Situação</th>
                <th className="py-2.5 px-4 text-right">Operações</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {batches.map((b) => {
                const duration = b.duration_ms
                  ? b.duration_ms < 1000
                    ? `${b.duration_ms}ms`
                    : `${(b.duration_ms / 1000).toFixed(1)}s`
                  : '—';
                const successRate = b.counts.received > 0 ? Math.round((b.counts.organized / b.counts.received) * 100) : 0;

                return (
                  <tr key={b.id} className="hover:bg-slate-50 transition-colors">
                    <td className="py-3 px-4">
                      <div className="font-bold text-slate-900 font-mono">{b.name}</div>
                      <div className="text-[10px] text-slate-500 font-mono">ID: {b.id.slice(0, 8)}</div>
                    </td>
                    <td className="py-3 px-4 text-slate-700">
                      {new Date(b.created_at).toLocaleString('pt-BR')}
                    </td>
                    <td className="py-3 px-4 font-bold text-slate-900">
                      {b.counts.received.toLocaleString('pt-BR')}
                    </td>
                    <td className="py-3 px-4 text-emerald-800 font-bold">
                      {b.counts.organized.toLocaleString('pt-BR')} ({successRate}%)
                    </td>
                    <td className="py-3 px-4 font-semibold text-amber-800">
                      {(b.counts.review + b.counts.unidentified).toLocaleString('pt-BR')}
                    </td>
                    <td className="py-3 px-4 font-mono text-slate-600">{duration}</td>
                    <td className="py-3 px-4">
                      <StatusBadge status={b.status} />
                    </td>
                    <td className="py-3 px-4 text-right">
                      <div className="flex items-center justify-end gap-2">
                        <a
                          href={api.getExportUrl({ batch: b.id })}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded text-xs font-semibold bg-[#0A0F0E] text-white hover:bg-slate-800 transition-colors"
                          title="Exportar arquivo ZIP deste lote"
                        >
                          <Download className="w-3.5 h-3.5" />
                          <span>Exportar ZIP</span>
                        </a>
                        <button
                          onClick={() => handleDelete(b.id, b.name)}
                          className="p-1 rounded text-slate-400 hover:text-red-700 hover:bg-red-50 transition-colors cursor-pointer"
                          title="Expurgar lote e arquivos"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}

              {batches.length === 0 && !loading && (
                <tr>
                  <td colSpan={8} className="py-10 text-center text-slate-400">
                    Nenhum lote registrado no histórico operacional.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
