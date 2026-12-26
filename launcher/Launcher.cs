using System;
using System.Diagnostics;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;
using System.Threading.Tasks;
using System.Windows;
using System.Windows.Input;
using System.Windows.Interop;
using System.Windows.Media;
using System.Windows.Media.Imaging;
using System.Windows.Threading;

[assembly: System.Reflection.AssemblyTitle("Codex-StarryLibrary")]
[assembly: System.Reflection.AssemblyProduct("星夜藏书阁")]
[assembly: System.Reflection.AssemblyVersion("1.1.1.0")]
[assembly: System.Reflection.AssemblyFileVersion("1.1.1.0")]

internal static class DesktopApp
{
    [DllImport("kernel32.dll")] static extern IntPtr OpenProcess(uint access, bool inherit, int id);
    [DllImport("kernel32.dll")] static extern bool CloseHandle(IntPtr handle);
    [DllImport("kernel32.dll", CharSet=CharSet.Unicode, ExactSpelling=true)]
    static extern int GetPackageFamilyName(IntPtr process, ref uint count, StringBuilder name);
    [DllImport("kernel32.dll", CharSet=CharSet.Unicode, ExactSpelling=true)]
    static extern bool QueryFullProcessImageNameW(IntPtr process,uint flags,StringBuilder path,ref uint count);
    [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr hwnd);
    [DllImport("user32.dll")] internal static extern bool IsIconic(IntPtr hwnd);
    [DllImport("user32.dll")] static extern bool IsHungAppWindow(IntPtr hwnd);
    [DllImport("user32.dll")] static extern bool SetForegroundWindow(IntPtr hwnd);
    [DllImport("user32.dll")] static extern bool ShowWindowAsync(IntPtr hwnd, int command);
    const int AppModelErrorNoPackage=15700;
    static readonly Lazy<string> registered=new Lazy<string>(
        ()=>Activation.FinalPath(Activation.InstalledExecutable()));

    // Legacy direct launches can still lack an AppModel identity.
    // Accept only the executable named by the registered Codex App manifest.
    // Never treat access failures, partial paths or matching process names as proof.
    internal static bool MatchesClient(int status,string family,string path,string installed)
    {
        if(status==0)return string.Equals(family,Activation.Family,StringComparison.OrdinalIgnoreCase);
        return status==AppModelErrorNoPackage && !string.IsNullOrEmpty(installed) &&
               string.Equals(path,installed,StringComparison.OrdinalIgnoreCase);
    }
    static bool IsCodex(int id)
    {
        IntPtr handle=OpenProcess(0x1000,false,id);
        if (handle==IntPtr.Zero) return false;
        try {
            uint count=256;
            var value=new StringBuilder((int)count);
            int status=GetPackageFamilyName(handle,ref count,value);
            if(status!=AppModelErrorNoPackage) return MatchesClient(status,value.ToString(),null,null);
            var path=new StringBuilder(32768);
            count=(uint)path.Capacity;
            if(!QueryFullProcessImageNameW(handle,0,path,ref count))return false;
            return MatchesClient(status,null,Activation.FinalPath(path.ToString()),registered.Value);
        } catch(IOException) {return false;}
          catch(UnauthorizedAccessException) {return false;}
          catch(System.Xml.XmlException) {return false;}
          catch(System.ComponentModel.Win32Exception) {return false;}
        finally { CloseHandle(handle); }
    }
    public static IntPtr Window() {return Window(0);}
    internal static IntPtr Window(int preferredPid)
    {
        IntPtr minimized=IntPtr.Zero,visible=IntPtr.Zero,preferred=IntPtr.Zero;
        foreach(string name in new[]{"ChatGPT","Codex"}) {
            foreach(Process p in Process.GetProcessesByName(name)) {
                using (p) {
                    try {
                        IntPtr hwnd=p.MainWindowHandle;
                        if(hwnd==IntPtr.Zero || !IsWindowVisible(hwnd) || !IsCodex(p.Id) ||
                           IsHungAppWindow(hwnd) || EmbeddedWallpaper.IsTrial(p)) continue;
                        Pixels rect; bool square;
                        if(IsIconic(hwnd)) minimized=hwnd;
                        else if(Placement.Live(hwnd,out rect,out square)) visible=hwnd;
                        else continue;
                        if(p.Id==preferredPid) preferred=hwnd;
                    }
                    catch(InvalidOperationException) {}
                    catch(System.ComponentModel.Win32Exception) {}
                }
            }
            if(preferred!=IntPtr.Zero) return preferred;
            if(preferredPid==0 && visible!=IntPtr.Zero) return visible;
        }
        // A short-lived secondary process can reactivate an existing window.
        return visible!=IntPtr.Zero?visible:minimized;
    }
    public static bool Restore(IntPtr window)
    {
        if(IsIconic(window)) ShowWindowAsync(window,9);
        return SetForegroundWindow(window);
    }

