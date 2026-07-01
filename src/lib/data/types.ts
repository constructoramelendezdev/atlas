import type { Access, Status } from '../design/tokens';

export interface Phase {
  key: string;
  start: string;
  end: string;
  sAbs: number;
  eAbs: number;
  progress: number;
}

export interface Project {
  id: string;
  code: string;
  name: string;
  client: string;
  cat: string;
  color: string;
  status: Status;
  start: string;
  end: string;
  sAbs: number;
  eAbs: number;
  phases: Phase[];
  overall: number;
  assigned: number;
}

export interface Assignment {
  pid: string;
  code: string;
  name: string;
  color: string;
  phase: string;
  hours: number[];
}

export interface Staff {
  id: string;
  name: string;
  role: string;
  access: Access;
  color: string;
  capacity: number;
  initials: string;
  email: string;
  assign: Assignment[];
  pct: number[];
}

export interface Milestone {
  id: string;
  pid: string;
  phase: string;
  title: string;
  due: string;
  done: boolean;
}

export interface Deliverable {
  id: string;
  pid: string;
  phase: string;
  title: string;
  due: string;
  done: boolean;
  assignee: string;
}

export interface PhaseTemplate {
  id: string;
  name: string;
  phases: { key: string; name: string; w: number }[];
}

export interface Store {
  projects: Project[];
  staff: Staff[];
  milestones: Milestone[];
  deliverables: Deliverable[];
  phases: { key: string; name: string; w: number }[];
  templates: PhaseTemplate[];
  weekDates: string[]; // ISO of the 9 capacity weeks
  tlStart: number; // timeline start (abs month)
  tlEnd: number; // timeline end (abs month)
}
