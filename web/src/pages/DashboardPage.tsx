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
import { AnimatedNumber } from '../components/common/AnimatedNumber.js';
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

  const activeMes = outletCtx?.selectedMes || data?.competenciaMes || 'OUTUBRO';
  const activeAno =
    outletCtx?.selectedAno ||
    data?.competenciaAno ||
    localStorage.getItem('smartdocs_competencia_ano') ||
    '2026';

  const modalityBreakdown = [
    { name: 'Mensal', value: k.mensal || 0, color: '#0F5C4D' },
    { name: 'Adiantamento', value: k.adiantamento || 0, color: '#0A0F0E' },
    { name: 'Férias', value: k.ferias || 0, color: '#499789' },
    { name: '13º Salário', value: k.decimoTerceiro || 0, color: '#94A3B8' },
  ];

  const pieData = [
    ...modalityBreakdown,
    { name: 'Em Revisão', value: k.pending || 0, color: '#CBD5E1' },
  ].filter((p) => p.value > 0);

  return (
    <div className="space-y-9 max-w-[1360px] mx-auto pb-16">
      {/* Cabeçalho editorial sem caixa — hierarquia por espaço e tipografia */}
      <div className="animate-reveal flex flex-col md:flex-row md:items-end justify-between gap-6">
        <div>
          <span className="kicker block mb-2.5">Visão Operacional</span>
          <h1 className="font-display text-3xl sm:text-[34px] font-extrabold tracking-[-0.03em] leading-[1.08] text-slate-900">
            Painel de Fechamento
            <span className="block text-slate-900/45 font-bold mt-1">
              {activeMes} / {activeAno}
            </span>
          </h1>
          <p className="text-[15px] text-slate-600 mt-3 max-w-xl leading-relaxed">
            Acompanhamento de planilhas, RE, bases regionais e comprovantes bancários do mês.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3 shrink-0">
          <button
            onClick={() => navigate('/documentos-organizados')}
            className="btn-secondary px-5 py-2.5 text-xs cursor-pointer"
          >
            <FolderCheck className="w-4 h-4 text-slate-500" />
            <span>Pastas Finais</span>
          </button>
          <button
            onClick={() =>
              navigate(!wf.basesCompleted ? '/arquivos-referencia' : '/novo-processamento')
            }
            className="btn-primary-brand px-5 py-2.5 text-xs cursor-pointer"
          >
            <UploadCloud className="w-4 h-4" />
            <span>{!wf.basesCompleted ? 'Arquivos-Base' : 'Comprovantes'}</span>
            <span aria-hidden="true" className="text-sm leading-none opacity-80">›</span>
          </button>
        </div>
      </div>

      {/* Faixa Unificada de 4 KPIs Principais */}
      <div className="animate-reveal-1 surface-card overflow-hidden tabular-nums">
        <div className="brand-hairline w-full" />
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-slate-900/[0.07]">
        <div
          onClick={() => navigate('/arquivos-referencia')}
          className="p-7 hover:bg-slate-900/[0.02] transition-colors cursor-pointer"
        >
          <div className="flex items-center justify-between">
            <span className="kicker">CRs e Bases</span>
            <Building className="w-4 h-4 text-slate-400" />
          </div>
          <div className="mt-4 flex items-baseline gap-2.5">
            <span className="font-display text-[34px] font-extrabold text-slate-900 tracking-[-0.03em] leading-none">
              <AnimatedNumber value={data?.base.crs || 0} />
            </span>
            <span className="text-xs font-medium text-slate-500">CRs ativos</span>
          </div>
          <div className="mt-3 text-xs text-slate-500">
            {data?.base.regions || 0} regionais · {(data?.base.employees || 0).toLocaleString('pt-BR')} funcionários
          </div>
        </div>

        <div
          onClick={() => navigate('/processamento-re')}
          className="p-7 hover:bg-slate-900/[0.02] transition-colors cursor-pointer"
        >
          <div className="flex items-center justify-between">
            <span className="kicker">Vinculação RE</span>
            <FileStack className="w-4 h-4 text-slate-400" />
          </div>
          <div className="mt-4 flex items-baseline gap-2.5">
            <span className="font-display text-[34px] font-extrabold text-slate-900 tracking-[-0.03em] leading-none">
              <AnimatedNumber value={reStats.crsCreated} />
            </span>
            <span className="text-xs font-medium text-slate-500">REs vinculados</span>
          </div>
          <div className="mt-3 text-xs text-slate-500">
            {reStats.totalPages.toLocaleString('pt-BR')} páginas lidas no RE
          </div>
        </div>

        <div
          onClick={() => navigate('/documentos-organizados')}
          className="p-7 hover:bg-slate-900/[0.02] transition-colors cursor-pointer"
        >
          <div className="flex items-center justify-between">
            <span className="kicker">Conciliados</span>
            <CheckCircle2 className="w-4 h-4 text-emerald-700" />
          </div>
          <div className="mt-4 flex items-baseline gap-2.5">
            <span className="font-display text-[34px] font-extrabold text-emerald-700 tracking-[-0.03em] leading-none">
              <AnimatedNumber value={k.organized} />
            </span>
            <span className="text-xs font-semibold text-emerald-700">
              {successRate}% auto
            </span>
          </div>
          <div className="mt-3 text-xs text-slate-500">
            {k.processed.toLocaleString('pt-BR')} de {k.total.toLocaleString('pt-BR')} recebidos
          </div>
        </div>

        <div
          onClick={() => navigate('/revisao-manual')}
          className="p-7 hover:bg-slate-900/[0.02] transition-colors cursor-pointer"
        >
          <div className="flex items-center justify-between">
            <span className="kicker">Pendências</span>
            <AlertTriangle className={`w-4 h-4 ${k.pending > 0 ? 'text-amber-700' : 'text-slate-400'}`} />
          </div>
          <div className="mt-4 flex items-baseline gap-2.5">
            <span
              className={`font-display text-[34px] font-extrabold tracking-[-0.03em] leading-none ${
                k.pending > 0 ? 'text-amber-700' : 'text-slate-900'
              }`}
            >
              <AnimatedNumber value={k.pending} />
            </span>
            <span className="text-xs font-medium text-slate-500">para revisão</span>
          </div>
          <div className="mt-3 text-xs text-slate-500">
            {(k.outOfBase ?? 0).toLocaleString('pt-BR')} fora das bases · {k.duplicates.toLocaleString('pt-BR')} duplicado(s)
          </div>
        </div>
        </div>
      </div>

      {/* Gráficos de Acompanhamento Operacional */}
      <div className="animate-reveal-2 grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Gráfico 1: Volume por Regional */}
        <div className="lg:col-span-7 surface-card flex flex-col overflow-hidden">
          <div className="px-7 py-5 border-b border-slate-900/[0.07] flex items-center justify-between gap-4">
            <div>
              <h3 className="font-display text-[15px] font-bold text-slate-900 tracking-[-0.01em]">
                Volume de Comprovantes por Regional
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Clique em qualquer barra para abrir as pastas finais
              </p>
            </div>
            <span className="kicker tabular-nums">
              {data?.byRegion?.length || 0} regionais
            </span>
          </div>

          <div className="p-7 h-72 w-full">
            {data?.byRegion && data.byRegion.length > 0 ? (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  data={data.byRegion}
                  margin={{ top: 10, right: 12, left: -16, bottom: 16 }}
                  onClick={() => navigate('/documentos-organizados')}
                >
                  <XAxis dataKey="region" tick={{ fontSize: 12, fill: '#475569' }} axisLine={false} tickLine={false} />
                  <YAxis tick={{ fontSize: 12, fill: '#475569' }} axisLine={false} tickLine={false} />
                  <Tooltip
                    formatter={(val: any) => [`${val} comprovantes`, 'Organizados']}
                    contentStyle={{
                      backgroundColor: '#0A0F0E',
                      color: '#FFFFFF',
                      borderRadius: 14,
                      fontSize: 12,
                      borderColor: 'rgba(122,185,173,0.32)',
                      boxShadow: '0 14px 30px -10px rgba(10,15,14,0.45)',
                    }}
                    itemStyle={{ color: '#7AB9AD', fontWeight: 600 }}
                    labelStyle={{ color: '#FFFFFF', fontWeight: 700, marginBottom: 2 }}
                  />
                  <Bar
                    dataKey="docs"
                    fill="#0F5C4D"
                    radius={[10, 10, 0, 0]}
                    maxBarSize={48}
                    className="cursor-pointer"
                  />
                </BarChart>
              </ResponsiveContainer>
            ) : (
              <div className="flex flex-col items-center justify-center h-full text-slate-400 text-sm text-center px-6">
                <FileSpreadsheet className="w-7 h-7 text-slate-300 mb-2.5" />
                <span>Envie os Arquivos-Base e os Comprovantes para visualizar o gráfico por regional.</span>
              </div>
            )}
          </div>
        </div>

        {/* Gráfico 2: Distribuição por Modalidade */}
        <div className="lg:col-span-5 surface-card flex flex-col justify-between overflow-hidden">
          <div className="px-7 py-5 border-b border-slate-900/[0.07] flex items-center justify-between">
            <div>
              <h3 className="font-display text-[15px] font-bold text-slate-900 tracking-[-0.01em]">
                Distribuição por Modalidade
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Divisão entre Mensal, Adiantamento, Férias e 13º
              </p>
            </div>
          </div>

          <div className="p-7 flex-1 flex flex-col sm:flex-row items-center gap-7">
            <div className="h-44 w-44 shrink-0 flex items-center justify-center">
              {pieData.length > 0 ? (
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie
                      data={pieData}
                      cx="50%"
                      cy="50%"
                      innerRadius={50}
                      outerRadius={74}
                      paddingAngle={3}
                      dataKey="value"
                      onClick={() => navigate('/documentos-organizados')}
                      className="cursor-pointer"
                    >
                      {pieData.map((entry, index) => (
                        <Cell key={`cell-${index}`} fill={entry.color} />
                      ))}
                    </Pie>
                    <Tooltip
                      formatter={(val: any) => [`${val} comprovantes`, 'Volume']}
                      contentStyle={{
                        borderRadius: 14,
                        fontSize: 12,
                        borderColor: 'rgba(15,23,42,0.1)',
                      }}
                    />
                  </PieChart>
                </ResponsiveContainer>
              ) : (
                <div className="w-36 h-36 rounded-full border-8 border-slate-100 flex items-center justify-center text-xs text-slate-400 text-center px-3">
                  Sem dados
                </div>
              )}
            </div>

            <div className="flex-1 w-full space-y-4 tabular-nums">
              {modalityBreakdown.map((item) => {
                const pct = k.organized > 0 ? Math.round((item.value / k.organized) * 100) : 0;
                return (
                  <div key={item.name} className="space-y-1.5">
                    <div className="flex items-center justify-between text-xs">
                      <span className="flex items-center gap-2 font-medium text-slate-700">
                        <span
                          className="w-2 h-2 shrink-0"
                          style={{ backgroundColor: item.color }}
                        />
                        {item.name}
                      </span>
                      <span className="font-display font-bold text-slate-900">
                        {item.value.toLocaleString('pt-BR')}
                        <span className="text-slate-400 font-normal ml-1.5">({pct}%)</span>
                      </span>
                    </div>
                    <div className="h-1.5 w-full bg-slate-900/[0.06] rounded-full overflow-hidden">
                      <div
                        className="h-full rounded-full transition-all duration-500"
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
      <div className="animate-reveal-3 surface-card overflow-hidden">
        <div className="px-7 py-5 border-b border-slate-900/[0.07] flex items-center justify-between gap-4">
          <div>
            <h3 className="font-display text-[15px] font-bold text-slate-900 tracking-[-0.01em]">
              Últimos Comprovantes Processados
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Amostra recente com nomenclatura padronizada e destino atribuído
            </p>
          </div>
          <button
            onClick={() => navigate('/documentos-organizados')}
            className="text-xs font-display font-bold text-[#0F5C4D] hover:text-[#0A0F0E] transition-colors flex items-center gap-1.5 cursor-pointer"
          >
            <span>Ver estrutura completa</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-slate-900/[0.07] bg-slate-900/[0.02]">
                <th className="px-7">Arquivo Padronizado</th>
                <th className="px-4">Favorecido</th>
                <th className="px-4">Modalidade</th>
                <th className="px-4">Situação</th>
                <th className="px-4">CR de Destino</th>
                <th className="px-4">Regional</th>
                <th className="px-7 text-right">Ação</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-900/[0.06]">
              {data?.recent && data.recent.length > 0 ? (
                data.recent.slice(0, 8).map((doc) => (
                  <tr key={doc.id} className="hover:bg-slate-900/[0.02] transition-colors">
                    <td
                      className="px-7 font-mono text-slate-700 max-w-[240px] truncate"
                      title={doc.standardized_name || doc.original_name}
                    >
                      {doc.standardized_name || doc.original_name}
                    </td>
                    <td className="px-4 text-slate-900 font-semibold">{doc.favorecido || '-'}</td>
                    <td className="px-4">
                      {doc.modalidade ? (
                        <span className="text-slate-700 font-semibold text-xs">
                          {doc.modalidade}
                        </span>
                      ) : (
                        '-'
                      )}
                    </td>
                    <td className="px-4">
                      <StatusBadge status={doc.status} />
                    </td>
                    <td className="px-4 text-slate-800">
                      {doc.cr_code ? (
                        <span className="font-mono font-semibold text-slate-900">
                          CR.{doc.cr_code}
                        </span>
                      ) : (
                        <span className="text-slate-400">-</span>
                      )}
                    </td>
                    <td className="px-4 text-slate-600">{doc.region || '-'}</td>
                    <td className="px-7 text-right">
                      <button
                        onClick={() =>
                          setViewingDoc({ id: doc.id, name: doc.standardized_name || doc.original_name })
                        }
                        className="px-3.5 py-1.5 rounded-full text-xs font-semibold text-[#0F5C4D] hover:bg-[#EEF7F5] transition-colors cursor-pointer"
                      >
                        Abrir PDF
                      </button>
                    </td>
                  </tr>
                ))
              ) : (
                <tr>
                  <td colSpan={7} className="py-14 text-center text-slate-400 text-sm">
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