    public static bool TryExistingWindow()
    {
        IntPtr window=Window();
        if(window==IntPtr.Zero) return false;
        bool minimized=IsIconic(window);
        bool foreground=Restore(window);
        // ShowWindowAsync may still be pending when foreground access is granted.
        if(minimized) {
            for(int i=0;i<30 && IsIconic(window);i++) Thread.Sleep(25);
        }
        Pixels rect;bool square;
        if(!Placement.Live(window,out rect,out square) || IsHungAppWindow(window))return false;
        LaunchLog.Write("Reused existing Codex window. Foreground="+foreground+
            ". Wallpaper unchanged until next full start.");
        return true;
    }
}

internal sealed class Splash : Window
{
    LibraryArt art;
    GpuSurface gpu;
    FrameClock clock;
    Task<IntPtr> discovery;
    double completion;
    bool retry;
    readonly double[] samples=new double[3500];
    int sampleCount;
    public bool Hardware {get {return clock!=null;}}
    readonly Stopwatch watch=new Stopwatch();
    readonly DispatcherTimer tick=new DispatcherTimer {Interval=TimeSpan.FromMilliseconds(55)};
    readonly bool preview,verify,coldTest;
    readonly Func<IntPtr> findWindow;
    readonly LaunchRequest launch;
    readonly WorkspaceReady workspace;
    public PageEvidence Evidence {get{return workspace==null?PageEvidence.None:workspace.Policy.Reason;}}
    public bool Finished {get;private set;}
    public bool WaveStarted {get;private set;}
    public event Action RippleStarted;
    public bool Aligned {get;private set;}
    public Pixels Initial,FirstFrame,Last;
    public int CheckedFrames,Mismatches;
    double nextProbe,stableSince=-1,previousFrame=-1,rippleAt=-1;
    bool square,skipped,clipFailed,timeoutFading,artRequested;
    Ripple clip;
    readonly float[] fallbackLayout=new float[12];
    IntPtr target,own,restored,prepared;

    public Splash(bool sample, bool test, bool cold,Func<IntPtr> lookup=null,LaunchRequest request=null)
    {
        preview=sample; verify=test; coldTest=cold;
        launch=request;
        if(!preview) workspace=new WorkspaceReady(verify?(Action<string>)Console.WriteLine:LaunchLog.Write);
        findWindow=lookup??(()=>DesktopApp.Window(launch==null?0:launch.AcceptedPid));
        Title="星夜藏书阁 · Codex";
        WindowStyle=WindowStyle.None;
        ResizeMode=ResizeMode.NoResize;
        WindowStartupLocation=WindowStartupLocation.Manual;
        ShowInTaskbar=false;Topmost=!verify;
        if(verify) {ShowActivated=false;IsHitTestVisible=false;}
        Background=new SolidColorBrush(Color.FromRgb(10,6,30));
        SizeChanged+=delegate {UpdateClip();};
        MouseLeftButtonDown+=delegate { Skip(); };
        KeyDown+=delegate(object sender,KeyEventArgs args){if(args.Key==Key.Escape) Skip();};
        Closed+=delegate {
            tick.Stop();CompositionTarget.Rendering-=Update;
            if(clock!=null) clock.Dispose();
            if(gpu!=null) gpu.Dispose();
        };
        tick.Tick+=Update;
    }

