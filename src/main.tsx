import { callPortal, clearPrivateData } from './services/portal';
import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import './styles/index.css';
import { cleanupUnnecessaryStorage } from './utils/cleanStorage';
import { pwaService } from './services/pwaService';

// Purge any unnecessary, obsolete, or temporary keys from browser localStorage
cleanupUnnecessaryStorage();
pwaService.init();

async function restoreSession() {
  const admin = localStorage.getItem('student_portal_admin_authenticated');
  const user = localStorage.getItem('student_portal_user');
  if (!admin && !user) return;
  // Fetch the first route while the server verifies the session.
  if (location.pathname === '/admin') void import('./pages/Admin/AdminPortalPage').catch(()=>{});
  if (location.pathname === '/dashboard') void import('./pages/Dashboard/DashboardPage').catch(()=>{});
  const root = document.getElementById('root');
  if (root) {
    root.setAttribute('role','status');
    const status = document.createElement('div');
    status.className = 'portal-start';
    status.textContent = 'Checking your session…';
    root.replaceChildren(status);
  }
  try {
    const session = await callPortal({action:'SESSION'});
    if (session.isAdmin !== (admin === 'true')) return clearPrivateData();
    if (session.student) localStorage.setItem('student_portal_user',JSON.stringify(session.student));
  } catch { clearPrivateData(); } finally { root?.removeAttribute('role'); }
}

void restoreSession().then(() => ReactDOM.createRoot(document.getElementById('root') as HTMLElement).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
));