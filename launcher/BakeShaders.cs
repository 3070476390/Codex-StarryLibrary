using System;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;

internal static class BakeShaders
{
    [ComImport,Guid("8BA5FB08-5195-40e2-AC58-0D989C3A0102"),InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    interface Blob
    {
        [PreserveSig] IntPtr GetBufferPointer();
        [PreserveSig] UIntPtr GetBufferSize();
    }
    [DllImport("D3DCompiler_47.dll",CallingConvention=CallingConvention.StdCall,ExactSpelling=true)]
    static extern int D3DCompile(byte[] data,UIntPtr size,string name,IntPtr defines,IntPtr include,
                                 string entry,string target,uint options,uint flags,out Blob code,out Blob message);
    static void Compile(string entry,string profile)
    {
        byte[] src=File.ReadAllBytes("Library.hlsl");
        Blob code,msg;
        int hr=D3DCompile(src,(UIntPtr)src.Length,"Library.hlsl",IntPtr.Zero,IntPtr.Zero,entry,profile,0x8000,0,out code,out msg);
        if(msg!=null) Console.Error.WriteLine(Marshal.PtrToStringAnsi(msg.GetBufferPointer()));
        Marshal.ThrowExceptionForHR(hr);
        var bytes=new byte[(int)code.GetBufferSize()];
        Marshal.Copy(code.GetBufferPointer(),bytes,0,bytes.Length);
        File.WriteAllBytes(entry+".cso",bytes);
    }
    static int Main()
    {
        try {Compile("Triangle","vs_5_0");Compile("Library","ps_5_0");return 0;}
        catch(Exception ex) {Console.Error.WriteLine(ex.Message);return 1;}
    }
}
