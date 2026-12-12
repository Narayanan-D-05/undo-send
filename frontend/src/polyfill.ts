// Mesh and the SDK expect Node's Buffer and process. Import this first.
import { Buffer } from "buffer";
import process from "process";

const scope = globalThis as unknown as Record<string, unknown>;
scope.Buffer ??= Buffer;
scope.process ??= process;
