import { installExportWorker } from "./shared/export-worker.js";
import { garmin } from "./source.js";

installExportWorker({ ...garmin, metadataKinds: ["txt", "json"] });
