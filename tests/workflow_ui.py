"""Use the real workflow state machine in a fresh Node process for each synthetic IPC."""
import json
from pathlib import Path
import subprocess
import tempfile


def check_workflow(page):
    root = Path(__file__).resolve().parents[1]
    field = page.locator('textarea[placeholder*="Jasmine"]')
    field.fill('safe draft')
    sends = page.evaluate("calls.filter(x=>x==='chat:send-text').length")
    dialog = page.locator('dialog.jplan')
    pane = dialog.locator('.jflow')

    def click(label):
        pane.get_by_role('button', name=label, exact=True).click()

    def launch(goal=None):
        page.locator('.jattach-trigger').click()
        page.get_by_role('menuitem',name='Task Planner').click()
        if goal:
            dialog.locator('#jp-goal').fill(goal)
        dialog.locator('[data-workflow]').click()

    def fit():
        assert dialog.evaluate('e=>e.scrollWidth<=e.clientWidth+1 && e.getBoundingClientRect().bottom<=innerHeight')

    with tempfile.TemporaryDirectory() as folder:
        def request(cmd):
            result = subprocess.run(['node',str(root/'tests/workflow-fixture.cjs'),folder],
                                    input=json.dumps(cmd),capture_output=True,encoding='utf8',check=True)
            return json.loads(result.stdout)

        page.expose_function('workflowFixture',request)
        page.set_viewport_size(dict(width=740,height=600))
        page.wait_for_timeout(400)
        launch('जाँच करो फिर संदेश देखो')
        click('योजना से बनाएँ')
        pane.locator('input').first.fill('साप्ताहिक रिपोर्ट')
        assert pane.locator('select').count()==2
        click('ऊपर · 2')
        click('नीचे · 1')
        click('＋ चरण जोड़ें')
        click('हटाएँ · 3')
        click('＋ चरण जोड़ें')
        pane.locator('select').first.select_option('file')
        pane.locator('.jf-row input').first.fill('report.txt')
        pane.locator('select').last.select_option('note')
        pane.locator('.jf-row input').last.fill('अंतिम नोट')
        fit()
        click('सेव करें')
        click('संपादित करें')
        click('सेव करें')
        click('शुरू करें')
        click('चरण शुरू करें')
        picker = pane.locator('input[type=file]')
        picker.set_input_files(dict(name='report.txt',mimeType='text/plain',buffer=b''))
        pane.get_by_text('सही नाम वाली',exact=False).wait_for()
        picker.set_input_files(dict(name='report.txt',mimeType='text/plain',buffer=b'example'))
        pane.get_by_text('1 / 3 पूरे',exact=False).wait_for()
        click('चरण शुरू करें')
        pane.locator('textarea').wait_for()
        page.evaluate("window.dispatchEvent(new Event('jasmine-reader-lock'))")
        dialog.wait_for(state='detached')
        launch()
        click('यहीं से जारी रखें')
        pane.get_by_text('पिछला चरण',exact=False).wait_for()
        assert pane.locator('.jf-done').count()==1
        assert pane.locator('input[type=file]').count()==0
        fit()
        page.screenshot(path=str(root/'output/317-recovery.png'))
        click('रोकें और बदलें')
        pane.get_by_label('बाकी चरण 2').fill('/guide "Calculator" "Seven"')
        click('बदलाव सेव करके जारी रखें')
        pane.get_by_text('पहले पिछला परिणाम',exact=False).wait_for()
        pane.get_by_role('checkbox').check()
        click('बदलाव सेव करके जारी रखें')
        click('चरण शुरू करें')
        pane.get_by_role('button',name='लक्ष्य फिर जाँचें और दिखाएँ').wait_for()
        assert pane.locator('.jf-done').count()==1
        pane.locator('textarea').fill('Sent checked')
        click('मैंने जाँचा · पूरा हुआ')
        pane.get_by_text('2 / 3 पूरे',exact=False).wait_for()
        page.keyboard.press('Escape')
        page.set_viewport_size(dict(width=1366,height=768))
        page.wait_for_timeout(400)
        launch()
        click('यहीं से जारी रखें')
        click('चरण शुरू करें')
        pane.locator('textarea').fill('<b>safe text</b>')
        click('नोट सेव करें')
        pane.get_by_text('3 / 3 पूरे',exact=False).wait_for()
        assert '<b>safe text</b>' in pane.inner_text()
        assert pane.locator('b').count()==0
        fit()
        page.screenshot(path=str(root/'output/317-complete.png'))
        click('नया रन')
        click('वापस')
        click('नया रन')
        click('पहले चरण से नया रन बनाएँ')
        pane.get_by_text('रन 2 · 0 / 3 पूरे').wait_for()
        click('‹ Task Planner')
        page.keyboard.press('Escape')
        dialog.wait_for(state='detached')
        assert field.input_value()=='safe draft'
        assert page.evaluate("calls.filter(x=>x==='chat:send-text').length")==sends
        field.fill('')
        page.set_viewport_size(dict(width=1920,height=1020))
        page.wait_for_timeout(600)
    print('PASS #15/#45 Workflow save/edit, reorder, file check, lock, resume, note, explicit repeat, no Send at two widths',flush=True)
