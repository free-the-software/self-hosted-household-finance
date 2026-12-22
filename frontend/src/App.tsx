// Copyright (C) 2026 free-the-software
// SPDX-License-Identifier: AGPL-3.0-or-later
// This file is part of Save More Money, under the GNU AGPL v3 or later: see LICENSE.
import { BrowserRouter, Routes, Route, Navigate, useLocation } from 'react-router';

// 1. Import the "Frame" we just built
import Layout from './components/Layout';
import AuthWrapper from './components/AuthWrapper';

// 2. Import your Pages/Components
// (Double check these paths match where your files actually are!)
import TransactionList from './components/TransactionList';
import BudgetView from './components/BudgetView';
import ImportReview from './components/ImportReview'; // Ensure this path is correct
import ReceiptInbox from './components/ReceiptsInbox'; // Ensure this path is correct
import Settings from './components/Settings'; // New Settings Page
import NetWorth from './components/NetWorth';
import StartPage from './components/StartPage';
import Dashboard from './components/Dashboard';
import Reports from './components/Reports';
import { TourProvider } from './components/Tour';
import tourSteps from './components/tourSteps';
import Dialogs from './components/Dialogs';


// The Net Worth page's old address, keeping anything after the ?
const ToAccounts = () => <Navigate to={`/accounts${useLocation().search}`} replace />;

function App() {
  return (
    <AuthWrapper>
    {/* The app's own confirm windows and notices, for every page */}
    <Dialogs />
    <BrowserRouter>
    <TourProvider steps={tourSteps}>
      <Routes>
        {/* The Layout component wraps all these routes. 
            It provides the Sidebar that stays visible. */}
        <Route element={<Layout />}>
            
            {/* The front door opens the first page in the user's menu */}
            <Route path="/" element={<StartPage />} />
            <Route path="/dashboard" element={<Dashboard />} />
            <Route path="/reports" element={<Reports />} />
            <Route path="/transactions" element={<TransactionList />} />
            
            {/* MAIN PAGES */}
            {/* Accounts: balances, assets and liabilities, net worth (it was called Net Worth) */}
            <Route path="/accounts" element={<NetWorth />} />
            <Route path="/budget" element={<BudgetView />} />
            {/* Yearly Performance is now the year view of Budget to Actual */}
            <Route path="/performance" element={<Navigate to="/budget?period=year" replace />} />
            {/* Its old address: links and bookmarks still work, ?account= included */}
            <Route path="/net-worth" element={<ToAccounts />} />
            {/* Recurring moved to Settings; old links and bookmarks still work */}
            <Route path="/recurring" element={<Navigate to="/settings?tab=recurring" replace />} />
            

            {/* NEW IMPORT PAGE */}
            <Route path="/import" element={<ImportReview />} />
            {/* NEW RECEIPT INBOX PAGE */}
            <Route path="/receipts" element={<ReceiptInbox />} />
            {/* OPTIONAL: Catch-all redirect (sends 404s back home) */}
            <Route path="*" element={<Navigate to="/" replace />} />
            <Route path="/settings" element={<Settings />} />

        </Route>
      </Routes>
    </TourProvider>
    </BrowserRouter>
    </AuthWrapper>
  );
}

export default App;