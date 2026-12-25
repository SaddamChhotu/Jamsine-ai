"""Standalone local renderer benchmark. No personal chats or live Electron APIs."""
import sys
from time import perf_counter
from interface_ui import (assets, DIST, ORIGIN, ENTRY, MOUNT, MOCK,
                          urlsplit, unquote, mimetypes, sync_playwright)

def check_cycles(ctx, page):
    """Sample one synthetic chat after warm-up and two equal groups of operations."""
    cdp=ctx.new_cdp_session(page)
    cdp.send('Performance.enable')
    field=page.locator('textarea[placeholder*="Jasmine"]')
    field.fill('हिंदी ड्राफ़्ट')
    toggle=page.locator('.jview-toggle')
    def sample():
        page.wait_for_timeout(1200)
        # DevTools can retain detached controls through its console object group.
        cdp.send('Runtime.discardConsoleEntries')
        cdp.send('HeapProfiler.collectGarbage')
        data={m['name']:m['value'] for m in cdp.send('Performance.getMetrics')['metrics']}
        return dict(listeners=data['JSEventListeners'], nodes=data['Nodes'],
                    heap_MiB=round(data['JSHeapUsedSize']/1048576,2),
                    timers=page.evaluate('window.countTimers()'))
    def pair():
        for _ in range(2):
            before=toggle.inner_text()
            toggle.click()
            page.wait_for_function('s=>document.querySelector(".jview-toggle")?.innerText!==s',arg=before,timeout=4000)
            page.wait_for_timeout(380)
        for name in ('settings','feedback'):
            page.locator('button[data-tour="'+name+'"]:visible').first.click()
            page.wait_for_function('n=>document.activeElement.closest("[data-j-panel]")?.dataset.jPanel===n',arg=name,timeout=4500)
            page.keyboard.press('Escape')
            page.wait_for_function('n=>document.activeElement.dataset.tour===n',arg=name,timeout=4500)
            assert field.input_value()=='हिंदी ड्राफ़्ट'
            assert not page.locator('[data-j-panel]').count()
    pair()
    print('warm',sample(),flush=True)
    for i in (10,20):
        for _ in range(5):
            pair()
        print(i,'view switches and dialogs',sample(),flush=True)
    assert not page.evaluate('!!window.req')


# Count pending JS timeout/interval handles only inside the offline test context.
TIMER_PROBE="""(()=>{
    const pending=new Set();
    for(const type of ['Timeout','Interval']) {
        const start=window['set'+type].bind(window), stop=window['clear'+type].bind(window);
        window['set'+type]=function(fn,delay,...args){
            if(typeof fn!=='function')return start(fn,delay,...args);
            const id=start(function(...xs){
                if(type==='Timeout')pending.delete(id);
                return fn.apply(this,xs);
            },delay,...args);
            pending.add(id);
            return id;
        };
        window['clear'+type]=id=>{pending.delete(id);return stop(id)};
    }
    window.countTimers=()=>pending.size;
})();"""


