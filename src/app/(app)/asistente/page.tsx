'use client';

// Asistente IA: conversación con Claude sobre los proyectos, ítems y equipo.
// El ciclo de herramientas corre aquí: /api/chat devuelve un turno de Claude;
// si pide herramientas, se ejecutan sobre los datos ya cargados (y lo que la
// persona puede ver por RLS) y se vuelve a llamar con los resultados.

import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { Fragment, useEffect, useMemo, useRef, useState } from 'react';
import type Anthropic from '@anthropic-ai/sdk';
import { personName, todayIso, usePm, type PmData } from '@/lib/pm/data';
import { TOOL_LABEL } from '@/lib/assistant/spec';
import { runTool } from '@/lib/assistant/tools';
import { Icon } from '@/components/pm/ui';

type Msg = Anthropic.Beta.Messages.BetaMessageParam;
type Block = { type: string; [k: string]: unknown };
const STORE = 'atlas.asistente.v1';
const MAX_STEPS = 12;

const SUGGESTIONS = [
  '¿Qué ítems están vencidos en todos los proyectos activos?',
  '¿Qué tengo que entregar esta semana?',
  '¿Quién del equipo está sobrecargado y en qué proyectos?',
  'Resume el estado de cada proyecto activo: avance, etapa y riesgos.',
  '¿Qué hitos vienen en los próximos 30 días?',
  '¿Qué cambió en ATLAS esta semana?',
];

