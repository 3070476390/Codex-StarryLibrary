using System;
using System.IO;
using System.Runtime.InteropServices;

// Write the same AppUserModelID as a notification link only to disposable
// test files. No tests save to the user's real Programs folder.
internal static class StartMenuTests
{
    [StructLayout(LayoutKind.Sequential)]
    struct PropertyKey { internal Guid format; internal uint id; }
    [StructLayout(LayoutKind.Explicit,Size=24)]
    struct Variant {
        [FieldOffset(0)]internal ushort kind;
        [FieldOffset(8)]internal IntPtr value;
    }
    [ComImport,Guid("886D8EEB-8CF2-4446-8D02-CDBA1DBDCF99"),InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    interface IStore {
        void GetCount(out uint count);
        void GetAt(uint index,out PropertyKey key);
        void GetValue(ref PropertyKey key,out Variant value);
        void SetValue(ref PropertyKey key,ref Variant value);
        void Commit();
    }
    [DllImport("shell32.dll",CharSet=CharSet.Unicode,ExactSpelling=true,PreserveSig=false)]
    static extern void SHGetPropertyStoreFromParsingName(string file,IntPtr context,uint flags,ref Guid iid,
        [MarshalAs(UnmanagedType.Interface)]out IStore store);

    static void WriteFixture(string file,string target,string id,string args)
    {
        dynamic wsh=Activator.CreateInstance(Type.GetTypeFromProgID("WScript.Shell",true));
        dynamic shortcut=wsh.CreateShortcut(file);
        shortcut.TargetPath=target;
        shortcut.Arguments=args;
        shortcut.Save();
        if(id==null)return;
        Guid iid=typeof(IStore).GUID;
        IStore store;
        SHGetPropertyStoreFromParsingName(file,IntPtr.Zero,2,ref iid,out store);
        var key=new PropertyKey{format=new Guid("9F4C2855-9F79-4B39-A8D0-E1D42DE1D5F3"),id=5};
        var value=new Variant{kind=31,value=Marshal.StringToCoTaskMemUni(id)};
        try{store.SetValue(ref key,ref value);store.Commit();}
        finally{Marshal.FreeCoTaskMem(value.value);Marshal.ReleaseComObject(store);}
    }

    static void Require(bool ok,string message){if(!ok)throw new Exception(message);}
    internal static void Check()
    {
        const string exe=@"C:\Example\app\ChatGPT.exe", id="com.openai.codex", name="ChatGPT.lnk";
        Require(StartMenuLink.Matches(name,Activation.AppId,id,exe.ToLowerInvariant(),exe,"",""),"Duplicate missed");
        Require(!StartMenuLink.Matches(name,null,id,exe,exe,"",""),"Missing Store app");
        Require(!StartMenuLink.Matches(name,Activation.Family+"!Skydive",id,exe,exe,"",""),"Wrong packaged app");
        Require(!StartMenuLink.Matches("Codex-StarryLibrary.exe.lnk",Activation.AppId,id,exe,exe,"",""),"Launcher link");
        Require(!StartMenuLink.Matches(name,Activation.AppId,id,exe,exe,"","CTRL+ALT+G"),"User hotkey");
        string target=Activation.InstalledExecutable();
        Require(Path.GetFileName(target).Equals("ChatGPT.exe",StringComparison.OrdinalIgnoreCase) ||
                Path.GetFileName(target).Equals("Codex.exe",StringComparison.OrdinalIgnoreCase),"Unknown package");
        string root=Path.Combine(Path.GetTempPath(),"StarryLinkTest-"+Guid.NewGuid().ToString("N"));
        Directory.CreateDirectory(root);
        try {
            Require(!StartMenuLink.HideDuplicate(root),"Empty folder");
            int index=0;
            foreach(var c in new[] {
                new {target=target,app=(string)null,args="",hide=false},
                new {target=target,app="com.example.other",args="",hide=false},
                new {target=target,app=id,args="--profile=work",hide=false},
                new {target=typeof(StartMenuTests).Assembly.Location,app=id,args="",hide=false},
                new {target=target,app=id,args="",hide=Path.GetFileName(target).Equals("ChatGPT.exe",StringComparison.OrdinalIgnoreCase)}
            }) {
                string dir=Path.Combine(root,(++index).ToString());
                Directory.CreateDirectory(dir);
                string file=Path.Combine(dir,name);
                try {
                    WriteFixture(file,c.target,c.app,c.args);
                    var attrs=File.GetAttributes(file);
                    string before=Convert.ToBase64String(File.ReadAllBytes(file));
                    Require(StartMenuLink.HideDuplicate(dir)==c.hide,"Unexpected decision for test link "+index);
                    Require(!StartMenuLink.HideDuplicate(dir),"Non-idempotent result "+index);
                    Require(File.GetAttributes(file)==(c.hide?attrs|FileAttributes.Hidden:attrs),"Wrong attributes "+index);
                    Require(before==Convert.ToBase64String(File.ReadAllBytes(file)),"Shortcut contents changed");
                } finally {File.Delete(file);Directory.Delete(dir);}
            }
            Console.WriteLine("Start menu identity checks and 5 Windows shell-link fixtures passed.");
        } finally {Directory.Delete(root);}
    }
}
