const API = 'https://api.github.com';
const REPO = '/repos/Shubhamsdr3/bookish-app';
export type WorkflowFile = 'qa.yml' | 'release.yml';
export type BuildEnvironment = 'dev' | 'prod';
export type BuildFlavor = 'debug' | 'release';

export type QaBuildChoice = {
  environment: BuildEnvironment;
  flavor: BuildFlavor;
};

export type WorkflowRun = {
  id: number;
  name: string;
  run_number: number;
  head_branch: string;
  head_sha: string;
  status: string;
  conclusion: string | null;
  html_url: string;
  created_at: string;
  run_started_at?: string;
  updated_at?: string;
  path?: string;
  actor?: { login: string };
  workflow: WorkflowFile;
  jobs?: Job[];
};

export type JobStep = {
  number: number;
  name: string;
  status: string;
  conclusion: string | null;
  started_at?: string | null;
  completed_at?: string | null;
};

export type Job = {
  id: number;
  name: string;
  status: string;
  conclusion: string | null;
  started_at?: string | null;
  completed_at?: string | null;
  steps: JobStep[];
};

export class GitHubError extends Error {
  status: number;

  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

async function github<T>(token: string, path: string, options: RequestInit = {}): Promise<T> {
  const response = await fetch(`${API}${path}`, {
    cache: 'no-store',
    ...options,
    headers: {
      Accept: 'application/vnd.github+json',
      Authorization: `Bearer ${token}`,
      'X-GitHub-Api-Version': '2026-03-10',
      ...(options.body ? { 'Content-Type': 'application/json' } : {}),
    },
  });

  if (!response.ok) {
    let message = `GitHub returned ${response.status}.`;
    try {
      const body = await response.json();
      if (body.message) {
        message = body.message;
      }
    } catch {
      // GitHub sometimes returns an empty body.
    }
    throw new GitHubError(response.status, message);
  }

  if (response.status === 204) {
    return undefined as T;
  }
  return response.json();
}

export async function getSignedInUser(token: string): Promise<string> {
  const user = await github<{ login: string }>(token, '/user');
  return user.login;
}

type Installation = {
  id: number;
  account: { login: string } | null;
  permissions: { actions?: string };
};

type InstallationRepository = {
  name: string;
  owner: { login: string };
};

export async function canStartBuilds(token: string): Promise<boolean> {
  try {
    const appAllows = await appCanWriteActions(token);
    if (appAllows === false) {
      return false;
    }
    return hasWritePermission(token);
  } catch (error) {
    if (error instanceof GitHubError && (error.status === 403 || error.status === 404)) {
      return false;
    }
    throw error;
  }
}

async function appCanWriteActions(token: string): Promise<boolean | null> {
  try {
    const { installations } = await github<{ installations: Installation[] }>(token, '/user/installations?per_page=100');
    const installation = installations.find((item) => item.account?.login.toLowerCase() === 'shubhamsdr3');
    if (!installation || installation.permissions.actions !== 'write') {
      return false;
    }

    const { repositories } = await github<{ repositories: InstallationRepository[] }>(
      token,
      `/user/installations/${installation.id}/repositories?per_page=100`,
    );
    return repositories.some((repo) =>
      repo.name.toLowerCase() === 'bookish-app' && repo.owner.login.toLowerCase() === 'shubhamsdr3',
    );
  } catch (error) {
    if (error instanceof GitHubError && (error.status === 403 || error.status === 404)) {
      return null;
    }
    throw error;
  }
}

async function hasWritePermission(token: string): Promise<boolean> {
  const body = await github<{ data?: { repository?: { viewerPermission: string | null } | null } }>(
    token,
    '/graphql',
    {
      method: 'POST',
      body: JSON.stringify({
        query: 'query { repository(owner: "Shubhamsdr3", name: "bookish-app") { viewerPermission } }',
      }),
    },
  );
  const permission = body.data?.repository?.viewerPermission;
  return permission === 'WRITE' || permission === 'MAINTAIN' || permission === 'ADMIN';
}

export async function listBranches(token: string): Promise<string[]> {
  const branches = await github<{ name: string }[]>(token, `${REPO}/branches?per_page=100`);
  return branches.map((branch) => branch.name);
}

export async function listRuns(token: string, workflow: WorkflowFile): Promise<WorkflowRun[]> {
  const body = await github<{ workflow_runs: Omit<WorkflowRun, 'workflow'>[] }>(
    token,
    `${REPO}/actions/workflows/${workflow}/runs?per_page=10`,
  );
  const runs = body.workflow_runs.map((run) => ({ ...run, workflow }));
  return Promise.all(runs.map((run) => withJobs(token, run)));
}

export async function getRun(token: string, workflow: WorkflowFile, runId: number): Promise<WorkflowRun> {
  const run = await github<Omit<WorkflowRun, 'workflow'>>(token, `${REPO}/actions/runs/${runId}`);
  return withJobs(token, { ...run, workflow });
}

export async function getRunById(token: string, runId: number): Promise<WorkflowRun> {
  const run = await github<Omit<WorkflowRun, 'workflow'>>(token, `${REPO}/actions/runs/${runId}`);
  const workflow: WorkflowFile = run.path?.endsWith('release.yml') ? 'release.yml' : 'qa.yml';
  return { ...run, workflow, jobs: await listJobs(token, runId) };
}

export async function getJobLog(token: string, jobId: number): Promise<string> {
  const response = await fetch(`${API}${REPO}/actions/jobs/${jobId}/logs`, {
    cache: 'no-store',
    headers: {
      Accept: 'application/vnd.github+json',
      Authorization: `Bearer ${token}`,
      'X-GitHub-Api-Version': '2026-03-10',
    },
  });
  if (!response.ok) {
    throw new GitHubError(response.status, `GitHub returned ${response.status}.`);
  }
  return response.text();
}

export async function listJobs(token: string, runId: number): Promise<Job[]> {
  const body = await github<{ jobs: Job[] }>(token, `${REPO}/actions/runs/${runId}/jobs?per_page=100`);
  return body.jobs;
}

async function withJobs(token: string, run: WorkflowRun): Promise<WorkflowRun> {
  if (run.status === 'completed') {
    return run;
  }
  try {
    return { ...run, jobs: await listJobs(token, run.id) };
  } catch (error) {
    if (error instanceof GitHubError && error.status === 401) {
      throw error;
    }
    return run;
  }
}

export async function startWorkflow(
  token: string,
  workflow: WorkflowFile,
  branch: string,
  qa?: QaBuildChoice,
): Promise<number | null> {
  const payload = workflow === 'qa.yml' && qa
    ? { ref: branch, inputs: { environment: qa.environment, flavor: qa.flavor } }
    : { ref: branch };
  const body = await github<{ workflow_run_id: number } | undefined>(
    token,
    `${REPO}/actions/workflows/${workflow}/dispatches`,
    {
      method: 'POST',
      body: JSON.stringify(payload),
    },
  );
  return body?.workflow_run_id ?? null;
}

type Release = {
  tag_name: string;
  target_commitish: string;
  assets: { name: string; browser_download_url: string }[];
};

export async function findApkDownload(
  token: string,
  run: Pick<WorkflowRun, 'run_number' | 'head_sha'>,
): Promise<string | null> {
  const releases = await github<Release[]>(token, `${REPO}/releases?per_page=30`);
  const release = releases.find((item) =>
    item.tag_name.startsWith('qa-')
    && item.tag_name.endsWith(`-${run.run_number}`)
    && item.target_commitish === run.head_sha,
  );
  const apk = release?.assets.find((asset) => asset.name.endsWith('.apk'));
  return apk?.browser_download_url ?? null;
}
