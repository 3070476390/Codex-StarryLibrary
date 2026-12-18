using System;
using System.IO;
using System.Reflection;
using System.Windows;
using System.Windows.Media;

// Coordinates are in the 1920 x 1080 tracing space. Geometry is rasterized at
// the final window scale, with the same transform as the original painting.
internal sealed class StrokeReveal
{
    const double End=3.42;
    static readonly Rect Screen=new Rect(0,0,1920,1080);
    static readonly ScaleTransform Half=new ScaleTransform(.5,.5);
    static readonly Pen[] Halo=Pens(8,5.8,4.1,28,64,161,255);
    static readonly Pen[] Bloom=Pens(4.2,2.8,2,58,77,173,255);
    static readonly Pen[] Ink=Pens(1.87,1.36,1.04,235,153,229,255);
    static readonly Pen Hot=MakePen(2.4,230,218,250,255);
    static readonly Pen Trail=MakePen(6,100,84,184,255);
    static readonly Pen Grid=MakePen(1.10,92,109,184,255);
    readonly Brush dark,light,endGlow;
    readonly Geometry silhouette,mesh;
    readonly Stroke[] strokes;
    readonly Geometry[] complete=new Geometry[3];
    readonly Point[] nibs;
    readonly double[] nibSizes;

    static double Clamp(double x) {return Math.Max(0,Math.Min(1,x));}
    public static double Ease(double t,double a,double b)
    {
        double f=Clamp((t-a)/(b-a));return f*f*(3-2*f);
    }
    static Pen MakePen(double width,byte a,byte r,byte g,byte b)
    {
        var pen=new Pen(new SolidColorBrush(Color.FromArgb(a,r,g,b)),width) {
            StartLineCap=PenLineCap.Round,EndLineCap=PenLineCap.Round,LineJoin=PenLineJoin.Round
        };
        pen.Freeze();return pen;
    }
    static Pen[] Pens(double w,double m,double s,byte a,byte r,byte g,byte b) {
        return new[]{MakePen(w,a,r,g,b),MakePen(m,(byte)(a*.85),r,g,b),MakePen(s,(byte)(a*.68),r,g,b)};
    }
    static Point[] Points(BinaryReader reader)
    {
        var p=new Point[reader.ReadInt32()];
        for(int j=0;j<p.Length;j++) p[j]=new Point(reader.ReadSingle(),reader.ReadSingle());
        return p;
    }
    sealed class Stroke
    {
        public readonly int kind;
        public readonly double start,duration,length;
        public readonly Point[] points;
        readonly double[] distance;
        public Stroke(BinaryReader input)
        {
            kind=input.ReadInt32();start=input.ReadSingle();duration=input.ReadSingle();
            points=Points(input);distance=new double[points.Length];
            for(int i=1;i<points.Length;i++) distance[i]=distance[i-1]+(points[i]-points[i-1]).Length;
            length=distance[points.Length-1];
        }
        Point At(int next,double position)
        {
            if(next>=points.Length) return points[points.Length-1];
            double f=(position-distance[next-1])/(distance[next]-distance[next-1]);
            return points[next-1]+(points[next]-points[next-1])*f;
        }
        public Point Write(StreamGeometryContext path,double from,double to)
        {
            int i=1;
            while(i<distance.Length && distance[i]<=from) i++;
            path.BeginFigure(At(i,from),false,false);
            while(i<distance.Length && distance[i]<to) path.LineTo(points[i++],true,false);
            Point p=At(i,to);
            path.LineTo(p,true,false);
            return p;
        }
    }
    public StrokeReveal()
    {
        using(var reader=new BinaryReader(Assembly.GetExecutingAssembly().GetManifestResourceStream("Tracing.bin"))) {
            if(reader.ReadInt32()!=1) throw new InvalidDataException("Invalid motion format");
            var shape=new StreamGeometry();
            Point[] edge=Points(reader);
            using(var g=shape.Open()) {
                g.BeginFigure(edge[0],true,true);
                for(int i=1;i<edge.Length;i++) g.LineTo(edge[i],true,false);
            }
            shape.Freeze();silhouette=shape;
            strokes=new Stroke[reader.ReadInt32()];
            for(int i=0;i<strokes.Length;i++) strokes[i]=new Stroke(reader);
        }
        nibs=new Point[strokes.Length];nibSizes=new double[strokes.Length];
        for(int kind=0;kind<3;kind++) {
            var shape=new StreamGeometry();
            using(var g=shape.Open())
                foreach(var s in strokes) if(s.kind==kind) s.Write(g,0,s.length);
            shape.Freeze();complete[kind]=shape;
        }
        var backdrop=new RadialGradientBrush(Color.FromRgb(26,29,66),Color.FromRgb(10,6,30)) {
            Center=new Point(.71,.37),GradientOrigin=new Point(.71,.37),RadiusX=.49,RadiusY=.8
        };
        backdrop.Freeze();dark=backdrop;
        light=new RadialGradientBrush(Color.FromArgb(230,177,232,255),Color.FromArgb(0,40,145,255));
        endGlow=new RadialGradientBrush(Color.FromArgb(140,176,142,255),Color.FromArgb(0,115,108,250));
        light.Freeze();endGlow.Freeze();
        var grid=new StreamGeometry();
        using(var g=grid.Open()) {
            for(double i=0;i<29;i++) {
                double x=760+i*44,dx=71*Math.Sin(i*.19);
                g.BeginFigure(new Point(x,0),false,false);
                g.BezierTo(new Point(x-165+dx,365),new Point(x+114,650),new Point(x+dx,1090),true,false);
            }
            for(double y=-10;y<=1150;y+=42) {
                g.BeginFigure(new Point(790,y),false,false);
                g.BezierTo(new Point(1120,y-84),new Point(1450,y+76),new Point(1940,y-78),true,false);
            }
        }
        grid.Freeze();mesh=grid;
    }

