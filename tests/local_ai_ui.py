"""Offline UI. Synthetic Ollama response only. No provider, profile or mic."""
def check_local_ai(page):
    field=page.locator('textarea[placeholder*="Jasmine"]')
    field.fill('normal draft')
    sent=page.evaluate("calls.filter(x=>x==='chat:send-text').length")
    page.locator('.jattach-trigger').click()
    page.get_by_role('menuitem',name='Local AI').click()
    dialog=page.locator('dialog.jlocal')
    dialog.wait_for()
    dialog.locator('textarea').fill('private sample')
    dialog.locator('[data-run]').click()
    dialog.locator('[data-answer]').wait_for()
    assert '<b>offline</b>' in dialog.locator('[data-answer]').inner_text()
    assert not dialog.locator('b').count()
    assert page.evaluate("!JSON.stringify(localStorage).includes('private sample')")
    for mode in ['plan','draft']:
        dialog.locator('[data-mode='+mode+']').click()
        dialog.locator('[data-sample]').click()
        dialog.locator('[data-run]').click()
        dialog.locator('[data-answer]').wait_for()
        assert dialog.locator('[data-answer]').inner_text()==mode
    page.set_viewport_size(dict(width=740,height=600))
    page.wait_for_timeout(350)
    assert dialog.evaluate('d=>d.scrollWidth<=d.clientWidth+1 && d.getBoundingClientRect().bottom<=innerHeight')
    from pathlib import Path
    page.screenshot(path=str(Path(__file__).resolve().parents[1]/'output/319-local.png'))
    page.keyboard.press('Escape')
    dialog.wait_for(state='detached')
    page.locator('.jmodel-trigger').click()
    page.locator('.jmodel-menu .jproviders button').filter(has_text='My PC').click()
    page.locator('.jlocal-open').click()
    dialog.wait_for()
    assert dialog.locator('textarea').input_value()==''
    page.evaluate("window.dispatchEvent(new Event('jasmine-reader-lock'))")
    dialog.wait_for(state='detached')
    assert field.input_value()=='normal draft'
    assert page.evaluate("calls.filter(x=>x==='chat:send-text').length")==sent
    field.fill('')
    page.set_viewport_size(dict(width=1920,height=1020))
    page.wait_for_timeout(550)
    print('PASS #54 My PC, isolated input, local panel, plan, draft, lock and no Send',flush=True)
