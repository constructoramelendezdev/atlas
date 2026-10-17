'use client';

import { Suspense } from 'react';
import GanttView from '@/components/pm/Gantt';

export default function GanttPage() {
  return <Suspense><GanttView /></Suspense>;
}
