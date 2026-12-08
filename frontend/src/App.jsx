import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Activity, ArrowDownLeft, ArrowRight, ArrowUpRight, BarChart3, Bell, BookOpen,
  Check, ChevronDown, Clock3, LayoutDashboard, LoaderCircle,
  Mic, MoreHorizontal, Pencil, Plus, ReceiptText, Search, Settings, ShoppingBag, Sparkles,
  Store, Trash2, TrendingDown, TrendingUp, Users, Wallet, X,
} from 'lucide-react';
import {
  askQuestion, createCustomer, createTransaction, deleteTransaction, getCustomers,
  getReports, getSettings, getSummary, getTransactions, interpretEntry,
  updateSettings, updateTransaction,
} from './api.js';

const kindMeta = {
  sale: { label: 'Sale', Icon: ArrowUpRight, color: 'green' },
  purchase: { label: 'Purchase', Icon: ShoppingBag, color: 'purple' },
  expense: { label: 'Expense', Icon: ReceiptText, color: 'orange' },
  credit_given: { label: 'Credit given', Icon: Clock3, color: 'yellow' },
  credit_received: { label: 'Repayment', Icon: ArrowDownLeft, color: 'blue' },
};
const languages = [
  { label: 'Hindi + Hinglish', value: 'hi-IN' },
  { label: 'Gujarati', value: 'gu-IN' },
  { label: 'English (India)', value: 'en-IN' },
];
const fmt = (paise = 0) => `₹${(paise / 100).toLocaleString('en-IN', { maximumFractionDigits: 0 })}`;
const asPaise = (rupees) => Math.round(Number(rupees) * 100);
const timeLabel = (iso) => new Date(iso).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' });
const dateLabel = (iso) => new Date(iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });

