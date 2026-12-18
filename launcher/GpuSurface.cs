using System;
using System.ComponentModel;
using System.Runtime.InteropServices;
using System.Windows.Interop;

// The native child owns a separate swap chain. WPF handles activation, layout
// and input only. No copies of a rendered frame pass through the WPF compositor.
internal sealed class GpuSurface : IDisposable
{
    [DllImport("user32.dll",CharSet=CharSet.Unicode,SetLastError=true)]
    static extern IntPtr CreateWindowEx(uint ex,string cls,string name,uint style,int x,int y,int w,int h,
                                         IntPtr parent,IntPtr menu,IntPtr instance,IntPtr data);
    [DllImport("user32.dll")] static extern bool DestroyWindow(IntPtr window);
    [DllImport("user32.dll")] static extern bool ShowWindow(IntPtr window,int command);
    [DllImport("user32.dll")] static extern bool GetClientRect(IntPtr window,out Pixels bounds);
    [DllImport("user32.dll")] static extern bool SetWindowPos(IntPtr window,IntPtr after,int x,int y,int w,int h,uint flags);
    [DllImport("user32.dll")] static extern int GetWindowLong(IntPtr window,int index);
    [DllImport("user32.dll")] static extern int SetWindowLong(IntPtr window,int index,int value);
    [DllImport("user32.dll")] static extern bool SetLayeredWindowAttributes(IntPtr window,uint key,byte alpha,uint flags);
    [DllImport("user32.dll")] static extern bool GetLayeredWindowAttributes(IntPtr window,out uint key,out byte alpha,out uint flags);
    [DllImport("user32.dll")] static extern int SetWindowRgn(IntPtr window,IntPtr region,bool redraw);
    [DllImport("gdi32.dll")] static extern IntPtr CreateRectRgn(int left,int top,int right,int bottom);
    [DllImport("gdi32.dll")] static extern IntPtr CreateEllipticRgn(int left,int top,int right,int bottom);
    [DllImport("gdi32.dll")] static extern int CombineRgn(IntPtr result,IntPtr first,IntPtr second,int mode);
    [DllImport("gdi32.dll")] static extern IntPtr CreateRoundRectRgn(int left,int top,int right,int bottom,int dx,int dy);
    [DllImport("gdi32.dll")] static extern bool DeleteObject(IntPtr obj);
    [DllImport("user32.dll")] static extern IntPtr GetDC(IntPtr h);
    [DllImport("user32.dll")] static extern int ReleaseDC(IntPtr h,IntPtr dc);
    [DllImport("gdi32.dll")] static extern int GetDeviceCaps(IntPtr dc,int index);
    [DllImport("user32.dll")] static extern uint GetDpiForWindow(IntPtr h);

    readonly IntPtr parent;
    IntPtr child;
    GpuCanvas canvas;
    public int FramesPerSecond {get;private set;}
    public GpuSurface(IntPtr window)
    {
        parent=window;
        Pixels size;
        if(!GetClientRect(window,out size) || size.Width<1 || size.Height<1)
            throw new InvalidOperationException("Invalid render area");
        // WS_CHILD | WS_DISABLED. Mouse clicks go to the splash, including
        // while the real app has focus and is starting behind it.
        child=CreateWindowEx(0,"STATIC","",0x48000004,0,0,size.Width,size.Height,
                             window,IntPtr.Zero,IntPtr.Zero,IntPtr.Zero);
        if(child==IntPtr.Zero) throw new Win32Exception(Marshal.GetLastWin32Error());
        try {
            canvas=new GpuCanvas(child,size.Width,size.Height);
            IntPtr dc=GetDC(window);
            int hz=GetDeviceCaps(dc,116);
            ReleaseDC(window,dc);
            FramesPerSecond=hz<48 || hz>500?60:hz/((hz+119)/120);
            ShowWindow(child,4);
            canvas.Render(0,0,false,true);
        } catch { Dispose();throw; }
    }
    // A non-per-pixel WPF HwndTarget normally strips WS_EX_LAYERED from a
    // style change. Allow just this explicit constant-alpha transition so
    // Windows fades the parent and the swap-chain child as a single window.
    static IntPtr AllowFade(IntPtr window,int msg,IntPtr index,IntPtr change,ref bool handled)
    {
        if(msg==0x007C && index==new IntPtr(-20) && (Marshal.ReadInt32(change,4)&0x80000)!=0)
            handled=true;
        return IntPtr.Zero;
    }
    public static bool Alpha(IntPtr window,double value,bool hidden)
    {
        const int layered=0x80000,transparent=0x20;
        int style=GetWindowLong(window,-20);
        if((style&layered)==0) {
            var source=HwndSource.FromHwnd(window);
            source.AddHook(AllowFade);
            try {SetWindowLong(window,-20,style|layered|(hidden?transparent:0));}
            finally {source.RemoveHook(AllowFade);}
        }
        byte requested=(byte)Math.Round(Math.Min(1,Math.Max(0,value))*255);
        uint key,flags;byte actual;
        return SetLayeredWindowAttributes(window,0,requested,2) &&
            GetLayeredWindowAttributes(window,out key,out actual,out flags) && requested==actual;
    }
    // The window behind us remains live and interactive inside the ellipse.
    // Don't read its pixels, move it, or modify its window region.
    public static bool Clip(IntPtr window,bool square,Ripple wave)
    {
        Pixels rect;
        if(window==IntPtr.Zero || !GetClientRect(window,out rect)) return false;
        if(square && !wave.Open) return SetWindowRgn(window,IntPtr.Zero,true)!=0;
        int diameter=(int)Math.Round(GetDpiForWindow(window)/6.0);
        IntPtr region=square?CreateRectRgn(0,0,rect.Width,rect.Height):
            CreateRoundRectRgn(0,0,rect.Width+1,rect.Height+1,diameter,diameter);
        if(region==IntPtr.Zero) return false;
        try {
            if(wave.Open) {
                IntPtr hole=CreateEllipticRgn(wave.X-wave.Radius,wave.Y-wave.Vertical,
                                             wave.X+wave.Radius,wave.Y+wave.Vertical);
                if(hole==IntPtr.Zero) return false;
                try {if(CombineRgn(region,region,hole,4)==0) return false;} // RGN_DIFF
                finally {DeleteObject(hole);}
            }
            if(SetWindowRgn(window,region,!wave.Open)==0) return false;
            region=IntPtr.Zero; // Windows takes ownership on success.
            return true;
        } finally {if(region!=IntPtr.Zero) DeleteObject(region);}
    }
    public Ripple Draw(double t,double completion,bool retry,double? flight)
    {
        Pixels rect;
        if(!GetClientRect(parent,out rect) || rect.Width<=0 || rect.Height<=0) return new Ripple();
        if(canvas.Width!=rect.Width || canvas.Height!=rect.Height) {
            SetWindowPos(child,IntPtr.Zero,0,0,rect.Width,rect.Height,0x0014);
            canvas.Resize(rect.Width,rect.Height);
        }
        return canvas.Render(t,completion,retry,true,flight);
    }
    public void Dispose()
    {
        if(canvas!=null){canvas.Dispose();canvas=null;}
        if(child!=IntPtr.Zero){DestroyWindow(child);child=IntPtr.Zero;}
    }
}
