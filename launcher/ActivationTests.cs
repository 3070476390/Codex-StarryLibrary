using System;
using System.Threading.Tasks;
using System.Windows;
using System.Windows.Interop;
using System.Windows.Media;
using System.Windows.Media.Imaging;

internal static class ActivationTests
{
    static void Require(bool value,string message)
    {
        if(!value) throw new Exception(message);
    }
    static Task<int> Denied()
    {
        var refused=new TaskCompletionSource<int>();
        refused.SetException(new UnauthorizedAccessException("Simulated activation refusal"));
        return refused.Task;
    }
    static void CheckClientIdentity()
    {
        const string exe=@"C:\Program Files\WindowsApps\Test\app\ChatGPT.exe";
        Require(DesktopApp.MatchesClient(0,Activation.Family,null,null),"Missed the registered package");
        Require(DesktopApp.MatchesClient(15700,null,exe.ToLowerInvariant(),exe),
                "Rejected direct launch of the registered client");
        Require(!DesktopApp.MatchesClient(15700,null,@"C:\Other\ChatGPT.exe",exe) &&
                !DesktopApp.MatchesClient(15700,null,exe+".bak",exe) &&
                !DesktopApp.MatchesClient(15700,null,null,null) &&
                !DesktopApp.MatchesClient(0,"Another.Package",exe,exe) &&
                !DesktopApp.MatchesClient(5,null,exe,exe),"Accepted an unverified process");
        Console.WriteLine("Packaged and direct launches, wrong paths, wrong identity and query failures passed.");
    }

