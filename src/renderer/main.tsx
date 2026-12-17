import React from 'react';
import { createRoot } from 'react-dom/client';
import { App } from '@renderer/App';
import '@renderer/index.css';

const rootEl = document.getElementById('root');
if (rootEl) {
  createRoot(rootEl).render(<App />);
}
