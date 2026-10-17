'use client';

import { Suspense } from 'react';
import { usePm } from '@/lib/pm/data';
import Board from '@/components/pm/Board';
import { Empty } from '@/components/pm/ui';

function Inner() {
  const { data } = usePm();
  const general = data?.dashboards.find((d) => d.is_default);
  if (!data) return null;
  if (!general) return <Empty title="No hay tablero general">Un administrador debe crearlo.</Empty>;
  return <Board dashboard={general} />;
}

export default function GeneralBoard() {
  return <Suspense><Inner /></Suspense>;
}
