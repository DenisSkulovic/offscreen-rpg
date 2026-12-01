from pathlib import Path
from playwright.sync_api import sync_playwright
import os
root=Path(__file__).resolve().parent
chromium=os.environ.get('CHROMIUM_BIN','/usr/bin/chromium')
with sync_playwright() as p:
 b=p.chromium.launch(executable_path=chromium,args=['--no-sandbox']); page=b.new_page(viewport={'width':1280,'height':900}); errors=[];page.on('pageerror',lambda e: errors.append(str(e)));page.set_content((root/'surface-lab.html').read_text())
 n=0
 for w in [1280,768,375,320]:
  page.set_viewport_size({'width':w,'height':900})
  for comp in ['editorial','rail','book']:
   for fixture,paras,choices in [('harbor',3,3),('abstract',2,2),('long',14,8)]:
    page.locator('#composition').select_option(comp);page.locator('#fixture').select_option(fixture);page.locator('#state').select_option('ready');page.evaluate("location.hash='now'");page.wait_for_selector('[data-source=current]');page.locator('#large').set_checked(fixture=='long')
    assert page.locator('[data-source=current] p').count()==paras
    assert page.locator('[data-choice]').count()==choices
    assert page.evaluate('document.documentElement.scrollWidth <= innerWidth'),(w,comp,fixture)
    n+=1
 page.locator('#large').uncheck();page.locator('#fixture').select_option('harbor');page.locator('#composition').select_option('editorial');page.locator('[data-choice]').first.click();assert page.evaluate('specimen.commandCount')==1;assert page.locator('[data-choice]:disabled').count()==3
 page.get_by_role('link',name='Journal',exact=True).click();page.wait_for_selector('[data-source=historical]');assert page.locator('[data-choice]').count()==0
 page.locator('#older').click();page.locator('[data-scene="980"]').click();assert '980' in page.locator('[data-source=historical]').inner_text();page.locator('#previous').click();assert '979' in page.locator('[data-source=historical]').inner_text();page.get_by_role('link',name='Return to Now').click();page.wait_for_selector('[data-source=current]');assert page.evaluate('specimen.commandCount')==1;assert page.locator('[data-choice]:disabled').count()==3
 for state in ['uncertain','offline','failed']:
  page.locator('#state').select_option(state);assert page.locator('[role=status]').count()==1;assert page.locator('[data-choice]:disabled').count()==3
 page.get_by_role('link',name='All stories').click();page.wait_for_selector('h1:has-text("Your stories")');
 for mode in ['empty','error','many']:
  page.locator('#collection').select_option(mode);assert page.evaluate('document.documentElement.scrollWidth <= innerWidth');
  if mode=='many':assert page.locator('article.card').count()==150
  if mode=='error':assert page.get_by_role('alert').count()==1
 page.get_by_role('link',name='Create',exact=True).click();page.wait_for_selector('#prompt');page.locator('#prompt').fill('A quiet life');page.locator('#create-form button').click();assert page.locator('#create-form button').is_disabled();assert page.locator('#prompt').input_value()=='A quiet life';assert page.evaluate('document.documentElement.scrollWidth <= innerWidth')
 assert not errors,errors
 print(f'{n} layout/content cases passed; choice→history→Now, uncertain/offline/failed, collection empty/error/150, local launch checks passed; no JS exceptions. Chromium {b.version}')
 b.close()
