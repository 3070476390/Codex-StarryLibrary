using System;
using System.Globalization;
using System.IO;
using System.Reflection;
using System.Windows;
using System.Windows.Media;
using System.Windows.Media.Imaging;

internal sealed class LibraryArt : FrameworkElement
{
    // These are layout units only. All painting, typography and effects go to
    // the physical WPF surface directly, with no intermediate preview bitmap.
    const double W=960,H=540;
    static readonly Point Jewel=new Point(SceneFrame.JewelX,SceneFrame.JewelY);
    static readonly Point Page=new Point(468,283);
    static readonly Color Night=Color.FromRgb(10,6,30);
    static readonly Color Clear=Color.FromArgb(0,10,6,30);
    readonly BitmapImage painting;
    readonly StrokeReveal reveal=new StrokeReveal();
    readonly Brush night=new SolidColorBrush(Night);
    readonly VectorLettering lettering=new VectorLettering();
    readonly Geometry drawing,coloring,waiting,retrying,ready,loading;
    readonly Geometry sparkle=Geometry.Parse("M0,-1 Q.12,-.12 1,0 Q.12,.12 0,1 Q-.12,.12 -1,0 Q-.12,-.12 0,-1 Z");
    readonly Geometry diamond=Geometry.Parse("M0,-4 L4,0 0,4 -4,0 Z");
    readonly Brush glow=new RadialGradientBrush(Color.FromArgb(202,193,136,255),Color.FromArgb(0,173,120,255));
    readonly Brush bar=new LinearGradientBrush(Color.FromRgb(134,94,205),Color.FromRgb(255,250,255),0);
    readonly Brush track=new SolidColorBrush(Color.FromArgb(102,215,199,249));
    readonly Brush status=new SolidColorBrush(Color.FromRgb(227,214,252));
    readonly Pen outline=new Pen(new SolidColorBrush(Color.FromRgb(206,185,243)),.8);
    MatrixTransform sceneTransform,titleTransform;
    DrawingGroup background;
    Size viewport;
    double deviceScale;
    Point crest;
    Rect visibleArea;
    bool stacked;
    public double Seconds,Completion;
    public double? Flight;
    public Ripple Wave=new Ripple{Phase=-1};
    public bool Retrying;

    static Geometry Caption(string text)
    {
        var line=new FormattedText(text,CultureInfo.GetCultureInfo("zh-CN"),FlowDirection.LeftToRight,
            new Typeface("Microsoft YaHei UI"),13.5,Brushes.White,1.0);
        var path=line.BuildGeometry(new Point(210-line.Width/2,449-line.Baseline));
        path.Freeze();
        return path;
    }

    public LibraryArt()
    {
        using(Stream input=Assembly.GetExecutingAssembly().GetManifestResourceStream("Painting.png")) {
            painting=new BitmapImage();
            painting.BeginInit();
            painting.CacheOption=BitmapCacheOption.OnLoad;
            painting.StreamSource=input;
            painting.EndInit();
            painting.Freeze();
        }
        drawing=Caption("正在勾勒轮廓…");coloring=Caption("正在点亮色彩…");
        waiting=Caption("正在唤醒奥术典籍…");ready=Caption("准备就绪");
        retrying=Caption("正在通过备用入口打开 Codex…");
        loading=Caption("正在载入工作区…");
        sparkle.Freeze();diamond.Freeze();glow.Freeze();bar.Freeze();track.Freeze();status.Freeze();outline.Freeze();
        ClipToBounds=true;
        RenderOptions.SetBitmapScalingMode(this,BitmapScalingMode.HighQuality);
    }

    static void Fade(DrawingContext d,Rect bounds,Color start,Color end,double angle)
    {
        d.DrawRectangle(new LinearGradientBrush(start,end,angle),null,bounds);
    }

