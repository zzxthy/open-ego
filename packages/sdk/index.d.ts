export type Capability = 'read' | 'interact' | 'navigate' | 'capture' | 'files';
export type StorageType = 'cookies' | 'localStorage' | 'sessionStorage' | 'cacheStorage' | 'indexedDB';
export type PermissionName =
  | 'geolocation'
  | 'notifications'
  | 'camera'
  | 'microphone'
  | 'clipboard-read'
  | 'clipboard-write';
export type PermissionSetting = 'granted' | 'denied' | 'default';
export type Target =
  | string
  | {
      role?: string;
      name?: string;
      nameContains?: string;
      label?: string;
      labelContains?: string;
      text?: string;
      textContains?: string;
      css?: string;
      nth?: number;
      ref?: string;
    };
export type ActionOptions = FrameOptions & { label?: string };
export type RichPastePayload = { text: string; html?: string };
export type SelectOptionValue = string | { label: string } | { index: number };
export type FrameOptions = { frame?: number; timeout?: number; after?: number };
export type LoadState = 'domcontentloaded' | 'load' | 'networkidle';
export type WaitCondition = 'visible' | 'hidden' | 'enabled' | 'text';
export type SpaceState = 'running' | 'manual' | 'waiting' | 'review' | 'finished' | 'cancelled' | 'failed' | 'archived';

export interface Ownership {
  owner: string;
  epoch: number;
  controlled: boolean;
}

export interface SpaceDescriptor {
  spaceId: string;
  name: string;
  ownership: Ownership;
  state: SpaceState;
  profile: string;
  taskProfile?: string;
  resources?: string[];
  adapters?: string[];
  reason: string;
  expires: number;
}

export interface RoundStatus {
  spaceId: string;
  state: SpaceState | 'unknown';
  label: string;
}

export interface Handle {
  spaceId: string;
  token: string;
}

export interface RequestOptions {
  name: string;
  allowed: string[];
  resources?: string[];
  taskProfile?: string;
  adapters?: string[];
  url?: string;
  profile?: string;
  proxy?: string;
  identity?: string;
  capabilities?: Capability[];
  ttl?: number;
  timeout?: number;
}

export interface PageMeta {
  label: string;
  spaceId: string;
  targetId: string;
  openedBy: 'agent' | 'popup' | 'user' | 'unknown';
  opener: string | null;
  document: number;
  advice?: string;
}

export interface FileReceipt {
  id: string;
  page: string;
  label?: string;
  space?: string;
  url?: string;
  kind: string;
  name: string;
  size: number;
  status: string;
  sha256?: string;
  started?: number;
}

export interface Element {
  ref: string;
  role: string;
  name: string;
  disabled: boolean;
  checked?: boolean;
  expanded?: boolean;
  pressed?: boolean;
  selected?: boolean;
  required?: boolean;
  readOnly?: boolean;
  indeterminate?: boolean;
  level?: number;
  evidence?: 'visual-only';
  bounds: { x: number; y: number; width: number; height: number };
}

export interface Snapshot {
  page?: string;
  mode: 'viewport' | 'full' | 'subtree';
  document: number;
  frames: Array<{
    index: number;
    origin: string;
    items: Element[];
    skipped: number;
    beyondViewport?: number;
    moreBelow?: boolean;
    height?: number;
    truncated: boolean;
    reason: 'node-budget' | null;
    shadowRoots: number;
  }>;
  omitted: { index: number; reason: string }[];
  count: number;
  truncated: boolean;
  limitations: string[];
}

export interface Credentials {
  client: string;
  secret: string;
  endpoint: string;
  expires: number;
}

export declare function connect(options: {
  code?: string;
  folder?: string;
  label?: string;
  credentials?: Credentials;
}): Promise<Client>;
export declare function defaultFolder(env?: NodeJS.ProcessEnv, platform?: NodeJS.Platform, serverName?: string): string;
export declare function validateServerName(name: string): string;
export declare function discover(folder?: string): string;
export declare const SDK_VERSION: 1;