function App() {
  const [page, setPage] = useState('dashboard');
  const [entries, setEntries] = useState([]);
  const [summary, setSummary] = useState(null);
  const [customers, setCustomers] = useState([]);
  const [settings, setSettings] = useState({ display_name: 'Rajesh Sharma', shop_name: 'Sharma General Store', city: 'Ahmedabad, Gujarat', opening_cash_paise: 0, currency: 'INR' });
  const [report, setReport] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [draftText, setDraftText] = useState('');
  const [draft, setDraft] = useState(null);
  const [editingId, setEditingId] = useState(null);
  const [language, setLanguage] = useState(() => localStorage.getItem('bolibook.language') || 'hi-IN');
  const [listening, setListening] = useState(false);
  const [voiceMode, setVoiceMode] = useState('entry');
  const [saving, setSaving] = useState(false);
  const [toast, setToast] = useState('');
  const [query, setQuery] = useState('');
  const [kindFilter, setKindFilter] = useState('all');
  const [question, setQuestion] = useState('');
  const [answer, setAnswer] = useState(null);
  const [customerForm, setCustomerForm] = useState({ name: '', phone: '' });
  const [settingsForm, setSettingsForm] = useState(null);
  const recognitionRef = useRef(null);

  const refresh = useCallback(async () => {
    setError('');
    try {
      const [transactionData, summaryData, customerData, shopData] = await Promise.all([
        getTransactions(), getSummary(), getCustomers(), getSettings(),
      ]);
      setEntries(transactionData.items); setSummary(summaryData);
      setCustomers(customerData.items); setSettings(shopData);
      setSettingsForm({ ...shopData, opening_cash_rupees: shopData.opening_cash_paise / 100 });
    } catch (err) {
      setError(`Couldn't reach the BoliBook API. ${err.message}. Make sure the backend is running.`);
    } finally { setLoading(false); }
  }, []);

  useEffect(() => { refresh(); }, [refresh]);
  useEffect(() => { localStorage.setItem('bolibook.language', language); }, [language]);
  useEffect(() => { if (!toast) return undefined; const timer = setTimeout(() => setToast(''), 3200); return () => clearTimeout(timer); }, [toast]);
  useEffect(() => { if (page !== 'reports') return; getReports('week').then(setReport).catch((err) => setError(err.message)); }, [page]);

  const totals = summary?.totals || {};
  const today = new Intl.DateTimeFormat('en-IN', { weekday: 'long', day: 'numeric', month: 'short' }).format(new Date());
  const filteredEntries = entries.filter((item) => {
    const matchesQuery = `${item.title} ${item.customer || ''} ${item.description} ${item.kind}`.toLowerCase().includes(query.toLowerCase());
    return matchesQuery && (kindFilter === 'all' || item.kind === kindFilter);
  });

  function toastMessage(message) { setToast(message); }

  async function reviewEntry(text = draftText, confidence = null) {
    if (!text.trim()) return;
    try {
      const interpreted = await interpretEntry(text.trim(), language, confidence);
      setDraft({ ...interpreted, amount_rupees: interpreted.amount_paise / 100, text: text.trim() });
    } catch (err) { setError(`Couldn't interpret that entry. ${err.message}`); }
  }

  async function submitQuestion(text = question) {
    if (!text.trim()) return;
    try {
      const result = await askQuestion(text.trim(), language);
      setAnswer(result);
      if ('speechSynthesis' in window) {
        window.speechSynthesis.cancel();
        const utterance = new SpeechSynthesisUtterance(result.answer);
        utterance.lang = language;
        window.speechSynthesis.speak(utterance);
      }
    } catch (err) { setError(`Couldn't answer that yet. ${err.message}`); }
  }

  function startVoice(mode = 'entry') {
    const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SpeechRecognition) { toastMessage('Voice capture is unavailable in this browser. Type here or use Wispr Flow.'); return; }
    const recognition = new SpeechRecognition();
    recognition.lang = language; recognition.interimResults = false; recognition.maxAlternatives = 1;
    recognition.onstart = () => { setVoiceMode(mode); setListening(true); };
    recognition.onresult = (event) => {
      const text = event.results[0][0].transcript;
      const confidence = Number.isFinite(event.results[0][0].confidence) ? event.results[0][0].confidence : null;
      if (mode === 'question') { setQuestion(text); submitQuestion(text); }
      else { setDraftText(text); reviewEntry(text, confidence); }
    };
    recognition.onerror = (event) => {
      const messages = { 'not-allowed': 'Allow microphone access to use voice input.', 'no-speech': 'I did not hear speech. Move closer to the microphone and try again.', 'audio-capture': 'No microphone was found. You can type or use Wispr Flow.' };
      toastMessage(messages[event.error] || 'I could not catch that. Please repeat or type it.');
    };
    recognition.onend = () => { setListening(false); recognitionRef.current = null; };
    recognitionRef.current = recognition;
    try { recognition.start(); } catch { setListening(false); toastMessage('Voice capture could not start. Please try again.'); }
  }

  function stopVoice() { recognitionRef.current?.stop(); }

  async function saveEntry() {
    if (!draft || !Number(draft.amount_rupees) || saving) return;
    setSaving(true);
    const payload = {
      title: draft.title, description: draft.description || '', kind: draft.kind,
      amount_paise: asPaise(draft.amount_rupees), customer: draft.customer || null,
      payment_method: draft.payment_method || (draft.kind === 'credit_given' ? 'credit' : 'cash'),
      source_text: draft.source_text || draft.text,
    };
    try {
      if (editingId) await updateTransaction(editingId, payload);
      else await createTransaction(payload);
      setDraft(null); setEditingId(null); setDraftText('');
      toastMessage(editingId ? 'Entry updated.' : 'Entry saved to your books.');
      await refresh();
    } catch (err) { setError(`Couldn't save this entry. ${err.message}`); }
    finally { setSaving(false); }
  }

  function editEntry(entry) {
    setEditingId(entry.id);
    setDraft({ ...entry, amount_rupees: entry.amount_paise / 100, text: entry.source_text || entry.title, needs_confirmation: false, confidence: 1 });
  }

  async function removeEntry(id) {
    if (!window.confirm('Void this entry? It will be hidden from totals and history.')) return;
    try { await deleteTransaction(id); toastMessage('Entry voided.'); await refresh(); }
    catch (err) { setError(`Couldn't void entry. ${err.message}`); }
  }

  async function addCustomer(event) {
    event.preventDefault();
    if (!customerForm.name.trim()) return;
    try {
      await createCustomer({ name: customerForm.name, phone: customerForm.phone || null });
      setCustomerForm({ name: '', phone: '' }); toastMessage('Customer added to khata.'); await refresh();
    } catch (err) { setError(err.message); }
  }

  async function saveSettings(event) {
    event.preventDefault();
    try {
      const saved = await updateSettings({
        display_name: settingsForm.display_name, shop_name: settingsForm.shop_name,
        city: settingsForm.city, opening_cash_paise: asPaise(settingsForm.opening_cash_rupees || 0),
      });
      setSettings(saved); setSettingsForm({ ...saved, opening_cash_rupees: saved.opening_cash_paise / 100 });
      toastMessage('Shop settings saved.'); await refresh();
    } catch (err) { setError(`Couldn't save settings. ${err.message}`); }
  }

  const navItems = [
    ['dashboard', 'Dashboard', LayoutDashboard], ['voice', 'Voice assistant', Mic],
    ['transactions', 'Transactions', Activity], ['customers', 'Customers', Users],
    ['reports', 'Reports', BarChart3], ['settings', 'Settings', Settings],
  ];
  const pageLabel = navItems.find(([id]) => id === page)?.[1] || 'Dashboard';

  return <div className="app-shell">
    <aside className="sidebar">
      <button className="brand" onClick={() => setPage('dashboard')}><span className="brand-mark">ब</span><span>BoliBook</span></button>
      <button className="shop-switch" onClick={() => setPage('settings')}><span className="shop-avatar">S</span><span className="shop-copy"><strong>{settings.shop_name}</strong><small>{settings.city || 'Your shop'}</small></span><ChevronDown size={15} /></button>
      <div className="nav-label">WORKSPACE</div>
      <nav className="nav-list">{navItems.map(([id, label, Icon]) => <button key={id} className={`nav-item ${page === id ? 'active' : ''}`} onClick={() => setPage(id)}><Icon size={17} /> {label}{id === 'customers' && <span className="nav-count">{customers.length}</span>}</button>)}</nav>
      <div className="sidebar-bottom"><div className="help-card"><Sparkles size={17} /><strong>Your shop, in your words</strong><p>Keep the books up to date with a quick voice entry.</p><button onClick={() => setPage('voice')}>Open voice assistant <ArrowRight size={13} /></button></div><button className="profile" onClick={() => setPage('settings')}><span className="profile-avatar">RS</span><span><strong>{settings.display_name}</strong><small>Shop owner</small></span><MoreHorizontal size={17} /></button></div>
    </aside>
    <main className="main-content">
      <header className="topbar"><div className="breadcrumb">Workspace <span>/</span> <strong>{pageLabel}</strong></div><div className="top-actions"><span className="today-pill"><i /> {today}</span><button className="icon-button" aria-label="Notifications"><Bell size={16} /></button></div></header>
      <section className="welcome-row"><div><p className="eyebrow">{page === 'dashboard' ? 'YOUR SHOP AT A GLANCE' : 'SHARMA GENERAL STORE'}</p><h1>{page === 'dashboard' ? `Good morning, ${settings.display_name.split(' ')[0]}` : pageLabel} <span>✳</span></h1><p className="subheading">{page === 'dashboard' ? "Here's how your shop is doing today." : pageDescription(page)}</p></div>{page === 'transactions' && <label className="search-box"><Search size={14} /><input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search entries" /></label>}</section>
      {error && <div className="error-banner"><span>{error}</span><button onClick={refresh}>Retry</button></div>}
      {page === 'dashboard' && <Dashboard summary={summary} totals={totals} entries={entries.slice(0, 5)} loading={loading} onNavigate={setPage} onEdit={editEntry} onDelete={removeEntry} onVoice={() => startVoice('entry')} onStopVoice={stopVoice} onAsk={() => submitQuestion()} onSetExample={(text) => { setDraftText(text); reviewEntry(text); }} question={question} setQuestion={setQuestion} answer={answer} language={language} setLanguage={setLanguage} listening={listening} voiceMode={voiceMode} onQuestionVoice={() => startVoice('question')} draftText={draftText} setDraftText={setDraftText} onReview={reviewEntry} />}
      {page === 'voice' && <VoicePage draftText={draftText} setDraftText={setDraftText} question={question} setQuestion={setQuestion} language={language} setLanguage={setLanguage} listening={listening} voiceMode={voiceMode} startVoice={startVoice} stopVoice={stopVoice} reviewEntry={reviewEntry} submitQuestion={submitQuestion} answer={answer} />}
      {page === 'transactions' && <TransactionsPage entries={filteredEntries} loading={loading} kindFilter={kindFilter} setKindFilter={setKindFilter} onEdit={editEntry} onDelete={removeEntry} />}
      {page === 'customers' && <CustomersPage customers={customers} form={customerForm} setForm={setCustomerForm} onAdd={addCustomer} />}
      {page === 'reports' && <ReportsPage report={report} />}
      {page === 'settings' && <SettingsPage form={settingsForm} setForm={setSettingsForm} onSave={saveSettings} language={language} setLanguage={setLanguage} />}
      <footer className="footer"><span>Made for the people who keep India running <b>♥</b></span><span><Settings size={12} /> BoliBook prototype</span></footer>
    </main>
    {draft && <EntryModal draft={draft} setDraft={setDraft} editing={Boolean(editingId)} saving={saving} onClose={() => { setDraft(null); setEditingId(null); }} onSave={saveEntry} />}
    {toast && <div className="toast" role="status"><span className="toast-check"><Check size={13} /></span>{toast}</div>}
  </div>;
}