export default function AssistantPage() {
  const { data, sb } = usePm();
  const params = useSearchParams();
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [step, setStep] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const endRef = useRef<HTMLDivElement>(null);
  const abort = useRef<AbortController | null>(null);
  const storeKey = `${STORE}.${data?.me?.id || 'anon'}`;

  // Conversación guardada en este navegador (por persona).
  useEffect(() => {
    if (!data) return;
    try { const s = localStorage.getItem(storeKey); if (s) setMsgs(JSON.parse(s)); } catch { /* sin almacenamiento */ }
    const q = params.get('q');
    if (q) setInput(q);
  }, [storeKey]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    try { if (msgs.length) localStorage.setItem(storeKey, JSON.stringify(msgs)); else localStorage.removeItem(storeKey); } catch { /* lleno o bloqueado */ }
    endRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [msgs, storeKey]);

  const send = async (text: string) => {
    const q = text.trim();
    if (!q || busy || !data) return;
    setErr(null); setInput(''); setBusy(true);
    const ctl = new AbortController();
    abort.current = ctl;
    let convo: Msg[] = [...msgs, { role: 'user', content: q }];
    setMsgs(convo);
    try {
      for (let i = 0; i < MAX_STEPS; i++) {
        setStep(i === 0 ? 'Pensando' : 'Analizando los resultados');
        const res = await fetch('/api/chat', {
          method: 'POST', headers: { 'content-type': 'application/json' }, signal: ctl.signal,
          body: JSON.stringify({ messages: convo, context: { today: todayIso(), userName: data.me ? personName(data.me) : '' } }),
        });
        const json = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(json?.error?.message || `Error ${res.status}`);
        const content = (json.content || []) as Block[];
        convo = [...convo, { role: 'assistant', content: content as unknown as Anthropic.Beta.Messages.BetaContentBlockParam[] } as Msg];
        setMsgs(convo);
        const stop = json.stop_reason as string;
        if (stop === 'refusal') { setErr('El asistente no pudo responder esa pregunta. Intenta reformularla.'); break; }
        if (stop === 'max_tokens') { setErr('La respuesta quedó incompleta por ser muy larga. Pide algo más acotado.'); break; }
        const calls = content.filter((b) => b.type === 'tool_use') as unknown as { id: string; name: string; input: unknown }[];
        if (stop !== 'tool_use' || !calls.length) break;
        setStep(calls.map((c) => TOOL_LABEL[c.name] || c.name).filter((v, k, a) => a.indexOf(v) === k).join(' · '));
        const results = await Promise.all(calls.map(async (c) => {
          const r = await runTool(c.name, c.input, { data, sb });
          return { type: 'tool_result' as const, tool_use_id: c.id, content: r.content, ...(r.isError ? { is_error: true } : {}) };
        }));
        convo = [...convo, { role: 'user', content: results }];
        setMsgs(convo);
        if (i === MAX_STEPS - 1) setErr('La consulta necesitó demasiados pasos. Intenta una pregunta más concreta.');
      }
    } catch (e) {
      if ((e as Error).name !== 'AbortError') setErr((e as Error).message);
      // Una conversación que quedó a medias (herramientas sin respuesta) no se puede continuar: se recorta.
      setMsgs((m) => trimDangling(m));
    } finally {
      setBusy(false); setStep(null); abort.current = null;
    }
  };

  const reset = () => { abort.current?.abort(); setMsgs([]); setErr(null); setInput(''); };
  const turns = useMemo(() => toTurns(msgs), [msgs]);

  return (
    <>
      <header className="pm-header">
        <h1>Asistente IA</h1>
        <span style={{ fontSize: 12.5, color: 'var(--ink-3)' }}>Pregunta sobre proyectos, ítems, fechas y el equipo. Solo lectura.</span>
        <div style={{ marginLeft: 'auto' }}>
          {msgs.length > 0 && <button type="button" className="pm-btn" onClick={reset} disabled={busy}>Nueva conversación</button>}
        </div>
      </header>
      <div className="pm-page" style={{ display: 'flex', flexDirection: 'column' }}>
        <div style={{ flex: 1, width: '100%', maxWidth: 860, margin: '0 auto', padding: '20px 20px 0' }}>
          {!turns.length && (
            <div style={{ padding: '32px 0 8px' }}>
              <div style={{ fontSize: 20, fontWeight: 650, marginBottom: 6 }}>¿Qué quieres saber{data?.me ? `, ${personName(data.me).split(' ')[0]}` : ''}?</div>
              <p className="pm-help" style={{ fontSize: 13, marginBottom: 18 }}>
                El asistente consulta los datos de ATLAS que tú puedes ver (proyectos, etapas, ítems, responsables, publicaciones de fechas, actividad y carga del equipo) y responde en lenguaje natural.
              </p>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(250px, 1fr))', gap: 8 }}>
                {SUGGESTIONS.map((s) => (
                  <button key={s} type="button" className="pm-btn" disabled={busy || !data} onClick={() => void send(s)}
                    style={{ height: 'auto', minHeight: 44, padding: '9px 12px', textAlign: 'left', justifyContent: 'flex-start', whiteSpace: 'normal', lineHeight: 1.4 }}>
                    {s}
                  </button>
                ))}
              </div>
            </div>
          )}
          {turns.map((t, i) => (
            <div key={i} style={{ marginBottom: 18, display: 'flex', justifyContent: t.role === 'user' ? 'flex-end' : 'flex-start' }}>
              {t.role === 'user' ? (
                <div style={{ maxWidth: '80%', background: 'var(--selected)', borderRadius: 12, padding: '9px 13px', fontSize: 13.5, whiteSpace: 'pre-wrap' }}>{t.text}</div>
              ) : (
                <div style={{ width: '100%' }}>
                  {t.tools.length > 0 && (
                    <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 6 }}>
                      {t.tools.map((x, k) => <span key={k} className="pm-chip" style={{ cursor: 'default', fontSize: 11.5 }} title={x.detail}>{x.label}</span>)}
                    </div>
                  )}
                  {t.text && <div className="pm-md" style={{ fontSize: 13.5, lineHeight: 1.6 }}>{data ? <Markdown text={t.text} data={data} /> : t.text}</div>}
                </div>
              )}
            </div>
          ))}
          {busy && (
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, color: 'var(--ink-3)', fontSize: 12.5, marginBottom: 18 }}>
              <span className="pm-spin" aria-hidden="true" style={{ width: 12, height: 12, border: '2px solid var(--line-strong)', borderTopColor: 'var(--accent)', borderRadius: '50%', display: 'inline-block', animation: 'pm-spin .8s linear infinite' }} />
              {step || 'Pensando'}…
              <button type="button" className="pm-btn" style={{ height: 24, fontSize: 11.5 }} onClick={() => abort.current?.abort()}>Detener</button>
            </div>
          )}
          {err && <div role="alert" style={{ color: 'var(--red)', fontSize: 12.5, background: 'var(--accent-tint)', borderRadius: 8, padding: '9px 12px', marginBottom: 18 }}>{err}</div>}
          <div ref={endRef} />
        </div>
        <form onSubmit={(e) => { e.preventDefault(); void send(input); }}
          style={{ position: 'sticky', bottom: 0, background: 'var(--bg)', borderTop: '1px solid var(--line)', padding: '12px 20px 16px' }}>
          <div style={{ maxWidth: 860, margin: '0 auto', display: 'flex', gap: 8, alignItems: 'flex-end' }}>
            <textarea className="pm-input" rows={2} value={input} disabled={!data}
              placeholder="Ej.: ¿Qué hitos de diseño vencen en marzo y quién los tiene?"
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); void send(input); } }}
              style={{ flex: 1, fontSize: 13.5, maxHeight: 200 }} aria-label="Pregunta para el asistente" />
            <button type="submit" className="pm-btn primary" disabled={busy || !input.trim() || !data} style={{ height: 38 }} aria-label="Enviar">
              <Icon size={15} d="M2.5 8h10M9 4.5 12.5 8 9 11.5" />
            </button>
          </div>
          <p className="pm-help" style={{ maxWidth: 860, margin: '6px auto 0', fontSize: 11 }}>Enter envía · Shift+Enter nueva línea · Las respuestas las genera IA: verifica lo importante en el proyecto.</p>
        </form>
      </div>
    </>
  );
}

