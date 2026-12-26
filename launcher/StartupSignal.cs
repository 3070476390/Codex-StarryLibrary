using System;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.Text;
using System.Text.RegularExpressions;

internal enum StartupStage { Unknown, Mounted, Ready }

// Poll only from the handoff worker. A visible Electron window can still
// contain the built-in loading surface. Match the primary renderer's own
// app_start span, bound to this window process rather than the activation PID.
internal sealed class StartupSignal
{
    const int Limit=1024*1024;
    const string Handler=" info [electron-message-handler] ";
    const string Performance=Handler+"client.performance.span ";
    const string Routes=Handler+"[startup][renderer] app routes mounted after ";
    static readonly byte[] Prefix=Encoding.ASCII.GetBytes(Handler);
    readonly DateTime started;
    readonly string pattern;
    readonly byte[] buffer=new byte[16384],line=new byte[32768];
    string file;
    DateTime created;
    int offset,used;
    StartupStage stage;

    public StartupSignal(int processId,DateTime processStartUtc)
    {
        started=processStartUtc.ToUniversalTime();
        pattern="codex-desktop-????????-????-????-????-????????????-"+processId.ToString(CultureInfo.InvariantCulture)+"-t0-i1-??????-0.log";
    }

    static FileStream OpenLog(string path)
    {
        return new FileStream(path,FileMode.Open,FileAccess.Read,FileShare.ReadWrite|FileShare.Delete);
    }

    FileStream Locate()
    {
        // Both the packaged launcher and legacy sessions can produce logs
        // outside the Store package's redirected local data.
        string data=Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData);
        if(string.IsNullOrEmpty(data)) return null;
        string[] roots={Path.Combine(data,@"Codex\Logs"),
            Path.Combine(data,@"Packages\OpenAI.Codex_2p2nqsd0c76g0\LocalCache\Local\Codex\Logs")};
        DateTime local=started.ToLocalTime();
        var days=new HashSet<DateTime>();
        foreach(DateTime date in new[]{local,local.AddSeconds(30),started,started.AddSeconds(30)}) {
            if(!days.Add(date.Date)) continue;
            string day=date.ToString(@"yyyy\\MM\\dd",CultureInfo.InvariantCulture);
            foreach(string root in roots) {
                var stream=LocateIn(Path.Combine(root,day));
                if(stream!=null) return stream;
            }
        }
        return null;
    }

    FileStream LocateIn(string folder)
    {
        try {
            if(!Directory.Exists(folder)) return null;
            foreach(string path in Directory.EnumerateFiles(folder,pattern)) {
                string name=Path.GetFileName(path);
                Guid run;DateTime time;
                if(name.Length!=pattern.Length || !Guid.TryParseExact(name.Substring("codex-desktop-".Length,36),"D",out run) ||
                   !DateTime.TryParseExact(name.Substring(name.Length-12,6),"HHmmss",
                       CultureInfo.InvariantCulture,DateTimeStyles.NoCurrentDateDefault,out time)) continue;
                DateTime stamp=File.GetCreationTimeUtc(path);
                double age=(stamp-started).TotalSeconds;
                double distance=Math.Abs((stamp.TimeOfDay-time.TimeOfDay).TotalSeconds);
                if(age<-.1 || age>30 || Math.Min(distance,86400-distance)>3) continue;
                // Select a path only after opening it. A missing or inaccessible
                // directory must not prevent checking the other launch mode.
                var stream=OpenLog(path);
                file=path;created=stamp;
                return stream;
            }
        } catch(IOException) {} catch(UnauthorizedAccessException) {}
          catch(System.Security.SecurityException) {}
        return null;
    }

    internal static StartupStage Classify(string span,DateTime started)
    {
        if(span.Length<24+Prefix.Length) return StartupStage.Unknown;
        bool routes=span.IndexOf(Routes,24,StringComparison.Ordinal)==24;
        if(!routes && span.IndexOf(Performance,24,StringComparison.Ordinal)!=24) return StartupStage.Unknown;
        span=span.TrimEnd('\r')+" ";
        if(!span.Contains(" rendererWindowAppearance=primary ") || !span.Contains(" rendererWindowVisible=true "))
            return StartupStage.Unknown;
        DateTime timestamp;
        if(!DateTime.TryParseExact(span.Substring(0,24),"yyyy-MM-dd'T'HH:mm:ss.fff'Z'",CultureInfo.InvariantCulture,
            DateTimeStyles.AssumeUniversal|DateTimeStyles.AdjustToUniversal,out timestamp) ||
            timestamp<started.AddSeconds(-1) || timestamp>started.AddMinutes(2)) return StartupStage.Unknown;
        // The home page can supersede app_start. Route mounting may shorten
        // confirmation of visible controls but cannot itself open the splash.
        if(routes) return StartupStage.Mounted;
        // 26.1215 emits an independent readiness span for a restored thread.
        // A cancelled home load or ordinary navigation is not a ready signal.
        if(span.Contains(" name=desktop_startup_readiness_v1 ") &&
           span.Contains(" initialSurface=thread ") && span.Contains(" outcome=success ") &&
           Regex.IsMatch(span,@" marksMs=\{[^{}]*""content_ready"":\d+(?:\.\d+)?(?=[,}])"))
            return StartupStage.Ready;
        if(span.Contains(" name=app_start ") && span.Contains(" outcome=success ") &&
           Regex.IsMatch(span,"\"shell_visible\":\\d+") &&
           (!span.Contains(" initialSurface=thread ") || Regex.IsMatch(span,"\"thread_visible\":\\d+")))
            return StartupStage.Ready;
        return StartupStage.Unknown;
    }

    public StartupStage Poll()
    {
        if(stage==StartupStage.Ready || offset>=Limit) return stage;
        try {
            if(file!=null && File.GetCreationTimeUtc(file)!=created) {
                file=null;offset=used=0;stage=StartupStage.Unknown;return stage;
            }
            using(var stream=file==null?Locate():OpenLog(file)) {
                if(stream==null) return StartupStage.Unknown;
                // Directory metadata can be stale while the app holds a write handle.
                if(stream.Length<offset) {offset=used=0;stage=StartupStage.Unknown;}
                stream.Position=offset;
                while(offset<Limit) {
                    int n=stream.Read(buffer,0,Math.Min(buffer.Length,Limit-offset));
                    if(n==0) break;
                    offset+=n;
                    for(int i=0;i<n;i++) {
                        byte b=buffer[i];
                        if(b==10) {
                            if(used>=24+Prefix.Length) {
                                var observed=Classify(Encoding.ASCII.GetString(line,0,used),started);
                                if(observed==StartupStage.Ready) return stage=observed;
                                if(observed==StartupStage.Mounted) stage=observed;
                            }
                            used=0;
                        } else if(used>=0) {
                            // Stop collecting unrelated or oversized records at once.
                            // Preserve partial span records across polls and split writes.
                            if(used==line.Length || (used>=24 && used<24+Prefix.Length && b!=Prefix[used-24])) used=-1;
                            else line[used++]=b;
                        }
                    }
                }
            }
        } catch(IOException) {} catch(UnauthorizedAccessException) {}
          catch(System.Security.SecurityException) {}
        return stage;
    }
}
