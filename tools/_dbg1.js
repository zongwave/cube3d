'use strict';
var path=require('path');
var src=require('fs').readFileSync(path.join(__dirname,'gen_ll_tables.js'),'utf8');
var cut=src.indexOf("console.log('atoms: '");
var head=src.slice(0,cut);
head=head.replace("var fs = require('fs');","var fs = require('fs');");
var tail="\nmodule.exports={atoms:atoms,makeOriCube:makeOriCube,oriKey:oriKey,oriCubes:oriCubes,ORI_NODES:ORI_NODES,TABLES:TABLES,EP_GRIP:EP_GRIP};\n";
var code=head+tail;
var m={exports:{}};
new Function('require','module','exports','__dirname',code)(require,m,m.exports,__dirname);
var g=m.exports;
var start=g.makeOriCube('1111','0000');
start.applySequence(['R',"U",'R',"U",'R','U2',"R'"]);
console.log('after sune:', g.oriKey(start));
var cnt={};
for(var i=0;i<g.atoms.length;i++){
  var c=g.makeOriCube('1111','0000');
  c.applySequence(g.atoms[i]);
  var k=g.oriKey(c);
  cnt[k]=(cnt[k]||0)+1;
}
console.log('distinct patterns from solved:', Object.keys(cnt).length);
console.log(Object.keys(cnt).slice(0,40).join(' '));