function pageDescription(page) {
  return ({ voice: 'Add an entry or ask a question using your voice.', transactions: 'Search, review, and correct your shop history.', customers: 'Keep customer udhaar and repayments organized.', reports: 'See the business totals from your saved entries.', settings: 'Set up your shop details and opening cash.' })[page];
}

function MetricCard({ label, value, note, kind, Icon }) {
  return <article className={`metric-card ${kind}`}><div className="metric-top"><span className="metric-label">{label}</span><span className="metric-icon"><Icon size={16} /></span></div><div className="metric-value">{value}</div><div className="metric-foot">{note}</div><div className="metric-graphic" aria-hidden="true"><i /><i /><i /><i /><i /><i /><i /></div></article>;
}

function Dashboard({ summary, totals, entries, loading, onNavigate, onEdit, onDelete, onVoice, onStopVoice, onAsk, onSetExample, question, setQuestion, answer, language, setLanguage, listening, voiceMode, onQuestionVoice, draftText, setDraftText, onReview }) {
  const metrics = [
    ["Today's sales", fmt(totals.sale?.amount_paise), 'Recorded sales today', 'sale', TrendingUp],
    ['Expenses', fmt(totals.expense?.amount_paise), 'Shop running costs', 'expense', TrendingDown],
    ['Cash balance', fmt(summary?.cash_balance_paise), 'Opening cash + today\'s cash flow', 'cash', Wallet],
    ['Credit outstanding', fmt(summary?.credit_outstanding_paise), 'Due from all customers', 'credit_given', Clock3],
  ];
  return <>
    <section className="metrics-grid">{metrics.map(([label, value, note, kind, Icon]) => <MetricCard key={kind} label={label} value={loading ? '…' : value} note={note} kind={kind} Icon={Icon} />)}</section>
    <section className="content-grid dashboard-grid"><TransactionsTable entries={entries} loading={loading} onEdit={onEdit} onDelete={onDelete} title="Recent entries" subtitle="Your latest shop activity." onSeeAll={() => onNavigate('transactions')} /><VoicePanel onVoice={onVoice} onStopVoice={onStopVoice} onAsk={onAsk} onQuestionVoice={onQuestionVoice} question={question} setQuestion={setQuestion} answer={answer} language={language} setLanguage={setLanguage} listening={listening} voiceMode={voiceMode} onSetExample={onSetExample} draftText={draftText} setDraftText={setDraftText} onReview={onReview} /></section>
  </>;
}

