"""Offline renderer test. Only synthetic UI input. No Electron profile, real IPC or external network."""
from pathlib import Path
import json
import mimetypes
import re
import os
import struct
import sys
from urllib.parse import urlsplit, unquote

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]
DIST = (ROOT / 'source/dist').resolve()
ORIGIN = 'https://ui.invalid'
ENTRY = b'const Bq=Sie();'
MOUNT = b'Jue.createRoot(document.getElementById("root")).render(c.jsx(Qq,{skipInitialLoading:true,splashActive:false}));'
VIEWPORTS = [(1920,1020),(1920,1080),(1600,900),(1536,816),(1366,768),(1281,720),
             (1280,720),(1279,720),(1024,700),(960,640),(800,650),(768,640),(740,600)]
SAMPLE = """## विषय

पहली लाइन
दूसरी लाइन

1. पहला बिंदु
2. दूसरी बात

- **फ़ाइल** `C:\\work\\sample-name.txt`
- कीमत 3.14 और v3.14.0

""" + 'https://example.invalid/' + 'a'*110 + '\n\n```js\n' + 'x'*155 + '\n```\n\n'
FLAT = 'रिपोर्ट 1. **Tools**: - **Name:** `a-b` - **Test:** पास। 2. **API**: - **Cost:** 3.14 - **Build:** v3.14.0\nनिष्कर्ष अलग है।'
# Mount the actual Brain settings control alongside Chat in the isolated page.
SETTINGS = b"""
window.mountSettings=()=>{
 const el=document.createElement('div');el.id='fixture-settings';
 el.style.cssText='position:fixed;inset:0 auto auto 0;z-index:100000;background:#111;width:650px';
 document.body.appendChild(el);
 const cfg={ok:true,keys:{gemini:{set:true,hint:'fixture',source:'jasmine'}},
   models:{gemini:'gemini-4-hydrogen'},thinking:'low',provider:'gemini',availableProviders:['gemini']};
 const view=Jue.createRoot(el);
 view.render(c.jsx(OO,{engine:mx(393),voice:{config:cfg,update:()=>{throw Error('Unexpected legacy write')}}}));
 window.closeSettings=()=>{view.unmount();el.remove()};
};
"""
MOCK = """
window.calls=[];window.rev=1;
Object.defineProperty(navigator,'clipboard',{value:{writeText:async t=>window.clip=t}});
Object.defineProperty(window,'speechSynthesis',{value:{speak:t=>window.say=t.text,cancel:()=>{}}});
window.electronAPI=new Proxy({
 invoke:async(name,...args)=>{
  calls.push(name);
  if(name==='local-voice:request'){
    const q=args[0];
    window.vops=(window.vops||[]).concat([q.op]);
    if(q.op==='speak')return {ok:true,pcm:new Uint8Array([1,0,2,0])};
    if(q.op==='listen')return {ok:true,text:'समय बताओ',ms:82};
    if(q.op==='run')return {ok:true,text:q.text==='छोटा नाम'?'स्थानीय नमूना':'17'};
    if(q.op==='add')return {ok:true,rev:1,available:true,hindiVoice:true,entries:[{...q,id:'demo'}]};
    return {ok:true,rev:0,available:true,entries:[]};
  }
  if(name==='local-ai:request'){
    const {op}=args[0];
    if(op==='list')return {ok:true,freeMB:3000,totalMB:16000,models:[{name:'gemma3:1b',sizeMB:790,ready:true,digest:'a'.repeat(64)}]};
    return {ok:true,text:op==='ask'?'<b>offline</b>':op,engine:'fixture',ms:7};
  }
  if(name==='computer:recorder')return window.recorderFixture(args[0]);
  if(name==='organization:workflow')return window.workflowFixture(args[0]);
  if(name==='load-chats')return [{id:'fixture',title:'Synthetic Chat',updatedAt:Date.now(),createdAt:Date.now(),messages:[
   {id:'a',role:'user',text:'नमूना',attachments:[{name:'पहली.png',mimeType:'image/png',data:'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII='}],timestamp:Date.now()-4000},
   {id:'b',role:'assistant',text:'summary-A',timestamp:Date.now(),
    steps:[{id:'part',type:'response',content:window.example},{id:'last',type:'response',content:window.flat}]}]}];
  if(['load-memories','load-imported-folders','load-tasks','load-notes'].includes(name))return [];
  if(name==='load-user-profile')return {name:'Synthetic',interests:[]};
  if(name==='facelock:status')return {enabled:false,locked:false};
  if(name==='load-dashboard-settings')return {};
  if(name==='get-app-version')return '3.20.0';
  if(name==='chat:get-models')return {ok:true,revision:window.rev,accountRevision:1,selected:window.chosen||'gemini-4-hydrogen',
    thinking:window.effort||'low',source:'api',checkedAt:Date.now(),models:[
      {id:'gemini-helium',label:'Gemini Helium',badge:'New'},
      {id:'gemini-4-hydrogen',label:'Gemini 4 Hydrogen'},
      {id:'gemini-3.5-flash-lite',label:'Gemini 3.5 Flash Lite'},
      {id:'gemini-fixture',label:'Synthetic Research Assistant Hindi Edition 1',badge:'Custom'}]};
  if(name==='chat:set-thinking'||name==='chat:set-model'){
    if(window.failNext){window.failNext=false;return {ok:false}}
    if(window.delayNext){window.delayNext=false;await new Promise(r=>window.confirmSetting=r)}
    if(args[0].model)window.chosen=args[0].model;
    if(args[0].thinking)window.effort=args[0].thinking;
    return {ok:true,revision:++window.rev,accountRevision:1,selected:window.chosen,thinking:window.effort};
  }
  if(name==='chat:send-text'){window.req=args[0];return new Promise(r=>window.finishFixture=r)}
  return null;
 },
 on:(ch,fn)=>{if(ch==='chat:text-chunk')window.chunk=fn;return ()=>{}},
 send:()=>{},removeListener:()=>{}
},{get:(o,k)=>o[k]||(()=>{})});
"""

