import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './index.css';
import App from './App.tsx';

const params = new URLSearchParams(window.location.search);
createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App canvas={params.get('workspace') === 'canvas'} openTutorial={params.get('tutorial') === '1'}
      initialCanvasHome={params.get('view') === 'home'} />
  </StrictMode>
);
