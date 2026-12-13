# Run from any directory using Windows PowerShell. Source paintings are kept at their native resolution.
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Drawing
$source = Join-Path $PSScriptRoot 'paintings'
$output = Join-Path $PSScriptRoot '../../public/founding'
[void][IO.Directory]::CreateDirectory($output)
Add-Type -ReferencedAssemblies System.Drawing -TypeDefinition @'
using System;
using System.Drawing;
using System.Drawing.Imaging;
using System.Drawing.Drawing2D;
using System.IO;
public static class FoundingAtlas {
    public static void Pack(string source, string output, string name, int cols, int rows, int width, int height, bool people) {
        using (var src = new Bitmap(Path.Combine(source,name+".png")))
        using (var dest = new Bitmap(cols*width,rows*height))
        using (var g = Graphics.FromImage(dest)) {
            g.InterpolationMode = InterpolationMode.HighQualityBicubic;
            for(int y=0;y<rows;y++) for(int x=0;x<cols;x++) {
                var cell = Rectangle.FromLTRB(x*src.Width/cols,y*src.Height/rows,(x+1)*src.Width/cols,(y+1)*src.Height/rows);
                using(var frame = src.Clone(cell,PixelFormat.Format32bppArgb)) {
                    var rect = new Rectangle(0,0,frame.Width,frame.Height);
                    var bmp=frame.LockBits(rect,ImageLockMode.ReadWrite,PixelFormat.Format32bppArgb);
                    var bytes=new byte[bmp.Stride*bmp.Height];
                    System.Runtime.InteropServices.Marshal.Copy(bmp.Scan0,bytes,0,bytes.Length);
                    int xmin=frame.Width,xmax=0,ymin=frame.Height,ymax=0;
                    for(int j=0;j<frame.Height;j++) for(int i=0;i<frame.Width;i++){
                        int k=j*bmp.Stride+i*4+3;
                        int cutoff = people ? 170 : 38;
                        bytes[k]=(byte)Math.Max(0,Math.Min(255,(bytes[k]-cutoff)*255/(255-cutoff)));
                        if(bytes[k]>40){ xmin=Math.Min(xmin,i);xmax=Math.Max(xmax,i);ymin=Math.Min(ymin,j);ymax=Math.Max(ymax,j); }
                    }
                    System.Runtime.InteropServices.Marshal.Copy(bytes,0,bmp.Scan0,bytes.Length);
                    frame.UnlockBits(bmp);
                    var box=Rectangle.FromLTRB(xmin,ymin,xmax+1,ymax+1);
                    var scale=Math.Min((width-4.0f)/box.Width,(height-4.0f)/box.Height);
                    float w=box.Width*scale,h=box.Height*scale;
                    g.DrawImage(frame,new RectangleF(x*width+(width-w)/2,y*height+height-2-h,w,h),box,GraphicsUnit.Pixel);
                }
            }
            dest.Save(Path.Combine(output,name+".png"),ImageFormat.Png);
        }
    }
}
'@
[FoundingAtlas]::Pack($source,$output,'people',4,4,96,112,$true)
[FoundingAtlas]::Pack($source,$output,'neighbours',3,4,96,112,$true)
[FoundingAtlas]::Pack($source,$output,'structures',3,2,256,256,$false)
[FoundingAtlas]::Pack($source,$output,'woodland',2,2,256,256,$false)
$ground = [Drawing.Bitmap]::new((Join-Path $source 'clearing.png'))
try {
    for ($row=0;$row -lt 2;$row++) {
        for ($col=0;$col -lt 3;$col++) {
            $x=[int][Math]::Floor($col*$ground.Width/3); $y=[int][Math]::Floor($row*$ground.Height/2)
            $right=[int][Math]::Floor(($col+1)*$ground.Width/3); $bottom=[int][Math]::Floor(($row+1)*$ground.Height/2)
            # Real neighbouring pixels prevent bilinear filtering from sampling an empty tile edge.
            $x=[Math]::Max(0,$x-3); $y=[Math]::Max(0,$y-3)
            $right=[Math]::Min($ground.Width,$right+3); $bottom=[Math]::Min($ground.Height,$bottom+3)
            $tile=$ground.Clone([Drawing.Rectangle]::new($x,$y,$right-$x,$bottom-$y),$ground.PixelFormat)
            try { $tile.Save((Join-Path $output "ground-$col-$row.jpg"),[Drawing.Imaging.ImageFormat]::Jpeg) }
            finally { $tile.Dispose() }
        }
    }
} finally { $ground.Dispose() }
