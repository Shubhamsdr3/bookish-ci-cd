import { describe, expect, it, vi } from 'vitest';
import { canStartBuilds, findApkDownload, listJobs, listRuns, startWorkflow } from '../src/github/githubApi';
import { runProgress } from '../src/github/runLabels';

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function mockAccess(options: { installed?: boolean; actions?: string; viewerPermission?: string }) {
  const { installed = true, actions = 'write', viewerPermission = 'ADMIN' } = options;
  return vi.fn(async (input: RequestInfo | URL) => {
    const url = String(input);
    if (url.includes('/user/installations?') || url.endsWith('/user/installations')) {
      return jsonResponse({
        installations: installed
          ? [{ id: 9, account: { login: 'Shubhamsdr3' }, permissions: { actions, metadata: 'read' } }]
          : [],
      });
    }
    if (url.includes('/user/installations/9/repositories')) {
      return jsonResponse({
        repositories: [{ name: 'bookish-app', owner: { login: 'Shubhamsdr3' } }],
      });
    }
    if (url.endsWith('/graphql')) {
      return jsonResponse({ data: { repository: { viewerPermission } } });
    }
    return jsonResponse({ message: 'Resource not accessible by integration' }, 403);
  });
}

describe('canStartBuilds', () => {
  it('allows write, maintain, and admin', async () => {
    for (const viewerPermission of ['WRITE', 'MAINTAIN', 'ADMIN']) {
      vi.stubGlobal('fetch', mockAccess({ viewerPermission }));
      await expect(canStartBuilds('token')).resolves.toBe(true);
    }
  });

  it('refuses read access', async () => {
    vi.stubGlobal('fetch', mockAccess({ viewerPermission: 'READ' }));
    await expect(canStartBuilds('token')).resolves.toBe(false);
  });

  it('refuses when the GitHub App is not installed', async () => {
    vi.stubGlobal('fetch', mockAccess({ installed: false }));
    await expect(canStartBuilds('token')).resolves.toBe(false);
  });

  it('refuses when the GitHub App cannot write Actions', async () => {
    vi.stubGlobal('fetch', mockAccess({ actions: 'read' }));
    await expect(canStartBuilds('token')).resolves.toBe(false);
  });

  it('allows a personal token when the account can write', async () => {
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('/user/installations')) {
        return jsonResponse({ message: 'Resource not accessible by personal access token' }, 403);
      }
      if (url.endsWith('/graphql')) {
        return jsonResponse({ data: { repository: { viewerPermission: 'ADMIN' } } });
      }
      return jsonResponse({ message: 'Not Found' }, 404);
    }));
    await expect(canStartBuilds('github_pat_example')).resolves.toBe(true);
  });
});

describe('startWorkflow', () => {
  it('starts the QA workflow on the chosen branch', async () => {
    const fetchMock = vi.fn(async () => jsonResponse({
      workflow_run_id: 42,
      run_url: 'https://api.github.com/repos/Shubhamsdr3/bookish-app/actions/runs/42',
      html_url: 'https://github.com/Shubhamsdr3/bookish-app/actions/runs/42',
    }));
    vi.stubGlobal('fetch', fetchMock);

    const runId = await startWorkflow('token', 'qa.yml', 'main', { environment: 'prod', flavor: 'debug' });

    expect(runId).toBe(42);
    const [url, options] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('https://api.github.com/repos/Shubhamsdr3/bookish-app/actions/workflows/qa.yml/dispatches');
    expect(options.method).toBe('POST');
    expect(JSON.parse(String(options.body))).toEqual({
      ref: 'main',
      inputs: { environment: 'prod', flavor: 'debug' },
    });
    expect((options.headers as Record<string, string>).Authorization).toBe('Bearer token');
  });

  it('starts the Play workflow without QA inputs', async () => {
    const fetchMock = vi.fn(async () => jsonResponse({ workflow_run_id: 8 }));
    vi.stubGlobal('fetch', fetchMock);

    await startWorkflow('token', 'release.yml', 'main');

    const [, options] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(JSON.parse(String(options.body))).toEqual({ ref: 'main' });
  });
});