export declare class Client {
  readonly credentials: Credentials;
  hello(): Promise<{ version: number; capabilities: string[]; unavailable: string[] }>;
  profiles(): Promise<{ id: string; name: string }[]>;
  listTaskSpaces(): Promise<SpaceDescriptor[]>;
  page(handle: Handle, label?: string): Promise<Page>;
  createTaskSpace(options: RequestOptions): Promise<TaskSpace>;
  useTaskSpace(handle: Handle): Promise<TaskSpace>;
  /** @deprecated Use createTaskSpace or useTaskSpace explicitly. */
  taskSpace(options: RequestOptions | Handle): Promise<TaskSpace>;
  claimTaskSpace(options: RequestOptions & { spaceId: string }): Promise<TaskSpace>;
  /** @deprecated Use claimTaskSpace explicitly. */
  takeOverTaskSpace(options: RequestOptions & { spaceId: string }): Promise<TaskSpace>;
}

export declare class TaskSpace {
  readonly spaceId: string;
  readonly name: string;
  ownership: Ownership;
  handle(): Handle;
  send<T = unknown>(op: string, data?: Record<string, unknown>): Promise<T>;
  page(label?: string): Page;
  userPage(label: string): Promise<Page>;
  release(page: string | Page): Promise<{ released: string }>;
  pages(): Promise<Page[]>;
  tabs(): Promise<Page[]>;
  newPage(url?: string): Promise<Page>;
  waitForControl(options?: FrameOptions): Promise<SpaceDescriptor>;
  handOff(): Promise<SpaceDescriptor>;
  status(): Promise<SpaceDescriptor>;
  roundStatus(ms?: number): Promise<RoundStatus>;
  round<T>(fn: (task: TaskSpace) => Promise<T>, onStatus: (status: RoundStatus) => unknown): Promise<T>;
  cancel(): Promise<SpaceDescriptor>;
  finish(options?: { keep?: (string | Page)[] }): Promise<{ spaceId: string; kept: string[]; closed: string[] }>;
  batch(steps: Array<{ op: string; page?: string; args?: Record<string, unknown> }>): Promise<unknown[]>;
  cdp(): never;
}

