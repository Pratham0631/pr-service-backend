export class GithubApiError extends Error {
  readonly statusCode: number;
  readonly rateLimited: boolean;

  constructor(statusCode: number, message: string, rateLimited = false) {
    super(message);
    this.name = 'GithubApiError';
    this.statusCode = statusCode;
    this.rateLimited = rateLimited;
  }
}
