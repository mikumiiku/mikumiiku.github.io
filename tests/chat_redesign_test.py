"""Empty-state cleanup, search, single sidebar toggle and settings entry using isolated browser data."""
import os
from playwright.sync_api import sync_playwright
BASE = os.environ.get('CHAT_BASE', 'http://127.0.0.1:8037')
with sync_playwright() as p:
    browser = p.chromium.launch(args=['--no-sandbox'])
    page = browser.new_page(viewport={'width':1440,'height':900})
    errors = []
    page.on('pageerror', lambda e: errors.append(str(e)))
    page.add_init_script('window.SpeechRecognition=undefined;window.webkitSpeechRecognition=undefined')

    def collapsed():
        """侧栏收起动画结束后才隐藏，避免读到过渡中的中间态。"""
        page.wait_for_function("getComputedStyle(document.querySelector('#chat-sidebar')).visibility==='hidden'")

    page.goto(BASE + '/home')
    # 空态只有输入框：没有品牌标识、固定问候语，也没有快捷提问按钮
    assert page.locator('.chat-welcome, #chat-welcome, #chat-greeting, .chat-welcome-icon, .chat-brand, .chat-starters, [data-prompt]').count() == 0
    assert page.locator('#chat-messages').inner_text().strip() == ''
    assert page.locator('#chat-compose').is_visible()
    # 输入即建线程并保存草稿，重载后仍在
    page.locator('#chat-input').fill('帮我润色这段话')
    assert page.locator('.chat-message').count() == 0, 'Drafts must not auto-send'
    page.reload()
    assert '润色' in page.locator('#chat-input').input_value()
    page.locator('#chat-add summary').click()
    page.locator('#chat-compose-settings').click()
    assert page.locator('#chat-settings').is_visible()
    page.locator('#chat-settings-cancel').click()
    page.locator('#chat-toggle-sidebar').click()
    page.locator('#chat-search').fill('不存在的关键词')
    assert '没有找到' in page.locator('#chat-history').inner_text()
    page.locator('#chat-search-clear').click()
    assert page.locator('#chat-search').input_value() == ''
    assert page.locator('#chat-search').evaluate('(e)=>e===document.activeElement')
    page.locator('#chat-toggle-sidebar').click()
    for theme in ['light','dark']:
        page.evaluate('(t)=>App.theme.set(t)', theme)
        for width,height in [(1440,900),(768,900),(390,844),(320,568)]:
            page.set_viewport_size({'width':width,'height':height})
            assert page.evaluate('document.documentElement.scrollWidth<=innerWidth')
            box = page.locator('#chat-send').bounding_box()
            assert box['y'] + box['height'] <= height
    page.set_viewport_size({'width':1440,'height':900})
    page.locator('#chat-toggle-sidebar').click()
    page.locator('#chat-search').fill('新对话')
    assert page.locator('.chat-history-row').count() == 1
    page.locator('.chat-history-name').click()
    assert '润色' in page.locator('#chat-input').input_value()
    page.locator('#chat-input').fill('')
    # 顶栏左侧只剩「切换侧栏」，明暗切换移入顶栏，内置浏览器与窗口控件移除
    assert page.locator('.chat-topbar #chat-toggle-sidebar').count() == 1
    assert page.locator('.chat-topbar #chat-open-history, .chat-topbar #chat-focus-search').count() == 0
    assert page.locator('#chat-sites, #chat-minimize, #chat-maximize, #chat-restore').count() == 0
    assert page.locator('.chat-topbar #theme-toggle').count() == 1
    # 侧栏头部不再有「叉」，灰字与「设置」文字移除，只留齿轮图标，且不加底色
    assert page.locator('#chat-sidebar .chat-sidebar-head button').count() == 0
    assert page.locator('#chat-sidebar-settings').inner_text().strip() == ''
    assert page.locator('#chat-sidebar-settings').get_attribute('aria-label') == '设置'
    assert page.locator('#chat-top-settings, .chat-local-note, .chat-sidebar-controls').count() == 0
    assert page.locator('#chat-sidebar').evaluate('(e)=>getComputedStyle(e).backgroundColor') == 'rgba(0, 0, 0, 0)'
    page.keyboard.press('Escape')
    collapsed()
    assert not page.locator('.chat-app').evaluate("(e)=>e.classList.contains('history-open')")
    assert page.locator('#chat-sidebar').evaluate('(e)=>getComputedStyle(e).visibility') == 'hidden'
    page.locator('#chat-add summary').click()
    page.locator('#chat-attachment').set_input_files({'name':'note.txt','mimeType':'text/plain','buffer':'本地文本'.encode()})
    page.wait_for_function("document.querySelector('#chat-input').value.includes('本地文本')")
    assert page.locator('#chat-send').is_visible()
    assert page.locator('#chat-voice').is_hidden()
    page.locator('#chat-input').fill('')
    page.locator('#chat-voice').click()
    assert page.locator('.chat-main').evaluate('(e)=>getComputedStyle(e).backgroundColor') == 'rgba(0, 0, 0, 0)'
    assert page.locator('.chat-app').evaluate('(e)=>getComputedStyle(e).transitionProperty') == 'grid-template-columns'
    # 窄屏侧栏整区覆盖，顶栏浮在上面，仍由「切换侧栏」收起
    page.set_viewport_size({'width':390,'height':844})
    page.locator('#chat-toggle-sidebar').click()
    assert page.locator('#chat-sidebar').is_visible()
    assert page.locator('#chat-history').is_visible()
    assert page.evaluate('document.documentElement.scrollWidth<=innerWidth')
    page.locator('#chat-toggle-sidebar').click()
    collapsed()
    assert not page.locator('#chat-sidebar').is_visible()
    page.set_viewport_size({'width':1440,'height':900})
    page.locator('#chat-toggle-sidebar').click()
    assert page.locator('#chat-sidebar').is_visible()
    page.locator('#chat-sidebar-settings').click()
    assert page.locator('#chat-settings').is_visible()
    assert page.locator('#chat-settings').evaluate('(e)=>getComputedStyle(e).animationName') == 'chatDialogIn'
    page.locator('#chat-settings-cancel').click()
    assert not errors, errors
    browser.close()
print('PASS: empty state has no brand, greeting or starters, drafts persist, smooth dialog entry, single sidebar toggle with animation, theme toggle in topbar, removed window controls, search/clear/focus, mobile navigation, both themes')
