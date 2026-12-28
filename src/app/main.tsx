import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';

import type { DesktopApi } from '../shared/desktop';
import { App } from './App';

import '@fontsource/inter/400.css';
import '@fontsource/inter/500.css';
import '@fontsource/inter/600.css';
import '@fontsource/gothic-a1/400.css';
import '@fontsource/gothic-a1/500.css';
import '@fontsource/gothic-a1/600.css';
import '../shared/tokens.css';

declare global {
  interface Window { desktop: DesktopApi }
}

const root = document.getElementById('root');
if (!root) throw new Error('index.html is missing #root');
createRoot(root).render(<StrictMode><App desktop={window.desktop} /></StrictMode>);
