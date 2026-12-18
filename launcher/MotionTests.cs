using System;
using System.Diagnostics;
using System.Runtime.InteropServices;
using System.Windows;
using System.Windows.Automation.Peers;
using System.Windows.Controls;
using System.Windows.Interop;
using System.Windows.Media;
using System.Windows.Threading;

internal static class MotionTests
{
    // Simulate a login page with no editor. Initially only a toolbar, a
    // sidebar and one main action are visible. Add the second action later.
    sealed class TestDocument : Canvas
    {
        sealed class Peer : FrameworkElementAutomationPeer
        {
            internal Peer(TestDocument owner):base(owner) {}
            protected override AutomationControlType GetAutomationControlTypeCore() {return AutomationControlType.Document;}
            protected override bool IsControlElementCore() {return true;}
        }
        protected override AutomationPeer OnCreateAutomationPeer() {return new Peer(this);}
        internal void AddAction(int x,int y)
        {
            var button=new Button{Width=82,Height=25};
            SetLeft(button,x);SetTop(button,y);
            Children.Add(button);
        }
    }
    static int CheckControls(Application app,Window dummy,IntPtr anchor)
    {
        var document=new TestDocument();
        document.AddAction(450,12);document.AddAction(14,240);document.AddAction(295,185);
        dummy.Content=document;
        var splash=new Splash(false,true,true,()=>anchor);
        int signals=0;
        splash.RippleStarted+=delegate {signals++;};
        splash.Start();
        var elapsed=Stopwatch.StartNew();
        double added=-1,opened=-1;
        var timer=new DispatcherTimer {Interval=TimeSpan.FromMilliseconds(25)};
        timer.Tick+=delegate {
            double now=elapsed.Elapsed.TotalSeconds;
            if(splash.WaveStarted && opened<0) opened=now;
            if(added<0 && now>=1.25) {
                document.AddAction(295,230);added=now;
            }
            if(now>5) splash.Close();
        };
        splash.Closed+=delegate {timer.Stop();dummy.Close();};
        timer.Start();app.Run();
        Console.WriteLine("Second action at {0:F2}s, ripple at {1:F2}s, evidence={2}, wallpaper signals={3}",added,opened,splash.Evidence,signals);
        return signals==1 && added>0 && opened>=added+.39 && opened<added+1.5 && splash.Evidence==PageEvidence.Controls &&
               splash.Mismatches==0 && splash.Finished?0:25;
    }
    [DllImport("user32.dll")] static extern int GetWindowRgn(IntPtr window,IntPtr region);
    [DllImport("gdi32.dll")] static extern IntPtr CreateRectRgn(int l,int t,int r,int b);
    [DllImport("gdi32.dll")] static extern bool PtInRegion(IntPtr region,int x,int y);
    [DllImport("gdi32.dll")] static extern bool DeleteObject(IntPtr obj);

    // Read the region Windows actually applied to the transparent test HWND.
    // Resize to a stacked layout after the first opening and check it again.
    static int CheckWave(Application app,Window dummy,Splash splash,IntPtr anchor,IntPtr overlay,Pixels screen)
    {
        var timer=new DispatcherTimer {Interval=TimeSpan.FromMilliseconds(25)};
        var elapsed=Stopwatch.StartNew();
        var layout=new float[12];
        bool covered=false,wide=false,stacked=false,uncovered=false;
        IntPtr region=CreateRectRgn(0,0,0,0);
        timer.Tick+=delegate {
            Pixels actual;
            if(!Placement.GetWindowRect(overlay,out actual) || GetWindowRgn(overlay,region)==0) return;
            int w=actual.Width,h=actual.Height;
            SceneFrame.Layout(layout,w,h);
            int x=(int)Math.Round(layout[0]+layout[2]*(layout[4]+210*layout[6]));
            int y=(int)Math.Round(layout[1]+layout[2]*(layout[5]+143*layout[6]));
            bool center=PtInRegion(region,x,y);
            bool corner=PtInRegion(region,x<w/2?w-32:32,y<h/2?h-32:32);
            if(center && corner && elapsed.Elapsed.TotalSeconds<6.8) covered=true;
            if(!center && corner && w>h && !wide) {
                wide=true;
                Placement.AlignSplash(anchor,new Pixels(screen.left+12,screen.top+18,600,840));
            }
            if(!center && corner && w<h) stacked=true;
            if(!center && !corner && stacked) uncovered=true;
        };
        splash.Closed+=delegate {timer.Stop();dummy.Close();};
        timer.Start();
        try {app.Run();} finally {DeleteObject(region);}
        Console.WriteLine("Region: covered={0}, wide={1}, stacked={2}, far corner open={3}, misaligned frames={4}",
                          covered,wide,stacked,uncovered,splash.Mismatches);
        return covered && wide && stacked && uncovered && splash.Mismatches==0 && splash.Finished?0:24;
    }
    [STAThread] static int Main(string[] args)
    {
        AppContext.SetSwitch("Switch.System.Windows.DoNotScaleForDpiChanges",false);
        var app=new Application();
        // Both windows belong to this test process and remain fully transparent.
        var dummy=new Window {
            WindowStyle=WindowStyle.None,ResizeMode=ResizeMode.NoResize,
            ShowInTaskbar=false,ShowActivated=false,AllowsTransparency=true,
            Opacity=0,IsHitTestVisible=false,Width=620,Height=430
        };
        dummy.Show();
        IntPtr anchor=new WindowInteropHelper(dummy).Handle;
        if(args.Length>0 && args[0]=="--ready-controls") return CheckControls(app,dummy,anchor);
        var splash=new Splash(true,true,false,()=>anchor);
        bool wpf=args.Length>0 && args[0]=="--ripple-wpf";
        splash.Start(wpf);
        IntPtr overlay=new WindowInteropHelper(splash).Handle;
        var display=Placement.Displays().Find(s=>s.primary);
        Pixels screen=display.work;
        if(wpf || (args.Length>0 && args[0]=="--ripple")) return CheckWave(app,dummy,splash,anchor,overlay,screen);
        var changes=new [] {
            new Pixels(screen.left+21,screen.top+41,1040,685),
            new Pixels(screen.left+153,screen.top+60,600,840),
            screen,
            new Pixels(screen.left+30,screen.top+14,1196,475)
        };
        var timer=new DispatcherTimer { Interval=TimeSpan.FromMilliseconds(420) };
        int position=0;
        int failure=0;
        timer.Tick+=delegate {
            Pixels expected,actual;
            bool square;
            if(!Placement.Live(anchor,out expected,out square) || !Placement.GetWindowRect(overlay,out actual)
               || !actual.Equals(expected)) { failure=21; }
            else {
                var transform=PresentationSource.FromVisual(splash).CompositionTarget.TransformToDevice;
                var measured=transform.Transform(new Vector(splash.ActualWidth,splash.ActualHeight));
                Console.WriteLine("Step {0}: {1}; WPF {2:0.#}x{3:0.#}",position,actual,measured.X,measured.Y);
                if(Math.Abs(actual.Width-measured.X)>1 || Math.Abs(actual.Height-measured.Y)>1) failure=22;
            }
            if(failure!=0 || position>=changes.Length) {
                timer.Stop();
                splash.Close();
                dummy.Close();
                return;
            }
            Placement.AlignSplash(anchor,changes[position++]);
        };
        timer.Start();
        app.Run();
        if(splash.Mismatches!=0 || position!=changes.Length) return 23;
        return failure;
    }
}
