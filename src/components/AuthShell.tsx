// Marco de las pantallas sin sesión (login, nueva contraseña): panel de marca
// a la izquierda y formulario a la derecha. En pantallas angostas queda solo
// el formulario con el logo arriba.

/* eslint-disable @next/next/no-img-element */
const ROWS = [
  { l: 'Estructuración', bars: [{ x: 0, w: 22, c: 'done' }], ms: 22 },
  { l: 'Licencia de construcción', bars: [{ x: 18, w: 30, c: 'done' }] },
  { l: 'Coordinación técnica', bars: [{ x: 40, w: 28, c: 'now' }] },
  { l: 'Planos de obra', bars: [{ x: 56, w: 30, c: '' }], ms: 86 },
  { l: 'As-built', bars: [{ x: 84, w: 16, c: 'next' }] },
];
const MONTHS = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun'];
const TODAY = 58; // % del eje

export function AuthShell({ children }: { children: React.ReactNode }) {
  return (
    <div className="au">
      <aside className="au-brand" aria-hidden="true">
        <div className="au-logo">
          <img className="mark" src="/assets/melendez-mark.png" alt="" />
          <img className="word" src="/assets/melendez-wordmark.png" alt="" />
        </div>

        <div className="au-gantt">
          <div className="au-gantt-h"><span>Etapa</span>{MONTHS.map((m) => <span key={m}>{m}</span>)}</div>
          <div style={{ position: 'relative' }}>
            {ROWS.map((r, i) => (
              <div key={r.l} className="au-row">
                <span className="lbl">{r.l}</span>
                <div className="au-track">
                  {r.bars.map((b, j) => (
                    <span key={j} className={`au-bar ${b.c}`} style={{ left: `${b.x}%`, width: `${b.w}%`, animationDelay: `${0.15 + i * 0.12}s` }} />
                  ))}
                  {r.ms != null && <span className="au-ms" style={{ left: `${r.ms}%` }} />}
                </div>
              </div>
            ))}
            <div className="au-today" style={{ left: `calc(140px + (100% - 140px) * ${TODAY / 100})`, top: 8 }}><span>Hoy</span></div>
          </div>
        </div>

        <div className="au-copy">
          <span className="au-kicker"><i />ATLAS · Área de Diseño</span>
          <h1>Del primer trazo<br />a la <em>entrega</em>.</h1>
          <p>Proyectos, etapas, entregas y capacidad del equipo de diseño de Constructora Meléndez, en un solo lugar.</p>
        </div>

        <div className="au-foot">
          <span>Nuestro proyecto es transformar vidas</span>
          <span>Cali, Colombia</span>
        </div>
      </aside>

      <main className="au-form-side">
        <div className="au-form-wrap">
          <div className="au-mobile-logo">
            <img className="mark" src="/assets/melendez-mark.png" alt="" />
            <img className="word" src="/assets/melendez-wordmark.png" alt="Constructora Meléndez" />
          </div>
          {children}
        </div>
        <div className="au-legal"><span>© {new Date().getFullYear()} Constructora Meléndez</span><span>ATLAS</span></div>
      </main>
    </div>
  );
}
