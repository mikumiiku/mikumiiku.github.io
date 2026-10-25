"""四川麻将：真实 Worker 对局、恢复、异常与响应式验证。"""
import os,json
from pathlib import Path
from playwright.sync_api import sync_playwright,expect
BASE=os.environ.get('MAHJONG_BASE','http://127.0.0.1:8056')
KEY='homepage:e1:mahjong:main'
OUT=Path('/tmp/mahjong-verification');OUT.mkdir(exist_ok=True)
with sync_playwright() as p:
 browser=p.chromium.launch(headless=True,args=['--no-sandbox'])
 context=browser.new_context(viewport={'width':1440,'height':1000},reduced_motion='reduce')
 context.add_init_script('const realTimeout=window.setTimeout;window.setTimeout=(fn,ms,...args)=>realTimeout(fn,ms===450?8:ms,...args)')
 page=context.new_page();page.set_default_timeout(12000);errors=[];external=[]
 page.on('pageerror',lambda e:errors.append(str(e)))
 page.on('request',lambda r:external.append(r.url) if not r.url.startswith(BASE) else None)
 def saved():return page.evaluate('(k)=>JSON.parse(localStorage.getItem(k)).d',KEY)
 def seed(seed=15):
  page.evaluate('''([key,seed])=>{const d=App.store.load('mahjong','main').data;d.session=SCMahjong.snapshot(SCMahjong.create(d.settings,seed,0));localStorage.setItem(key,JSON.stringify({v:1,t:1,d}));}''',[KEY,seed]);page.reload()
 def current():return page.evaluate('(key)=>{const d=JSON.parse(localStorage.getItem(key)).d;return d.session?SCMahjong.restore(d.session):null}',KEY)
 page.goto(BASE+'/games/');expect(page.locator('a[href="/game/mahjong"]')).to_be_visible();page.locator('a[href="/game/mahjong"]').click()
 expect(page.locator('h1')).to_have_text('四川麻将');expect(page.locator('#mj-start')).to_be_visible();page.screenshot(path=str(OUT/'start.png'))
 page.locator('#mj-start-settings').click();page.locator('#mj-cap').select_option('5');page.locator('[data-setting="menqing"]').check();page.keyboard.press('Escape');assert saved()['settings']['cap']==5
 seed();expect(page.locator('#mj-hand button')).to_have_count(14)
 page.screenshot(path=str(OUT/'exchange-desktop.png'))
 # Exchange rejects mixed suits. Choose physical indices including duplicates via real buttons.
 hand=current()['players'][0]['hand'];chosen=next([i for i,t in enumerate(hand) if t//9==s][:3] for s in range(3) if sum(t//9==s for t in hand)>=3)
 for i in chosen:page.locator(f'[data-index="{i}"]').click()
 expect(page.locator('#mj-exchange')).to_be_enabled();page.locator('#mj-exchange').click();page.locator('#mj-que-2').wait_for();page.locator('#mj-que-2').click()
 page.wait_for_function('document.querySelector("#mj-discard") || document.querySelector("#mj-action-0")')
 # Settings pause the local Worker; reload must preserve exact action history.
 page.locator('#mj-settings').click();before=saved()['session'];page.wait_for_timeout(120);assert saved()['session']==before
 page.keyboard.press('Escape');page.reload();assert saved()['session']==before
 page.screenshot(path=str(OUT/'desktop.png'))
 # Play a complete hand by operating visible actions; human discards use the same Worker hint.
 for step in range(150):
  page.wait_for_function('document.querySelector("#mj-result:not([hidden])") || document.querySelector("#mj-actions button")')
  if page.locator('#mj-result').is_visible():break
  if page.locator('#mj-action-0').count():
   options=page.locator('#mj-actions button');win=options.filter(has_text='胡牌');selfwin=options.filter(has_text='自摸')
   if win.count():win.first.click();continue
   if selfwin.count():selfwin.first.click();continue
   take=options.filter(has_text='过')
   if take.count():take.first.click();continue
  if page.locator('#mj-hint').count():
   page.locator('#mj-hint').click();expect(page.locator('#mj-discard')).to_be_enabled();page.locator('#mj-discard').click()
  else:page.locator('#mj-actions button').first.click()
 else:raise AssertionError('game did not finish')
 expect(page.locator('#mj-result')).to_be_visible();assert saved()['stats']['games']==1
 state=current();assert sum(x['score'] for x in state['players'])==0
 page.locator('#mj-result').scroll_into_view_if_needed();page.screenshot(path=str(OUT/'result.png'))
 final=saved();page.reload();assert saved()['stats']==final['stats'];assert saved()['session']==final['session']
 page.locator('#mj-detail').click();expect(page.locator('#mj-record')).to_be_visible();page.keyboard.press('Escape')
 # No page-level horizontal overflow on small phones, tablet, portrait and landscape.
 seed(2)
 for width,height in [(390,844),(320,640),(844,390),(768,1024)]:
  page.set_viewport_size({'width':width,'height':height});page.wait_for_timeout(50)
  assert page.evaluate('document.documentElement.scrollWidth<=innerWidth'),(width,'overflow')
  page.locator('#mj-hand').scroll_into_view_if_needed();page.screenshot(path=str(OUT/f'phone-{width}.png'))
  assert page.locator('#mj-hand button').first.bounding_box()['width']>=44
 page.set_viewport_size({'width':390,'height':844});page.evaluate('App.theme.set("dark")');page.screenshot(path=str(OUT/'dark.png'))
 page.locator('#mj-settings').click();page.locator('#mj-cap').focus();page.keyboard.press('ArrowDown');page.keyboard.press('Enter');page.keyboard.press('Escape');page.keyboard.press('Escape')
 expect(page.locator('#mj-dialog')).not_to_be_visible()
 # Native keyboard button selection and focus preservation.
 first=page.locator('#mj-hand button').first;first.focus();page.keyboard.press('Space');expect(first).to_have_attribute('aria-pressed','true');page.keyboard.press('Space');expect(first).to_have_attribute('aria-pressed','false')
 # Cross-tab update stops play without overwriting it.
 other=context.new_page();other.goto(BASE+'/game/mahjong');other.evaluate('(key)=>{const x=JSON.parse(localStorage.getItem(key));x.t++;localStorage.setItem(key,JSON.stringify(x));}',KEY)
 expect(page.locator('#mj-recovery')).to_be_visible();expect(page.locator('#mj-notice')).to_contain_text('另一页面');other.close()
 # Invalid/future saves stay byte-identical; a temporary game can still start.
 bad='{"v":99,"t":123,"d":{"test":"preserve"}}';page.evaluate('([k,v])=>localStorage.setItem(k,v)',[KEY,bad]);page.reload();expect(page.locator('#mj-recovery')).to_be_visible();assert page.evaluate('(k)=>localStorage.getItem(k)',KEY)==bad
 with page.expect_download() as download:page.locator('#mj-export').click()
 assert Path(download.value.path()).read_text()==bad
 page.locator('#mj-temporary').click();page.locator('#mj-start').click();expect(page.locator('#mj-hand button')).not_to_have_count(0);assert page.evaluate('(k)=>localStorage.getItem(k)',KEY)==bad
 # Offline operation after static resources load: no runtime network request needed.
 context.set_offline(True);page.locator('#mj-hand button').first.click();expect(page.locator('#mj-hand button').first).to_have_attribute('aria-pressed','true');context.set_offline(False)
 assert not errors,errors;assert not external,external
 context.close()
 # Broken Worker exposes a retry action instead of hanging or using server compute.
 ctx=browser.new_context();ctx.add_init_script('window.Worker=class{constructor(){throw new Error("test unavailable")}}')
 pg=ctx.new_page();pg.goto(BASE+'/game/mahjong');pg.evaluate('''()=>{const E=SCMahjong,d=App.store.load('mahjong','main').data,s=E.create({exchange:false},32,1);for(let i=0;i<4;i++)E.act(s,{type:'que',suit:2});d.session=E.snapshot(s);App.store.save('mahjong','main',d);}''');pg.reload();expect(pg.locator('#mj-retry')).to_be_visible();expect(pg.locator('#mj-notice')).to_contain_text('计算中断');ctx.close()
 browser.close()
print('PASS complete game, Worker hints, resume, idempotent settlement, mobile, dark, keyboard, conflict, corrupted/future save, export, offline selection, Worker failure')
