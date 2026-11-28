"""Isolated Chromium UI smoke tests; no live Roll20 account or network."""
import os
from pathlib import Path
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]
SCRIPT = ROOT / os.environ.get('HUD_SCRIPT', 'roll20_hud.user.js')
EXPECTED_VERSION = os.environ.get('HUD_EXPECTED_VERSION', '8.21')


def run(browser):
    errors = []

    def fixture(width, height, values=None):
        page = browser.new_page(viewport={'width': width, 'height': height})
        page.on('pageerror', lambda error: errors.append(str(error)))
        page.route('**/*', lambda route: route.abort())
        page.set_content('<html><head></head><body></body></html>')
        page.evaluate('''values => {
            const store = new Map(Object.entries(values || {}));
            Object.defineProperty(window, 'localStorage', {value: {
                getItem: key => store.get(key) ?? null,
                setItem: (key, value) => store.set(key, String(value)),
                removeItem: key => store.delete(key),
                dump: () => Object.fromEntries(store)
            }});
        }''', values)
        page.add_script_tag(path=str(SCRIPT))
        return page

    def inside(page, selector='#tm-root'):
        box = page.locator(selector).bounding_box()
        v = page.viewport_size
        assert box and box['x'] >= -0.1 and box['y'] >= -0.1, box
        assert box['x'] + box['width'] <= v['width'] + 0.1, (box, v)
        assert box['y'] + box['height'] <= v['height'] + 0.1, (box, v)
        return box

    def drag(page, x, y):
        handle = inside(page, '[data-hud-drag-handle]')
        page.mouse.move(handle['x'] + handle['width']/2, handle['y'] + handle['height']/2)
        page.mouse.down()
        page.mouse.move(x, y, steps=12)
        page.mouse.up()
        inside(page)
        inside(page, '[data-hud-drag-handle]')

    page = fixture(1600, 900, {'tm_hud_drag_x': '50000', 'tm_hud_drag_y': '-50000', 'tm_hud_scale': 'NaN'})
    inside(page)
    assert page.evaluate('localStorage.getItem("tm_hud_scale")') == '1'
    print('PASS restore invalid scale and extreme position')
    page.locator('[data-sec=settings]').click()
    inside(page)
    if EXPECTED_VERSION.startswith('9.'):
        assert page.locator('[data-hud-react=settings]').count() == 1
        page.locator('[data-sec=settings]').click()
        assert page.locator('[data-hud-react=settings]').count() == 0
        page.locator('[data-sec=settings]').click()
        assert page.locator('[data-hud-react=settings]').count() == 1
        print('PASS React settings mount, unmount and remount')
    drag(page, 1598, 898)
    print('PASS drag constrained right/bottom')
    drag(page, 1, 1)
    print('PASS drag constrained left/top')
    before = inside(page)
    page.locator('[data-hud-reset]').click()
    default = inside(page)
    assert before != default
    print('PASS reset button')
    drag(page, 1, 1)
    assert inside(page) != default
    page.keyboard.press('Control+Alt+h')
    assert inside(page) == default
    print('PASS reset shortcut')
    page.locator('[data-scale=up]').click()
    assert float(page.evaluate('localStorage.getItem("tm_hud_scale")')) > 1
    inside(page)
    print('PASS scale increase')
    page.set_viewport_size({'width': 1280, 'height': 720})
    page.wait_for_timeout(100)
    inside(page)
    print('PASS viewport shrink')
    saved = page.evaluate('localStorage.dump()')
    page.close()
    page = fixture(1280, 720, saved)
    inside(page)
    print('PASS restore persisted position in fresh document')
    assert page.evaluate('window.__ROLL20_HUD_DEBUG__.version') == EXPECTED_VERSION
    assert not errors, errors
    print('PASS debug version and no page exceptions')
    page.close()
    page = fixture(700, 500, {'tm_hud_drag_x': '-50000', 'tm_hud_scale': '99'})
    inside(page, '[data-sec=settings]')
    page.locator('[data-sec=settings]').click()
    inside(page, '[data-hud-drag-handle]')
    assert float(page.evaluate('localStorage.getItem("tm_hud_scale")')) == 1.6
    assert not errors, errors
    print('PASS oversized HUD keeps settings and handle accessible')
    page.close()


if __name__ == '__main__':
    with sync_playwright() as playwright:
        options = {'executable_path': os.environ['CHROMIUM_PATH']} if os.environ.get('CHROMIUM_PATH') else {}
        browser = playwright.chromium.launch(**options)
        try:
            run(browser)
        finally:
            browser.close()