    void PaintScene(DrawingContext d,Rect visible)
    {
        // Keep the original image at most one source pixel per display pixel.
        // Extend the shadows only beyond the native image on unusual displays.
        if(visible.Left<0) Fade(d,new Rect(0,0,186,H),Night,Clear,0);
        if(visible.Top<0) Fade(d,new Rect(0,0,W,22),Night,Clear,90);
        if(visible.Bottom>H) Fade(d,new Rect(0,H-85,W,86),Clear,Night,90);
        if(stacked) {
            double headroom=Math.Min(visible.Height,1250);
            double start=visible.Top+(visible.Height-headroom)/2;
            double titleTop=start+Math.Min(555,373+Math.Max(0,headroom-620)*.39);
            double size=Math.Min(1.39,(visible.Bottom-titleTop-22)/345);
            titleTransform=new MatrixTransform(size,0,0,size,660-210*size,titleTop-115*size);
            double edge=Math.Min(H,titleTop+18);
            Fade(d,new Rect(0,edge-83,W,84),Clear,Night,90);
            d.DrawRectangle(new SolidColorBrush(Night),null,new Rect(0,edge,W,visible.Bottom-edge));
        } else {
            double scale=Math.Min(1.06,visible.Width/960);
            double center=visible.Left+visible.Width*.205;
            if(visible.Left<0) center=visible.Left+.51*(375-visible.Left);
            double cy=visible.Top+visible.Height*.50;
            titleTransform=new MatrixTransform(scale,0,0,scale,center-210*scale,cy-269*scale);
            double shadeEnd=Math.Min(410,center+227*scale);
            var veil=new LinearGradientBrush(Color.FromArgb(135,10,6,31),Clear,0);
            veil.GradientStops.Add(new GradientStop(Color.FromArgb(89,10,6,31),.67));
            d.DrawRectangle(veil,null,new Rect(visible.Left,visible.Top,shadeEnd-visible.Left,visible.Height));
        }

        var dust=new SolidColorBrush(Color.FromArgb(122,220,207,255));
        var rng=new Random(456137);
        int count=(int)Math.Min(650,visible.Width*visible.Height*.00035);
        for(int i=0;i<count;i++) {
            double x=visible.Left+visible.Width*rng.NextDouble();
            double y=visible.Top+visible.Height*rng.NextDouble();
            if(x>387 && y<H && y>0) continue;
            double radius=.23+Math.Pow(rng.NextDouble(),3)*.60;
            d.DrawEllipse(dust,null,new Point(x,y),radius,radius);
        }
    }

    void ArrangeScene(Size size,double dpi)
    {
        double ratio=size.Width/size.Height;
        stacked=ratio<1.08;
        double width=stacked?600:Math.Max(747,Math.Min(960,H*ratio));
        double scale=Math.Min(Math.Min(size.Width/width,size.Height/480),painting.PixelWidth/W/dpi);
        width=size.Width/scale;
        double height=size.Height/scale;
        double left=stacked?W-width:(width>=W?W-width:(W-width)*.59);
        double top=height<=H?(H-height)*.12:(stacked?Math.Min(0,(1250-height)*.5):Math.Max(-86,(H-height)*.18));
        // With a full-size maximized window, an integral source origin eliminates
        // filtering from a fractional pixel offset.
        double xx=Math.Round(-left*scale*dpi)/dpi,yy=Math.Round(-top*scale*dpi)/dpi;
        sceneTransform=new MatrixTransform(scale,0,0,scale,xx,yy);
        background=new DrawingGroup();
        visibleArea=new Rect(-xx/scale,-yy/scale,width,height);
        using(DrawingContext d=background.Open()) PaintScene(d,visibleArea);
        background.Freeze(); sceneTransform.Freeze(); titleTransform.Freeze();
        crest=titleTransform.Transform(new Point(210,143));
        viewport=size;deviceScale=dpi;
    }

