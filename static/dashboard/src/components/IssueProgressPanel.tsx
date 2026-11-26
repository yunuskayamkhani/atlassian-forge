import { useCallback, useEffect, useState } from 'react';
import { fetchIssueProgress } from '../api/jira';
import type { IssueProgress } from '../types/models';
import { openLink } from '../util/openLink';
import { EmptyState } from './EmptyState';

type Props = {
  issueKey: string | null;
  projectKey: string | null;
};

function formatDate(value: string): string {
  if (!value) {
    return 'â€”';
  }
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? 'â€”' : date.toLocaleDateString();
}

function prStateLabel(state: string): string {
  return state || 'UNKNOWN';
}

function statusClass(category: string): string {
  if (category === 'done') {
    return 'jira-cat-done';
  }
  if (category === 'indeterminate') {
    return 'jira-cat-indeterminate';
  }
  return 'jira-cat-new';
}

export function IssueProgressPanel({ issueKey, projectKey }: Props) {
  const [status, setStatus] = useState<'loading' | 'loaded' | 'error'>('loading');
  const [data, setData] = useState<IssueProgress | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [retryable, setRetryable] = useState(false);

  const load = useCallback(async () => {
    if (!issueKey) {
      setStatus('error');
      setError('Could not determine the Jira issue key for this panel.');
      setRetryable(false);
      return;
    }

    setStatus('loading');
    setError(null);
    const result = await fetchIssueProgress(issueKey, projectKey);
    if (result.ok) {
      setData(result.data);
      setStatus('loaded');
      return;
    }

    setError(result.message);
    setRetryable(result.retryable);
    setStatus('error');
  }, [issueKey, projectKey]);

  useEffect(() => {
    void load();
  }, [load]);

  return (
    <div className="issue-progress-panel">
      <div className="issue-progress-header">
        <div>
          <p className="eyebrow">BITBUCKET PROGRESS</p>
          <h2 className="issue-progress-title">{issueKey ?? 'Issue'}</h2>
        </div>
        <button type="button" className="refresh-button" onClick={() => void load()} disabled={status === 'loading'}>
          Refresh
        </button>
      </div>

      {status === 'loading' ? <div className="skeleton section-skeleton" aria-label="Loading issue progress" /> : null}

      {status === 'error' ? (
        <div className="banner banner-warning" role="status">
          <span>{error ?? 'Unable to load issue progress.'}</span>
          {retryable ? (
            <button type="button" className="refresh-button" onClick={() => void load()}>
              Retry
            </button>
          ) : null}
        </div>
      ) : null}

      {status === 'loaded' && data && !data.mappingFound ? (
        <EmptyState
          title="No mapped Bitbucket data"
          message="This Jira project is not enabled for your account in the Bitbucket Engineering dashboard mapping."
        />
      ) : null}

      {status === 'loaded' && data && data.mappingFound ? (
        <div className="issue-progress-content">
          <div className="issue-progress-summary">
            <div className="mini-metric">
              <h3>Jira status</h3>
              {data.issueStatus ? (
                <span className={`jira-status ${statusClass(data.issueStatus.category)}`}>
                  {data.issueStatus.name}
                </span>
              ) : (
                <p className="muted">â€”</p>
              )}
            </div>
            <div className="mini-metric">
              <h3>Pull requests</h3>
              <p>{data.pullRequests.length}</p>
            </div>
            <div className="mini-metric">
              <h3>Commits</h3>
              <p>{data.commits.length}</p>
            </div>
            <div className="mini-metric">
              <h3>Pipelines</h3>
              <p>{data.pipelines.length}</p>
            </div>
            <div className="mini-metric">
              <h3>Deployments</h3>
              <p>{data.deployments.length}</p>
            </div>
          </div>

          <section className="issue-progress-section">
            <h3>Pull requests</h3>
            {data.pullRequests.length === 0 ? (
              <p className="muted">No related pull requests found.</p>
            ) : (
              <div className="table-wrap">
                <table>
                  <caption className="sr-only">Related pull requests</caption>
                  <thead>
                    <tr>
                      <th>PR</th>
                      <th>Repository</th>
                      <th>Status</th>
                      <th>Author</th>
                      <th>Updated</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.pullRequests.map((pr) => (
                      <tr key={`${pr.repositoryFullName}-${pr.id}`}>
                        <td>
                          {pr.webUrl ? (
                            <button type="button" className="link-button" onClick={() => void openLink(pr.webUrl)}>
                              #{pr.id} {pr.title}
                            </button>
                          ) : (
                            <span>#{pr.id} {pr.title}</span>
                          )}
                        </td>
                        <td>{pr.repositoryName}</td>
                        <td>
                          <span className={`pr-status pr-status-${pr.state.toLowerCase()}`}>{prStateLabel(pr.state)}</span>
                        </td>
                        <td>{pr.author || 'â€”'}</td>
                        <td>{formatDate(pr.updatedOn)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          <section className="issue-progress-section">
            <h3>Commits</h3>
            {data.commits.length === 0 ? (
              <p className="muted">No related commits found.</p>
            ) : (
              <div className="table-wrap">
                <table>
                  <caption className="sr-only">Related commits</caption>
                  <thead>
                    <tr>
                      <th>Commit</th>
                      <th>Repository</th>
                      <th>Author</th>
                      <th>Date</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.commits.map((commit) => (
                      <tr key={`${commit.repositoryFullName}-${commit.hash}`}>
                        <td>
                          {commit.webUrl ? (
                            <button type="button" className="link-button" onClick={() => void openLink(commit.webUrl)}>
                              <code>{commit.shortHash}</code> {commit.message}
                            </button>
                          ) : (
                            <span><code>{commit.shortHash}</code> {commit.message}</span>
                          )}
                        </td>
                        <td>{commit.repositoryName}</td>
                        <td>{commit.author || 'â€”'}</td>
                        <td>{formatDate(commit.date)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          <section className="issue-progress-section">
            <h3>Pipelines</h3>
            {data.pipelines.length === 0 ? (
              <p className="muted">No related pipeline runs found.</p>
            ) : (
              <div className="table-wrap">
                <table>
                  <caption className="sr-only">Related pipelines</caption>
                  <thead>
                    <tr>
                      <th>Pipeline</th>
                      <th>Repository</th>
                      <th>Status</th>
                      <th>Created</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.pipelines.map((run) => (
                      <tr key={`${run.repositoryFullName}-${run.uuid}`}>
                        <td>
                          {run.webUrl ? (
                            <button type="button" className="link-button" onClick={() => void openLink(run.webUrl)}>
                              #{run.buildNumber ?? '—'} {run.branch || run.commitHash.slice(0, 7) || '—'}
                            </button>
                          ) : (
                            <span>#{run.buildNumber ?? '—'} {run.branch || run.commitHash.slice(0, 7) || '—'}</span>
                          )}
                        </td>
                        <td>{run.repositoryName}</td>
                        <td>{run.status}</td>
                        <td>{formatDate(run.createdOn)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          <section className="issue-progress-section">
            <h3>Deployments</h3>
            {data.deployments.length === 0 ? (
              <p className="muted">No related deployments found.</p>
            ) : (
              <div className="table-wrap">
                <table>
                  <caption className="sr-only">Related deployments</caption>
                  <thead>
                    <tr>
                      <th>Environment</th>
                      <th>Repository</th>
                      <th>Status</th>
                      <th>Date</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.deployments.map((deployment) => (
                      <tr key={`${deployment.repositoryFullName}-${deployment.uuid}`}>
                        <td>{deployment.environment || '—'}</td>
                        <td>{deployment.repositoryName}</td>
                        <td>{deployment.status}</td>
                        <td>{formatDate(deployment.createdOn)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </div>
      ) : null}
    </div>
  );
}
