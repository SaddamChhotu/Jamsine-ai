'use strict'
// Local test copy only. Never invoke the installer, release feed, or installed copy.
const fs=require('node:fs'), path=require('node:path'), crypto=require('node:crypto')
const {execFileSync}=require('node:child_process')
const root=path.resolve(__dirname,'..'),src=path.join(root,'source')
const bundle=path.join(__dirname,'bundle-320')
const exe=path.join(root,'Jasmine AI.exe'),asar=path.join(root,'resources','app.asar')
const expectedExe='fa06148e98a6e51c07966596fc3785e102f6957575c2afe39d12887473c65f32'
const expectedApp='50176c4aa4a8b691423e92094ba40fc6cc1d2243c68dacdcc6dd8bcae1ada792'
const sha=b=>crypto.createHash('sha256').update(b).digest('hex')
const digest=f=>sha(fs.readFileSync(f))
const check=(ok,msg)=>{if(!ok)throw Error(msg)}
const ps=path.join(process.env.SystemRoot,'System32','WindowsPowerShell','v1.0','powershell.exe')
function shell(script){
 return execFileSync(ps,['-NoProfile','-NonInteractive','-Command',"$ErrorActionPreference='Stop';"+script],
 {cwd:root,encoding:'utf8',windowsHide:true,env:{...process.env,JASMINE_TEST_ROOT:root,JASMINE_NODE:process.execPath}}).trim()
}
function idle(){
 const ok=shell("$p=Join-Path $env:JASMINE_TEST_ROOT 'Jasmine AI.exe';foreach($proc in [Diagnostics.Process]::GetProcessesByName('Jasmine AI')){if(!$proc.Path -or $proc.Path -eq $p){'busy';exit}};'idle'")
 check(ok==='idle','Quit the project Jasmine AI from the tray, then try again.')
}
function inspect(file){
 const buf=fs.readFileSync(file),start=8+buf.readUInt32LE(4)
 const header=JSON.parse(buf.subarray(16,16+buf.readUInt32LE(12)))
 const hashes=new Map()
 function walk(node,prefix=''){
  for(const [k,v] of Object.entries(node.files)){
   check(k!=='.'&&k!=='..'&&!/[\\/:]/.test(k),'Invalid archive entry')
   const key=prefix+k
   if(v.files){walk(v,key+'/');continue}
   const i=start+Number(v.offset)
   const bytes=v.unpacked?fs.readFileSync(path.join(asar+'.unpacked',key)):buf.subarray(i,i+v.size)
   check(bytes.length===v.size&&sha(bytes)===v.integrity.hash,'Bad file: '+key)
   hashes.set(key,v.integrity.hash)
  }
 }
 walk(header)
 return {hashes,digest:sha(buf)}
}
function sourceMatches(index){
 let count=0
 function visit(dir,prefix){
  for(const item of fs.readdirSync(dir,{withFileTypes:true})){
   const key=prefix+item.name,file=path.join(dir,item.name)
   if(key==='node_modules')continue
   if(item.isDirectory()){if(!visit(file,key+'/'))return false}
   else if(!item.isFile()||index.get(key)!==digest(file))return false
   else count++
  }
  return true
 }
 return visit(src,'')&&count===[...index.keys()].filter(k=>!k.startsWith('node_modules/')).length
}
function main(){
 const pkg=JSON.parse(fs.readFileSync(path.join(src,'package.json')))
 check(pkg.name==='jasmine_ai'&&pkg.version==='3.20.0','Source version differs. Use the matching desktop runtime first.')
 const releaseExe=path.join(bundle,'Jasmine AI.exe')
 check(digest(releaseExe)===expectedExe,'Unexpected Windows runtime')
 const currentExe=digest(exe)
 check([expectedExe,'d26003ffe3ca6e0d8a910b790a4cb170cfee007b83640075d563f4a5dec48c3d'].includes(currentExe),'Unexpected project EXE')
 let archive=path.join(bundle,'app.asar'),info=inspect(archive)
 check(info.digest===expectedApp,'Release checksum mismatch')
 // Reuse the verified current archive when already up to date. Preserve its setup hash.
 if(currentExe===expectedExe && !process.argv.includes('--pack')){
  const current=inspect(asar)
  if(sourceMatches(current.hashes)){info=current;archive=asar;console.log('Source and project app already match.')}
 }
 const temp=fs.mkdtempSync(path.join(root,'installer','shortcut-stage-'))
 try{
  if(process.argv.includes('--pack')||!sourceMatches(info.hashes)){
   console.log('Repacking local source offline...')
   archive=path.join(temp,'app.asar')
   const cli=path.join(require('node:os').homedir(),'AppData','Local','npm-cache','_npx')
   const tool=fs.readdirSync(cli).map(id=>path.join(cli,id,'node_modules','@electron','asar')).find(p=>
    fs.existsSync(path.join(p,'bin','asar.mjs'))&&JSON.parse(fs.readFileSync(path.join(p,'package.json'))).version==='4.3.4')
   check(tool,'Offline ASAR 4.3.4 is unavailable. Existing test copy unchanged.')
   execFileSync(process.execPath,[path.join(tool,'bin','asar.mjs'),'pack',src,archive,'--unpack','*.node'],{windowsHide:true,stdio:'inherit'})
   info=inspect(archive)
   check(sourceMatches(info.hashes),'Staged archive does not match local source')
  }
  const prev=digest(asar)
  if(prev!==info.digest||currentExe!==expectedExe){
   idle()
   const backup=path.join(root,'Previous-Updates','Shortcut-before-320')
   if(prev!=='eec34e47003af0f324e4386a73c6594f66ae5562948043db61cbafd262828fde'){
    const old=fs.readFileSync(asar),h=JSON.parse(old.subarray(16,16+old.readUInt32LE(12)))
    const pkgEntry=h.files['package.json'],i=8+old.readUInt32LE(4)+Number(pkgEntry.offset)
    const current=JSON.parse(old.subarray(i,i+pkgEntry.size))
    check(current.name===pkg.name&&(current.version===pkg.version||current.version==='3.19.0'||current.version==='3.18.0'||current.version==='3.17.0'||current.version==='3.16.0'||current.version==='3.15.0'||current.version==='3.14.0'||current.version==='3.13.0'||current.version==='3.12.0'||current.version==='3.11.0'||current.version==='3.10.0'||current.version==='3.9.0'||current.version==='3.8.0'||current.version==='3.7.0'||current.version==='3.6.0'||current.version==='3.5.0'||current.version==='3.4.0'||current.version==='3.3.0'||current.version==='3.2.0'),'Refusing to replace an unrelated or newer copy')
   }
   const files=[[releaseExe,exe,expectedExe,currentExe],[archive,asar,info.digest,prev]].filter(x=>x[2]!==x[3])
   const staged=[]
   for(const [from,to,after,before] of files){
    const replacement=path.join(temp,path.basename(to))
    if(from!==replacement)fs.copyFileSync(from,replacement)
    check(digest(replacement)===after,'Staging failed')
    let saved=path.join(backup,path.relative(root,to))
    if(!fs.existsSync(saved)||digest(saved)!==before){
     saved=path.join(root,'Previous-Updates','Shortcut-builds',before,path.basename(to))
     fs.mkdirSync(path.dirname(saved),{recursive:true})
     if(!fs.existsSync(saved))fs.copyFileSync(to,saved,fs.constants.COPYFILE_EXCL)
     check(digest(saved)===before,'Backup failed')
    }
    staged.push({to,replacement,saved,after,before})
   }
   idle()
   const changed=[]
   try{
    for(const f of staged){
     check(digest(f.to)===f.before,'Files changed during rebuild')
     fs.renameSync(f.replacement,f.to);changed.push(f)
     check(digest(f.to)===f.after,'Write verification failed')
    }
   }catch(error){
    for(const f of changed.reverse()){
     fs.copyFileSync(f.saved,f.replacement)
     fs.renameSync(f.replacement,f.to)
     check(digest(f.to)===f.before,'Recovery needed. Use '+f.saved)
    }
    throw error
   }
  }
  check(digest(asar)===info.digest&&digest(exe)===expectedExe,'Final hash verification failed')
  if(!process.argv.includes('--check-files-only')){
   execFileSync(process.execPath,[path.join(__dirname,'start-project.cjs'),'--check'],{stdio:'inherit',windowsHide:true})
   const result=shell("$r=$env:JASMINE_TEST_ROOT;$w=New-Object -ComObject WScript.Shell;$f=Join-Path $r 'Open Jasmine AI - Project Test.lnk';$s=$w.CreateShortcut($f);$s.TargetPath=$env:JASMINE_NODE;$arg=[string][char]34+(Join-Path $r 'installer/start-project.cjs')+[char]34;$s.Arguments=$arg;$s.WorkingDirectory=$r;$s.WindowStyle=7;$s.IconLocation=(Join-Path $r 'resources\\public\\jasmine.ico')+',0';$s.Description='Jasmine AI 3.20.0 - Project test with version check';$s.Save();$v=$w.CreateShortcut($f);if($v.TargetPath -eq $env:JASMINE_NODE -and $v.WorkingDirectory -eq $r -and $v.Arguments -eq $arg){'ok'}")
   check(result==='ok','Shortcut verification failed')
  }
  console.log('Project build: '+info.digest.slice(0,8)+' | Desktop shortcut and installed app stay unchanged.')
  console.log('Verified Jasmine AI 3.20.0 - '+info.hashes.size+' entries. Open the Jasmine AI shortcut in the project folder.')
 }finally{fs.rmSync(temp,{recursive:true,force:true,maxRetries:3})}
}
try{main()}catch(e){console.error(e.message);process.exitCode=1}