function VoicePage({ draftText, setDraftText, question, setQuestion, language, setLanguage, listening, voiceMode, startVoice, stopVoice, reviewEntry, submitQuestion, answer }) {
  return <div className="voice-page-grid"><VoicePanel onVoice={() => startVoice('entry')} onStopVoice={stopVoice} onAsk={() => submitQuestion()} onQuestionVoice={() => startVoice('question')} question={question} setQuestion={setQuestion} answer={answer} language={language} setLanguage={setLanguage} listening={listening} voiceMode={voiceMode} onSetExample={(text) => { setDraftText(text); reviewEntry(text); }} draftText={draftText} setDraftText={setDraftText} onReview={reviewEntry} /><aside className="panel voice-tips"><div className="panel-heading"><div><h2>Try a shop phrase</h2><p>Speak in the language you use with customers.</p></div><Sparkles size={17} /></div><div className="phrase-list"><button onClick={() => { setDraftText('Aaj 2500 ki sales hui'); reviewEntry('Aaj 2500 ki sales hui'); }}>“Aaj 2500 ki sales hui.”<span>Sale</span></button><button onClick={() => { setDraftText('Ramesh ko 300 rupaye ka udhaar diya'); reviewEntry('Ramesh ko 300 rupaye ka udhaar diya'); }}>“Ramesh ko 300 rupaye ka udhaar diya.”<span>Customer credit</span></button><button onClick={() => { setDraftText('Ramesh ne 100 rupaye wapas diye'); reviewEntry('Ramesh ne 100 rupaye wapas diye'); }}>“Ramesh ne 100 rupaye wapas diye.”<span>Repayment</span></button></div><p className="tip-note">The words and detected amount appear for your review before anything is saved.</p></aside></div>;
}

