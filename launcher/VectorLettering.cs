using System;
using System.Globalization;
using System.Windows;
using System.Windows.Media;

// Local coordinates match the original 960 x 540 composition. The caller places
// this drawing and the progress indicator together using the same transform.
internal sealed class VectorLettering
{
    readonly DrawingGroup lettering=new DrawingGroup();

    public VectorLettering()
    {
        using(DrawingContext d=lettering.Open()) {
            DrawEmblem(d);
            var ink=new LinearGradientBrush {
                MappingMode=BrushMappingMode.Absolute,
                StartPoint=new Point(0,186), EndPoint=new Point(0,263)
            };
            ink.GradientStops.Add(new GradientStop(Rgb(0xfffef8),0));
            ink.GradientStops.Add(new GradientStop(Rgb(0xf8f5ff),.58));
            ink.GradientStops.Add(new GradientStop(Rgb(0xd9ccff),1));
            Label(d,"Codex","Georgia, Times New Roman",86,1.5,210,258,ink);
            Label(d,"欢迎回来，继续书写我们的故事吧。",
                "Noto Serif SC, Songti SC, SimSun, Microsoft YaHei UI",
                16.5,1.15,213,307,Ink(0xf5eeff));
        }
        lettering.Freeze();
    }

    public void Draw(DrawingContext d)
    {
        d.DrawDrawing(lettering);
    }

    static Color Rgb(int rgb, byte alpha=255)
    {
        return Color.FromArgb(alpha,(byte)(rgb>>16),(byte)(rgb>>8),(byte)rgb);
    }

    static SolidColorBrush Ink(int rgb)
    {
        return new SolidColorBrush(Rgb(rgb));
    }

    static void Label(DrawingContext d,string text,string fonts,double size,double tracking,
                      double center,double baseline,Brush ink)
    {
        // Resolve installed fonts and fallback once. Outlines preserve the exact
        // advance and baseline without snapping individual letters to pixels.
        var face=new Typeface(new FontFamily(fonts),FontStyles.Normal,FontWeights.Normal,FontStretches.Normal);
        var culture=CultureInfo.GetCultureInfo("zh-CN");
        var letters=new FormattedText[text.Length];
        double width=(text.Length-1)*tracking;
        for(int i=0;i<letters.Length;i++) {
            letters[i]=new FormattedText(text[i].ToString(),culture,FlowDirection.LeftToRight,
                face,size,Brushes.White,1.0);
            width+=letters[i].WidthIncludingTrailingWhitespace;
        }
        var outlines=new GeometryGroup { FillRule=FillRule.Nonzero };
        double x=center-width/2;
        foreach(FormattedText letter in letters) {
            outlines.Children.Add(letter.BuildGeometry(new Point(x,baseline-letter.Baseline)));
            x+=letter.WidthIncludingTrailingWhitespace+tracking;
        }
        // Two soft, low-opacity contours keep the lettering legible without a
        // per-frame raster blur or a cached bitmap at a particular DPI.
        var shadow=Ink(0x09061a);
        shadow.Opacity=.15;
        d.DrawGeometry(null,new Pen(shadow,10) { LineJoin=PenLineJoin.Round },outlines);
        d.DrawGeometry(null,new Pen(shadow,4) { LineJoin=PenLineJoin.Round },outlines);
        d.DrawGeometry(ink,null,outlines);
    }

    static StreamGeometry Arc(double radius,double start,double end)
    {
        var arc=new StreamGeometry();
        using(StreamGeometryContext g=arc.Open()) {
            g.BeginFigure(new Point(radius*Math.Cos(start),radius*Math.Sin(start)),false,false);
            g.ArcTo(new Point(radius*Math.Cos(end),radius*Math.Sin(end)),new Size(radius,radius),
                0,false,SweepDirection.Clockwise,true,false);
        }
        return arc;
    }

    static void DrawEmblem(DrawingContext d)
    {
        d.PushTransform(new TranslateTransform(210,143));
        var halo=new RadialGradientBrush(Rgb(0x9576ff,42),Rgb(0x9576ff,0));
        d.DrawEllipse(halo,null,new Point(),38,38);
        var line=new LinearGradientBrush(Rgb(0xe2d5ff,204),Rgb(0xb9a1ec,0),0);
        var ring=Arc(16,-1.20,1.20);
        var rim=Arc(19.5,-.98,-.27);
        var rimPen=new Pen(Ink(0xbca4e1),.6);
        var near=Geometry.Parse("M30,-3.1 L33.1,0 30,3.1 26.9,0 Z");
        var far=Geometry.Parse("M74,-2.2 L76.2,0 74,2.2 71.8,0 Z");
        foreach(double side in new double[]{-1,1}) {
            d.PushTransform(new ScaleTransform(side,1));
            d.DrawLine(new Pen(line,.8),new Point(31,0),new Point(105,0));
            d.DrawGeometry(null,new Pen(Ink(0xe0d0ff),.8),near);
            d.DrawGeometry(Ink(0xc7aff4),null,far);
            d.DrawGeometry(null,new Pen(Ink(0xe2d1ff),.76),ring);
            d.DrawGeometry(null,rimPen,rim);
            d.PushTransform(new RotateTransform(180));
            d.DrawGeometry(null,rimPen,rim);
            d.Pop();
            d.Pop();
        }
        var star=Geometry.Parse("M0,-1 Q.12,-.12 1,0 Q.12,.12 0,1 Q-.12,.12 -1,0 Q-.12,-.12 0,-1 Z");
        d.PushTransform(new RotateTransform(45));
        d.PushTransform(new ScaleTransform(14,14));
        d.DrawGeometry(Ink(0xaa8fe6),null,star);
        d.Pop();
        d.Pop();
        d.PushTransform(new ScaleTransform(21,27));
        d.DrawGeometry(Ink(0xfff5ff),null,star);
        d.Pop();
        d.DrawGeometry(Ink(0x9d78dd),null,Geometry.Parse("M0,-9 L4.4,0 0,9 -4.4,0 Z"));
        d.DrawGeometry(Ink(0xf7f5ff),null,Geometry.Parse("M0,-5.7 L2.5,0 0,5.7 -2.5,0 Z"));
        d.Pop();
    }
}
