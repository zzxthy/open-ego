/** v1. Platform-neutral domain objects. A handle never carries host authority. */
export interface Scope {
  readonly id: string;
  readonly profile: string;
  readonly taskProfile?: string;
  readonly personal: boolean;
  readonly guest: boolean;
  readonly proxy: string;
  readonly until: number;
  readonly scopes: readonly string[];
  readonly origins: readonly string[];
  readonly resourceOrigins?: readonly string[];
  readonly adapters?: readonly string[];
  readonly epoch: number;
  readonly state: string;
  readonly identity: string;
}

export interface Tab {
  readonly id: string;
  readonly label: string;
  readonly spaceId: string;
  readonly openedBy: string;
  url: string;
  title: string;
  doc: number;
  loading: boolean;
  loaded: boolean;
  error?: string;
  canBack?: boolean;
  canForward?: boolean;
  zoom: number;
  /** Replace this descriptor when a new page prompt opens; only alerts may be acknowledged by clients. */
  dialog?: Readonly<{ type: string; origin: string; message: string }> | null;
  events: {
    emit(kind: string, data?: Record<string, unknown>): unknown;
    wait(kind: string, options: object, signal?: AbortSignal): Promise<unknown>;
  };
}

export interface Observed {
  identity?: string;
  sensitive?: boolean;
  protected?: boolean;
  opaque?: number;
  label?: string;
  formHash?: string;
  submit?: boolean;
  submission?: Submission | null;
  needsHumanWrite?: boolean;
}

export interface Submission {
  endpoint: string;
  display: string;
  method: 'POST';
  hash: string;
  size: number;
  count: number;
  preview: [string, string][];
}

export interface BrowserEvents {
  requestHuman(scope: Scope, reason: string, page: Tab): void;
  manualInput(scope: Scope): void;
  openPopup(
    scope: Scope,
    input: { url?: string; opener: string; openedBy: 'user' | 'popup'; activate: boolean }
  ): Promise<Tab>;
  invalidatePreview(id: string): void;
  rememberVisit(profile: string, url: string, title: string): void;
  readPermissions(profile: string): ReadonlyArray<{ origin: string; permission: string; enabled: boolean }>;
}

export type Guard = () => void;
export type Args = Readonly<Record<string, unknown>>;

export interface BrowserAdapter {
  readonly name: string;
  readonly embedded: boolean;
  readonly explicitHandoff?: boolean;
  connect(events: BrowserEvents): void;
  openTab(scope: Scope, page: Tab): Promise<void>;
  closeTab(scope: Scope, page: Tab): Promise<void>;
  /** Same profile and ordinary user Spaces only; synchronously rebind the existing document. */
  movePersonalTab(from: Scope, to: Scope, page: Tab): void;
  navigate(scope: Scope, page: Tab, url: string, options?: { timeout?: number }): Promise<unknown>;
  inspect(scope: Scope, page: Tab, query: Args): Promise<Observed>;
  snapshot(scope: Scope, page: Tab, args: Args, guard: Guard): Promise<unknown>;
  screenshot(scope: Scope, page: Tab, args: Args, guard: Guard): Promise<unknown>;
  exportPdf(scope: Scope, page: Tab, args: Args, guard: Guard): Promise<unknown>;
  execute(
    scope: Scope,
    page: Tab,
    operation: string,
    args: Args,
    guard: Guard,
    signal: AbortSignal,
    approval?: { origin: string; epoch: number; doc: number; until: number; plan?: Submission | null }
  ): Promise<unknown>;
  /** Synchronous revocation: invalidate references, held input and pending output. */
  pause(scope: Scope, page: Tab, reason: string): void;
  /** Fresh verification only. This does not click, navigate, or grant authority. */
  resume(scope: Scope, page: Tab): Promise<Observed>;
  disposeProfile(scope: Scope): Promise<void>;
}

export type BrowserPort = Readonly<Omit<BrowserAdapter, 'connect'> & { version: 1 }>;
export declare function createBrowserPort(adapter: BrowserAdapter, events: BrowserEvents): BrowserPort;