function VoicePanel({ onVoice, onStopVoice, onAsk, onQuestionVoice, question, setQuestion, answer, language, setLanguage, listening, voiceMode, onSetExample, draftText, setDraftText, onReview }) {
  const phrase = 'Aaj 2,000 ki sales hui';
  return <article className="panel voice-panel"><div className="voice-heading"><span className="voice-spark"><Sparkles size={16} /></span><span><h2>Talk to BoliBook</h2><p>Speak naturally. We’ll organize the entry.</p></span><span className="online-status"><i /> {listening ? 'LISTENING' : 'READY'}</span></div>
    <div className="voice-orb-wrap"><div className="orb-ring ring-one" /><div className="orb-ring ring-two" /><button className={`voice-orb ${listening ? 'listening' : ''}`} onClick={listening ? onStopVoice : onVoice} aria-label={listening ? 'Stop listening' : 'Speak a transaction'}><Mic size={21} /></button></div>
    <p className="voice-prompt">{listening ? `Listening for a ${voiceMode === 'question' ? 'question' : 'shop entry'}…` : 'Tap to speak a transaction'}</p><p className="voice-hint">TRY SAYING SOMETHING LIKE</p><button className="example-phrase" onClick={() => onSetExample(phrase)}>“{phrase}”</button>
    <form className="entry-form" onSubmit={(e) => { e.preventDefault(); onReview?.(draftText); }}><label htmlFor="entryInput">Or type / use Wispr Flow</label><div className="input-wrap"><input id="entryInput" autoComplete="off" value={draftText || ''} onChange={(e) => setDraftText?.(e.target.value)} placeholder="Describe a sale, purchase, or udhaar…" /><button type="submit" aria-label="Review entry"><ArrowRight size={16} /></button></div></form>
    <div className="language-row"><span className="language-mark">◉</span><label htmlFor="languageSelect">Listening in</label><select id="languageSelect" value={language} onChange={(e) => setLanguage(e.target.value)}>{languages.map((item) => <option value={item.value} key={item.value}>{item.label}</option>)}</select><span className="language-note">Hindi · Gujarati · English</span></div>
    <div className="question-box"><div className="question-title"><span><BookOpen size={13} /> Ask about your shop</span><button type="button" className="ask-mic" aria-label="Ask a question by voice" disabled={listening} onClick={onQuestionVoice}><Mic size={13} /></button></div><form onSubmit={(e) => { e.preventDefault(); onAsk(); }}><input value={question} onChange={(e) => setQuestion(e.target.value)} placeholder="Aaj ki total sales kitni hai?" /><button type="submit">Ask <ArrowRight size={12} /></button></form>{answer && <div className="answer-box"><span><Sparkles size={13} /></span><p>{answer.answer}</p><small>Based on your saved entries · read aloud</small></div>}</div>
  </article>;
}