    void Skip()
    {
        if(launch==null) {Close();return;}
        // Skip only the animation. Keep the dispatcher alive until the app
        // has a window or both activation attempts have failed.
        skipped=true;
        Hide();
    }

    void UpdateClip()
    {
        GpuSurface.Clip(own,square,clip);
    }

    void Reveal(Ripple wave)
    {
        if(!wave.Open && !clip.Open && !clipFailed) return;
        if(!wave.Open) {
            // The target was closed or replaced during the reveal.
            WaveStarted=false;
            clip=new Ripple();UpdateClip();
            if(clipFailed && !verify) GpuSurface.Alpha(own,1,false);
            clipFailed=false;
            return;
        }
        if(!clipFailed && (clip.X!=wave.X || clip.Y!=wave.Y ||
                           clip.Radius!=wave.Radius || clip.Vertical!=wave.Vertical)) {
            if(GpuSurface.Clip(own,square,wave)) {
                clip=wave;
                if(!WaveStarted) {
                    WaveStarted=true;
                    double applied=watch.Elapsed.TotalSeconds;
                    string message="Ripple visible at "+applied.ToString("F3")+"s, "+
                                   ((applied-rippleAt)*1000).ToString("F1")+"ms after trigger";
                    if(verify) Console.WriteLine(message);
                    else if(!preview) LaunchLog.Write(message);
                    if(RippleStarted!=null) RippleStarted();
                }
            }
            else {
                clipFailed=true;
                if(verify) throw new InvalidOperationException("Unable to apply ripple");
                LaunchLog.Write("Window region unavailable, using opacity fade.");
            }
        }
        if(clipFailed && !verify) GpuSurface.Alpha(own,1-wave.Phase,false);
    }

    void Legacy(Exception error)
    {
        if(clock!=null){clock.Dispose();clock=null;}
        if(gpu!=null){gpu.Dispose();gpu=null;}
        if(error!=null) {
            LaunchLog.Write("Direct3D unavailable. WPF fallback. "+error.Message);
            if(verify) Console.Error.WriteLine(error);
        }
        art=new LibraryArt();
        Content=art;
        CompositionTarget.Rendering+=Update;
    }

    public void Report()
    {
        if(!Hardware) {Console.WriteLine("WPF fallback");return;}
        double end=rippleAt>0?rippleAt:26;
        foreach(var period in new[]{new[]{0.15,Math.Min(1.25,end)},new[]{1.25,Math.Min(2.25,end)},
            new[]{2.25,Math.Min(3.42,end)},new[]{3.42,end},new[]{end,end+HandoffPolicy.WaveDuration}}) {
            int n=0,missed=0;
            double total=0,maximum=0;
            var elapsed=new double[sampleCount];
            for(int i=1;i<sampleCount;i++) {
                if(samples[i]<period[0] || samples[i]>=period[1]) continue;
                double ms=(samples[i]-samples[i-1])*1000;
                elapsed[n++]=ms;total+=ms;maximum=Math.Max(maximum,ms);
                if(ms>25) missed++;
            }
            if(n==0) continue;
            Array.Sort(elapsed,0,n);
            Console.WriteLine("D3D11 {0:F2}-{1:F2}s n={2} rate={3:F1}/s p95={4:F2}ms max={5:F2}ms >25ms={6}",
                period[0],period[1],n,n*1000/total,elapsed[(int)((n-1)*.95)],maximum,missed);
        }
    }

