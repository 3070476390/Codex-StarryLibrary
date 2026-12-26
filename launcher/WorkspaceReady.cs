using System;
using System.Diagnostics;
using System.Runtime.InteropServices;
using System.Text.RegularExpressions;
using System.Threading.Tasks;
using System.Windows;
using System.Windows.Automation;

// The native frame is created long before the Electron page. Accept a fresh
// primary-page startup event or repeated, visible, usable editor observations.
internal enum PageEvidence { None, Editor, Controls, Startup, Timeout }

internal sealed class HandoffPolicy
{
    public const double Flight=.80, FillAt=.68, WaveDuration=1.12, Limit=25;
    public const double PreviewDuration=Flight+WaveDuration, PreviewStart=8-PreviewDuration, TimeoutFade=.42;
    public const double ProbeInterval=.10, WindowSettle=.10;
    public const double PlateLimit=1.50;
    double first=-1,last=-1;
    double? reveal;
    public bool WaitingForPlate {get{return reveal==-1;}}
    int observations;
    PageEvidence candidate;
    // A mounted route can prime the wallpaper, but cannot reveal the client.
    public bool PrimeArtwork {get;private set;}
    public PageEvidence Reason {get;private set;}
    public double Began {get;private set;}
    public HandoffPolicy(){Reset();}
    public void Reset()
    {
        first=last=Began=-1;PrimeArtwork=false;reveal=null;
        observations=0;
        candidate=Reason=PageEvidence.None;
    }
    public void Observe(double t,PageEvidence kind)
    {
        if(Began>=0 || candidate==PageEvidence.Startup) return;
        if(kind==PageEvidence.None || kind!=candidate || t-last>.45) {
            first=t;observations=0;
        }
        observations++;
        candidate=kind;last=t;
    }
    public void Advance(double t,bool live,bool stable,bool mounted=false)
    {
        if(!live) {Reset();return;}
        PrimeArtwork=stable && mounted && Began<0;
        if(Began>=0) return;
        // Count actual observations, never the time spent waiting on a
        // stalled accessibility provider. A mounted route alone is insufficient.
        bool repeated=observations>=2 && t-last<.30 && last-first>=.06;
        bool controls=candidate==PageEvidence.Controls && repeated &&
                      (mounted || (observations>=3 && last-first>=.40));
        if(stable && (candidate==PageEvidence.Startup ||
                      (candidate==PageEvidence.Editor && repeated) || controls)) {
            Began=t;Reason=candidate;
        } else if(t>=Limit) {Began=t;Reason=PageEvidence.Timeout;}
    }
    // Began records page readiness. Only the actual impact starts the wave
    // clock, so waiting for the plate cannot consume part of the animation.
    public double Release(double t,bool pending)
    {
        if(Began<0 || Reason==PageEvidence.Timeout) return Began;
        if(reveal>=0) return reveal.Value;
        if(pending && t-Began<PlateLimit && t<Limit) reveal=-1;
        else reveal=WaitingForPlate?t:Began;
        return reveal.Value;
    }
    public double Progress(double t)
    {
        // In the renderer 1 is the instant of impact. The fixed preview
        // alone plays the preceding flight to the book.
        double start=reveal??Began;
        return start<0 || Reason==PageEvidence.Timeout ? -1 : 1+(t-start)/Flight;
    }
    public static double Completion(double flight)
    {
        return Math.Max(0,Math.Min(1,(flight*Flight-FillAt)/(Flight-FillAt)));
    }
}

internal sealed class WorkspaceReady
{
    [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr window,out int pid);
    [DllImport("user32.dll")] static extern bool IsHungAppWindow(IntPtr window);
    readonly DateTime requested=DateTime.UtcNow;
    readonly Action<string> log;
    readonly HandoffPolicy policy=new HandoffPolicy();
    IntPtr window;
    int pid;
    double pollAfter,probeStarted;
    StartupStage stage;
    Task<PageEvidence> controls;
    Task<StartupStage> startup;
    Func<StartupStage> readSignal;
    public HandoffPolicy Policy {get{return policy;}}
    public bool CanPrimeArtwork(int acceptedPid)
    {
        return pid>0 && pid==acceptedPid && policy.PrimeArtwork && policy.Began<0;
    }

    public WorkspaceReady(Action<string> write) {log=write;}

