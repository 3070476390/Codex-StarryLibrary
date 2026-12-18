using System;
using System.Collections.Generic;
using System.IO;
using System.Runtime.InteropServices;
using System.Runtime.Serialization;
using System.Runtime.Serialization.Json;
using System.Text;

[DataContract]
internal sealed class SavedWindow
{
    [DataMember] public int x {get;set;}
    [DataMember] public int y {get;set;}
    [DataMember] public int width {get;set;}
    [DataMember] public int height {get;set;}
    [DataMember] public bool isMaximized {get;set;}
    [DataMember] public bool isFullScreen {get;set;}
    public bool Valid {
        get { return width>=250 && height>=160 && width<=32768 && height<=32768 &&
                     x>=-100000 && x<=100000 && y>=-100000 && y<=100000; }
    }

    [DataContract] sealed class OldState {
        [DataMember(Name="electron-main-window-bounds")] public SavedWindow bounds {get;set;}
    }

    // Read exactly one record. No writes, migrations, or cached copy of app data.
    [DllImport("winsqlite3.dll",CallingConvention=CallingConvention.Cdecl)]
    static extern int sqlite3_open_v2(byte[] path,out IntPtr db,int flags,IntPtr vfs);
    [DllImport("winsqlite3.dll",CallingConvention=CallingConvention.Cdecl)]
    static extern int sqlite3_prepare_v2(IntPtr db,byte[] sql,int length,out IntPtr query,IntPtr tail);
    [DllImport("winsqlite3.dll",CallingConvention=CallingConvention.Cdecl)]
    static extern int sqlite3_step(IntPtr query);
    [DllImport("winsqlite3.dll",CallingConvention=CallingConvention.Cdecl)]
    static extern IntPtr sqlite3_column_text16(IntPtr query,int column);
    [DllImport("winsqlite3.dll",CallingConvention=CallingConvention.Cdecl)]
    static extern int sqlite3_finalize(IntPtr query);
    [DllImport("winsqlite3.dll",CallingConvention=CallingConvention.Cdecl)]
    static extern int sqlite3_close(IntPtr db);

    static SavedWindow FromDatabase(string path)
    {
        IntPtr db=IntPtr.Zero, statement=IntPtr.Zero;
        try {
            const string sql="SELECT value FROM settings WHERE scope='global' AND key='electron-main-window-bounds' AND length(value)<4096";
            if(sqlite3_open_v2(Encoding.UTF8.GetBytes(path+"\0"),out db,1,IntPtr.Zero)!=0) return null;
            if(sqlite3_prepare_v2(db,Encoding.UTF8.GetBytes(sql+"\0"),-1,out statement,IntPtr.Zero)!=0) return null;
            if(sqlite3_step(statement)!=100) return null;
            string json=Marshal.PtrToStringUni(sqlite3_column_text16(statement,0));
            if(string.IsNullOrEmpty(json)) return null;
            using(var input=new MemoryStream(Encoding.UTF8.GetBytes(json)))
                return (SavedWindow)new DataContractJsonSerializer(typeof(SavedWindow)).ReadObject(input);
        }
        finally {
            if(statement!=IntPtr.Zero) sqlite3_finalize(statement);
            if(db!=IntPtr.Zero) sqlite3_close(db);
        }
    }
    public static SavedWindow Read()
    {
        try {
            string dir=Environment.GetEnvironmentVariable("CODEX_HOME");
            if(string.IsNullOrWhiteSpace(dir))
                dir=Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.UserProfile),".codex");
            string prefix=Path.Combine(dir,".codex-global-state");
            if(File.Exists(prefix+".sqlite")) return FromDatabase(prefix+".sqlite");
            if(File.Exists(prefix+".json")) {
                using(var input=File.Open(prefix+".json",FileMode.Open,FileAccess.Read,FileShare.ReadWrite|FileShare.Delete))
                    return ((OldState)new DataContractJsonSerializer(typeof(OldState)).ReadObject(input)).bounds;
            }
        } catch(IOException) {} catch(UnauthorizedAccessException) {} catch(SerializationException) {}
          catch(DllNotFoundException) {} catch(EntryPointNotFoundException) {} catch(System.Xml.XmlException) {}
        return null;
    }
}