export declare class Page {
  readonly label: string;
  readonly spaceId: string;
  openedBy?: PageMeta['openedBy'];
  targetId?: string;
  advice?: string;
  invoke<T = unknown>(op: string, args?: Record<string, unknown>, requestId?: string): Promise<T>;
  goto(url: string, options?: FrameOptions): Promise<{ url: string; title: string; document: number }>;
  reload(options?: { ignoreCache?: boolean }): Promise<unknown>;
  back(): Promise<unknown>;
  forward(): Promise<unknown>;
  snapshot(options?: {
    mode?: 'full' | 'viewport';
    target?: Target;
    limit?: number;
    frame?: number;
  }): Promise<Snapshot>;
  screenshot(options?: { target?: Target; fullPage?: boolean }): Promise<FileReceipt>;
  url(): Promise<string>;
  waitForURL(url: string, options?: FrameOptions & { match?: 'exact' | 'prefix' }): Promise<string>;
  waitForEvent(type: 'filechooser', options?: FrameOptions): Promise<FileChooser>;
  waitForEvent(type: 'download', options?: FrameOptions): Promise<Download>;
  waitForEvent(type: 'popup', options?: FrameOptions): Promise<Page>;
  waitForEvent(type: string, options?: FrameOptions): Promise<unknown>;
  waitForTimeout(ms: number): Promise<boolean>;
  title(): Promise<string>;
  info(): Promise<PageMeta & { title: string; url: string; loaded: boolean }>;
  acceptDialog(): Promise<boolean>;
  dismissDialog(): Promise<boolean>;
  evaluate(
    extractor: 'tables' | 'links' | 'text' | 'selection' | 'ready' | 'count',
    options?: FrameOptions & { target?: Target; css?: string }
  ): Promise<unknown>;
  waitForFunction(
    condition: WaitCondition,
    target: Target,
    options?: FrameOptions & { value?: string; minimum?: number }
  ): Promise<boolean>;
  fetch(extractor: 'tables' | 'links' | 'text', options?: FrameOptions & { target?: Target }): Promise<unknown>;
  cdp(): never;
  waitForSelector(
    target: Target,
    options?: FrameOptions & { condition?: WaitCondition; state?: WaitCondition; value?: string; minimum?: number }
  ): Promise<boolean>;
  waitForLoadState(state?: LoadState | (FrameOptions & { state?: LoadState }), limits?: FrameOptions): Promise<boolean>;
  events(options?: { after?: number }): Promise<Array<{ type: string; seq: number; time: number }>>;
  click(target: Target, options?: ActionOptions): Promise<unknown>;
  dblclick(target: Target, options?: ActionOptions): Promise<unknown>;
  hover(target: Target, options?: ActionOptions): Promise<unknown>;
  dragAndDrop(target: Target, to: Target, options?: ActionOptions): Promise<unknown>;
  fill(target: Target, value: string, options?: ActionOptions): Promise<unknown>;
  selectOption(
    target: Target,
    value: SelectOptionValue | SelectOptionValue[] | null,
    options?: ActionOptions
  ): Promise<unknown>;
  focus(target: Target, options?: ActionOptions): Promise<unknown>;
  press(target: Target, key: string, options?: ActionOptions): Promise<unknown>;
  /** In the native engine, opens the OS file picker without accepting local paths or pre-issued tokens. */
  setInputFiles(target: Target, options?: FrameOptions): Promise<{ count: number }>;
  waitForFileChooser(options?: FrameOptions): Promise<FileChooser>;
  clearOriginData(options?: {
    origin?: string;
    types?: StorageType[];
  }): Promise<{ origin: string; cleared: StorageType[]; skipped: StorageType[] }>;
  deleteCookie(name: string, options?: { url?: string; path?: string }): Promise<{ deleted: string; origin: string }>;
  setPermission(
    permission: PermissionName,
    setting: PermissionSetting,
    options?: { origin?: string }
  ): Promise<{ permission: PermissionName; setting: PermissionSetting; origin: string; effective: string }>;
  adapterCapabilities(site?: string): Promise<unknown>;
  runAdapter(
    site: string | undefined,
    action: string,
    input?: Record<string, unknown>,
    options?: { autoHandoff?: boolean }
  ): Promise<unknown>;
  close(): Promise<boolean>;
  mouse: {
    click(x: number, y: number, options?: { label?: string }): Promise<unknown>;
    move(x: number, y: number, options?: { label?: string }): Promise<unknown>;
    down(): Promise<unknown>;
    up(): Promise<unknown>;
    wheel(
      dx: number,
      dy: number,
      options?: { label?: string }
    ): Promise<{
      x: number;
      y: number;
      prevented: boolean;
      contained: boolean;
      container: { x: number; y: number } | null;
    }>;
  };
  keyboard: {
    down(key: string): Promise<unknown>;
    up(key: string): Promise<unknown>;
    press(key: string): Promise<unknown>;
    type(value: string): Promise<unknown>;
    insertText(value: string): Promise<unknown>;
    paste(value: string | RichPastePayload): Promise<unknown>;
  };
}

export declare class Download {
  readonly id: string;
  readonly page: Page;
  readonly url: string;
  readonly suggestedFilename: string;
  saveAs(): Promise<unknown>;
  path(): Promise<string | null>;
  failure(): Promise<string | null>;
  cancel(): Promise<boolean>;
  delete(): Promise<boolean>;
}

export declare class FileChooser {
  readonly id: string;
  readonly isMultiple: boolean;
  /** Opens the native OS file picker so the user selects a file for this chooser. */
  setFiles(): Promise<{ count: number }>;
}
