using System;
using System.Globalization;
using System.IO;
using System.IO.Compression;
using System.Windows;
using System.Windows.Media;
using System.Windows.Media.Imaging;

// The title uses the original 960 x 540 layout coordinates. Each caption is
// packed into a separate 27-unit strip and mapped back to baseline 449 at draw time.
internal static class BakeType
{
    const int Scale=4, Side=420*Scale, Top=80;
    static readonly string[] Messages={
        "正在勾勒轮廓…", "正在点亮色彩…", "正在唤醒奥术典籍…",
        "正在通过备用入口打开 Codex…", "准备就绪", "正在载入工作区…"
    };

    [STAThread]
    static void Main(string[] args)
    {
        var visual=new DrawingVisual();
        var status=new SolidColorBrush(Color.FromRgb(227,214,252));
        using(var d=visual.RenderOpen()) {
            d.PushTransform(new MatrixTransform(Scale,0,0,Scale,0,-Top*Scale));
            new VectorLettering().Draw(d);
            for(int i=0;i<Messages.Length;i++) {
                var line=new FormattedText(Messages[i],CultureInfo.GetCultureInfo("zh-CN"),
                    FlowDirection.LeftToRight,new Typeface("Microsoft YaHei UI"),13.5,Brushes.White,1.0);
                double baseline=350+27*i;
                Geometry path=line.BuildGeometry(new Point(210-line.Width/2,baseline-line.Baseline));
                var strip=new Rect(1,baseline-17,418,25);
                if(path.Bounds.IsEmpty || !strip.Contains(path.Bounds))
                    throw new InvalidDataException("Caption exceeds atlas strip "+i);
                d.DrawGeometry(status,null,path);
            }
            d.Pop();
        }

        var bitmap=new RenderTargetBitmap(Side,Side,96,96,PixelFormats.Pbgra32);
        bitmap.Render(visual);
        var pixels=new byte[Side*Side*4];
        bitmap.CopyPixels(pixels,Side*4,0);
        string output=args.Length==0?"type.deflate":args[0];
        using(var file=File.Create(output))
        using(var stream=new DeflateStream(file,CompressionLevel.Optimal))
            stream.Write(pixels,0,pixels.Length);
    }
}
