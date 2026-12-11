import React, { Suspense, type ReactElement } from 'react';
import { lazyPage } from './lib/lazyPage';
import { Routes, Route, Navigate } from 'react-router-dom';
import { AuthProvider, useAuth } from './hooks/useAuth';
import { SearchProvider } from './context/SearchContext';
import { MonthProvider } from './hooks/useMonth';
import { AgentDirectiveProvider } from './context/AgentDirectiveProvider';
import { ReducedMotionProvider } from './hooks/usePrefersReducedMotion';
import { isFinancialRole, Role } from '@tingting/shared';
import Layout from './components/Layout';
import { ErrorBoundary } from './components/shared/ErrorBoundary';
import { ToastProvider } from './components/shared/Toast';

const LoginPage = lazyPage(() => import('./pages/LoginPage'));
const DashboardPage = lazyPage(() => import('./pages/DashboardPage'));
const TripListPage = lazyPage(() => import('./pages/TripListPage'));
const TripCreatePage = lazyPage(() => import('./pages/TripCreatePage'));
const TripDetailPage = lazyPage(() => import('./pages/TripDetailPage'));
const TripEditPage = lazyPage(() => import('./pages/TripEditPage'));
const ShipmentListPage = lazyPage(() => import('./pages/ShipmentListPage'));
const ShipmentDetailPage = lazyPage(() => import('./pages/ShipmentDetailPage'));
const BangKeHoachPage = lazyPage(() => import('./pages/BangKeHoachPage'));
const FinancePage = lazyPage(() => import('./pages/FinancePage'));
const DebtListPage = lazyPage(() => import('./pages/DebtListPage'));
const SoaPage = lazyPage(() => import('./pages/SoaPage'));
const DebtDetailPage = lazyPage(() => import('./pages/DebtDetailPage'));
const PenaltyPage = lazyPage(() => import('./pages/PenaltyPage'));
const ConfigPage = lazyPage(() => import('./pages/ConfigPage'));
const CustomersPage = lazyPage(() => import('./pages/CustomersPage'));
const AuditLogPage = lazyPage(() => import('./pages/AuditLogPage'));
const DriverTripsPage = lazyPage(() => import('./pages/DriverTripsPage'));
const DriverTripDetailPage = lazyPage(() => import('./pages/DriverTripDetailPage'));
const DriverEarningsPage = lazyPage(() => import('./pages/DriverEarningsPage'));
const DriverPenaltyPage = lazyPage(() => import('./pages/DriverPenaltyPage'));
const DriverTruckRatesPage = lazyPage(() => import('./pages/DriverTruckRatesPage'));
const DriverTruckExpensesPage = lazyPage(() => import('./pages/DriverTruckExpensesPage'));
const ForwarderTripsPage = lazyPage(() => import('./pages/ForwarderTripsPage'));
const ForwarderTripDetailPage = lazyPage(() => import('./pages/ForwarderTripDetailPage'));
const ForwarderAdvancesPage = lazyPage(() => import('./pages/ForwarderAdvancesPage'));
const ForwarderSettlementsPage = lazyPage(() => import('./pages/ForwarderSettlementsPage'));
const ForwarderSettlementCreatePage = lazyPage(() => import('./pages/ForwarderSettlementCreatePage'));
const SettlementPrintPage = lazyPage(() => import('./pages/SettlementPrintPage'));
const AdminAdvancesPage = lazyPage(() => import('./pages/AdminAdvancesPage'));
const AdminAdvanceSettlementsPage = lazyPage(() => import('./pages/AdminAdvanceSettlementsPage'));

