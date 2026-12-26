import struct, zlib, os
# Generate simple indigo icon PNGs + ICO without external deps
def png(size):
    raw=b""
    for y in range(size):
        raw+=b"\x00"
        for x in range(size):
            cx,cy=size/2,size/2
            d=((x-cx)**2+(y-cy)**2)**0.5
            if d<size*0.16: r,g,b=255,255,255
            elif d<size*0.38: r,g,b=99,102,241
            else: r,g,b=49,46,129
            raw+=bytes([r,g,b,255])
    def chunk(t,data):
        c=struct.pack(">I",len(data))+t+data
        return c+struct.pack(">I",zlib.crc32(t+data)&0xffffffff)
    ihdr=struct.pack(">IIBBBBB",size,size,8,6,0,0,0)
    return b"\x89PNG\r\n\x1a\n"+chunk(b"IHDR",ihdr)+chunk(b"IDAT",zlib.compress(raw))+chunk(b"IEND",b"")
os.makedirs("src-tauri/icons",exist_ok=True)
for name,size in [("32x32.png",32),("128x128.png",128),("128x128@2x.png",256),("icon.png",512)]:
    open(f"src-tauri/icons/{name}","wb").write(png(size))
# ICO wrapping 256 png
data=png(256)
ico=struct.pack("<HHH",0,1,1)+struct.pack("<BBBBHHII",0,0,0,0,1,32,len(data),6+16)+data
open("src-tauri/icons/icon.ico","wb").write(ico)
print("icons generated")
