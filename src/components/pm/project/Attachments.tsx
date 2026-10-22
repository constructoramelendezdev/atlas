'use client';

// Adjuntos de un ítem: archivos (Supabase Storage, bucket privado «adjuntos»,
// máx. 25 MB) y enlaces (SharePoint, BIM 360, Drive…). Los archivos se abren
// con un enlace firmado que vence en 10 minutos.

import { useCallback, useEffect, useRef, useState } from 'react';
import { personName, usePm, type WorkItem } from '@/lib/pm/data';
import { Icon } from '../ui';
import { ago } from '../Social';

interface Att { id: string; kind: 'file' | 'link'; file_name: string; url: string | null; storage_path: string | null; size_bytes: number | null; mime_type: string | null; uploaded_by: string | null; created_at: string }
const MAX = 25 * 1024 * 1024;
const BUCKET = 'adjuntos';
const fmtSize = (b: number | null) => (b == null ? '' : b < 1024 * 1024 ? `${Math.max(1, Math.round(b / 1024))} KB` : `${(b / 1024 / 1024).toFixed(1)} MB`);
const ext = (n: string) => (n.includes('.') ? n.split('.').pop()!.slice(0, 4).toUpperCase() : 'ARCH');

export function Attachments({ w }: { w: WorkItem }) {
  const { sb, data, toast } = usePm();
  const [list, setList] = useState<Att[] | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [linkMode, setLinkMode] = useState(false);
  const [link, setLink] = useState({ url: '', name: '' });
  const [drag, setDrag] = useState(false);
  const input = useRef<HTMLInputElement>(null);

  const load = useCallback(async () => {
    if (!sb) return;
    const { data: r } = await sb.schema('pm').from('work_item_attachments')
      .select('id,kind,file_name,url,storage_path,size_bytes,mime_type,uploaded_by,created_at').eq('work_item_id', w.id).order('created_at');
    setList((r || []) as Att[]);
  }, [sb, w.id]);
  useEffect(() => { void load(); }, [load]);
  if (!sb || !data) return null;
  const pm = sb.schema('pm');

  const upload = async (files: FileList | File[]) => {
    for (const f of Array.from(files)) {
      if (f.size > MAX) { toast(`«${f.name}» pesa ${fmtSize(f.size)}: el máximo es 25 MB. Para planos pesados, adjunta el enlace de SharePoint o BIM 360.`); continue; }
      setBusy(`Subiendo ${f.name}…`);
      const safe = f.name.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^\w.\- ]+/g, '_');
      const path = `${w.project_id}/${w.id}/${crypto.randomUUID()}-${safe}`;
      const up = await sb.storage.from(BUCKET).upload(path, f, { contentType: f.type || undefined, upsert: false });
      if (up.error) { toast(`No se pudo subir «${f.name}»: ${up.error.message}`); continue; }
      const ins = await pm.from('work_item_attachments').insert({ work_item_id: w.id, kind: 'file', file_name: f.name, storage_path: path, size_bytes: f.size, mime_type: f.type || null });
      if (ins.error) { await sb.storage.from(BUCKET).remove([path]); toast(`No se pudo registrar «${f.name}»: ${ins.error.message}`); }
    }
    setBusy(null);
    void load();
  };
  const addLink = async (e: React.FormEvent) => {
    e.preventDefault();
    let url = link.url.trim();
    if (!url) return;
    if (!/^https?:\/\//i.test(url)) url = `https://${url}`;
    let name = link.name.trim();
    if (!name) { try { name = new URL(url).hostname.replace(/^www\./, ''); } catch { name = url; } }
    const { error } = await pm.from('work_item_attachments').insert({ work_item_id: w.id, kind: 'link', file_name: name, url });
    if (error) { toast(`No se pudo agregar el enlace: ${error.message}`); return; }
    setLink({ url: '', name: '' }); setLinkMode(false); void load();
  };
  const open = async (a: Att) => {
    if (a.kind === 'link' && a.url) { window.open(a.url, '_blank', 'noopener'); return; }
    const { data: s, error } = await sb.storage.from(BUCKET).createSignedUrl(a.storage_path!, 600, { download: !(a.mime_type || '').match(/^(image\/|application\/pdf)/) ? a.file_name : undefined });
    if (error || !s) { toast(`No se pudo abrir: ${error?.message}`); return; }
    window.open(s.signedUrl, '_blank', 'noopener');
  };
  const remove = async (a: Att) => {
    if (!window.confirm(`¿Quitar «${a.file_name}» de este ítem?`)) return;
    const { error } = await pm.from('work_item_attachments').delete().eq('id', a.id);
    if (error) { toast(`No se pudo quitar: ${error.message}`); return; }
    if (a.storage_path) await sb.storage.from(BUCKET).remove([a.storage_path]);
    setList((l) => (l || []).filter((x) => x.id !== a.id));
  };

  return (
    <div className={`pm-card pm-att ${drag ? 'is-drag' : ''}`}
      onDragOver={(e) => { if (e.dataTransfer.types.includes('Files')) { e.preventDefault(); setDrag(true); } }}
      onDragLeave={() => setDrag(false)}
      onDrop={(e) => { e.preventDefault(); setDrag(false); if (e.dataTransfer.files.length) void upload(e.dataTransfer.files); }}>
      <div className="pm-att-h">
        <span>Adjuntos{list?.length ? ` · ${list.length}` : ''}</span>
        <span style={{ marginLeft: 'auto', display: 'flex', gap: 4 }}>
          <button type="button" className="pm-btn" onClick={() => input.current?.click()} disabled={!!busy}>
            <Icon size={13} d="M10.5 5.5 6 10a1.8 1.8 0 0 0 2.5 2.5l5-5a3 3 0 0 0-4.3-4.3L4 8.4a4.2 4.2 0 0 0 6 6l4-4" />Archivo
          </button>
          <button type="button" className="pm-btn" onClick={() => setLinkMode(!linkMode)}>
            <Icon size={13} d="M6.5 9.5a3 3 0 0 0 4.2 0l2.1-2.1a3 3 0 0 0-4.2-4.2l-.6.6M9.5 6.5a3 3 0 0 0-4.2 0L3.2 8.6a3 3 0 0 0 4.2 4.2l.6-.6" />Enlace
          </button>
        </span>
        <input ref={input} type="file" multiple hidden onChange={(e) => { if (e.target.files?.length) void upload(e.target.files); e.target.value = ''; }} />
      </div>
      {linkMode && (
        <form onSubmit={addLink} className="pm-att-link">
          <input className="pm-input" placeholder="Pega el enlace (SharePoint, BIM 360, Drive…)" value={link.url} onChange={(e) => setLink({ ...link, url: e.target.value })} autoFocus />
          <input className="pm-input" placeholder="Nombre (opcional)" value={link.name} onChange={(e) => setLink({ ...link, name: e.target.value })} />
          <button type="submit" className="pm-btn primary" disabled={!link.url.trim()}>Agregar</button>
        </form>
      )}
      {busy && <div className="pm-att-note">{busy}</div>}
      {list && !list.length && !linkMode && <div className="pm-att-note">Arrastra archivos aquí o usa los botones. Máx. 25 MB por archivo; para planos pesados, mejor el enlace.</div>}
      {list?.map((a) => {
        const p = data.people.find((x) => x.id === a.uploaded_by);
        return (
          <div key={a.id} className="pm-att-row">
            <span className={`pm-att-ic ${a.kind}`}>{a.kind === 'link' ? <Icon size={12} d="M6.5 9.5a3 3 0 0 0 4.2 0l2.1-2.1a3 3 0 0 0-4.2-4.2l-.6.6M9.5 6.5a3 3 0 0 0-4.2 0L3.2 8.6a3 3 0 0 0 4.2 4.2l.6-.6" /> : ext(a.file_name)}</span>
            <button type="button" className="pm-att-name" onClick={() => void open(a)} title={a.kind === 'link' ? a.url || '' : a.file_name}>
              <span className="truncate">{a.file_name}</span>
              <small>{a.kind === 'file' ? fmtSize(a.size_bytes) : 'enlace'} · {p ? personName(p) : '—'} · {ago(a.created_at)}</small>
            </button>
            <button type="button" className="pm-icon-btn" aria-label={`Quitar ${a.file_name}`} onClick={() => void remove(a)}><Icon size={12} d="M4 4l8 8M12 4l-8 8" /></button>
          </div>
        );
      })}
    </div>
  );
}
