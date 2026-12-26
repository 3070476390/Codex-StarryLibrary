using System;
using System.IO;

// Keep the notification registration intact. Only the duplicate per-user
// shortcut is eligible, never the packaged app or a user launcher shortcut.
internal static class StartMenuLink
{
    internal const string FileName="ChatGPT.lnk";
    internal static string Programs {get {return Environment.GetFolderPath(Environment.SpecialFolder.Programs);}}

    internal static bool Matches(string name,string officialId,string shortcutId,
            string target,string executable,string arguments,string hotkey)
    {
        return String.Equals(name,FileName,StringComparison.OrdinalIgnoreCase) &&
               officialId==Activation.AppId && shortcutId=="com.openai.codex" &&
               String.IsNullOrEmpty(arguments) && String.IsNullOrEmpty(hotkey) &&
               !String.IsNullOrEmpty(executable) &&
               String.Equals(Path.GetFileName(executable),"ChatGPT.exe",StringComparison.OrdinalIgnoreCase) &&
               String.Equals(target,executable,StringComparison.OrdinalIgnoreCase);
    }

    // The production caller always supplies the current user's Programs folder.
    // Tests use a private directory with real shell links, never the Start menu.
    internal static bool HideDuplicate(string folder)
    {
        if(String.IsNullOrEmpty(folder) || !Path.IsPathRooted(folder))return false;
        string path=Path.Combine(folder,FileName);
        if(!File.Exists(path))return false;
        const FileAttributes skip=FileAttributes.ReparsePoint|FileAttributes.Directory|
                                  FileAttributes.Hidden|FileAttributes.System|FileAttributes.ReadOnly;
        if((File.GetAttributes(path)&skip)!=0 ||
           (File.GetAttributes(folder)&FileAttributes.ReparsePoint)!=0)return false;
        // Keep the link stable between inspecting its identity and setting one bit.
        using(var read=new FileStream(path,FileMode.Open,FileAccess.Read,FileShare.Read)) {
            if(read.Length==0 || read.Length>1024*1024)return false;
            dynamic shell=Activator.CreateInstance(Type.GetTypeFromProgID("Shell.Application",true));
            dynamic official=shell.NameSpace("shell:AppsFolder").ParseName(Activation.AppId);
            if(official==null || (string)official.Path!=Activation.AppId)return false;
            dynamic item=shell.NameSpace(folder).ParseName(FileName);
            if(item==null || !String.Equals((string)item.Path,path,StringComparison.OrdinalIgnoreCase))return false;
            string id=item.ExtendedProperty("System.AppUserModel.ID") as string;
            if(id!="com.openai.codex")return false;
            string exe=Activation.InstalledExecutable();
            // WSH opens an existing .lnk for reading. Never Save or execute it.
            dynamic wsh=Activator.CreateInstance(Type.GetTypeFromProgID("WScript.Shell",true));
            dynamic link=wsh.CreateShortcut(path);
            if(!Matches(Path.GetFileName(path),(string)official.Path,id,(string)link.TargetPath,
                        exe,(string)link.Arguments,(string)link.Hotkey))return false;
            var attrs=File.GetAttributes(path);
            if((attrs&skip)!=0)return false;
            File.SetAttributes(path,attrs|FileAttributes.Hidden);
            return true;
        }
    }

    internal static int Sync()
    {
        try {
            if(HideDuplicate(Programs)) {
                LaunchLog.Write("Start menu: duplicate ChatGPT notification link hidden");
                return 0;
            }
            return 1; // absent, already hidden, or not a verified duplicate
        } catch(Exception error) {
            LaunchLog.Write("Start menu unchanged: "+error.GetType().Name);
            return 2;
        }
    }
}
