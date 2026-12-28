const textField = (error: unknown, field: 'code' | 'name'): string | null => {
  if (typeof error !== 'object' || error === null || !(field in error)) return null;
  const value: unknown = Reflect.get(error, field);
  return typeof value === 'string' ? value : null;
};

/** The system error code, such as ENOENT. */
export const errorCode = (error: unknown): string | null => textField(error, 'code');

/** Logs only the kind of failure. Messages can contain local paths or keys. */
export const logFailure = (operation: string, error: unknown): void => {
  const kind = errorCode(error) ?? textField(error, 'name') ?? typeof error;
  console.error(`[ai-pattern] ${operation} failed: ${kind}`);
};
