"""HUD instance lifecycle: no duplicated listeners, timers or orphan roots."""
import os
from playwright.sync_api import sync_playwright, expect
from test_business import fixture, attr, click, SCRIPT
from test_equipment import A, selector


def run(browser):
    page, errors = fixture(browser, False, inventory=True)
    page.add_script_tag(path=str(SCRIPT))
    assert page.locator('#tm-root').count()==1
    assert page.locator('#tm-tooltip').count()==1
    click(page,'[data-hp-target=current][data-delta="-1"]')
    assert attr(page,'a','hp')=='7'
    if os.environ.get('HUD_SCRIPT','').startswith('dist/'):
        assert page.locator('[data-hud-react-toolbar]').count()==1
    print('PASS duplicate installation is ignored, one action writes once')
    click(page,'[data-sec=equipment]')
    click(page,selector(A))
    page.evaluate('window.__ROLL20_HUD_DEBUG__.dispose()')
    assert page.locator('#tm-root').count()==0 and page.locator('#tm-tooltip').count()==0
    assert page.evaluate('typeof window.__ROLL20_HUD_DEBUG__')=='undefined'
    page.wait_for_timeout(2400)
    assert attr(page,'a',A)=='1' and attr(page,'b',A)=='0'
    page.add_script_tag(path=str(SCRIPT))
    expect(page.locator('#tm-root')).to_have_count(1)
    click(page,'[data-hp-target=current][data-delta="-1"]')
    assert attr(page,'a','hp')=='6'
    assert not errors,errors
    print('PASS disposal cancels pending operations and permits clean reinstall')
    page.close()


if __name__ == '__main__':
    with sync_playwright() as playwright:
        options={'executable_path':os.environ['CHROMIUM_PATH']} if os.environ.get('CHROMIUM_PATH') else {}
        browser=playwright.chromium.launch(**options)
        try:
            run(browser)
        finally:
            browser.close()
