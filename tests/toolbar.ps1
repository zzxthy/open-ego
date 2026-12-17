param([int]$OwnerPid,[string]$Destination,[string]$Action)
$ErrorActionPreference='Stop'
Add-Type -AssemblyName System.Drawing
Add-Type -AssemblyName UIAutomationClient
Add-Type -AssemblyName UIAutomationTypes
Add-Type -ReferencedAssemblies System.Drawing -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
using System.Drawing;
using System.Drawing.Imaging;
using System.Text;
public class ToolbarQA {
    delegate bool Visitor(IntPtr w,IntPtr arg);
    [DllImport("user32.dll")] static extern bool EnumWindows(Visitor cb,IntPtr arg);
    [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr w,out uint pid);
    [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr w);
    [DllImport("user32.dll",CharSet=CharSet.Unicode)] static extern int GetWindowText(IntPtr w,StringBuilder title,int size);
    [DllImport("user32.dll")] static extern bool GetWindowRect(IntPtr w,out RECT rect);
    [DllImport("user32.dll")] static extern IntPtr SetThreadDpiAwarenessContext(IntPtr value);
    [DllImport("user32.dll")] static extern bool PrintWindow(IntPtr w,IntPtr dc,uint flags);
    [DllImport("user32.dll")] static extern IntPtr SendMessageTimeout(IntPtr w,uint m,IntPtr wp,IntPtr lp,uint flags,uint time,out IntPtr result);
    public static void Click(IntPtr w,int owner){
        uint pid;GetWindowThreadProcessId(w,out pid);
        if(owner!=pid||!IsWindowVisible(w))throw new Exception("Unexpected test target");
        IntPtr result;
        if(SendMessageTimeout(w,0xF5,IntPtr.Zero,IntPtr.Zero,2,1500,out result)==IntPtr.Zero)throw new Exception("Button timed out");
    }
    struct RECT {public int l,t,r,b;}
    public static IntPtr Capture(int owner,string file){
        SetThreadDpiAwarenessContext(new IntPtr(-4));
        IntPtr handle=IntPtr.Zero;
        EnumWindows(delegate(IntPtr w,IntPtr arg){
            uint pid;GetWindowThreadProcessId(w,out pid);
            if(owner!=pid||!IsWindowVisible(w))return true;
            var name=new StringBuilder(80);GetWindowText(w,name,80);
            if(!name.ToString().StartsWith("Open Ego"))return true;
            handle=w;return false;
        },IntPtr.Zero);
        if(handle==IntPtr.Zero)throw new Exception("No toolbar");
        RECT r;GetWindowRect(handle,out r);
        using(var image=new Bitmap(r.r-r.l,r.b-r.t,PixelFormat.Format24bppRgb)){
            using(var g=Graphics.FromImage(image)){
                IntPtr dc=g.GetHdc();
                try{if(!PrintWindow(handle,dc,0))throw new Exception("PrintWindow failed");}
                finally{g.ReleaseHdc(dc);}
            }
            image.Save(file,ImageFormat.Png);
        }
        return handle;
    }
}
'@
if ((Get-Process -Id $OwnerPid).ProcessName -notmatch '^shield-[a-f0-9]{16}$') { throw 'Not the test shield' }
$handle=[ToolbarQA]::Capture($OwnerPid,$Destination)
if ($Action) {
 $root=[System.Windows.Automation.AutomationElement]::FromHandle($handle)
 $nodes=$root.FindAll([System.Windows.Automation.TreeScope]::Children,[System.Windows.Automation.Condition]::TrueCondition)
 $button=@($nodes | Where-Object { $_.Current.Name -eq $Action })
 if ($button.Count -ne 1) {throw 'Expected one toolbar button'}
 $pattern=$null
 if($button[0].TryGetCurrentPattern([System.Windows.Automation.InvokePattern]::Pattern,[ref]$pattern)){
    $pattern.Invoke()
 }else{
    [ToolbarQA]::Click([IntPtr]$button[0].Current.NativeWindowHandle,$OwnerPid)
 }
}
