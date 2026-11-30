import { useEffect, useRef, useState } from 'react';
import {
  fetchDashboard,
  parseVoiceTranscript,
  confirmTransaction,
  undoTransaction,
} from './api';
/* App.css intentionally removed — all styling via Tailwind */

const DEMO_PROMPTS = [
  'Sharma ji ko 2 kilo aata aur 1 litre doodh udhaar likh de',
  'Sunita ji ne 100 rupay jama karwaye',
  '2 packet maggi aur 6 ande cash sale',
  '10 kilo chawal stock aaya',
];

const TYPE_STYLES = {
  CASH_SALE:  'bg-emerald-100 text-emerald-800 border-emerald-200',
  UDHAAR:     'bg-amber-100   text-amber-800   border-amber-200',
  SETTLEMENT: 'bg-blue-100    text-blue-800    border-blue-200',
  RESTOCK:    'bg-purple-100  text-purple-800  border-purple-200',
};

const TYPE_LABELS = {
  CASH_SALE:  'CASH SALE',
  UDHAAR:     'UDHAAR',
  SETTLEMENT: 'SETTLEMENT',
  RESTOCK:    'RESTOCK',
};

const normalizeTxType = (type) => (type === 'SALE' ? 'CASH_SALE' : type || 'CASH_SALE');

const formatINR = (amount) => `₹${Number(amount || 0).toLocaleString('en-IN')}`;

/* ─── small reusable atoms ─────────────────────────────────────────────── */
function Card({ children, className = '' }) {
  return (
    <div className={`bg-white rounded-2xl border border-slate-200 shadow-sm ${className}`}>
      {children}
    </div>
  );
}

function SectionLabel({ children }) {
  return (
    <p className="text-[10px] font-bold uppercase tracking-widest text-slate-400 mb-2 px-0.5">
      {children}
    </p>
  );
}

