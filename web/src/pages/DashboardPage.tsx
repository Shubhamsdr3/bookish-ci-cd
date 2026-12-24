import { useCallback, useEffect, useState } from 'react';
import { BranchPicker } from '../components/BranchPicker';
import { ChoicePicker } from '../components/ChoicePicker';
import { ConfirmRelease } from '../components/ConfirmRelease';
import { StatusLabel } from '../components/StatusLabel';
import { followLink, navigate, runPath } from '../routes';
import {
  GitHubError,
  canStartBuilds,
  getSignedInUser,
  listBranches,
  listRuns,
  startWorkflow,
  type BuildEnvironment,
  type BuildFlavor,
  type WorkflowFile,
  type WorkflowRun,
} from '../github/githubApi';
import { progressText, startedAgo, workflowTitle } from '../github/runLabels';

type Props = {
  token: string;
  onLogOut: () => void;
  onExpired: () => void;
};

const POLL_MS = 5000;

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : 'Something went wrong.';
}

export function DashboardPage({ token, onLogOut, onExpired }: Props) {
  const [login, setLogin] = useState('');
  const [canStart, setCanStart] = useState(false);
  const [branches, setBranches] = useState<string[]>([]);
  const [branch, setBranch] = useState('main');
  const [workflow, setWorkflow] = useState<WorkflowFile>('qa.yml');
  const [environment, setEnvironment] = useState<BuildEnvironment>('dev');
  const [flavor, setFlavor] = useState<BuildFlavor>('release');
  const [runs, setRuns] = useState<WorkflowRun[]>([]);
  const [confirmingRelease, setConfirmingRelease] = useState(false);
  const [starting, setStarting] = useState(false);
  const [error, setError] = useState('');
  const [loaded, setLoaded] = useState(false);

  const reportError = useCallback((caught: unknown) => {
    if (caught instanceof GitHubError && caught.status === 401) {
      onExpired();
      return;
    }
    setError(errorMessage(caught));
  }, [onExpired]);

  const refreshRuns = useCallback(async () => {
    const [qaRuns, releaseRuns] = await Promise.all([
      listRuns(token, 'qa.yml'),
      listRuns(token, 'release.yml'),
    ]);
    const combined = [...qaRuns, ...releaseRuns].sort(
      (left, right) => new Date(right.created_at).getTime() - new Date(left.created_at).getTime(),
    );
    setRuns(combined);
  }, [token]);

  useEffect(() => {
    let active = true;
    async function load() {
      try {
        const user = await getSignedInUser(token);
        const [allowed, branchNames] = await Promise.all([
          canStartBuilds(token),
          listBranches(token),
        ]);
        if (!active) {
          return;
        }
        setLogin(user);
        setCanStart(allowed);
        setBranches(branchNames);
        setBranch(branchNames.includes('main') ? 'main' : (branchNames[0] ?? 'main'));
        await refreshRuns();
        if (active) {
          setLoaded(true);
        }
      } catch (caught) {
        if (active) {
          reportError(caught);
          setLoaded(true);
        }
      }
    }
    load();
    return () => {
      active = false;
    };
  }, [token, refreshRuns, reportError]);

  const hasActiveRun = runs.some((run) => run.status !== 'completed');

  useEffect(() => {
    if (!hasActiveRun) {
      return;
    }
    const timer = window.setInterval(() => {
      refreshRuns().catch(reportError);
    }, POLL_MS);
    return () => window.clearInterval(timer);
  }, [hasActiveRun, refreshRuns, reportError]);

  const playRelease = workflow === 'release.yml';

  function chooseWorkflow(next: string) {
    const selected = next === 'release.yml' ? 'release.yml' : 'qa.yml';
    setWorkflow(selected);
    if (selected === 'release.yml') {
      setEnvironment('prod');
      setFlavor('release');
    }
  }

  async function start() {
    setError('');
    setStarting(true);
    try {
      const runId = playRelease
        ? await startWorkflow(token, 'release.yml', branch)
        : await startWorkflow(token, 'qa.yml', branch, { environment, flavor });
      await refreshRuns();
      if (runId !== null) {
        navigate(runPath(runId));
      }
    } catch (caught) {
      reportError(caught);
    } finally {
      setStarting(false);
    }
  }

  if (!loaded) {
    return <main className="page">Loading…</main>;
  }

  return (
    <main className="page">
      <header className="header">
        <h1>Bookish Builds</h1>
        <div className="row">
          {login && <span>Signed in as {login}</span>}
          <button type="button" className="button" onClick={onLogOut}>
            Log out
          </button>
        </div>
      </header>

      {error && <p className="error">{error}</p>}

      {login && !canStart && (
        <p className="notice">You need write access on bookish-app to start a build.</p>
      )}

      {login && (
        <>
          <section className="build-form">
            <h2>Start a build</h2>
            <BranchPicker branches={branches} value={branch} onChange={setBranch} />
            <ChoicePicker
              label="Workflow"
              value={workflow}
              options={[
                { value: 'qa.yml', label: 'QA build' },
                { value: 'release.yml', label: 'Play internal draft' },
              ]}
              onChange={chooseWorkflow}
            />
            <ChoicePicker
              label="Environment"
              value={playRelease ? 'prod' : environment}
              disabled={playRelease}
              options={[
                { value: 'dev', label: 'dev' },
                { value: 'prod', label: 'prod' },
              ]}
              onChange={(value) => setEnvironment(value === 'prod' ? 'prod' : 'dev')}
            />
            <ChoicePicker
              label="Flavor"
              value={playRelease ? 'release' : flavor}
              disabled={playRelease}
              options={[
                { value: 'debug', label: 'debug' },
                { value: 'release', label: 'release' },
              ]}
              onChange={(value) => setFlavor(value === 'debug' ? 'debug' : 'release')}
            />
            {playRelease && <p className="hint">Play internal draft always uses prod and release.</p>}
            {canStart && (
              <button
                type="button"
                className="button primary"
                disabled={starting}
                onClick={() => (playRelease ? setConfirmingRelease(true) : start())}
              >
                {starting ? 'Starting…' : 'Start build'}
              </button>
            )}
          </section>

          <section className="runs">
            <h2>Recent runs</h2>
            {runs.length === 0 && <p>No runs yet.</p>}
            <ul>
              {runs.map((run) => (
                <li key={run.id}>
                  <span>{workflowTitle(run)}</span>
                  <span>{run.head_branch}</span>
                  <span>
                    <StatusLabel run={run} />
                    {run.status !== 'completed' && progressText(run.jobs) && (
                      <span className="progress-text">{progressText(run.jobs)}</span>
                    )}
                  </span>
                  <span>{startedAgo(run.created_at)}</span>
                  <a
                    className="button"
                    href={runPath(run.id)}
                    onClick={(event) => followLink(event, runPath(run.id))}
                  >
                    View
                  </a>
                </li>
              ))}
            </ul>
          </section>
        </>
      )}

      {confirmingRelease && (
        <ConfirmRelease
          branch={branch}
          onCancel={() => setConfirmingRelease(false)}
          onConfirm={() => {
            setConfirmingRelease(false);
            start();
          }}
        />
      )}
    </main>
  );
}
