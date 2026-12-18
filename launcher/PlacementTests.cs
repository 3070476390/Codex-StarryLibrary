using System;
using System.Collections.Generic;

internal static class PlacementTests
{
    static void Expect(List<DisplayArea> screens,SavedWindow window,Pixels expected,bool maximized=false)
    {
        bool edge;
        Pixels actual=DisplayArea.Predict(screens,window,out edge);
        if(!expected.Equals(actual) || edge!=maximized)
            throw new Exception("Expected "+expected+", got "+actual);
    }
    public static void Main()
    {
        var screens=new List<DisplayArea>{
            new DisplayArea(new Pixels(0,0,3840,2160),new Pixels(0,0,3840,2088),1.5,true),
            new DisplayArea(new Pixels(3840,0,1920,1080),new Pixels(3840,0,1920,1040),1,false),
            new DisplayArea(new Pixels(-2560,0,2560,1440),new Pixels(-2560,0,2560,1390),1.25,false)
        };
        DisplayArea.Connect(screens);
        var saved=new SavedWindow{x=349,y=73,width=1895,height=1232};
        Expect(screens,saved,new Pixels(524,110,2842,1848));
        saved.isMaximized=true;
        Expect(screens,saved,new Pixels(0,0,3840,2088),true);
        saved.isFullScreen=true;
        Expect(screens,saved,new Pixels(0,0,3840,2160),true);
        saved=new SavedWindow{x=2660,y=50,width=1450,height=810};
        Expect(screens,saved,new Pixels(3940,50,1450,810));
        saved.x=-2000;saved.y=80;saved.width=1200;saved.height=800;
        Expect(screens,saved,new Pixels(-2500,100,1500,1000));
        saved.isMaximized=true;
        Expect(screens,saved,new Pixels(-2560,0,2560,1390),true);
        saved.isMaximized=false;saved.x=-5000;
        Expect(screens,saved,new Pixels(1020,444,1800,1200));
        Expect(screens,null,new Pixels(960,399,1920,1290));
        Expect(screens,new SavedWindow{width=-1,height=250},new Pixels(960,399,1920,1290));
        Console.WriteLine("9 placement tests passed");
        SavedWindow local=SavedWindow.Read();
        if(local!=null) Console.WriteLine("Local restored bounds: {0},{1} {2}x{3} maximized={4}",local.x,local.y,local.width,local.height,local.isMaximized);
    }
}
