import { bindings, defineConfig } from 'cf/config';
import * as entrypoint from './src/index.ts' with { type: 'cf-worker' };

/** No address of its own: the public one is the Pages project in pages/. The service leads through the tunnel to port 4600 on the server. */
export default defineConfig({
  worker: {
    name: 'tin',
    compatibilityDate: '2026-12-16',
    entrypoint,
    workersDev: false,
    previewUrls: false,
    env: { RADAR: bindings.vpcService({ id: '01a298ba-c7f0-7e12-9eca-28978341cf22' }) },
  },
});