function TransactionsTable({ entries, loading, onEdit, onDelete, title, subtitle, onSeeAll }) {
  return <article className="panel transactions-panel"><div className="panel-heading"><div><h2>{title}</h2><p>{subtitle}</p></div>{onSeeAll && <button className="link-button" onClick={onSeeAll}>See all <ArrowRight size={13} /></button>}</div><div className="table-wrap"><table><thead><tr><th>ENTRY</th><th>TYPE</th><th>AMOUNT</th><th>DATE</th><th /></tr></thead><tbody>{entries.map((entry) => { const meta = kindMeta[entry.kind] || kindMeta.sale; const Icon = meta.Icon; return <tr key={entry.id}><td><div className="entry-name"><span className={`entry-avatar ${meta.color}`}><Icon size={14} /></span><span><strong>{entry.title}</strong><small>{entry.customer ? `Customer · ${entry.customer}` : (entry.description || 'Shop entry')}</small></span></div></td><td><span className={`type-badge ${meta.color}`}>{meta.label}</span></td><td className={`amount ${['purchase', 'expense'].includes(entry.kind) ? 'negative' : ''}`}>{['purchase', 'expense'].includes(entry.kind) ? '−' : '+'}{fmt(entry.amount_paise)}</td><td className="time">{dateLabel(entry.created_at)} · {timeLabel(entry.created_at)}</td><td><div className="row-actions"><button title="Edit entry" aria-label={`Edit ${entry.title}`} onClick={() => onEdit(entry)}><Pencil size={13} /></button><button title="Void entry" aria-label={`Void ${entry.title}`} onClick={() => onDelete(entry.id)}><Trash2 size={13} /></button></div></td></tr>; })}</tbody></table>{loading && <div className="loading-state"><LoaderCircle className="spin" size={18} /> Loading your books…</div>}{!loading && entries.length === 0 && <div className="empty-state"><Wallet size={26} /><strong>No entries yet</strong><span>Add a transaction by voice or text.</span></div>}</div></article>;
}

function TransactionsPage({ entries, loading, kindFilter, setKindFilter, onEdit, onDelete }) {
  return <><div className="filter-row"><label>Type <select value={kindFilter} onChange={(e) => setKindFilter(e.target.value)}><option value="all">All transactions</option>{Object.entries(kindMeta).map(([value, meta]) => <option value={value} key={value}>{meta.label}</option>)}</select></label><span>{entries.length} matching entries</span></div><TransactionsTable entries={entries} loading={loading} onEdit={onEdit} onDelete={onDelete} title="Transaction history" subtitle="Select an entry to correct it or void it from the books." /></>;
}

