"""Character and token contracts against fake Roll20 models, never a live game."""
import os
from pathlib import Path
from playwright.sync_api import sync_playwright, expect

ROOT = Path(__file__).resolve().parents[1]
SCRIPT = ROOT / os.environ.get('HUD_SCRIPT', 'roll20_hud.user.js')


def fixture(browser, gm, restricted=False, inventory=False):
    page = browser.new_page(viewport={'width': 1600, 'height': 900})
    errors = []
    page.on('pageerror', lambda error: errors.append(str(error)))
    page.route('**/*', lambda route: route.abort())
    page.set_content('<html><head></head><body></body></html>')
    page.evaluate('''gm => {
      const store = new Map();
      Object.defineProperty(window, 'localStorage', {value: {
        getItem: key => store.get(key) ?? null,
        setItem: (key, value) => store.set(key, String(value)),
        removeItem: key => store.delete(key)
      }});
      let id = 0;
      function model(data) {
        return {id: data.id || String(++id), attributes: {...data}, saves: 0,
          get(key) { return this.attributes[key]; },
          set(key, value) { this.attributes[key] = value; },
          save() { this.saves++; }};
      }
      function character(id, name, controller, npc, hp, max) {
        const char = model({id, name, controlledby: controller, npc: npc ? '1' : '0'});
        const values = {npc: npc ? '1' : '0', hp_temp: '2', hit_dice: '3', gp: '12',
          class_resource: '2', class_resource_max: '3', class_resource_name: 'Ki'};
        values[npc ? 'npc_hp' : 'hp'] = String(hp);
        values[npc ? 'npc_ac' : 'ac'] = '15';
        const attrs = Object.entries(values).map(([name, current]) => model({name, current,
          max: name === 'hp' || name === 'npc_hp' ? String(max) : name === 'hit_dice' ? '4' : ''}));
        char.attribs = {models: attrs, create(value) { const attr = model(value); attrs.push(attr); return attr; }};
        return char;
      }
      const a = character('a', 'Alpha', 'p1', false, 8, 10);
      const b = character('b', 'Beta', 'all', false, 14, 20);
      const n = character('n', 'Monster', 'other', true, 12, 15);
      const token = model({id: 'token', type: 'graphic', name: 'Monster token', represents: 'n', bar3_value: '9'});
      window.currentPlayer = model({id: 'p1', is_gm: gm});
      window.Campaign = {characters: {models: [a, b, n]}, activePage: () => ({graphics: {models: [token]}})};
      window.d20 = {engine: {canvas: {getActiveObjects: () => fixture.selection, on() {}}}};
      window.fixture = {a, b, n, token, selection: gm ? [token] : [], model, attr: (char, name) => char.attribs.models.find(attr => attr.get('name') === name)?.get('current')};
    }''', gm)
    if restricted:
        page.evaluate("""() => {
            currentPlayer.set('is_gm', '0');
            window.is_gm = true;
            fixture.a.set('controlledby', 'other');
            fixture.b.set('controlledby', 'other');
        }""")
    if inventory:
        page.evaluate("""() => {
            for (const char of [fixture.a, fixture.b]) {
                const values = {weighttotal:'0',
                    repeating_inventory_rowA_itemname:'Rope',
                    repeating_inventory_rowA_itemweight:'2',
                    repeating_inventory_rowA_itemcount:'1',
                    repeating_inventory_rowA_equipped:'0',
                    repeating_inventory_rowB_itemname:'Torch',
                    repeating_inventory_rowB_itemweight:'3',
                    repeating_inventory_rowB_itemcount:'1',
                    repeating_inventory_rowB_equipped:'0'};
                for (const [name,current] of Object.entries(values)) char.attribs.create({name,current});
            }
        }""")
    page.add_script_tag(path=str(SCRIPT))
    return page, errors


def attr(page, char, name):
    return page.evaluate('([char, name]) => fixture.attr(fixture[char], name)', [char, name])


def click(page, selector):
    page.locator(selector).click()


def hp(page, value):
    expect(page.locator('[data-hp-value=current] .hp-number')).to_have_text(str(value))


def run(browser):
    page, errors = fixture(browser, False)
    hp(page, 8)
    click(page, '[data-hp-target=current][data-delta="-1"]')
    hp(page, 7)
    assert attr(page, 'a', 'hp') == '7' and attr(page, 'b', 'hp') == '14'
    page.locator('[data-hp-target=current][data-delta="1"]').click(modifiers=['Shift'])
    hp(page, 10)
    page.locator('[data-hp-target=current][data-delta="-1"]').click(modifiers=['Shift'])
    hp(page, 0)
    assert attr(page, 'a', 'hp') == '0'
    print('PASS PJ HP writes, shift adjustment and bounds')
    click(page, '[data-sec=characters]')
    assert page.locator('[data-char-select]').count() == 2
    assert page.locator('[data-char-select=n]').count() == 0
    click(page, '[data-char-select=b]')
    hp(page, 14)
    click(page, '[data-hp-target=current][data-delta="-1"]')
    assert attr(page, 'b', 'hp') == '13' and attr(page, 'a', 'hp') == '0'
    print('PASS PJ control filtering, switch and correct write target')
    click(page, '[data-sec=resource]')
    click(page, '[data-resource-attr=class_resource][data-resource-delta="1"]')
    click(page, '[data-resource-attr=class_resource][data-resource-delta="1"]')
    assert attr(page, 'b', 'class_resource') == '3'
    print('PASS resource upper bound')
    click(page, '[data-sec=currency]')
    inp = page.locator('[data-currency-key=gp]')
    inp.fill('22')
    inp.press('Enter')
    assert attr(page, 'b', 'gp') == '22' and attr(page, 'a', 'gp') == '12'
    print('PASS currency commit and character isolation')
    click(page, '[data-roll-mode=advantage]')
    assert '{{advantage=1}}' in attr(page, 'b', 'advantagetoggle')
    expect(page.locator('[data-roll-mode=advantage]')).to_have_attribute('aria-pressed', 'true')
    print('PASS advantage mode model and UI')
    assert not errors, errors
    page.close()
    page, errors = fixture(browser, True)
    page.wait_for_function("window.__ROLL20_HUD_DEBUG__.snapshot().character?.id === 'n'")
    hp(page, 9)
    click(page, '[data-hp-target=current][data-delta="-1"]')
    hp(page, 8)
    assert page.evaluate('fixture.token.get("bar3_value")') == '8'
    assert attr(page, 'n', 'npc_hp') == '12'
    expect(page.locator('[data-sec=characters]')).to_have_attribute('aria-disabled', 'true')
    assert not errors, errors
    print('PASS MJ token selection, token HP write and no sheet HP mutation')
    page.close()
    page, errors = fixture(browser, False, restricted=True)
    hp(page, '--')
    assert page.evaluate('window.__ROLL20_HUD_DEBUG__.snapshot().character?.id || ""') == ''
    assert attr(page, 'a', 'hp') == '8' and attr(page, 'n', 'npc_hp') == '12'
    assert not errors, errors
    print('PASS PJ with no controlled character and stale GM flag fails closed')
    page.close()


if __name__ == '__main__':
    with sync_playwright() as playwright:
        options = {'executable_path': os.environ['CHROMIUM_PATH']} if os.environ.get('CHROMIUM_PATH') else {}
        browser = playwright.chromium.launch(**options)
        try:
            run(browser)
        finally:
            browser.close()
