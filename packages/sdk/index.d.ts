export type Capability='read'|'interact'|'navigate'|'capture'|'files';
export type Target=string|{role:string;name?:string;nth?:number}|{text:string;nth?:number}|{css:string;nth?:number}|{ref:string};
export type FrameOptions={frame?:number;timeout?:number;after?:number};
export type SpaceState='running'|'manual'|'waiting'|'review'|'finished'|'cancelled'|'failed'|'archived';
export interface Ownership {owner:string;epoch:number;controlled:boolean}
export interface SpaceDescriptor {spaceId:string;name:string;ownership:Ownership;state:SpaceState;profile:string;reason:string;expires:number}
export interface Handle {spaceId:string;token:string}
export interface RequestOptions {name:string;allowed:string[];url?:string;profile?:string;identity?:string;capabilities?:Capability[];ttl?:number;timeout?:number}
export interface PageMeta {label:string;spaceId:string;targetId:string;openedBy:'agent'|'popup'|'user'|'unknown';opener:string|null;document:number}
export interface FileReceipt {id:string;page:string;kind:string;name:string;size:number;status:string;sha256?:string}
export interface Element {ref:string;role:string;name:string;disabled:boolean;checked?:boolean;expanded?:boolean;pressed?:boolean;selected?:boolean;required?:boolean;readOnly?:boolean;indeterminate?:boolean;level?:number;evidence?:'visual-only';bounds:{x:number;y:number;width:number;height:number}}
export interface Snapshot {mode:'viewport'|'full'|'subtree';document:number;frames:Array<{index:number;origin:string;items:Element[];skipped:number;truncated:boolean;reason:'node-budget'|null;shadowRoots:number}>;omitted:{index:number;reason:string}[];count:number;truncated:boolean;limitations:string[]}
export interface Credentials {client:string;secret:string;endpoint:string;expires:number}
export declare function connect(options:{code?:string;folder?:string;label?:string;credentials?:Credentials}):Promise<Client>;
export declare function defaultFolder():string;
export declare function discover(folder?:string):string;
export declare const SDK_VERSION:1;
export declare class Client{
 readonly credentials:Credentials;
 hello():Promise<{version:number;capabilities:string[];unavailable:string[]}>;
 profiles():Promise<{id:string;name:string}[]>;
 listTaskSpaces():Promise<SpaceDescriptor[]>;
 createTaskSpace(options:RequestOptions):Promise<TaskSpace>;
 useTaskSpace(handle:Handle):Promise<TaskSpace>;
 taskSpace(options:RequestOptions|Handle):Promise<TaskSpace>;
 claimTaskSpace(options:RequestOptions&{spaceId:string}):Promise<TaskSpace>;
 takeOverTaskSpace(options:RequestOptions&{spaceId:string}):Promise<TaskSpace>;
}
export declare class TaskSpace{
 readonly spaceId:string;readonly name:string;ownership:Ownership;
 handle():Handle;
 page(label?:string):Page;
 userPage(label:string):Promise<Page>;
 pages():Promise<Page[]>;tabs():Promise<Page[]>;newPage(url?:string):Promise<Page>;
 waitForControl(options?:FrameOptions):Promise<SpaceDescriptor>;handOff():Promise<SpaceDescriptor>;
 status():Promise<SpaceDescriptor>;cancel():Promise<SpaceDescriptor>;
 finish(options?:{keep?:(string|Page)[]}):Promise<{spaceId:string;kept:string[];closed:string[]}>;
 batch(steps:Array<{op:string;page?:string;args?:Record<string,unknown>}>):Promise<unknown[]>;
 cdp():never;
}
export declare class Page{
 readonly label:string;readonly spaceId:string;openedBy?:PageMeta['openedBy'];targetId?:string;
 invoke<T=unknown>(op:string,args?:Record<string,unknown>,requestId?:string):Promise<T>;
 goto(url:string,options?:FrameOptions):Promise<{url:string;title:string;document:number}>;reload():Promise<unknown>;back():Promise<unknown>;forward():Promise<unknown>;
 snapshot(options?:{mode?:'full'|'viewport';target?:Target;limit?:number;frame?:number}):Promise<Snapshot>;
 screenshot(options?:{target?:Target;fullPage?:boolean}):Promise<FileReceipt>;pdf():Promise<FileReceipt>;
 url():Promise<string>;waitForURL(url:string,options?:FrameOptions):Promise<string>;
 waitForEvent(type:'filechooser',options?:FrameOptions):Promise<FileChooser>;
 waitForEvent(type:'download',options?:FrameOptions):Promise<Download>;waitForEvent(type:'popup',options?:FrameOptions):Promise<Page>;
 waitForEvent(type:string,options?:FrameOptions):Promise<unknown>;waitForTimeout(ms:number):Promise<boolean>;
 title():Promise<string>;info():Promise<PageMeta&{title:string;url:string;loaded:boolean}>;
 acceptDialog():Promise<boolean>;dismissDialog():Promise<boolean>;
 evaluate(extractor:'tables'|'links'|'text'|'selection'|'ready'|'count',options?:FrameOptions&{target?:Target;css?:string}):Promise<unknown>;
 waitForFunction(condition:'visible'|'hidden'|'enabled'|'text',target:Target,options?:FrameOptions&{value?:string}):Promise<boolean>;
 fetch(extractor:'tables'|'links'|'text',options?:FrameOptions&{target?:Target}):Promise<unknown>;
 cdp():never;waitForSelector(target:Target,options?:FrameOptions):Promise<boolean>;waitForLoadState(options?:FrameOptions):Promise<boolean>;
 events(options?:{after?:number}):Promise<Array<{type:string;seq:number;time:number}>>;
 click(target:Target,options?:FrameOptions):Promise<unknown>;dblclick(target:Target,options?:FrameOptions):Promise<unknown>;hover(target:Target,options?:FrameOptions):Promise<unknown>;
 dragAndDrop(target:Target,to:Target,options?:FrameOptions):Promise<unknown>;fill(target:Target,value:string,options?:FrameOptions):Promise<unknown>;
 selectOption(target:Target,value:string|string[]|{label:string},options?:FrameOptions):Promise<unknown>;focus(target:Target,options?:FrameOptions):Promise<unknown>;
 press(target:Target,key:string,options?:FrameOptions):Promise<unknown>;
 setInputFiles(target:Target,tokens:string[],options?:FrameOptions):Promise<{count:number}>;waitForFileChooser(options?:FrameOptions):Promise<FileChooser>;
 close():Promise<boolean>;startRecording():Promise<unknown>;stopRecording():Promise<FileReceipt|false>;
 mouse:{click(x:number,y:number):Promise<unknown>;move(x:number,y:number):Promise<unknown>;down():Promise<unknown>;up():Promise<unknown>;wheel(dx:number,dy:number):Promise<{x:number;y:number;prevented:boolean;contained:boolean;container:{x:number;y:number}|null}>};
 keyboard:{down(key:string):Promise<unknown>;up(key:string):Promise<unknown>;press(key:string):Promise<unknown>;type(value:string):Promise<unknown>;insertText(value:string):Promise<unknown>;paste(value:string):Promise<unknown>};
}
export declare class Download{readonly page:Page;readonly url:string;readonly suggestedFilename:string;saveAs():Promise<unknown>;path():Promise<string|null>;failure():Promise<string|null>;cancel():Promise<boolean>;delete():Promise<boolean>}
export declare class FileChooser{readonly isMultiple:boolean;setFiles(tokens:string[]):Promise<{count:number}>}