export default function App() {
  const [dashboard, setDashboard] = useState(null);
  const [loading, setLoading] = useState(true);
  const [activeTab, setActiveTab] = useState('activity');

  // Voice & transcript state
  const [transcript, setTranscript] = useState('');
  const [isListening, setIsListening] = useState(false);
  const [speechLang, setSpeechLang] = useState('en-IN');
  const [parsing, setParsing] = useState(false);

  // Confirmation card state
  const [draft, setDraft] = useState(null);
  const [warnings, setWarnings] = useState([]);
  const [submitting, setSubmitting] = useState(false);
  const [undoingId, setUndoingId] = useState(null);

  // Feedback
  const [error, setError] = useState('');
  const [toast, setToast] = useState('');
  const recognitionRef = useRef(null);
  const toastTimerRef = useRef(null);

  const showToast = (msg) => {
    setToast(msg);
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    toastTimerRef.current = setTimeout(() => setToast(''), 3000);
  };

  const loadDashboard = async () => {
    try {
      const data = await fetchDashboard();
      setDashboard(data);
      setError('');
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadDashboard();
    return () => {
      recognitionRef.current?.stop();
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    };
  }, []);

  const handleParse = async (textToParse) => {
    const clean = (textToParse ?? transcript).trim();
    if (!clean) return;
    setError('');
    setParsing(true);
    try {
      const res = await parseVoiceTranscript(clean);
      setDraft({
        rawTranscript: res.transcript,
        ...res.parsed,
        type: normalizeTxType(res.parsed?.type),
      });
      setWarnings(res.warnings || []);
    } catch (err) {
      setError(err.message);
    } finally {
      setParsing(false);
    }
  };

  const toggleMic = () => {
    const SpeechRecognition =
      window.SpeechRecognition || window.webkitSpeechRecognition;

    if (!SpeechRecognition) {
      setError('Browser mic not supported here. Click the text box and dictate with Wispr Flow or type.');
      return;
    }

    if (isListening) {
      recognitionRef.current?.stop();
      setIsListening(false);
      return;
    }

    setError('');
    const recognition = new SpeechRecognition();
    recognition.lang = speechLang;
    recognition.interimResults = true;
    recognition.continuous = false;

    let finalTranscript = '';
    let latestTranscript = '';

    recognition.onstart = () => setIsListening(true);
    recognition.onresult = (event) => {
      let combined = '';
      for (let i = 0; i < event.results.length; i++) {
        combined += event.results[i][0].transcript;
        if (event.results[i].isFinal) finalTranscript = combined;
      }
      latestTranscript = combined;
      setTranscript(combined);
    };
    recognition.onerror = (event) => {
      setIsListening(false);
      if (event.error !== 'no-speech') {
        setError(`Mic error: ${event.error}. You can still type or use Wispr Flow.`);
      }
    };
    recognition.onend = () => {
      setIsListening(false);
      const spoken = (finalTranscript || latestTranscript).trim();
      if (spoken) {
        handleParse(spoken);
      }
    };

    recognitionRef.current = recognition;
    recognition.start();
  };

  const updateDraftItem = (idx, field, value) => {
    setDraft((prev) => {
      const numeric = Math.max(0, Number(value) || 0);
      const updatedItems = prev.items.map((item, i) => {
        if (i !== idx) return item;
        const next = { ...item, [field]: numeric };
        next.lineTotal = Math.round(next.qty * next.unitPrice);
        return next;
      });
      const totalAmount = updatedItems.reduce((sum, it) => sum + it.lineTotal, 0);
      return { ...prev, items: updatedItems, totalAmount };
    });
  };

  const removeDraftItem = (idx) => {
    setDraft((prev) => {
      const updatedItems = prev.items.filter((_, i) => i !== idx);
      const totalAmount = updatedItems.reduce((sum, it) => sum + it.lineTotal, 0);
      return { ...prev, items: updatedItems, totalAmount };
    });
  };

  const handleConfirm = async () => {
    if (!draft) return;

    const normalizedType = normalizeTxType(draft.type);
    const trimmedCustomer = (draft.customerName || '').trim();

    if ((normalizedType === 'UDHAAR' || normalizedType === 'SETTLEMENT') && !trimmedCustomer) {
      setError('Please enter a customer name before confirming an Udhaar or Settlement.');
      return;
    }

    const savedTotal = Math.max(0, Math.round(Number(draft.totalAmount) || 0));

    setSubmitting(true);
    setError('');
    try {
      await confirmTransaction({
        type: normalizedType,
        rawTranscript: draft.rawTranscript,
        customerId: draft.customerId,
        customerName: trimmedCustomer || null,
        items: draft.items,
        totalAmount: savedTotal,
        parserMode: draft.parserMode,
      });
      setDraft(null);
      setWarnings([]);
      setTranscript('');
      await loadDashboard();
      showToast(`${TYPE_LABELS[normalizedType] || normalizedType} saved (${formatINR(savedTotal)})`);
    } catch (err) {
      setError(err.message);
    } finally {
      setSubmitting(false);
    }
  };

  const handleUndo = async (txId) => {
    setUndoingId(txId);
    setError('');
    try {
      await undoTransaction(txId);
      await loadDashboard();
      showToast('Transaction undone & stock/balance restored');
    } catch (err) {
      setError(err.message);
    } finally {
      setUndoingId(null);
    }
  };

  /* ── Loading Screen ───────────────────────────────────────────────────── */
  if (loading) {
    return (
      <div className="min-h-screen bg-gradient-to-br from-emerald-50 to-slate-100 flex flex-col items-center justify-center gap-3">
        <div className="w-10 h-10 rounded-2xl bg-emerald-600 flex items-center justify-center shadow-lg">
          <span className="text-white text-lg font-bold">B</span>
        </div>
        <p className="text-slate-500 text-sm font-medium animate-pulse">Loading BoliKhata…</p>
      </div>
    );
  }

  const summary    = dashboard?.summary    || {};
  const shopkeeper = dashboard?.shopkeeper || {};

  /* ── Main UI ──────────────────────────────────────────────────────────── */
  return (
    <div className="min-h-screen bg-gradient-to-b from-slate-100 to-slate-200 pb-10">
      <div className="max-w-md mx-auto min-h-screen bg-slate-50 flex flex-col shadow-xl">

        {/* ── Header ──────────────────────────────────────────────────────── */}
        <header className="bg-gradient-to-br from-emerald-700 to-emerald-800 text-white px-5 pt-6 pb-5 rounded-b-3xl shadow-lg">

          {/* Brand row */}
          <div className="flex items-center justify-between mb-5">
            <div className="flex items-center gap-3">
              <div className="w-9 h-9 rounded-xl bg-white/15 backdrop-blur flex items-center justify-center ring-1 ring-white/20">
                <span className="text-base font-black">B</span>
              </div>
              <div>
                <h1 className="text-base font-extrabold tracking-tight leading-none">BoliKhata</h1>
                <p className="text-[11px] text-emerald-200 mt-0.5 leading-none">
                  {shopkeeper.shopName || 'Kirana Store'}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setSpeechLang((l) => (l === 'en-IN' ? 'hi-IN' : 'en-IN'))}
                className="text-[11px] bg-white/10 hover:bg-white/20 border border-white/20 px-3 py-1 rounded-full font-semibold transition"
              >
                {speechLang === 'en-IN' ? '🇮🇳 Hinglish' : '🇮🇳 हिन्दी'}
              </button>
            </div>
          </div>

          {/* KPI strip */}
          <div className="grid grid-cols-3 gap-2">
            {[
              { label: 'Today Sales',    value: formatINR(summary.todaySales),        accent: 'text-white'       },
              { label: 'Vasooli',        value: formatINR(summary.todayPayments),     accent: 'text-emerald-200' },
              { label: 'Pending Udhaar', value: formatINR(summary.totalPendingUdhaar), accent: 'text-amber-300'  },
            ].map(({ label, value, accent }) => (
              <div key={label} className="bg-white/10 backdrop-blur rounded-2xl p-3 ring-1 ring-white/10">
                <p className="text-[10px] text-emerald-200 font-medium leading-tight">{label}</p>
                <p className={`text-sm font-black mt-1 leading-none ${accent}`}>{value}</p>
              </div>
            ))}
          </div>
        </header>

        {/* ── Body ────────────────────────────────────────────────────────── */}
        <main className="px-4 py-5 space-y-4 flex-1">

          {/* Toast */}
          {toast && (
            <div className="flex items-center gap-2.5 bg-emerald-600 text-white text-sm px-4 py-2.5 rounded-2xl shadow font-medium">
              <span className="text-base">✓</span>
              {toast}
            </div>
          )}

          {/* Error */}
          {error && (
            <div className="flex items-start gap-2.5 bg-red-50 border border-red-200 text-red-700 text-sm px-4 py-2.5 rounded-2xl">
              <span className="mt-0.5">⚠</span>
              <span>{error}</span>
            </div>
          )}

          {/* ── Voice Input Card ─────────────────────────────────────────── */}
          <Card className="p-4 space-y-3">
            <div className="flex items-center justify-between">
              <SectionLabel>Voice / Wispr Flow</SectionLabel>
              {isListening && (
                <span className="inline-flex items-center gap-1.5 text-[11px] font-bold text-red-600 animate-pulse">
                  <span className="w-1.5 h-1.5 rounded-full bg-red-500 inline-block" />
                  Listening
                </span>
              )}
            </div>

            {/* Input + Mic */}
            <div className="flex gap-2">
              <input
                type="text"
                value={transcript}
                onChange={(e) => setTranscript(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && handleParse()}
                placeholder='e.g. "Sharma ji ko 2 kilo aata udhaar likh de"'
                className="flex-1 text-sm border border-slate-200 bg-slate-50 rounded-xl px-3.5 py-2.5 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-emerald-400 focus:bg-white transition"
              />
              <button
                type="button"
                onClick={toggleMic}
                aria-label="Toggle microphone"
                className={`w-11 rounded-xl font-bold text-white transition flex items-center justify-center shrink-0 ${
                  isListening
                    ? 'bg-red-500 hover:bg-red-600 shadow-red-200 shadow animate-pulse'
                    : 'bg-emerald-600 hover:bg-emerald-700'
                }`}
              >
                {isListening ? '■' : '🎙'}
              </button>
            </div>

            <button
              type="button"
              disabled={!transcript.trim() || parsing}
              onClick={() => handleParse()}
              className="w-full py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 active:scale-[.98] text-white text-sm font-bold disabled:opacity-35 transition"
            >
              {parsing ? (
                <span className="flex items-center justify-center gap-2">
                  <span className="w-3.5 h-3.5 rounded-full border-2 border-white/40 border-t-white animate-spin" />
                  Parsing…
                </span>
              ) : 'Parse Command ⌵'}
            </button>

            {/* Quick Demo Chips */}
            <div className="flex gap-1.5 overflow-x-auto pb-0.5 -mx-1 px-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
              {DEMO_PROMPTS.map((sample) => (
                <button
                  key={sample}
                  type="button"
                  onClick={() => { setTranscript(sample); handleParse(sample); }}
                  className="shrink-0 text-[10px] bg-slate-100 hover:bg-emerald-50 hover:border-emerald-300 hover:text-emerald-800 text-slate-600 px-2.5 py-1.5 rounded-full border border-slate-200 transition"
                >
                  {sample.length > 32 ? `${sample.slice(0, 32)}…` : sample}
                </button>
              ))}
            </div>
          </Card>

          {/* ── Confirmation Draft Card ──────────────────────────────────── */}
          {draft && (
            <Card className="p-4 space-y-3.5 border-2 border-emerald-500 shadow-md shadow-emerald-100">

              {/* Type badge + parser pill */}
              <div className="flex items-center justify-between gap-2">
                <select
                  value={normalizeTxType(draft.type)}
                  onChange={(e) => setDraft({ ...draft, type: e.target.value })}
                  className={`text-[11px] font-extrabold px-3 py-1 rounded-full border cursor-pointer ${TYPE_STYLES[normalizeTxType(draft.type)] || 'bg-slate-100 text-slate-700 border-slate-200'}`}
                >
                  <option value="CASH_SALE">CASH SALE</option>
                  <option value="UDHAAR">UDHAAR</option>
                  <option value="SETTLEMENT">SETTLEMENT</option>
                  <option value="RESTOCK">RESTOCK</option>
                </select>
                <span className="text-[10px] text-slate-400 bg-slate-100 px-2.5 py-0.5 rounded-full border border-slate-200">
                  via {draft.parserMode}
                </span>
              </div>

              {/* Raw transcript */}
              <p className="text-[11px] italic text-slate-400 leading-snug bg-slate-50 rounded-lg px-3 py-2 border border-slate-100">
                "{draft.rawTranscript}"
              </p>

              {/* Customer Field */}
              {(draft.type === 'UDHAAR' || draft.type === 'SETTLEMENT' || draft.customerName) && (
                <div>
                  <label className="text-[10px] font-bold uppercase tracking-widest text-slate-400 block mb-1.5">
                    Customer{draft.isNewCustomer && <span className="ml-1 text-blue-500 normal-case font-semibold tracking-normal">· New — will be created</span>}
                  </label>
                  <input
                    type="text"
                    value={draft.customerName || ''}
                    onChange={(e) =>
                      setDraft({
                        ...draft,
                        customerName: e.target.value,
                        customerId: null,
                        isNewCustomer: false,
                      })
                    }
                    placeholder="Enter customer name"
                    className="w-full text-sm border border-slate-200 bg-slate-50 rounded-xl px-3.5 py-2 focus:outline-none focus:ring-2 focus:ring-emerald-400 focus:bg-white transition"
                  />
                </div>
              )}

              {/* Line Items */}
              {draft.items?.length > 0 && (
                <div className="space-y-2">
                  <label className="text-[10px] font-bold uppercase tracking-widest text-slate-400 block">Items</label>
                  {draft.items.map((item, idx) => (
                    <div
                      key={`${item.name}-${idx}`}
                      className="flex items-center gap-2 bg-slate-50 border border-slate-100 rounded-xl px-3 py-2.5"
                    >
                      <div className="flex-1 min-w-0">
                        <p className="text-sm font-semibold text-slate-800 truncate">{item.name}</p>
                        <p className="text-[10px] text-slate-400">{formatINR(item.unitPrice)} / {item.unit}</p>
                      </div>
                      <input
                        type="number"
                        step="0.25"
                        min="0"
                        value={item.qty}
                        onChange={(e) => updateDraftItem(idx, 'qty', e.target.value)}
                        className="w-14 text-center border border-slate-200 rounded-lg px-1 py-1 text-xs font-semibold focus:outline-none focus:ring-2 focus:ring-emerald-400"
                      />
                      <span className="font-bold text-sm text-slate-700 w-16 text-right tabular-nums">
                        {formatINR(item.lineTotal)}
                      </span>
                      <button
                        type="button"
                        onClick={() => removeDraftItem(idx)}
                        className="w-6 h-6 flex items-center justify-center rounded-full text-slate-300 hover:bg-red-50 hover:text-red-500 transition text-xs font-black"
                      >
                        ✕
                      </button>
                    </div>
                  ))}
                </div>
              )}

              {/* Total */}
              <div className="flex items-center justify-between border-t border-slate-100 pt-3">
                <span className="text-sm font-bold text-slate-700">Total</span>
                <input
                  type="number"
                  min="0"
                  value={draft.totalAmount}
                  onChange={(e) =>
                    setDraft({ ...draft, totalAmount: Math.max(0, Number(e.target.value) || 0) })
                  }
                  className="w-32 text-right font-black text-base border border-slate-200 rounded-xl px-3 py-1.5 focus:outline-none focus:ring-2 focus:ring-emerald-400 tabular-nums"
                />
              </div>

              {/* Warnings */}
              {warnings.length > 0 && (
                <div className="bg-amber-50 border border-amber-200 rounded-xl px-3.5 py-2.5 space-y-1">
                  {warnings.map((w, i) => (
                    <p key={i} className="text-xs text-amber-800 flex items-start gap-1.5">
                      <span>⚠</span><span>{w}</span>
                    </p>
                  ))}
                </div>
              )}

              {/* Actions */}
              <div className="flex gap-2 pt-0.5">
                <button
                  type="button"
                  onClick={() => { setDraft(null); setWarnings([]); }}
                  className="flex-1 py-2.5 rounded-xl border border-slate-200 text-sm font-semibold text-slate-600 hover:bg-slate-50 transition"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={submitting}
                  onClick={handleConfirm}
                  className="flex-1 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 active:scale-[.98] text-white text-sm font-bold disabled:opacity-50 transition"
                >
                  {submitting ? (
                    <span className="flex items-center justify-center gap-2">
                      <span className="w-3.5 h-3.5 rounded-full border-2 border-white/40 border-t-white animate-spin" />
                      Saving…
                    </span>
                  ) : 'Confirm & Save ✓'}
                </button>
              </div>
            </Card>
          )}

          {/* ── Tabs ────────────────────────────────────────────────────── */}
          <nav className="grid grid-cols-3 bg-slate-200/70 p-1 rounded-2xl text-xs font-semibold gap-1">
            {[
              { id: 'activity', label: '📋 Activity', count: dashboard?.recentTransactions?.length },
              { id: 'khata',    label: '📒 Khata',    count: dashboard?.customers?.length },
              { id: 'stock',    label: '📦 Stock',    count: dashboard?.items?.length },
            ].map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`py-2 rounded-xl transition font-semibold text-[11px] ${
                  activeTab === tab.id
                    ? 'bg-white text-emerald-700 shadow-sm'
                    : 'text-slate-500 hover:text-slate-700'
                }`}
              >
                {tab.label}
                <span className="ml-1 opacity-60">({tab.count ?? 0})</span>
              </button>
            ))}
          </nav>

          {/* ── Tab: Activity ───────────────────────────────────────────── */}
          {activeTab === 'activity' && (
            <section className="space-y-2.5">
              {(dashboard?.recentTransactions || []).length === 0 && (
                <p className="text-center text-slate-400 text-sm py-8">No transactions yet.</p>
              )}
              {(dashboard?.recentTransactions || []).map((tx) => {
                const txType = normalizeTxType(tx.type);
                return (
                  <Card key={tx._id} className={`p-3.5 ${tx.isUndone ? 'opacity-50' : ''}`}>
                    <div className="flex items-start justify-between gap-3">
                      <div className="space-y-1.5 min-w-0">
                        {/* Type + name + undone badge */}
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className={`text-[10px] font-black px-2 py-0.5 rounded-full border ${TYPE_STYLES[txType] || 'bg-slate-100 border-slate-200 text-slate-700'}`}>
                            {TYPE_LABELS[txType] || txType}
                          </span>
                          {tx.customerName && (
                            <span className="text-sm font-bold text-slate-800">{tx.customerName}</span>
                          )}
                          {tx.isUndone && (
                            <span className="text-[9px] font-black bg-red-100 text-red-600 px-2 py-0.5 rounded-full border border-red-200 uppercase tracking-wide">
                              Undone
                            </span>
                          )}
                        </div>
                        {tx.rawTranscript && (
                          <p className="text-[11px] text-slate-400 italic leading-snug truncate">
                            "{tx.rawTranscript}"
                          </p>
                        )}
                        {tx.items?.length > 0 && (
                          <p className="text-xs text-slate-600 leading-snug">
                            {tx.items.map((i) => `${i.qty} ${i.unit} ${i.name}`).join(' · ')}
                          </p>
                        )}
                      </div>
                      <div className="text-right shrink-0">
                        <p className={`text-sm font-black tabular-nums ${tx.isUndone ? 'line-through text-slate-300' : 'text-slate-900'}`}>
                          {formatINR(tx.totalAmount)}
                        </p>
                        {!tx.isUndone && (
                          <button
                            type="button"
                            disabled={undoingId === tx._id}
                            onClick={() => handleUndo(tx._id)}
                            className="mt-1.5 text-[11px] font-bold text-red-500 hover:text-red-700 disabled:opacity-40 hover:underline transition"
                          >
                            {undoingId === tx._id ? '…' : 'Undo'}
                          </button>
                        )}
                      </div>
                    </div>
                  </Card>
                );
              })}
            </section>
          )}

          {/* ── Tab: Khata ──────────────────────────────────────────────── */}
          {activeTab === 'khata' && (
            <section className="space-y-2">
              {(dashboard?.customers || []).length === 0 && (
                <p className="text-center text-slate-400 text-sm py-8">No customers yet.</p>
              )}
              {(dashboard?.customers || []).map((c) => (
                <Card key={c._id} className="flex items-center justify-between p-3.5">
                  <div className="flex items-center gap-3">
                    <div className="w-9 h-9 rounded-xl bg-slate-100 flex items-center justify-center text-slate-500 font-bold text-sm shrink-0">
                      {c.name.charAt(0).toUpperCase()}
                    </div>
                    <div>
                      <p className="font-semibold text-sm text-slate-800">{c.name}</p>
                      <p className="text-[11px] text-slate-400">{c.phone || 'No phone'}</p>
                    </div>
                  </div>
                  <div className="text-right">
                    <p className={`text-sm font-black tabular-nums ${c.currentBalance > 0 ? 'text-amber-600' : 'text-emerald-600'}`}>
                      {formatINR(c.currentBalance)}
                    </p>
                    <p className={`text-[10px] font-semibold mt-0.5 ${c.currentBalance > 0 ? 'text-amber-500' : 'text-emerald-500'}`}>
                      {c.currentBalance > 0 ? 'Pending' : 'Settled ✓'}
                    </p>
                  </div>
                </Card>
              ))}
            </section>
          )}

          {/* ── Tab: Stock ──────────────────────────────────────────────── */}
          {activeTab === 'stock' && (
            <section className="space-y-2">
              {(dashboard?.items || []).length === 0 && (
                <p className="text-center text-slate-400 text-sm py-8">No items yet.</p>
              )}
              {(dashboard?.items || []).map((item) => {
                const low = item.stockQty <= 10;
                return (
                  <Card key={item._id} className="flex items-center justify-between p-3.5">
                    <div className="flex items-center gap-3 min-w-0">
                      <div className={`w-2 h-2 rounded-full shrink-0 ${low ? 'bg-red-500' : 'bg-emerald-500'}`} />
                      <div className="min-w-0">
                        <p className="font-semibold text-sm text-slate-800 truncate">{item.name}</p>
                        <p className="text-[11px] text-slate-400">{formatINR(item.price)} / {item.unit}</p>
                      </div>
                    </div>
                    <span className={`shrink-0 text-xs font-bold px-2.5 py-1 rounded-full tabular-nums ${
                      low ? 'bg-red-100 text-red-600 ring-1 ring-red-200' : 'bg-slate-100 text-slate-600'
                    }`}>
                      {item.stockQty} {item.unit}
                    </span>
                  </Card>
                );
              })}
            </section>
          )}

        </main>
      </div>
    </div>
  );
}