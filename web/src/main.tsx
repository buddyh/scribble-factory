import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';

import { App } from './App.tsx';
import { ColorApp } from './color/ColorApp.tsx';
import './styles/theme.css';
import './styles/base.css';

const container = document.getElementById('root');
if (!container) throw new Error('Missing #root element');

// /color is the tablet colouring app; everything else is the page maker.
const isColor = /^\/color(\/|$)/.test(window.location.pathname);

createRoot(container).render(<StrictMode>{isColor ? <ColorApp /> : <App />}</StrictMode>);
