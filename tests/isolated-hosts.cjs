'use strict';
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
// All host probes have independent HOME, APPDATA, XDG and product roots.
// No credentials or ordinary user configuration are inherited.
function isolated(){
 const parent=path.join(process.env.LOCALAPPDATA,'OpenEgoDev','qa');
 fs.mkdirSync(parent,{recursive:true});assert.equal(fs.realpathSync(parent).toLowerCase(),parent.toLowerCase());
 const home=fs.mkdtempSync(path.join(parent,'run-host-')),cwd=path.join(home,'project');
 const bin=path.dirname(process.execPath),modulePath=path.join(bin,'node_modules');
 const codex=path.join(modulePath,'@openai','codex','node_modules','@openai','codex-win32-x64','vendor','x86_64-pc-windows-msvc','bin','codex.exe');
 const opencode=path.join(modulePath,'opencode-ai','bin','opencode.exe');
 const env={SystemRoot:process.env.SystemRoot,WINDIR:process.env.WINDIR,SystemDrive:process.env.SystemDrive,Path:bin+';'+path.join(process.env.SystemRoot,'System32'),ComSpec:process.env.ComSpec,OS:'Windows_NT',HOME:home,USERPROFILE:home,HOMEDRIVE:path.parse(home).root.slice(0,2),HOMEPATH:home.slice(2),TMP:home,TEMP:home,LOCALAPPDATA:path.join(home,'local'),APPDATA:path.join(home,'roam'),XDG_CONFIG_HOME:path.join(home,'.config'),XDG_CACHE_HOME:path.join(home,'cache'),XDG_DATA_HOME:path.join(home,'data'),XDG_STATE_HOME:path.join(home,'state'),CODEX_HOME:path.join(home,'.codex'),OPENCODE_TEST_HOME:home,OPENCODE_CONFIG_DIR:path.join(home,'.config','opencode'),OPENCODE_DISABLE_MODELS_FETCH:'1',OPENCODE_DISABLE_AUTOUPDATE:'1',OPENCODE_DISABLE_DEFAULT_PLUGINS:'1',OPENCODE_DISABLE_CLAUDE_CODE:'1',OPENCODE_DISABLE_SHARE:'1',OPENCODE_DISABLE_PROJECT_CONFIG:'1',OPENCODE_DISABLE_LSP_DOWNLOAD:'1',OTEL_SDK_DISABLED:'true',DO_NOT_TRACK:'1',CI:'1',NO_COLOR:'1',npm_config_offline:'true'};
 for(const dir of [cwd,env.LOCALAPPDATA,env.APPDATA,env.XDG_CONFIG_HOME,env.XDG_CACHE_HOME,env.XDG_DATA_HOME,env.XDG_STATE_HOME,env.CODEX_HOME,env.OPENCODE_CONFIG_DIR])fs.mkdirSync(dir,{recursive:true});
 return {home,cwd,bin,codex,opencode,env};
}
module.exports={isolated};
