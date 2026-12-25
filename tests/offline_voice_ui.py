"""Synthetic microphone and voice IPC. All external requests blocked by interface_ui."""
from pathlib import Path

def check_voice(page):
    field=page.locator('textarea[placeholder*="Jasmine"]')
    field.fill('normal chat draft')
    page.set_viewport_size(dict(width=740,height=600))
    page.wait_for_timeout(450)
    page.locator('.jattach-trigger').click()
    page.get_by_role('menuitem',name='Local AI').click()
    dialog=page.locator('dialog.jlocal')
    panel=dialog.locator('.jv-local')
    before=page.evaluate("calls.filter(x=>x.startsWith('chat:')||x==='local-ai:request').length")
    page.evaluate("""()=>{
      const old=window.AudioContext;
      const original=navigator.mediaDevices.getUserMedia;
      window.restoreMic=()=>{window.AudioContext=old;navigator.mediaDevices.getUserMedia=original};
      window.stoppedTracks=0;
      navigator.mediaDevices.getUserMedia=async()=>({getTracks:()=>[{stop:()=>window.stoppedTracks++}]});
      window.AudioContext=class {
        sampleRate=16000;
        async resume(){}
        async close(){}
        createBuffer(n,size,hz){
          if(n!==1 || size!==2 || hz!==22050)throw Error();
          return {getChannelData:()=>new Float32Array(size)}
        }
        createBufferSource(){return {connect(){},disconnect(){},start(){window.played=true;this.onended()}}}
        createMediaStreamSource(){return {connect(){},disconnect(){}}}
        createScriptProcessor(){
          return {connect(){this.onaudioprocess({inputBuffer:{getChannelData:()=>new Float32Array(4000)}})},disconnect(){}}
        }
      }
    }""")
    dialog.locator('[data-mode=voice]').click()
    panel.get_by_text('इस भाषा की स्थानीय आवाज़ नहीं मिली',exact=False).wait_for()
    panel.locator('[data-mic]').click()
    panel.locator('[data-end]').click()
    panel.get_by_text('टेक्स्ट जाँचकर',exact=False).wait_for()
    assert panel.locator('[data-word]').input_value()=='समय बताओ'
    assert page.evaluate("stoppedTracks===1 && !vops.includes('run')")
    panel.locator('[data-word]').fill('बारह जोड़ पाँच')
    panel.locator('[data-go]').click()
    panel.get_by_text('17',exact=True).wait_for()
    assert panel.locator('[data-say]').is_disabled()
    panel.locator('summary').click()
    panel.locator('[data-alias]').fill('छोटा नाम')
    panel.locator('[data-value]').fill('स्थानीय नमूना')
    panel.locator('[data-add]').click()
    panel.locator('[data-entries] button').wait_for()
    assert dialog.evaluate('d=>d.scrollWidth<=d.clientWidth+1 && d.getBoundingClientRect().bottom<=innerHeight')
    page.screenshot(path=str(Path(__file__).resolve().parents[1]/'output/320-dictionary.png'))
    panel.locator('[data-word]').fill('छोटा नाम')
    panel.locator('[data-go]').click()
    panel.locator('[data-answer]').get_by_text('स्थानीय नमूना',exact=True).wait_for()
    panel.locator('[data-say]').click()
    panel.get_by_text('आवाज़ पूरी हुई।',exact=True).wait_for()
    assert page.evaluate("played && vops.includes('speak')")
    panel.locator('[data-entries] button').click()
    assert page.evaluate("!vops.includes('remove')")
    panel.get_by_text('हटाना पक्का करें').click()
    panel.locator('[data-entries] button').wait_for(state='detached')
    page.set_viewport_size(dict(width=1366,height=768))
    page.wait_for_timeout(350)
    panel.locator('summary').click()
    panel.locator('[data-mic]').click()
    panel.locator('[data-end]').wait_for()
    panel.locator('[data-cancel]').click()
    assert panel.locator('[data-word]').input_value()=='छोटा नाम'
    panel.locator('[data-mic]').click()
    panel.locator('[data-end]').wait_for()
    page.evaluate("window.dispatchEvent(new Event('jasmine-reader-lock'))")
    dialog.wait_for(state='detached')
    assert page.evaluate("stoppedTracks===3 && vops.filter(x=>x==='listen').length===1")
    page.evaluate("restoreMic()")
    assert field.input_value()=='normal chat draft'
    assert before==page.evaluate("calls.filter(x=>x.startsWith('chat:')||x==='local-ai:request').length")
    field.fill('')
    page.set_viewport_size(dict(width=1920,height=1020))
    page.wait_for_timeout(500)
    print('PASS #33 and #29 synthetic mic, transcript review, offline text, dictionary, lock and no cloud',flush=True)
