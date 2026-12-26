using System;
using System.ComponentModel;
using System.Diagnostics;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading.Tasks;
using System.Xml;

// Never use "codex.exe" from PATH. That may be the command-line client.
internal static class Activation
{
    internal const string Family="OpenAI.Codex_2p2nqsd0c76g0";
    internal const string AppId=Family+"!App";

    [ComImport,Guid("2E941141-7F97-4756-BA1D-9DECDE894A3D"),
     InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    interface IApplicationActivationManager
    {
        [PreserveSig]
        int ActivateApplication([MarshalAs(UnmanagedType.LPWStr)] string appId,
            [MarshalAs(UnmanagedType.LPWStr)] string arguments,uint options,out uint processId);
    }
    [DllImport("ole32.dll")]
    static extern int CoAllowSetForegroundWindow([MarshalAs(UnmanagedType.IUnknown)] object manager,IntPtr reserved);

    public static int ByAppId()
    {
        Type type=Type.GetTypeFromCLSID(new Guid("45BA127D-10A8-46EA-8AB7-56EA9078943C"),true);
        object manager=Activator.CreateInstance(type);
        try {
            CoAllowSetForegroundWindow(manager,IntPtr.Zero);
            uint pid;
            int hr=((IApplicationActivationManager)manager).ActivateApplication(AppId,null,0,out pid);
            if(hr<0) Marshal.ThrowExceptionForHR(hr);
            if(pid==0) throw new InvalidOperationException("Windows 未返回 Codex 的进程编号。");
            return checked((int)pid);
        } finally { Marshal.ReleaseComObject(manager); }
    }

    [DllImport("kernel32.dll",CharSet=CharSet.Unicode,ExactSpelling=true)]
    static extern int GetPackagesByPackageFamily(string family,ref uint count,IntPtr names,
                                                ref uint length,IntPtr buffer);
    [DllImport("kernel32.dll",CharSet=CharSet.Unicode,ExactSpelling=true)]
    static extern int GetPackagePathByFullName(string fullName,ref uint length,StringBuilder path);
    [DllImport("kernel32.dll",CharSet=CharSet.Unicode,ExactSpelling=true,SetLastError=true)]
    static extern uint GetFinalPathNameByHandleW(Microsoft.Win32.SafeHandles.SafeFileHandle handle,
        StringBuilder path,uint count,uint flags);

    // A Store app moved to another volume may be registered under C:\Program
    // Files\WindowsApps while its process image lives on D:\WindowsApps.
    // Resolve both via open handles, keeping the full path for comparison.
    internal static string FinalPath(string path)
    {
        using(var file=new FileStream(path,FileMode.Open,FileAccess.Read,FileShare.ReadWrite|FileShare.Delete)) {
            var result=new StringBuilder(1024);
            uint count=GetFinalPathNameByHandleW(file.SafeFileHandle,result,(uint)result.Capacity,0);
            if(count==0) throw new Win32Exception(Marshal.GetLastWin32Error());
            if(count>=result.Capacity) throw new PathTooLongException();
            return result.ToString();
        }
    }

    // Resolve the installed image for path checks and legacy activation tests.
    // The wallpaper host launches via the package alias with this image as argv[0].
    internal static string InstalledExecutable()
    {
        const int insufficientBuffer=122;
        uint count=0,len=0;
        int result=GetPackagesByPackageFamily(Family,ref count,IntPtr.Zero,ref len,IntPtr.Zero);
        if(result!=0 && result!=insufficientBuffer) throw new Win32Exception(result);
        if(count==0) throw new FileNotFoundException("当前用户未安装 Codex 桌面应用。");
        IntPtr names=Marshal.AllocHGlobal(checked((int)count*IntPtr.Size));
        IntPtr buffer=IntPtr.Zero;
        try {
            buffer=Marshal.AllocHGlobal(checked((int)len*2));
            result=GetPackagesByPackageFamily(Family,ref count,names,ref len,buffer);
            if(result!=0) throw new Win32Exception(result);
            for(int i=0;i<count;i++) {
                string name=Marshal.PtrToStringUni(Marshal.ReadIntPtr(names,i*IntPtr.Size));
                uint size=0;
                if(GetPackagePathByFullName(name,ref size,null)!=insufficientBuffer) continue;
                var package=new StringBuilder(checked((int)size));
                if(GetPackagePathByFullName(name,ref size,package)!=0) continue;
                string root=package.ToString()+Path.DirectorySeparatorChar;
                using(var xml=XmlReader.Create(Path.Combine(root,"AppxManifest.xml"),
                        new XmlReaderSettings {DtdProcessing=DtdProcessing.Prohibit,XmlResolver=null})) {
                    while(xml.Read()) {
                        if(xml.NodeType!=XmlNodeType.Element || xml.LocalName!="Application" ||
                           xml.GetAttribute("Id")!="App") continue;
                        string relative=xml.GetAttribute("Executable");
                        if(string.IsNullOrEmpty(relative) || Path.IsPathRooted(relative)) continue;
                        string exe=Path.GetFullPath(Path.Combine(root,relative));
                        if(exe.StartsWith(root,StringComparison.OrdinalIgnoreCase) && File.Exists(exe)) return exe;
                    }
                }
            }
        } finally {
            Marshal.FreeHGlobal(buffer);Marshal.FreeHGlobal(names);
        }
        throw new FileNotFoundException("没有找到已安装的 Codex 主程序。");
    }

    public static int ByExecutable()
    {
        string exe=InstalledExecutable();
        var start=new ProcessStartInfo(exe) {
            UseShellExecute=false,WorkingDirectory=Path.GetDirectoryName(exe)
        };
        using(var process=Process.Start(start)) {
            if(process==null) throw new InvalidOperationException("Windows 未能启动 Codex 桌面应用。");
            return process.Id;
        }
    }
}

internal static class LaunchLog
{
    static readonly string file=Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
                                             "StarryLibrary","launch.log");
    public static string Location {get;private set;}
    public static void Write(string text)
    {
        try {
            Directory.CreateDirectory(Path.GetDirectoryName(file));
            bool append=File.Exists(file) && new FileInfo(file).Length<65536;
            using(var writer=new StreamWriter(file,append,Encoding.UTF8))
                writer.WriteLine("{0:yyyy-MM-dd HH:mm:ss.fff}  {1}",DateTime.Now,text);
            Location=file;
        } catch(IOException) {} catch(UnauthorizedAccessException) {}
    }
}