def assets():
    if '--packed' not in sys.argv:
        return lambda file: file.read_bytes()
    # Read the packed renderer without starting a desktop process.
    archive = (ROOT/'resources/app.asar').read_bytes()
    offset = 8 + struct.unpack_from('<I', archive, 4)[0]
    tree = json.loads(archive[16:16+struct.unpack_from('<I',archive,12)[0]])['files']['dist']
    def read(file):
        t = tree
        for name in file.relative_to(DIST).parts:
            t = t['files'][name]
        start = offset + int(t['offset'])
        data = archive[start:start+t['size']]
        assert data == file.read_bytes(), file.name
        return data
    return read

def run(pw):
    read = assets()
    def serve(route):
        uri = urlsplit(route.request.url)
        file = (DIST/unquote(uri.path).lstrip('/')).resolve()
        if uri.netloc != 'ui.invalid' or not file.is_relative_to(DIST) or not file.is_file():
            return route.abort()
        data = read(file)
        if file.name == 'index-DvzbtQSu.js':
            assert data.count(ENTRY) == 1
            data = data[:data.index(ENTRY)] + MOUNT + SETTINGS
        mime = 'application/javascript' if file.suffix=='.js' else mimetypes.guess_type(file.name)[0]
        route.fulfill(body=data, content_type=mime or 'application/octet-stream')

    browser = pw.chromium.launch(headless=True,args=['--disable-background-networking','--disable-extensions','--disable-gpu'])
    ctx = browser.new_context(viewport={'width':1920,'height':1020},service_workers='block',permissions=[])
    ctx.route('**/*',serve)
    ctx.route_web_socket('**/*',lambda ws:ws.close())
    page = ctx.new_page()
    page.set_default_timeout(4500)
    errors = []
    page.on('pageerror',lambda err: errors.append(str(err)[:120]))
    page.add_init_script('window.example='+json.dumps(SAMPLE*4)+';window.flat='+json.dumps(FLAT)+';'+MOCK)
    page.goto(ORIGIN+'/index.html')
    # Cold renderer startup can outlast the general action timeout while the tour animates.
    page.get_by_text('Skip tour',exact=True).first.click(timeout=15000)
    page.wait_for_timeout(750)
    if '--external-guide-only' in sys.argv:
        # The real packed renderer and a fake IPC boundary, never a model or Windows input.
        page.locator('.jattach-trigger').click()
        page.locator('.j-guide-toggle').click()
        hint=page.locator('.j-guide-open .jattach-tip')
        assert hint.is_visible() and '/guide' in hint.inner_text()
        page.keyboard.press('Escape')
        for prompt in ['/guide "Sample" "Help"', 'sirf dekho "Sample" "Help"', 'पॉइंट करो "Sample" "Help"']:
            page.evaluate("""prompt=>{
                window.calls=[];window.req=null;
                window.pendingGuide=window.JasmineChatWorkspace.sendSilentText({prompt});
            }""",prompt)
            page.wait_for_function('()=>window.req!==null')
            req=page.evaluate('window.req')
            assert req['guideManual'] is True and req['prompt']==prompt and req['history']==[]
            page.evaluate("()=>finishFixture({ok:true,localOnly:true,model:'Guide',text:'Sample guide result'})")
            page.evaluate('()=>window.pendingGuide')
            assert page.evaluate("calls.filter(c=>c==='chat:send-text').length===1 && !calls.includes('chat:auto-title') && !calls.includes('computer:run')")
        page.evaluate("""()=>{window.req=null; window.nextTurn=window.JasmineChatWorkspace.sendSilentText({prompt:'ordinary fixture'})}""")
        page.wait_for_function('()=>window.req!==null')
        assert page.evaluate("!req.guideManual && !JSON.stringify(req.history).includes('Sample guide result') && !JSON.stringify(req.history).includes('/guide')")
        page.evaluate("()=>finishFixture({ok:true,text:'fixture'})")
        page.evaluate('()=>window.nextTurn')
        assert not errors,errors
        print("PASS packed Guide hint, manual aliases, no history leak, auto-title or action IPC")
        browser.close()
        return
    # Only the test operator opens the menu. Guide may paint, never send input.
    def guide_case(choice, selector):
        page.locator('.jattach-trigger').click()
        print('Guide test',choice,flush=True)
        page.locator('.j-guide-toggle').click()
        page.evaluate("""() => {
          window.calls=[]; window.guideEffects=[];
          const saved=[];
          for(const [obj,k] of [[HTMLElement.prototype,'focus'],[HTMLElement.prototype,'click'],
            [Element.prototype,'scrollIntoView'],[Element.prototype,'scrollTo'],[window,'scrollTo'],
            [navigator.clipboard,'writeText'],[navigator.clipboard,'readText']]) {
              const old=obj[k];
              obj[k]=()=>{window.guideEffects.push(k)};
              saved.push(()=>{obj[k]=old});
          }
          const input=()=>guideEffects.push('input');
          document.addEventListener('input',input,true);
          window.endGuideCheck=()=>{saved.forEach(fn=>fn());document.removeEventListener('input',input,true)};
        }""")
        # Use the actual user menu event. Measure only effects after selection.
        button = page.locator('[data-guide-option="'+choice+'"]')
        try:
            button.click()
            layer=page.locator('.j-guide-marker')
            layer.wait_for(state='visible')
            page.wait_for_timeout(245)
            assert not layer.evaluate("e=>e.classList.contains('unavailable')"), choice
            assert layer.evaluate("""(e,sel)=>{
              const target=document.querySelector(sel), a=e.getBoundingClientRect(), b=target.getBoundingClientRect();
              return [e,...e.children].every(n=>getComputedStyle(n).pointerEvents==='none')
                && target.contains(document.elementFromPoint(a.x+a.width/2,a.y+a.height/2))
                && Math.abs(a.x-b.x)<2 && Math.abs(a.y-b.y)<2
                && document.activeElement!==target && !e.querySelector('button,input,a');
            }""",selector),choice
            assert page.evaluate("guideEffects.length===0"),page.evaluate("guideEffects")
            assert not page.evaluate("calls.some(v=>/computer:|chat:|voice:|clipboard|gemini/i.test(v))"),page.evaluate('calls')
        finally:
            page.evaluate('endGuideCheck()')
        return layer

    for choice, selector in [('model','.jmodel-trigger'),('level','.jlevel-trigger'),
                             ('web','.jweb-btn'),('voice','.jvoice-btn'),('reading','.jaa-btn')]:
        layer=guide_case(choice,selector)
        if choice=='level':
            page.set_viewport_size({'width':1366,'height':768})
        elif choice=='web':
            page.locator(selector).evaluate("e=>e.style.visibility='hidden'")
        else:
            page.keyboard.press('Escape')
        layer.wait_for(state='detached')
        if choice=='web':
            page.locator(selector).evaluate("e=>e.style.removeProperty('visibility')")
    page.set_viewport_size({'width':1920,'height':1020})
    page.wait_for_timeout(300)
    print('PASS Guide Mode: 5 local targets, hit-through, no focus/input/scroll/clipboard/dispatcher, Escape/resize/lost target',flush=True)
    if '--guide-only' in sys.argv:
        assert not errors, errors
        browser.close()
        return
    from task_planner_ui import check_planner
    check_planner(page)
    from workflow_ui import check_workflow
    check_workflow(page)
    from recorder_ui import check_recorder
    check_recorder(page)
    from local_ai_ui import check_local_ai
    check_local_ai(page)
    from offline_voice_ui import check_voice
    check_voice(page)
    assert not errors, errors
    if '--planner-only' in sys.argv:
        browser.close()
        return
    area = page.locator('.jchat-scroll')
    field = page.locator('textarea[placeholder*="Jasmine"]')
    toggle = page.locator('.jview-toggle')
    card = page.locator('[data-jasmine-msg-id=b]')
    fails = []

    def expect(ok, info):
        if not ok:
            fails.append(info)
    def resize(w,h):
        page.set_viewport_size({'width':w,'height':h})
        page.wait_for_timeout(560)
    def hit(selector):
        return page.evaluate("""s=>{const e=document.querySelector(s),r=e?.getBoundingClientRect();
            if(!r||!r.width||r.x<0||r.right>innerWidth+1||r.bottom>innerHeight+1)return false;
            return e.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2))}""",selector)
    def tail():
        return area.evaluate('s=>Math.abs(s.scrollHeight-s.scrollTop-s.clientHeight)')
    def shot(label):
        if os.environ.get('JASMINE_UI_SHOTS')=='1':
            page.screenshot(path=str(ROOT/'output'/('ui-fixed-'+label+'.png')))

    def check_menu_exit(w):
        # Keyboard focus may leave the page completely after the last attachment.
        for name in ('model','attach'):
            trigger = page.locator('.j'+name+'-trigger')
            menu = page.locator('.j'+name+'-menu')
            items = page.locator('.j'+name+'-opt')
            label = name+' '+str(w)
            trigger.click()
            page.keyboard.press('Tab')
            expect(items.first.evaluate('e=>e===document.activeElement'),label+' inside')
            page.keyboard.press('End')
            expect(items.last.evaluate('e=>e===document.activeElement'),label+' End')
            page.keyboard.press('Tab')
            page.wait_for_timeout(130)
            expect(not menu.count() and trigger.get_attribute('aria-expanded')=='false',label+' Tab exit')
            expect(not trigger.evaluate('e=>e===document.activeElement'),label+' focus stolen')
            if menu.count():
                page.keyboard.press('Escape')
            trigger.click()
            page.keyboard.press('Shift+Tab')
            page.wait_for_timeout(130)
            expect(not menu.count() and trigger.get_attribute('aria-expanded')=='false',label+' Shift+Tab exit')
            if menu.count():
                page.keyboard.press('Escape')
            trigger.click()
            page.keyboard.press('Tab')
            page.keyboard.press('ArrowDown')
            page.keyboard.press('Home')
            expect(items.first.evaluate('e=>e===document.activeElement'),label+' Home')
            page.keyboard.press('Escape')
            expect(not menu.count() and trigger.evaluate('e=>e===document.activeElement'),label+' Escape')

            # A pointer move from the trigger to an option is an internal focus
            # change. It must not remove the option before the click handler runs.
            action = 'chat:set-model' if name=='model' else 'pick-and-read-files'
            page.evaluate("()=>{window.calls=[]}")
            trigger.click()
            option = page.locator('.jmodel-opt:not(.active)').first if name=='model' else items.first
            option.click()
            expect(page.evaluate('a=>calls.filter(c=>c===a).length',action)==1,label+' option click')
            expect(not menu.count(),label+' menu after selection')


    # Exercise the actual reader against both themes. Use only the synthetic transcript.
    assert page.locator('.j-right').get_attribute('data-reading')=='modern'
    field.fill('नक्शे का ड्राफ़्ट')
    area.evaluate('s=>s.scrollTop=s.scrollHeight')
    page.wait_for_timeout(180)
    page.evaluate('window.calls=[]')
    page.locator('.jmap-btn').click()
    find = page.locator('.jreader-dialog input')
    assert find.evaluate('e=>e===document.activeElement')
    find.fill('विषय')
    assert page.locator('.jmap-list button').count()==4
    find.press('Enter')
    page.wait_for_timeout(150)
    assert tail()>100 and page.locator('.jmap-btn:focus').count()==1
    page.locator('.jmap-btn').click()
    page.locator('.jmap-back').click()
    assert tail()<=8
    page.locator('.jmap-btn').click()
    page.evaluate("window.dispatchEvent(new Event('jasmine-reader-lock'))")
    page.wait_for_selector('.jreader-dialog',state='detached')
    page.locator('.jaa-btn').click()
    dialog=page.locator('.jreader-dialog')
    dialog.get_by_text('Classic',exact=True).click()
    dialog.get_by_text('21 px',exact=True).click()
    page.keyboard.press('Escape')
    assert page.locator('.jaa-btn:focus').count()==1
    assert page.locator('.j-right').get_attribute('data-reading')=='classic'
    assert card.locator('.markdown-container').first.evaluate('e=>getComputedStyle(e).fontSize')=='21px'
    assert page.evaluate("JSON.parse(localStorage.jasmine_chat_reading_v1).classic===true")
    resize(740,600)
    assert hit('.jaa-btn') and hit('.jmap-btn') and hit('.jview-toggle') and hit('.jmodel-trigger')
    page.locator('.jaa-btn').click()
    dialog.get_by_text('Modern',exact=True).click()
    dialog.get_by_text('Reset',exact=True).click()
    page.keyboard.press('Escape')
    assert field.input_value()=='नक्शे का ड्राफ़्ट'
    assert not page.evaluate("calls.some(s=>['chat:set-thinking','chat:set-model','chat:send-text','chat:get-models'].includes(s))")
    field.fill('')
    resize(1920,1020)
    print('PASS Modern/Classic, Aa, map filter, jump and return, draft, focus and no model requests',flush=True)

    def check_panels(width,height):
        resize(width,height)
        field.fill('बचा हुआ सवाल')
        for name in ('settings','skills','memory','feedback','character'):
            opener=page.locator('button[data-tour="'+name+'"]:visible').first
            opener.click()
            box=page.locator('[data-j-panel="'+name+'"]')
            box.wait_for(timeout=3500)
            page.wait_for_timeout(390)
            assert box.evaluate("b=>b.contains(document.activeElement)"),(name,'initial focus')
            assert box.evaluate("b=>b.scrollWidth<=b.clientWidth+1"),(name,'overflow')
            close=box.locator('[data-j-close]').first
            assert close.evaluate("""e=>{const r=e.getBoundingClientRect()
                return r.top>=0 && r.right<=innerWidth && e.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2))}"""), (name,'close blocked')
            for key in ('Shift+Tab','Tab','Tab','Control+k'):
                page.keyboard.press(key)
                assert box.evaluate("b=>b.contains(document.activeElement)"),(name,key)
            if name=='feedback':
                assert box.locator('[aria-label*="out of 5"]').count()==5
                assert box.evaluate("b=>b.scrollHeight<=b.clientHeight+1"),(width,'feedback footer')
                box.locator('textarea').fill('draft only')
                page.keyboard.press('Escape')
                assert box.locator('textarea').input_value()=='draft only'
                assert box.locator('[data-j-hint]').is_visible()
                box.locator('textarea').fill('')
            if name=='settings':
                assert box.locator('[data-tour=settings-tabs] button:visible').count()>=5
                assert box.locator('[data-tour=settings-tabs] [aria-current=page]').count()==1
                if width==740:
                    for tab in ('Profile','AI Engine','Jasmine Remote','Tutorials','Support'):
                        box.locator('[data-tour=settings-tabs] button').get_by_text(tab,exact=True).first.click()
                        page.wait_for_timeout(250)
                        assert box.evaluate("b=>b.scrollWidth<=b.clientWidth+1"),(tab,'overflow')
                        assert box.locator('[data-tour=settings-tabs] [aria-current=page]').count()==1
            if width==960:
                close.click()
            else:
                page.keyboard.press('Escape')
            box.wait_for(state='detached')
            page.wait_for_selector('button[data-tour="'+name+'"]:focus',timeout=1800)
            assert opener.evaluate("e=>e===document.activeElement"),(name,'return focus')
            assert field.input_value()=='बचा हुआ सवाल'
        theme=page.locator('button[data-tour=theme]:visible').first
        theme.click()
        page.wait_for_selector('[data-j-theme] button:focus')
        page.keyboard.press('End')
        assert page.locator('[data-j-theme] button').last.evaluate('e=>e===document.activeElement')
        page.keyboard.press('Escape')
        page.wait_for_selector('button[data-tour=theme]:focus',timeout=1800)
        assert theme.evaluate("e=>e===document.activeElement")
        assert not page.evaluate("!!window.req")
        field.fill('')
        print('PASS Hub panels and theme, focus, draft and close',width,height,flush=True)

    def check_secondary_panels(width,height):
        resize(width,height)
        field.fill('अलग चैट ड्राफ़्ट')
        floating=page.locator('[data-tour=floating]')
        pop=page.locator('[data-j-floating]')
        floating.click()
        page.locator('[data-j-floating] [role=switch]:focus').first.wait_for()
        page.wait_for_timeout(300)
        def fits():
            assert pop.evaluate("""b=>{const r=b.getBoundingClientRect()
                return r.left>=8&&r.right<=innerWidth-8&&r.top>0&&r.bottom<=innerHeight&&b.scrollWidth<=b.clientWidth+1}"""),width
        fits()
        if width==1366:
            resize(740,600)
            fits()
            resize(width,height)
            fits()
        page.keyboard.press('Escape')
        pop.wait_for(state='detached')
        assert floating.evaluate('e=>e===document.activeElement')
        floating.click()
        page.locator('[data-j-floating] [role=switch]:focus').first.wait_for()
        for _ in range(10):
            page.keyboard.press('Tab')
            if not pop.count(): break
        assert not pop.count() and not floating.evaluate('e=>e===document.activeElement')
        floating.click()
        pop.wait_for()
        field.click()
        pop.wait_for(state='detached')
        diagram=page.locator('[data-j-visual] input[aria-label="Visual Hub diagram"]:visible')
        expand=page.locator('[data-j-expand]')
        page.locator('[data-j-draw]').click()
        assert diagram.count()==1 and diagram.evaluate('e=>e===document.activeElement')
        assert diagram.evaluate('e=>e.clientWidth>=190')
        diagram.fill('सौर मंडल का चित्र')
        expand.click()
        page.locator('[data-j-visual=expanded] [data-j-expand]:focus').wait_for()
        assert diagram.input_value()=='सौर मंडल का चित्र'
        for k in ['Shift+Tab','Tab','Control+k']:
            page.keyboard.press(k)
            assert page.evaluate("!!document.activeElement.closest('[data-j-visual=expanded]')"), (width,k)
        diagram.focus()
        page.keyboard.press('Escape')
        page.locator('[data-j-visual=docked] [data-j-expand]:focus').wait_for()
        assert diagram.input_value()=='सौर मंडल का चित्र'
        page.evaluate("()=>window.dispatchEvent(new Event('jasmine-reader-lock'))")
        page.wait_for_function("()=>document.querySelector('[data-j-visual] input')?.value===''")
        assert field.input_value()=='अलग चैट ड्राफ़्ट' and not page.evaluate('!!window.req')
        assert not page.evaluate("calls.some(s=>s==='chat:send-text'||/^presence:(set|toggle|go)/.test(s))")
        field.fill('')
        print('PASS Floating and Visual Hub, resize, Tab exit, single input, expand, draft, lock',width,height,flush=True)
        page.locator('[data-tour=tab-gesture]:visible').click()
        toggleGuide=page.locator('.jgesture-trigger:visible')
        toggleGuide.wait_for()
        assert toggleGuide.get_attribute('aria-expanded')=='false'
        toggleGuide.click()
        guide=page.locator('.jgesture-guide:focus')
        guide.wait_for()
        assert guide.evaluate('''e=>{
            const b=e.parentElement.getBoundingClientRect(),r=e.getBoundingClientRect()
            return r.top>=b.top && r.right<=b.right && r.bottom<=b.bottom && e.scrollWidth<=e.clientWidth+1
        }''')
        page.keyboard.press('End')
        page.wait_for_timeout(540)
        assert guide.evaluate('e=>e.scrollHeight-e.scrollTop-e.clientHeight<=2')
        page.keyboard.press('Escape')
        page.locator('.jgesture-trigger:focus').wait_for()
        assert not page.locator('.jgesture-guide').count()
        page.locator('[data-tour=tab-visual]:visible').click()
        diagram.wait_for()
        assert not page.evaluate('!!window.req')
        print('PASS offline gesture guide, keyboard, scrolling and focus',width,height,flush=True)

    # Both new and history images must be usable with the keyboard in a narrow pane.
    resize(740,600)
    field.fill('फ़ाइल के साथ ड्राफ़्ट')
    field.evaluate("""el=>{
     const canvas=document.createElement('canvas');canvas.width=960;canvas.height=1280
     const g=canvas.getContext('2d');g.fillStyle='#168ab1';g.fillRect(0,0,960,1280)
     canvas.toBlob(blob=>{
       const dt=new DataTransfer()
       dt.items.add(new File([blob],'अभ्यास_'.repeat(24)+'.png',{type:'image/png'}))
       el.dispatchEvent(new DragEvent('drop',{bubbles:true,dataTransfer:dt}))
     })
    }""")
    for selector in ('.jatt-img-card .jphoto-open','[data-jasmine-msg-id=a] .jphoto-open'):
        btn=page.locator(selector).first
        btn.wait_for()
        btn.focus()
        btn.press('Enter')
        box=page.locator('dialog.jlightbox[open]')
        box.wait_for()
        for key in ('Tab','Shift+Tab','Control+k'):
            page.keyboard.press(key)
            assert not page.locator('.jdrawer').count()
            assert box.evaluate("""d=>{
                const b=d.querySelector('.jlightbox-close'),r=b.getBoundingClientRect()
                return d.contains(document.activeElement)&&r.right<=innerWidth&&r.bottom<=innerHeight&&
                    b.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2))
            }"""),(selector,key)
        page.keyboard.press('Escape')
        box.wait_for(state='detached')
        assert btn.evaluate('e=>e===document.activeElement')
        btn.click()
        box.wait_for()
        page.evaluate("window.dispatchEvent(new Event('jasmine-reader-lock'))")
        box.wait_for(state='detached')
    page.locator('.jatt-img-card .jatt-rm').click()
    assert field.input_value()=='फ़ाइल के साथ ड्राफ़्ट'
    card.locator('button[title^="Read reply"]').click()
    page.locator('[data-jasmine-msg-id=a] button[title^="Edit"]').click()
    edit=page.locator('.jmsg-edit-ta')
    edit.fill('अधूरा संशोधन')
    edit.evaluate("""el=>el.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',keyCode:229,ctrlKey:true,isComposing:true,bubbles:true}))""")
    assert not page.evaluate('!!window.req')
    page.evaluate("window.dispatchEvent(new Event('jasmine-reader-lock'))")
    edit.wait_for(state='detached')
    assert page.evaluate("()=>{const s=JasmineChatWorkspace.getState();return !s.editDraft&&!s.speakingMsgId}")
    field.fill('')
    print('PASS photo preview, history, lock, inline IME, speech stop, focus and draft',flush=True)
    resize(740,600)
    field.fill('नमूना ड्राफ़्ट')
    page.keyboard.press('Control+k')
    page.locator('.jdrawer .jsearch').first.wait_for()
    assert page.locator('.jdrawer').evaluate('e=>e.getBoundingClientRect().top>=68')
    page.locator('[title="Chat options"]:visible').first.click()
    for k,txt in [('ArrowDown','Rename chat'),('End','Delete chat'),('Home','Rename chat')]:
        page.keyboard.press(k)
        assert page.evaluate('document.activeElement.title')==txt,k
    page.keyboard.press('Escape')
    page.locator('.jmore:focus').wait_for()
    page.keyboard.press('Escape')
    page.locator('.jtrigger:focus').wait_for()
    for attr,sel,expected in [('history','.jhistory-open','विषय'),('logs','[data-j-logview] [role=region]','No events yet')]:
        trigger=page.locator(f'[data-j-{attr}-button]')
        trigger.click()
        block=page.locator(sel).first
        block.wait_for()
        assert expected in block.inner_text() and 'summary-A' not in block.inner_text()
        block.focus()
        page.keyboard.press('Escape')
        block.wait_for(state='detached')
        page.wait_for_function('selector=>document.activeElement.matches(selector)',arg=f'[data-j-{attr}-button]')
    assert field.input_value()=='नमूना ड्राफ़्ट'
    for size in [(1366,768),(960,640),(740,600)]:
        check_panels(*size)
        check_secondary_panels(*size)
    resize(1920,1020)
    check_menu_exit(1920)
    resize(960,640)
    check_menu_exit(960)
    resize(1920,1020)
    assert not fails, fails
    print('PASS Model and attachment Tab/Shift+Tab exits (8), Escape, Home/End and option clicks',flush=True)
    preview = page.locator('.jpreview').first
    expect('विषय' in preview.inner_text() and 'summary-A' not in preview.inner_text(),'sidebar preview')
    page.keyboard.press('Control+k')
    search = page.locator('.jsearch input').first
    expect(search.evaluate('e=>document.activeElement===e'),'search focus')
    search.fill('दूसरी लाइन')
    page.wait_for_timeout(420)
    expect(page.locator('.jrow.chosen').count()==1,'Hindi search')
    search.fill('summary-A')
    page.wait_for_timeout(420)
    expect(page.locator('.jrow.chosen').count()==0,'hidden summary')
    search.fill('')
    page.wait_for_timeout(420)
    for name in ('Projects','World','Chats'):
        tab = page.locator('.jtabs button[title="'+name+'"]').first
        tab.click()
        expect(tab.get_attribute('aria-pressed')=='true',name+' tab')
    for name in ('Notes','Chat'):
        page.locator('[data-tour="right-panel"] button').filter(has_text=re.compile('^'+name+'$',re.I)).first.click()
        page.wait_for_timeout(280)
    expect(card.locator('h2').count()==4,'headings')
    expect(card.locator('ol').count()==5,'flat numbered sections')
    expect(card.locator('li ul').count()==2,'nested labels')
    expect(card.locator('.markdown-container').last.locator(':scope > p').last.inner_text()=='निष्कर्ष अलग है।','conclusion outside list')
    expect('पहली लाइन\nदूसरी लाइन' in card.inner_text(),'single newline')
    card.locator('button[title="Copy message"]').click()
    expect(page.evaluate('window.clip?.includes("दूसरी लाइन") && !clip.includes("summary-A") && clip.includes("\\n\\nनिष्कर्ष अलग है।")'),'copy mismatch')
    card.locator('button[title^="Read reply"]').click()
    expect(page.evaluate('window.say?.includes("दूसरी लाइन") && say.includes("निष्कर्ष अलग है।")'),'speech mismatch')
    page.evaluate('JasmineChatWorkspace.stopReadAloud()')
    area.evaluate('s=>s.scrollTop=s.scrollHeight')
    page.wait_for_timeout(250)
    for mode in ('hub','chat'):
        for w,h in VIEWPORTS:
            resize(w,h)
            label = mode+str(w)+'x'+str(h)
            for sel in ('.jview-toggle','.jexport-btn','.jaa-btn','.jmap-btn','.jlevel-trigger','button[title="View history"]',
                        'button[title="Send"]','.jattach-trigger','.jmodel-trigger','.jvoice-btn'):
                expect(hit(sel),label+' '+sel)
            width = field.evaluate('e=>e.offsetWidth')
            body = card.locator('.markdown-container').first.evaluate('e=>e.offsetWidth')
            if mode=='hub':
                visual=page.locator('input[placeholder*="diagram"]').first
                expect(visual.evaluate('e=>e.offsetWidth')>=190,label+' visual')
            expect(width>=200 and body>=250,label+' text width')
            expect(tail()<=8,label+' lost bottom')
            expect(area.evaluate('s=>s.scrollWidth<=s.clientWidth+1'),label+' overflow')
            print(label,body,width,round(tail()),flush=True)
            if (w,h) in [(1920,1020),(1366,768),(960,640),(740,600)]:
                shot(label)
            if w==960:
                page.locator('.jmodel-trigger').click()
                expect(hit('.jmodel-opt'),label+' model menu')
                page.keyboard.press('Escape')
                page.locator('.jattach-trigger').click()
                expect(hit('.jattach-opt'),label+' attachment menu')
                page.keyboard.press('Escape')
        resize(1920,1020)
        toggle.click()
        page.wait_for_timeout(520)
    page.locator('.jmodel-trigger').focus()
    page.keyboard.press('ArrowDown')
    page.wait_for_selector('.jmodel-opt:focus',timeout=3000)
    page.keyboard.press('End')
    expect(page.locator('.jmodel-opt').last.evaluate('e=>e===document.activeElement'),'End key')
    page.keyboard.press('Escape')
    expect(page.locator('.jmodel-trigger:focus').count()==1,'return focus')
    chosen=page.locator('.jmodel-trigger').inner_text()
    page.locator('.jmodel-trigger').click()
    before_provider=page.evaluate("calls.filter(s=>s.startsWith('chat:')).length")
    for name in ('My PC','Other API'):
        opt=page.locator('.jmodel-menu .jproviders button').filter(has_text=name)
        assert ('Local AI' if name=='My PC' else 'जुड़ा नहीं') in opt.inner_text()
        opt.click()
        assert 'Gemini' in page.locator('.jfuture').inner_text()
        assert page.locator('[title="Refresh Gemini models"]').is_disabled()
    page.keyboard.press('Escape')
    assert chosen==page.locator('.jmodel-trigger').inner_text()
    assert before_provider==page.evaluate("calls.filter(s=>s.startsWith('chat:')).length")
    print('PASS unavailable providers keep the selection and make no chat requests',flush=True)
    field.fill('नमूना')
    field.press('End')
    field.press('Shift+Enter')
    page.keyboard.insert_text('Second')
    before_switch=field.input_value()
    assert before_switch=='नमूना\nSecond',('multiline before switch',repr(before_switch))
    toggle.click()
    page.wait_for_timeout(520)
    after_switch=field.input_value()
    assert after_switch==before_switch,('draft after switch',repr(before_switch),repr(after_switch))
    print('PASS multiline draft before and after switch',flush=True)
    for n in range(6):
        field.fill('नमूना '+str(n))
        field.press('End')
        field.press('Shift+Enter')
        for chunk in ['Se','co','nd',' क',' ख']:
            page.keyboard.insert_text(chunk)
        intended='नमूना '+str(n)+'\nSecond क ख'
        assert field.input_value()==intended,('rapid input',n,field.input_value())
        page.wait_for_timeout(180)
        assert field.input_value()==intended,('late replacement',n,field.input_value())
    print('PASS rapid multiline typing and delayed draft check',flush=True)
    field.evaluate("""e=>e.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',code:'Enter',isComposing:true,bubbles:true,cancelable:true}))""")
    expect(not page.evaluate('!!window.req'),'sent during IME')
    field.fill('लंबी लाइन\n'*25)
    resize(960,640)
    expect(field.evaluate('e=>e.offsetHeight<=200 && e.scrollHeight>e.clientHeight'),'long draft')
    expect(hit('button[title="Send"]') and hit('.jattach-trigger'),'draft hit targets')
    page.locator('.jmodel-trigger').click()
    page.wait_for_timeout(310)
    expect(hit('.jrefresh') and hit('.jmodel-search') and hit('.jmodel-opt'),'long draft popup')
    page.locator('.jrefresh[title^="Display"]').click()
    page.locator('.jdisplay button').get_by_text('19 px',exact=True).click()
    expect(page.locator('.markdown-container').first.evaluate('e=>getComputedStyle(e).fontSize')=='19px','font setting')
    expect(tail()<=8,'font change lost bottom')
    page.get_by_text('Reset',exact=True).first.click()
    page.locator('.jrefresh[title^="Display"]').click()
    page.locator('.jrefresh[title^="Refresh"]').click()
    page.locator('.jmodel-search').fill('helium')
    expect(page.locator('.jmodel-opt').count()==1,'catalog filter')
    page.evaluate('window.delayNext=true')
    page.locator('.jmodel-opt').first.click()
    field.press('Enter')
    expect(not page.evaluate('!!window.req') and field.input_value().startswith('लंबी'),'model pending')
    expect(page.locator('button[title="Send"]').is_disabled(),'Send disabled')
    page.evaluate('()=>window.confirmSetting()')
    page.wait_for_timeout(210)
    page.locator('.jlevel-trigger').click()
    page.evaluate('window.failNext=true')
    page.locator('.jthink-btn').last.click()
    expect(page.locator('.jlevel-trigger').inner_text()=='Low','failed selection preserved')
    page.evaluate('window.delayNext=true')
    page.locator('.jselection-note button').first.click()
    field.press('Enter')
    expect(not page.evaluate('!!window.req'),'effort pending')
    page.evaluate('()=>window.confirmSetting()')
    page.wait_for_timeout(220)
    expect(not page.evaluate('!!window.req'),'no auto-resend')
    field.fill('Synthetic long answer')
    page.wait_for_timeout(380)
    before=page.locator('.jcompose-row').bounding_box()

    field.press('Enter')
    page.wait_for_function('()=>!!window.req && !!window.chunk',timeout=4000)
    page.wait_for_timeout(900)
    expect(page.evaluate("req.model==='gemini-helium' && req.thinking==='high'"),'exact selection')
    after=page.locator('.jcompose-row').bounding_box()
    expect(hit('.jstop-btn') and abs(before['height']-after['height'])<=1,'stable Stop')
    def chunk(n):
        page.evaluate(r"""n=>window.chunk({requestId:req.requestId,chatId:req.chatId,fullText:"## उदाहरण\n\n"+("एक और पंक्ति।\n\n").repeat(n)})""",n)
        page.wait_for_timeout(580)
    chunk(28)
    expect(tail()<=8,'first chunk')
    chunk(38)
    expect(tail()<=8,'second chunk')
    area.hover()
    page.mouse.wheel(0,-600)
    page.wait_for_timeout(460)
    pos=area.evaluate('s=>s.scrollTop')
    expect(tail()>300,'wheel up')
    chunk(52)
    expect(abs(area.evaluate('s=>s.scrollTop')-pos)<=8,'reading position')
    page.evaluate(r"""()=>{finishFixture({ok:true,usage:{totalTokenCount:333},text:'## उदाहरण\n\n'+('एक और पंक्ति।\n\n').repeat(55)})}""")
    page.wait_for_timeout(810)
    expect(abs(area.evaluate('s=>s.scrollTop')-pos)<=8,'final reading position')
    page.get_by_text('New messages',exact=True).first.click(timeout=3000)
    page.wait_for_timeout(1000)
    expect(tail()<=8,'jump to latest')
    expect('333 tokens' in area.inner_text(),'token count')
    print('PASS Gemini catalog, pending guard, retry, choice payload, typography and Stop' if not fails else fails)
    assert not fails, fails
    page.evaluate('window.mountSettings()')
    chooser = page.locator('#fixture-settings select')
    page.wait_for_function("()=>document.querySelector('#fixture-settings select')?.value==='gemini-helium'")
    assert chooser.locator('option').evaluate_all('xs=>xs.map(x=>x.value)') == page.evaluate(
        'JasmineChatWorkspace.getState().models.map(m=>m.id)')
    page.evaluate('window.failNext=true')
    chooser.select_option('gemini-fixture')
    retry=page.locator('#fixture-settings').get_by_role('button',name='Retry')
    retry.wait_for()
    assert chooser.input_value()=='gemini-helium'
    retry.click()
    page.wait_for_function("()=>JasmineChatWorkspace.getState().selectedModel==='gemini-fixture'")
    page.locator('#fixture-settings').get_by_text('Medium',exact=True).first.click()
    page.wait_for_function("()=>document.querySelector('.jlevel-trigger').textContent.includes('Balanced')")
    page.evaluate("async()=>{await JasmineChatWorkspace.selectModel('gemini-helium')}")
    assert chooser.input_value()=='gemini-helium'
    page.evaluate('window.closeSettings()')
    assert not page.evaluate("calls.includes('voice-beta:check-provider')")
    field.fill('सुरक्षित ड्राफ़्ट')
    field.evaluate('''el=>{
        const dt=new DataTransfer();
        dt.items.add(new File(['sample'],'sample.txt',{type:'text/plain'}));
        el.dispatchEvent(new DragEvent('drop',{bubbles:true,dataTransfer:dt}));
    }''')
    remove=page.locator('button[title="Remove sample.txt"]')
    remove.wait_for(timeout=2200)
    field.focus()
    field.evaluate('e=>e.setSelectionRange(2,5)')
    page.wait_for_timeout(200)
    before_count=page.locator('[data-jasmine-msg-id]').count()
    page.evaluate('window.req=null')
    field.press('Enter')
    page.wait_for_function('()=>!!window.req')
    assert page.evaluate("req.attachments.length===1 && req.thinking==='medium' && req.expectedRevision===rev")
    page.evaluate("()=>window.finishFixture({ok:false,staleSelection:true,error:'Test rejection'})")
    page.wait_for_function('()=>!JasmineChatWorkspace.getState().streaming')
    assert field.input_value()=='सुरक्षित ड्राफ़्ट' and remove.is_visible()
    assert field.evaluate('e=>[e.selectionStart,e.selectionEnd]')==[2,5]
    assert page.locator('[data-jasmine-msg-id]').count()==before_count
    remove.click()
    page.evaluate('window.req=null')
    field.press('Enter')
    page.wait_for_function('()=>!!window.req')
    field.fill('अगला सवाल')
    page.evaluate("()=>window.finishFixture({ok:true,text:'accepted',searchUsed:true,usage:{totalTokenCount:123}})")
    page.wait_for_function('()=>!JasmineChatWorkspace.getState().streaming')
    assert field.input_value()=='अगला सवाल'
    page.wait_for_selector('.jreply-identity')
    assert 'Balanced' in page.locator('.jreply-identity').last.inner_text()
    assert 'Web खोज हुई · 0 स्रोत' in page.locator('.jmsg-footer.ai').last.inner_text()
    assert '123 tokens' in page.locator('.jmsg-footer.ai').last.inner_text()
    print('PASS Settings / Chat list, two-way choice, rejected send, attachment, caret and new draft')
    assert not errors, errors
    browser.close()
    print('PASS UI layout, heading, list conclusion, step actions, sizing, hit testing, menus and scroll')

if __name__=='__main__':
    with sync_playwright() as runner:
        run(runner)
