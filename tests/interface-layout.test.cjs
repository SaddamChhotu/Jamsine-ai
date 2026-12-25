'use strict';
const {test} = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const path = require('node:path');
const fs = require('node:fs');
const win = {};
win.window = win;
vm.runInNewContext(fs.readFileSync(path.join(__dirname,'../source/dist/chat-workspace.js'),'utf8'),win);
const ui = win.JasmineChatWorkspace;
const step = content => ({type:'response',content});

test('UI-01 visible responses drive actions and export without mutating history', () => {
  const msg = {role:'assistant',text:'old summary',content:'other',steps:[
    {type:'action',content:'internal'},step('एक'),step('दो'),{...step('secret'),isHidden:true}]};
  const saved = JSON.stringify(msg);
  assert.equal(ui.getMessageText(msg),'एक\n\nदो');
  const md = ui.formatChatMarkdown([msg,{...msg,isHidden:true},{role:'assistant',isStreaming:true,text:'busy'}]);
  assert.doesNotMatch(md,/secret|internal|summary|other|busy/);
  assert.equal(md.split('एक').length,2);
  assert.equal(JSON.stringify(msg),saved);
  assert.equal(ui.getMessageText({...msg,role:'user'}),'old summary');
  assert.equal(ui.getMessageText({role:'assistant',isHidden:true,text:'private'}),'');
  assert.equal(ui.getMessageText({role:'assistant',steps:[{type:'action',content:'info'}],text:'fallback'}),'fallback');
});

test('UI-01 format only clear multi-section answers and retain numbers and literal code', () => {
  const raw = 'रिपोर्ट 1. **Tools**: - **Name:** `a-b` - **Test:** पास। 2. **API**: - **Cost:** 3.14 - **Build:** v3.14.0';
  assert.equal(ui.getMessageText({role:'system',text:'private'}),'');
  assert.equal(ui.getMessageText({role:'tool',text:'private'}),'');
  assert.equal(ui.getMessageText({text:'private',steps:[{...step('private'),isHidden:true}]}),'');
  assert.equal(ui.formatReply('1. **A**: - x - y 2. **B**: - z'),'1. **A**:\n   - x - y\n2. **B**:\n   - z');
  const pretty = ui.formatReply(raw);
  assert.match(pretty,/\n\n1\. \*\*Tools\*\*/);
  assert.match(pretty,/\n   - \*\*Test:\*\*/);
  assert.match(pretty,/\n2\. \*\*API\*\*/);
  assert.ok(pretty.includes('3.14') && pretty.includes('v3.14.0'));
  assert.equal(ui.formatReply(pretty),pretty);
  for (const text of ['v3.14.0, 1.2.3, 3.14, -I -S','1. **A**\n2. **B**','C:\\a-b\\1. file',
    '`1. **A**: - B 2. **C**: - D`','```txt\n'+raw+'\n```','https://example.invalid/a-1.2',
    '1. ordinary sentence - 2. ordinary number','| a | b |\n|---|---|\n|1|2|']) {
    assert.equal(ui.formatReply(text),text);
  }
});
test('UI-09 historical text, content and response-only shapes keep their original bytes', () => {
  for (const n of [0,1,500,5000]) {
    const rows = Array.from({length:n},(_,i)=>({id:'m'+i,role:'assistant',
      ...[{text:'पुराना'},{content:'पुराना'},{steps:[step('पुराना')]}][i%3]}));
    const old=JSON.stringify(rows);
    const md=ui.formatChatMarkdown(rows);
    assert.equal(md.split('पुराना').length-1,n);
    assert.equal(old,JSON.stringify(rows));
  }
});

