"use strict";
// Byte-only SHA-256 (FIPS 180-4). Inputs are capped at 4 MiB by the updater.
// Photoshop UXP on Windows has no crypto.subtle or Node crypto module.
const K=[
  0x428a2f98,0x71374491,0xb5c0fbcf,0xe9b5dba5,0x3956c25b,0x59f111f1,0x923f82a4,0xab1c5ed5,
  0xd807aa98,0x12835b01,0x243185be,0x550c7dc3,0x72be5d74,0x80deb1fe,0x9bdc06a7,0xc19bf174,
  0xe49b69c1,0xefbe4786,0x0fc19dc6,0x240ca1cc,0x2de92c6f,0x4a7484aa,0x5cb0a9dc,0x76f988da,
  0x983e5152,0xa831c66d,0xb00327c8,0xbf597fc7,0xc6e00bf3,0xd5a79147,0x06ca6351,0x14292967,
  0x27b70a85,0x2e1b2138,0x4d2c6dfc,0x53380d13,0x650a7354,0x766a0abb,0x81c2c92e,0x92722c85,
  0xa2bfe8a1,0xa81a664b,0xc24b8b70,0xc76c51a3,0xd192e819,0xd6990624,0xf40e3585,0x106aa070,
  0x19a4c116,0x1e376c08,0x2748774c,0x34b0bcb5,0x391c0cb3,0x4ed8aa4a,0x5b9cca4f,0x682e6ff3,
  0x748f82ee,0x78a5636f,0x84c87814,0x8cc70208,0x90befffa,0xa4506ceb,0xbef9a3f7,0xc67178f2
];
const rot=(n,s)=>(n>>>s)|(n<<(32-s));
function sha256(input){
  const size=input.byteLength;
  if(!Number.isInteger(size)||size<0||size>4194304)throw Error("Invalid hash input.");
  const bytes=new Uint8Array(Math.ceil((size+9)/64)*64);
  bytes.set(new Uint8Array(input)); bytes[size]=128;
  const v=new DataView(bytes.buffer);
  v.setUint32(bytes.length-4,size*8,false);
  const h=new Uint32Array([0x6a09e667,0xbb67ae85,0x3c6ef372,0xa54ff53a,0x510e527f,0x9b05688c,0x1f83d9ab,0x5be0cd19]);
  const w=new Uint32Array(64);
  for(let i=0;i<bytes.length;i+=64){
    for(let j=0;j<16;j++)w[j]=v.getUint32(i+4*j,false);
    for(let j=16;j<64;j++){
      const x=w[j-15],y=w[j-2];
      w[j]=(rot(x,7)^rot(x,18)^(x>>>3))+w[j-16]+(rot(y,17)^rot(y,19)^(y>>>10))+w[j-7];
    }
    let [a,b,c,d,e,f,g,t]=h;
    for(let j=0;j<64;j++){
      const p=t+(rot(e,6)^rot(e,11)^rot(e,25))+((e&f)^(~e&g))+K[j]+w[j];
      const q=(rot(a,2)^rot(a,13)^rot(a,22))+((a&b)^(a&c)^(b&c));
      t=g;g=f;f=e;e=(d+p)|0;d=c;c=b;b=a;a=(p+q)|0;
    }
    h[0]+=a;h[1]+=b;h[2]+=c;h[3]+=d;h[4]+=e;h[5]+=f;h[6]+=g;h[7]+=t;
  }
  return Array.from(h,n=>n.toString(16).padStart(8,"0")).join("");
}
// RFC 8017 RSASSA-PKCS1-v1_5, public verification only. The release key
// uses 3072 bits and e=65537. Compare the entire canonical encoded message.
function verifySignature(bytes,signature,modulus){
  if(signature.byteLength!==384||!/^[8-9a-f][a-f0-9]{767}$/.test(modulus))return false;
  const n=BigInt("0x"+modulus);
  const s=BigInt("0x"+Array.from(new Uint8Array(signature),b=>b.toString(16).padStart(2,"0")).join(""));
  if(s>=n)return false;
  let m=s;
  for(let i=0;i<16;i++)m=(m*m)%n;
  const decoded=((m*s)%n).toString(16).padStart(768,"0");
  const digestInfo="3031300d060960864801650304020105000420"+sha256(bytes);
  return decoded==="0001"+"ff".repeat(384-3-digestInfo.length/2)+"00"+digestInfo;
}
module.exports={sha256,verifySignature};
