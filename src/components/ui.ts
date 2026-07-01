import type { CSSProperties } from 'react';
import { ACCENT } from '@/lib/design/tokens';

export const inp: CSSProperties = {
  width: '100%',
  height: 42,
  border: '1px solid #E2E0DB',
  borderRadius: 10,
  padding: '0 13px',
  fontSize: 13.5,
  background: '#fff',
  color: '#1A1A1A',
};

export const lbl: CSSProperties = {
  display: 'block',
  fontSize: 11.5,
  fontWeight: 700,
  color: '#6b6760',
  marginBottom: 7,
  letterSpacing: 0.2,
};

export const primaryBtn: CSSProperties = {
  height: 42,
  padding: '0 20px',
  border: 'none',
  borderRadius: 10,
  background: ACCENT,
  color: '#fff',
  fontSize: 13.5,
  fontWeight: 700,
  cursor: 'pointer',
  boxShadow: '0 2px 8px rgba(216,30,39,.28)',
};

export const cancelBtn: CSSProperties = {
  height: 42,
  padding: '0 18px',
  border: '1px solid #E2E0DB',
  borderRadius: 10,
  background: '#fff',
  fontSize: 13.5,
  fontWeight: 600,
  color: '#6b6760',
  cursor: 'pointer',
};

export const xBtn: CSSProperties = {
  width: 32,
  height: 32,
  border: 'none',
  background: '#F4F2ED',
  borderRadius: 9,
  fontSize: 13,
  color: '#9a958e',
  cursor: 'pointer',
};

export const card: CSSProperties = {
  background: '#fff',
  border: '1px solid #E7E5E0',
  borderRadius: 14,
  padding: '16px 18px',
  position: 'relative',
};

export function newActionBtn(enabled: boolean): CSSProperties {
  return enabled
    ? {
        height: 38,
        padding: '0 16px',
        border: 'none',
        borderRadius: 9,
        background: ACCENT,
        color: '#fff',
        fontSize: 13,
        fontWeight: 700,
        cursor: 'pointer',
        boxShadow: '0 2px 8px rgba(216,30,39,.25)',
      }
    : {
        height: 38,
        padding: '0 16px',
        border: '1px solid #E7E5E0',
        borderRadius: 9,
        background: '#F4F2ED',
        color: '#bdb8b1',
        fontSize: 13,
        fontWeight: 700,
        cursor: 'not-allowed',
      };
}
