'use strict'
const {test}=require('node:test'),assert=require('node:assert/strict')
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto')
const {createRequire}=require('node:module')
const main=path.resolve(__dirname,'../source/electron/main.js')
const code=fs.readFileSync(main,'utf8')
function run(name,body,text='',matches=[],send=async()=>({ok:true})){
 const start=code.indexOf("if (urlPath === '/__jasmine_internal/"+name+"') {")
 const end=code.indexOf("\n          if (urlPath ===",start+5)
 assert(start>0&&end>start)
 const req=createRequire(main)
 const local=k=>k==='pdf-parse'?{PDFParse:class{async getText(){return {text,total:3}}async destroy(){}}}:k==='./services/command-safety'?{isSensitiveOrSystemPath:()=>null}:req(k)
 const handler=new Function('urlPath','readPostJson','res','findPcFiles','mobileBridge','fs','require','app','crypto','path',code.slice(start,end))
 return new Promise(resolve=>handler('/__jasmine_internal/'+name,async()=>body,{writeHead(){},end:r=>resolve(JSON.parse(r))},async()=>matches,{sendFileToMobile:send},
 {existsSync:()=>true,statSync:()=>({size:100}),readFileSync:()=>Buffer.from(text)},local,{getPath:()=>''},crypto,path))
}
test('read all PDF segments including boundary emoji and final line',async()=>{
 const text='a'.repeat(47999)+'😀'+'मध्य भाग '.repeat(9000)+'last'
 let all='',offset=0,documentId
 for(let n=0;n<6;n++){
  const r=await run('read-pdf',{filePath:'sample.pdf',offset,documentId},text)
  assert(r.ok)
  assert.equal(r.offset,offset)
  assert(!/[\uD800-\uDBFF]$/.test(r.text))
  all+=r.text
  if(!r.truncated)break
  assert(r.nextOffset>offset)
  offset=r.nextOffset;documentId=r.documentId
 }
 assert.equal(all.length,text.length)
 assert(all===text)
})
test('changed PDF cannot be continued using an earlier offset',async()=>{
 const r=await run('read-pdf',{filePath:'sample.pdf',offset:3,documentId:'old'},'different')
 assert.equal(r.ok,false)
})
test('multiple possible mobile files require a choice before sending',async()=>{
 let sent=0
 const r=await run('mobile-send-file',{query:'sales'},'',[{path:'sales1.pdf'},{path:'sales2.pdf'}],async()=>{sent++;return {ok:true}})
 assert.equal(sent,0);assert.equal(r.ok,false)
})
test('a single matching mobile file uses the selected path',async()=>{
 const r=await run('mobile-send-file',{query:'sales'},'',[{path:'one.pdf'}],async file=>({ok:true,file}))
 assert.equal(r.file,'one.pdf')
})
