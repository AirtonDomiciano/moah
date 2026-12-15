import fs from "node:fs";
import path from "node:path";
import { isIgnoredWatchRelative } from "../../domain/discovery.js";

export function startDiscoveryWatch(root: string, onRelative: (relativePath: string) => void): { stop: () => void } {
  const watcher = fs.watch(root, { recursive: true }, (_event, filename) => {
    if (filename === null) {
      return;
    }
    const relative = filename.split(path.sep).join("/");
    if (relative === "" || isIgnoredWatchRelative(relative)) {
      return;
    }
    onRelative(relative);
  });
  watcher.on("error", () => {
    // A varredura periódica cobre a falha do watcher.
  });
  return {
    stop() {
      watcher.close();
    },
  };
}
