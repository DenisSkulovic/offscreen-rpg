#!/usr/bin/env node
import { parseArgs } from './command-line.rules.js';
import { checkResult, unexpected } from './publication/outcome.mapper.js';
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
    let result: { settled: boolean; lines?: string; refusal?: string };
    if (command === 'check') {
      result = checkResult(await releaseTree.read(target));
    } else if (command === 'publish') {
      result = await publication.publish(target, { operator, sourceRef });
    } else {
      result = await publication[command](target, operator);
    }
    if (result.lines !== undefined) {
      console.log(result.lines);
    }
    if (result.refusal !== undefined) {
      console.error(result.refusal);
    }
    process.exitCode = result.settled ? 0 : 1;
  } catch (error) {
    // Database-bearing paths: never the message, which can carry query parameters.
    console.error(unexpected(command, error).line);
    process.exitCode = 1;
  }
}
