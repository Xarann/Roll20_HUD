"""Explicit MJ selection and model-write regression tests against simulated Roll20."""
import os
from playwright.sync_api import sync_playwright, expect
from test_business import fixture, attr, click, hp

MINUS = '[data-hp-target=current][data-delta="-1"]'
PLUS = '[data-hp-target=current][data-delta="1"]'


def setup(browser):
    page, errors = fixture(browser, True)
    hp(page, 9)
    return page, errors


def run(browser):
    page, errors = setup(browser)
    page.evaluate("""() => {
        fixture.selection = [];
        d20.engine.selected = () => [fixture.token];
        d20.token_editor = {token:fixture.token};
        document.querySelector('[data-hp-target=current][data-delta="-1"]').click();
    }""")
    hp(page, '--')
    assert page.evaluate('fixture.token.get("bar3_value")') == '9'
    assert attr(page,'n','npc_hp') == '12' and attr(page,'a','hp') == '8'
    assert not errors, errors
    print('PASS empty explicit selection ignores stale editor and engine hints')
    page.close()

    page, errors = setup(browser)
    page.evaluate("""() => {
        fixture.second = fixture.model({id:'token2',type:'graphic',represents:'n',bar3_value:'6'});
        fixture.selection = [fixture.token,fixture.second];
        document.querySelector('[data-hp-target=current][data-delta="-1"]').click();
    }""")
    hp(page, '--')
    assert page.evaluate('[fixture.token.get("bar3_value"), fixture.second.get("bar3_value")]') == ['9','6']
    assert attr(page,'n','npc_hp') == '12'
    assert not errors, errors
    print('PASS multiple selected tokens refuse ambiguous HP change')
    page.close()

    page, errors = setup(browser)
    page.evaluate("""() => {
        fixture.second = fixture.model({id:'token2',type:'graphic',represents:'b',bar3_value:'6',bar3_max:'7'});
        fixture.selection = [fixture.second];
        document.querySelector('[data-hp-target=current][data-delta="-1"]').click();
    }""")
    hp(page, 6)
    assert page.evaluate('fixture.second.get("bar3_value")') == '6'
    click(page, PLUS)
    click(page, PLUS)
    hp(page, 7)
    expect(page.locator('[data-hp-value=max] .hp-number')).to_have_text('7')
    assert page.evaluate('fixture.second.get("bar3_value")') == '7'
    assert page.evaluate('fixture.token.get("bar3_value")') == '9'
    assert attr(page,'b','hp') == '14'
    assert not errors, errors
    print('PASS stale displayed target refuses first click and respects new token max')
    page.close()

    page, errors = setup(browser)
    page.evaluate("""() => {
        fixture.token.set('bar3_value','');
        window.__ROLL20_HUD_DEBUG__.refresh();
    }""")
    hp(page, '--')
    click(page, PLUS)
    assert page.evaluate('fixture.token.get("bar3_value")') == ''
    assert attr(page,'n','npc_hp') == '12'
    assert not errors, errors
    print('PASS unreadable token HP never becomes zero or writes sheet')
    page.close()

    page, errors = setup(browser)
    page.evaluate("""() => {
        fixture.token.set('bar3_value','9oops');
        window.__ROLL20_HUD_DEBUG__.refresh();
    }""")
    hp(page, '--')
    click(page, PLUS)
    assert page.evaluate('fixture.token.get("bar3_value")') == '9oops'
    assert attr(page,'n','npc_hp') == '12'
    assert not errors, errors
    print('PASS malformed token HP refuses mutation')
    page.close()

    page, errors = setup(browser)
    page.evaluate("""() => {
        fixture.selection = ['token'];
        window.__ROLL20_HUD_DEBUG__.refresh();
    }""")
    hp(page, 9)
    click(page, MINUS)
    hp(page, 8)
    assert page.evaluate('fixture.token.get("bar3_value")') == '8'
    assert not errors, errors
    print('PASS unique exact active-page token ID resolves')
    page.close()

    page, errors = setup(browser)
    page.evaluate("""() => {
        fixture.second = fixture.model({id:'other-page',type:'graphic',represents:'n',bar3_value:'6'});
        Campaign.pages = {models:[{graphics:{models:[fixture.second]}}]};
        fixture.selection = ['other-page'];
        document.querySelector('[data-hp-target=current][data-delta="-1"]').click();
    }""")
    hp(page, '--')
    assert page.evaluate('fixture.second.get("bar3_value")') == '6'
    assert page.evaluate('fixture.token.get("bar3_value")') == '9'
    assert not errors, errors
    print('PASS exact ID outside active page does not authorize token write')
    page.close()

    page, errors = setup(browser)
    click(page, '[data-sec=resource]')
    page.evaluate("""() => {
        fixture.second = fixture.model({id:'token2',type:'graphic',represents:'b',bar3_value:'6'});
        fixture.selection = [fixture.second];
        document.querySelector('[data-resource-attr=class_resource][data-resource-delta="1"]').click();
    }""")
    assert attr(page,'n','class_resource') == '2' and attr(page,'b','class_resource') == '2'
    click(page, '[data-resource-attr=class_resource][data-resource-delta="1"]')
    assert attr(page,'n','class_resource') == '2' and attr(page,'b','class_resource') == '3'
    assert not errors, errors
    print('PASS stale resource panel refuses first action after token switch')
    page.close()

    page, errors = setup(browser)
    page.evaluate("""() => {
        const hp = fixture.n.attribs.models.find(a=>a.get('name')==='npc_hp');
        fixture.token.set('bar3_link',hp.id);
        window.__ROLL20_HUD_DEBUG__.hardRefresh();
    }""")
    hp(page, 9)
    assert page.evaluate('fixture.token.get("bar3_value")') == '9'
    assert not errors, errors
    print('PASS already correct token link does not overwrite current HP')
    page.close()

    page, errors = fixture(browser, False)
    page.evaluate("""() => {
        const dice = fixture.a.attribs.models.find(a=>a.get('name')==='hit_dice');
        dice.set('name','hitdice');
        window.__ROLL20_HUD_DEBUG__.refresh();
    }""")
    click(page, '[data-hp-target=dv][data-delta="-1"]')
    assert attr(page,'a','hitdice') == '2'
    assert attr(page,'a','hit_dice') is None
    assert not errors, errors
    print('PASS central writer retains existing hit-dice alias')
    page.close()


if __name__ == '__main__':
    with sync_playwright() as playwright:
        options = {'executable_path':os.environ['CHROMIUM_PATH']} if os.environ.get('CHROMIUM_PATH') else {}
        browser = playwright.chromium.launch(**options)
        try:
            run(browser)
        finally:
            browser.close()
