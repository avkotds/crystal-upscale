const {deflateSync,crc32}=require("node:zlib");
const u32=n=>{const b=Buffer.alloc(4);b.writeUInt32BE(n);return b;};
function chunk(t,d){
 const b=Buffer.concat([Buffer.from(t),d]);
 return Buffer.concat([u32(d.length),b,u32(crc32(b))]);
}
function png(w,h,alpha=false){
 const b=Buffer.concat([Buffer.from("89504e470d0a1a0a","hex"),
  chunk("IHDR",Buffer.concat([u32(w),u32(h),Buffer.from([8,alpha?6:2,0,0,0])])),
  chunk("IDAT",deflateSync(Buffer.alloc(((alpha?4:3)*w+1)*h))),chunk("IEND",Buffer.alloc(0))]);
 return Uint8Array.from(b).buffer;
}
module.exports={png};
