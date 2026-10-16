import type { Access, Status } from '../design/tokens';

export interface Phase {
  key: string;
  name?: string;
  start: string;
  end: string;
  sAbs: number;
  eAbs: number;
  progress: number;
}

export type WorkLevel = 'phase' | 'subphase' | 'task' | 'subtask';
export type DepType = 'FS' | 'SS' | 'FF' | 'SF';
export interface WorkDep {
  id: string; // predecessor work_item id
  type: DepType;
  lag: number; // days
}

export interface WorkItem {
  id: string;
  projectId: string;
  parentId: string | null;
  level: WorkLevel;
  title: string;
  start: string | null;
  end: string | null;
  progress: number;
  isMilestone: boolean;
  assignee: string | null;
  responsible: string | null;
  deps: WorkDep[];
  sort: number;
  children: WorkItem[];
}

export interface Role {
  id: string;
  name: string;
  sort: number;
  overheadPct: number; // default non-billable %
}

export interface Overhead {
  id: string;
  staffId: string;
  start: string; // ISO
  end: string; // ISO
  pct: number;
  note: string;
}
export interface RolePhaseHours {
  role: string;
  phaseKey: string;
  hours: number;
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
  tree: WorkItem[]; // imported schedule (phase→subphase→task); [] if none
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
  kind?: 'workflow' | 'schedule';
  nodes?: import('../import/parseSchedule').ParsedNode[]; // for kind='schedule'
  readonly?: boolean; // plantilla del modelo (pm.templates): no se guarda desde aquí
}

export interface ProjectAssignment {
  id: string;
  projectId: string;
  staffId: string;
  workItemId: string | null; // null = whole project; else a phase/task
  hoursPerWeek: number;
}

export interface Store {
  projects: Project[];
  staff: Staff[];
  milestones: Milestone[];
  deliverables: Deliverable[];
  phases: { key: string; name: string; w: number; defaultRole?: string }[];
  templates: PhaseTemplate[];
  assignments: ProjectAssignment[];
  roles: Role[];
  rolePhaseHours: RolePhaseHours[];
  overhead: Overhead[];
  weekDates: string[]; // ISO of the 9 capacity weeks
  tlStart: number; // timeline start (abs month)
  tlEnd: number; // timeline end (abs month)
  billableHoursPerWeek: number;
}
