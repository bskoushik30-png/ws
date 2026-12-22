import { Routes, Route, Navigate } from 'react-router-dom';
import { useAuth } from './contexts/AuthContext';
import { AppShell } from './components/layout/AppShell';
import { AuthPage } from './pages/AuthPage';
import { DashboardPage } from './pages/DashboardPage';
import { ContactsPage } from './pages/ContactsPage';
import { ExcelImportPage } from './pages/ExcelImportPage';
import { TemplatesPage } from './pages/TemplatesPage';
import { WhatsAppConnectionPage } from './pages/WhatsAppConnectionPage';
import { LiveInboxPage } from './pages/LiveInboxPage';
import { GoogleSheetsPage } from './pages/GoogleSheetsPage';
import { CalendarPage } from './pages/CalendarPage';
import { CampaignsPage } from './pages/CampaignsPage';
import { AutomationsPage } from './pages/AutomationsPage';
import { AnalyticsPage } from './pages/AnalyticsPage';
import { TeamManagementPage } from './pages/TeamManagementPage';
import { SettingsPage } from './pages/SettingsPage';

export default function App() {
  const { user, loading, isConfigured } = useAuth();

  if (loading) {
    return (
      <div className="flex h-screen items-center justify-center bg-[#FAF9F6] dark:bg-stone-950">
        <div className="h-8 w-8 animate-spin rounded-full border-4 border-emerald-800 border-t-transparent" />
      </div>
    );
  }

  if (isConfigured && !user) {
    return <AuthPage />;
  }

  return (
    <AppShell>
      <Routes>
        <Route path="/" element={<DashboardPage />} />
        <Route path="/inbox" element={<LiveInboxPage />} />
        <Route path="/contacts" element={<ContactsPage />} />
        <Route path="/campaigns" element={<CampaignsPage />} />
        <Route path="/templates" element={<TemplatesPage />} />
        <Route path="/automations" element={<AutomationsPage />} />
        <Route path="/excel-import" element={<ExcelImportPage />} />
        <Route path="/google-sheets" element={<GoogleSheetsPage />} />
        <Route path="/calendar" element={<CalendarPage />} />
        <Route path="/analytics" element={<AnalyticsPage />} />
        <Route path="/team" element={<TeamManagementPage />} />
        <Route path="/whatsapp" element={<WhatsAppConnectionPage />} />
        <Route path="/settings" element={<SettingsPage />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </AppShell>
  );
}
