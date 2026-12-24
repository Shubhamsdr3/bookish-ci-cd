import { runStatus, statusTone } from '../github/runLabels';
import type { WorkflowRun } from '../github/githubApi';

export function StatusLabel({ run }: { run: WorkflowRun }) {
  return <span className={`status ${statusTone(run)}`}>{runStatus(run)}</span>;
}