describe('listRuns', () => {
  it('does not reuse a cached copy of the runs', async () => {
    const fetchMock = vi.fn(async (_input: RequestInfo | URL, _options?: RequestInit) => jsonResponse({
      workflow_runs: [{
        id: 11,
        name: 'QA',
        run_number: 6,
        head_branch: 'main',
        head_sha: 'abc',
        status: 'completed',
        conclusion: 'cancelled',
        html_url: 'https://github.com/Shubhamsdr3/bookish-app/actions/runs/11',
        created_at: '2026-12-23T15:35:53Z',
      }],
    }));
    vi.stubGlobal('fetch', fetchMock);

    const runs = await listRuns('token', 'qa.yml');

    expect(runs[0].conclusion).toBe('cancelled');
    expect(fetchMock.mock.calls[0][1]?.cache).toBe('no-store');
  });
});

describe('listJobs', () => {
  it('reads the jobs of a run', async () => {
    const jobs = [{ id: 1, name: 'Dev APK', status: 'in_progress', conclusion: null, steps: [] }];
    const fetchMock = vi.fn(async (_input: RequestInfo | URL) => jsonResponse({ jobs }));
    vi.stubGlobal('fetch', fetchMock);

    await expect(listJobs('token', 42)).resolves.toEqual(jobs);
    expect(String(fetchMock.mock.calls[0][0])).toBe(
      'https://api.github.com/repos/Shubhamsdr3/bookish-app/actions/runs/42/jobs?per_page=100',
    );
  });
});

describe('runProgress', () => {
  it('names the current step and counts finished steps', () => {
    const progress = runProgress([
      {
        id: 1,
        name: 'Dev APK',
        status: 'in_progress',
        conclusion: null,
        steps: [
          { number: 1, name: 'Set up job', status: 'completed', conclusion: 'success' },
          { number: 2, name: 'Build the dev APK', status: 'in_progress', conclusion: null },
          { number: 3, name: 'Publish the QA prerelease', status: 'pending', conclusion: null },
        ],
      },
    ]);

    expect(progress).toEqual({
      finished: 1,
      total: 3,
      current: 'Build the dev APK',
    });
  });

  it('leaves out skipped jobs', () => {
    const progress = runProgress([
      {
        id: 1,
        name: 'Play internal draft',
        status: 'in_progress',
        conclusion: null,
        steps: [{ number: 1, name: 'Set up job', status: 'in_progress', conclusion: null }],
      },
      {
        id: 2,
        name: 'TestFlight',
        status: 'completed',
        conclusion: 'skipped',
        steps: [],
      },
    ]);

    expect(progress.total).toBe(1);
    expect(progress.current).toBe('Set up job');
  });
});

describe('findApkDownload', () => {
  it('finds the APK from the matching QA release', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => jsonResponse([
      {
        tag_name: 'qa-prod-debug-4.0.2-15-5',
        target_commitish: 'abc123',
        assets: [{ name: 'app-prod-debug.apk', browser_download_url: 'https://example.com/app-prod-debug.apk' }],
      },
      {
        tag_name: 'qa-dev-release-4.0.2-15-4',
        target_commitish: 'abc123',
        assets: [{ name: 'app-dev-release.apk', browser_download_url: 'https://example.com/old.apk' }],
      },
    ])));

    const url = await findApkDownload('token', { run_number: 5, head_sha: 'abc123' });
    expect(url).toBe('https://example.com/app-prod-debug.apk');
  });

  it('returns nothing when the release is not published yet', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => jsonResponse([])));
    const url = await findApkDownload('token', { run_number: 5, head_sha: 'abc123' });
    expect(url).toBeNull();
  });
});
