import { loadConfig, resolveReviewSettings } from "../config.js";
import { resolveDirs } from "../paths.js";
import { cursorReviewExecutor, cursorReviewProbe } from "./cursor-review.js";
import { executeAnalysisTask } from "./analysis-tasks.js";

// Started only for a request already validated and saved by the parent runtime.
const dataDir = process.argv[2];
const id = process.argv[3];
if (!dataDir || !id || dataDir !== resolveDirs().dataDir) process.exitCode = 1;
else {
  const settings = resolveReviewSettings(loadConfig(resolveDirs().configDir).review, process.env);
  await executeAnalysisTask(dataDir, id, cursorReviewProbe(settings), cursorReviewExecutor(settings)).catch(() => { process.exitCode = 1; });
}
