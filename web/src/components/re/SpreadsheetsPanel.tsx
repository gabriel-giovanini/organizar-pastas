import React, { useEffect, useRef, useState } from 'react';
import { Eye, Upload, X, Search, Trash2 } from 'lucide-react';
import { api } from '../../api/client.js';
import type { SpreadsheetsSummary, MatrizCrRow } from '../../types/index.js';

interface SpreadsheetsPanelProps {
  onUpdated?: () => void;
}

export const SpreadsheetsPanel: React.FC<SpreadsheetsPanelProps> = ({ onUpdated }) => {
  const [spreadsheets, setSpreadsheets] = useState<SpreadsheetsSummary | null>(null);
  const [uploadingSheet, setUploadingSheet] = useState(false);
  const [deletingKind, setDeletingKind] = useState<string | null>(null);
  const [showMatrizModal, setShowMatrizModal] = useState(false);
  const [matrizRows, setMatrizRows] = useState<MatrizCrRow[]>([]);
  const [loadingMatriz, setLoadingMatriz] = useState(false);
  const [matrizSearch, setMatrizSearch] = useState('');
  const [matrizFilterSolicita, setMatrizFilterSolicita] = useState<'all' | 'sim' | 'nao'>('all');
  const sheetInputRef = useRef<HTMLInputElement>(null);

  const loadSpreadsheets = () => {
    api.getSpreadsheets().then(setSpreadsheets).catch(console.error);
  };

  useEffect(() => {
    loadSpreadsheets();
  }, []);

  const handleOpenMatrizModal = async () => {
    setShowMatrizModal(true);
    setLoadingMatriz(true);
    try {
      const res = await api.getMatrizCrs({ pageSize: 2000 });
      setMatrizRows(res.rows || []);
    } catch (err) {
      console.error(err);
    } finally {
      setLoadingMatriz(false);
    }
  };

  const handleUploadSpreadsheetChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    if (!e.target.files || e.target.files.length === 0) return;
    const list: File[] = [];
    for (let i = 0; i < e.target.files.length; i++) {
      const f = e.target.files[i];
      const lower = f.name.toLowerCase();
      if (lower.endsWith('.xlsx') || lower.endsWith('.xls')) {
        list.push(f);
      }
    }
    if (!list.length) return;
    setUploadingSheet(true);
    try {
      const res = await api.uploadSpreadsheets(list);
      setSpreadsheets(res.summary);
      onUpdated?.();
      alert(`${list.length} planilha(s) mestra(s) atualizada(s) com sucesso.`);
    } catch (err: any) {
      alert(`Erro ao atualizar planilhas: ${err.message}`);
    } finally {
      setUploadingSheet(false);
      if (sheetInputRef.current) sheetInputRef.current.value = '';
    }
  };

  const handleDeleteSpreadsheet = async (kind?: 'dados_colab' | 'matriz_auditoria') => {
    const label =
      kind === 'dados_colab'
        ? 'a planilha Dados Colab'
        : kind === 'matriz_auditoria'
          ? 'a planilha Matriz de Auditoria'
          : 'TODAS as planilhas carregadas (Dados Colab e Matriz)';
    if (!confirm(`Deseja apagar ${label}? Você poderá subir a versão atualizada em seguida.`)) {
      return;
    }
    setDeletingKind(kind || 'all');
    try {
      const res = await api.deleteSpreadsheets(kind);
      setSpreadsheets(res.summary);
      onUpdated?.();
    } catch (err: any) {
      alert(`Erro ao apagar planilha: ${err.message}`);
    } finally {
      setDeletingKind(null);
    }
  };

  const hasAnySpreadsheet = Boolean(
    spreadsheets?.dadosColab?.loaded ||
      spreadsheets?.matriz?.loaded ||
      (spreadsheets?.files?.length ?? 0) > 0,
  );

  const filteredMatrizRows = matrizRows.filter((r) => {
    if (matrizFilterSolicita === 'sim' && r.solicita_comprovantes !== 1) return false;
    if (matrizFilterSolicita === 'nao' && r.solicita_comprovantes !== 0) return false;
    if (!matrizSearch.trim()) return true;
    const q = matrizSearch.toLowerCase();
    return (
      r.cr_code.toLowerCase().includes(q) ||
      (r.nome_cr || '').toLowerCase().includes(q) ||
      (r.regional || '').toLowerCase().includes(q) ||
      (r.status_cr || '').toLowerCase().includes(q)
    );
  });

  return (
    <>
      <div className="surface-card p-6 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <span className="kicker block mb-1">Base de Cruzamento do RE</span>
            <h2 className="font-display text-base font-bold text-slate-900">
              Planilhas Mestras do Mês (.xlsx)
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Dados Colab (colaboradores → CR) e Matriz (coluna ENCARGOS = SIM/NÃO) para direcionar automaticamente cada página do RE.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            {hasAnySpreadsheet && (
              <button
                type="button"
                disabled={deletingKind !== null}
                onClick={() => handleDeleteSpreadsheet()}
                className="btn-secondary px-3.5 py-2 text-xs text-red-700 hover:text-red-800 hover:border-red-300 cursor-pointer disabled:opacity-50"
                title="Apagar todas as planilhas carregadas"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>{deletingKind === 'all' ? 'Apagando...' : 'Apagar Planilhas'}</span>
              </button>
            )}
            <button
              type="button"
              onClick={handleOpenMatrizModal}
              className="btn-secondary px-4 py-2 text-xs cursor-pointer"
            >
              <Eye className="w-3.5 h-3.5 text-[#0F5C4D]" />
              <span>Ver Matriz ({spreadsheets?.matriz?.totalCrs ?? 0} CRs)</span>
            </button>
            <button
              type="button"
              disabled={uploadingSheet}
              onClick={() => sheetInputRef.current?.click()}
              className="btn-primary px-4 py-2 text-xs cursor-pointer"
            >
              <Upload className="w-3.5 h-3.5 text-[#7AB9AD]" />
              <span>{uploadingSheet ? 'Atualizando...' : 'Subir Planilhas (.xlsx)'}</span>
              <span aria-hidden="true" className="text-sm leading-none text-[#7AB9AD]">›</span>
            </button>
            <input
              ref={sheetInputRef}
              type="file"
              multiple
              accept=".xlsx,.xls"
              className="hidden"
              onChange={handleUploadSpreadsheetChange}
            />
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 tabular-nums">
          <div className="p-4 rounded-[16px] bg-[#F5F6F4] border border-[#0A0F0E]/[0.07] flex items-start justify-between gap-3">
            <div className="space-y-1 min-w-0">
              <div className="text-xs font-display font-bold text-slate-700">
                Dados Colab (Colaboradores)
              </div>
              <div className="text-xs font-mono font-medium text-slate-800 truncate">
                {spreadsheets?.files.find((f) => f.kind === 'dados_colab')?.filename ||
                  'Nenhum arquivo carregado'}
              </div>
              <div className="text-xs text-slate-500">
                <strong>{(spreadsheets?.dadosColab?.totalEmployees ?? 0).toLocaleString('pt-BR')}</strong>{' '}
                colaboradores em{' '}
                <strong>{(spreadsheets?.dadosColab?.totalCrs ?? 0).toLocaleString('pt-BR')}</strong> CRs
              </div>
            </div>
            {spreadsheets?.dadosColab?.loaded && (
              <button
                type="button"
                disabled={deletingKind !== null}
                onClick={() => handleDeleteSpreadsheet('dados_colab')}
                className="p-2 rounded-full text-slate-400 hover:text-red-700 hover:bg-red-50 transition-colors cursor-pointer shrink-0"
                title="Apagar planilha Dados Colab"
              >
                <Trash2 className="w-4 h-4" />
              </button>
            )}
          </div>

          <div className="p-4 rounded-[16px] bg-[#F5F6F4] border border-[#0A0F0E]/[0.07] flex items-start justify-between gap-3">
            <div className="space-y-1 min-w-0">
              <div className="text-xs font-display font-bold text-slate-700">
                Matriz de Auditoria (Coluna Encargos)
              </div>
              <div className="text-xs font-mono font-medium text-slate-800 truncate">
                {spreadsheets?.files.find((f) => f.kind === 'matriz_auditoria')?.filename ||
                  'Nenhum arquivo carregado'}
              </div>
              <div className="text-xs text-slate-500">
                <strong>{(spreadsheets?.matriz?.totalCrs ?? 0).toLocaleString('pt-BR')}</strong> CRs ·{' '}
                <strong className="text-emerald-700">
                  {(spreadsheets?.matriz?.solicitaComprovantes ?? 0).toLocaleString('pt-BR')}
                </strong>{' '}
                pedem RE (ENCARGOS = SIM)
              </div>
            </div>
            {spreadsheets?.matriz?.loaded && (
              <button
                type="button"
                disabled={deletingKind !== null}
                onClick={() => handleDeleteSpreadsheet('matriz_auditoria')}
                className="p-2 rounded-full text-slate-400 hover:text-red-700 hover:bg-red-50 transition-colors cursor-pointer shrink-0"
                title="Apagar planilha Matriz de Auditoria"
              >
                <Trash2 className="w-4 h-4" />
              </button>
            )}
          </div>
        </div>
      </div>

      {showMatrizModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-[2px] p-4 animate-backdrop-in">
          <div className="bg-white rounded-[28px] shadow-2xl border border-slate-900/10 w-full max-w-4xl max-h-[88vh] flex flex-col overflow-hidden animate-modal-in">
            <div className="px-6 py-4 bg-[#0A0F0E] text-white flex items-center justify-between">
              <div>
                <h3 className="font-display text-sm font-bold">
                  Matriz de Auditoria Documental ({matrizRows.length} CRs)
                </h3>
                <p className="text-xs text-slate-300 mt-0.5">
                  CRs com ENCARGOS = SIM recebem RE automaticamente
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowMatrizModal(false)}
                className="p-1.5 rounded-full text-slate-300 hover:text-white hover:bg-white/10 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-4 border-b border-slate-900/[0.08] flex flex-wrap items-center gap-3">
              <div className="relative flex-1 min-w-[200px]">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={matrizSearch}
                  onChange={(e) => setMatrizSearch(e.target.value)}
                  placeholder="Buscar por CR, nome ou regional..."
                  className="w-full pl-9 pr-3 py-2 bg-[#F4F7FB] border border-slate-900/10 rounded-[14px] text-xs"
                />
              </div>
              <div className="flex items-center gap-1.5 text-xs">
                {(['all', 'sim', 'nao'] as const).map((opt) => (
                  <button
                    key={opt}
                    type="button"
                    onClick={() => setMatrizFilterSolicita(opt)}
                    className={`px-3 py-1.5 rounded-full font-semibold cursor-pointer transition-colors ${
                      matrizFilterSolicita === opt
                        ? 'bg-[#090E1A] text-white'
                        : 'bg-[#F4F7FB] text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {opt === 'all' ? 'Todos' : opt === 'sim' ? 'Encargos: SIM' : 'Encargos: NÃO'}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex-1 overflow-y-auto">
              {loadingMatriz ? (
                <div className="py-12 text-center text-xs text-slate-500">Carregando matriz...</div>
              ) : (
                <table className="w-full text-left text-xs">
                  <thead className="sticky top-0 bg-[#F4F7FB] border-b border-slate-900/[0.08]">
                    <tr>
                      <th className="px-5">CR</th>
                      <th className="px-4">Unidade</th>
                      <th className="px-4">Regional</th>
                      <th className="px-5 text-right">Encargos (RE)</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-900/[0.06]">
                    {filteredMatrizRows.map((row) => (
                      <tr key={row.cr_code} className="hover:bg-slate-50">
                        <td className="px-5 font-mono font-bold text-slate-900">CR.{row.cr_code}</td>
                        <td className="px-4 text-slate-700">{row.nome_cr || '-'}</td>
                        <td className="px-4 text-slate-600">{row.regional || '-'}</td>
                        <td className="px-5 text-right font-semibold">
                          {row.solicita_comprovantes === 1 ? (
                            <span className="text-emerald-700">SIM</span>
                          ) : (
                            <span className="text-slate-400">NÃO</span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          </div>
        </div>
      )}
    </>
  );
};