    public void Start(bool forceWpf=false)
    {
        // Use restored bounds only before the actual frame exists. For preview
        // the live frame is available even when Codex hasn't saved a move yet.
        target=coldTest?IntPtr.Zero:findWindow();
        var displays=Placement.Displays();
        if(!Placement.Live(target,out Initial,out square))
            Initial=DisplayArea.Predict(displays,SavedWindow.Read(),out square);
        Last=Initial;
        var primary=displays.Find(s=>s.primary);
        double dpi=primary==null?1:primary.scale;
        Left=Initial.left/dpi;Top=Initial.top/dpi;
        Width=Initial.Width/dpi;Height=Initial.Height/dpi;
        own=new WindowInteropHelper(this).EnsureHandle();
        Placement.AlignSplash(own,Initial);
        if(verify && !GpuSurface.Alpha(own,0,true)) throw new InvalidOperationException("Cannot hide verification window");
        if(forceWpf) Legacy(null);
        else {
            try {gpu=new GpuSurface(own);}
            catch(Exception error) {Legacy(error);}
        }
        Show();
        if(verify && !GpuSurface.Alpha(own,0,true)) throw new InvalidOperationException("Verification window is visible");
        Placement.AlignSplash(own,Initial);
        Placement.GetWindowRect(own,out FirstFrame);
        UpdateClip();
        watch.Start();
        if(launch!=null) launch.Start();
        // The fallback timer also dismisses an occluded window when the
        // compositor stops raising frame events.
        if(gpu!=null) {
            clock=new FrameClock(Dispatcher,delegate {Update(null,EventArgs.Empty);},gpu.FramesPerSecond);
            clock.Start();
        }
        tick.Start();
    }

    bool Track(double t)
    {
        Pixels live;bool maximized;
        if(!Placement.Live(target,out live,out maximized)) {
            // Keep process enumeration off the display thread, including
            // during transparent timing checks when the client is minimized.
            if(discovery==null && t>=nextProbe) {
                discovery=Task.Run(findWindow);
                nextProbe=t+.10;
            }
            if(discovery==null || !discovery.IsCompleted) return false;
            if(discovery.IsFaulted) {
                string error="Window lookup failed. "+discovery.Exception.GetBaseException().Message;
                if(verify) Console.Error.WriteLine(error);else LaunchLog.Write(error);
                target=IntPtr.Zero;
            } else target=discovery.Result;
            discovery=null;
            if(launch!=null && target!=IntPtr.Zero && target!=restored && DesktopApp.IsIconic(target)) {
                restored=target;
                DesktopApp.Restore(target);
            }
            if(!Placement.Live(target,out live,out maximized)) return false;
        }
        if(!live.Equals(Last) || maximized!=square || stableSince<0) {
            stableSince=t;
            Last=live;
            square=maximized;
            UpdateClip();
        }
        // A monitor change can also trigger a delayed WM_DPICHANGED from WPF.
        Placement.AlignSplash(own,live);
        if(verify) {
            Pixels actual;
            Aligned=Placement.GetWindowRect(own,out actual) && actual.Equals(live);
            if(!Aligned) Mismatches++;
            CheckedFrames++;
        }
        return true;
    }

