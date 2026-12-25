"""Run inside interface_ui's offline Chromium fixture. No private profile or provider."""
from pathlib import Path


def check_planner(page):
    root = Path(__file__).resolve().parents[1]
    field = page.locator('textarea[placeholder*="Jasmine"]')
    field.fill('नमूना draft')
    sends = page.evaluate("calls.filter(x=>x==='chat:send-text').length")
    for width, height in [(1366,768),(740,600)]:
        page.set_viewport_size(dict(width=width,height=height))
        page.wait_for_timeout(500)
        page.locator('.jattach-trigger').click()
        page.get_by_role('menuitem',name='Task Planner').click()
        dialog = page.locator('dialog.jplan')
        dialog.wait_for()
        dialog.locator('#jp-goal').fill('A फिर B फिर C')
        dialog.locator('[data-plan]').click()
        dialog.locator('[data-next]').click()
        dialog.locator('[data-pause]').click()
        assert dialog.locator('[data-next]').is_disabled()
        dialog.locator('#jp-goal').fill('A फिर D फिर C')
        dialog.locator('[data-plan]').click()
        assert dialog.locator('[data-next]').is_disabled()
        assert '1 / 3' in dialog.locator('[data-position]').inner_text()
        dialog.locator('[data-pause]').click()
        assert 'D' in dialog.locator('[aria-current=step]').inner_text()
        dialog.locator('[data-prev]').click()
        assert 'A' in dialog.locator('[aria-current=step]').inner_text()
        assert page.evaluate("calls.filter(x=>x==='chat:send-text').length")==sends
        # Read-only worker fixture: a late success after pause must not advance.
        page.evaluate("""() => {
          window.beforeGuide=window.electronAPI;
          window.guideSteps=[];
          window.electronAPI={...beforeGuide,invoke:(channel,payload)=>{
            if(!payload?.plannerGuide) return beforeGuide.invoke(channel,payload);
            guideSteps.push(payload);
            if(payload.plannerGuide==='cancel')return Promise.resolve({ok:true});
            return new Promise(resolve=>{window.finishGuide=()=>resolve({ok:true,localOnly:true,guideShown:true})});
          }};
        }""")
        dialog.locator('#jp-goal').fill('/guide "Calculator" "Seven" then /guide "Calculator" "Eight"')
        dialog.locator('[data-plan]').click()
        assert dialog.locator('[data-point]').is_hidden()
        dialog.locator('[data-pause]').click()
        dialog.locator('[data-point]').click()
        dialog.locator('[data-pause]').click()
        page.evaluate('finishGuide()')
        assert '0 / 2' in dialog.locator('[data-position]').inner_text()
        dialog.locator('[data-pause]').click()
        dialog.locator('[data-point]').click()
        page.evaluate('finishGuide()')
        assert '1 / 2' in dialog.locator('[data-position]').inner_text()
        assert page.evaluate("guideSteps.map(g=>g.plannerGuide)")==['show','cancel','show']
        assert page.evaluate("guideSteps[0].requestId===guideSteps[1].requestId && guideSteps[2].requestId!==guideSteps[0].requestId")
        page.evaluate("() => { window.electronAPI=beforeGuide; }")
        dialog.locator('[data-sample]').click()
        assert dialog.locator('ol li').count()==3
        names = [f'sample-{i}.txt' for i in range(10)]
        dialog.locator('#jp-names').fill('\n'.join(names))
        files = [dict(name=n,mimeType='text/plain',buffer=b'sample') for n in names[:-1]]
        files.append(dict(name=names[-1],mimeType='text/plain',buffer=b''))
        with page.expect_file_chooser() as chooser:
            dialog.locator('[data-pick]').click()
        chooser.value.set_files(files)
        dialog.get_by_text('9 पूरी, 1 बाकी',exact=False).first.wait_for()
        assert 'बाकी · sample-9.txt' in dialog.locator('[data-result]').inner_text()
        assert dialog.evaluate('e=>e.scrollWidth<=e.clientWidth+1 && e.getBoundingClientRect().bottom<=innerHeight')
        page.screenshot(path=str(root/'output'/f'316-planner-{width}.png'))
        dialog.locator('[data-mode=list]').click()
        dialog.locator('#jp-list').fill('\n'.join(names+names))
        dialog.locator('[data-list]').click()
        assert '10 सूची में मिले' in dialog.locator('[data-result]').inner_text()
        dialog.locator('#jp-goal').fill('शायद version 3.20.0')
        assert not dialog.locator('[data-stage]').is_visible()
        dialog.locator('[data-plan]').click()
        dialog.locator('[data-fact]').click()
        dialog.get_by_text('अपुष्ट',exact=False).first.wait_for()
        dialog.locator('#jp-goal').fill('Version 3.20.0')
        dialog.locator('[data-plan]').click()
        dialog.locator('[data-fact]').click()
        dialog.get_by_text('पुष्टि हुई',exact=False).first.wait_for()
        dialog.locator('#jp-goal').fill('Synthetic fact')
        dialog.locator('[data-plan]').click()
        dialog.locator('#jp-source').set_input_files(dict(name='sample.md',mimeType='text/plain',buffer=b'Header\nSynthetic fact'))
        dialog.get_by_text('स्रोत में मिला',exact=False).wait_for()
        if width==1366:
            page.keyboard.press('Escape')
        else:
            page.evaluate("window.dispatchEvent(new Event('jasmine-reader-lock'))")
        dialog.wait_for(state='detached')
        assert field.input_value()=='नमूना draft'
    assert page.evaluate("calls.filter(x=>x==='chat:send-text').length") == sends
    field.fill('')
    page.set_viewport_size(dict(width=1920,height=1020))
    page.wait_for_timeout(600)
    print('PASS #24/#25 Planner, 9/10 files, list, uncertain fact, local version, draft, Esc, lock and no Send at two widths',flush=True)
