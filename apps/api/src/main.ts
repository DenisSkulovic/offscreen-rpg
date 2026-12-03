import { bootstrap, startupStage } from './bootstrap/bootstrap.js';
import {
  apiRuntimeLogger,
  classifyRuntimeError,
} from './runtime-logging.js';

void bootstrap().catch((error) => {
  apiRuntimeLogger.emit('api.runtime.startup_failed', {
    stage: startupStage,
    errorKind: classifyRuntimeError(error),
  });
  process.exitCode = 1;
});