// ---------------------------------------------------------------------------
// Conversación → turnos visibles
// ---------------------------------------------------------------------------
interface Turn { role: 'user' | 'assistant'; text: string; tools: { label: string; detail: string }[] }

function toTurns(msgs: Msg[]): Turn[] {
  const out: Turn[] = [];
  msgs.forEach((m) => {
    if (m.role === 'user') {
      if (typeof m.content === 'string') out.push({ role: 'user', text: m.content, tools: [] });
      return; // resultados de herramientas: no se muestran
    }
    const blocks = (Array.isArray(m.content) ? m.content : []) as unknown as Block[];
    let last = out[out.length - 1];
    if (!last || last.role !== 'assistant') { last = { role: 'assistant', text: '', tools: [] }; out.push(last); }
    blocks.forEach((b) => {
      if (b.type === 'text' && typeof b.text === 'string' && b.text.trim()) last.text += (last.text ? '\n\n' : '') + b.text;
      if (b.type === 'tool_use') {
        const input = (b.input || {}) as Record<string, unknown>;
        const detail = Object.entries(input).map(([k, v]) => `${k}: ${String(v)}`).join(' · ');
        last.tools.push({ label: TOOL_LABEL[String(b.name)] || String(b.name), detail });
      }
    });
  });
  return out;
}

/** Si la última respuesta pidió herramientas que nunca se respondieron, se quita (la API exige respuesta). */
function trimDangling(m: Msg[]): Msg[] {
  const last = m[m.length - 1];
  if (last?.role === 'assistant' && Array.isArray(last.content) && (last.content as unknown as Block[]).some((b) => b.type === 'tool_use')) return m.slice(0, -1);
  return m;
}

