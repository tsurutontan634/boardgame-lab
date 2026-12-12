import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './ui/App';
import './ui/styles.css';
import './ui/table/table.css';
import './ui/table/theme.css';
import './ui/test.css';
import './ui/editor/editor.css';
import './ui/online/online.css';
import './ui/paper/paper.css';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