def measure(size, browser, read):
    ctx = browser.new_context(viewport={'width':1366,'height':768},service_workers='block',permissions=[])
    def serve(route):
        u=urlsplit(route.request.url)
        file=(DIST/unquote(u.path).lstrip('/')).resolve()
        if u.netloc!='ui.invalid' or not file.is_relative_to(DIST) or not file.is_file():
            return route.abort()
        data=read(file)
        if file.name=='index-DvzbtQSu.js':
            assert data.count(ENTRY)==1
            data=data[:data.index(ENTRY)]+MOUNT
        kind='application/javascript' if file.suffix=='.js' else mimetypes.guess_type(file.name)[0]
        route.fulfill(body=data,content_type=kind or 'application/octet-stream')
    ctx.route('**/*',serve)
    ctx.route_web_socket('**/*',lambda ws:ws.close())
    if '--cycles' in sys.argv or '--mixed' in sys.argv:
        ctx.add_init_script(TIMER_PROBE)
    page=ctx.new_page()
    errors=[]
    page.on('pageerror',lambda e: errors.append(str(e)[:150]))
    page.set_default_timeout(90000)
    start=MOCK.index("messages:[")+len('messages:')
    end=MOCK.index('}];',start)
    data="""Array.from({length:N},(_,i)=>({id:'entry'+i,role:i%2?'assistant':'user',
        text:i%2?'## अभ्यास '+i+'\\n\\nपहले एक पाठ पढ़ें, फिर प्रश्न हल करें।':'सवाल '+i,
        timestamp:1700000000000+i*5000}))"""
    if '--mixed' in sys.argv:
        data+=r""".map((m,i)=>{
            m.timestamp+=i*3600000
            if(i%8===1) m.text+='\n\n- फ़ाइल `नमूना_'+i+'.pdf`\n- परीक्षण\n\n```js\n'+('abcd'.repeat(70))+'\n```'
            if(i%8===3) m.text+='\n\n'+('अभ्यास में छोटे वाक्य लिखिए। '.repeat(16))
            if(i%8===5) return {...m,text:'internal note',steps:[{id:'response'+i,type:'response',content:m.text}]}
            return m
        })"""
    page.add_init_script('const N='+str(size)+';'+MOCK[:start]+data+MOCK[end:])
    now=perf_counter()
    page.goto(ORIGIN+'/index.html')
    page.get_by_text('Skip tour',exact=True).first.click()
    if size:
        page.wait_for_selector('[data-jasmine-msg-id=entry'+str(size-1)+']',state='attached')
    else:
        page.wait_for_selector('textarea[placeholder*="Jasmine"]')
    elapsed=perf_counter()-now
    feed=page.locator('.jchat-scroll')
    page.wait_for_timeout(950)
    print(size,'mount s',round(elapsed,2),'rendered',page.locator('[data-jasmine-msg-id]').count(),flush=True)
    field=page.locator('textarea[placeholder*="Jasmine"]')
    assert page.locator('[data-jasmine-msg-id]').count()==size
    if '--mixed' in sys.argv:
        assert page.locator('[data-jasmine-msg-id=entry1] pre').count()
        step=page.locator('[data-jasmine-msg-id=entry5]').text_content()
        assert 'अभ्यास 5' in step and 'internal note' not in step
        check_cycles(ctx,page)
        assert not errors and feed.evaluate('e=>e.scrollWidth<=e.clientWidth+1'),errors
        print('PASS mixed history, lists, code, steps, Hindi draft',size,flush=True)
        ctx.close()
        return
    if '--cycles' in sys.argv:
        if size:
            check_cycles(ctx,page)
        else:
            field.fill('खाली चैट')
            assert field.input_value()=='खाली चैट' and not page.evaluate('!!window.req')
        assert not errors,errors
        print('PASS synthetic history',size,flush=True)
        ctx.close()
        return
    if '--audit' in sys.argv:
        # Count actual work on a local action separately from mounting the chat.
        page.evaluate('''()=>{
            window.dividers=0
            const orig=window.JasmineChatContext.formatChatDateDivider
            window.JasmineChatContext.formatChatDateDivider=(...args)=>{window.dividers++;return orig(...args)}
        }''')
        target=page.locator('[data-jasmine-msg-id=entry'+str(size-2)+']')
        def timed(label,op):
            start=perf_counter()
            op()
            page.evaluate('()=>new Promise(ok=>requestAnimationFrame(()=>requestAnimationFrame(()=>ok(1))))')
            print(label,round(1000*(perf_counter()-start)),'ms, date calls',page.evaluate('dividers'),flush=True)
        timed('copy',lambda:target.locator('button[title="Copy message"]').click())
        assert page.evaluate("window.clip")=='सवाल '+str(size-2)
        timed('edit',lambda:target.get_by_text('Edit',exact=True).click())
        edit=target.locator('.jmsg-edit-ta')
        timed('edit typing',lambda:edit.fill('नमूना'))
        assert edit.input_value()=='नमूना'
        edit.press('Escape')
        assert not edit.count()
        timed('composer',lambda:field.fill('लिखना'))
        page.wait_for_timeout(250)
        assert not page.evaluate('!!window.req') and not errors,errors
        assert field.input_value()=='लिखना'
        assert page.evaluate('dividers')==0,'date labels recalculated on local input'
        print('PASS local actions without Send',size,flush=True)
        ctx.close()
        return
    field.fill('अभ्यास')
    page.wait_for_timeout(200)
    t=perf_counter()
    page.keyboard.insert_text(' ड्राफ़्ट')
    page.evaluate('()=>new Promise(ok=>requestAnimationFrame(()=>requestAnimationFrame(()=>ok(1))))')
    key=perf_counter()-t
    times=[round(key*1000)]
    for char in (' क',' ख'):
        start=perf_counter()
        page.keyboard.insert_text(char)
        page.evaluate('()=>new Promise(ok=>requestAnimationFrame(()=>requestAnimationFrame(()=>ok(1))))')
        times.append(round((perf_counter()-start)*1000))
    print('three inputs ms',times,flush=True)
    assert field.input_value()=='अभ्यास ड्राफ़्ट क ख'
    field.fill('अभ्यास ड्राफ़्ट')
    page.locator('.jview-toggle').first.click()
    page.wait_for_timeout(700)
    assert field.input_value()=='अभ्यास ड्राफ़्ट'
    feed.evaluate("e=>e.scrollTop=e.scrollHeight/2")
    page.wait_for_timeout(450)
    # Measure the actual message in view. When skipped blocks above it acquire
    # real heights, the same message no longer has the same document offset.
    assert page.locator('.jhistory-block').count()==(size+23)//24
    marker=feed.evaluate_handle("""e=>{
        const top=e.getBoundingClientRect().top
        const g=[...e.children].find(n=>n.getBoundingClientRect().bottom>top)
        const card=[...g.querySelectorAll('[data-jasmine-msg-id]')].find(n=>n.getBoundingClientRect().bottom>top)
        const rect=card.getBoundingClientRect()
        return {card,delta:rect.top-top,y:e.scrollTop,id:card.dataset.jasmineMsgId,offset:rect.top-top+e.scrollTop}
    }""")
    t=perf_counter()
    page.locator('.jmap-btn').click()
    find=page.locator('.jreader-dialog input')
    find.wait_for()
    opened=perf_counter()-t
    print(size,'input+2 frames ms',round(key*1000),'map ms',round(opened*1000),
          'map rows',page.locator('.jmap-list button').count(),flush=True)
    assert page.locator('.jmap-list button').count()==60
    assert str(size) in page.locator('.jmap-pages').inner_text()
    page.locator('.jmap-pages button').last.click()
    assert '61–120' in page.locator('.jmap-pages').inner_text()
    find.fill('अभ्यास '+str(size-1))
    assert page.locator('.jmap-list button').count()==1
    target=size//2+61
    find.fill('अभ्यास '+str(target))
    find.press('Enter')
    page.wait_for_timeout(500)
    assert page.locator('[data-jasmine-msg-id=entry'+str(target)+'] h2').evaluate(
        'n=>{const r=n.getBoundingClientRect(),f=n.closest(".jchat-scroll").getBoundingClientRect();return r.top>=f.top-1&&r.bottom<=f.bottom}'), 'jump to heading'
    page.locator('.jmap-btn').click()
    find.fill('सवाल 0')
    page.locator('.jmap-list button').first.click()
    page.wait_for_timeout(200)
    assert feed.evaluate('e=>e.scrollTop')<250
    page.locator('.jmap-btn').click()
    page.locator('.jmap-back').click()
    page.wait_for_timeout(350)
    drift=marker.evaluate("""m=>{
        const feed=m.card.closest('.jchat-scroll')
        const y=m.card.getBoundingClientRect().top-feed.getBoundingClientRect().top
        return {id:m.card.dataset.jasmineMsgId, original:m.id,delta:y-m.delta,
          scroll:feed.scrollTop-m.y,changeAbove:y+feed.scrollTop-m.offset}
    }""")
    marker.dispose()
    print('restored',drift,flush=True)
    assert drift['id']==drift['original'] and abs(drift['delta'])<3,drift
    assert abs(drift['scroll']-drift['changeAbove'])<10,drift
    page.locator('.jaa-btn').click()
    page.locator('.jreader-dialog').get_by_text('21 px',exact=True).click()
    page.keyboard.press('Escape')
    page.wait_for_timeout(380)
    original=page.locator('[data-jasmine-msg-id="'+drift['original']+'"]')
    def visible(e):
        return e.evaluate("""n=>{const r=n.getBoundingClientRect(),f=n.closest('.jchat-scroll').getBoundingClientRect()
            return r.bottom>f.top-12 && r.top<f.bottom}""")
    # The first card may now be partially clipped. The next card should still be in view.
    neighbor=page.locator('[data-jasmine-msg-id=entry'+str(int(drift['id'][5:])+1)+']')
    assert visible(original) or visible(neighbor),'reading size anchor'
    page.set_viewport_size({'width':740,'height':600})
    page.wait_for_timeout(650)
    assert visible(original) or visible(neighbor),'resize anchor'
    assert feed.evaluate('e=>e.scrollWidth<=e.clientWidth+1')
    page.locator('.jmap-btn').click()
    find.fill('अभ्यास '+str(size-1))
    find.press('Enter')
    page.wait_for_timeout(550)
    last=page.locator('[data-jasmine-msg-id=entry'+str(size-1)+'] h2')
    assert visible(last),'last heading after resize'
    assert not page.evaluate('!!window.req') and not errors,errors
    assert field.input_value()=='अभ्यास ड्राफ़्ट'
    print(size,'PASS scroll, location, draft, Aa, resize, last heading, no Send. JS heap MiB',
          page.evaluate('Math.round(performance.memory.usedJSHeapSize/1048576)'),flush=True)
    ctx.close()

if __name__=='__main__':
    read=assets()
    with sync_playwright() as pw:
        browser=pw.chromium.launch(headless=True,args=['--disable-background-networking','--disable-gpu','--enable-precise-memory-info'])
        try:
            for size in ([6000] if '--audit' in sys.argv else [0,1] if '--cycles' in sys.argv else [500,5000]):
                measure(size,browser,read)
        finally:
            browser.close()
