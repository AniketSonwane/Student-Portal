const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname,'..');
const mirror = path.join(root,'github_repo');
if (fs.existsSync(mirror)) {
  const source = path.join(root,'src');
  const target = path.join(mirror,'src');
  if ([mirror, target].some(p => fs.existsSync(p) && fs.lstatSync(p).isSymbolicLink())) {
    throw Error('Cannot synchronize a linked mirror');
  }
  for (const item of fs.readdirSync(source,{recursive:true})) {
    const from = path.join(source,item), to = path.join(target,item);
    if (fs.existsSync(to) && fs.lstatSync(to).isSymbolicLink()) throw Error('Linked mirror entry');
    if (fs.lstatSync(from).isDirectory()) { fs.mkdirSync(to,{recursive:true}); continue; }
    if (!fs.lstatSync(from).isFile()) continue;
    if (!fs.existsSync(to) || !fs.readFileSync(from).equals(fs.readFileSync(to))) {
      fs.mkdirSync(path.dirname(to),{recursive:true});
      fs.copyFileSync(from,to);
    }
  }
}