import { setupWorker } from 'msw/browser';
import { createHandlers, parseScenario } from './handlers';

export function startWorker() {
  const scenario = parseScenario(window.location.search);
  const worker = setupWorker(...createHandlers({ delayMs: 300, scenario }));
  return worker.start({ onUnhandledRequest: 'bypass' });
}
