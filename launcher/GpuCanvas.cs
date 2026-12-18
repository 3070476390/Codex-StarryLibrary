using System;
using System.IO;
using System.IO.Compression;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Windows.Media;
using System.Windows.Media.Imaging;

// Small D3D11 binding for a single full-screen pass. No native DLLs to
// distribute. All COM calls and releases stay on the window thread.
internal unsafe sealed class GpuCanvas : IDisposable
{
    const uint BGRA=87, RGBA=28, ReadAccess=0x20000;
    [StructLayout(LayoutKind.Sequential)]
    struct Chain {
        public uint w,h,numerator,denominator,format,scanline,scaling,samples,quality,usage,count;
        public IntPtr window;
        public uint windowed,effect,flags;
    }
    [StructLayout(LayoutKind.Sequential)]
    struct Texture {
        public uint w,h,mips,layers,format,samples,quality,usage,bind,cpu,misc;
    }
    [StructLayout(LayoutKind.Sequential)]
    struct Data {public IntPtr pointer;public uint pitch,depth;}
    [DllImport("d3d11.dll",ExactSpelling=true)]
    static extern int D3D11CreateDeviceAndSwapChain(IntPtr adapter,uint driver,IntPtr software,uint flags,
        IntPtr levels,uint levelCount,uint sdk,ref Chain desc,out IntPtr chain,out IntPtr device,
        out uint level,out IntPtr context);

    // Slots include IUnknown and (on the context) ID3D11DeviceChild.
    delegate int Create(IntPtr self,void* desc,Data* data,out IntPtr result);
    delegate int CreateSampler(IntPtr self,uint* desc,out IntPtr result);
    delegate int CreateView(IntPtr self,IntPtr resource,IntPtr desc,out IntPtr view);
    delegate int Shader(IntPtr self,byte* bytes,UIntPtr length,IntPtr linkage,out IntPtr shader);
    delegate int Buffer(IntPtr self,uint index,ref Guid iid,out IntPtr output);
    delegate int ResizeBuffers(IntPtr self,uint count,uint w,uint h,uint format,uint flags);
    delegate int PresentFrame(IntPtr self,uint interval,uint flags);
    delegate void SetTargets(IntPtr self,uint count,IntPtr* targets,IntPtr depth);
    delegate void SetViewport(IntPtr self,uint count,float* view);
    delegate void SetList(IntPtr self,uint start,uint count,IntPtr* list);
    delegate void SetShader(IntPtr self,IntPtr shader,IntPtr instances,uint count);
    delegate void Topology(IntPtr self,uint topology);
    delegate void Update(IntPtr self,IntPtr dst,uint sub,IntPtr box,float* src,uint pitch,uint slice);
    delegate void Draw(IntPtr self,uint count,uint start);
    delegate void Copy(IntPtr self,IntPtr dst,IntPtr src);
    delegate int Map(IntPtr self,IntPtr src,uint sub,uint type,uint flags,out Data data);
    delegate void Unmap(IntPtr self,IntPtr src,uint sub);
    static T Method<T>(IntPtr owner,int slot) where T:class
    {
        IntPtr fn=Marshal.ReadIntPtr(Marshal.ReadIntPtr(owner),slot*IntPtr.Size);
        return (T)(object)Marshal.GetDelegateForFunctionPointer(fn,typeof(T));
    }
    static void Check(int hr) {if(hr<0) Marshal.ThrowExceptionForHR(hr);}
    static void Drop(ref IntPtr p) {if(p!=IntPtr.Zero){Marshal.Release(p);p=IntPtr.Zero;}}
    IntPtr device,context,chain,back,target,constant,vs,ps,sampler;
    readonly IntPtr[] views=new IntPtr[4];
    readonly float[] frame=new float[4*36];
    Update update;
    Draw draw;
    PresentFrame present;
    int width,height;
    public int Width {get{return width;}}
    public int Height {get{return height;}}