// Poll from the UI thread. A hung activation cannot block rendering, the
// alternate route, or the deadline. Only a live package window is success.
internal sealed class LaunchRequest
{
    readonly Func<Task<int>> primary,alternate;
    readonly Action<string> log;
    readonly Func<int,bool> stillStarting;
    readonly string firstName,secondName;
    double nextRetryCheck=8;
    Task<int> first,second;
    string firstError,secondError;
    bool firstReported,secondReported,hadWindow;
    public bool Retried {get {return second!=null;}}
    public string Failure {get;private set;}
    public int AcceptedPid {get;private set;}
    public LaunchRequest() : this(()=>Task.Run((Func<int>)Activation.ByAppId),
                                 ()=>Task.Run((Func<int>)Activation.ByExecutable),LaunchLog.Write) {}
    internal LaunchRequest(Func<Task<int>> activate,Func<Task<int>> fallback,Action<string> write,
            Func<int,bool> pending=null,string primaryName="ActivateApplication",string fallbackName="Codex App")
    {
        primary=activate;alternate=fallback;log=write;
        stillStarting=pending;firstName=primaryName;secondName=fallbackName;
    }
    public void Start()
    {
        log(firstName+" "+Activation.AppId);
        first=primary();
    }
    void Observe(Task<int> call,string name,ref bool reported,ref string error)
    {
        if(call==null || !call.IsCompleted || reported) return;
        reported=true;
        if(call.IsFaulted) {
            Exception e=call.Exception.GetBaseException();
            var win=e as Win32Exception;
            string code=win==null?"0x"+e.HResult.ToString("X8"):"Win32 "+win.NativeErrorCode;
            error=name+" ("+code+") "+e.Message;
            log(error);
        } else {
            AcceptedPid=call.Result;
            log(name+" accepted PID "+AcceptedPid);
        }
    }
    public void Update(double seconds,bool live)
    {
        if(Failure!=null) return;
        Observe(first,firstName,ref firstReported,ref firstError);
        Observe(second,secondName,ref secondReported,ref secondError);
        if(live) {
            if(!hadWindow) log("Codex window visible after "+seconds.ToString("F2")+"s");
            hadWindow=true;
            return;
        }
        if(hadWindow) log("Codex window no longer visible. Waiting for the main window.");
        hadWindow=false;
        if(second==null && (firstError!=null || seconds>=nextRetryCheck)) {
            // A live embedded client may still be loading. Retry only after
            // its bounded handshake fails or the accepted child exits.
            if(firstError==null && stillStarting!=null &&
               (!firstReported || stillStarting(AcceptedPid))) {
                nextRetryCheck=seconds+.5;
            } else {
                log("No visible main window. Trying "+secondName+".");
                second=alternate();
            }
        }
        if(firstError!=null && secondError!=null)
            Failure="Windows 未能启动 Codex。"+Environment.NewLine+firstError+Environment.NewLine+secondError;
        else if(seconds>=25)
            Failure="等待了 25 秒，仍未找到 Codex 主窗口。请在开始菜单中尝试打开 ChatGPT（Codex）。";
        if(Failure!=null) log(Failure);
    }
}
