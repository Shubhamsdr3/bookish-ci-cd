import type { Job, JobStep, WorkflowRun } from './githubApi';

export type RunProgress = {
  finished: number;
  total: number;
  current: string;
};

export function visibleJobs(jobs: Job[]): Job[] {
  return jobs.filter((job) => job.conclusion !== 'skipped');
}

export function runProgress(jobs: Job[]): RunProgress {
  const steps = visibleJobs(jobs).flatMap((job) => job.steps ?? []);
  const finished = steps.filter((step) => step.status === 'completed').length;
  const current = steps.find((step) => step.status === 'in_progress')
    ?? steps.find((step) => step.status !== 'completed');
  return {
    finished,
    total: steps.length,
    current: current?.name ?? '',
  };
}

export function progressText(jobs: Job[] | undefined): string {
  if (!jobs) {
    return '';
  }
  const progress = runProgress(jobs);
  if (progress.total === 0) {
    return 'Waiting for a runner';
  }
  const count = `${progress.finished} of ${progress.total} steps`;
  return progress.current ? `${progress.current} · ${count}` : count;
}

export function durationText(start?: string | null, end?: string | null, now = Date.now()): string {
  if (!start) {
    return '';
  }
  const endTime = end ? new Date(end).getTime() : now;
  const seconds = Math.max(0, Math.round((endTime - new Date(start).getTime()) / 1000));
  if (seconds < 60) {
    return `${seconds}s`;
  }
  const minutes = Math.floor(seconds / 60);
  const rest = seconds % 60;
  return rest === 0 ? `${minutes}m` : `${minutes}m ${rest}s`;
}

export function stepStatus(step: JobStep): string {
  if (step.status !== 'completed') {
    return step.status === 'in_progress' ? 'Running' : 'Waiting';
  }
  if (step.conclusion === 'success') {
    return 'Done';
  }
  if (step.conclusion === 'skipped') {
    return 'Skipped';
  }
  if (step.conclusion === 'cancelled') {
    return 'Cancelled';
  }
  return 'Failed';
}

export function workflowTitle(run: WorkflowRun): string {
  return run.workflow === 'qa.yml' ? 'QA build' : 'Play internal draft';
}

export function runStatus(run: WorkflowRun): string {
  if (run.status !== 'completed') {
    return run.status === 'in_progress' ? 'Running' : 'Queued';
  }
  if (run.conclusion === 'success') {
    return 'Success';
  }
  if (run.conclusion === 'cancelled') {
    return 'Cancelled';
  }
  return 'Failed';
}

export function statusTone(run: WorkflowRun): string {
  if (run.status !== 'completed') {
    return 'running';
  }
  if (run.conclusion === 'success') {
    return 'success';
  }
  if (run.conclusion === 'cancelled') {
    return 'cancelled';
  }
  return 'failed';
}

export function startedAgo(createdAt: string, now = Date.now()): string {
  const minutes = Math.floor((now - new Date(createdAt).getTime()) / 60000);
  if (minutes < 1) {
    return 'started just now';
  }
  if (minutes < 60) {
    return `started ${minutes} min ago`;
  }
  const hours = Math.floor(minutes / 60);
  if (hours < 24) {
    return `started ${hours} hr ago`;
  }
  const days = Math.floor(hours / 24);
  return days === 1 ? 'started 1 day ago' : `started ${days} days ago`;
}
