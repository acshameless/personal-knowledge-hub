import { ConnectorRegistry } from '@pkh/connector-sdk';
import { BrowserConnector } from './browser/index.js';
import { SingleFileConnector } from './singlefile/index.js';
import { WeChatMpConnector } from './wechat-mp/index.js';
import { WeReadConnector } from './weread/index.js';
import { XConnector } from './x/index.js';

export { BrowserConnector } from './browser/index.js';
export { SingleFileConnector, parseSingleFileHtml } from './singlefile/index.js';
export { WeChatMpConnector } from './wechat-mp/index.js';
export { WeReadConnector } from './weread/index.js';
export { XConnector } from './x/index.js';

/**
 * Registers connectors in specificity order (specialized platforms first, universal browser last).
 */
export function createDefaultConnectorRegistry(): ConnectorRegistry {
  const registry = new ConnectorRegistry();
  registry.register(new SingleFileConnector());
  registry.register(new XConnector());
  registry.register(new WeChatMpConnector());
  registry.register(new WeReadConnector());
  registry.register(new BrowserConnector());
  return registry;
}