    // Recheck a real run without activating the app or changing its window.
    // This diagnostic can replay the PID's own event. A live splash still
    // ignores events from processes older than its launch request.
    static int InspectWindow(int pid)
    {
        IntPtr target=DesktopApp.Window(pid);
        Require(target!=IntPtr.Zero && DesktopApp.Window()==target,"No matching active window");
        using(var client=System.Diagnostics.Process.GetProcessById(pid))
            Require(client.MainWindowHandle==target,"Wrong process for window check");
        // A warm client deliberately ignores old startup spans. Exercise the
        // same non-interactive UI Automation fallback as the real splash.
        var ready=new WorkspaceReady(Console.WriteLine);
        var clock=System.Diagnostics.Stopwatch.StartNew();
        while(clock.Elapsed.TotalSeconds<6 && ready.Policy.Began<0) {
            ready.Update(clock.Elapsed.TotalSeconds,target,true);
            System.Threading.Thread.Sleep(20);
        }
        Require(ready.Policy.Reason==PageEvidence.Editor || ready.Policy.Reason==PageEvidence.Controls,
                "Interactive window not confirmed");
        return 0;
    }
    static int InspectStartup(int pid)
    {
        using(var client=System.Diagnostics.Process.GetProcessById(pid)) {
            var target=client.MainWindowHandle;
            Require(target!=IntPtr.Zero && DesktopApp.Window(pid)==target,"Cannot discover the requested Codex window");
            Require(!EmbeddedWallpaper.IsTrial(client),"Matched an isolated client");
            var stage=new StartupSignal(pid,client.StartTime.ToUniversalTime()).Poll();
            Console.WriteLine("PID {0} window {1} found, startup signal {2}, warm match {3}",
                pid,target,stage,DesktopApp.Window()==target);
            Require(stage==StartupStage.Ready,"No complete startup event for this PID");
        }
        return 0;
    }
    static void CheckPolicy()
    {
        Action<string> quiet=delegate {};
        int retries=0;
        Func<Task<int>> alternate=()=>{retries++;return Task.FromResult(222);};
        var primary=new LaunchRequest(()=>Task.FromResult(111),alternate,quiet);
        primary.Start();
        primary.Update(.2,false);primary.Update(1,true);primary.Update(10,true);
        Require(primary.AcceptedPid==111 && retries==0 && primary.Failure==null,"Unexpected second activation");

        var refused=new LaunchRequest(Denied,alternate,quiet);
        refused.Start();refused.Update(.1,false);refused.Update(.2,false);refused.Update(4,true);
        Require(retries==1 && refused.AcceptedPid==222 && refused.Failure==null,"Immediate fallback failed");

        var invisible=new LaunchRequest(()=>Task.FromResult(111),alternate,quiet);
        invisible.Start();invisible.Update(7.9,false);
        Require(!invisible.Retried,"Retried too soon");
        invisible.Update(8,false);invisible.Update(12,false);invisible.Update(24,false);
        Require(retries==2 && invisible.Failure==null,"Missing or repeated fallback");
        invisible.Update(25,false);
        Require(invisible.Failure!=null,"A PID without a window is not success");

        var transient=new LaunchRequest(()=>Task.FromResult(111),alternate,quiet);
        transient.Start();transient.Update(.2,true);transient.Update(1,false);
        transient.Update(8,false);transient.Update(8.5,true);
        Require(transient.Retried && transient.AcceptedPid==222 && transient.Failure==null,
                "A transient window prevented fallback");

        var blocked=new TaskCompletionSource<int>();
        var hung=new LaunchRequest(()=>blocked.Task,alternate,quiet);
        hung.Start();hung.Update(8.1,false);hung.Update(9,true);
        Require(hung.Retried && hung.AcceptedPid==222 && hung.Failure==null,"Hung call blocked fallback");

        var failure=new LaunchRequest(Denied,Denied,quiet);
        failure.Start();failure.Update(.1,false);failure.Update(.2,false);
        Require(failure.Failure!=null && failure.Failure.Contains("0x80070005"),"Dropped Windows error");
        Console.WriteLine("Passed activation, rejection, missing window, transient window, stalled activation, and double failure.");

        retries=0;
        bool alive=true;
        var handshake=new TaskCompletionSource<int>();
        var slow=new LaunchRequest(()=>handshake.Task,alternate,quiet,pid=>pid==111 && alive);
        slow.Start();slow.Update(8,false);
        Require(!slow.Retried,"Retried during a bounded host handshake");
        handshake.SetResult(111);slow.Update(8.6,false);slow.Update(11,false);
        Require(!slow.Retried && slow.AcceptedPid==111,"Relaunched a slow embedded client");
        alive=false;
        slow.Update(11.6,false);slow.Update(11.8,true);
        Require(retries==1 && slow.AcceptedPid==222,"Exited child prevented official fallback");
        var missing=new LaunchRequest(Denied,alternate,quiet,pid=>true);
        missing.Start();missing.Update(.01,false);missing.Update(.02,true);
        Require(retries==2 && missing.AcceptedPid==222,"Missing host prevented fast fallback");
        var stalled=new LaunchRequest(()=>Task.FromResult(111),alternate,quiet,pid=>true);
        stalled.Start();stalled.Update(9,false);stalled.Update(25,false);
        Require(stalled.Failure!=null && retries==2,"Live client without a window missed the deadline");
        Console.WriteLine("Passed embedded host handshake, slow startup, child exit, missing host and timeout.");
    }
    static void CheckHandoff()
    {
        var p=new HandoffPolicy();
        // Replay the four successful startup profiles measured on this PC.
        foreach(double ready in new[]{8.30,8.31,8.44,8.99}) {
            p.Reset();
            for(int n=0;n<1100;n++) {
                double t=n*.01;
                if(t>=ready) p.Observe(t,PageEvidence.Startup);
                p.Advance(t,t>=1.6,t>=1.78);
                if(t<ready) Require(p.Began<0 && p.Progress(t)<0,"Revealed loading page");
                if(p.Progress(t)>=1) {
                    Require(t>=ready && t<=ready+.011 && p.Reason==PageEvidence.Startup,"Late or early handoff");
                    Require(p.Progress(t)==1 && HandoffPolicy.Completion(p.Progress(t))>.999,"Flight added after readiness");
                    Console.WriteLine("Window 1.60s, page {0:F2}s, ripple {1:F2}s, closed {2:F2}s",
                        ready,p.Began,p.Began+HandoffPolicy.WaveDuration);
                    break;
                }
            }
            Require(p.Progress(11)>=1,"Ready page never released");
        }
        p.Reset();p.Observe(1,PageEvidence.Startup);p.Advance(1,true,false);
        Require(p.Began<0,"Unstable window released");
        p.Advance(1.1,true,true);
        Require(p.Progress(1.1)==1,"Fast launch held for drawing");
        p.Advance(1.3,false,false);p.Advance(8,true,true);
        Require(p.Began<0,"Vanished window carried its success over");
        p.Observe(8,PageEvidence.Editor);p.Observe(8.3,PageEvidence.None);
        p.Observe(8.6,PageEvidence.Editor);p.Advance(8.7,true,true);
        Require(p.Began<0,"Transient editor accepted");
        p.Observe(8.71,PageEvidence.Editor);p.Advance(8.71,true,true);
        Require(p.Reason==PageEvidence.Editor && p.Progress(8.71)==1,"Visible editor did not qualify");
        p.Reset();
        p.Observe(.2,PageEvidence.Editor);p.Observe(1.6,PageEvidence.Editor);p.Advance(1.6,true,true);
        Require(p.Began<0,"Old sample reused after a pause");
        p.Reset();p.Advance(5,true,false,true);
        Require(!p.PrimeArtwork && p.Began<0,"Unstable window primed wallpaper");
        p.Advance(5.2,true,true);
        Require(!p.PrimeArtwork && p.Began<0,"Missing route primed wallpaper");
        p.Advance(6,true,true,true);
        Require(p.PrimeArtwork && p.Progress(6)<0,"Route did not prime while hidden");
        p.Advance(6.1,false,false);
        Require(!p.PrimeArtwork,"Lost window kept its route");
        p.Advance(6.945,true,true,true);
        Require(p.PrimeArtwork && p.Began<0,"Mounted route alone released a loading page");
        p.Observe(7,PageEvidence.Controls);p.Advance(7,true,true,true);
        Require(p.Began<0,"Single toolbar observation qualified");
        p.Observe(7.11,PageEvidence.Controls);p.Advance(7.11,true,true,true);
        Require(p.Reason==PageEvidence.Controls && p.Progress(7.11)==1,"Mounted page unnecessarily delayed");
        p.Reset();
        for(int n=0;n<4;n++){p.Observe(2+n*.11,PageEvidence.Controls);p.Advance(2+n*.11,true,true);}
        Require(p.Began<0,"Weak controls not confirmed");
        p.Observe(2.44,PageEvidence.Controls);p.Advance(2.44,true,true);
        Require(p.Reason==PageEvidence.Controls && p.Progress(2.44)==1,"Missing-log fallback delayed");
        p.Reset();p.Advance(24.99,true,true);
        Require(p.Began<0,"Blank window released too soon");
        p.Advance(25,true,true);
        Require(p.Reason==PageEvidence.Timeout && p.Progress(25)<0 && p.Began==25,"Bad timeout");
        p.Reset();p.Advance(25,false,false);Require(p.Began<0,"Missing app reported as open");
        var data=new float[144];SceneFrame.Layout(data,2853,1870);
        SceneFrame.Animate(data,7,0,false,-1);
        Require(data[14]==5 && data[13]<0,"Wrong wait caption");
        SceneFrame.Animate(data,9,0,false,.5);
        Require(data[14]==2 && data[13]==.5 && data[87]>0,"Missing final star");
        SceneFrame.Animate(data,4.2,1,false,null);
        Require(data[14]==4,"Preview lost ready caption");
        Console.WriteLine("Handoff timing, recovery, alternate surfaces, timeout and animation states passed.");
    }
    static void CheckWallpaperRelease()
    {
        var p=new HandoffPolicy();
        Require(p.Release(2,false)<0,"Plate alone exposed unready page");
        p.Observe(4,PageEvidence.Startup);p.Advance(4,true,true);
        Require(p.Release(4,false)==4 && p.Progress(4)==1,"Ready or disabled plate delayed ripple");
        Require(p.Release(4.2,true)==4,"Late signal restarted ripple");
        p.Reset();p.Observe(5,PageEvidence.Startup);p.Advance(5,true,true);
        Require(p.Release(5,true)<0 && p.WaitingForPlate && p.Progress(5.45)<0,"Exposed blank surface");
        Require(p.Release(5.45,false)==5.45 && p.Progress(5.45)==1,"Wait consumed first wave frame");
        Require(p.Release(6,true)==5.45 && Math.Abs(p.Progress(6)-(1+.55/HandoffPolicy.Flight))<1e-7,"Wave drifted after handoff");
        p.Reset();p.Observe(6,PageEvidence.Startup);p.Advance(6,true,true);
        Require(p.Release(6,true)<0 && p.Release(7.49,true)<0,"Released missing plate early");
        Require(p.Release(7.5,true)==7.5 && p.Progress(7.5)==1,"Missing host stalled launch");
        Require(p.Release(7.6,false)==7.5,"Late reply reset timeout wave");
        p.Reset();p.Observe(24.8,PageEvidence.Startup);p.Advance(24.8,true,true);
        Require(p.Release(24.8,true)<0 && p.Release(25,true)==25,"Plate bypassed overall deadline");
        p.Reset();p.Advance(25,true,true);
        Require(p.Release(25,true)==25 && p.Progress(25)<0,"Timeout should fade without waiting for a plate");
        p.Reset();p.Observe(3,PageEvidence.Startup);p.Advance(3,true,true);p.Release(3,true);
        p.Advance(3.2,false,false);
        Require(!p.WaitingForPlate && p.Release(3.2,false)<0 && p.Progress(3.2)<0,"Stale plate survived a lost window");
        Console.WriteLine("4K plate: fast, skipped, delayed, late, disconnected and timeout handoffs passed.");
    }
    static void CheckSignals()
    {
        Require(WorkspaceReady.IsComposerClass("ProseMirror") &&
                WorkspaceReady.IsComposerClass("editor  ProseMirror focused") &&
                WorkspaceReady.IsComposerClass("ProseMirror\tinput") &&
                !WorkspaceReady.IsComposerClass("notProseMirror") &&
                !WorkspaceReady.IsComposerClass("ProseMirror-placeholder") &&
                !WorkspaceReady.IsComposerClass(null),"Editor token match failed");
        var start=new DateTime(2026,12,15,17,53,33,DateTimeKind.Utc);
        string prefix="2026-12-15T17:53:40.179Z info [electron-message-handler] ";
        string flags=" rendererWindowAppearance=primary rendererWindowVisible=true";
        string routes=prefix+"[startup][renderer] app routes mounted after 5407ms"+flags;
        string span=prefix+"client.performance.span name=app_start initialSurface=thread ";
        string incomplete=span+"outcome=success marksMs={\"shell_visible\":5750}"+flags;
        string ready=span+"outcome=success marksMs={\"shell_visible\":5750,\"thread_visible\":7001}"+flags;
        string restored=prefix+"client.performance.span initialSurface=thread marksMs={\"content_ready\":8549.1} "+
            "name=desktop_startup_readiness_v1 outcome=success"+flags;
        Require(StartupSignal.Classify(restored,start)==StartupStage.Ready,"Missed restored thread");
        foreach(string failed in new[]{restored.Replace("=success","=aborted"),
                restored.Replace("=thread","=home"),restored.Replace("content_ready","metadata_ready"),
                restored.Replace("8549.1","null"),restored.Replace("primary","avatarOverlay"),
                restored.Replace("Visible=true","Visible=false"),restored.Replace("_v1","_v2")})
            Require(StartupSignal.Classify(failed,start)==StartupStage.Unknown,"Invalid startup readiness");
        Require(StartupSignal.Classify(routes,start)==StartupStage.Mounted,"Missed route hint");
        Require(StartupSignal.Classify(ready,start)==StartupStage.Ready,"Missed startup signal");
        foreach(string invalid in new[]{incomplete,ready.Replace("outcome=success","outcome=aborted reason=superseded"),
                       ready.Replace("name=app_start","name=thread_navigation"),ready.Replace("primary","secondary"),
                       routes.Replace("Visible=true","Visible=false"),"bad line"}) {
            Require(StartupSignal.Classify(invalid,start)==StartupStage.Unknown,"Accepted incomplete or hidden startup");
        }
        Require(StartupSignal.Classify(ready,start.AddMinutes(1))==StartupStage.Unknown,"Reused a stale event");
        Console.WriteLine("Composer classes, startup success, aborted span, route hint and stale evidence passed.");
    }
    static double Edge(Ripple wave,double u,double v)
    {
        double x=u*wave.Radius,y=v*wave.Vertical;
        return u*wave.X+v*wave.Y+Math.Sqrt(x*x+y*y);
    }
    static void CheckWaves()
    {
        var a=new float[144];
        // Reference projections of the winter cover, from the wallpaper layout.
        foreach(var size in new[]{new[]{3840,2160,3387,1438},new[]{2853,1876,2521,1249},
                                  new[]{3200,1080,2811,719},new[]{900,1500,669,999},
                                  new[]{400,1650,243,1098},new[]{1280,720,1129,479},
                                  new[]{2654,1707,2345,1136},new[]{5120,1440,4505,959},
                                  new[]{7680,4320,6775,2876},new[]{2160,3840,1568,2556},
                                  new[]{250,160,221,107}}) {
            int w=size[0],h=size[1];
            SceneFrame.Layout(a,w,h);
            Require(!Ripple.At(a,w,h,null).Open && !Ripple.At(a,w,h,.999).Open,"Early opening");
            SceneFrame.Animate(a,7,1,false,.99999);
            var prior=Ripple.At(a,w,h,1);
            Require(Math.Abs(a[0]+a[2]*a[84]-prior.X)<1 && Math.Abs(a[1]+a[2]*a[85]-prior.Y)<1,
                    "Glint missed the opening");
            Require(prior.X>0 && prior.X<w && prior.Y>0 && prior.Y<h,"Book gem offscreen");
            Require(Math.Abs(a[0]+a[2]*543-prior.X)<1 && Math.Abs(a[1]+a[2]*330-prior.Y)<1,
                    "Wrong splash gem");
            if(w==3840) Require(prior.X==2172 && prior.Y==1320,"Native 4K gem");
            for(int i=1;i<=120;i++) {
                var next=Ripple.At(a,w,h,1+(i/120.0)*HandoffPolicy.WaveDuration/HandoffPolicy.Flight);
                Require(Math.Abs(next.X-size[2])<=Math.Abs(prior.X-size[2]) &&
                        Math.Abs(next.Y-size[3])<=Math.Abs(prior.Y-size[3]) &&
                        next.Radius>=prior.Radius && next.Vertical>=prior.Vertical,"Reversed wave");
                if(i>=82) Require(next.X==size[2] && next.Y==size[3],"Missed winter gem");
                // Compare support at 32 angles, allowing for whole-pixel clipping.
                for(int j=0;j<32;j++) {
                    double u=Math.Cos(j*Math.PI/16),v=Math.Sin(j*Math.PI/16);
                    Require(Edge(next,u,v)+2.01>=Edge(prior,u,v),"Wave covered exposed content");
                }
                prior=next;
            }
            double dx=Math.Max(prior.X,w-prior.X),dy=Math.Max(prior.Y,h-prior.Y);
            Require(prior.Radius==prior.Vertical && prior.Radius>Math.Sqrt(dx*dx+dy*dy),"Corner still visible");
        }
        var p=new HandoffPolicy();
        p.Observe(6,PageEvidence.Startup);p.Advance(6,true,true);
        Require(Ripple.At(a,250,160,p.Progress(6)).Open,"First ready frame had no cutout");
        p.Advance(7.1,false,false);
        Require(!Ripple.At(a,250,160,p.Progress(7.2)).Open,"Stale window still visible");
        p.Advance(25.1,true,true);
        Require(!Ripple.At(a,250,160,p.Progress(25.3)).Open,"Timeout received a success wave");
        Console.WriteLine("Eleven book-to-book layouts passed: glint, moving center, edges, coverage, interruption, timeout.");
    }
    static void DemoFrames()
    {
        var hidden=new Window {WindowStyle=WindowStyle.None,ShowInTaskbar=false};
        IntPtr handle=new WindowInteropHelper(hidden).EnsureHandle();
        System.IO.Directory.CreateDirectory("ripple-frames");
        using(var canvas=new GpuCanvas(handle,1280,720)) {
            for(int i=0;i<150;i++) {
                double t=5.55+i/60.0;
                double flight=(t-HandoffPolicy.PreviewStart)/HandoffPolicy.Flight;
                canvas.Render(t,HandoffPolicy.Completion(flight),false,false,flight);
                canvas.Save("ripple-frames/"+i.ToString("000")+".png");
            }
        }
        hidden.Close();
    }
    [STAThread] static int Main(string[] args)
    {
        try {
            if(args.Length==2 && args[0]=="--inspect-window")return InspectWindow(int.Parse(args[1]));
            if(args.Length==2 && args[0]=="--inspect-startup")return InspectStartup(int.Parse(args[1]));
            CheckClientIdentity();
            StartMenuTests.Check();
            CheckPolicy();
            CheckSignals();
            CheckHandoff();
            CheckWallpaperRelease();
            CheckWaves();
            if(args.Length==0) return 0;
            if(args[0]=="--ripple-frames") {DemoFrames();return 0;}
            if(args[0]=="--frames") {
                var hidden=new Window {WindowStyle=WindowStyle.None,ShowInTaskbar=false};
                IntPtr handle=new WindowInteropHelper(hidden).EnsureHandle();
                using(var canvas=new GpuCanvas(handle,1920,1080)) {
                    canvas.Render(7,0,false,false,-1);
                    canvas.Save("waiting.png");
                    canvas.Render(9,0,false,false,.5);
                    canvas.Save("finale.png");
                }
                hidden.Close();
                var view=new LibraryArt{Seconds=7,Flight=-1};
                view.Measure(new Size(960,540));view.Arrange(new Rect(0,0,960,540));
                var b=new RenderTargetBitmap(960,540,96,96,PixelFormats.Pbgra32);
                b.Render(view);
                var output=new PngBitmapEncoder();
                output.Frames.Add(BitmapFrame.Create(b));
                using(var stream=System.IO.File.Create("waiting-wpf.png")) output.Save(stream);
                return 0;
            }
            if(args[0]!="--live" && args[0]!="--live-exe") return 2;
            AppContext.SetSwitch("Switch.System.Windows.DoNotScaleForDpiChanges",false);
            bool fallback=args[0]=="--live-exe";
            Console.WriteLine("Resolved desktop App "+Activation.InstalledExecutable());
            // Use the production activation APIs even when the main window is
            // already visible. Never close the current session for this test.
            var app=new Application();
            var request=fallback
                ?new LaunchRequest(Denied,()=>Task.Run((Func<int>)Activation.ByExecutable),Console.WriteLine)
                :new LaunchRequest(()=>Task.Run((Func<int>)Activation.ByAppId),
                                   ()=>Task.Run((Func<int>)Activation.ByExecutable),Console.WriteLine);
            var splash=new Splash(false,true,true,()=>{
                if(fallback && !request.Retried) return IntPtr.Zero;
                IntPtr window=DesktopApp.Window();
                // A minimized window must be brought back by the activation
                // being tested, not by the splash's own restore logic.
                return window!=IntPtr.Zero && DesktopApp.IsIconic(window)?IntPtr.Zero:window;
            },request);
            splash.Start();
            app.Run();
            Console.WriteLine("Finished={0} PID={1} fallback={2} frames={3} mismatches={4} last={5}",
                splash.Finished,request.AcceptedPid,request.Retried,splash.CheckedFrames,splash.Mismatches,splash.Last);
            Require(request.Failure==null && splash.Finished && splash.Aligned && splash.Mismatches==0,
                    request.Failure??"No aligned main window");
            Require(request.AcceptedPid>0 && request.Retried==fallback,"Requested method did not return a PID");
            return 0;
        } catch(Exception error) {
            Console.Error.WriteLine(error);
            return 1;
        }
    }
}
