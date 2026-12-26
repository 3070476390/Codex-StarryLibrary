using System;

// One outline shared by the window cutout, the fragment shader and WPF.
// Work in integral physical pixels to keep the crest on the edge at any DPI.
internal struct Ripple
{
    public int X,Y,Radius,Vertical;
    public double Phase;
    public bool Open {get{return Radius>0;}}

    public static Ripple At(float[] a,int width,int height,double? flight)
    {
        double phase=flight.HasValue?(flight.Value-1)*HandoffPolicy.Flight/HandoffPolicy.WaveDuration:-1;
        var wave=new Ripple{Phase=Math.Max(-1,Math.Min(1,phase))};
        if(phase<-.15) return wave;
        // The splash uses the cropped 960 x 540 scene, NOT the title transform.
        int x=(int)Math.Round(a[0]+a[2]*SceneFrame.JewelX);
        int y=(int)Math.Round(a[1]+a[2]*SceneFrame.JewelY);
        wave.X=x;wave.Y=y;
        if(phase<0) return wave;

        // Match embedded/winter-wallpaper.js, including the right edge clamp.
        // Work in physical pixels throughout so DPI cancels out. The winter
        // book pivots at (2917,1438) on the 3840 x 2160 plate.
        double scale=height/2160.0;
        double anchor=Math.Max(.54,Math.Min(.873,1-368*scale/width));
        double left=Math.Max(width-3840*scale,width*anchor-2882*scale);
        int targetX=(int)Math.Round(left+2917*scale),targetY=(int)Math.Round(1438*scale);
        double dx=targetX-x,dy=targetY-y,shift=Math.Sqrt(dx*dx+dy*dy);
        double farX=Math.Max(targetX,width-targetX),farY=Math.Max(targetY,height-targetY);
        double reach=Math.Sqrt(farX*farX+farY*farY)+3;

        // Settle on the winter gem while the crest is still visible. Include
        // the distance travelled in the radius so the trailing edge keeps
        // opening even on tall displays. Only the initial bloom is oval.
        double p=wave.Phase,travel=p*(.36+p*(2.28-1.64*p));
        double k=Math.Min(1,travel/.62),drift=k*k*(3-2*k);
        wave.X=x+(int)Math.Round(dx*drift);
        wave.Y=y+(int)Math.Round(dy*drift);
        double start=Math.Max(1,3*a[2]),u=Math.Min(1,p/.36);
        double bloom=start+(reach-start-shift)*travel;
        wave.Radius=(int)Math.Round(bloom+shift*drift);
        wave.Vertical=Math.Max(1,(int)Math.Round(bloom*(.57+.43*u*u*(3-2*u))+shift*drift));
        return wave;
    }
}

// Physical pixels -> original 960 x 540 composition. The title is positioned
// separately, so that narrow windows retain the portrait above the caption.
internal static class SceneFrame
{
    internal const double JewelX=543,JewelY=330;
    static void Put(float[] a,int index,double x,double y,double z,double w)
    {
        int i=index*4;
        a[i]=(float)x;a[i+1]=(float)y;a[i+2]=(float)z;a[i+3]=(float)w;
    }
    public static void Layout(float[] a,int w,int h)
    {
        double ratio=w/(double)h;
        bool stacked=ratio<1.08;
        double design=stacked?600:Math.Max(747,Math.Min(960,540*ratio));
        double scale=Math.Min(Math.Min(w/design,h/480.0),4);
        double width=w/scale,height=h/scale;
        double left=stacked?960-width:(width>=960?960-width:(960-width)*.59);
        double top=height<=540?(540-height)*.12:(stacked?Math.Min(0,(1250-height)*.5):Math.Max(-86,(540-height)*.18));
        Put(a,0,Math.Round(-left*scale),Math.Round(-top*scale),scale,0);
        Put(a,2,left,top,left+width,top+height);
        if(stacked) {
            double room=Math.Min(height,1250);
            double titleTop=top+(height-room)/2+Math.Min(555,373+Math.Max(0,room-620)*.39);
            double s=Math.Min(1.39,(top+height-titleTop-22)/345);
            Put(a,1,660-210*s,titleTop-115*s,s,Math.Min(540,titleTop+18));
        } else {
            double s=Math.Min(1.06,width/960);
            double center=left+(left<0?.51*(375-left):width*.205);
            Put(a,1,center-210*s,top+height*.50-269*s,s,-1);
        }
    }
    public static void Animate(float[] a,double t,double completion,bool retry,double? flight)
    {
        double portion=.02+.87*(1-Math.Exp(-t*.43));
        double q=flight??((t-2.59)/1.63);
        int caption=completion>.65?4:retry?3:t<2.22?0:t<3.38?1:flight.HasValue && q<0?5:2;
        Put(a,3,t,q,caption,77+266*(portion+(1-portion)*completion));
        Put(a,4,JewelX,JewelY,5+Math.Cos(3*t),.84);
        for(int i=0;i<16;i++) {
            double f=(i*.693+t/(3+i%3))%1;
            Put(a,5+i,468-44+(i*31)%105+Math.Sin(i+t)*6,283-f*117,1.1+.5*(i%3),Math.Sin(f*Math.PI)*.79);
        }
        if(q<0 || q>=1) return;
        double x=a[4]+210*a[6],y=a[5]+143*a[6];
        double cx=a[7]>=0?x-120:x+251,cy=a[7]>=0?y+26:y-60;
        double progress=q*q*(3-2*q);
        for(int i=0;i<14;i++) {
            double step=Math.Max(0,progress-i*.013);
            double u=flight.HasValue?1-step:step,v=1-u;
            Put(a,21+i,v*v*v*JewelX+3*v*v*u*(JewelX-85)+3*v*u*u*cx+u*u*u*x,
                       v*v*v*JewelY+3*v*v*u*(JewelY-29)+3*v*u*u*cy+u*u*u*y,
                       i==0?6:1.45,(1-i/14.0)*(flight.HasValue?1:Math.Min(1,(1-q)*7)));
        }
    }
}