    static Stream Resource(string name)
    {
        var input=Assembly.GetExecutingAssembly().GetManifestResourceStream(name);
        if(input==null) throw new InvalidDataException("Missing resource "+name);
        return input;
    }
    static byte[] Read(Stream input,int size)
    {
        byte[] bytes=new byte[size];
        for(int at=0;at<bytes.Length;) {
            int n=input.Read(bytes,at,bytes.Length-at);
            if(n==0) throw new EndOfStreamException();
            at+=n;
        }
        return bytes;
    }
    IntPtr LoadShader(string name,int slot)
    {
        using(var input=Resource(name)) {
            byte[] bytes=Read(input,(int)input.Length);
            IntPtr shader;
            fixed(byte* p=bytes)
                Check(Method<Shader>(device,slot)(device,p,(UIntPtr)bytes.Length,IntPtr.Zero,out shader));
            return shader;
        }
    }
    IntPtr Upload(int w,int h,uint format,byte[] pixels)
    {
        var desc=new Texture {w=(uint)w,h=(uint)h,format=format,mips=1,layers=1,samples=1,usage=1,bind=8};
        IntPtr image=IntPtr.Zero,view;
        try {
            fixed(byte* p=pixels) {
                var init=new Data{pointer=(IntPtr)p,pitch=(uint)w*4};
                Check(Method<Create>(device,5)(device,&desc,&init,out image));
            }
            Check(Method<CreateView>(device,7)(device,image,IntPtr.Zero,out view));
            return view;
        } finally {Drop(ref image);}
    }
    IntPtr Artwork()
    {
        using(var file=Resource("Painting.png")) {
            var decoder=new PngBitmapDecoder(file,BitmapCreateOptions.IgnoreColorProfile,BitmapCacheOption.OnDemand);
            var bitmap=new FormatConvertedBitmap(decoder.Frames[0],PixelFormats.Bgra32,null,0);
            if(bitmap.PixelWidth!=3840 || bitmap.PixelHeight!=2160) throw new InvalidDataException("4K painting expected");
            var data=new byte[3840*2160*4];
            bitmap.CopyPixels(data,3840*4,0);
            return Upload(3840,2160,BGRA,data);
        }
    }
    IntPtr Atlas(string name,int w,int h,uint format)
    {
        using(var file=Resource(name))
        using(var stream=new DeflateStream(file,CompressionMode.Decompress))
            return Upload(w,h,format,Read(stream,w*h*4));
    }
    public GpuCanvas(IntPtr window,int w,int h)
    {
        try {
            uint level;
            var desc=new Chain {w=(uint)w,h=(uint)h,format=BGRA,samples=1,usage=32,count=2,
                                window=window,windowed=1,effect=0};
            Check(D3D11CreateDeviceAndSwapChain(IntPtr.Zero,1,IntPtr.Zero,0x20,IntPtr.Zero,0,7,
                                                 ref desc,out chain,out device,out level,out context));
            if(level<0xb000) throw new NotSupportedException("D3D feature level 11 required");
            update=Method<Update>(context,48);draw=Method<Draw>(context,13);present=Method<PresentFrame>(chain,8);
            vs=LoadShader("Triangle.cso",12);ps=LoadShader("Library.cso",15);
            Method<SetShader>(context,11)(context,vs,IntPtr.Zero,0);
            Method<SetShader>(context,9)(context,ps,IntPtr.Zero,0);
            Method<Topology>(context,24)(context,4);
            uint* cb=stackalloc uint[6];
            for(int i=0;i<6;i++) cb[i]=0;
            cb[0]=(uint)frame.Length*4;cb[2]=4;
            Check(Method<Create>(device,3)(device,cb,null,out constant));
            IntPtr buffer=constant;
            Method<SetList>(context,16)(context,0,1,&buffer);
            uint* sample=stackalloc uint[13];
            for(int i=0;i<13;i++) sample[i]=0;
            sample[0]=0x15;sample[1]=sample[2]=sample[3]=3;sample[5]=sample[6]=1;
            Check(Method<CreateSampler>(device,23)(device,sample,out sampler));
            IntPtr s=sampler;
            Method<SetList>(context,10)(context,0,1,&s);
            views[0]=Artwork();
            views[1]=Atlas("Ink.bin",2320,2160,RGBA);
            views[2]=Atlas("Field.bin",2320,2160,RGBA);
            views[3]=Atlas("Type.bin",1680,1680,BGRA);
            fixed(IntPtr* p=views) Method<SetList>(context,8)(context,0,4,p);
            Resize(w,h);
        } catch { Dispose();throw; }
    }
    public void Resize(int w,int h)
    {
        if(width==w && height==h) return;
        var bind=Method<SetTargets>(context,33);
        if(target!=IntPtr.Zero) {
            bind(context,0,null,IntPtr.Zero);
            Drop(ref target);Drop(ref back);
            Check(Method<ResizeBuffers>(chain,13)(chain,0,(uint)w,(uint)h,0,0));
        }
        var iid=new Guid("6F15AAF2-D208-4E89-9AB4-489535D34F9C");
        Check(Method<Buffer>(chain,9)(chain,0,ref iid,out back));
        Check(Method<CreateView>(device,9)(device,back,IntPtr.Zero,out target));
        IntPtr rt=target;
        bind(context,1,&rt,IntPtr.Zero);
        float* vp=stackalloc float[6];
        vp[0]=vp[1]=vp[4]=0;vp[2]=w;vp[3]=h;vp[5]=1;
        Method<SetViewport>(context,44)(context,1,vp);
        width=w;height=h;
        SceneFrame.Layout(frame,w,h);
    }
    public Ripple Render(double seconds,double completion,bool retry,bool show,double? flight=null)
    {
        SceneFrame.Animate(frame,seconds,completion,retry,flight);
        Ripple wave=Ripple.At(frame,width,height,flight);
        frame[3]=(float)wave.Phase;
        frame[140]=wave.X;frame[141]=wave.Y;frame[142]=wave.Radius;frame[143]=wave.Vertical;
        fixed(float* data=frame) update(context,constant,0,IntPtr.Zero,data,0,0);
        draw(context,3,0);
        if(show) Check(present(chain,0,0));
        return wave;
    }
    // Tests copy the actual render target before Present. No readback in the
    // playback path, even on a window size change.
    public void Save(string path)
    {
        var desc=new Texture {w=(uint)width,h=(uint)height,format=BGRA,mips=1,layers=1,
                              samples=1,usage=3,cpu=ReadAccess};
        IntPtr staging;
        Check(Method<Create>(device,5)(device,&desc,null,out staging));
        try {
            Method<Copy>(context,47)(context,staging,back);
            Data m;
            Check(Method<Map>(context,14)(context,staging,0,1,0,out m));
            try {
                var source=BitmapSource.Create(width,height,96,96,PixelFormats.Bgra32,null,m.pointer,
                                                (int)m.pitch*height,(int)m.pitch);
                var encoder=new PngBitmapEncoder();
                encoder.Frames.Add(BitmapFrame.Create(source));
                using(var stream=File.Create(path)) encoder.Save(stream);
            } finally {Method<Unmap>(context,15)(context,staging,0);}
        } finally {Drop(ref staging);}
    }
    public void Dispose()
    {
        Drop(ref context);Drop(ref constant);Drop(ref sampler);
        for(int i=0;i<views.Length;i++) Drop(ref views[i]);
        Drop(ref vs);Drop(ref ps);Drop(ref target);Drop(ref back);Drop(ref chain);Drop(ref device);
    }
}
