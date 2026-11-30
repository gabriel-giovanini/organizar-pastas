import React from 'react';
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import { AuthProvider } from './context/AuthContext.js';
import { AppLayout } from './components/layout/AppLayout.js';
import { DashboardPage } from './pages/DashboardPage.js';
import { RePage } from './pages/RePage.js';
import { UploadPage } from './pages/UploadPage.js';
import { OrganizedPage } from './pages/OrganizedPage.js';
import { ReviewPage } from './pages/ReviewPage.js';
import { ReferencesPage } from './pages/ReferencesPage.js';
import { UnitsPage } from './pages/UnitsPage.js';
import { HistoryPage } from './pages/HistoryPage.js';

export const App: React.FC = () => {
  return (
    <AuthProvider>
      <BrowserRouter>
        <Routes>
          <Route element={<AppLayout />}>
            <Route path="/" element={<DashboardPage />} />
            <Route path="/processamento-re" element={<RePage />} />
            <Route path="/arquivos-referencia" element={<ReferencesPage />} />
            <Route path="/novo-processamento" element={<UploadPage />} />
            <Route path="/documentos-organizados" element={<OrganizedPage />} />
            <Route path="/revisao-manual" element={<ReviewPage />} />
            <Route path="/cadastro-unidades" element={<UnitsPage />} />
            <Route path="/historico" element={<HistoryPage />} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Route>
        </Routes>
      </BrowserRouter>
    </AuthProvider>
  );
};
