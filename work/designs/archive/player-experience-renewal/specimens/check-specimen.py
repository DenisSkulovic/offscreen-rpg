from pathlib import Path
from playwright.sync_api import sync_playwright
import json
HERE=Path(__file__).parent
HTML=(HERE/'experience-lab.html').read_text()
checks=[]
def check(x,name):
    assert x,name
    checks.append(name)
with sync_playwright() as p:
    b=p.chromium.launch(executable_path='/usr/bin/chromium',args=['--no-sandbox','--disable-dev-shm-usage'])
    for w in [320,375,768,1440]:
        page=b.new_page(viewport={'width':w,'height':900},reduced_motion='reduce')
        errors=[];page.on('pageerror',lambda e: errors.append(str(e)))
        page.set_content(HTML)
        for fixture in ['many','one','empty','draft','pending','error','large']:
            page.locator('#fixture').select_option(fixture)
            check(page.evaluate('document.documentElement.scrollWidth <= innerWidth'),f'{w} {fixture}: arrival fits')
            if fixture=='many':
                page.get_by_role('button',name='Choose a story').click()
                page.get_by_role('button',name='The Last Lantern The Quiet Witness').click()
                check(page.locator('.atmosphere').get_attribute('data-mood')=='cave',f'{w}: explicit story focus changes atmosphere')
                page.get_by_role('button',name='Enter story').click()
                check(page.get_by_role('heading',name='Into the darkness').is_visible(),f'{w}: explicit entry')
                page.get_by_role('button',name='Feel along the wall').click()
                check(page.get_by_role('button',name='Feel along the wall').is_disabled(),f'{w}: pending choices disabled')
                page.get_by_role('button',name='My Stories',exact=True).click()
                page.get_by_role('button',name='Beyond Kepler-186 The Archivist').click();page.get_by_role('button',name='Enter story').click()
                check(page.get_by_role('heading',name='A new generation').is_visible(),f'{w}: colony without protagonist')
                page.get_by_role('button',name='My Stories',exact=True).click();page.get_by_role('button',name='The Last Lantern The Quiet Witness').click();page.get_by_role('button',name='Enter story').click()
                check(page.get_by_role('button',name='Feel along the wall').is_disabled(),f'{w}: fixture pending preserved across switch')
                page.locator('#advance').click();page.locator('#advance').click()
                check(page.locator('.atmosphere').get_attribute('data-mood')=='snow',f'{w}: scene publication changes mood')
                page.locator('#advance').click()
                check(page.locator('.atmosphere').get_attribute('data-mood')=='field' and page.get_by_role('button',name='Offer to trade supplies').get_attribute('class')=='gold',f'{w}: differentiated choice on new scene')
                check(page.evaluate('document.documentElement.scrollWidth <= innerWidth'),f'{w}: play fits')
                page.get_by_role('button',name='Journal',exact=True).click();page.get_by_role('button',name='Into the darkness').click()
                check(page.get_by_text('Historical reading. Not the current situation.').is_visible() and page.locator('.choices').count()==0,f'{w}: history is inert')
                page.get_by_role('button',name='Back to Now').click();check(page.get_by_role('heading',name='The valley road').is_visible(),f'{w}: return to actual current fixture')
                page.locator('#noart').check();check(page.locator('.atmosphere').get_attribute('data-mood')=='neutral',f'{w}: neutral fallback');page.locator('#noart').uncheck()
                check(page.evaluate('getComputedStyle(document.querySelector(".atmosphere")).animationName')=='none',f'{w}: reduced motion')
                page.get_by_role('button',name='My Stories',exact=True).click();page.get_by_role('button',name='A Thousand Years of Rain The Archivist').click();page.get_by_role('button',name='Enter story').click()
                check(page.get_by_role('heading',name='The changing river').is_visible(),f'{w}: abstract story')
                page.locator('#retire').click();check(page.get_by_role('heading',name='Session unavailable').is_visible() and 'Thousand Years' not in page.locator('#space').inner_text(),f'{w}: retirement clears private specimen')
            if fixture=='empty':
                page.get_by_role('button',name='Begin a story').click();page.locator('#prompt').fill('A forest remembers the rain.');page.get_by_role('button',name='Begin story',exact=True).click();check(page.get_by_text('Fixture launch status unknown.',exact=False).is_visible(),f'{w}: launch uncertainty and no second submit')
            if fixture=='large':
                page.get_by_role('button',name='Choose a story').click();check(page.locator('.tile').count()==20,f'{w}: large fixture initially bounded');page.get_by_role('button',name='Load more').click();check(page.locator('.tile').count()==40 and page.evaluate('document.documentElement.scrollWidth <= innerWidth'),f'{w}: large fixture pagination fits')
        check(not errors,f'{w}: no browser JS errors')
        page.close()
    page=b.new_page(viewport={'width':1440,'height':900});page.set_content(HTML)
    page.get_by_role('button',name='Choose a story').click();page.get_by_role('button',name='Beyond Kepler-186 The Archivist').click();page.screenshot(path=str(HERE/'collection.png'),animations='disabled')
    page.get_by_role('button',name='Enter story').click();page.screenshot(path=str(HERE/'play.png'),animations='disabled')
    page.close();page=b.new_page(viewport={'width':375,'height':812});page.set_content(HTML);page.locator('#fixture').select_option('one');page.get_by_role('button',name='Continue story').click();page.screenshot(path=str(HERE/'narrow.png'),animations='disabled')
    page.close()
    page=b.new_page(viewport={'width':320,'height':800},forced_colors='active',reduced_motion='reduce')
    page.set_content(HTML);page.locator('#fixture').select_option('large');page.get_by_role('button',name='Choose a story').click()
    page.locator('.tile').nth(4).focus();page.keyboard.press('Enter')
    check(page.locator('.tile').nth(4).get_attribute('aria-pressed')=='true','keyboard selection works')
    check(page.locator('.tile').nth(4).evaluate('e=>e===document.activeElement'),'keyboard focus remains on selection')
    page.evaluate('document.documentElement.style.fontSize="32px"')
    check(page.evaluate('document.documentElement.scrollWidth<=innerWidth'),'320px enlarged root 200% plus forced colors fits')
    page.get_by_role('button',name='Load more').click()
    check(page.locator('.tile').nth(20).evaluate('e=>e===document.activeElement'),'pagination focuses first newly loaded item')
    page.close()
    b.close()
(HERE/'checks.json').write_text(json.dumps(checks,indent=2));print(f'{len(checks)} assertions passed')
