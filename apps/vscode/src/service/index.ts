import type { ServiceOptions } from '../contracts.js';
import { castPlugin } from '../plugins/cast/index.js';
import { DraMarkService } from './session.js';

export { DraMarkService } from './session.js';
export type { ServiceApi, ServiceOptions } from '../contracts.js';

export function createDefaultService(options: Partial<ServiceOptions> = {}, locale = 'en'): DraMarkService {
  const resolved: ServiceOptions = {
    lintEnabled: options.lintEnabled ?? true,
    enabledPlugins: options.enabledPlugins ?? ['cast'],
  };
  return new DraMarkService(resolved, { plugins: [castPlugin], locale });
}