const DispatchPage = lazyPage(() => import('./pages/DispatchPage'));
const ProfitPage = lazyPage(() => import('./pages/ProfitPage'));
const UsersPage = lazyPage(() => import('./pages/UsersPage'));
const FleetPage = lazyPage(() => import('./pages/FleetPage'));
const TruckTiresPage = lazyPage(() => import('./pages/TruckTiresPage'));
const TyreBoardPage = lazyPage(() => import('./pages/TyreBoardPage'));
const TrucksConfigPage = lazyPage(() => import('./pages/config/TrucksConfigPage'));
const TruckOwnersConfigPage = lazyPage(() => import('./pages/config/TruckOwnersConfigPage'));
const RoutesConfigPage = lazyPage(() => import('./pages/config/RoutesConfigPage'));
const CargoTypesConfigPage = lazyPage(() => import('./pages/config/CargoTypesConfigPage'));
const ContainerTypesConfigPage = lazyPage(() => import('./pages/config/ContainerTypesConfigPage'));
const PricingTablesConfigPage = lazyPage(() => import('./pages/config/PricingTablesConfigPage'));
const RoadAllowancesConfigPage = lazyPage(() => import('./pages/config/RoadAllowancesConfigPage'));
const PenaltyReasonsConfigPage = lazyPage(() => import('./pages/config/PenaltyReasonsConfigPage'));
const FuelConfigPage = lazyPage(() => import('./pages/config/FuelConfigPage'));
const FuelSuppliersConfigPage = lazyPage(() => import('./pages/config/FuelSuppliersConfigPage'));
const FaqEntriesConfigPage = lazyPage(() => import('./pages/config/FaqEntriesConfigPage'));
const AppSettingsConfigPage = lazyPage(() => import('./pages/config/AppSettingsConfigPage'));
const CompanyInfoConfigPage = lazyPage(() => import('./pages/config/CompanyInfoConfigPage'));
const CapTableConfigPage = lazyPage(() => import('./pages/config/CapTableConfigPage'));
const CustomersConfigPage = lazyPage(() => import('./pages/config/CustomersConfigPage'));
const TrailersConfigPage = lazyPage(() => import('./pages/config/TrailersConfigPage'));
const SalaryPeriodConfigPage = lazyPage(() => import('./pages/config/SalaryPeriodConfigPage'));
const TripExpenseConfigPage = lazyPage(() => import('./pages/config/TripExpenseConfigPage'));
const SupplierListPage = lazyPage(() => import('./pages/SupplierListPage'));
const ExpenseListPage = lazyPage(() => import('./pages/ExpenseListPage'));
const ExpenseEntryPage = lazyPage(() => import('./pages/ExpenseEntryPage'));
const PayableListPage = lazyPage(() => import('./pages/PayableListPage'));
const PayableDetailPage = lazyPage(() => import('./pages/PayableDetailPage'));
const SalaryAttendancePage = lazyPage(() => import('./pages/SalaryAttendancePage'));

const ExpenseCategoriesConfigPage = lazyPage(() => import('./pages/config/ExpenseCategoriesConfigPage'));
const ForwarderExpenseTypesConfigPage = lazyPage(() => import('./pages/config/ForwarderExpenseTypesConfigPage'));
const TirePositionsConfigPage = lazyPage(() => import('./pages/config/TirePositionsConfigPage'));
const DebitNoteTemplatesConfigPage = lazyPage(() => import('./pages/config/DebitNoteTemplatesConfigPage'));
const DebitNoteTemplateEditorPage = lazyPage(() => import('./pages/config/DebitNoteTemplateEditorPage'));
const ChatbotMonitoringPage = lazyPage(() => import('./pages/ChatbotMonitoringPage'));
const OcrRequestsPage = lazyPage(() => import('./pages/OcrRequestsPage'));

function PageLoader() {
  return (
    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 80, gap: 10, color: 'var(--fg-3)' }}>
      <div className="spin" style={{ width: 24, height: 24, border: '3px solid var(--border-2)', borderTopColor: 'var(--brand)', borderRadius: '50%', animation: 'spin 0.8s linear infinite' }} />
      <span style={{ fontSize: 14 }}>Đang tải…</span>
    </div>
  );
}