    void Update(object sender,EventArgs args)
    {
        double t=watch.Elapsed.TotalSeconds;
        if(gpu!=null) {
            if(sender==tick && t-previousFrame<.05) return;
            if(t-previousFrame<.003) return;
        } else if(t-previousFrame<.013) return;
        previousFrame=t;
        bool live=Track(t);
        if(launch!=null) {
            launch.Update(t,live);
            if(launch.Failure!=null) {Close();return;}
            retry=!live && launch.Retried;
            if(skipped) {
                if(!live) stableSince=-1;
                else if(t-stableSince>=.35) {Finished=true;Close();}
                return;
            }
        }
        if(!live) stableSince=-1;
        if(!preview) workspace.Update(t,live?target:IntPtr.Zero,stableSince>=0 && t-stableSince>=HandoffPolicy.WindowSettle);
        double start=preview?HandoffPolicy.PreviewStart:workspace.Policy.Began;
        bool timeout=Evidence==PageEvidence.Timeout;
        if(launch!=null && !preview && !timeout) {
            // Start behind the cover on a mounted route, or on page readiness
            // if this client did not publish a route. Never wait on a retry.
            if(!artRequested && (start>=0 || workspace.CanPrimeArtwork(launch.AcceptedPid))) {
                artRequested=true;
                EmbeddedWallpaper.Ready();
                LaunchLog.Write("Wallpaper requested on "+(start>=0?"ready page":"mounted route")+" at "+t.ToString("F2")+"s");
            }
            if(start>=0) {
                var policy=workspace.Policy;
                bool held=policy.WaitingForPlate;
                string plate=launch.Retried?"fallback":EmbeddedWallpaper.Plate;
                start=policy.Release(t,plate=="pending");
                if(!held && start<0) LaunchLog.Write("Waiting for visible 4K wallpaper");
                if(start==t) LaunchLog.Write("Wallpaper "+(plate=="pending"?"timeout":plate)+
                    ", reveal after "+((t-policy.Began)*1000).ToString("F0")+"ms");
            }
        }
        double elapsed=t-start;
        double flight=preview?elapsed/HandoffPolicy.Flight:workspace.Policy.Progress(t);
        completion=HandoffPolicy.Completion(flight);
        if(start<0) {
            if(launch==null && t>=27) {Close();return;}
            if(timeoutFading) {GpuSurface.Alpha(own,1,false);timeoutFading=false;}
            prepared=IntPtr.Zero;rippleAt=-1;
        } else if(elapsed>=0) {
            // Bring the actual client directly behind the topmost splash
            // before the first opening. Respect a switch to another app.
            if(live && !verify && IsActive && prepared!=target) {
                if(DesktopApp.Restore(target)) prepared=target;
            }
            if(timeout) {
                if(!verify && elapsed>=.19) {
                    timeoutFading=true;
                    GpuSurface.Alpha(own,(HandoffPolicy.TimeoutFade-elapsed)/.23,false);
                }
            } else rippleAt=preview?start+HandoffPolicy.Flight:start;
            double duration=timeout?HandoffPolicy.TimeoutFade:preview?HandoffPolicy.PreviewDuration:HandoffPolicy.WaveDuration;
            if(elapsed>=duration) {
                Finished=true;
                if(launch!=null && !verify) LaunchLog.Write("Handoff "+Evidence+" at "+t.ToString("F2")+"s");
                if(!preview && !verify && live && IsActive) DesktopApp.Restore(target);
                Close();return;
            }
        }
        if(gpu!=null) {
            Ripple wave;
            try {
                wave=gpu.Draw(t,completion,retry,flight);
            } catch(Exception e) {Legacy(e);wave=new Ripple();}
            if(gpu!=null) {
                Reveal(wave);
                if((verify || preview) && sampleCount<samples.Length) samples[sampleCount++]=watch.Elapsed.TotalSeconds;
                return;
            }
        }
        SceneFrame.Layout(fallbackLayout,Last.Width,Last.Height);
        art.Wave=Ripple.At(fallbackLayout,Last.Width,Last.Height,flight);
        Reveal(art.Wave);
        art.Seconds=t;art.Completion=completion;art.Retrying=retry;art.Flight=flight;art.InvalidateVisual();
    }
}

