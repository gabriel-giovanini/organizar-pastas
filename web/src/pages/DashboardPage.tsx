import React, { useEffect, useState } from 'react';
import { useNavigate, useOutletContext } from 'react-router-dom';
import {
  FolderCheck,
  AlertTriangle,
  Building,
  UploadCloud,
  FileSpreadsheet,
  ArrowRight,
  FileStack,
  CheckCircle2,
} from 'lucide-react';
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  ResponsiveContainer,
  PieChart,
  Pie,
  Cell,
} from 'recharts';
import { StatusBadge } from '../components/common/Badge.js';
import { PdfViewerModal } from '../components/common/PdfViewerModal.js';
import { api } from '../api/client.js';
import type { DashboardData } from '../types/index.js';

export const DashboardPage: React.FC = () => {
  const [data, setData] = useState<DashboardData | null>(null);
  const [loading, setLoading] = useState(true);
  const [viewingDoc, setViewingDoc] = useState<{ id: string; name: string } | null>(null);
  const outletCtx = useOutletContext<{ selectedAno?: string; selectedMes?: string } | undefined>();
  const navigate = useNavigate();

  const load = () => {
    api
      .getDashboard()
      .then(setData)
      .catch((e) => console.error(e))
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    load();
    const interval = setInterval(load, 5000);
    return () => clearInterval(interval);
  }, []);

  if (loading && !data) {
    return (
      <div className="flex items-center justify-center h-64 text-slate-500 text-sm font-medium">
        Carregando visão geral...
      </div>
    );
  }

  const k = data?.kpis || {
    reTotalPages: 0,
    rePagesProcessed: 0,
    rePagesReview: 0,
    reCrsIdentified: 0,
    reStageCompleted: false,
    total: 0,
    processed: 0,
    identified: 0,
    organized: 0,
    pending: 0,
    review: 0,
    unidentified: 0,
    duplicates: 0,
    errors: 0,
    queued: 0,
    regionsFound: 0,
    crsFound: 0,
    avgMs: null,
    batches: 0,
    mensal: 0,
    adiantamento: 0,
    ferias: 0,
    decimoTerceiro: 0,
  };

  const reStats = {
    totalPages: k.reTotalPages || 0,
    identifiedPages: (k.rePagesProcessed || 0) - (k.rePagesReview || 0),
    reviewPages: k.rePagesReview || 0,
    crsCreated: k.reCrsIdentified || 0,
  };

  const refStats = {
    files: data?.references?.files || 0,
    crs: data?.references?.crs || 0,
    employees: data?.references?.employees || 0,
  };

  const wf = {
    reCompleted: !!k.reStageCompleted,
    basesCompleted: refStats.files > 0,
    receiptsCompleted: k.total > 0 && k.processed === k.total,
  };

  const successRate = k.processed > 0 ? Math.round((k.organized / k.processed) * 100) : 0;

  // Paleta sem violeta/roxo (regra taste-skill #6: tons oceano, petróleo, esmeralda e âmbar)
  const modalityBreakdown = [
    { name: 'Mensal', value: k.mensal || 0, color: '#0369A1' },
    { name: 'Adiantamento', value: k.adiantamento || 0, color: '#0F172A' },
    { name: 'Férias', value: k.ferias || 0, color: '#059669' },
    { name: '13º Salário', value: k.decimoTerceiro || 0, color: '#D97706' },
  ];

  const pieData = [
    ...modalityBreakdown,
    { name: 'Em Revisão', value: k.pending || 0, color: '#CBD5E1' },
  ].filter((p) => p.value > 0);

  return (
    <div className="space-y-7 max-w-[1360px] mx-auto pb-12">
      {/* Cabeçalho */}
      <div className="bg-white rounded-xl border border-slate-200/90 p-6 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2.5">
            <h1 className="text-xl font-bold tracking-tight text-slate-900">
              Painel Operacional
            </h1>
            <span className="px-2.5 py-0.5 rounded-md text-xs font-semibold bg-slate-100 text-slate-700 tabular-nums">
              {outletCtx?.selectedMes || data?.competenciaMes || 'OUTUBRO'} /{' '}
              {outletCtx?.selectedAno || data?.competenciaAno || localStorage.getItem('smartdocs_competencia_ano') || '2026'}
            </span>
          </div>
          <p className="text-sm text-slate-500 mt-1">
            Resumo de planilhas, RE, bases regionais e comprovantes bancários do mês.
          </p>
        </div>

        <div className="flex items-center gap-3 shrink-0">
          <button
            onClick={() => navigate('/documentos-organizados')}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg text-xs font-semibold bg-white border border-slate-200 text-slate-700 hover:bg-slate-50 transition-colors cursor-pointer"
          >
            <FolderCheck className="w-4 h-4 text-slate-500" />
            <span>Pastas Finais</span>
          </button>
          <button
            onClick={() =>
              navigate(!wf.basesCompleted ? '/arquivos-referencia' : '/novo-processamento')
            }
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg text-xs font-semibold bg-[#0369A1] hover:bg-[#075985] text-white transition-colors cursor-pointer"
          >
            <UploadCloud className="w-4 h-4" />
            <span>{!wf.basesCompleted ? 'Arquivos-Base' : 'Comprovantes'}</span>
          </button>
        </div>
      </div>

      {/* Faixa Unificada de 4 KPIs Principais (taste-skill divided KPI strip) */}
      <div className="bg-white rounded-xl border border-slate-200/90 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-slate-200/80 tabular-nums">
        <div
          onClick={() => navigate('/arquivos-referencia')}
          className="p-6 hover:bg-slate-50/70 transition-colors cursor-pointer"
        >
          <div className="flex items-center justify-between text-[13px] font-medium text-slate-500">
            <span>Estrutura de CRs e Bases</span>
            <Building className="w-4 h-4 text-slate-400" />
          </div>
          <div className="mt-2.5 flex items-baseline gap-2.5">
            <span className="text-3xl font-bold text-slate-900 tracking-tight">
              {(data?.base.crs || 0).toLocaleString('pt-BR')}
            </span>
            <span className="text-xs font-medium text-slate-500">CRs ativos</span>
          </div>
          <div className="mt-2 text-xs text-slate-500">
            {data?.base.regions || 0} regionais · {(data?.base.employees || 0).toLocaleString('pt-BR')} funcionários nas bases
          </div>
        </div>

        <div
          onClick={() => navigate('/processamento-re')}
          className="p-6 hover:bg-slate-50/70 transition-colors cursor-pointer"
        >
          <div className="flex items-center justify-between text-[13px] font-medium text-slate-500">
            <span>Vinculação do RE</span>
            <FileStack className="w-4 h-4 text-slate-400" />
          </div>
          <div className="mt-2.5 flex items-baseline gap-2.5">
            <span className="text-3xl font-bold text-slate-900 tracking-tight">
              {reStats.crsCreated.toLocaleString('pt-BR')}
            </span>
            <span className="text-xs font-medium text-slate-500">REs vinculados</span>
          </div>
          <div className="mt-2 text-xs text-slate-500">
            {reStats.totalPages.toLocaleString('pt-BR')} páginas lidas no RE original
          </div>
        </div>

        <div
          onClick={() => navigate('/documentos-organizados')}
          className="p-6 hover:bg-slate-50/70 transition-colors cursor-pointer"
        >
          <div className="flex items-center justify-between text-[13px] font-medium text-slate-500">
            <span>Comprovantes Conciliados</span>
            <CheckCircle2 className="w-4 h-4 text-emerald-600" />
          </div>
          <div className="mt-2.5 flex items-baseline gap-2.5">
            <span className="text-3xl font-bold text-emerald-700 tracking-tight">
              {k.organized.toLocaleString('pt-BR')}
            </span>
            <span className="text-xs font-semibold text-emerald-700">
              ({successRate}% automático)
            </span>
          </div>
          <div className="mt-2 text-xs text-slate-500">
            {k.processed.toLocaleString('pt-BR')} processados de {k.total.toLocaleString('pt-BR')} recebidos
          </div>
        </div>

        <div
          onClick={() => navigate('/revisao-manual')}
          className="p-6 hover:bg-slate-50/70 transition-colors cursor-pointer"
        >
          <div className="flex items-center justify-between text-[13px] font-medium text-slate-500">
            <span>Pendências e Exceções</span>
            <AlertTriangle className={`w-4 h-4 ${k.pending > 0 ? 'text-amber-600' : 'text-slate-400'}`} />
          </div>
          <div className="mt-2.5 flex items-baseline gap-2.5">
            <span className={`text-3xl font-bold tracking-tight ${k.pending > 0 ? 'text-amber-700' : 'text-slate-900'}`}>
              {k.pending.toLocaleString('pt-BR')}
            </span>
            <span className="text-xs font-medium text-slate-500">para revisão</span>
          </div>
          <div className="mt-2 text-xs text-slate-500">
            {(k.outOfBase ?? 0).toLocaleString('pt-BR')} fora das bases · {k.duplicates.toLocaleString('pt-BR')} duplicado(s)
          </div>
        </div>
      </div>

      {/* Gráficos de Acompanhamento Operacional (2 colunas bem distribuídas) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Gráfico 1: Volume por Regional */}
        <div className="lg:col-span-7 bg-white rounded-xl border border-slate-200/90 flex flex-col">
          <div className="px-6 py-4 border-b border-slate-200/80 flex items-center justify-between">
            <div>
              <h3 className="text-sm font-semibold text-slate-900">
                Volume de Comprovantes por Regional
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Quantidade de documentos organizados em cada regional ativa
              </p>
            </div>
            <span className="text-xs font-medium text-slate-500 tabular-nums">
              {data?.byRegion?.length || 0} regionais
            </span>
          </div>

          <div className="p-6 h-72 w-full">
            {data?.byRegion && data.byRegion.length > 0 ? (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={data.byRegion} margin={{ top: 10, right: 12, left: -16, bottom: 16 }}>
                  <XAxis dataKey="region" tick={{ fontSize: 12, fill: '#475569' }} />
                  <YAxis tick={{ fontSize: 12, fill: '#475569' }} />
                  <Tooltip
                    formatter={(val: any) => [`${val} comprovantes`, 'Organizados']}
                    contentStyle={{ borderRadius: 8, fontSize: 12, borderColor: '#e2e8f0' }}
                  />
                  <Bar dataKey="docs" fill="#0F172A" radius={[6, 6, 0, 0]} maxBarSize={56} />
                </BarChart>
              </ResponsiveContainer>
            ) : (
              <div className="flex flex-col items-center justify-center h-full text-slate-400 text-sm">
                <FileSpreadsheet className="w-7 h-7 text-slate-300 mb-2" />
                <span>Envie os Arquivos-Base e os Comprovantes para visualizar o gráfico por regional.</span>
              </div>
            )}
          </div>
        </div>

        {/* Gráfico 2: Distribuição por Modalidade + Resumo das 4 Modalidades */}
        <div className="lg:col-span-5 bg-white rounded-xl border border-slate-200/90 flex flex-col justify-between">
          <div className="px-6 py-4 border-b border-slate-200/80 flex items-center justify-between">
            <div>
              <h3 className="text-sm font-semibold text-slate-900">
                Distribuição por Modalidade
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Divisão entre Mensal, Adiantamento, Férias e 13º
              </p>
            </div>
          </div>

          <div className="p-6 flex-1 flex flex-col sm:flex-row items-center gap-6">
            <div className="h-44 w-44 shrink-0 flex items-center justify-center">
              {pieData.length > 0 ? (
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie
                      data={pieData}
                      cx="50%"
                      cy="50%"
                      innerRadius={48}
                      outerRadius={72}
                      paddingAngle={3}
                      dataKey="value"
                    >
                      {pieData.map((entry, index) => (
                        <Cell key={`cell-${index}`} fill={entry.color} />
                      ))}
                    </Pie>
                    <Tooltip
                      formatter={(val: any) => [`${val} comprovantes`, 'Volume']}
                      contentStyle={{ borderRadius: 8, fontSize: 12, borderColor: '#e2e8f0' }}
                    />
                  </PieChart>
                </ResponsiveContainer>
              ) : (
                <div className="w-36 h-36 rounded-full border-8 border-slate-100 flex items-center justify-center text-xs text-slate-400 text-center px-3">
                  Sem dados
                </div>
              )}
            </div>

            <div className="flex-1 w-full space-y-3.5 tabular-nums">
              {modalityBreakdown.map((item) => {
                const pct = k.organized > 0 ? Math.round((item.value / k.organized) * 100) : 0;
                return (
                  <div key={item.name} className="space-y-1">
                    <div className="flex items-center justify-between text-xs">
                      <span className="flex items-center gap-2 font-medium text-slate-700">
                        <span
                          className="w-2.5 h-2.5 rounded-full shrink-0"
                          style={{ backgroundColor: item.color }}
                        />
                        {item.name}
                      </span>
                      <span className="font-semibold text-slate-900">
                        {item.value.toLocaleString('pt-BR')}
                        <span className="text-slate-400 font-normal ml-1">({pct}%)</span>
                      </span>
                    </div>
                    <div className="h-1.5 w-full bg-slate-100 rounded-full overflow-hidden">
                      <div
                        className="h-full rounded-full transition-all duration-300"
                        style={{ width: `${pct}%`, backgroundColor: item.color }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </div>

      {/* Tabela de Registros Recentes */}
      <div className="bg-white rounded-xl border border-slate-200/90 overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200/80 flex items-center justify-between">
          <div>
            <h3 className="text-sm font-semibold text-slate-900">
              Últimos Comprovantes Processados
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Amostra recente com nomenclatura padronizada e destino atribuído
            </p>
          </div>
          <button
            onClick={() => navigate('/documentos-organizados')}
            className="text-xs font-semibold text-[#0369A1] hover:text-slate-900 transition-colors flex items-center gap-1.5 cursor-pointer"
          >
            <span>Ver estrutura completa</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-slate-200/80 bg-slate-50/50 text-slate-500 font-medium">
                <th className="py-3.5 px-6">Arquivo Padronizado</th>
                <th className="py-3.5 px-4">Favorecido</th>
                <th className="py-3.5 px-4">Modalidade</th>
                <th className="py-3.5 px-4">Situação</th>
                <th className="py-3.5 px-4">CR de Destino</th>
                <th className="py-3.5 px-4">Regional</th>
                <th className="py-3.5 px-6 text-right">Ação</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200/70">
              {data?.recent && data.recent.length > 0 ? (
                data.recent.slice(0, 8).map((doc) => (
                  <tr key={doc.id} className="hover:bg-slate-50/80 transition-colors">
                    <td
                      className="py-3.5 px-6 font-mono text-slate-700 max-w-[240px] truncate"
                      title={doc.standardized_name || doc.original_name}
                    >
                      {doc.standardized_name || doc.original_name}
                    </td>
                    <td className="py-3.5 px-4 text-slate-900 font-semibold">{doc.favorecido || '-'}</td>
                    <td className="py-3.5 px-4">
                      {doc.modalidade ? (
                        <span className="text-slate-700 font-semibold text-xs">
                          {doc.modalidade}
                        </span>
                      ) : (
                        '-'
                      )}
                    </td>
                    <td className="py-3.5 px-4">
                      <StatusBadge status={doc.status} />
                    </td>
                    <td className="py-3.5 px-4 text-slate-800">
                      {doc.cr_code ? (
                        <span className="font-mono font-semibold text-slate-900">
                          CR.{doc.cr_code}
                        </span>
                      ) : (
                        <span className="text-slate-400">-</span>
                      )}
                    </td>
                    <td className="py-3.5 px-4 text-slate-600">{doc.region || '-'}</td>
                    <td className="py-3.5 px-6 text-right">
                      <button
                        onClick={() =>
                          setViewingDoc({ id: doc.id, name: doc.standardized_name || doc.original_name })
                        }
                        className="px-3 py-1.5 rounded-lg text-xs font-semibold text-[#0369A1] hover:bg-sky-50 transition-colors cursor-pointer"
                      >
                        Abrir PDF
                      </button>
                    </td>
                  </tr>
                ))
              ) : (
                <tr>
                  <td colSpan={7} className="py-12 text-center text-slate-400 text-sm">
                    Nenhum comprovante processado nesta competência.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      <PdfViewerModal
        docId={viewingDoc?.id || null}
        filename={viewingDoc?.name || ''}
        onClose={() => setViewingDoc(null)}
      />
    </div>
  );
};
