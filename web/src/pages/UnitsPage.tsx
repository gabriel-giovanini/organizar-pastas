import React, { useState, useEffect, useRef } from 'react';
import {
  Building2,
  Users,
  MapPin,
  Upload,
  Download,
  Plus,
  Search,
  Trash2,
  BookmarkCheck
} from 'lucide-react';
import { api } from '../api/client.js';
import type { Region, CR, Employee } from '../types/index.js';

export const UnitsPage: React.FC = () => {
  const [activeTab, setActiveTab] = useState<'employees' | 'crs' | 'regions' | 'overrides'>('employees');
  const [employees, setEmployees] = useState<Employee[]>([]);
  const [totalEmployees, setTotalEmployees] = useState(0);
  const [empPage, setEmpPage] = useState(1);
  const [empSearch, setEmpSearch] = useState('');
  const [regions, setRegions] = useState<Region[]>([]);
  const [crs, setCrs] = useState<CR[]>([]);
  const [overrides, setOverrides] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);

  const [isNewRegionOpen, setIsNewRegionOpen] = useState(false);
  const [newRegionName, setNewRegionName] = useState('');
  const [isNewCrOpen, setIsNewCrOpen] = useState(false);
  const [newCrCode, setNewCrCode] = useState('');
  const [newCrName, setNewCrName] = useState('');
  const [newCrRegionId, setNewCrRegionId] = useState<number | ''>('');
  const [isNewEmpOpen, setIsNewEmpOpen] = useState(false);
  const [newEmpName, setNewEmpName] = useState('');
  const [newEmpCpf, setNewEmpCpf] = useState('');
  const [newEmpCrCode, setNewEmpCrCode] = useState('');

  const spreadsheetInputRef = useRef<HTMLInputElement>(null);

  const loadData = () => {
    setLoading(true);
    api.getRegions().then(setRegions).catch(console.error);
    api.getCrs().then(setCrs).catch(console.error);
    api.getOverrides().then(setOverrides).catch(console.error);
    api.getEmployees({ q: empSearch, page: empPage, pageSize: 25 })
      .then((res) => {
        setEmployees(res.rows);
        setTotalEmployees(res.total);
      })
      .catch(console.error)
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    loadData();
  }, [empPage, empSearch, activeTab]);

  const handleCreateRegion = async () => {
    if (!newRegionName.trim()) return;
    try {
      await api.createRegion(newRegionName.trim());
      setNewRegionName('');
      setIsNewRegionOpen(false);
      loadData();
    } catch (err: any) {
      alert(`Erro: ${err.message}`);
    }
  };

  const handleCreateCr = async () => {
    if (!newCrCode.trim()) return;
    try {
      await api.createCr({
        code: newCrCode.trim(),
        name: newCrName.trim(),
        regionId: newCrRegionId ? Number(newCrRegionId) : null
      });
      setNewCrCode('');
      setNewCrName('');
      setNewCrRegionId('');
      setIsNewCrOpen(false);
      loadData();
    } catch (err: any) {
      alert(`Erro: ${err.message}`);
    }
  };

  const handleCreateEmp = async () => {
    if (!newEmpName.trim() || !newEmpCrCode) return;
    try {
      const res = await api.createEmployee({
        name: newEmpName.trim(),
        crCode: newEmpCrCode,
        cpf: newEmpCpf.trim()
      });
      alert(`Colaborador registrado. Comprovantes reclassificados: ${res.reclassified.organizados}`);
      setNewEmpName('');
      setNewEmpCpf('');
      setNewEmpCrCode('');
      setIsNewEmpOpen(false);
      loadData();
    } catch (err: any) {
      alert(`Erro: ${err.message}`);
    }
  };

  const handleSpreadsheetImport = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    if (!f) return;
    setLoading(true);
    try {
      const res = await api.importEmployeesSpreadsheet(f);
      alert(`Planilha processada: ${res.imported} registros atualizados. Reclassificados: ${res.reclassified.organizados}.`);
      loadData();
    } catch (err: any) {
      alert(`Erro na importação: ${err.message}`);
    } finally {
      setLoading(false);
      if (spreadsheetInputRef.current) spreadsheetInputRef.current.value = '';
    }
  };

  return (
    <div className="space-y-5 max-w-7xl mx-auto pb-10">
      {/* Cabeçalho */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-white p-4 rounded border border-slate-200">
        <div>
          <h1 className="text-lg font-bold text-slate-900 tracking-tight">Cadastro de Unidades e Efetivo</h1>
          <p className="text-xs text-slate-600 mt-0.5">
            Manutenção de Regionais, Centros de Resultado (CRs), tabela de colaboradores e regras de lotação.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <a
            href="/api/employees/template.csv"
            download="modelo_cadastro_funcionarios.csv"
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded text-xs font-semibold bg-white border border-slate-300 text-slate-800 hover:bg-slate-50"
          >
            <Download className="w-3.5 h-3.5 text-slate-600" />
            <span>Layout CSV</span>
          </a>

          <button
            onClick={() => spreadsheetInputRef.current?.click()}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded text-xs font-semibold bg-[#0F5C4D] text-white hover:bg-[#0B463B] transition-colors cursor-pointer"
          >
            <Upload className="w-3.5 h-3.5" />
            <span>Importar Planilha (CSV/XLSX)</span>
          </button>
          <input
            ref={spreadsheetInputRef}
            type="file"
            accept=".csv,.xlsx,.xls"
            className="hidden"
            onChange={handleSpreadsheetImport}
          />
        </div>
      </div>

      {/* Abas */}
      <div className="flex items-center gap-1.5 border-b border-slate-200 pb-2 tabular-nums">
        <button
          onClick={() => setActiveTab('employees')}
          className={`flex items-center gap-2 px-3.5 py-2 rounded text-xs font-semibold transition-colors cursor-pointer ${
            activeTab === 'employees'
              ? 'bg-[#0A0F0E] text-white'
              : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-100'
          }`}
        >
          <Users className="w-3.5 h-3.5" />
          <span>Colaboradores ({totalEmployees.toLocaleString('pt-BR')})</span>
        </button>

        <button
          onClick={() => setActiveTab('crs')}
          className={`flex items-center gap-2 px-3.5 py-2 rounded text-xs font-semibold transition-colors cursor-pointer ${
            activeTab === 'crs'
              ? 'bg-[#0A0F0E] text-white'
              : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-100'
          }`}
        >
          <Building2 className="w-3.5 h-3.5" />
          <span>Centros de Resultado ({crs.length})</span>
        </button>

        <button
          onClick={() => setActiveTab('regions')}
          className={`flex items-center gap-2 px-3.5 py-2 rounded text-xs font-semibold transition-colors cursor-pointer ${
            activeTab === 'regions'
              ? 'bg-[#0A0F0E] text-white'
              : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-100'
          }`}
        >
          <MapPin className="w-3.5 h-3.5" />
          <span>Regionais ({regions.length})</span>
        </button>

        <button
          onClick={() => setActiveTab('overrides')}
          className={`flex items-center gap-2 px-3.5 py-2 rounded text-xs font-semibold transition-colors cursor-pointer ${
            activeTab === 'overrides'
              ? 'bg-[#0A0F0E] text-white'
              : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-100'
          }`}
        >
          <BookmarkCheck className="w-3.5 h-3.5" />
          <span>Regras de Lotação Fixas ({overrides.length})</span>
        </button>
      </div>

      {/* Aba: Colaboradores */}
      {activeTab === 'employees' && (
        <div className="bg-white rounded border border-slate-200">
          <div className="p-4 border-b border-slate-200 bg-slate-50 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="relative w-full sm:w-80">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                placeholder="Pesquisar por nome, CPF ou código CR..."
                value={empSearch}
                onChange={(e) => {
                  setEmpSearch(e.target.value);
                  setEmpPage(1);
                }}
                className="w-full pl-8 pr-3 py-1.5 bg-white border border-slate-300 rounded text-xs font-medium text-slate-900"
              />
            </div>

            <button
              onClick={() => setIsNewEmpOpen(true)}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded text-xs font-semibold bg-[#0A0F0E] text-white hover:bg-slate-800 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Incluir Colaborador</span>
            </button>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/50 text-slate-600 font-semibold uppercase tracking-wider text-[11px]">
                  <th className="py-2.5 px-4">Nome Completo</th>
                  <th className="py-2.5 px-4">CPF</th>
                  <th className="py-2.5 px-4">Matrícula</th>
                  <th className="py-2.5 px-4">Centro de Resultado (CR)</th>
                  <th className="py-2.5 px-4">Regional</th>
                  <th className="py-2.5 px-4">Fonte</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {employees.map((emp) => (
                  <tr key={emp.id} className="hover:bg-slate-50">
                    <td className="py-2.5 px-4 font-semibold text-slate-900">{emp.name}</td>
                    <td className="py-2.5 px-4 font-mono text-slate-600">{emp.cpf || '—'}</td>
                    <td className="py-2.5 px-4 font-mono text-slate-500">{emp.matricula || '—'}</td>
                    <td className="py-2.5 px-4 font-mono font-semibold text-slate-900">
                      CR {emp.cr_code} {emp.cr_name ? `- ${emp.cr_name}` : ''}
                    </td>
                    <td className="py-2.5 px-4 text-slate-700">{emp.region || '—'}</td>
                    <td className="py-2.5 px-4">
                      <span className="text-xs font-medium text-slate-600">
                        {emp.source}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="px-4 py-3 border-t border-slate-200 bg-slate-50 flex items-center justify-between text-xs text-slate-600 tabular-nums">
            <span>
              Página {empPage} de {Math.max(1, Math.ceil(totalEmployees / 25))}
            </span>
            <div className="flex items-center gap-2">
              <button
                disabled={empPage <= 1}
                onClick={() => setEmpPage((p) => Math.max(1, p - 1))}
                className="px-3 py-1 rounded border border-slate-300 bg-white text-slate-800 disabled:opacity-40 cursor-pointer"
              >
                Anterior
              </button>
              <button
                disabled={empPage >= Math.ceil(totalEmployees / 25)}
                onClick={() => setEmpPage((p) => p + 1)}
                className="px-3 py-1 rounded border border-slate-300 bg-white text-slate-800 disabled:opacity-40 cursor-pointer"
              >
                Próxima
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Aba: CRs */}
      {activeTab === 'crs' && (
        <div className="bg-white rounded border border-slate-200">
          <div className="px-4 py-3 border-b border-slate-200 bg-slate-50 flex items-center justify-between">
            <h2 className="text-xs font-bold uppercase tracking-wider text-slate-800">
              Tabela de Centros de Resultado
            </h2>
            <button
              onClick={() => setIsNewCrOpen(true)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded text-xs font-semibold bg-[#0A0F0E] text-white hover:bg-slate-800 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Incluir CR</span>
            </button>
          </div>

          <div className="p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 tabular-nums">
            {crs.map((cr) => (
              <div key={cr.code} className="p-3.5 rounded bg-slate-50 border border-slate-200 space-y-1 text-xs">
                <div className="flex items-center justify-between">
                  <span className="font-mono font-bold text-slate-900 text-xs">CR {cr.code}</span>
                  <span className="text-slate-600 font-semibold text-xs">
                    {cr.employees} colab.
                  </span>
                </div>
                <div className="font-semibold text-slate-800 truncate">{cr.name || 'Sem descrição'}</div>
                <div className="text-[11px] text-slate-500 flex items-center gap-1 pt-0.5">
                  <MapPin className="w-3 h-3 text-slate-400" />
                  <span>{cr.region || 'Regional não informada'}</span>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Aba: Regiões */}
      {activeTab === 'regions' && (
        <div className="bg-white rounded border border-slate-200">
          <div className="px-4 py-3 border-b border-slate-200 bg-slate-50 flex items-center justify-between">
            <h2 className="text-xs font-bold uppercase tracking-wider text-slate-800">
              Tabela de Regionais / UFs
            </h2>
            <button
              onClick={() => setIsNewRegionOpen(true)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded text-xs font-semibold bg-[#0A0F0E] text-white hover:bg-slate-800 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Incluir Regional</span>
            </button>
          </div>

          <div className="p-4 grid grid-cols-1 sm:grid-cols-3 gap-3 tabular-nums">
            {regions.map((reg) => (
              <div key={reg.id} className="p-3.5 rounded bg-slate-50 border border-slate-200 text-xs space-y-2">
                <div className="flex items-center justify-between">
                  <span className="font-bold text-slate-900 text-sm">{reg.name}</span>
                  <span className="text-[10px] uppercase font-semibold text-slate-500">{reg.source}</span>
                </div>
                <div className="flex items-center justify-between text-slate-600 pt-2 border-t border-slate-200 text-[11px]">
                  <span>{reg.crs} CRs vinculados</span>
                  <span>{reg.employees} Colaboradores</span>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Aba: Regras de Lotação */}
      {activeTab === 'overrides' && (
        <div className="bg-white rounded border border-slate-200">
          <div className="px-4 py-3 border-b border-slate-200 bg-slate-50">
            <h2 className="text-xs font-bold uppercase tracking-wider text-slate-800">
              Regras de Lotação Homologadas Manualmente
            </h2>
          </div>

          <div className="p-4">
            {overrides.length > 0 ? (
              <div className="space-y-2">
                {overrides.map((ov) => (
                  <div
                    key={ov.id}
                    className="p-3 rounded bg-slate-50 border border-slate-200 flex items-center justify-between text-xs"
                  >
                    <div>
                      <span className="font-bold text-slate-900">{ov.name_norm}</span>
                      <span className="text-slate-500 font-mono text-[11px] ml-2">CPF: {ov.cpf || 'Não restrito'}</span>
                      <div className="text-[11px] text-slate-700 font-mono mt-0.5">
                        Alocação fixa: <strong>CR {ov.cr_code}</strong> ({ov.cr_name || ''}) — {ov.region || ''}
                      </div>
                    </div>
                    <button
                      onClick={async () => {
                        if (confirm('Remover regra de lotação fixa?')) {
                          await api.deleteOverride(ov.id);
                          loadData();
                        }
                      }}
                      className="p-1 text-slate-400 hover:text-red-700 transition-colors cursor-pointer"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                ))}
              </div>
            ) : (
              <div className="py-10 text-center text-slate-400 text-xs">
                Nenhuma regra manual persistida até o momento.
              </div>
            )}
          </div>
        </div>
      )}

      {/* Modais de Cadastro */}
      {isNewRegionOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4">
          <div className="bg-white rounded p-5 w-full max-w-sm space-y-4 shadow-xl border border-slate-300">
            <h3 className="text-xs font-bold uppercase tracking-wider text-slate-900">Incluir Regional</h3>
            <input
              type="text"
              placeholder="Ex: SÃO PAULO, RIO DE JANEIRO..."
              value={newRegionName}
              onChange={(e) => setNewRegionName(e.target.value)}
              className="w-full px-3 py-1.5 bg-white border border-slate-300 rounded text-xs uppercase font-bold"
              autoFocus
            />
            <div className="flex justify-end gap-2">
              <button
                onClick={() => setIsNewRegionOpen(false)}
                className="px-3 py-1.5 rounded text-xs font-semibold text-slate-600 hover:bg-slate-100 cursor-pointer"
              >
                Cancelar
              </button>
              <button
                onClick={handleCreateRegion}
                className="px-4 py-1.5 rounded text-xs font-semibold bg-[#0A0F0E] text-white cursor-pointer"
              >
                Confirmar
              </button>
            </div>
          </div>
        </div>
      )}

      {isNewCrOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4">
          <div className="bg-white rounded p-5 w-full max-w-md space-y-4 shadow-xl border border-slate-300">
            <h3 className="text-xs font-bold uppercase tracking-wider text-slate-900">Incluir Centro de Resultado (CR)</h3>
            <div className="space-y-3 text-xs">
              <div>
                <label className="block text-slate-700 font-semibold mb-1">Código do CR *</label>
                <input
                  type="text"
                  placeholder="Ex: 60103477"
                  value={newCrCode}
                  onChange={(e) => setNewCrCode(e.target.value)}
                  className="w-full px-3 py-1.5 bg-white border border-slate-300 rounded font-mono font-bold"
                />
              </div>
              <div>
                <label className="block text-slate-700 font-semibold mb-1">Denominação da Unidade</label>
                <input
                  type="text"
                  placeholder="Ex: MOINHO SERGIPE"
                  value={newCrName}
                  onChange={(e) => setNewCrName(e.target.value)}
                  className="w-full px-3 py-1.5 bg-white border border-slate-300 rounded font-semibold"
                />
              </div>
              <div>
                <label className="block text-slate-700 font-semibold mb-1">Regional</label>
                <select
                  value={newCrRegionId}
                  onChange={(e) => setNewCrRegionId(e.target.value ? Number(e.target.value) : '')}
                  className="w-full px-3 py-1.5 bg-white border border-slate-300 rounded"
                >
                  <option value="">Sem Regional</option>
                  {regions.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.name}
                    </option>
                  ))}
                </select>
              </div>
            </div>
            <div className="flex justify-end gap-2">
              <button
                onClick={() => setIsNewCrOpen(false)}
                className="px-3 py-1.5 rounded text-xs font-semibold text-slate-600 hover:bg-slate-100 cursor-pointer"
              >
                Cancelar
              </button>
              <button
                onClick={handleCreateCr}
                className="px-4 py-1.5 rounded text-xs font-semibold bg-[#0A0F0E] text-white cursor-pointer"
              >
                Salvar CR
              </button>
            </div>
          </div>
        </div>
      )}

      {isNewEmpOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4">
          <div className="bg-white rounded p-5 w-full max-w-md space-y-4 shadow-xl border border-slate-300">
            <h3 className="text-xs font-bold uppercase tracking-wider text-slate-900">Incluir Colaborador</h3>
            <div className="space-y-3 text-xs">
              <div>
                <label className="block text-slate-700 font-semibold mb-1">Nome Completo *</label>
                <input
                  type="text"
                  placeholder="Ex: JOÃO DA SILVA"
                  value={newEmpName}
                  onChange={(e) => setNewEmpName(e.target.value)}
                  className="w-full px-3 py-1.5 bg-white border border-slate-300 rounded font-bold uppercase"
                />
              </div>
              <div>
                <label className="block text-slate-700 font-semibold mb-1">CPF (opcional)</label>
                <input
                  type="text"
                  placeholder="000.000.000-00"
                  value={newEmpCpf}
                  onChange={(e) => setNewEmpCpf(e.target.value)}
                  className="w-full px-3 py-1.5 bg-white border border-slate-300 rounded font-mono"
                />
              </div>
              <div>
                <label className="block text-slate-700 font-semibold mb-1">Centro de Resultado (CR) *</label>
                <select
                  value={newEmpCrCode}
                  onChange={(e) => setNewEmpCrCode(e.target.value)}
                  className="w-full px-3 py-1.5 bg-white border border-slate-300 rounded font-mono"
                >
                  <option value="">Selecione o CR</option>
                  {crs.map((c) => (
                    <option key={c.code} value={c.code}>
                      CR {c.code} {c.name ? `- ${c.name}` : ''} ({c.region || ''})
                    </option>
                  ))}
                </select>
              </div>
            </div>
            <div className="flex justify-end gap-2">
              <button
                onClick={() => setIsNewEmpOpen(false)}
                className="px-3 py-1.5 rounded text-xs font-semibold text-slate-600 hover:bg-slate-100 cursor-pointer"
              >
                Cancelar
              </button>
              <button
                onClick={handleCreateEmp}
                className="px-4 py-1.5 rounded text-xs font-semibold bg-[#0A0F0E] text-white cursor-pointer"
              >
                Salvar
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
