using System;
using System.Diagnostics;
using System.Globalization;
using System.IO;
using System.Threading;
using System.Threading.Tasks;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Media;
using System.Windows.Threading;

// The main launcher owns the splash and window lifetime. Only a cold launch
// starts a wallpaper host, using the user's existing Codex profile.
internal static class EmbeddedWallpaper
{
    static readonly string Root = AppDomain.CurrentDomain.BaseDirectory;
    static readonly string Home = Path.Combine(Environment.GetFolderPath(
        Environment.SpecialFolder.LocalApplicationData),"StarryLibrary");
    static readonly string Preference = Path.Combine(Home,"embedded.txt");
    static readonly string Node = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles),
        "nodejs","node.exe");
    static Process host;
    static bool ready;
    // PID is the first line. The second belongs only to this cold launch.
    static volatile string plate="unavailable";
    internal static string Plate {get{return plate;}}
    static readonly object gate=new object();

    static void Save(string mode,int level)
    {
        if ((mode!="glow" && mode!="still" && mode!="off") || level<5 || level>60)
            throw new ArgumentException("请选择 5% 至 60% 之间的不透明度。");
        Directory.CreateDirectory(Home);
        string path=Preference+"."+Guid.NewGuid().ToString("N")+".tmp";
        File.WriteAllText(path,mode+" "+level.ToString(CultureInfo.InvariantCulture));
        if(File.Exists(Preference)) File.Replace(path,Preference,null);
        else File.Move(path,Preference);
    }
    static string[] Read()
    {
        if(File.Exists(Preference)) {
            var p=File.ReadAllText(Preference).Trim().Split(' ');
            int n;
            if(p.Length==2 && (p[0]=="glow"||p[0]=="still"||p[0]=="off") &&
               int.TryParse(p[1],out n) && n>=5 && n<=60)return p;
        }
        return new[]{"glow","35"};
    }
    static ProcessStartInfo StartInfo(bool test,bool lab=false)
    {
        string js=Path.Combine(Root,"embedded","host.mjs");
        if(!File.Exists(js) || !File.Exists(Node) ||
           !File.Exists(Path.Combine(Root,"winter-road","雪落长街-3840x2160.png")))
            throw new FileNotFoundException("找不到 Node.js 或内嵌壁纸资源。请保留完整项目目录。");
        var info=new ProcessStartInfo(Node,"\""+js+"\" "+(test?"--preflight":lab?"--lab":"--embedded")){
            UseShellExecute=false,CreateNoWindow=true,WindowStyle=ProcessWindowStyle.Hidden,
            WorkingDirectory=Root,RedirectStandardOutput=true,RedirectStandardInput=true
        };
        if(!test && !lab)info.EnvironmentVariables["STARRY_PROGRAMS"]=StartMenuLink.Programs;
        return info;
    }
    static int Start()
    {
        var worker=Process.Start(StartInfo(false));
        if(worker==null)throw new InvalidOperationException("无法启动内嵌壁纸服务。");
        var hello=worker.StandardOutput.ReadLineAsync();
        int accepted;
        if(!hello.Wait(14500) || !int.TryParse(hello.Result,out accepted) || accepted<1) {
            worker.Dispose();
            throw new InvalidOperationException("内嵌壁纸服务未能启动 Codex。");
        }
        lock(gate) {
            plate="pending";
            host=worker;
            if(ready)SignalHost();
        }
        return accepted;
    }
    static void SignalHost()
    {
        if(host==null)return;
        var worker=host;
        host=null;
        try {
            worker.StandardInput.WriteLine("ready");
            worker.StandardInput.Close();
        } catch(IOException){} catch(InvalidOperationException){}
        // Never block the render thread or wait for the motion worker. If the
        // splash exits first, the wallpaper service continues with the app.
        Task.Run(delegate {
            try {
                string ack=worker.StandardOutput.ReadLine();
                plate=ack=="plate-ready"?"visible":ack=="plate-skip"?"skipped":"disconnected";
            } catch(IOException) {plate="disconnected";}
              catch(InvalidOperationException) {plate="disconnected";}
            finally {worker.Dispose();}
        });
    }
    internal static void Ready()
    {
        lock(gate) {
            ready=true;
            SignalHost();
        }
    }

    static bool TrialRecord(out int pid,out DateTime stamp,out string folder)
    {
        pid=0;stamp=DateTime.MinValue;folder=null;
        string log=Path.Combine(Home,"embedded-lab.log");
        if(!File.Exists(log))return false;
        foreach(string line in File.ReadLines(log)) {
            var m=System.Text.RegularExpressions.Regex.Match(line,
                @"^(\S+) Started PID (\d+) isolated (StarryCodexLab-[a-zA-Z0-9]{6})$");
            if(!m.Success)continue;
            folder=m.Groups[3].Value;
            return int.TryParse(m.Groups[2].Value,out pid) &&
                DateTime.TryParse(m.Groups[1].Value,CultureInfo.InvariantCulture,
                    DateTimeStyles.AdjustToUniversal,out stamp);
        }
        return false;
    }

    // DesktopApp verifies the registered app first. Match creation time too,
    // since Windows can assign the old lab PID to a new personal session.
    internal static bool IsTrial(Process candidate)
    {
        int pid;DateTime stamp;string folder;
        try {
            return TrialRecord(out pid,out stamp,out folder) && candidate.Id==pid &&
                Math.Abs((candidate.StartTime.ToUniversalTime()-stamp).TotalSeconds)<=6;
        } catch(IOException){return false;}
          catch(UnauthorizedAccessException){return false;}
    }

    static bool RestoreTrial()
    {
        int pid;DateTime stamp;string folder;
        if(!TrialRecord(out pid,out stamp,out folder))return false;
        Process candidate;
        try{candidate=Process.GetProcessById(pid);}catch(ArgumentException){return false;}
        using(candidate) {
            string exe=Activation.InstalledExecutable();
            if(Math.Abs((candidate.StartTime.ToUniversalTime()-stamp).TotalSeconds)>6 ||
               !String.Equals(Activation.FinalPath(candidate.MainModule.FileName),
                              Activation.FinalPath(exe),StringComparison.OrdinalIgnoreCase))return false;
            if(candidate.MainWindowHandle!=IntPtr.Zero) {
                DesktopApp.Restore(candidate.MainWindowHandle);
                return true;
            }
            string dir=Path.Combine(Path.GetTempPath(),folder);
            string profile=Path.Combine(dir,"profile"),home=Path.Combine(dir,"home");
            foreach(var path in new[]{dir,home,profile}) {
                if(!Directory.Exists(path)||(File.GetAttributes(path)&FileAttributes.ReparsePoint)!=0)
                    throw new IOException("试用目录已失效，请完全退出旧试用实例后再打开。");
            }
            var reopen=new ProcessStartInfo(exe,"--user-data-dir=\""+profile+"\" --no-first-run --no-default-browser-check --disable-sync"){
                UseShellExecute=false,WorkingDirectory=Path.GetDirectoryName(exe)
            };
            reopen.EnvironmentVariables["CODEX_HOME"]=home;
            using(var proc=Process.Start(reopen)){}
            return true;
        }
    }
    static int Trial()
    {
        bool first;
        using(var mutex=new Mutex(true,@"Local\StarryLibrary.IsolatedTrial.Windows",out first)) {
            if(!first||RestoreTrial())return 0;
            using(var worker=Process.Start(StartInfo(false,true))) {
                var line=worker.StandardOutput.ReadLineAsync();
                int pid;
                if(!line.Wait(15000)||!int.TryParse(line.Result,out pid)||pid<=0)
                    throw new InvalidOperationException("隔离试用未能启动，请检查本机 Node.js 和 Codex 的安装。");
            }
            return 0;
        }
    }

    static bool ClientAlive(int pid)
    {
        try {using(var client=Process.GetProcessById(pid))return !client.HasExited;}
        catch(ArgumentException){return false;}
        catch(InvalidOperationException){return false;}
        catch(System.ComponentModel.Win32Exception){return true;}
    }
    internal static LaunchRequest CreateRequest()
    {
        return new LaunchRequest(()=>Task.Run((Func<int>)Start),
            ()=>Task.Run((Func<int>)Activation.ByAppId),LaunchLog.Write,
            ClientAlive,"Embedded wallpaper","ActivateApplication");
    }

    static SolidColorBrush ColorOf(string hex) {return new SolidColorBrush((Color)ColorConverter.ConvertFromString(hex));}
    static int Panel()
    {
        var app=new Application();
        var box=new StackPanel {Margin=new Thickness(24,18,24,22)};
        var window=new Window {Title="星夜藏书阁 · 内嵌壁纸",Width=420,SizeToContent=SizeToContent.Height,
            Background=ColorOf("#131128"),Foreground=ColorOf("#F2ECFF"),FontFamily=new FontFamily("Microsoft YaHei UI"),
            FontSize=14,WindowStartupLocation=WindowStartupLocation.CenterScreen,ResizeMode=ResizeMode.NoResize,Content=box};
        var saved=Read();
        string mode=saved[0];
        box.Children.Add(new TextBlock{Text="星夜藏书阁",FontSize=23,FontWeight=FontWeights.SemiBold});
        box.Children.Add(new TextBlock{Text="内嵌壁纸  /  正式启动器与隔离试用窗口共用",Margin=new Thickness(0,5,0,17),Foreground=ColorOf("#BFB6D5"),FontSize=13});
        var buttons=new StackPanel{Orientation=Orientation.Horizontal};
        var bar=new Slider { Minimum=5, Maximum=60, Value=int.Parse(saved[1]), TickFrequency=1,IsSnapToTickEnabled=true,Margin=new Thickness(0,7,0,11)};
        var level=new TextBlock{Margin=new Thickness(0,18,0,0)};
        var feedback=new TextBlock {Text="选择后自动保存，已接入的窗口约两秒内生效。",FontSize=13,Foreground=ColorOf("#C7A5FF")};
        Action refresh=delegate {
            foreach(Button item in buttons.Children) {
                bool selected=(string)item.Tag==mode;
                item.Background=ColorOf(selected?"#C7A5FF":"#312C47");
                item.Foreground=ColorOf(selected?"#211634":"#F2ECFF");
                item.FontWeight=selected?FontWeights.Bold:FontWeights.Normal;
            }
            bar.IsEnabled=mode!="off";
            level.Text="不透明度     "+(int)bar.Value+"%";
        };
        var debounce=new DispatcherTimer {Interval=TimeSpan.FromMilliseconds(130)};
        Action save=delegate {
            debounce.Stop();
            try{Save(mode,(int)bar.Value);feedback.Text="已保存，已接入的窗口约两秒内生效。";}
            catch(Exception){feedback.Text="无法保存，请检查本地壁纸设置文件。";}
        };
        debounce.Tick+=delegate {save();};
        string[] modes={"glow","still","off"}, labels={"冬日微风","静态插画","关闭壁纸"};
        for(int i=0;i<modes.Length;i++){
            var button=new Button {Tag=modes[i],Content=labels[i],Width=107,Height=37,Margin=new Thickness(0,0,10,0),BorderThickness=new Thickness(0)};
            button.Click+=delegate {mode=(string)button.Tag;refresh();save();};
            buttons.Children.Add(button);
        }
        bar.ValueChanged+=delegate {refresh();debounce.Stop();debounce.Start();};
        window.Closing+=delegate {if(debounce.IsEnabled)save();};
        box.Children.Add(buttons);box.Children.Add(level);box.Children.Add(bar);box.Children.Add(feedback);
        refresh();
        return app.Run(window);
    }

    internal static int Command(string[] args)
    {
        try {
            switch(args[0]) {
                case "--trial":return Trial();
                case "--settings":return Panel();
                case "--wallpaper-status":
                    Console.WriteLine("embedded "+String.Join(" ",Read()));
                    return 0;
                case "--wallpaper-on":
                case "--wallpaper-still":
                case "--wallpaper-off":
                case "--set":
                    int index=args[0]=="--set"?2:1;
                    if(args.Length<index || args.Length>index+1)return 2;
                    string mode=index==2?args[1]:args[0]=="--wallpaper-on"?"glow":
                        args[0]=="--wallpaper-still"?"still":"off";
                    int level;
                    if((mode!="glow" && mode!="still" && mode!="off") ||
                        !int.TryParse(args.Length>index?args[index]:Read()[1],out level) ||
                        level<5 || level>60)return 2;
                    Save(mode,level);
                    return 0;
                case "--check":
                    using(var check=Process.Start(StartInfo(true))) {
                        if(!check.WaitForExit(16000))return 11;
                        return check.ExitCode;
                    }
                default:return 2;
            }
        }catch(Exception e) {
            LaunchLog.Write("Embedded launcher: "+e.Message);
            if(args[0]=="--settings" || args[0]=="--trial")
                MessageBox.Show(e.Message,"星夜藏书阁",MessageBoxButton.OK,MessageBoxImage.Warning);
            return 1;
        }
    }
}
