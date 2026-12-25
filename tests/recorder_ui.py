"""A real recorder engine with a synthetic profile. No external window, model or keyboard hook."""
from pathlib import Path
import json
import tempfile
import subprocess


def check_recorder(page):
    root = Path(__file__).resolve().parents[1]
    field = page.locator('textarea[placeholder*="Jasmine"]')
    sent = page.evaluate("calls.filter(x=>x==='chat:send-text').length")
    field.fill('kept only in composer')
    modal = page.locator('dialog.jplan')
    pane = modal.locator('.jrec')

    def show():
        page.locator('.jattach-trigger').click()
        page.get_by_role('menuitem',name='Task Planner').click()
        modal.locator('[data-recorder]').click()
        pane.locator('select').wait_for()

    def click(label):
        pane.get_by_role('button',name=label,exact=True).click()

    def fit():
        assert modal.evaluate("e=>e.scrollWidth<=e.clientWidth+1 && e.getBoundingClientRect().bottom<=innerHeight")

    with tempfile.TemporaryDirectory() as d:
        with subprocess.Popen(['node',str(root/'tests/recorder-fixture.cjs'),d],stdin=subprocess.PIPE,
                              stdout=subprocess.PIPE,text=True,encoding='utf8') as proc:
            def recorder(data):
                assert 'kept only' not in str(data)
                proc.stdin.write(json.dumps(data)+'\n')
                proc.stdin.flush()
                return json.loads(proc.stdout.readline())

            page.expose_function('recorderFixture',recorder)
            page.set_viewport_size(dict(width=740,height=600))
            page.wait_for_timeout(400)
            show()
            click('● रिकॉर्डिंग शुरू करें')
            click('19 px')
            pane.get_by_text('1 / 20',exact=True).wait_for()
            click('Wide')
            pane.get_by_text('2 / 20',exact=True).wait_for()
            click('■ रोकें और देखें')
            pane.get_by_text('रिकॉर्डिंग बंद · जाँचें').wait_for()
            fit()
            page.screenshot(path=str(root/'output/318-review.png'))
            click('सूची मंज़ूर करके सेव करें')
            pane.locator('.jr-card').wait_for()
            page.keyboard.press('Escape')
            modal.wait_for(state='detached')
            show()
            click('सूची देखें')
            click('शुरुआती सेटिंग लगाएँ')
            click('शुरुआती स्थिति जाँचें')
            click('चरण 1 लागू करें')
            pane.get_by_text('रीप्ले · 1 / 2').wait_for()
            assert page.evaluate("JSON.parse(localStorage.jasmine_chat_reading_v1).size===19 && !JSON.parse(localStorage.jasmine_chat_reading_v1).wide")
            click('चरण 2 लागू करें')
            pane.get_by_text('सभी चरण पूरे हुए।').wait_for()
            assert page.evaluate("JSON.parse(localStorage.jasmine_chat_reading_v1).wide")
            click('वापस')
            click('सूची देखें')
            click('शुरुआती सेटिंग लगाएँ')
            click('शुरुआती स्थिति जाँचें')
            pane.get_by_text('रीप्ले · 0 / 2').wait_for()
            page.set_viewport_size(dict(width=1366,height=768))
            page.wait_for_timeout(400)
            click('चरण 1 लागू करें')
            pane.get_by_text('रुका हुआ',exact=True).wait_for()
            assert page.evaluate("JSON.parse(localStorage.jasmine_chat_reading_v1).size===17")
            click('फिर से खोलें')
            click('● रिकॉर्डिंग शुरू करें')
            pane.locator('.jr-options').wait_for()
            fit()
            page.screenshot(path=str(root/'output/318-record.png'))
            page.evaluate("""()=>{
              const input=document.createElement('input')
              input.type='password'
              document.querySelector('.jrec').append(input)
              input.focus()
            }""")
            pane.get_by_text('निजी इनपुट',exact=False).wait_for()
            click('फिर से खोलें')
            assert pane.locator('.jr-card').count()==1
            click('● रिकॉर्डिंग शुरू करें')
            pane.locator('.jr-options').wait_for()
            page.evaluate("window.dispatchEvent(new Event('jasmine-reader-lock'))")
            modal.wait_for(state='detached')
            page.wait_for_timeout(200)
            proc.stdin.close()
            assert proc.wait(timeout=5)==0
    assert field.input_value()=='kept only in composer'
    assert page.evaluate("calls.filter(x=>x==='chat:send-text').length")==sent
    field.fill('')
    page.set_viewport_size(dict(width=1920,height=1020))
    page.wait_for_timeout(600)
    print('PASS #46 record, stop, approve, preview, replay, resize refusal, private input, lock, no Send',flush=True)
