'use client';

import { useEffect } from 'react';

// Global styled tooltip: any element with a `title` attribute gets a dark
// bubble on hover (ported from the prototype's _initTips). We temporarily
// strip `title` while hovering to suppress the native browser tooltip.
export default function Tooltips() {
  useEffect(() => {
    if (document.getElementById('atlas-tip')) return;
    const tip = document.createElement('div');
    tip.id = 'atlas-tip';
    document.body.appendChild(tip);
    let cur: HTMLElement | null = null;

    const onOver = (e: MouseEvent) => {
      const target = e.target as HTMLElement;
      const el = target.closest?.('[title]') as HTMLElement | null;
      if (!el || el === cur) return;
      const t = el.getAttribute('title');
      if (!t) return;
      cur = el;
      (el as HTMLElement & { _tipText?: string })._tipText = t;
      el.setAttribute('data-had-tip', '1');
      el.removeAttribute('title');
      tip.textContent = t;
      tip.style.opacity = '1';
      const r = el.getBoundingClientRect();
      let top = r.top - tip.offsetHeight - 8;
      const left = r.left + r.width / 2 - tip.offsetWidth / 2;
      if (top < 4) top = r.bottom + 8;
      tip.style.left = Math.max(6, Math.min(window.innerWidth - tip.offsetWidth - 6, left)) + 'px';
      tip.style.top = top + 'px';
    };

    const onOut = (e: MouseEvent) => {
      const target = e.target as HTMLElement;
      const el = target.closest?.('[data-had-tip]') as
        | (HTMLElement & { _tipText?: string })
        | null;
      if (el) {
        if (el._tipText) el.setAttribute('title', el._tipText);
        el.removeAttribute('data-had-tip');
        if (el === cur) {
          cur = null;
          tip.style.opacity = '0';
        }
      }
    };

    document.addEventListener('mouseover', onOver);
    document.addEventListener('mouseout', onOut);
    return () => {
      document.removeEventListener('mouseover', onOver);
      document.removeEventListener('mouseout', onOut);
    };
  }, []);

  return null;
}