function CustomersPage({ customers, form, setForm, onAdd }) {
  return <section className="customer-layout"><article className="panel customer-panel"><div className="panel-heading"><div><h2>Customer khata</h2><p>Balances include credit given minus repayments.</p></div><span className="customer-total">{customers.length} customers</span></div>{customers.length === 0 ? <div className="empty-state"><Users size={25} /><strong>No customers yet</strong><span>Record an udhaar entry to start a customer khata.</span></div> : <div className="customer-list">{customers.map((customer) => <div className="customer-row" key={customer.id}><span className="customer-avatar">{customer.name.slice(0, 1).toUpperCase()}</span><span className="customer-name"><strong>{customer.name}</strong><small>{customer.phone || `${customer.transaction_count} ledger entries`}</small></span><span className={`customer-balance ${customer.balance_paise < 0 ? 'paid' : ''}`}>{fmt(Math.abs(customer.balance_paise))}<small>{customer.balance_paise < 0 ? 'advance' : 'outstanding'}</small></span></div>)}</div>}</article><article className="panel add-customer-panel"><div className="panel-heading"><div><h2>Add customer</h2><p>Or let a voice udhaar entry add them.</p></div><Users size={17} /></div><form onSubmit={onAdd} className="settings-form"><label>Name<input required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="e.g. Ramesh Patel" /></label><label>Phone number <span>(optional)</span><input value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} placeholder="10 digit number" /></label><button className="primary-button" type="submit"><Plus size={15} /> Add to customers</button></form></article></section>;
}

