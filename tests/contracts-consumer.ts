// Compile-only consumer of the exported platform-neutral declarations.
// Nothing in this file is loaded by the runtime or executed in unit tests.
import {
  connect,
  SDK_VERSION,
  type Client,
  type Page,
  type TaskSpace,
  type Snapshot,
  type FileChooser,
  type Download,
  type FileReceipt,
  type Target,
  type Capability,
  type RoundStatus,
} from '../packages/sdk/index';
import {
  createBrowserPort,
  type Scope,
  type Tab,
  type BrowserPort,
  type BrowserAdapter,
  type BrowserEvents,
  type Observed,
} from '../packages/engine-api/index';

export async function controlledExample(code: string, localOrigin: string) {
  const version: 1 = SDK_VERSION;
  const client: Client = await connect({ code, label: 'Test' });
  const profiles = await client.profiles();
  const selected = profiles[0].id;
  const requested: Capability[] = ['read', 'navigate', 'interact', 'capture', 'files'];
  const task: TaskSpace = await client.createTaskSpace({
    profile: selected,
    name: 'Read fixture',
    url: localOrigin,
    allowed: [localOrigin],
    resources: ['https://*.discordapp.com'],
    taskProfile: 'discord',
    adapters: ['discord'],
    capabilities: requested,
    identity: 'fixture-team',
    ttl: 120000,
    timeout: 20000,
  });
  const opened: Page = task.page();
  const adapterCaps = await opened.adapterCapabilities('discord');
  const adapterOut = await opened.runAdapter('discord', 'getSessionState', {}, { autoHandoff: true });
  const addressed: Page = await client.page(task.handle(), 'p1');
  const controls = await task.waitForControl({ timeout: 18000 });
  if (!controls.ownership.controlled) throw new Error('Handoff');
  const view: Snapshot = await opened.snapshot({ frame: 1, mode: 'viewport', limit: 40 });
  const reason: 'node-budget' | null = view.frames[0].reason;
  const button: Target = { ref: view.frames[0].items[0].ref };
  const loaded: boolean = await opened.waitForLoadState('load');
  const message = await opened.evaluate('text', { target: { role: 'heading', name: 'Fixture' } });
  const download: Download = await opened.waitForEvent('download', { after: 0 });
  const downloadId: string = download.id;
  const chooser: FileChooser = await opened.waitForEvent('filechooser', { after: 0 });
  const chooserId: string = chooser.id;
  await chooser.setFiles();
  await opened.setInputFiles('#upload');
  const image: FileReceipt = await opened.screenshot();
  const wheel = await opened.mouse.wheel(0, 50);
  const scroll: number | undefined = wheel.container?.y;
  const child: Page = await opened.waitForEvent('popup');
  const second = await client.useTaskSpace(task.handle());
  const roundStatus: RoundStatus = await second.roundStatus(1000);
  await second.release('p2');
  const items: unknown[] = await second.batch([{ page: 'p1', op: 'title' }]);
  await second.finish({ keep: [child, opened] });
  return {
    version,
    addressed,
    button,
    reason,
    loaded,
    message,
    items,
    download,
    downloadId,
    chooser,
    chooserId,
    image,
    scroll,
    roundStatus,
    adapterCaps,
    adapterOut,
  };
}

export function engineBoundary(engine: BrowserAdapter, sink: BrowserEvents, scope: Scope, tab: Tab) {
  const port: BrowserPort = createBrowserPort(engine, sink);
  const version: 1 = port.version;
  port.pause(scope, tab, 'REQUESTED_BY_AGENT');
  const inspected: Promise<Observed> = port.resume(scope, tab);
  // @ts-expect-error An application cannot rebind its adapter's callback channel.
  port.connect(sink);
  // @ts-expect-error Native browser handles are not part of the application API.
  tab.webContents.focus();
  // @ts-expect-error The capability set belongs to the consented scope.
  scope.scopes.push('unbounded');
  // @ts-expect-error The frozen port cannot be patched by a client.
  port.version = 2;
  return { inspected, version };
}

export function rejectedAtCompileTime(page: Page, client: Client) {
  // @ts-expect-error Unsupported model or page-provided code is not a named extractor.
  page.evaluate(() => true);
  // @ts-expect-error The fetch interface has no arbitrary endpoint argument.
  page.fetch('https://invalid.example');
  // @ts-expect-error Privileged browser management is not an SDK capability.
  const scope: Capability = 'admin';
  // @ts-expect-error A task handle without its scope token is invalid.
  client.useTaskSpace({ spaceId: 'other' });
  // @ts-expect-error The model cannot submit arbitrary selectors as unknown fields.
  page.click({ path: 'unsupported' });
  // @ts-expect-error Only defined template states are accepted.
  page.waitForFunction('code', 'body');
  return scope;
}