[StructLayout(LayoutKind.Sequential)]
internal struct Pixels
{
    public int left,top,right,bottom;
    public int Width { get {return right-left;} }
    public int Height { get {return bottom-top;} }
    public Pixels(int x,int y,int width,int height) {left=x;top=y;right=x+width;bottom=y+height;}
    public override string ToString() {return string.Format("{0},{1} {2}x{3}",left,top,Width,Height);}
    public Pixels Intersect(Pixels b) {
        int x=Math.Max(left,b.left), y=Math.Max(top,b.top);
        return new Pixels(x,y,Math.Max(0,Math.Min(right,b.right)-x),Math.Max(0,Math.Min(bottom,b.bottom)-y));
    }
}

internal sealed class DisplayArea
{
    public Pixels screen,work;
    public double scale;
    public bool primary;
    public Pixels logical;
    public DisplayArea(Pixels bounds,Pixels usable,double dpiScale,bool main)
    {
        screen=bounds;work=usable;scale=dpiScale;primary=main;
        logical=new Pixels(Round(screen.left/scale),Round(screen.top/scale),
                           Round(screen.Width/scale),Round(screen.Height/scale));
    }
    static int Round(double n) {return (int)Math.Round(n);}

    // Chromium anchors adjacent displays to the edge of the neighbouring DIP
    // rectangle. Scaling the virtual desktop origin by each monitor's DPI can
    // otherwise place a window on the wrong screen.
    public static void Connect(List<DisplayArea> screens)
    {
        var pending=new List<DisplayArea>(screens);
        var known=new List<DisplayArea>();
        DisplayArea main=pending.Find(s=>s.primary)??pending[0];
        pending.Remove(main);known.Add(main);
        for(int i=0;i<known.Count;i++) {
            DisplayArea a=known[i];
            foreach(DisplayArea b in pending.ToArray()) {
                int x,y;
                if((a.screen.right==b.screen.left || a.screen.left==b.screen.right) &&
                   Math.Min(a.screen.bottom,b.screen.bottom)>Math.Max(a.screen.top,b.screen.top)) {
                    x=a.screen.right==b.screen.left?a.logical.right:a.logical.left-b.logical.Width;
                    y=a.logical.top+Round((b.screen.top-a.screen.top)/a.scale);
                } else if((a.screen.bottom==b.screen.top || a.screen.top==b.screen.bottom) &&
                   Math.Min(a.screen.right,b.screen.right)>Math.Max(a.screen.left,b.screen.left)) {
                    y=a.screen.bottom==b.screen.top?a.logical.bottom:a.logical.top-b.logical.Height;
                    x=a.logical.left+Round((b.screen.left-a.screen.left)/a.scale);
                } else continue;
                b.logical=new Pixels(x,y,b.logical.Width,b.logical.Height);
                pending.Remove(b);known.Add(b);
            }
        }
    }
    public static Pixels Predict(List<DisplayArea> screens,SavedWindow saved,out bool square)
    {
        square=false;
        DisplayArea chosen=screens.Find(s=>s.primary)??screens[0];
        long best=0;
        if(saved!=null && saved.Valid) {
            Pixels wanted=new Pixels(saved.x,saved.y,saved.width,saved.height);
            foreach(DisplayArea s in screens) {
                Pixels part=wanted.Intersect(s.logical);
                long area=(long)part.Width*part.Height;
                if(area>best) {best=area;chosen=s;}
            }
            if(saved.isFullScreen || saved.isMaximized) {
                square=true;
                return saved.isFullScreen?chosen.screen:chosen.work;
            }
            if(best>0) {
                int x=chosen.screen.left+Round((saved.x-chosen.logical.left)*chosen.scale);
                int y=chosen.screen.top+Round((saved.y-chosen.logical.top)*chosen.scale);
                return new Pixels(x,y,Round(saved.width*chosen.scale),Round(saved.height*chosen.scale));
            }
        }
        // A missing state file or a disconnected monitor should not hide the splash.
        Pixels work=chosen.work;
        int w=Math.Min(work.Width,Round(chosen.scale*(saved!=null && saved.Valid?saved.width:1280)));
        int h=Math.Min(work.Height,Round(chosen.scale*(saved!=null && saved.Valid?saved.height:860)));
        return new Pixels(work.left+(work.Width-w)/2,work.top+(work.Height-h)/2,w,h);
    }
}

