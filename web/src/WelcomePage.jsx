import { useState } from 'react';
import { setState } from './store.js';
import { usePwa, pwaStatus, install } from './pwa.js';
import './welcome.css';

function ShelfMark() {
  return <svg viewBox="0 0 72 72" aria-hidden="true"><rect x="7" y="8" width="58" height="56" rx="13" fill="#28170f" stroke="#b8792a" strokeWidth="2"/><path d="M18 51V23h8v28M30 51V17h9v34M42 51V26h8v25M54 51l4-27 7 1-4 26" fill="#e7a33e"/><path d="M16 55h48" stroke="#a96b25" strokeWidth="3" strokeLinecap="round"/></svg>;
}

export default function WelcomePage() {
  const [term, setTerm] = useState('');
  const pwa = usePwa();
  const status = pwaStatus(pwa);
  const onDownload = async () => {
    if (status === 'available') await install();
    else setState({ installOpen: true });
  };
  const onSearch = (e) => { e.preventDefault(); setState({ searchOpen: true, searchQuery: term }); };
  return <main className="welcome-page">
    <div className="welcome-orbit welcome-orbit-a" aria-hidden="true" />
    <div className="welcome-orbit welcome-orbit-b" aria-hidden="true" />
    <div className="welcome-inner">
      <header className="welcome-brand">
        <h1>MUKTOPATA</h1>
        <p>Muktopata Official — Historical Books, Bengali<br className="welcome-break" /> Literature &amp; eBook Library</p>
      </header>
      <section className="welcome-app-card" aria-labelledby="welcome-app-title">
        <div className="welcome-app-top">
          <div className="welcome-app-icon"><ShelfMark /></div>
          <div className="welcome-app-copy">
            <div className="welcome-eyebrow"><span>✦</span> NOW AVAILABLE</div>
            <h2 id="welcome-app-title">Muktopata App</h2>
            <span className="welcome-free">100% FREE</span>
            <p className="welcome-bengali">আপনার প্রিয় মুক্তপাতা, এবার অ্যাপে</p>
            <div className="welcome-devices"><span>Android Phone</span><i>•</i><span>Tablet</span><i>•</i><span>Android TV</span></div>
          </div>
        </div>
        <div className="welcome-download-area">
          <button type="button" className="welcome-download" onClick={onDownload}><span aria-hidden="true">⇩</span> Download App</button>
          <p>ডাউনলোড করতে বাটনে চাপ দিন</p>
        </div>
      </section>
      <div className="welcome-official"><span>✓</span><strong>Official &amp; Always Active Link:</strong> muktopata.vercel.app</div>
      <form className="welcome-search" onSubmit={onSearch}>
        <svg className="welcome-book" viewBox="0 0 32 32" aria-hidden="true"><path d="M4 6.5c4.8-.9 8.8.1 12 3v17c-3.2-2.9-7.2-3.9-12-3V6.5Z"/><path d="M28 6.5c-4.8-.9-8.8.1-12 3v17c3.2-2.9 7.2-3.9 12-3V6.5Z"/></svg>
        <input aria-label="বইয়ের বাংলা বা English নাম লিখুন" value={term} onChange={(e) => setTerm(e.target.value)} placeholder="বইয়ের বাংলা বা English নাম লিখুন" />
        <button type="submit" aria-label="Search books"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="10.8" cy="10.8" r="6.4"/><path d="m15.6 15.6 4.2 4.2"/></svg></button>
      </form>
      <a className="welcome-visit" href="/library" target="_blank" rel="noopener noreferrer"><span aria-hidden="true">▶</span> Visit Muktopata <b aria-hidden="true">↗</b></a>
      <footer className="welcome-footer">A world of books, one tap away.</footer>
    </div>
  </main>;
}
