"""J20/J21 mobile visibility checks with an isolated browser and fake laptop."""
import json
import sys
from pathlib import Path

from playwright.sync_api import expect, sync_playwright


PWA = Path(__file__).resolve().parents[1] / 'source/electron/pwa'
ORIGIN = 'http://localhost:18765'
FIELDS = {'note': 'new-note', 'task': 'new-task', 'reminder': 'rem-title'}


def check_notices(browser):
    context = browser.new_context(
        viewport={'width': 390, 'height': 844}, is_mobile=True, has_touch=True,
        service_workers='block',
    )
    assets = {ORIGIN + '/remote/' + f.name: f for f in PWA.iterdir() if f.is_file()}
    assets[ORIGIN + '/remote'] = PWA / 'index.html'

    def serve(route):
        asset = assets.get(route.request.url.split('?')[0])
        if asset:
            route.fulfill(path=asset)
        else:
            route.abort()

    context.route('**/*', serve)
    context.add_init_script("""
        localStorage.setItem('jasmine_remote_cfg_v1', JSON.stringify({
            serverUrl: location.origin, token: 'd'.repeat(48),
            deviceSession: 'fixture', autoSpeak: false
        }));
        window.spoken = [];
        Object.defineProperty(window, 'speechSynthesis', {value: {
            speak(u) { spoken.push(u.text); u.onend?.(); }, cancel() {}
        }});
    """)
    sockets = []
    reject_saves = True
    workspace = dict(ok=True, activeChatId='A', activeChatTitle='Example',
                     revision=1, organizationRevision=1, projects=[], chats=[])

    def connect(socket):
        sockets.append(socket)

        def respond(raw):
            request = json.loads(raw)
            if request['type'] == 'auth':
                socket.send(json.dumps(dict(type='authenticated', success=True,
                                            workspace=workspace, history=[])))
            elif request['type'] == 'pc_action':
                action = request['action']
                reply = dict(type='pc_action_result', id=request['id'], ok=True, action=action)
                if action == 'list_workspace':
                    reply.update(workspace)
                elif reject_saves and action.startswith('add_'):
                    reply.update(ok=False, error='Save failed <sample>')
                socket.send(json.dumps(reply))

        socket.on_message(respond)

    context.route_web_socket('**/ws', connect)
    page = context.new_page()
    errors = []
    page.on('pageerror', lambda error: errors.append(str(error)))
    page.goto(ORIGIN + '/remote')
    expect(page.locator('#workspace-label')).to_have_text('Example')
    page.click('#tab-control')

    def save(name, expected):
        field = page.locator('#input-' + FIELDS[name])
        error = page.locator('#' + name + '-error')
        if expected:
            field.fill('Draft ' + name)
        page.click('#add-' + name + '-form button')
        if expected:
            expect(error).to_have_text(expected)
            expect(error).to_be_in_viewport()
            expect(field).to_have_value('Draft ' + name)
        else:
            expect(field).to_have_value('')
            expect(error).to_be_hidden()

    for name in FIELDS:
        save(name, 'Save failed <sample>')
    expect(page.locator('#panel-control [role=alert]:visible')).to_have_count(3)
    notices = page.locator('#reminder-notices')

    def remind(key):
        sockets[0].send(json.dumps(dict(type='reminder', item=dict(id=key),
                                         speak=True, message='Timer ' + key)))

    remind('one')
    remind('one')
    remind('two')
    expect(notices.locator('button')).to_have_count(2)
    expect(notices).to_contain_text('Timer one')
    expect(notices).to_be_in_viewport()
    expect(page.locator('#reminder-error')).to_be_visible()
    assert page.evaluate('spoken') == []
    reject_saves = False
    for name in FIELDS:
        save(name, None)
    for tab in ('talk', 'files', 'screen', 'control'):
        page.click('#tab-' + tab)
        expect(notices).to_be_in_viewport()
    notices.locator('button').first.click()
    expect(notices).not_to_contain_text('Timer two')
    expect(notices).to_contain_text('Timer one')
    notices.locator('button').click()
    expect(notices).to_be_hidden()
    page.click('#tab-talk')
    composer=page.locator('#chat-input')
    composer.fill('पढ़ाई की योजना')
    layout_errors=[]
    for width,height in [(320,568),(390,420),(740,360),(360,300)]:
        page.set_viewport_size(dict(width=width,height=height))
        for tab in ('files','screen','control','talk'):
            page.click('#tab-'+tab)
            page.wait_for_timeout(110)
            overflow=page.locator('#panel-'+tab).evaluate("e=>Math.max(e.scrollWidth-e.clientWidth,document.body.scrollWidth-innerWidth)")
            if overflow>2:layout_errors.append((tab,width,'overflow',overflow))
        expect(composer).to_have_value('पढ़ाई की योजना')
        for item in ('#chat-input','#btn-send','#btn-menu'):
            if not page.locator(item).evaluate("""e=>{const r=e.getBoundingClientRect()
                return r.left>=0&&r.right<=innerWidth+1&&r.top>=0&&r.bottom<=innerHeight+1&&
                    e.contains(document.elementFromPoint(r.left+r.width/2,r.top+r.height/2))}"""):
                layout_errors.append((width,item))
        if '--shots' in sys.argv:
            page.screenshot(path=PWA.parents[2]/'output'/('ui2e-mobile-'+str(width)+'.png'))
    assert not layout_errors,layout_errors
    composer.fill('')
    page.set_viewport_size(dict(width=390,height=844))
    print('PASS Mobile four tabs at four sizes, toolbar hit testing and Hindi draft')
    page.click('#btn-menu')
    page.click('#btn-speak-toggle')
    page.keyboard.press('Escape')
    remind('three')
    remind('three')
    expect(notices).to_contain_text('Timer three')
    expect(notices).to_be_in_viewport()
    page.click('#tab-control')
    assert page.evaluate('spoken') == ['Timer three']
    page.click('#tab-talk')
    composer.fill('वापसी का अधूरा सवाल')
    sockets[0].close(code=1011)
    expect(page.locator('#btn-reconnect')).to_be_visible()
    expect(page.locator('#btn-reconnect')).to_be_hidden(timeout=7500)
    expect(composer).to_have_value('वापसी का अधूरा सवाल')
    assert len(sockets)==2
    page.click('#tab-control')
    print('PASS automatic mobile reconnect and composer draft')
    # A policy close leaves the socket offline even on slow test machines.
    sockets[-1].close(code=1008)
    expect(page.get_by_text('Approval Needed')).to_be_visible()
    for name in FIELDS:
        save(name, 'Not connected to laptop')
    assert not errors, errors
    context.close()
    print('J20/J21 passed: three failed saves, retries, offline drafts, four tabs, dedup and voice.')


if __name__ == '__main__':
    with sync_playwright() as playwright:
        chrome = playwright.chromium.launch(
            channel='chrome', headless=True,
            args=['--mute-audio', '--disable-background-networking',
                  '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost'],
        )
        try:
            check_notices(chrome)
        finally:
            chrome.close()
