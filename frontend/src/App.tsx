import { lazy, Suspense } from 'react';
import { Routes, Route, Navigate } from 'react-router-dom';
import { useAuth } from './contexts/AuthContext';
import { AppShell } from './components/layout/AppShell';
import { AuthPage } from './pages/AuthPage';

const DashboardPage = lazy(() => import('./pages/DashboardPage').then((m) => ({ default: m.DashboardPage })));
const ContactsPage = lazy(() => import('./pages/ContactsPage').then((m) => ({ default: m.ContactsPage })));
const ExcelImportPage = lazy(() => import('./pages/ExcelImportPage').then((m) => ({ default: m.ExcelImportPage })));
const TemplatesPage = lazy(() => import('./pages/TemplatesPage').then((m) => ({ default: m.TemplatesPage })));
const WhatsAppConnectionPage = lazy(() => import('./pages/WhatsAppConnectionPage').then((m) => ({ default: m.WhatsAppConnectionPage })));
const LiveInboxPage = lazy(() => import('./pages/LiveInboxPage').then((m) => ({ default: m.LiveInboxPage })));
const GoogleSheetsPage = lazy(() => import('./pages/GoogleSheetsPage').then((m) => ({ default: m.GoogleSheetsPage })));
const CalendarPage = lazy(() => import('./pages/CalendarPage').then((m) => ({ default: m.CalendarPage })));
const CampaignsPage = lazy(() => import('./pages/CampaignsPage').then((m) => ({ default: m.CampaignsPage })));
const AutomationsPage = lazy(() => import('./pages/AutomationsPage').then((m) => ({ default: m.AutomationsPage })));
const AnalyticsPage = lazy(() => import('./pages/AnalyticsPage').then((m) => ({ default: m.AnalyticsPage })));
const TeamManagementPage = lazy(() => import('./pages/TeamManagementPage').then((m) => ({ default: m.TeamManagementPage })));
const SettingsPage = lazy(() => import('./pages/SettingsPage').then((m) => ({ default: m.SettingsPage })));

function PageFallback() {
  return (
    <div className="flex h-64 items-center justify-center">
      <div className="h-7 w-7 animate-spin rounded-full border-4 border-emerald-800 border-t-transparent" />
    </div>
  );
}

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
      <Suspense fallback={<PageFallback />}>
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
      </Suspense>
    </AppShell>
  );
}
