export interface ParsedArgs {
  command: string[];
  flags: Map<string, string[]>;
}

export function parseArgs(argv: string[]): ParsedArgs {
  const command: string[] = [];
  const flags = new Map<string, string[]>();

  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];

    if (!arg.startsWith('--')) {
      command.push(arg);
      continue;
    }

    const withoutPrefix = arg.slice(2);
    const equalsIndex = withoutPrefix.indexOf('=');
    const key = equalsIndex === -1 ? withoutPrefix : withoutPrefix.slice(0, equalsIndex);
    const inlineValue = equalsIndex === -1 ? undefined : withoutPrefix.slice(equalsIndex + 1);
    const next = argv[index + 1];
    const value =
      inlineValue ??
      (next && !next.startsWith('--')
        ? (() => {
            index += 1;
            return next;
          })()
        : 'true');

    const existing = flags.get(key) ?? [];
    existing.push(value);
    flags.set(key, existing);
  }

  return { command, flags };
}

export function getFlag(args: ParsedArgs, key: string): string | undefined {
  return args.flags.get(key)?.at(-1);
}

export function getRepeatedFlag(args: ParsedArgs, key: string): string[] {
  return args.flags.get(key) ?? [];
}
