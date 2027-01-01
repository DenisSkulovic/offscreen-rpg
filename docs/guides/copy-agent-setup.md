# Copy the agent setup into another project

**Type:** guide. **Task:** Give another repository the general agent rules, with or without the rules for our technologies. **Reader:** a contributor who starts or joins another project.

What is copied, and what the command refuses, is stated in the [harness requirements](../../.agents/REQUIREMENTS.md#core-stacks-and-project) (AH-48 to AH-61).

## Prerequisites

- A checkout of this repository with its packages installed and the agent files committed.
- The other repository on this computer, as a Git repository without uncommitted changes. A new one needs `git init` only.
- To run the tests of the copy there: Node.js 24 or later. The rules themselves need nothing.

## Steps

1. In this checkout, copy:

   ```sh
   node .agents/tools/copy-core.ts <path to the other repository>
   ```

   With `--with-stacks` the rules for TypeScript, NestJS, Next.js, PostgreSQL, Redis and Temporal come along. They link each other, so they come together or not at all.

   A file of the same name in the other repository is replaced, also the first time: its agent entry files, its pull request and issue templates, its Cursor hooks. `git diff` shows what was there; move what you want to keep to the project page.

2. In the other repository, fill in the project page, in the folder `.agents/project`. Name the product words first: the tests refuse a page without any. The general files link its headings, so keep all of them, in their order.

3. For a technology that has no rules yet, such as Python or Kafka, add a folder under `.agents/stacks/` and link its files on the project page, under What to load.

4. Install what the tests need. In a repository with npm:

   ```sh
   npm install --save-dev vitest yaml zod unified remark-parse remark-gfm remark-frontmatter remark-validate-links unified-engine
   ```

5. Run the tests of the setup:

   ```sh
   npx vitest run --config .agents/tools/vitest.config.ts
   ```

6. See that `.gitignore` names `node_modules`. Read `git status`, then commit.

To bring a copy up to date, repeat steps 1, 5 and 6. The command leaves `.agents/project/` alone and prints the commit to write under Core version. A change that you made to a general file in the copy is overwritten; `git diff` shows it. A file that this repository has deleted since stays in the copy.

## Result

The tests pass. A coding agent that starts in the other repository reads the agent entry and the project page.

## Troubleshooting

- **AH-51 fails:** a general file contains one of the product words you listed. If the word is an ordinary one, take it off the list.
- **AH-52 fails:** a file under `.agents/stacks/` or `.agents/project/` is not linked from the project page.
- **"Nothing was copied":** the message names the reason, and the other repository is unchanged.
- **The rules name a check that the project does not have,** such as a structure gate: the copy brings the rules, not these tools. Write `None yet` beside it on the project page.
