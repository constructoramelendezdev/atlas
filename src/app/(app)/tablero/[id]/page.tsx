'use client';

import Link from 'next/link';
import { useParams } from 'next/navigation';
import { Suspense } from 'react';
import { usePm } from '@/lib/pm/data';
import Board from '@/components/pm/Board';
import { Empty } from '@/components/pm/ui';

function Inner() {
  const { id } = useParams<{ id: string }>();
  const { data } = usePm();
  const board = data?.dashboards.find((d) => d.id === id);
  if (!data) return null;
  if (!board) return <Empty title="Tablero no encontrado"><Link href="/tablero" className="pm-btn" style={{ marginTop: 10 }}>Ir al tablero general</Link></Empty>;
  return <Board key={board.id} dashboard={board} />;
}

export default function BoardPage() {
  return <Suspense><Inner /></Suspense>;
}