internal static class Placement
{
    [StructLayout(LayoutKind.Sequential)] struct MonitorInfo {public int size;public Pixels screen,work;public int flags;}
    delegate bool MonitorCallback(IntPtr monitor,IntPtr dc,IntPtr bounds,IntPtr data);
    [DllImport("user32.dll")] static extern bool EnumDisplayMonitors(IntPtr dc,IntPtr clip,MonitorCallback callback,IntPtr data);
    [DllImport("user32.dll")] static extern bool GetMonitorInfo(IntPtr monitor,ref MonitorInfo info);
    [DllImport("shcore.dll")] static extern int GetDpiForMonitor(IntPtr monitor,int type,out uint x,out uint y);
    [DllImport("user32.dll")] static extern IntPtr MonitorFromWindow(IntPtr window,uint flags);
    [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr window);
    [DllImport("user32.dll")] static extern bool IsIconic(IntPtr window);
    [DllImport("user32.dll")] static extern bool IsZoomed(IntPtr window);
    [DllImport("user32.dll")] internal static extern bool GetWindowRect(IntPtr window,out Pixels bounds);
    [DllImport("user32.dll")] static extern bool SetWindowPos(IntPtr window,IntPtr after,int x,int y,int w,int h,uint flags);
    [DllImport("dwmapi.dll")] static extern int DwmGetWindowAttribute(IntPtr window,int key,out Pixels frame,int bytes);
    [DllImport("dwmapi.dll",EntryPoint="DwmGetWindowAttribute")] static extern int DwmFlag(IntPtr window,int key,out int value,int bytes);
    public static List<DisplayArea> Displays()
    {
        var monitors=new List<DisplayArea>();
        EnumDisplayMonitors(IntPtr.Zero,IntPtr.Zero,delegate(IntPtr mon,IntPtr dc,IntPtr r,IntPtr data) {
            var info=new MonitorInfo{size=Marshal.SizeOf(typeof(MonitorInfo))};
            if(!GetMonitorInfo(mon,ref info)) return true;
            uint x,y;
            if(GetDpiForMonitor(mon,0,out x,out y)!=0 || x==0) x=96;
            monitors.Add(new DisplayArea(info.screen,info.work,x/96.0,(info.flags&1)!=0));
            return true;
        },IntPtr.Zero);
        if(monitors.Count==0) monitors.Add(new DisplayArea(new Pixels(0,0,1280,720),new Pixels(0,0,1280,720),1,true));
        DisplayArea.Connect(monitors);
        return monitors;
    }
    public static bool Live(IntPtr target,out Pixels frame,out bool square)
    {
        frame=new Pixels();square=false;
        if(target==IntPtr.Zero || !IsWindowVisible(target) || IsIconic(target)) return false;
        int cloaked;
        if(DwmFlag(target,14,out cloaked,4)==0 && cloaked!=0) return false;
        // Extended frame bounds exclude Windows' invisible sizing border.
        if(DwmGetWindowAttribute(target,9,out frame,16)!=0 && !GetWindowRect(target,out frame)) return false;
        square=IsZoomed(target);
        var info=new MonitorInfo{size=Marshal.SizeOf(typeof(MonitorInfo))};
        if(GetMonitorInfo(MonitorFromWindow(target,2),ref info)) {
            if(frame.Equals(info.screen)) square=true;
            else if(square) frame=frame.Intersect(info.work);
        }
        return frame.Width>=250 && frame.Height>=160;
    }
    // This function is called only with the splash's own HWND.
    public static void AlignSplash(IntPtr hwnd,Pixels p)
    {
        Pixels actual;
        if(GetWindowRect(hwnd,out actual) && p.Equals(actual)) return;
        const uint NoActivateOrReorder=0x0010|0x0004|0x0200;
        SetWindowPos(hwnd,IntPtr.Zero,p.left,p.top,p.Width,p.Height,NoActivateOrReorder);
    }
}
