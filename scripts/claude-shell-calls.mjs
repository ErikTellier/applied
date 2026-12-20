// Reads a shell command (Git Bash or PowerShell) as the list of programs it calls, so the guard
// (scripts/claude-guard-rules.mjs) judges what runs and not what is only quoted: a commit message
// may speak of `--no-verify`. Adapted from template_nestangular's tools/shell-calls.mjs, with what
// that one left out: the command inside `sh -c "..."`, `powershell -Command`, `cmd /c`,
// `Invoke-Expression` and `$(...)` is read too, and the variables a call is given are kept. A
// reading, not a shell: what is hidden in a variable or built at run time is not seen.

// A here-document (`<<'E' ... E`): its quote, its mark, the rest of its first line, its body
const HERE_DOCUMENT = /<<-?\s*(['"]?)(\w+)\1([^\n]*)\n([\s\S]*?)\n?[\t ]*\2(?=\s|$)/gu;

// A PowerShell here-string (`@'...'@`): its quote, its body
const HERE_STRING = /@(['"])\r?\n([\s\S]*?)\r?\n\1@/gu;

// A command substitution without nested parentheses: `$(git rev-parse HEAD)`
const SUBSTITUTION = /\$\(([^()]*)\)/gu;

// A word (quoted parts, escapes and `2>&1` included), or what ends a call
const TOKEN = /(?:\d*>&\d+|"(?:[^"\\]|\\.)*"|'[^']*'|\\.|[^\s"'\\;&|])+|&&|\|\||[;&|\n]/gu;

// What ends a call and starts the next
const SEPARATOR = /^(?:&&|\|\||[;&|\n])$/u;

// A variable given to one call: `CI=1 git push`
const ASSIGNMENT = /^(\w+)=(.*)$/su;

// What stands before the program without being it: `exec`, `do`, `env`
const PREFIX = /^(?:exec|time|sudo|command|env|do|then|else|if|while|!|\{|\()$/u;

// The place a here-document's body is put aside under, in the words of its call
const ASIDE = /^__here_(\d+)__$/u;

// The shells whose option takes a whole command as its value: the option, by shell
const INNER_OPTION = new Map([
  ['sh', /^-\w*c$/u],
  ['bash', /^-\w*c$/u],
  ['zsh', /^-\w*c$/u],
  ['dash', /^-\w*c$/u],
  ['cmd', /^\/[ck]$/iu],
  ['powershell', /^-c(?:ommand)?$/iu],
  ['pwsh', /^-c(?:ommand)?$/iu],
]);

// The programs whose arguments are a command: PowerShell's evaluators
const EVALUATORS = new Set(['invoke-expression', 'iex']);

// How deep commands inside commands are read: far past any real use
const MAX_DEPTH = 4;

/**
 * unquoted
 *
 * Args:    word: a word as it is written
 * Returns: the word without its quotes, nor the parenthesis or brace of a sub-shell before it
 * Purpose: `"--no-verify"` and `--no-verify` are the same argument
 */
function unquoted(word) {
  return word.replaceAll(/["']/gu, '').replace(/^\$?[({]+(?=.)/u, '');
}

/**
 * programName
 *
 * Args:    program: the program as written, maybe a path
 * Returns: its name in lower case, without its folder nor `.exe`/`.cmd`
 * Purpose: `C:\x\target\release\applied.exe` and `applied` are the same program
 */
export function programName(program) {
  return program
    .replace(/^.*[\\/]/u, '')
    .replace(/\.(?:exe|cmd|bat|ps1)$/iu, '')
    .toLowerCase();
}

/**
 * toCall
 *
 * Args:    words: the words of one call
 *          bodies: the here-documents put aside
 * Returns: { program, args, input, env }: its name in lower case, its arguments, its
 *          here-documents, the variables set before it (`CI=1`)
 * Purpose: one call, in the form the guard reads
 */
function toCall(words, bodies) {
  const input = words.flatMap((word) => {
    const place = ASIDE.exec(word);

    return place === null ? [] : [bodies[Number(place[1])]];
  });

  const own = words.flatMap((word) => (ASIDE.test(word) ? [] : [unquoted(word)]));
  const env = {};
  let start = 0;

  while (start < own.length) {
    const assignment = ASSIGNMENT.exec(own[start]);

    if (assignment !== null) {
      env[assignment[1]] = assignment[2];
    } else if (own[start] !== '' && !PREFIX.test(own[start])) {
      break;
    }

    start += 1;
  }

  const [program = '', ...args] = own.slice(start);

  return { program: programName(program), args, input: input.join('\n'), env };
}

/**
 * innerCommand
 *
 * Args:    call: a call (toCall)
 * Returns: the command it runs in turn (`sh -c "git push -f"` runs `git push -f`), or null
 * Purpose: a forced push is as forced inside a shell as outside
 */
function innerCommand({ program, args }) {
  if (EVALUATORS.has(program)) {
    return args.join(' ');
  }

  const option = INNER_OPTION.get(program);
  const at = option === undefined ? -1 : args.findIndex((arg) => option.test(arg));

  return at === -1 ? null : args.slice(at + 1).join(' ');
}

/**
 * callsOf
 *
 * Args:    command: a shell command, on one line or several
 *          depth: how many shells deep it is (0 for Claude's own command)
 * Returns: the programs it calls, in order, each a { program, args, input, env }, the commands
 *          of the shells it starts and of its `$(...)` included after their own call
 * Purpose: what the guard judges, one call at a time
 */
export function callsOf(command, depth = 0) {
  const bodies = [];
  const substituted = [];

  const aside = (body) => {
    bodies.push(body);

    return ` __here_${bodies.length - 1}__ `;
  };

  const text = command
    .replaceAll(HERE_STRING, (_, _quote, body) => aside(body))
    .replaceAll(HERE_DOCUMENT, (_, ...groups) => `${aside(groups[3])}${groups[2]}`)
    .replaceAll(SUBSTITUTION, (whole, inner) => {
      substituted.push(inner);

      return whole.replaceAll(/[;&|]/gu, ' ');
    });

  const groups = [[]];

  for (const [token] of text.matchAll(TOKEN)) {
    if (SEPARATOR.test(token)) {
      groups.push([]);
    } else {
      groups.at(-1).push(token);
    }
  }

  const calls = [];

  for (const words of groups) {
    if (words.length === 0) {
      continue;
    }

    const call = toCall(words, bodies);
    const inner = innerCommand(call);
    calls.push(call);

    if (inner !== null && depth < MAX_DEPTH) {
      calls.push(...callsOf(inner, depth + 1));
    }
  }

  if (depth < MAX_DEPTH) {
    for (const inner of substituted) {
      calls.push(...callsOf(inner, depth + 1));
    }
  }

  return calls.filter((call) => call.program !== '');
}
