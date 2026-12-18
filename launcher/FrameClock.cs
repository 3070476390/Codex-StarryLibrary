using System;
using System.Diagnostics;
using System.Runtime.InteropServices;
using System.Threading;
using System.Windows.Threading;
using Microsoft.Win32.SafeHandles;

// The render thread is paced independently of WPF's own composition events.
// The UI dispatcher samples the animation's real elapsed time on each tick.
internal sealed class FrameClock : IDisposable
{
    [DllImport("kernel32.dll",EntryPoint="CreateWaitableTimerExW",ExactSpelling=true)]
    static extern SafeWaitHandle CreateTimer(IntPtr attributes,IntPtr name,uint flags,uint access);
    [DllImport("kernel32.dll")]
    static extern bool SetWaitableTimer(SafeWaitHandle timer,ref long due,int period,
                                        IntPtr callback,IntPtr state,bool resume);

    sealed class WakeTimer : WaitHandle
    {
        public WakeTimer()
        {
            const uint highResolution=2, access=0x100002; // SYNCHRONIZE | TIMER_MODIFY_STATE
            var handle=CreateTimer(IntPtr.Zero,IntPtr.Zero,highResolution,access);
            if(handle.IsInvalid) {
                handle.Dispose();
                handle=CreateTimer(IntPtr.Zero,IntPtr.Zero,0,access);
            }
            SafeWaitHandle=handle;
        }
    }

    readonly object gate=new object();
    readonly ManualResetEvent stop=new ManualResetEvent(false);
    readonly Dispatcher dispatcher;
    readonly Action frame,deliver;
    readonly int fps;
    bool started,disposed,pending,drawing;

    public FrameClock(Dispatcher dispatcher,Action frame,int fps)
    {
        if(dispatcher==null) throw new ArgumentNullException("dispatcher");
        if(frame==null) throw new ArgumentNullException("frame");
        if(fps<1 || fps>1000) throw new ArgumentOutOfRangeException("fps");
        this.dispatcher=dispatcher;this.frame=frame;this.fps=fps;
        deliver=Deliver;
    }

    public void Start()
    {
        lock(gate) {
            if(disposed) throw new ObjectDisposedException("FrameClock");
            if(started) return;
            new Thread(Run){IsBackground=true,Name="StarryLibrary frame clock"}.Start();
            started=true;
        }
    }

    void Deliver()
    {
        // Allow a single upcoming tick to wait while Windows commits a
        // complex window region. A 10.1 ms frame needn't cost two ticks.
        lock(gate) {pending=false;if(disposed) return;}
        if(drawing) return;
        drawing=true;
        try { frame(); }
        finally {drawing=false;}
    }

    void Run()
    {
        WakeTimer timer=null;
        try {
            try { timer=new WakeTimer(); } catch(EntryPointNotFoundException) {}
            bool timed=timer!=null && !timer.SafeWaitHandle.IsInvalid;
            WaitHandle[] handles=timed?new WaitHandle[]{stop,timer}:null;
            long frequency=Stopwatch.Frequency, next=0;
            var clock=Stopwatch.StartNew();
            while(true) {
                long remaining=next*frequency/fps-clock.ElapsedTicks;
                if(remaining>0) {
                    long due=-Math.Max(1,remaining*10000000/frequency);
                    if(timed && SetWaitableTimer(timer.SafeWaitHandle,ref due,0,IntPtr.Zero,IntPtr.Zero,false)) {
                        if(WaitHandle.WaitAny(handles)==0) return;
                    } else {
                        timed=false;
                        if(stop.WaitOne((int)((remaining*1000+frequency-1)/frequency))) return;
                    }
                }
                lock(gate) {
                    if(disposed || dispatcher.HasShutdownStarted) return;
                    if(!pending) {
                        pending=true;
                        dispatcher.BeginInvoke(DispatcherPriority.Render,deliver);
                    }
                }
                // Skip missed deadlines rather than queueing a burst after a stall.
                next=Math.Max(next+1,clock.ElapsedTicks*fps/frequency+1);
            }
        } finally {
            if(timer!=null) timer.Dispose();
            lock(gate) {disposed=true;stop.Dispose();}
        }
    }

    public void Dispose()
    {
        lock(gate) {
            if(disposed) return;
            disposed=true;
            if(started) stop.Set();
            else stop.Dispose();
        }
    }
}
