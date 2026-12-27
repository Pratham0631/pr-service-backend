export interface PullRequestMetadata {
  number: number;
  title: string;
  headSha: string;
  baseRef: string;
  htmlUrl: string;
}

export interface PullRequestFile {
  filename: string;
  status: string;
  additions: number;
  deletions: number;
  patch: string | null;
  previousFilename: string | null;
}

export interface FileListResult {
  files: PullRequestFile[];
  skippedEntries: number;
  truncated: boolean;
}

export interface IssueComment {
  id: number;
  body: string;
}

export interface GithubClient {
  getPullRequest(owner: string, repo: string, pullNumber: number): Promise<PullRequestMetadata>;
  listPullRequestFiles(owner: string, repo: string, pullNumber: number): Promise<FileListResult>;
  listIssueComments?(owner: string, repo: string, issueNumber: number): Promise<IssueComment[]>;
  createIssueComment?(owner: string, repo: string, issueNumber: number, body: string): Promise<void>;
  updateIssueComment?(owner: string, repo: string, commentId: number, body: string): Promise<void>;
}
