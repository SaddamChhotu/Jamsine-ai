"""Synthetic scans with a local scikit-image sample. No personal documents."""
from pathlib import Path
from tempfile import TemporaryDirectory
from PIL import Image, ImageDraw
import pymupdf
import skimage
from playwright.sync_api import sync_playwright


def check(folder):
    image = Image.new('RGB', (800, 1100), 'white')
    ImageDraw.Draw(image).rectangle((200, 220, 599, 659), fill='navy')
    image.save(folder/'scan.png')
    with pymupdf.open() as doc:
        for word in ('First', 'Second'):
            doc.new_page(width=200, height=300).insert_text((20, 60), word)
        doc.save(folder/'pages.pdf')
    with sync_playwright() as pw:
        browser = pw.chromium.launch(channel='chrome', args=['--allow-file-access-from-files','--disable-background-networking','--host-resolver-rules=MAP * ~NOTFOUND'])
        tab = browser.new_page(viewport={'width':1100, 'height':800})
        tab.route('https://**',lambda route:route.abort())
        tab.route('http://**',lambda route:route.abort())
        tab.add_init_script("window.documentsTool={onVoice:fn=>window.simulateVoice=fn}")
        tab.set_default_timeout(9000)
        errors=[]
        tab.on('pageerror', lambda err: errors.append(str(err)))
        tab.on('console',lambda msg: print(msg.text[:150]) if msg.type=='error' else None)
        tab.goto((Path(__file__).resolve().parents[1]/'source/electron/services/documents/index.html').as_uri())
        tab.evaluate("delete window.documentsTool")
        def save(ext):
            tab.select_option('#format',ext.upper())
            tab.click('#prepare')
            with tab.expect_download() as output:
                tab.click('#save')
            dest=folder/('out.'+ext)
            output.value.save_as(dest)
            print(ext, dest.stat().st_size)
            return dest
        tab.set_input_files('#file',folder/'scan.png')
        tab.wait_for_selector('#view')
        tab.click('#detect')
        tab.locator('#status').filter(has_text='चेहरा नहीं मिला').wait_for(timeout=25000)
        rect=tab.locator('#view').bounding_box()
        def move(x,y):
            tab.mouse.move(rect['x']+x*rect['width'],rect['y']+y*rect['height'],steps=5)
        move(.26,.21)
        tab.mouse.down()
        move(.74,.59)
        tab.mouse.up()
        tab.fill('#w','200')
        tab.fill('#h','220')
        tab.fill('#kb','20')
        for ext in ('jpg','png'):
            dest=save(ext)
            assert 0<dest.stat().st_size<=20000
            with Image.open(dest) as out:
                assert out.size==(200,220) and abs(out.info['dpi'][0]-300)<1
                assert out.convert('RGB').getextrema()[0][1]<20
        tab.click('#photo')
        with pymupdf.open(save('pdf')) as doc:
            assert len(doc)==1 and abs(doc[0].rect.width*25.4/72-35)<0.1
            assert doc[0].get_images()[0][2:4]==(413,531)
        tab.fill('#kb','1')
        tab.click('#prepare')
        tab.locator('#status').filter(has_text='सीमा').wait_for()
        assert tab.is_disabled('#save')
        tab.set_input_files('#file',folder/'pages.pdf')
        tab.locator('#page').filter(has_text='/ 2').or_(tab.locator('#status').filter(has_text='नहीं खुली')).wait_for()
        print(tab.inner_text('#page'),tab.inner_text('#status'),errors)
        tab.click('#next')
        tab.locator('#page').filter(has_text='2 / 2').wait_for()
        tab.click('#rotate')
        tab.click('#all')
        tab.fill('#kb','')
        with Image.open(save('jpg')) as out:
            assert out.width>out.height and out.getextrema()[0][0]<50
        tab.click('#clear')
        assert tab.is_hidden('#view') and tab.is_disabled('#save') and not errors
        Image.effect_noise((500,500),60).convert('RGB').save(folder/'noise.png')
        tab.set_input_files('#file',folder/'noise.png')
        tab.wait_for_selector('#view')
        tab.fill('#kb','50')
        reduced=save('jpg')
        assert 10000<reduced.stat().st_size<=50000
        with Image.open(reduced) as im:
            assert im.size==(500,500)
        portrait=Image.open(Path(skimage.__file__).parent/'data'/'astronaut.png').crop((151,32,301,214))
        sheet=Image.new('RGB',(850,1100),'white')
        for count,x in enumerate([610,90],1):
            sheet.paste(portrait,(x,130))
            sheet.save(folder/'sample.png')
            tab.set_input_files('#file',folder/'sample.png')
            tab.locator('#info').filter(has_text='850 × 1100').wait_for()
            tab.evaluate("window.simulateVoice({action:'detect'})")
            expected='फोटो चुनी गई' if count==1 else 'कई चेहरे मिले'
            tab.locator('#status').filter(has_text=expected).wait_for(timeout=30000)
            print(expected)
            if count==1:
                tab.evaluate("window.simulateVoice({action:'size',w:200,h:230,unit:'px',kb:50})")
                with Image.open(save('jpg')) as out:
                    assert out.size==(200,230) and out.getpixel((100,115))!=(255,255,255)
            tab.click('#clear')
        assert not errors
        browser.close()


if __name__=='__main__':
    import sys
    if hasattr(sys.stdout, 'reconfigure'):
        sys.stdout.reconfigure(encoding='utf-8')
    with TemporaryDirectory() as tmp:
        check(Path(tmp))
