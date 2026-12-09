import type { ModelCall, ModelClient, ModelResult } from "../model/types.js";
import { safely, type WorkerMonitor } from "./state.js";

/**
 * Wrap a model client so every call is recorded on the monitor: the prompt
 * sent, the raw text returned, how long it took, and any error.
 *
 * Behaviour is unchanged: the same call goes to the same client, its result
 * is returned untouched, and its error is rethrown as is (so a
 * `ModelUnavailableError` still becomes `MODEL_UNAVAILABLE`).
 */
export function observeModel(model: ModelClient, monitor: WorkerMonitor): ModelClient {
  return {
    provider: model.provider,
    describe: () => model.describe(),
    async complete(call: ModelCall): Promise<ModelResult> {
      let index = -1;
      safely(() => {
        index = monitor.modelCallStarted(call.prompt, call.timeoutMs);
      });
      const started = Date.now();
      try {
        const result = await model.complete(call);
        safely(() => monitor.modelCallEnded(index, { text: result.text, durationMs: result.durationMs }));
        return result;
      } catch (error) {
        const message = error instanceof Error ? `${error.name}: ${error.message}` : String(error);
        safely(() => monitor.modelCallEnded(index, { durationMs: Date.now() - started, error: message }));
        throw error;
      }
    },
  };
}
