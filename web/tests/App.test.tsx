import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { App } from '../src/App';
import { saveToken } from '../src/auth/session';

type Handler = (url: string, options?: RequestInit) => Response | undefined;

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function mockGitHub(permission: string, extra?: Handler) {
  const fetchMock = vi.fn(async (input: RequestInfo | URL, options?: RequestInit) => {
    const url = String(input);
    if (extra) {
      const custom = extra(url, options);
      if (custom) return custom;
    }
    if (url === '/api/auth/token') {
      return jsonResponse({ error: 'No login is waiting.' }, 401);
    }
    if (url.endsWith('/user')) {
      return jsonResponse({ login: 'shubham' });
    }
    if (url.includes('/user/installations/9/repositories')) {
      return jsonResponse({
        repositories: [{ name: 'bookish-app', owner: { login: 'Shubhamsdr3' } }],
      });
    }
    if (url.includes('/user/installations')) {
      return jsonResponse({
        installations: [{ id: 9, account: { login: 'Shubhamsdr3' }, permissions: { actions: 'write' } }],
      });
    }
    if (url.endsWith('/graphql')) {
      return jsonResponse({ data: { repository: { viewerPermission: permission.toUpperCase() } } });
    }
    if (url.includes('/branches')) {
      return jsonResponse([{ name: 'feature' }, { name: 'main' }]);
    }
    if (/\/actions\/runs\/\d+$/.test(url)) {
      return jsonResponse({
        id: 7,
        name: 'QA',
        path: '.github/workflows/qa.yml',
        run_number: 1,
        head_branch: 'main',
        head_sha: 'abcdef123456',
        status: 'queued',
        conclusion: null,
        html_url: 'https://github.com/Shubhamsdr3/bookish-app/actions/runs/7',
        created_at: new Date().toISOString(),
        actor: { login: 'shubham' },
      });
    }
    if (url.includes('/actions/runs/') && url.includes('/jobs')) {
      return jsonResponse({ jobs: [] });
    }
    if (url.includes('/runs')) {
      return jsonResponse({ workflow_runs: [] });
    }
    if (url.includes('/releases')) {
      return jsonResponse([]);
    }
    if (url.endsWith('/dispatches')) {
      return jsonResponse({
        workflow_run_id: 7,
        run_url: 'https://api.github.com/repos/Shubhamsdr3/bookish-app/actions/runs/7',
        html_url: 'https://github.com/Shubhamsdr3/bookish-app/actions/runs/7',
      });
    }
    return jsonResponse({ message: 'Not Found' }, 404);
  });
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

describe('App', () => {
  it('shows the login page when nobody is signed in', async () => {
    mockGitHub('admin');
    render(<App />);
    expect(await screen.findByRole('link', { name: 'Login with GitHub' })).toHaveAttribute('href', '/api/auth/login');
    expect(screen.getByText('Start a QA build or a Play draft.')).toBeInTheDocument();
    expect(screen.getByLabelText('GitHub token')).toBeInTheDocument();
  });

  it('opens the dashboard after a pasted token', async () => {
    mockGitHub('admin');
    render(<App />);
    const user = userEvent.setup();
    await user.type(await screen.findByLabelText('GitHub token'), 'github_pat_example');
    await user.click(screen.getByRole('button', { name: 'Continue with token' }));
    expect(await screen.findByText('Signed in as shubham')).toBeInTheDocument();
    expect(sessionStorage.getItem('bookish-builds-token')).toBe('github_pat_example');
  });

  it('keeps the token from login for this tab', async () => {
    mockGitHub('admin', (url) => {
      if (url === '/api/auth/token') {
        return jsonResponse({ access_token: 'user-token' });
      }
      return undefined;
    });
    render(<App />);
    expect(await screen.findByText('Signed in as shubham')).toBeInTheDocument();
    expect(sessionStorage.getItem('bookish-builds-token')).toBe('user-token');
  });

  it('defaults the branch to main', async () => {
    saveToken('user-token');
    mockGitHub('admin');
    render(<App />);
    const picker = await screen.findByLabelText('Branch');
    await waitFor(() => expect(picker).toHaveValue('main'));
  });

  it('hides both start buttons without write access', async () => {
    saveToken('user-token');
    mockGitHub('read');
    render(<App />);
    expect(await screen.findByText('You need write access on bookish-app to start a build.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Start build' })).not.toBeInTheDocument();
  });

  it('starts a QA build with the chosen environment and flavor', async () => {
    saveToken('user-token');
    const fetchMock = mockGitHub('write');
    render(<App />);
    const user = userEvent.setup();
    await user.selectOptions(await screen.findByLabelText('Environment'), 'prod');
    await user.selectOptions(screen.getByLabelText('Flavor'), 'debug');
    await user.click(screen.getByRole('button', { name: 'Start build' }));
    await waitFor(() => {
      const dispatch = fetchMock.mock.calls.find(([url]) => String(url).endsWith('/workflows/qa.yml/dispatches'));
      expect(dispatch).toBeTruthy();
      expect(JSON.parse(String(dispatch?.[1]?.body))).toEqual({
        ref: 'main',
        inputs: { environment: 'prod', flavor: 'debug' },
      });
    });
  });

  it('locks Play internal draft to prod and release', async () => {
    saveToken('user-token');
    mockGitHub('write');
    render(<App />);
    const user = userEvent.setup();

    await user.selectOptions(await screen.findByLabelText('Workflow'), 'release.yml');
    expect(screen.getByLabelText('Environment')).toHaveValue('prod');
    expect(screen.getByLabelText('Environment')).toBeDisabled();
    expect(screen.getByLabelText('Flavor')).toHaveValue('release');
    expect(screen.getByLabelText('Flavor')).toBeDisabled();
  });

  it('asks before uploading a Play draft', async () => {
    saveToken('user-token');
    const fetchMock = mockGitHub('write');
    render(<App />);
    const user = userEvent.setup();

    await user.selectOptions(await screen.findByLabelText('Workflow'), 'release.yml');
    await user.click(screen.getByRole('button', { name: 'Start build' }));
    expect(screen.getByRole('dialog')).toHaveTextContent('branch main');
    expect(fetchMock.mock.calls.some(([url]) => String(url).endsWith('/workflows/release.yml/dispatches'))).toBe(false);

    await user.click(screen.getByRole('button', { name: 'Upload' }));
    await waitFor(() => {
      expect(fetchMock.mock.calls.some(([url]) => String(url).endsWith('/workflows/release.yml/dispatches'))).toBe(true);
    });
  });

  it('shows the current step of a running build', async () => {
    saveToken('user-token');
    mockGitHub('write', (url) => {
      if (url.includes('/workflows/qa.yml/runs')) {
        return jsonResponse({
          workflow_runs: [{
            id: 11,
            name: 'QA',
            run_number: 6,
            head_branch: 'main',
            head_sha: 'abc',
            status: 'in_progress',
            conclusion: null,
            html_url: 'https://github.com/Shubhamsdr3/bookish-app/actions/runs/11',
            created_at: new Date().toISOString(),
          }],
        });
      }
      if (url.endsWith('/actions/runs/11')) {
        return jsonResponse({
          id: 11,
          name: 'QA',
          path: '.github/workflows/qa.yml',
          run_number: 6,
          head_branch: 'main',
          head_sha: 'abc',
          status: 'in_progress',
          conclusion: null,
          html_url: 'https://github.com/Shubhamsdr3/bookish-app/actions/runs/11',
          created_at: new Date().toISOString(),
        });
      }
      if (url.includes('/actions/runs/11/jobs')) {
        return jsonResponse({
          jobs: [{
            id: 1,
            name: 'Dev APK',
            status: 'in_progress',
            conclusion: null,
            steps: [
              { number: 1, name: 'Set up job', status: 'completed', conclusion: 'success' },
              { number: 2, name: 'Build the dev APK', status: 'in_progress', conclusion: null },
              { number: 3, name: 'Publish the QA prerelease', status: 'pending', conclusion: null },
            ],
          }],
        });
      }
      return undefined;
    });
    render(<App />);
    const user = userEvent.setup();

    expect(await screen.findByText('Build the dev APK · 1 of 3 steps')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'View' })).toHaveAttribute('href', '/runs/11');
    await user.click(screen.getByRole('link', { name: 'View' }));
    expect(await screen.findByRole('heading', { name: 'Build overview' })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Recent runs' })).not.toBeInTheDocument();
    const steps = await screen.findByRole('list', { name: 'Steps' });
    expect(steps).toHaveTextContent('Set up job');
    expect(steps).toHaveTextContent('Build the dev APK');
    expect(steps).toHaveTextContent('Publish the QA prerelease');
  });

  it('opens a run page directly and returns to the landing page', async () => {
    window.history.pushState({}, '', '/runs/11');
    saveToken('user-token');
    mockGitHub('write', (url) => {
      if (url.endsWith('/actions/runs/11')) {
        return jsonResponse({
          id: 11,
          name: 'QA',
          path: '.github/workflows/qa.yml',
          run_number: 6,
          head_branch: 'main',
          head_sha: 'abcdef123456',
          status: 'completed',
          conclusion: 'cancelled',
          html_url: 'https://github.com/Shubhamsdr3/bookish-app/actions/runs/11',
          created_at: '2026-12-23T15:35:53Z',
          run_started_at: '2026-12-23T15:35:53Z',
          updated_at: '2026-12-23T15:39:10Z',
          actor: { login: 'Shubhamsdr3' },
        });
      }
      if (url.includes('/actions/runs/11/jobs')) {
        return jsonResponse({
          jobs: [{
            id: 1,
            name: 'Dev APK',
            status: 'completed',
            conclusion: 'cancelled',
            steps: [
              { number: 1, name: 'Build the dev APK', status: 'completed', conclusion: 'cancelled', started_at: '2026-12-23T15:36:46Z', completed_at: '2026-12-23T15:39:05Z' },
            ],
          }],
        });
      }
      return undefined;
    });
    render(<App />);
    const user = userEvent.setup();

    expect(await screen.findByRole('heading', { name: 'Build overview' })).toBeInTheDocument();
    expect(screen.getByText('Started by')).toBeInTheDocument();
    expect(screen.getByText('Shubhamsdr3')).toBeInTheDocument();
    expect(screen.getByText('abcdef1')).toBeInTheDocument();
    await user.click(screen.getByRole('link', { name: 'Back to builds' }));
    expect(await screen.findByRole('heading', { name: 'Recent runs' })).toBeInTheDocument();
    window.history.pushState({}, '', '/');
  });

  it('clears the token on log out', async () => {
    saveToken('user-token');
    mockGitHub('write', (url) => {
      if (url === '/api/auth/logout') {
        return new Response(null, { status: 204 });
      }
      return undefined;
    });
    render(<App />);
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Log out' }));
    expect(await screen.findByRole('link', { name: 'Login with GitHub' })).toBeInTheDocument();
    expect(sessionStorage.getItem('bookish-builds-token')).toBeNull();
  });
});
