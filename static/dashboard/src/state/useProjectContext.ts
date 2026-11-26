import { useEffect, useState } from 'react';

type ProjectContextState = {
  loadState: 'loading' | 'ready' | 'error';
  projectKey: string | null;
  issueKey: string | null;
  moduleKey: string | null;
  errorMessage: string | null;
  reload: () => void;
};

export function useProjectContext(): ProjectContextState {
  const [attempt, setAttempt] = useState(0);
  const [context, setContext] = useState<ProjectContextState>({
    loadState: 'loading',
    projectKey: null,
    issueKey: null,
    moduleKey: null,
    errorMessage: null,
    reload: () => undefined
  });

  useEffect(() => {
    let active = true;

    setContext((current) => ({ ...current, loadState: 'loading', errorMessage: null }));
    void import('@forge/bridge')
      .then(({ view }) => view.getContext())
      .then((value) => {
        const moduleKey = typeof value.moduleKey === 'string' ? value.moduleKey : null;
        const projectKey = value.extension.project?.key;
        const issueKey = value.extension.issue?.key;
        if (typeof projectKey !== 'string' || !projectKey) {
          throw new Error('Could not determine the Jira project for this page.');
        }
        if (active) {
          setContext((current) => ({
            ...current,
            loadState: 'ready',
            projectKey,
            issueKey: typeof issueKey === 'string' ? issueKey : null,
            moduleKey,
            errorMessage: null
          }));
        }
      })
      .catch((error: unknown) => {
        if (active) {
          setContext({
            loadState: 'error',
            projectKey: null,
            issueKey: null,
            moduleKey: null,
            errorMessage: error instanceof Error ? error.message : 'Could not load Jira project context.',
            reload: () => undefined
          });
        }
      });

    return () => {
      active = false;
    };
  }, [attempt]);

  return { ...context, reload: () => setAttempt((value) => value + 1) };
}