const flatLine = '1. **पहला**: - बात 2. **दूसरा**: - अगली बात';
test('UI-01 separate compact sections from neighbouring paragraphs, retaining line endings and exports', () => {
  for (const nl of ['\n','\r\n','\r']) {
    const raw = ['आरंभ',flatLine,'निष्कर्ष'].join(nl);
    const out = ['आरंभ','','1. **पहला**:','   - बात','2. **दूसरा**:','   - अगली बात','','निष्कर्ष'].join(nl);
    const msg = {role:'assistant',text:'summary',steps:[step(raw)]};
    assert.equal(ui.formatReply(raw),out);
    assert.equal(ui.formatReply(out),out);
    assert.equal(ui.getMessageText(msg),out);
    assert.ok(ui.formatChatMarkdown([msg]).includes(out));
    assert.equal(msg.steps[0].content,raw);
    assert.equal(ui.getMessageText({role:'user',text:raw}),raw);
  }
  assert.equal(ui.formatReply(flatLine+'\n\nनिष्कर्ष'),ui.formatReply(flatLine)+'\n\nनिष्कर्ष');
});

test('UI-01 preserve literal blocks, tables, inline code and existing multiline Markdown', () => {
  for (const raw of ['    '+flatLine,'\t'+flatLine,'> '+flatLine,'- '+flatLine,'# '+flatLine,
    '```txt\n'+flatLine+'\n```','~~~~\n'+flatLine+'\n~~~\n'+flatLine,
    '`start\n'+flatLine+'\nend`','``start\n'+flatLine+'\nend``','| '+flatLine+' | 3.14 |', '`'+flatLine+'`',
    '1. **A**: - test\n2. **B**: - v3.14.0', '1. **A**: - x 3. **C**: - y']) {
    assert.equal(ui.formatReply(raw),raw);
  }
  const fixed = ui.formatReply(flatLine);
  const block = '```text\n'+flatLine+'\n```\n\n| a | b |\n|---|---|\n| v3.14.0 | 3.14 |';
  assert.equal(ui.formatReply(block+'\n\n'+flatLine+'\nअंत'),block+'\n\n'+fixed+'\n\nअंत');
});

test('UI-08 floating overlay stays at work-area top on display changes and respects lock', () => {
  const file=path.join(__dirname,'../source/electron/services/desktop-presence.js')
  const svc={exports:{}}
  let workArea,placed,shown=0,locked=true
  const screen={getDisplayMatching:()=>({workArea}),getPrimaryDisplay:()=>({workArea})}
  vm.runInNewContext(fs.readFileSync(file,'utf8'),{
    __dirname:path.dirname(file),module:svc,console,
    require:id=>id==='electron'?{screen}:id==='./desktop-presence-native'?{}:require(id)
  })
  const {DesktopPresence,overlayBox}=svc.exports
  const host=Object.assign(Object.create(DesktopPresence.prototype),{
    prefs:{size:'l'},wantOverlay:true,overlayLoaded:true,overlayOnScreen:false,
    main:{isDestroyed:()=>false,getNormalBounds:()=>({x:-25,y:0,width:50,height:75})},
    overlay:{isDestroyed:()=>false,setBounds:r=>placed=r,showInactive:()=>shown++,
             setAlwaysOnTop(){},setIgnoreMouseEvents(){}},
    isLocked:()=>locked,screenState:{fullscreen:false},
    _sendTo(){},_startGhostWatch(){},_sendWallpaperFocus(){}
  })
  workArea={x:0,y:40,width:1920,height:1040}
  host._syncOverlay()
  assert.equal(shown,0,'lock between minimize and ready')
  locked=false
  host._syncOverlay()
  assert.equal(shown,1)
  for(const size of ['s','m','l']){
    host.prefs.size=size
    for(const [x,y,width,height] of [[0,0,1920,1040],[-960,-115,960,510],[42,30,390,465],[0,48,1280,672]]){
      workArea={x,y,width,height}
      host._onDisplaysChanged()
      assert.equal(placed.y,y)
      assert.ok(placed.x>=x && placed.x+placed.width<=x+width)
      assert.ok(placed.height<=height)
      assert.equal(placed.width,Math.min(overlayBox(size).width,width))
      assert.ok(Math.abs(placed.x+placed.width/2-x-width/2)<=1)
      assert.equal(host.prefs.size,size)
    }
  }
})
