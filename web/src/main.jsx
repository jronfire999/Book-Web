import { createRoot } from 'react-dom/client';
import './app.css'; import './reader/reader.css'; import './admin/admin.css';
import App from './App.jsx';
import { init, getState, applyTheme } from './store.js';
import { initPwa, captureInstallEvents } from './pwa.js';
import { initDownloads } from './downloads.js';

applyTheme();
captureInstallEvents();
createRoot(document.getElementById('root')).render(<App />);
init().then(() => { initPwa(getState().config?.offline?.pwaEnabled !== false); }).catch(() => initPwa(true));
initDownloads().catch(() => {});
