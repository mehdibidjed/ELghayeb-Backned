import React, { useEffect, useRef, useState } from 'react';
import { api } from '../api/client';

const SUGGESTIONS = [
  "Quel est le taux de présence aujourd'hui ?",
  'Taux de présence de la semaine passée ?',
  'Qui a le plus d’absences ce mois-ci ?',
  'Génère le PDF de présence de la semaine passée',
];

// ---- Tiny Markdown renderer (bold, lists, tables, paragraphs), no HTML injection ----
function inline(text, keyBase) {
  return text.split(/(\*\*[^*]+\*\*)/g).map((part, i) =>
    part.startsWith('**') && part.endsWith('**') ? <strong key={`${keyBase}-${i}`}>{part.slice(2, -2)}</strong> : part,
  );
}

function Markdown({ text }) {
  const lines = text.split('\n');
  const blocks = [];
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    if (/^\s*\|.*\|\s*$/.test(line)) {
      const rows = [];
      while (i < lines.length && /^\s*\|.*\|\s*$/.test(lines[i])) rows.push(lines[i++]);
      const cells = rows
        .filter((r) => !/^\s*\|[\s:|-]+\|\s*$/.test(r))
        .map((r) => r.trim().slice(1, -1).split('|').map((c) => c.trim()));
      const [head, ...body] = cells;
      blocks.push(
        <div key={`t${i}`} style={{ overflowX: 'auto', margin: '6px 0' }}>
          <table style={s.mdTable}>
            <thead>
              <tr>{head.map((c, j) => <th key={j} style={s.mdTh}>{inline(c, `h${j}`)}</th>)}</tr>
            </thead>
            <tbody>
              {body.map((r, k) => (
                <tr key={k}>{r.map((c, j) => <td key={j} style={s.mdTd}>{inline(c, `c${k}${j}`)}</td>)}</tr>
              ))}
            </tbody>
          </table>
        </div>,
      );
    } else if (/^\s*([-*]|\d+\.)\s+/.test(line)) {
      const items = [];
      while (i < lines.length && /^\s*([-*]|\d+\.)\s+/.test(lines[i])) items.push(lines[i++].replace(/^\s*([-*]|\d+\.)\s+/, ''));
      blocks.push(
        <ul key={`l${i}`} style={{ margin: '4px 0', paddingLeft: 18 }}>
          {items.map((it, k) => <li key={k}>{inline(it, `li${k}`)}</li>)}
        </ul>,
      );
    } else if (/^#{1,4}\s+/.test(line)) {
      blocks.push(<div key={`h${i}`} style={{ fontWeight: 700, margin: '6px 0 2px' }}>{inline(line.replace(/^#+\s+/, ''), `hd${i}`)}</div>);
      i++;
    } else if (line.trim()) {
      blocks.push(<p key={`p${i}`} style={{ margin: '4px 0' }}>{inline(line, `p${i}`)}</p>);
      i++;
    } else {
      i++;
    }
  }
  return <>{blocks}</>;
}

export default function AssistantPanel() {
  const [enabled, setEnabled] = useState(null); // null = unknown
  const [open, setOpen] = useState(false);
  const [messages, setMessages] = useState([]);
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
  const [downloading, setDownloading] = useState(null);
  const listRef = useRef(null);

  useEffect(() => {
    api.assistantStatus().then((r) => setEnabled(r.enabled)).catch(() => setEnabled(false));
  }, []);

  useEffect(() => {
    if (!open || !enabled) return;
    api.assistantHistory().then(setMessages).catch((e) => setError(e.message));
  }, [open, enabled]);

  useEffect(() => {
    listRef.current?.scrollTo({ top: listRef.current.scrollHeight, behavior: 'smooth' });
  }, [messages, sending]);

  if (!enabled) return null;

  const send = async (text) => {
    const question = (text ?? input).trim();
    if (!question || sending) return;
    setInput('');
    setError('');
    setMessages((m) => [...m, { role: 'user', content: question }]);
    setSending(true);
    try {
      const { reply, attachments } = await api.assistantChat(question);
      setMessages((m) => [...m, { role: 'assistant', content: reply, attachments }]);
    } catch (e) {
      setError(e.message);
      setMessages((m) => m.slice(0, -1));
      setInput(question);
    } finally {
      setSending(false);
    }
  };

  const clear = async () => {
    if (!window.confirm('Effacer la conversation ?')) return;
    await api.assistantClear().catch(() => {});
    setMessages([]);
  };

  const download = async (att, key) => {
    setDownloading(key);
    try {
      await api.downloadReport(att.url);
    } catch (e) {
      setError(`Téléchargement impossible : ${e.message}`);
    } finally {
      setDownloading(null);
    }
  };

  return (
    <>
      {!open && (
        <button style={s.fab} onClick={() => setOpen(true)} title="Assistant présence">
          💬 Assistant
        </button>
      )}
      {open && (
        <div style={s.panel}>
          <div style={s.head}>
            <div>
              <div style={{ fontWeight: 700, color: '#38bdf8' }}>Assistant présence</div>
              <div style={{ fontSize: 11, color: '#94a3b8' }}>Taux, absences, rapports PDF</div>
            </div>
            <div style={{ display: 'flex', gap: 6 }}>
              {messages.length > 0 && (
                <button style={s.iconBtn} onClick={clear} title="Nouvelle conversation">🗑</button>
              )}
              <button style={s.iconBtn} onClick={() => setOpen(false)} title="Fermer">✕</button>
            </div>
          </div>

          <div ref={listRef} style={s.list}>
            {messages.length === 0 && !sending && (
              <div>
                <p style={{ color: '#94a3b8', fontSize: 13, marginTop: 0 }}>
                  Posez une question sur la présence de vos étudiants. Exemples :
                </p>
                {SUGGESTIONS.map((q) => (
                  <button key={q} style={s.suggestion} onClick={() => send(q)}>{q}</button>
                ))}
              </div>
            )}
            {messages.map((m, idx) => (
              <div key={m.id ?? idx} style={{ display: 'flex', justifyContent: m.role === 'user' ? 'flex-end' : 'flex-start' }}>
                <div style={m.role === 'user' ? s.userBubble : s.botBubble}>
                  {m.role === 'user' ? m.content : <Markdown text={m.content} />}
                  {(m.attachments || []).map((att, k) => (
                    <button
                      key={k}
                      style={s.pdfBtn}
                      disabled={downloading === `${idx}-${k}`}
                      onClick={() => download(att, `${idx}-${k}`)}
                    >
                      {downloading === `${idx}-${k}` ? '⏳ Génération…' : `📄 ${att.label}`}
                    </button>
                  ))}
                </div>
              </div>
            ))}
            {sending && <div style={{ ...s.botBubble, color: '#94a3b8' }}>⏳ Analyse en cours…</div>}
          </div>

          {error && <div style={s.error}>{error}</div>}

          <form
            style={s.form}
            onSubmit={(e) => {
              e.preventDefault();
              send();
            }}
          >
            <input
              style={s.input}
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder="Ex. : taux de présence du groupe GL5-G2 en novembre"
              maxLength={2000}
              disabled={sending}
            />
            <button type="submit" style={s.sendBtn} disabled={sending || !input.trim()}>
              Envoyer
            </button>
          </form>
        </div>
      )}
    </>
  );
}

const s = {
  fab: {
    position: 'fixed', right: 24, bottom: 24, zIndex: 1000, backgroundColor: '#0284c7', color: '#fff', border: 'none',
    borderRadius: 24, padding: '12px 20px', fontSize: 15, fontWeight: 600, cursor: 'pointer', boxShadow: '0 8px 24px rgba(0,0,0,0.4)',
  },
  panel: {
    position: 'fixed', right: 24, bottom: 24, zIndex: 1000, width: 'min(440px, calc(100vw - 32px))', height: 'min(620px, calc(100vh - 48px))',
    backgroundColor: '#1e293b', border: '1px solid #334155', borderRadius: 12, display: 'flex', flexDirection: 'column',
    boxShadow: '0 16px 48px rgba(0,0,0,0.5)', color: '#f8fafc',
  },
  head: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '12px 16px', borderBottom: '1px solid #334155' },
  iconBtn: { background: 'transparent', border: '1px solid #475569', color: '#cbd5e1', borderRadius: 6, padding: '4px 8px', cursor: 'pointer' },
  list: { flex: 1, overflowY: 'auto', padding: 16, display: 'flex', flexDirection: 'column', gap: 10 },
  userBubble: { backgroundColor: '#0369a1', color: '#fff', padding: '8px 12px', borderRadius: '12px 12px 2px 12px', maxWidth: '85%', fontSize: 14, whiteSpace: 'pre-wrap' },
  botBubble: { backgroundColor: '#0f172a', border: '1px solid #334155', padding: '8px 12px', borderRadius: '12px 12px 12px 2px', maxWidth: '92%', fontSize: 14, lineHeight: 1.45 },
  suggestion: {
    display: 'block', width: '100%', textAlign: 'left', backgroundColor: '#0f172a', border: '1px solid #334155', color: '#e2e8f0',
    borderRadius: 8, padding: '8px 12px', marginBottom: 8, cursor: 'pointer', fontSize: 13,
  },
  pdfBtn: {
    display: 'block', marginTop: 8, backgroundColor: '#10b981', color: '#fff', border: 'none', borderRadius: 6,
    padding: '8px 12px', cursor: 'pointer', fontWeight: 600, fontSize: 13, textAlign: 'left',
  },
  error: { backgroundColor: '#7f1d1d', color: '#fecaca', padding: '8px 12px', fontSize: 13, margin: '0 16px 8px', borderRadius: 6 },
  form: { display: 'flex', gap: 8, padding: 12, borderTop: '1px solid #334155' },
  input: { flex: 1, padding: '10px 12px', backgroundColor: '#0f172a', border: '1px solid #334155', borderRadius: 6, color: '#fff', fontSize: 14, minWidth: 0 },
  sendBtn: { backgroundColor: '#0284c7', color: '#fff', border: 'none', borderRadius: 6, padding: '0 16px', fontWeight: 600, cursor: 'pointer' },
  mdTable: { borderCollapse: 'collapse', fontSize: 12.5, width: '100%' },
  mdTh: { textAlign: 'left', borderBottom: '1px solid #475569', padding: '4px 8px', color: '#93c5fd', whiteSpace: 'nowrap' },
  mdTd: { borderBottom: '1px solid #1e293b', padding: '4px 8px' },
};