function AppRoutes() {
  const { isAuthenticated, user, loading } = useAuth();

  if (loading) return <PageLoader />;

  if (!isAuthenticated) return (
    <Suspense fallback={<PageLoader />}>
      <LoginPage />
    </Suspense>
  );

  const isDriver = user?.role === Role.DRIVER;
  const isForwarder = user?.role === Role.FORWARDER;
  const isDispatcher = user?.role === Role.DISPATCHER;
  const isAdmin = user?.role === Role.ADMIN;
  const isOfficeStaff = isFinancialRole(user?.role);
  const driverHome = '/my-trips';
  const forwarderHome = '/my-forwarder-trips';
  // Điều xe has no financial dashboard: its home is the trip plan list. /dispatch
  // still 403s on /trucks + /drivers for DISPATCHER (config-gated), so it is not
  // a safe landing page.
  const dispatcherHome = '/trips';
  const adminHome = '/dashboard';
  const defaultHome = isDriver
    ? driverHome
    : isForwarder
      ? forwarderHome
      : isDispatcher
        ? dispatcherHome
        : adminHome;
  const driverOnly = (el: ReactElement) => (isDriver ? el : <Navigate to={defaultHome} replace />);
  // Lái xe chung xe — the two extra money screens are for DRIVER accounts with
  // linked contribution rows only. A lái xe thường typing the URL lands back on
  // its own home; the APIs behind the screens are link-scoped regardless.
  const sharedDriverOnly = (el: ReactElement) => (
    isDriver ? (user?.isSharedDriver ? el : <Navigate to={driverHome} replace />) : <Navigate to={defaultHome} replace />
  );
  const forwarderOnly = (el: ReactElement) => (isForwarder ? el : <Navigate to={defaultHome} replace />);
  const managerOrAdminOnly = (el: ReactElement) => (isAdmin || user?.role === Role.MANAGER ? el : <Navigate to={defaultHome} replace />);
  // /users is the single home for everyone; accountants get scoped (driver-only) access.
  // Office / financial staff (ADMIN, MANAGER, ACCOUNTANT) — blocks DRIVER, FORWARDER, and DISPATCHER
  // from dashboard, P&L, profit, debt, pricing tables, and admin config screens.
  const officeStaffOnly = (el: ReactElement) => (isOfficeStaff ? el : <Navigate to={defaultHome} replace />);
  // Dispatch + trip planning screens: office staff + DISPATCHER (điều xe).
  const dispatchAccess = (el: ReactElement) => (isOfficeStaff || isDispatcher ? el : <Navigate to={defaultHome} replace />);
  // NEPO-61 — Lô hàng: office + Ops biển (FORWARDER) + điều xe (DISPATCHER, read).
  const shipmentAccess = (el: ReactElement) => (
    isOfficeStaff || isForwarder || isDispatcher
      ? el
      : <Navigate to={defaultHome} replace />
  );
  // Strict ADMIN-only — chatbot monitoring exposes raw turns and must never
  // be reachable by MANAGER/ACCOUNTANT. Mirrors managerOrAdminOnly's shape:
  // admit only when the role matches, else bounce to the user's home.
  const strictAdminOnly = (el: ReactElement) => (isAdmin ? el : <Navigate to={defaultHome} replace />);
  // Wrap each page in its own ErrorBoundary so a crash in one route
  // doesn't block navigation to other routes.
  const page = (el: ReactElement) => (
    <ErrorBoundary>
      <Suspense fallback={<PageLoader />}>
        {el}
      </Suspense>
    </ErrorBoundary>
  );

  return (
    <Layout>
      <Routes>
          <Route path="/" element={<Navigate to={defaultHome} replace />} />
          <Route
            path="/dashboard"
            element={officeStaffOnly(page(<DashboardPage />))}
          />
          <Route path="/dispatch" element={dispatchAccess(page(<DispatchPage />))} />
          <Route path="/fleet" element={officeStaffOnly(page(<FleetPage />))} />
          <Route path="/fleet/tyre-board" element={officeStaffOnly(page(<TyreBoardPage />))} />
          <Route path="/fleet/:id/tires" element={officeStaffOnly(page(<TruckTiresPage />))} />
<Route path="/fleet/trailers/:id/tires" element={officeStaffOnly(page(<TruckTiresPage vehicle="trailer" />))} />
          <Route path="/trips" element={dispatchAccess(page(<TripListPage />))} />
          <Route path="/trips/new" element={dispatchAccess(page(<TripCreatePage />))} />
          <Route path="/trips/:id" element={dispatchAccess(page(<TripDetailPage />))} />
          <Route path="/trips/:id/edit" element={dispatchAccess(page(<TripEditPage />))} />
          <Route path="/ledger" element={officeStaffOnly(page(<BangKeHoachPage />))} />
          <Route path="/bang-ke-hoach" element={<Navigate to="/ledger" replace />} />
          <Route path="/finance" element={officeStaffOnly(page(<FinancePage />))} />
          <Route path="/profit" element={officeStaffOnly(page(<ProfitPage />))} />
          <Route path="/debt" element={officeStaffOnly(page(<DebtListPage />))} />
          <Route path="/debt/soa" element={officeStaffOnly(page(<SoaPage />))} />
          <Route path="/debt/:id" element={officeStaffOnly(page(<DebtDetailPage />))} />
          <Route path="/debt/:id/billing/new" element={officeStaffOnly(page(<DebtDetailPage />))} />
          <Route path="/shipments" element={shipmentAccess(page(<ShipmentListPage />))} />
          <Route path="/shipments/:id" element={shipmentAccess(page(<ShipmentDetailPage />))} />
          <Route path="/penalties" element={officeStaffOnly(page(<PenaltyPage />))} />
          <Route path="/advances" element={officeStaffOnly(page(<AdminAdvancesPage />))} />
          <Route path="/admin/advance-settlements" element={officeStaffOnly(page(<AdminAdvanceSettlementsPage />))} />

          <Route path="/my-penalties" element={driverOnly(page(<DriverPenaltyPage />))} />
          <Route path="/customers" element={officeStaffOnly(page(<CustomersPage />))} />
          <Route path="/customers/:id" element={officeStaffOnly(page(<DebtDetailPage />))} />
          <Route path="/customers/:id/billing/new" element={officeStaffOnly(page(<DebtDetailPage />))} />
          <Route path="/routes" element={<Navigate to="/config/routes" replace />} />
          <Route path="/trucks" element={<Navigate to="/fleet" replace />} />
          <Route path="/drivers" element={<Navigate to="/fleet" replace />} />
          <Route path="/trailers" element={<Navigate to="/config/trailers" replace />} />
          <Route path="/config" element={officeStaffOnly(page(<ConfigPage />))} />
          <Route path="/config/trailers" element={officeStaffOnly(page(<TrailersConfigPage />))} />
          <Route path="/config/trucks" element={officeStaffOnly(page(<TrucksConfigPage />))} />
          <Route path="/config/trucks/:truckId/owners" element={officeStaffOnly(page(<TruckOwnersConfigPage />))} />
          <Route path="/config/routes" element={officeStaffOnly(page(<RoutesConfigPage />))} />
          <Route path="/config/cargo-types" element={officeStaffOnly(page(<CargoTypesConfigPage />))} />
          <Route path="/config/pricing-tables" element={officeStaffOnly(page(<PricingTablesConfigPage />))} />
          <Route path="/config/road-allowances" element={officeStaffOnly(page(<RoadAllowancesConfigPage />))} />
          <Route path="/config/penalty-reasons" element={officeStaffOnly(page(<PenaltyReasonsConfigPage />))} />
          <Route path="/config/fuel" element={officeStaffOnly(page(<FuelConfigPage />))} />
          <Route path="/config/fuel-suppliers" element={officeStaffOnly(page(<FuelSuppliersConfigPage />))} />
          <Route path="/config/llm-settings" element={strictAdminOnly(<Navigate to="/config/app-settings" replace />)} />
          <Route path="/config/faq-entries" element={strictAdminOnly(page(<FaqEntriesConfigPage />))} />
          <Route path="/config/app-settings" element={strictAdminOnly(page(<AppSettingsConfigPage />))} />
          <Route path="/config/company-info" element={officeStaffOnly(page(<CompanyInfoConfigPage />))} />
          <Route path="/config/trip-expense" element={officeStaffOnly(page(<TripExpenseConfigPage />))} />
          <Route path="/config/cap-table" element={officeStaffOnly(page(<CapTableConfigPage />))} />
          <Route path="/config/customers" element={officeStaffOnly(page(<CustomersConfigPage />))} />
          <Route path="/config/management-fees" element={<Navigate to="/config" replace />} />
          <Route path="/config/salary-periods" element={officeStaffOnly(page(<SalaryPeriodConfigPage />))} />
          <Route path="/config/expense-categories" element={officeStaffOnly(page(<ExpenseCategoriesConfigPage />))} />
          <Route path="/config/tire-positions" element={officeStaffOnly(page(<TirePositionsConfigPage />))} />
          <Route path="/config/container-types" element={managerOrAdminOnly(page(<ContainerTypesConfigPage />))} />
          <Route path="/config/seal-types" element={<Navigate to="/config" replace />} />
          <Route path="/config/ports" element={<Navigate to="/config" replace />} />
          <Route path="/config/forwarder-expense-types" element={officeStaffOnly(page(<ForwarderExpenseTypesConfigPage />))} />
          <Route path="/config/debit-note-templates" element={officeStaffOnly(page(<DebitNoteTemplatesConfigPage />))} />
          <Route path="/config/debit-note-templates/new" element={officeStaffOnly(page(<DebitNoteTemplateEditorPage />))} />
          <Route path="/config/debit-note-templates/:id" element={officeStaffOnly(page(<DebitNoteTemplateEditorPage />))} />
          <Route path="/suppliers" element={officeStaffOnly(page(<SupplierListPage />))} />
          <Route path="/suppliers/:id" element={officeStaffOnly(page(<PayableDetailPage />))} />
          <Route path="/expenses" element={officeStaffOnly(page(<ExpenseListPage />))} />
          <Route path="/expenses/new" element={officeStaffOnly(page(<ExpenseEntryPage />))} />
          <Route path="/expenses/:id/edit" element={officeStaffOnly(page(<ExpenseEntryPage />))} />
          <Route path="/payables" element={officeStaffOnly(page(<PayableListPage />))} />
          <Route path="/payables/:id" element={officeStaffOnly(page(<PayableDetailPage />))} />
          <Route path="/salary" element={officeStaffOnly(page(<SalaryAttendancePage />))} />
          <Route path="/users" element={officeStaffOnly(page(<UsersPage />))} />
          <Route path="/chatbot-monitoring" element={strictAdminOnly(page(<ChatbotMonitoringPage />))} />
          <Route path="/ocr-requests" element={strictAdminOnly(page(<OcrRequestsPage />))} />
          <Route path="/audit-logs" element={managerOrAdminOnly(page(<AuditLogPage />))} />
          <Route path="/audit-log" element={<Navigate to="/audit-logs" replace />} />
          <Route path="/admin/audit-logs" element={<Navigate to="/audit-logs" replace />} />
          <Route path="/admin/audit-log" element={<Navigate to="/audit-logs" replace />} />
          <Route path="/my-trips" element={driverOnly(page(<DriverTripsPage />))} />
          <Route path="/my-trips/:id" element={driverOnly(page(<DriverTripDetailPage />))} />
          <Route path="/my-earnings" element={driverOnly(page(<DriverEarningsPage />))} />
          <Route path="/my-truck-rates" element={sharedDriverOnly(page(<DriverTruckRatesPage />))} />
          <Route path="/my-truck-expenses" element={sharedDriverOnly(page(<DriverTruckExpensesPage />))} />
          <Route path="/my-forwarder-trips" element={forwarderOnly(page(<ForwarderTripsPage />))} />
          <Route path="/my-forwarder-trips/:id" element={forwarderOnly(page(<ForwarderTripDetailPage />))} />
          <Route path="/my-advances" element={forwarderOnly(page(<ForwarderAdvancesPage />))} />
          <Route path="/my-settlements" element={forwarderOnly(page(<ForwarderSettlementsPage />))} />
          <Route path="/my-settlements/new" element={forwarderOnly(page(<ForwarderSettlementCreatePage />))} />
          <Route path="/my-settlements/:id" element={forwarderOnly(page(<SettlementPrintPage />))} />
          <Route path="/settlements/:id" element={officeStaffOnly(page(<SettlementPrintPage />))} />
          <Route
            path="*"
            element={<Navigate to={defaultHome} replace />}
          />
        </Routes>
      </Layout>
  );
}

export default function App() {
  return (
    <ReducedMotionProvider>
      <AuthProvider>
        <ToastProvider>
          <AgentDirectiveProvider>
            <MonthProvider>
              <SearchProvider>
                {/* Last line of defence against a blank screen: the per-route
                    boundary only covers the routed page, so a render error in
                    the shell itself (Topbar, sidebar, pickers) used to unmount
                    the whole tree and leave a page with nothing to click — the
                    reported shape of kanban 101026211510. With this boundary the
                    failure renders the recoverable error UI (message + "Thử lại"
                    in the console's componentStack) instead. */}
                <ErrorBoundary>
                  <AppRoutes />
                </ErrorBoundary>
              </SearchProvider>
            </MonthProvider>
          </AgentDirectiveProvider>
        </ToastProvider>
      </AuthProvider>
    </ReducedMotionProvider>
  );
}
