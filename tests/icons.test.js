const test=require("node:test"),assert=require("node:assert/strict");
const fs=require("node:fs"),path=require("node:path");
const manifest=require("../plugin/manifest.json");

test("native panel art exists for every Photoshop theme and display scale",()=>{
  assert.equal(manifest.id,"com.avkotds.crystalupscale");
  const panel=manifest.entrypoints.find(e=>e.type==="panel" && e.id==="crystal");
  assert.ok(panel);
  for(const theme of ["darkest","dark","light","lightest"]){
    const icons=panel.icons.filter(i=>i.theme.includes(theme));
    assert.equal(icons.length,1);
    const [{width,height,path:asset,scale}]=icons;
    assert.deepEqual([width,height,scale],[23,23,[1,1.25,1.5,2]]);
    const read=name=>fs.readFileSync(path.join(__dirname,"../plugin",name));
    for(const density of scale){
      const bytes=read(asset.replace(/\.png$/,"@"+density+"x.png"));
      const px=Math.round(density*width);
      assert.equal(bytes.subarray(0,8).toString("hex"),"89504e470d0a1a0a");
      assert.deepEqual([bytes.readUInt32BE(16),bytes.readUInt32BE(20),bytes[25]],[px,px,6]);
      if(density===1)assert.deepEqual(read(asset),bytes);
    }
  }
  assert.notEqual(panel.icons[0].path,panel.icons[1].path);
});
