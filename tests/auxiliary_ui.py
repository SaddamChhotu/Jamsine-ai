"""Offline UI checks for the ten tray windows and local sign-in screen."""
from pathlib import Path
import json
import mimetypes
import struct
import sys
from urllib.parse import unquote, urlsplit

from playwright.sync_api import sync_playwright

ROOT=Path(__file__).resolve().parents[1]
SRC=ROOT/'source'
ORIGIN='https://aux.invalid'
PANELS=('actions','capabilities','permissions','preview','sandbox','updater',
        'health','plugins','documents','studio','login')
MOCK="""
const title='अभ्यास की लंबी फ़ाइल '+('विषय_नमूना_').repeat(16)
const entry={id:'demo',label:title,labelHi:title,title,summaryHi:title,
    description:'परीक्षण',status:'ready',kind:'local',startedAt:1700000000000,
    name:title,device:'desktop',detail:title,enabled:true,reasonText:title}
const state={ok:true,authorized:true,appVersion:'3.14.0',device:'desktop',items:[entry],
    apps:['Sample'],errors:[],signals:[title],watch:'Idle',history:{entries:[entry]},
    previews:{items:[{...entry,targets:[{displayTarget:title}]}]},undo:{items:[]},
    shield:{enabled:true,customMarkers:[title]},permissions:{policy:{}},
    sandbox:{availability:{available:false,reason:title},reports:[]},
    update:{copies:{},feed:{},release:{changes:[title]}},
    skills:[],recipes:[],plugins:[],catalog:[],registryIssue:title,
    redirectUri:'http://localhost/example'}
const api={getState:async()=>state,getSnapshot:async()=>state,list:async()=>state,
    request:async()=>state,getStatus:async()=>state,getBridgeQr:async()=>({ok:false}),
    onState:()=>()=>{},onRefresh:()=>()=>{},onVoice:()=>()=>{},onPhoto:()=>()=>{},
    onStatusChanged:()=>()=>{},onSnapshot:()=>()=>{}}
if(location.search==='?empty') Object.assign(state,{items:[],apps:[],history:{entries:[]},
    previews:{items:[]},shield:{enabled:true,customMarkers:[]},registryIssue:''})
if(location.search==='?error')
    for(const key of ['getState','getSnapshot','list','reReadVersions','refresh']) api[key]=async()=>{throw Error('offline')}
for(const name of ['jasmineActions','jasmineFeatureManager','jasminePermissions','jasminePreviewUndo',
   'jasmineSandbox','jasmineUpdateMgr','pluginStore','documentsTool','studio','jasmineLogin'])window[name]=api
"""
CHECK="""()=> {
 const overflow=[], small=[], missing=[], controls=[...document.querySelectorAll('button,input:not([type=hidden]),select,textarea,summary,a[href]')].filter(x=>x.getClientRects().length)
 for (const n of controls) {
   const r=n.getBoundingClientRect(),name=n.id||n.innerText.slice(0,30)||n.tagName
   if(r.left< -1||r.right>innerWidth+1||n.tagName==='BUTTON'&&n.scrollWidth>n.clientWidth+2)overflow.push(name)
   if(n.matches('button')&&(r.height<28||r.width<26))small.push(name)
   if(!n.innerText?.trim()&&!n.getAttribute('aria-label')&&!n.getAttribute('aria-labelledby')&&!n.title&&!n.labels?.length)missing.push(name)
 }
 return {width:document.documentElement.scrollWidth-innerWidth,overflow,small,missing,count:controls.length}
}"""


def read_assets():
    if '--packed' not in sys.argv:
        return Path.read_bytes
    data=(ROOT/'resources/app.asar').read_bytes()
    tree=json.loads(data[16:16+struct.unpack_from('<I',data,12)[0]])
    offset=8+struct.unpack_from('<I',data,4)[0]
    def get(file):
        node=tree
        for part in file.relative_to(SRC).parts:
            node=node['files'][part]
        start=offset+int(node['offset'])
        payload=data[start:start+node['size']]
        assert payload==file.read_bytes(),file
        return payload
    return get


def run(browser):
    read=read_assets()
    ctx=browser.new_context(service_workers='block',permissions=[])
    def serve(route):
        u=urlsplit(route.request.url)
        f=(SRC/unquote(u.path).lstrip('/')).resolve()
        if u.netloc!='aux.invalid' or not f.is_relative_to(SRC) or not f.is_file():
            return route.abort()
        mime='application/javascript' if f.suffix=='.js' else mimetypes.guess_type(f.name)[0]
        route.fulfill(body=read(f),content_type=mime or 'application/octet-stream')
    ctx.route('**/*',serve)
    ctx.route_web_socket('**/*',lambda ws:ws.close())
    ctx.add_init_script(MOCK)
    errors=[]
    for name in PANELS:
        page=ctx.new_page()
        page.set_default_timeout(4500)
        page.on('pageerror',lambda err:errors.append((name,str(err)[:125])))
        path='login.html' if name=='login' else 'services/'+name+('/index.html' if name in ('studio','documents') else '/panel.html')
        page.goto(ORIGIN+'/electron/'+path)
        if name=='login':
            page.locator('#oauthDetails').evaluate('e=>e.open=true')
        page.wait_for_timeout(180)
        for width,height in [(1100,780),(740,600),(480,470),(360,500)]:
            page.set_viewport_size({'width':width,'height':height})
            page.wait_for_timeout(100)
            result=page.evaluate(CHECK)
            if result['width']>1 or any(result[k] for k in ('overflow','small','missing')) or not result['count']:
                errors.append((name,width,result))
            if '--shots' in sys.argv and width in (480,1100):
                page.screenshot(path=ROOT/'output'/('ui2e-'+('packed-' if '--packed' in sys.argv else 'source-')+name+str(width)+'.png'))
        page.keyboard.press('Tab')
        if not page.evaluate('document.activeElement!==document.body'):
            errors.append((name,'initial focus'))
        if name in ('actions','capabilities'):
            page.locator('input[type=search]').fill('असंभव')
            buttons=page.locator('button[data-filter]')
            buttons.nth(1).click()
            assert buttons.nth(1).get_attribute('aria-pressed')=='true'
            assert buttons.first.get_attribute('aria-pressed')=='false'
        if name in PANELS[:6]:
            for mode in ('empty','error'):
                page.goto(ORIGIN+'/electron/'+path+'?'+mode)
                page.wait_for_timeout(150)
                if mode=='error':
                    banner=page.locator('[id$=banner]')
                    assert banner.is_visible() and banner.inner_text().strip(),name
                    refresh=page.locator('#refreshBtn,#rereadBtn,#fm-refresh')
                    if refresh.count():
                        refresh.click()
                        page.wait_for_timeout(120)
                        if not banner.is_visible() or not banner.inner_text().strip():
                            errors.append((name,'missing retry error'))
                else:
                    assert 'विषय_नमूना_' not in page.locator('body').inner_text() or name in ('sandbox','updater')
                result=page.evaluate(CHECK)
                if result['width']>1 or any(result[k] for k in ('overflow','small','missing')) or not result['count']:
                    errors.append((name,mode,result))
        page.close()
    ctx.close()
    for error in errors:
        print(error,flush=True)
    assert not errors,len(errors)
    print('PASS ten tray windows and login at four sizes, controls and focus, two filters and six empty/error pairs')


if __name__=='__main__':
    with sync_playwright() as pw:
        browser=pw.chromium.launch(headless=True,args=['--disable-background-networking','--disable-gpu'])
        try:
            run(browser)
        finally:
            browser.close()
