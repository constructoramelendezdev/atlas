'use client';

// Aísla un widget: si su configuración guardada hace fallar el render, solo ese
// widget muestra un aviso y el resto del tablero sigue funcionando.

import { Component, type ReactNode } from 'react';

interface Props { children: ReactNode; resetKey?: string; message?: string }
interface State { error: Error | null; key?: string }

export class WidgetBoundary extends Component<Props, State> {
  state: State = { error: null, key: this.props.resetKey };
  static getDerivedStateFromError(error: Error): Partial<State> { return { error }; }
  static getDerivedStateFromProps(p: Props, s: State): Partial<State> | null {
    return p.resetKey !== s.key ? { error: null, key: p.resetKey } : null;
  }
  componentDidCatch(error: Error) { console.error('[widget]', error); }
  render() {
    if (!this.state.error) return this.props.children;
    return (
      <div className="pm-wempty" role="alert">
        {this.props.message ?? 'Este widget no se pudo dibujar. Revisa sus filtros en «Personalizar».'}
      </div>
    );
  }
}
