import { commandMatches } from './scorer.js';

type Argument = string | { assignment: string };
export type CommandTokens = (Argument | null | { file: string } | { unknown: true })[];
type HereDocument = { delimiter: string; quoted: boolean; stripTabs: boolean };

// Remove continuations before token recognition, never in single quotes, comments
// or a pending document. A quoted backslash consumes its partner first.
function joined(source: string, i: number) {
  while (source.startsWith('\\\n', i)) i += 2;
  return i;
}

// Unquoted delimiters allow simple literal dollar forms. Consume only this
// atom so continuations in later quotes, comments and bodies stay untouched.
function delimiterAtom(command: string, start: number) {
  const open = command[start];
  if (open !== '{' && open !== '[') return null;
  const close = open === '{' ? '}' : ']';
  const allowed = open === '{' ? /[\w.:+%#?=/-]/ : /[\w.:*+%/-]/;
  let content = '';
  let i = start;
  while ((i = joined(command, i + 1)) < command.length) {
    const char = command[i]!;
    if (char === close) return content ? { word: '$' + open + content + close, end: i } : null;
    if (!allowed.test(char)) return null;
    content += char;
  }
  return null;
}

function commandWord(command: string, start: number, delimiter: boolean) {
  let word = '';
  let quote = '';
  let quoted = false;
  let assignment = false;
  let i = start;
  for (; i < command.length; i++) {
    if (quote !== "'") i = joined(command, i);
    if (i === command.length) break;
    const char = command[i]!;
    const lookahead = char === '$' && quote !== "'" ? joined(command, i + 1) : i + 1;
    const next = command[lookahead];
    if (!quote && ' \t\n;&|<>'.includes(char)) break;
    // A here-document delimiter undergoes quote removal, not expansion.
    // Leave special quoting and nested shell syntax outside the literal grammar.
    if (quote !== "'") {
      if (!quote && char === '$' && (next === "'" || next === '"')) return null;
      if (char === '\\' && !next) return null;
      const expansion = char === '$' && next && '([{'.includes(next);
      if ((expansion || char === '`') && !delimiter) return null;
      if (delimiter && !quote && char === '`') return null;
      if (delimiter && !quote && expansion) {
        const atom = delimiterAtom(command, lookahead);
        if (!atom) return null;
        word += atom.word;
        i = atom.end;
        continue;
      }
    }
    if (char === '\\' && quote !== "'" && next !== undefined && (!quote || '"\\$`'.includes(next))) {
      word += next;
      quoted = true;
      i++;
    } else if (quote) {
      if (char === quote) quote = '';
      else word += char;
    } else if (char === '"' || char === "'") {
      quote = char;
      quoted = true;
    } else if ('()'.includes(char)) {
      return null;
    } else {
      if (!quoted && char === '=' && /^[A-Za-z_]\w*$/.test(word)) assignment = true;
      word += char;
    }
  }
  return quote || (!word && !quoted) ? null : { word, assignment, quoted, end: i };
}

const REDIRECTS = new Set(['<', '>', '<<<', '<<-', '<<', '<>', '<&', '>>', '>&', '>|', '&>', '&>>']);

function redirectAt(command: string, start: number) {
  let operator = '';
  let i = start;
  while (i < command.length && operator.length < 3 && '<>&|-'.includes(command[i]!)) {
    const candidate = operator + command[i];
    if (candidate !== '&' && !REDIRECTS.has(candidate)) break;
    operator = candidate;
    i = joined(command, i + 1);
  }
  return REDIRECTS.has(operator) ? { operator, end: i } : null;
}

// A newline starts all pending bodies in lexical order. Bash can recognize
// a delimiter assembled from fragments. Dash needs a whole delimiter.
function afterDocuments(command: string, start: number, documents: HereDocument[], shell: string) {
  let i = start;
  for (const { delimiter, quoted, stripTabs } of documents) {
    let line = '';
    let continued = false;
    for (;;) {
      if (i >= command.length) return -1;
      const end = command.indexOf('\n', i);
      const part = command.slice(i, end < 0 ? command.length : end);
      i = end < 0 ? command.length : end + 1;
      let slashes = 0;
      while (part[part.length - slashes - 1] === '\\') slashes++;
      if (!quoted && end >= 0 && slashes % 2) {
        line += part.slice(0, -1);
        continued = true;
        continue;
      }
      const raw = line + part;
      const stripped = stripTabs ? raw.replace(/^\t+/, '') : raw;
      const bash = raw === delimiter || stripped === delimiter;
      const dash = !line && stripped === delimiter;
      if (shell !== 'bash' && shell !== 'dash' && (bash !== dash || (continued && bash))) return -1;
      if (shell === 'dash' ? dash : bash) break;
      line = '';
      continued = false;
    }
  }
  return i;
}

export function tokenizeCommand(command: string, shell = 'bash'): CommandTokens {
  const tokens: CommandTokens = [];
  const documents: HereDocument[] = [];
  let complete = 0;
  let redirect = '';
  const unknown = (): CommandTokens => [...tokens.filter((token, index) =>
    index < complete || (token !== null && typeof token === 'object' && 'file' in token)), { unknown: true }];
  let i = 0;
  while ((i = joined(command, i)) < command.length) {
    const char = command[i]!;
    if (char === ' ' || char === '\t') { i++; continue; }
    if (char === '#') {
      const end = command.indexOf('\n', i);
      if (end < 0) break;
      i = end;
      continue;
    }
    if (!redirect) {
      const op = redirectAt(command, i);
      if (op) {
        redirect = op.operator;
        i = op.end;
        continue;
      }
      if (';&|\n'.includes(char)) {
        tokens.push(null);
        i++;
        if (char === '\n' && documents.length) {
          i = afterDocuments(command, i, documents, shell);
          if (i < 0) return unknown();
          documents.length = 0;
        }
        if (!documents.length) complete = tokens.length;
        continue;
      }
    }
    const delimiter = redirect === '<<' || redirect === '<<-';
    const result = commandWord(command, i, delimiter);
    if (!result) return unknown();
    i = result.end;
    const { word, quoted, assignment } = result;
    if (!redirect) {
      if (!quoted && /^\d+$/.test(word) && (command[i] === '>' || command[i] === '<')) continue;
      tokens.push(assignment ? { assignment: word } : word);
    } else if (delimiter) {
      documents.push({ delimiter: word, quoted, stripTabs: redirect === '<<-' });
    } else if (redirect !== '<<<') tokens.push({ file: word });
    redirect = '';
  }
  return documents.length || redirect ? unknown() : tokens;
}

const WRAPPERS = new Set(['node', 'nodejs', 'npx', 'env', 'time', 'sudo', 'nice', 'xargs',
  'timeout', 'nohup', 'stdbuf', 'exec', 'command', 'setsid', 'ionice']);
const SHELLS = new Set(['sh', 'bash', 'zsh', 'dash', 'ksh']);
const MAX_SHELL_DEPTH = 5;
const basename = (token: string) => token.slice(token.lastIndexOf('/') + 1);

type Segment = {
  kind: 'script' | 'installed' | 'suite' | 'data' | 'unobserved';
  executable: string | null; verbs: string[]; assignments: string[];
};
const data = (assignments: string[], kind: 'data' | 'unobserved' = 'data'): Segment =>
  ({ kind, executable: null, verbs: [], assignments });

export function commandSegments(args: CommandTokens, runtime?: string, depth = 0): Segment[] {
  const commands: Segment[] = [];
  const files: string[] = [];
  let words: Argument[] = [];
  for (const token of args) {
    if (token === null) {
      if (words.length) commands.push(...parseSegment(words, runtime, depth));
      words = [];
    } else if (typeof token === 'string' || 'assignment' in token) words.push(token);
    else if ('file' in token) files.push(token.file);
    else commands.push(data([], 'unobserved'));
  }
  if (words.length) commands.push(...parseSegment(words, runtime, depth));
  if (files.length) commands.push(data(files));
  return commands;
}

// Unknown options can turn the next word into data, e.g. node -e or command -v.
function wrapperOption(wrapper: string, token: string) {
  return (wrapper === 'env' && token === '-i') ||
    (wrapper === 'timeout' && /^(--signal|--kill-after)=.+$/.test(token)) ||
    (wrapper === 'stdbuf' && /^-[ioe]\w+$/.test(token)) ||
    ((wrapper === 'node' || wrapper === 'nodejs') && token === '--enable-source-maps');
}

function parseSegment(words: Argument[], runtime: string | undefined, depth: number): Segment[] {
  const tokens = words.map((word) => typeof word === 'string' ? word : word.assignment);
  const unknown = () => [data(tokens, 'unobserved')];
  const assignments: string[] = [];
  let index = 0;
  while (typeof words[index] === 'object') assignments.push(tokens[index++]!);
  while (index < tokens.length) {
    if (tokens[index]!.includes('$')) return unknown();
    const wrapper = basename(tokens[index]!);
    if (!WRAPPERS.has(wrapper)) break;
    index++;
    while (tokens[index]?.startsWith('-')) {
      const token = tokens[index++]!;
      if (token === '--') break;
      if (!wrapperOption(wrapper, token)) return unknown();
    }
    if (wrapper === 'env') {
      // env sees decoded argv. Only the shell itself needs an unquoted assignment prefix.
      while (tokens[index]?.includes('=')) assignments.push(tokens[index++]!);
    }
    if (wrapper === 'timeout' && !/^\d+(\.\d+)?[smhd]?$/.test(tokens[index++] ?? '')) return unknown();
    if (wrapper === 'node' || wrapper === 'nodejs') {
      if (!/\.(mjs|cjs|js)$/.test(tokens[index] ?? '')) return unknown();
      break;
    }
  }
  const executable = tokens[index];
  if (!executable || executable.startsWith('-') || /[$`\n*?[\]]/.test(executable)) return unknown();
  const name = basename(executable);
  const args = tokens.slice(index + 1);
  if (SHELLS.has(name)) {
    const option = args.findIndex((arg) => !/^-[eluxi]+$/.test(arg));
    if (option < 0 || !/^-[eluxi]*c[eluxi]*$/.test(args[option]!)) return [data(tokens)];
    const payload = args[option + 1];
    if (payload === undefined || payload.includes('$') || depth >= MAX_SHELL_DEPTH) return unknown();
    const commands = commandSegments(tokenizeCommand(payload, name), runtime, depth + 1);
    if (assignments.length) commands.push(data(assignments));
    return commands;
  }
  if (name === 'suite.cjs') return [{ kind: 'suite', executable, verbs: args, assignments }];
  if (name === 'prospec' || name === 'prospec.exe')
    return [{ kind: 'installed', executable, verbs: tokens.slice(index), assignments }];
  if (!/\.(mjs|cjs|js)$/.test(name)) return [data(tokens)];
  if (runtime && executable !== runtime) return unknown();
  return [{ kind: 'script', executable, verbs: withoutOutputFlags(args), assignments }];
}

// Commander accepts global output flags before or between subcommands.
function withoutOutputFlags(args: string[]) {
  const separator = args.indexOf('--');
  return args.filter((arg, i) => (separator >= 0 && i >= separator) || !/^(?:-q+|--quiet|--verbose)$/.test(arg));
}

// Installed executables can violate a policy without certifying a frozen CLI invocation.
export function nativeAttemptMatches({ kind, verbs }: Segment, policy: string) {
  if (kind !== 'installed' && kind !== 'script') return false;
  return commandMatches(kind === 'installed' ? withoutOutputFlags(verbs.slice(1)) : verbs, policy);
}
