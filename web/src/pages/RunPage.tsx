import { useCallback, useEffect, useState } from 'react';
import {
  findApkDownload,
  getJobLog,
  getRunById,
  GitHubError,
  type Job,
  type WorkflowRun,
} from '../github/githubApi';
import { StatusLabel } from '../components/StatusLabel';
import { durationText, progressText, runProgress, stepStatus, visibleJobs, workflowTitle } from '../github/runLabels';
import { followLink } from '../routes';

type Props = {
  token: string;
  runId: number;
  onLogOut: () => void;
  onExpired: () => void;
};

const POLL_MS = 5000;

export function RunPage({ token, runId, onLogOut, onExpired }: Props) {
  const [run, setRun] = useState<WorkflowRun | null>(null);
  const [apkUrl, setApkUrl] = useState<string | null>(null);
  const [log, setLog] = useState('');
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    try {
      const latest = await getRunById(token, runId);
      setRun(latest);
      setError('');
      if (latest.workflow === 'qa.yml' && latest.status === 'completed' && latest.conclusion === 'success') {
        setApkUrl(await findApkDownload(token, latest));
      }
      const job = visibleJobs(latest.jobs ?? [])[0];
      if (job) {
        try {
          setLog(await getJobLog(token, job.id));
        } catch {
          setLog('');
        }
      }
    } catch (caught) {
      if (caught instanceof GitHubError && caught.status === 401) {
        onExpired();
        return;
      }
      setError(caught instanceof Error ? caught.message : 'Could not load this run.');
    }
  }, [token, runId, onExpired]);

  useEffect(() => {
    load();
  }, [load]);

  const active = run !== null && run.status !== 'completed';

  useEffect(() => {
    if (!active) {
      return;
    }
    const timer = window.setInterval(() => {
      load();
    }, POLL_MS);
    return () => window.clearInterval(timer);
  }, [active, load]);

  return (
    <main className="run-page">
      <header className="header">
        <a className="button" href="/" onClick={(event) => followLink(event, '/')}>
          Back to builds
        </a>
        <button type="button" className="button" onClick={onLogOut}>
          Log out
        </button>
      </header>

      {error && <p className="error">{error}</p>}
      {!run && !error && <p>Loading…</p>}

      {run && (
        <div className="run-layout">
          <aside className="run-overview">
            <h1>{workflowTitle(run)}</h1>
            <h2>Build overview</h2>
            <dl>
              <dt>Status</dt>
              <dd><StatusLabel run={run} /></dd>
              <dt>Run</dt>
              <dd>#{run.run_number}</dd>
              <dt>Branch</dt>
              <dd>{run.head_branch}</dd>
              <dt>Commit</dt>
              <dd>{run.head_sha.slice(0, 7)}</dd>
              <dt>Started by</dt>
              <dd>{run.actor?.login ?? 'Unknown'}</dd>
              <dt>Started</dt>
              <dd>{new Date(run.run_started_at ?? run.created_at).toLocaleString()}</dd>
              <dt>Duration</dt>
              <dd>
                {durationText(run.run_started_at ?? run.created_at, run.status === 'completed' ? run.updated_at : null)}
              </dd>
            </dl>
            <div className="row">
              {apkUrl && (
                <a className="button primary" href={apkUrl}>
                  Download APK
                </a>
              )}
              <a className="button" href={run.html_url} target="_blank" rel="noreferrer">
                Open on GitHub
              </a>
            </div>
          </aside>

          <section className="run-steps">
            <h2>Steps</h2>
            {run.status !== 'completed' && <RunProgress jobs={run.jobs ?? []} />}
            <ol className="steps" aria-label="Steps">
              {visibleJobs(run.jobs ?? []).flatMap((job) => (job.steps ?? []).map((step) => (
                <li key={`${job.id}-${step.number}`} className={step.status === 'in_progress' ? 'current' : undefined}>
                  <span>{step.name}</span>
                  <span className="step-meta">
                    {stepStatus(step)}
                    {step.started_at && ` · ${durationText(step.started_at, step.completed_at)}`}
                  </span>
                </li>
              )))}
            </ol>
            {log && (
              <>
                <h2>Log</h2>
                <pre className="run-log">{log}</pre>
              </>
            )}
          </section>
        </div>
      )}
    </main>
  );
}

function RunProgress({ jobs }: { jobs: Job[] }) {
  const progress = runProgress(jobs);
  return (
    <div className="progress">
      <p>{progressText(jobs)}</p>
      {progress.total > 0 && (
        <progress max={progress.total} value={progress.finished} aria-label="Build progress" />
      )}
    </div>
  );
}
