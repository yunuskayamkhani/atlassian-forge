import { invokeResult } from './invokeResult';
import type { IssueProgress, JiraStatus, Result } from '../types/models';

export function fetchIssueStatuses(keys: string[]): Promise<Result<Record<string, JiraStatus>>> {
  return invokeResult<Record<string, JiraStatus>>('getIssueStatuses', { keys });
}

export function fetchIssueProgress(
  issueKey: string,
  projectKey?: string | null
): Promise<Result<IssueProgress>> {
  return invokeResult<IssueProgress>('getIssueProgress', {
    issueKey,
    ...(projectKey ? { projectKey } : {})
  });
}
