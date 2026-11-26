import { toFailureResult, type Result } from '../services/bitbucket/errors';
import { createForgeClient } from '../services/bitbucket/client';
import { listPullRequests } from '../services/bitbucket/pullRequests';
import { listCommits, listPullRequestCommits } from '../services/bitbucket/commits';
import { listPipelineRuns } from '../services/bitbucket/pipelines';
import { listDeployments } from '../services/bitbucket/deployments';
import { fetchIssueStatuses, type JiraStatus } from '../services/jira/issues';
import { listVisibleMappings } from '../services/config/mappings';
import { mapInBatches } from '../services/bitbucket/pagination';
import type { Commit } from '../models/commit';
import type { Deployment } from '../models/deployment';
import type { PipelineRun } from '../models/pipeline';
import type { PullRequest } from '../models/pullRequest';

const JIRA_KEY = /^[A-Z][A-Z0-9]+-\d+$/;

export type IssueRepositoryRef = {
  repositoryName: string;
  repositoryFullName: string;
};

export type IssuePullRequest = PullRequest & IssueRepositoryRef;
export type IssueCommit = Commit & IssueRepositoryRef;
export type IssuePipelineRun = PipelineRun & IssueRepositoryRef;
export type IssueDeployment = Deployment & IssueRepositoryRef;

export type IssueProgress = {
  issueKey: string;
  issueStatus: JiraStatus | null;
  mappingFound: boolean;
  pullRequests: IssuePullRequest[];
  commits: IssueCommit[];
  pipelines: IssuePipelineRun[];
  deployments: IssueDeployment[];
};

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' ? (value as Record<string, unknown>) : null;
}

function readIssueKey(payload: unknown, context: unknown): string {
  const payloadRecord = asRecord(payload);
  const payloadKey = payloadRecord && typeof payloadRecord.issueKey === 'string' ? payloadRecord.issueKey : '';
  if (JIRA_KEY.test(payloadKey)) {
    return payloadKey;
  }

  const contextRecord = asRecord(context);
  const extension = contextRecord ? asRecord(contextRecord.extension) : null;
  const issue = extension ? asRecord(extension.issue) : null;
  const contextKey = issue && typeof issue.key === 'string' ? issue.key : '';
  return JIRA_KEY.test(contextKey) ? contextKey : '';
}

function readProjectKey(payload: unknown, context: unknown): string {
  const payloadRecord = asRecord(payload);
  const payloadKey = payloadRecord && typeof payloadRecord.projectKey === 'string' ? payloadRecord.projectKey : '';
  if (payloadKey) {
    return payloadKey;
  }

  const contextRecord = asRecord(context);
  const extension = contextRecord ? asRecord(contextRecord.extension) : null;
  const project = extension ? asRecord(extension.project) : null;
  if (project && typeof project.key === 'string' && project.key) {
    return project.key;
  }
  if (project && typeof project.id === 'string' && project.id) {
    return project.id;
  }
  return '';
}

function hasIssueKey(keys: string[], issueKey: string): boolean {
  return keys.includes(issueKey);
}

function commitHashMatches(commitHash: string, hashes: Set<string>): boolean {
  if (!commitHash) {
    return false;
  }
  if (hashes.has(commitHash)) {
    return true;
  }
  for (const hash of hashes) {
    if (hash.startsWith(commitHash) || commitHash.startsWith(hash)) {
      return true;
    }
  }
  return false;
}

export async function getIssueProgress(payload: unknown, context?: unknown): Promise<Result<IssueProgress>> {
  try {
    const issueKey = readIssueKey(payload, context);
    if (!issueKey) {
      return {
        ok: false,
        status: 400,
        message: 'Could not determine the Jira issue key.',
        retryable: false
      };
    }

    const projectKey = readProjectKey(payload, context);
    const visible = await listVisibleMappings();
    const mapping = visible.mappings.find(
      (candidate) =>
        candidate.enabled &&
        (!projectKey || candidate.projectKey === projectKey || candidate.projectId === projectKey)
    );

    if (!mapping) {
      const issueStatuses = await fetchIssueStatuses([issueKey]).catch((): Record<string, JiraStatus> => ({}));
      return {
        ok: true,
        data: {
          issueKey,
          issueStatus: issueStatuses[issueKey] ?? null,
          mappingFound: false,
          pullRequests: [],
          commits: [],
          pipelines: [],
          deployments: []
        }
      };
    }

    const client = await createForgeClient();
    const repoResults = await mapInBatches(mapping.repositories, 2, async (repo) => {
      const repoRef: IssueRepositoryRef = {
        repositoryName: repo.name,
        repositoryFullName: repo.fullName
      };

      const [pullRequestsResult, commitsResult, pipelinesResult, deploymentsResult] = await Promise.allSettled([
        listPullRequests(mapping.workspaceId, repo.id, undefined, client, undefined, true),
        listCommits(mapping.workspaceId, repo.id, client),
        listPipelineRuns(mapping.workspaceId, repo.id, client),
        listDeployments(mapping.workspaceId, repo.id, client)
      ]);

      const pullRequests =
        pullRequestsResult.status === 'fulfilled'
          ? pullRequestsResult.value.filter((pr) => hasIssueKey(pr.jiraKeys, issueKey))
          : [];
      const repoCommits = commitsResult.status === 'fulfilled' ? commitsResult.value : [];
      const directCommits = repoCommits.filter((commit) => hasIssueKey(commit.jiraKeys, issueKey));

      const prCommitsNested = await mapInBatches(pullRequests, 2, (pr) =>
        listPullRequestCommits(mapping.workspaceId, repo.id, pr.id, client).catch(() => [])
      );
      const commitMap = new Map<string, IssueCommit>();
      for (const commit of [...directCommits, ...prCommitsNested.flat()]) {
        commitMap.set(commit.hash, { ...commit, ...repoRef });
      }

      const relatedHashes = new Set(commitMap.keys());
      const pipelines =
        pipelinesResult.status === 'fulfilled'
          ? pipelinesResult.value
              .filter((run) => commitHashMatches(run.commitHash, relatedHashes))
              .map((run) => ({ ...run, ...repoRef }))
          : [];
      const deployments =
        deploymentsResult.status === 'fulfilled'
          ? deploymentsResult.value
              .filter((deployment) => commitHashMatches(deployment.commitHash, relatedHashes))
              .map((deployment) => ({ ...deployment, ...repoRef }))
          : [];

      return {
        pullRequests: pullRequests.map((pr) => ({ ...pr, ...repoRef })),
        commits: Array.from(commitMap.values()).sort(
          (a, b) => new Date(b.date).getTime() - new Date(a.date).getTime()
        ),
        pipelines,
        deployments
      };
    });

    const issueStatuses = await fetchIssueStatuses([issueKey]).catch((): Record<string, JiraStatus> => ({}));
    const pullRequests = repoResults.flatMap((result) => result.pullRequests);
    const commits = repoResults
      .flatMap((result) => result.commits)
      .sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());
    const pipelines = repoResults
      .flatMap((result) => result.pipelines)
      .sort((a, b) => new Date(b.createdOn).getTime() - new Date(a.createdOn).getTime());
    const deployments = repoResults
      .flatMap((result) => result.deployments)
      .sort((a, b) => new Date(b.createdOn).getTime() - new Date(a.createdOn).getTime());

    return {
      ok: true,
      data: {
        issueKey,
        issueStatus: issueStatuses[issueKey] ?? null,
        mappingFound: true,
        pullRequests,
        commits,
        pipelines,
        deployments
      }
    };
  } catch (error) {
    console.error('getIssueProgress failed', error);
    return toFailureResult(error);
  }
}
