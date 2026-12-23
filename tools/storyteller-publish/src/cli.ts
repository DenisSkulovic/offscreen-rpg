#!/usr/bin/env node
import { parseArgs } from './command-line.rules.js';
import {
  checkedLine,
  releaseRefusal,
  unexpected,
} from './publication/outcome.mapper.js';
import { createPublishServices } from './publish.module.js';

let args;
try {
  args = parseArgs(process.argv.slice(2));
} catch (error) {
  // Usage and argument errors are this command's own text.
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
}

if (args) {
  const { command, target, operator, sourceRef } = args;
  try {
    const { releaseTree, publication } = createPublishServices((line) => {
      console.log(line);
    });
    if (command === 'check') {
      const tree = await releaseTree.read(target);
      if (tree.ok) {
        for (const profile of tree.profiles) {
          console.log(checkedLine(profile));
        }
      } else {
        console.error(releaseRefusal(tree.error));
      }
      process.exitCode = tree.ok ? 0 : 1;
    } else {
      const result =
        command === 'publish'
          ? await publication.publish(target, { operator, sourceRef })
          : await publication[command](target, operator);
      if (result.refusal !== undefined) {
        console.error(result.refusal);
      }
      process.exitCode = result.settled ? 0 : 1;
    }
  } catch (error) {
    // Database-bearing paths: never the message, which can carry query parameters.
    console.error(unexpected(command, error).line);
    process.exitCode = 1;
  }
}
