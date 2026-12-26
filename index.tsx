/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
*/

import React from 'react';
import ReactDOM from 'react-dom/client';
import './index.css';
import App from './App';

const rootElement = document.getElementById('root');
if (!rootElement) {
  throw new Error("Could not find root element to mount to");
}

const root = ReactDOM.createRoot(rootElement);
root.render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);

if (import.meta.env.PROD) {
  navigator.serviceWorker?.register('/sw.js').catch(() => {});
  // After a new release, an open page may ask for a game file that no longer exists: reload once.
  window.addEventListener('vite:preloadError', () => {
    if (Date.now() - Number(sessionStorage.getItem('sysol-reloaded')) < 60_000) return;
    sessionStorage.setItem('sysol-reloaded', String(Date.now()));
    window.location.reload();
  });
}