// ---------------------------------------------------------------------------
// Markdown mínimo (párrafos, títulos, listas, tablas, **negrita**, `código`)
// con las claves de ítem (MZ7-42) convertidas en enlaces.
// ---------------------------------------------------------------------------
function Markdown({ text, data }: { text: string; data: PmData }) {
  const keyMap = useMemo(() => {
    const byPrefix = new Map(data.projects.map((p) => [p.identifier.toUpperCase(), p]));
    return (k: string) => {
      const m = k.match(/^([A-Z][A-Z0-9]{1,9})-(\d+)$/);
      const p = m && byPrefix.get(m[1]);
      const w = p && data.items.find((x) => x.project_id === p.id && x.sequence_id === Number(m![2]));
      return w ? `/proyectos/${p!.id}?item=${w.id}` : null;
    };
  }, [data]);

  const inline = (s: string, key: string): React.ReactNode[] => {
    const parts = s.split(/(\*\*[^*]+\*\*|`[^`]+`|\b[A-Z][A-Z0-9]{1,9}-\d+\b)/g);
    return parts.map((p, i) => {
      if (/^\*\*[^*]+\*\*$/.test(p)) return <b key={key + i}>{inline(p.slice(2, -2), key + i + 'b')}</b>;
      if (/^`[^`]+`$/.test(p)) return <code key={key + i} className="mono" style={{ fontSize: '0.92em', background: 'var(--field)', borderRadius: 4, padding: '0 4px' }}>{p.slice(1, -1)}</code>;
      const href = /^[A-Z][A-Z0-9]{1,9}-\d+$/.test(p) ? keyMap(p) : null;
      if (href) return <Link key={key + i} href={href} className="mono" style={{ color: 'var(--accent)', fontWeight: 600 }}>{p}</Link>;
      return <Fragment key={key + i}>{p}</Fragment>;
    });
  };

  const lines = text.replace(/\r/g, '').split('\n');
  const out: React.ReactNode[] = [];
  for (let i = 0; i < lines.length;) {
    const l = lines[i];
    if (!l.trim()) { i++; continue; }
    const h = l.match(/^(#{1,4})\s+(.*)$/);
    if (h) { out.push(<div key={i} style={{ fontWeight: 650, fontSize: h[1].length <= 2 ? 15 : 14, margin: '12px 0 4px' }}>{inline(h[2], `h${i}`)}</div>); i++; continue; }
    if (/^\s*\|.*\|\s*$/.test(l)) {
      const rows: string[][] = [];
      while (i < lines.length && /^\s*\|.*\|\s*$/.test(lines[i])) {
        if (!/^\s*\|[\s:|-]+\|\s*$/.test(lines[i])) rows.push(lines[i].trim().slice(1, -1).split('|').map((c) => c.trim()));
        i++;
      }
      out.push(
        <div key={`t${i}`} style={{ overflowX: 'auto', margin: '8px 0' }}>
          <table style={{ borderCollapse: 'collapse', fontSize: 12.5, minWidth: '60%' }}>
            <tbody>{rows.map((r, ri) => (
              <tr key={ri}>{r.map((c, ci) => {
                const C = ri === 0 ? 'th' : 'td';
                return <C key={ci} style={{ border: '1px solid var(--line)', padding: '5px 9px', textAlign: 'left', verticalAlign: 'top', background: ri === 0 ? 'var(--sidebar)' : undefined, fontWeight: ri === 0 ? 600 : 400 }}>{inline(c, `c${i}-${ri}-${ci}`)}</C>;
              })}</tr>
            ))}</tbody>
          </table>
        </div>,
      );
      continue;
    }
    if (/^\s*([-*•]|\d+[.)])\s+/.test(l)) {
      const ordered = /^\s*\d+[.)]/.test(l);
      const items: { depth: number; text: string }[] = [];
      while (i < lines.length && /^\s*([-*•]|\d+[.)])\s+/.test(lines[i])) {
        const mm = lines[i].match(/^(\s*)([-*•]|\d+[.)])\s+(.*)$/)!;
        items.push({ depth: mm[1].length >= 2 ? 1 : 0, text: mm[3] });
        i++;
      }
      const L = ordered ? 'ol' : 'ul';
      out.push(<L key={`l${i}`} style={{ margin: '4px 0 8px', paddingLeft: 22 }}>{items.map((it, k) => <li key={k} style={{ marginLeft: it.depth * 18, marginBottom: 2 }}>{inline(it.text, `li${i}-${k}`)}</li>)}</L>);
      continue;
    }
    const para: string[] = [];
    while (i < lines.length && lines[i].trim() && !/^(#{1,4}\s|\s*\||\s*([-*•]|\d+[.)])\s+)/.test(lines[i])) { para.push(lines[i]); i++; }
    out.push(<p key={`p${i}`} style={{ margin: '0 0 8px' }}>{para.map((p, k) => <Fragment key={k}>{k > 0 && <br />}{inline(p, `p${i}-${k}`)}</Fragment>)}</p>);
  }
  return <>{out}</>;
}