internal static class Program
{
    [STAThread] static int Main(string[] args)
    {
        AppContext.SetSwitch("Switch.System.Windows.DoNotScaleForDpiChanges",false);
        string mode=args.Length==0?"":args[0];
        if(mode=="--sync-start-menu" && args.Length==1)return StartMenuLink.Sync();
        if(mode.StartsWith("--wallpaper-",StringComparison.Ordinal) || mode=="--set" ||
           mode=="--settings" || mode=="--trial" || mode=="--check")
            return EmbeddedWallpaper.Command(args);
        if(mode=="--test-render" || mode=="--test-wpf") {
            int w=args.Length>=3?int.Parse(args[1]):960;
            int h=args.Length>=3?int.Parse(args[2]):540;
            if(w<250 || h<160 || w>7680 || h>4320) return 2;
            int millis=args.Length>=4?int.Parse(args[3]):4240;
            if(millis<0 || millis>15000) return 2;
            string path=args.Length>=3?"layout-"+w+"x"+h+(args.Length>=4?"-"+millis:"")+".png":"launcher-test.png";
            if(mode=="--test-render") {
                try {
                    var hidden=new Window {WindowStyle=WindowStyle.None,ResizeMode=ResizeMode.NoResize,ShowInTaskbar=false};
                    IntPtr hwnd=new WindowInteropHelper(hidden).EnsureHandle();
                    using(var canvas=new GpuCanvas(hwnd,w,h)) {
                        canvas.Render(millis*.001,0,false,false);
                        canvas.Save(path);
                    }
                    hidden.Close();
                    return 0;
                } catch(Exception e){Console.Error.WriteLine(e);return 18;}
            }
            var view=new LibraryArt{Seconds=millis*.001};
            view.Measure(new Size(w,h));
            view.Arrange(new Rect(0,0,w,h));
            var b=new RenderTargetBitmap(w,h,96,96,PixelFormats.Pbgra32);
            b.Render(view);
            var outFile=new PngBitmapEncoder();
            outFile.Frames.Add(BitmapFrame.Create(b));
            using(var stream=File.Create(path)) outFile.Save(stream);
            return 0;
        }
        bool preview=mode=="--preview" || mode=="--verify-preview";
        bool verify=mode=="--verify-window" || mode=="--verify-preview" || mode=="--verify-cold";
        if(mode!="" && !preview && !verify) return 2;
        bool first;
        using (var mutex=new Mutex(true,@"Local\StarryLibrary.Codex.Splash.Windows",out first)) {
            if(!first) return 0;
            try {
                if(!preview && !verify && DesktopApp.TryExistingWindow()) {
                    StartMenuLink.Sync();
                    return 0;
                }
                var app=new Application();
                var request=preview||verify?null:EmbeddedWallpaper.CreateRequest();
                var splash=new Splash(preview,verify,mode=="--verify-cold",null,request);
                if(request!=null) splash.RippleStarted+=EmbeddedWallpaper.Ready;
                int exit;
                try {
                    splash.Start();
                    exit=app.Run();
                } finally {
                    // Skipping the animation or falling back to a fade has no ripple.
                    if(request!=null) EmbeddedWallpaper.Ready();
                }
                if(preview && !verify) splash.Report();
                if(request!=null && request.Failure!=null) {
                    string details=LaunchLog.Location==null?"":"\n\n启动日志保存在\n"+LaunchLog.Location;
                    MessageBox.Show(request.Failure+details,"未能打开 Codex",MessageBoxButton.OK,MessageBoxImage.Warning);
                    return 17;
                }
                if(verify) {
                    splash.Report();
                    Console.WriteLine("first {0}, last {1}, live frames {2}, mismatches {3}",splash.FirstFrame,splash.Last,splash.CheckedFrames,splash.Mismatches);
                    if(!splash.Finished) return 13;
                    if(!preview && splash.Evidence==PageEvidence.Timeout) return 19;
                    if(!splash.WaveStarted) return 20;
                    if(!splash.FirstFrame.Equals(splash.Initial)) return 16;
                    if(splash.Mismatches>0 || (!splash.Aligned && !preview)) return 15;
                }
                return exit;
            } catch(Exception error) {
                if(verify) {Console.Error.WriteLine(error);return 14;}
                if(!preview) LaunchLog.Write("Launcher failure "+error.GetType().Name+" "+error.Message);
                MessageBox.Show(error.Message,"星夜藏书阁",MessageBoxButton.OK,MessageBoxImage.Warning);
                return 1;
            }
        }
    }
}
