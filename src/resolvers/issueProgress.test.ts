import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../services/bitbucket/client', () => ({
  createForgeClient: vi.fn()
}));
vi.mock('../services/bitbucket/pullRequests', () => ({
  listPullRequests: vi.fn()
}));
vi.mock('../services/bitbucket/commits', () => ({
  listCommits: vi.fn(),
  listPullRequestCommits: vi.fn()
}));
vi.mock('../services/bitbucket/pipelines', () => ({
  listPipelineRuns: vi.fn()
}));
vi.mock('../services/bitbucket/deployments', () => ({
  listDeployments: vi.fn()
}));
vi.mock('../services/jira/issues', () => ({
  fetchIssueStatuses: vi.fn()
}));
vi.mock('../services/config/mappings', () => ({
  listVisibleMappings: vi.fn()
}));
vi.mock('../services/bitbucket/pagination', () => ({
  mapInBatches: vi.fn(async (items: unknown[], _size: number, fn: (item: unknown) => Promise<unknown>) =>
    Promise.all(items.map(fn))
  )
}));

import { getIssueProgress } from './issueProgress';
import { createForgeClient } from '../services/bitbucket/client';
import { listPullRequests } from '../services/bitbucket/pullRequests';
import { listCommits, listPullRequestCommits } from '../services/bitbucket/commits';
import { listPipelineRuns } from '../services/bitbucket/pipelines';
import { listDeployments } from '../services/bitbucket/deployments';
import { fetchIssueStatuses } from '../services/jira/issues';
import { listVisibleMappings } from '../services/config/mappings';

describe('getIssueProgress', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(createForgeClient).mockResolvedValue({} as never);
    vi.mocked(fetchIssueStatuses).mockResolvedValue({ 'PICO-843': { name: 'In Progress', category: 'indeterminate' } });
    vi.mocked(listPullRequestCommits).mockResolvedValue([]);
  });

  it('returns mappingFound false when no visible mapping matches the project', async () => {
    vi.mocked(listVisibleMappings).mockResolvedValue({
      isAdmin: false,
      accountId: 'user-1',
      mappings: []
    } as never);

    const result = await getIssueProgress({ issueKey: 'PICO-843', projectKey: 'PICO' });

    expect(result).toEqual({
      ok: true,
      data: {
        issueKey: 'PICO-843',
        issueStatus: { name: 'In Progress', category: 'indeterminate' },
        mappingFound: false,
        pullRequests: [],
        commits: [],
        pipelines: [],
        deployments: []
      }
    });
  });

  it('returns issue-filtered Bitbucket progress for a mapped project', async () => {
    vi.mocked(listVisibleMappings).mockResolvedValue({
      isAdmin: false,
      accountId: 'user-1',
      mappings: [
        {
          id: 'map-1',
          enabled: true,
          projectId: '100',
          projectKey: 'PICO',
          projectName: 'PICO',
          workspaceId: 'ws-1',
          workspaceName: 'workspace',
          repositories: [{ id: 'repo-1', name: 'web', fullName: 'ws/web' }],
          sprintMode: 'none',
          boardId: '',
          boardName: '',
          sprintId: '',
          sprintName: '',
          viewers: []
        }
      ]
    } as never);
    vi.mocked(listPullRequests).mockResolvedValue([
      {
        id: '42',
        title: 'PICO-843 extend calendar',
        state: 'OPEN',
        author: 'Avery',
        sourceBranch: 'feature/PICO-843',
        targetBranch: 'main',
        createdOn: '2026-01-01T00:00:00.000Z',
        updatedOn: '2026-01-02T00:00:00.000Z',
        webUrl: 'https://bitbucket.org/ws/web/pull-requests/42',
        declinedBy: '',
        reviewers: [],
        approvedReviewers: [],
        jiraKeys: ['PICO-843']
      },
      {
        id: '99',
        title: 'Other work',
        state: 'OPEN',
        author: 'Sam',
        sourceBranch: 'feature/other',
        targetBranch: 'main',
        createdOn: '2026-01-01T00:00:00.000Z',
        updatedOn: '2026-01-02T00:00:00.000Z',
        webUrl: 'https://bitbucket.org/ws/web/pull-requests/99',
        declinedBy: '',
        reviewers: [],
        approvedReviewers: [],
        jiraKeys: ['PICO-999']
      }
    ] as never);
    vi.mocked(listCommits).mockResolvedValue([
      {
        hash: 'abc1234full',
        shortHash: 'abc1234',
        message: 'PICO-843 add weeks',
        jiraKeys: ['PICO-843'],
        author: 'Avery',
        date: '2026-01-02T00:00:00.000Z',
        webUrl: 'https://bitbucket.org/ws/web/commits/abc1234full'
      }
    ] as never);
    vi.mocked(listPipelineRuns).mockResolvedValue([
      {
        uuid: '{p1}',
        buildNumber: 7,
        status: 'SUCCESSFUL',
        branch: 'main',
        commitHash: 'abc1234full',
        trigger: 'PUSH',
        createdOn: '2026-01-02T01:00:00.000Z',
        completedOn: '2026-01-02T01:05:00.000Z',
        buildSeconds: 300,
        webUrl: 'https://bitbucket.org/ws/web/pipelines/7'
      }
    ] as never);
    vi.mocked(listDeployments).mockResolvedValue([
      {
        uuid: '{d1}',
        environment: 'staging',
        status: 'COMPLETED',
        commitHash: 'abc1234full',
        createdOn: '2026-01-02T02:00:00.000Z',
        webUrl: 'https://bitbucket.org/ws/web/deployments/1'
      }
    ] as never);

    const result = await getIssueProgress(
      { issueKey: 'PICO-843' },
      { extension: { project: { key: 'PICO' }, issue: { key: 'PICO-843' } } }
    );

    expect(result.ok).toBe(true);
    if (!result.ok) {
      return;
    }
    expect(result.data.mappingFound).toBe(true);
    expect(result.data.pullRequests).toHaveLength(1);
    expect(result.data.pullRequests[0].id).toBe('42');
    expect(result.data.pullRequests[0].repositoryName).toBe('web');
    expect(result.data.commits).toHaveLength(1);
    expect(result.data.pipelines).toHaveLength(1);
    expect(result.data.deployments).toHaveLength(1);
  });

  it('reads the issue key from extension context', async () => {
    vi.mocked(listVisibleMappings).mockResolvedValue({
      isAdmin: false,
      accountId: 'user-1',
      mappings: []
    } as never);
    vi.mocked(fetchIssueStatuses).mockResolvedValue({});

    const result = await getIssueProgress({}, { extension: { issue: { key: 'PICO-1' }, project: { key: 'PICO' } } });

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.data.issueKey).toBe('PICO-1');
    }
  });
});
