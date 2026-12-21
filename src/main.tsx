import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import { AuthFailurePage, AuthPage, AuthSuccessPage, DashboardPage } from './auth';
import './styles.css';

function Root() {
  const path = window.location.pathname.replace(/\/+$/, '') || '/';
  if (path === '/auth') return <AuthPage />;
  if (path === '/auth/success') return <AuthSuccessPage />;
  if (path === '/auth/failure') return <AuthFailurePage />;
  if (path === '/dashboard') return <DashboardPage />;
  return <App />;
}

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <Root />
  </React.StrictMode>,
);
