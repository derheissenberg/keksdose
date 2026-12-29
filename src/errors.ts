/** Wrong usage or a missing precondition. The command line ends with exit code 2 and prints the message. */
export class UsageError extends Error {}

export const messageOf = (error: unknown): string => (error instanceof Error ? error.message : String(error));
