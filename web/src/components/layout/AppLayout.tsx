import React, { useState, useEffect } from 'react';
import { Outlet, useLocation } from 'react-router-dom';
import { Navbar } from './Navbar.js';
import { Sidebar } from './Sidebar.js';
import { ExportModal } from '../export/ExportModal.js';
import { api } from '../../api/client.js';
import type { DashboardData, BatchItem } from '../../types/index.js';

export const AppLayout: React.FC = () => {
  const [isExportOpen, setIsExportOpen] = useState(false);
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);
  const [dashboard, setDashboard] = useState<DashboardData | null>(null);
  const [batches, setBatches] = useState<BatchItem[]>([]);
  const [selectedMes, setSelectedMes] = useState<string>(
    () => localStorage.getItem('smartdocs_competencia_mes') || '',
  );
  const [selectedAno, setSelectedAno] = useState<string>(
    () => localStorage.getItem('smartdocs_competencia_ano') || String(new Date().getFullYear()),
  );
  const location = useLocation();

  const loadStats = () => {
    api
      .getDashboard()
      .then((res) => {
        setDashboard(res);
        if (res.competenciaConfigured !== undefined) {
          setSelectedMes(res.competenciaConfigured || '');
        }
        if (res.competenciaAno) {
          setSelectedAno(res.competenciaAno);
          localStorage.setItem('smartdocs_competencia_ano', res.competenciaAno);
        }
      })
      .catch(() => {});
    api.getBatches().then(setBatches).catch(() => {});
  };

  useEffect(() => {
    loadStats();
    const timer = setInterval(loadStats, 8000);
    return () => clearInterval(timer);
  }, [location.pathname]);

  const handleChangeCompetencia = async (mes: string, ano?: string) => {
    const nextAno = ano || selectedAno;
    setSelectedMes(mes);
    setSelectedAno(nextAno);
    localStorage.setItem('smartdocs_competencia_mes', mes);
    localStorage.setItem('smartdocs_competencia_ano', nextAno);
    try {
      await api.setCompetencia(mes, nextAno);
      loadStats();
    } catch (e: any) {
      console.error('Erro ao definir competência:', e);
    }
  };

  const handleResetWorkspace = async () => {
    if (
      !confirm(
        'Deseja limpar todos os arquivos desta competência (Planilhas, RE, Arquivos-Base, CRs e Comprovantes) para iniciar um novo mês do zero?',
      )
    ) {
      return;
    }
    try {
      await api.resetWorkspace(false);
      loadStats();
      window.location.href = '/';
    } catch (e: any) {
      alert(`Erro ao limpar competência: ${e.message}`);
    }
  };

  const pendingTotal = (dashboard?.kpis.pending ?? 0) + (dashboard?.kpis.rePagesReview ?? 0);

  return (
    <div className="flex h-screen w-screen overflow-hidden bg-[#F5F6F4] text-[#0A0F0E]">
      <Sidebar
        pendingReviewCount={pendingTotal}
        reStageCompleted={Boolean(dashboard?.kpis.reStageCompleted)}
        basesCompleted={Boolean((dashboard?.references?.files ?? 0) > 0)}
        mobileOpen={isMobileMenuOpen}
        onCloseMobile={() => setIsMobileMenuOpen(false)}
      />

      <div className="flex-1 flex flex-col min-w-0 h-full overflow-hidden">
        <Navbar
          onOpenExport={() => setIsExportOpen(true)}
          competenciaMes={selectedMes}
          competenciaAno={selectedAno}
          onChangeCompetencia={handleChangeCompetencia}
          onResetWorkspace={handleResetWorkspace}
          onOpenMobileMenu={() => setIsMobileMenuOpen(true)}
          referenceStats={dashboard?.references}
        />

        <main className="flex-1 overflow-y-auto px-5 py-7 md:px-10 md:py-10 bg-[#F5F6F4]">
          <Outlet
            context={{
              refreshStats: loadStats,
              dashboard,
              selectedAno,
              selectedMes,
              openExportModal: () => setIsExportOpen(true),
            }}
          />
        </main>
      </div>

      <ExportModal
        isOpen={isExportOpen}
        onClose={() => setIsExportOpen(false)}
        batches={batches}
        competenciaAno={selectedAno}
        onCompetenciaChanged={(mes, ano) => handleChangeCompetencia(mes, ano)}
      />
    </div>
  );
};
