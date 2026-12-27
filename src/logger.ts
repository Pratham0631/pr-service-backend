import { redactSecrets } from './redact.js';

export type LogLevel = 'debug' | 'info' | 'warn' | 'error';

export interface Logger {
  debug(message: string, extra?: Record<string, unknown>): void;
  info(message: string, extra?: Record<string, unknown>): void;
  warn(message: string, extra?: Record<string, unknown>): void;
  error(message: string, extra?: Record<string, unknown>): void;
}

const rank: Record<LogLevel, number> = {
  debug: 10,
  info: 20,
  warn: 30,
  error: 40,
};

function formatExtra(extra: Record<string, unknown> | undefined): string {
  if (!extra) return '';
  try {
    return ` ${redactSecrets(JSON.stringify(extra))}`;
  } catch {
    return ' [unserializable]';
  }
}

export function createLogger(level: LogLevel, write: (line: string) => void = (line) => console.log(line)): Logger {
  const log = (messageLevel: LogLevel, message: string, extra?: Record<string, unknown>) => {
    if (rank[messageLevel] < rank[level]) return;
    write(`${new Date().toISOString()} ${messageLevel} ${redactSecrets(message)}${formatExtra(extra)}`);
  };

  return {
    debug: (message, extra) => log('debug', message, extra),
    info: (message, extra) => log('info', message, extra),
    warn: (message, extra) => log('warn', message, extra),
    error: (message, extra) => log('error', message, extra),
  };
}
