import { useEffect, useState, type MouseEvent } from 'react';

export function runPath(runId: number): string {
  return `/runs/${runId}`;
}

export function readRunId(pathname: string): number | null {
  const match = pathname.match(/^\/runs\/(\d+)\/?$/);
  return match ? Number(match[1]) : null;
}

export function navigate(path: string) {
  window.history.pushState({}, '', path);
  window.dispatchEvent(new PopStateEvent('popstate'));
}

export function usePathname(): string {
  const [pathname, setPathname] = useState(window.location.pathname);
  useEffect(() => {
    function onChange() {
      setPathname(window.location.pathname);
    }
    window.addEventListener('popstate', onChange);
    return () => window.removeEventListener('popstate', onChange);
  }, []);
  return pathname;
}

export function followLink(event: MouseEvent<HTMLAnchorElement>, path: string) {
  if (event.metaKey || event.ctrlKey || event.shiftKey || event.button !== 0) {
    return;
  }
  event.preventDefault();
  navigate(path);
}