function ReportsPage({ report }) {
  const days = report?.days || [];
  const peak = Math.max(1, ...days.flatMap((day) => [day.totals.sale.amount_paise, day.totals.expense.amount_paise]));
  return <><section className="metrics-grid report-metrics"><MetricCard label="Sales this week" value={fmt(days.reduce((sum, day) => sum + day.totals.sale.amount_paise, 0))} note="From recorded entries" kind="sale" Icon={TrendingUp} /><MetricCard label="Expenses this week" value={fmt(days.reduce((sum, day) => sum + day.totals.expense.amount_paise, 0))} note="From recorded entries" kind="expense" Icon={TrendingDown} /><MetricCard label="Purchases this week" value={fmt(days.reduce((sum, day) => sum + day.totals.purchase.amount_paise, 0))} note="Stock recorded" kind="purchase" Icon={ShoppingBag} /><MetricCard label="Credit received" value={fmt(days.reduce((sum, day) => sum + day.totals.credit_received.amount_paise, 0))} note="Customer repayments" kind="cash" Icon={Check} /></section><article className="panel chart-panel"><div className="panel-heading"><div><h2>Daily business activity</h2><p>Sales and expenses for the last seven days.</p></div><span className="chart-legend"><i /> Sales <i /> Expenses</span></div><div className="chart-bars">{days.map((day) => <div className="chart-day" key={day.date}><div className="bars"><span className="sales-bar" style={{ height: `${Math.max(2, day.totals.sale.amount_paise / peak * 100)}%` }} title={`Sales ${fmt(day.totals.sale.amount_paise)}`} /><span className="expense-bar" style={{ height: `${Math.max(2, day.totals.expense.amount_paise / peak * 100)}%` }} title={`Expenses ${fmt(day.totals.expense.amount_paise)}`} /></div><small>{new Date(`${day.date}T12:00:00`).toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric' })}</small></div>)}</div></article></>;
}

function SettingsPage({ form, setForm, onSave, language, setLanguage }) {
  if (!form) return <div className="panel loading-state"><LoaderCircle className="spin" size={18} /> Loading settings…</div>;
  return <article className="panel settings-panel"><div className="panel-heading"><div><h2>Shop profile</h2><p>These details appear on your BoliBook dashboard.</p></div><Store size={18} /></div><form className="settings-form" onSubmit={onSave}><label>Shopkeeper name<input required value={form.display_name} onChange={(e) => setForm({ ...form, display_name: e.target.value })} /></label><label>Shop name<input required value={form.shop_name} onChange={(e) => setForm({ ...form, shop_name: e.target.value })} /></label><label>City / area<input value={form.city} onChange={(e) => setForm({ ...form, city: e.target.value })} /></label><label>Opening cash for today's balance<input type="number" min="0" step="1" value={form.opening_cash_rupees} onChange={(e) => setForm({ ...form, opening_cash_rupees: e.target.value })} /></label><label>Voice language<select value={language} onChange={(e) => setLanguage(e.target.value)}>{languages.map((item) => <option value={item.value} key={item.value}>{item.label}</option>)}</select></label><div className="settings-note">Cash balance = opening cash + today's cash sales and repayments − cash purchases and expenses. Credit entries are excluded from cash flow. Currency is Indian rupees (INR).</div><button className="primary-button" type="submit">Save shop settings <Check size={15} /></button></form></article>;
}

function EntryModal({ draft, setDraft, editing, saving, onClose, onSave }) {
  const Icon = kindMeta[draft.kind]?.Icon || Sparkles;
  return <div className="modal-backdrop" role="presentation" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}><section className="review-modal" role="dialog" aria-modal="true" aria-labelledby="reviewTitle"><button className="modal-close" onClick={onClose} aria-label="Close"><X size={17} /></button><div className="modal-icon"><Sparkles size={17} /></div><p className="eyebrow">{editing ? 'EDIT SAVED ENTRY' : 'I HEARD YOU SAY'}</p><h2 id="reviewTitle">{editing ? 'Correct this entry' : 'Let’s check this entry'}</h2><p className="heard-text">“{draft.text || draft.source_text || ''}”</p>
    <div className="parsed-card"><div className="parsed-top"><span className={`entry-avatar ${kindMeta[draft.kind]?.color || 'green'}`}><Icon size={15} /></span><span>{editing ? 'Entry type' : (draft.confidence < 0.65 ? 'Please check type and amount' : kindMeta[draft.kind]?.label)}</span><strong>{Number(draft.amount_rupees) ? fmt(asPaise(draft.amount_rupees)) : 'Amount needed'}</strong></div><label className="field-label">Entry name<input value={draft.title || ''} onChange={(e) => setDraft({ ...draft, title: e.target.value })} /></label><div className="edit-fields"><label>Type<select value={draft.kind} onChange={(e) => setDraft({ ...draft, kind: e.target.value, payment_method: e.target.value === 'credit_given' ? 'credit' : 'cash' })}>{Object.entries(kindMeta).map(([value, meta]) => <option value={value} key={value}>{meta.label}</option>)}</select></label><label>Amount in ₹<input type="number" min="0.01" step="0.01" value={draft.amount_rupees || ''} onChange={(e) => setDraft({ ...draft, amount_rupees: e.target.value })} /></label></div><label className="field-label customer-edit">Customer<input value={draft.customer || ''} onChange={(e) => setDraft({ ...draft, customer: e.target.value })} placeholder="Add customer name for udhaar" /></label><label className="field-label customer-edit">Payment method<select value={draft.payment_method || 'cash'} onChange={(e) => setDraft({ ...draft, payment_method: e.target.value })}><option value="cash">Cash</option><option value="upi">UPI</option><option value="bank">Bank</option><option value="credit">Credit</option></select></label><div className="parsed-details"><span>Details</span><b>{draft.description || 'Shop transaction'}</b></div></div>
    {draft.needs_confirmation && <p className="review-note warning">{draft.clarification || 'Please check the amount and customer before saving.'}</p>}<p className="review-note">Review the type, amount, and customer. Nothing is saved until you confirm.</p><div className="modal-actions"><button className="secondary-button" onClick={onClose}>Keep editing</button><button className="primary-button" disabled={!Number(draft.amount_rupees) || saving} onClick={onSave}>{saving ? <LoaderCircle className="spin" size={15} /> : <>Confirm & save <Check size={15} /></>}</button></div>
    </section></div>;
}

export default App;