    void Star(DrawingContext d,double x,double y,double r,double alpha)
    {
        d.PushOpacity(Math.Max(0,Math.Min(1,alpha)));
        d.DrawEllipse(glow,null,new Point(x,y),r*2.6,r*2.6);
        d.PushTransform(new MatrixTransform(r,0,0,r*1.12,x,y));
        d.DrawGeometry(Brushes.White,null,sparkle);
        d.Pop();d.Pop();
    }
    Point Trail(double u)
    {
        double a=1-u;
        double x=stacked?crest.X-120:crest.X+251;
        double y=stacked?crest.Y+26:crest.Y-60;
        return new Point(a*a*a*Jewel.X+3*a*a*u*(Jewel.X-85)+3*a*u*u*x+u*u*u*crest.X,
                         a*a*a*Jewel.Y+3*a*a*u*(Jewel.Y-29)+3*a*u*u*y+u*u*u*crest.Y);
    }
    protected override void OnRender(DrawingContext d)
    {
        if(RenderSize.Width<=0 || RenderSize.Height<=0) return;
        var presentation=PresentationSource.FromVisual(this);
        double dpi=presentation==null?1:presentation.CompositionTarget.TransformToDevice.M11;
        if(background==null || viewport!=RenderSize || deviceScale!=dpi) ArrangeScene(RenderSize,dpi);
        double t=Seconds;
        d.PushTransform(sceneTransform);
        d.DrawRectangle(night,null,visibleArea);
        d.DrawImage(painting,new Rect(0,0,W,H));
        reveal.Draw(d,t);
        d.DrawDrawing(background);
        d.PushTransform(titleTransform);
        d.PushOpacity(.74*StrokeReveal.Ease(t,.10,.83)+.26*StrokeReveal.Ease(t,2.56,3.48));
        lettering.Draw(d);
        d.Pop();d.Pop();
        d.PushOpacity(StrokeReveal.Ease(t,.23,.86));
        Star(d,Jewel.X,Jewel.Y,5+Math.Cos(3*t),.84);
        for(int i=0;i<16;i++) {
            double f=(i*.693+t/(3+i%3))%1;
            Star(d,Page.X-44+(i*31)%105+Math.Sin(i+t)*6,Page.Y-f*117,1.1+.5*(i%3),Math.Sin(f*Math.PI)*.79);
        }
        double q=Flight??((t-2.59)/1.63);
        if(q>=0 && q<1) {
            double u=q*q*(3-2*q);
            for(int i=13;i>=0;i--) {
                double step=Math.Max(0,u-i*.013);
                Point p=Trail(Flight.HasValue?1-step:step);
                Star(d,p.X,p.Y,i==0?6:1.45,(1-i/14.0)*(Flight.HasValue?1:Math.Min(1,(1-q)*7)));
            }
        }
        d.Pop();
        d.PushTransform(titleTransform);
        d.PushOpacity(StrokeReveal.Ease(t,.03,.53));
        double portion=.02+.87*(1-Math.Exp(-t*.43));
        double tip=77+266*(portion+(1-portion)*Completion);
        d.DrawRectangle(track,null,new Rect(77,416.5,266,1));
        d.DrawRectangle(bar,null,new Rect(77,416,tip-77,2));
        for(int i=-1;i<=1;i+=2) {
            d.PushTransform(new TranslateTransform(210+i*142,417));
            d.DrawGeometry(null,outline,diamond);
            d.DrawEllipse(status,null,new Point(0,0),1.2,1.2);
            d.Pop();
        }
        Star(d,tip,417,7+Math.Sin(4*t),1);
        d.DrawGeometry(status,null,Completion>.65?ready:Retrying?retrying:t<2.22?drawing:t<3.38?coloring:
            Flight.HasValue && q<0?loading:waiting);
        d.Pop();d.Pop();d.Pop();
        if(Wave.Phase>-.15) DrawWater(d,dpi);
    }
    void DrawWater(DrawingContext d,double dpi)
    {
        var center=new Point(Wave.X/dpi,Wave.Y/dpi);
        double s=sceneTransform.Matrix.M11;
        Star(d,center.X,center.Y,14*s,Math.Exp(-Wave.Phase*Wave.Phase*142));
        if(!Wave.Open) return;
        double spread=s*(.45+.72*StrokeReveal.Ease(Wave.Phase,0,.46));
        d.PushOpacity(1-StrokeReveal.Ease(Wave.Phase,.76,1));
        double ratio=Wave.Vertical/(double)Wave.Radius;
        foreach(double step in new[]{2.5,16,35}) {
            double r=Wave.Radius/dpi+step*spread;
            double strength=step<10?1:step<20?.44:.20;
            d.PushOpacity(strength);
            d.DrawEllipse(null,new Pen(new SolidColorBrush(Color.FromArgb(55,142,133,255)),13*spread),center,r,r*ratio);
            d.DrawEllipse(null,new Pen(new SolidColorBrush(Color.FromArgb(108,158,202,255)),5*spread),center,r,r*ratio);
            d.DrawEllipse(null,new Pen(new SolidColorBrush(Color.FromArgb(218,224,248,255)),1.55*spread),center,r,r*ratio);
            d.Pop();
        }
        d.Pop();
    }
}
