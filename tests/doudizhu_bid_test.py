"""Bidding, covered bottom cards, refresh and transition to play."""
import os
from playwright.sync_api import sync_playwright,expect
BASE=os.environ.get('DDZ_BASE','http://127.0.0.1:8060');KEY='homepage:e1:doudizhu:main'
with sync_playwright() as p:
 b=p.chromium.launch(args=['--no-sandbox']);page=b.new_page(viewport={'width':320,'height':640});errors=[]
 page.on('pageerror',lambda e:errors.append(str(e)))
 page.goto(BASE+'/game/doudizhu');page.locator('#dd-deal').click()
 page.evaluate('''k=>{const d=JSON.parse(localStorage.getItem(k)),s=d.d.session.round;s.auction={start:0,actions:[]};s.turn=0;s.last=0;s.bidMultiplier=1;localStorage.setItem(k,JSON.stringify(d));}''',KEY)
 page.reload();expect(page.locator('#dd-hand button')).to_have_count(17);expect(page.locator('.dd-card-back')).to_have_count(3)
 expect(page.locator('#dd-bid')).to_be_enabled();expect(page.locator('#dd-play')).to_be_hidden()
 page.reload();expect(page.locator('#dd-bid')).to_be_enabled();expect(page.locator('#dd-hand button')).to_have_count(17)
 for theme in ['light','dark']:
  page.evaluate('(t)=>App.theme.set(t)',theme);expect(page.locator('#dd-bid')).to_be_in_viewport();page.screenshot(path=f'/tmp/dd-bid-{theme}.png')
 page.locator('#dd-bid').click();expect(page.locator('#dd-ready')).to_be_visible(timeout=10000)
 s=page.evaluate('k=>JSON.parse(localStorage.getItem(k)).d.session.round',KEY)
 assert s['bidMultiplier']==2**sum(a['take'] for a in s['auction']['actions'])
 assert len(s['hands'][s['landlord']])==20
 expect(page.locator('.dd-card-back')).to_have_count(0)
 page.locator('#dd-ready').click();page.wait_for_function('!document.querySelector("#dd-hint").disabled')
 assert page.evaluate('k=>JSON.parse(localStorage.getItem(k)).d.session.round.phase',KEY)=='playing'
 assert not errors,errors;b.close()
print('PASS: bidding UI, 17 cards, concealed bottom, reload, two themes, 320px, AI bids, landlord hand and play transition.')