    // No page script, debugging port, keystrokes, text, names, or editor
    // values. Query the UI Automation tree on an MTA worker, never on render.
    internal static bool IsComposerClass(string classes)
    {
        return classes!=null && Regex.IsMatch(classes,@"(?:^|\s)ProseMirror(?:\s|$)");
    }
    static PageEvidence Inspect(IntPtr hwnd)
    {
        try {
            var root=AutomationElement.FromHandle(hwnd);
            var document=root.FindFirst(TreeScope.Descendants,new AndCondition(
                new PropertyCondition(AutomationElement.ControlTypeProperty,ControlType.Document),
                new PropertyCondition(AutomationElement.IsOffscreenProperty,false)));
            if(document==null || !document.Current.IsEnabled) return PageEvidence.None;
            Rect area=document.Current.BoundingRectangle;
            if(area.IsEmpty || area.Width<200 || area.Height<120) return PageEvidence.None;
            // Electron can expose a list of CSS class tokens on the editor.
            // Keep the exact token, never accept a search box or generic input.
            var edits=document.FindAll(TreeScope.Descendants,new AndCondition(
                new PropertyCondition(AutomationElement.ControlTypeProperty,ControlType.Edit),
                new PropertyCondition(AutomationElement.IsKeyboardFocusableProperty,true),
                new PropertyCondition(AutomationElement.IsOffscreenProperty,false),
                new PropertyCondition(AutomationElement.IsEnabledProperty,true)));
            foreach(AutomationElement edit in edits) {
                if(!IsComposerClass(edit.Current.ClassName)) continue;
                Rect box=Rect.Intersect(area,edit.Current.BoundingRectangle);
                if(box.Width>=50 && box.Height>=8) return PageEvidence.Editor;
            }
            // Sign-in and settings may have no editor. Do not count window
            // buttons or a sidebar alone as an interactive main surface.
            var condition=new AndCondition(
                new OrCondition(new PropertyCondition(AutomationElement.ControlTypeProperty,ControlType.Button),
                                new PropertyCondition(AutomationElement.ControlTypeProperty,ControlType.Hyperlink)),
                new PropertyCondition(AutomationElement.IsOffscreenProperty,false),
                new PropertyCondition(AutomationElement.IsEnabledProperty,true));
            // Fetch rectangles in one provider call, including actions beyond
            // the first hundred sidebar entries in large workspaces.
            var cache=new CacheRequest {AutomationElementMode=AutomationElementMode.None};
            cache.Add(AutomationElement.BoundingRectangleProperty);
            using(cache.Activate()) {
                var actions=document.FindAll(TreeScope.Descendants,condition);
                Rect first=Rect.Empty;
                foreach(AutomationElement action in actions) {
                    Rect box=Rect.Intersect(area,action.Cached.BoundingRectangle);
                    if(box.Width<18 || box.Height<12 || box.Left<=area.Left+area.Width*.32 ||
                       box.Top<=area.Top+area.Height*.14 || box.Top>=area.Top+area.Height*.96) continue;
                    if(first.IsEmpty) first=box;
                    else if(!first.IntersectsWith(box)) return PageEvidence.Controls;
                }
            }
        } catch(Exception) { /* optional provider, absent or being replaced */ }
        return PageEvidence.None;
    }
    Func<StartupStage> NewReader(int processId)
    {
        StartupSignal signal=null;
        bool existing=false;
        return delegate {
            try {
                if(existing) return StartupStage.Unknown;
                if(signal==null) {
                    DateTime start;
                    using(var p=Process.GetProcessById(processId)) start=p.StartTime.ToUniversalTime();
                    // An already-running instance can receive activation from a
                    // short-lived second process. Never reuse its old startup event.
                    if(start<requested.AddSeconds(-1)) {existing=true;return StartupStage.Unknown;}
                    signal=new StartupSignal(processId,start);
                }
                return signal.Poll();
            } catch(Exception) {return StartupStage.Unknown;}
        };
    }
    public void Update(double t,IntPtr current,bool stable)
    {
        int owner=0;
        if(current!=IntPtr.Zero) GetWindowThreadProcessId(current,out owner);
        if(current!=window || pid!=owner) {
            // Discard the old tasks. Results must not cross an HWND/PID change.
            window=current;pid=owner;controls=null;startup=null;pollAfter=0;
            stage=StartupStage.Unknown;
            policy.Reset();
            readSignal=owner==0?null:NewReader(owner);
            if(owner!=0) log("Waiting for page in window PID "+owner+" at "+t.ToString("F2")+"s");
        }
        if(owner==0){policy.Reset();return;}
        if(policy.Began>=0) return;
        bool responsive=!IsHungAppWindow(current);
        if(startup!=null && startup.IsCompleted) {
            stage=startup.Result;
            if(stage==StartupStage.Ready) policy.Observe(t,PageEvidence.Startup);
            startup=null;
        }
        if(controls!=null && controls.IsCompleted) {
            policy.Observe(t,responsive && t-probeStarted<.50?controls.Result:PageEvidence.None);
            controls=null;
        }
        policy.Advance(t,true,stable && responsive,stage==StartupStage.Mounted);
        if(policy.Began>=0) {
            log((policy.Reason==PageEvidence.Timeout?"Unconfirmed page, releasing on timeout":"Page ready via "+policy.Reason)
                +" after "+t.ToString("F2")+"s");
        } else if(t>=pollAfter && responsive) {
            pollAfter=t+HandoffPolicy.ProbeInterval;
            if(startup==null) startup=Task.Run(readSignal);
            if(controls==null) {
                probeStarted=t;
                controls=Task.Run(()=>Inspect(current));
            }
        }
    }
}
