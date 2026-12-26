// Screen-space composition. All colors, including the 4K illustration, are
// stored in the original display color space. Ink and lettering are premultiplied.
Texture2D painting : register(t0);
Texture2D ink : register(t1);
Texture2D field : register(t2);
Texture2D lettering : register(t3);
SamplerState linearClamp : register(s0);
cbuffer Frame : register(b0) {
    float4 scene, title, bounds, clockData;
    float4 stars[31];
    float4 wave; // moving book gem in physical pixels, horizontal and vertical radii
};
static const float3 night=float3(10,6,30)/255;
float4 Triangle(uint id : SV_VertexID) : SV_Position {
    return float4(id==1?3:-1,id==2?-3:1,0,1);
}
float3 blend(float3 dst,float4 layer,float fade) {
    return dst*(1-layer.a*fade)+layer.rgb*fade;
}
float3 star(float3 color,float2 pos,float4 spark,float opacity,float scale) {
    float2 v=abs(pos-spark.xy)/spark.z;
    float glow=saturate(1-length(v)/2.6)*.79;
    v.y/=1.12;
    float shape=saturate(.5+(1-max(v.x,v.y)-min(v.x,v.y)*3.7)*spark.z*scale*.62);
    return lerp(lerp(color,float3(.68,.47,1),glow*opacity*spark.w),1,shape*opacity*spark.w);
}
float3 reveal(float3 color,float2 p,float t) {
    float distanceToLight=length((p/float2(960,540)-float2(.71,.37))/float2(.49,.80));
    float3 dark=lerp(float3(26,29,66)/255,night,saturate(distanceToLight));
    float cover=(.985-.16*smoothstep(.16,2.1,t))*(1-smoothstep(2.26,3.42,t));
    color=lerp(color,dark,cover);
    if(p.x>=380) {
        float2 uv=(p-float2(380,0))/float2(580,540);
        float4 mask=field.SampleLevel(linearClamp,uv,0);
        color=lerp(color,dark,mask.b*(1-smoothstep(2.13,2.96,t)));
        float grid=smoothstep(1.18,2,t)*(1-smoothstep(2.25,2.94,t));
        float sweep=saturate(p.y-(1-smoothstep(1.17,2.05,t))*540+.5);
        color=lerp(color,float3(109,184,255)/255,mask.b*mask.a*grid*sweep*.267);
        float4 pen=ink.SampleLevel(linearClamp,uv,0);
        // Nearest arrival time prevents blending two unrelated times at a crossing.
        float age=t-field.Load(int3(min(int2(uv*float2(2320,2160)),int2(2319,2159)),0)).r*2.25;
        float fade=1-smoothstep(2.26,3.26,t);
        float shown=smoothstep(-.009,.009,age);
        color=blend(color,pen,shown*fade);
        if(t<2.25 && mask.g>0) {
            float light=exp(-age*age*1479)*mask.g;
            float nib=exp(-age*age*5917)*smoothstep(.76,.9,mask.g);
            float tail=pen.a*shown*saturate(1-age*7)*smoothstep(.02,.42,mask.g);
            color=lerp(color,float3(.65,.91,1),saturate(light*.80+tail*.68));
            color=lerp(color,1,nib);
        }
        float glow=.38*exp(-pow(abs((t-2.76)/.31),2));
        float r=length((p-float2(680,177.5))/float2(179,183));
        color=lerp(color,lerp(float3(176,142,255),float3(115,108,250),saturate(r))/255,
                   glow*.55*saturate(1-r));
    }
    return color;
}
float3 heading(float3 color,float2 q,float t) {
    if(q.x<0 || q.x>=420) return color;
    if(q.y>80 && q.y<330) {
        float4 glyph=lettering.SampleLevel(linearClamp,(q-float2(0,80))/420,0);
        color=blend(color,glyph,.74*smoothstep(.1,.83,t)+.26*smoothstep(2.56,3.48,t));
    }
    return color;
}
float3 status(float3 color,float2 q,float t) {
    if(q.x<0 || q.x>=420 || q.y<395 || q.y>462) return color;
    float alpha=smoothstep(.03,.53,t);
    float endX=clockData.w;
    float px=scene.z*title.z;
    if(q.x>=77 && q.x<343) {
        float dy=abs(q.y-417);
        color=lerp(color,float3(.84,.78,.96),saturate(.5+(.5-dy)*px)*.4*alpha);
        if(q.x<endX) color=lerp(color,lerp(float3(.53,.37,.80),1,(q.x-77)/max(1,endX-77)),
                                     saturate(.5+(1-dy)*px)*alpha);
    }
    float diamond=abs(abs(q.x-210)-142)+abs(q.y-417);
    color=lerp(color,float3(.89,.84,.99),saturate(.5+max(.5-abs(diamond-4),1.3-diamond)*px)*alpha);
    color=star(color,q,float4(endX,417,7+sin(4*t),1),alpha,px);
    if(q.y>=430 && q.y<458) {
        float2 uv=float2(q.x,q.y-449+350+27*clockData.z-80)/420;
        color=blend(color,lettering.SampleLevel(linearClamp,uv,0),alpha);
    }
    return color;
}
float bell(float x) { return exp2(-x*x); }
float3 water(float3 color,float2 fromCenter,float d,float phase,float spread) {
    // The first glint is local to the diamond. Only the moving edge refracts
    // the painting. The newly exposed workspace is untouched.
    float2 a=abs(fromCenter);
    float hit=bell(phase/.071);
    float flare=bell(length(a)/27)*.6+bell(a.y/1.6)*bell(a.x/71)*.83+bell(a.x/1.3)*bell(a.y/38)*.56;
    color+=float3(.64,.78,1)*flare*hit;
    if(wave.z==0 || d>110) return color;
    float strength=1-smoothstep(.76,1,phase);
    float arc=dot(fromCenter/max(length(fromCenter),.001),float2(.51,-.86));
    float sheen=.65+.35*arc*arc;
    float3 pearl=lerp(float3(.74,.53,1),float3(.47,.86,1),.5+.5*arc);
    float x=d/spread;
    float reflection=bell((x-2.5)/1.15)+.38*bell((x-16)/.97)+.14*bell((x-35)/.8);
    float caustic=.51*bell(x/7)+.23*bell((x-15)/4)+.10*bell((x-35)/5);
    float shadow=.32*bell((x-9)/4)+.16*bell((x-25)/6);
    color*=1-strength*shadow;
    color=lerp(color,pearl,strength*sheen*(caustic+.20*bell(x/33)));
    color+=strength*sheen*(reflection*float3(.70,.79,.98)+.28*bell(x/2));
    return color;
}
float4 Library(float4 screen : SV_Position) : SV_Target {
    float t=clockData.x;
    float2 p=(screen.xy-scene.xy)/scene.z;
    float2 radial=(screen.xy-wave.xy)/scene.z;
    float d=0,spread=1;
    if(wave.z>0) {
        float2 scaled=radial*float2(1,wave.z/wave.w);
        d=length(scaled)-wave.z/scene.z;
        spread=.45+.72*smoothstep(0,.46,scene.w);
        if(abs(d)<100) {
            float x=d/spread;
            float bend=sin(.37*x-.7)*bell(x/28)*(1-smoothstep(.76,1,scene.w));
            p+=radial/max(length(radial),.001)*(3.4*spread*bend);
        }
    }
    float3 color=night;
    if(all(p>=0) && all(p<float2(960,540))) {
        if(scene.z==4 && wave.z==0) color=painting.Load(int3(int2(screen.xy-scene.xy),0)).rgb;
        else color=painting.SampleLevel(linearClamp,p/float2(960,540),0).rgb;
        if(t<3.42) color=reveal(color,p,t);
        if(bounds.x<0) color=lerp(night,color,saturate(p.x/186));
        if(bounds.y<0) color=lerp(night,color,saturate(p.y/22));
        if(bounds.w>540) color=lerp(night,color,saturate((541-p.y)/86));
    }
    if(title.w>=0) {
        color=lerp(color,night,saturate((p.y-title.w+83)/84));
    } else {
        float edge=min(410,title.x+437*title.z);
        float f=saturate((p.x-bounds.x)/(edge-bounds.x));
        float shade=f<.67?lerp(.53,.35,f/.67):.35*(1-f)/.33;
        color=lerp(color,float3(10,6,31)/255,shade);
    }
    if(p.x<=387 || p.y<0 || p.y>=540) {
        float2 cell=floor(p/25);
        float3 hash=frac(float3(cell.xyx)*float3(.1031,.1030,.0973));
        hash+=dot(hash,hash.yzx+33.33);
        float3 r=frac((hash.xxy+hash.yzz)*hash.zyx);
        float d=length(frac(p/25)*25-(1+23*r.xy));
        color=lerp(color,float3(.87,.81,1),step(.75,r.z)*.45*saturate(.5+(.15+2*(r.z-.75)-d)*scene.z));
    }
    float2 q=(p-title.xy)/title.z;
    color=heading(color,q,t);
    float lit=smoothstep(.23,.86,t);
    if(all(abs(p-stars[0].xy)<18)) color=star(color,p,stars[0],lit,scene.z);
    if(p.x>=410 && p.x<=543 && p.y>=155 && p.y<=293) {
        [loop] for(int i=1;i<=16;i++) color=star(color,p,stars[i],lit,scene.z);
    }
    if(clockData.y>=0 && clockData.y<1 && all(p>=min(stars[17].xy,stars[30].xy)-28) &&
                                  all(p<=max(stars[17].xy,stars[30].xy)+28)) {
        [loop] for(int j=30;j>=17;j--) color=star(color,p,stars[j],lit,scene.z);
    }
    color=status(color,q,t);
    if(scene.w>-.15) color=water(color,radial,d,scene.w,spread);
    // Live presentation uses the native window cutout. Export the same
    // silhouette in alpha for offline validation, with a one-pixel AA edge.
    return float4(color,wave.z>0?saturate(.5+d*scene.z):1);
}
