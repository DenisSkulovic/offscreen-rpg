// What a shell text or a script runs: a test runner itself, or one of the three commands.

export const KINDS = ['test:unit', 'test:integration', 'test:e2e'];

// What starts a test runner. A shell, a hook or CI writes it bare; a program quotes it.
export const STARTS =
  /(?:^|\s)--test(?=[\s=]|$)|unit-test(?:-vitest)?\.mjs|\bvitest (?!--version)|\bplaywright test\b/mu;

export const withoutComments = (text) => text.replaceAll(/(?:^|\s)#.*$/gmu, '');

/** What a shell text names: the test commands, and the words after a package manager or Turbo. */
const wordsRun = (text) =>
  withoutComments(text)
    .split(/\n|&&|\|\||[;|]/u)
    .flatMap((command) => {
      const [, called = ''] =
        /\b(?:p?npm|yarn|turbo)\s(.*)$/u.exec(command) ?? [];
      return [
        ...(command.match(/\btest:(?:unit|integration|e2e)(?![\w:-])/gu) ?? []),
        ...called.split(/[\s"'`()]+/u),
      ];
    });

/** The test commands a shell text leads to, through every script it has a package manager or Turbo run. */
export function kindsRun(text, manifests, seen = new Set()) {
  const words = wordsRun(text);
  const called = words.filter((word) => {
    const first = !seen.has(word) && !KINDS.includes(word);
    seen.add(word);
    return first;
  });
  const found = new Set([
    ...words,
    ...manifests
      .flatMap(({ scripts }) =>
        called
          .filter((word) => Object.hasOwn(scripts, word))
          .map((word) => scripts[word]),
      )
      .flatMap((script) => kindsRun(script, manifests, seen)),
  ]);
  return KINDS.filter((kind) => found.has(kind));
}

/** Unit tests share no Turbo run with another task, which would slow their cases. */
export const besideProblems = (at, text) =>
  withoutComments(text)
    .split(/\n|&&|;/u)
    .filter((line) => /\bturbo\b/u.test(line) && /\btest:unit\b/u.test(line))
    .filter((line) => /\b(?:typecheck|lint)\b/u.test(line))
    .map(() => `${at}: runs unit tests beside other tasks`);