    void Trace(DrawingContext d,double t)
    {
        bool done=t>=2.25;
        int count=0;
        var tails=new StreamGeometry();
        using(var tail=tails.Open()) {
            for(int kind=2;kind>=0;kind--) {
                Geometry lines=complete[kind];
                if(!done) {
                    var frame=new StreamGeometry();
                    using(var path=frame.Open()) {
                        foreach(Stroke s in strokes) {
                            if(t<=s.start) break;
                            if(s.kind!=kind) continue;
                            double f=Clamp((t-s.start)/s.duration);
                            double distance=s.length*f*(.62+.38*f*(3-2*f));
                            Point p=s.Write(path,0,distance);
                            if(f<1 && (kind<2 || s.length>78)) {
                                double r=Math.Min(1,Math.Min(f*9,(1-f)*8));
                                s.Write(tail,Math.Max(0,distance-Math.Min(63,s.length*.29)*r),distance);
                                nibs[count]=p;nibSizes[count++]=(kind==0?2.45:1.64)*r;
                            }
                        }
                    }
                    frame.Freeze();lines=frame;
                }
                d.DrawGeometry(null,Halo[kind],lines);
                d.DrawGeometry(null,Bloom[kind],lines);
                d.DrawGeometry(null,Ink[kind],lines);
            }
        }
        if(count==0) return;
        tails.Freeze();
        d.DrawGeometry(null,Trail,tails);d.DrawGeometry(null,Hot,tails);
        for(int i=0;i<count;i++) {
            double r=nibSizes[i];Point p=nibs[i];
            d.DrawEllipse(light,null,p,5.8*r,5.8*r);
            d.DrawEllipse(Brushes.White,null,p,r,r);
        }
    }

    public void Draw(DrawingContext d,double t)
    {
        if(t>=End) return;
        d.PushTransform(Half);
        double backdrop=(.985-.16*Ease(t,.16,2.1))*(1-Ease(t,2.26,End));
        d.PushOpacity(backdrop);
        d.DrawRectangle(dark,null,Screen);
        d.Pop();
        d.PushClip(silhouette);
        // A separate holdout keeps the portrait unpainted while the library
        // and window begin to emerge in the distance.
        d.PushOpacity(1-Ease(t,2.13,2.96));
        d.DrawRectangle(dark,null,Screen);d.Pop();
        double grid=Ease(t,1.18,2)*(1-Ease(t,2.25,2.94));
        if(grid>0) {
            double sweep=Ease(t,1.17,2.05);
            d.PushClip(new RectangleGeometry(new Rect(790,1080*(1-sweep),1140,1080*sweep)));
            d.PushOpacity(grid*.74);d.DrawGeometry(null,Grid,mesh);d.Pop();d.Pop();
        }
        d.Pop();
        double lineFade=1-Ease(t,2.26,3.26);
        if(lineFade>0) {
            d.PushOpacity(lineFade);
            Trace(d,t);
            d.Pop();
        }
        double shimmer=Math.Exp(-Math.Pow((t-2.76)/.31,2));
        if(shimmer>.01) {
            d.PushOpacity(.38*shimmer);
            d.DrawEllipse(endGlow,null,new Point(1360,355),358,366);
            d.Pop();
        }
        d.Pop();
    }
}
