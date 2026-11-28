"""Regression tests for independent equipment synchronization on fake models."""
import os
from playwright.sync_api import sync_playwright, expect
from test_business import fixture, attr, click

A = 'repeating_inventory_rowA_equipped'
B = 'repeating_inventory_rowB_equipped'


def selector(name):
    return f'[data-equip-attr="{name}"]'


def settle(page):
    page.wait_for_function('window.__ROLL20_HUD_DEBUG__.snapshot().cache.equipmentSyncJobs === 0', timeout=7000)
    assert page.evaluate('window.__ROLL20_HUD_DEBUG__.snapshot().cache.equipmentPendingStates') == 0


def setup(browser):
    page, errors = fixture(browser, False, inventory=True)
    click(page, '[data-sec=equipment]')
    expect(page.locator(selector(A))).not_to_be_checked()
    expect(page.locator(selector(B))).not_to_be_checked()
    return page, errors


def run(browser):
    page, errors = setup(browser)
    page.evaluate("""([a,b]) => {
        document.querySelector(a).click();
        document.querySelector(b).click();
    }""", [selector(A), selector(B)])
    assert attr(page,'a',A) == '1' and attr(page,'a',B) == '1'
    assert page.evaluate('window.__ROLL20_HUD_DEBUG__.snapshot().cache.equipmentSyncJobs') == 2
    settle(page)
    assert attr(page,'a','weighttotal') == '5'
    assert not errors, errors
    print('PASS concurrent equipment toggles on two rows')
    page.close()

    page, errors = setup(browser)
    page.evaluate("""a => {
        document.querySelector(a).click();
        document.querySelector(a).click();
    }""", selector(A))
    settle(page)
    assert attr(page,'a',A) == '0'
    assert attr(page,'a','weighttotal') == '0'
    assert not errors, errors
    print('PASS latest intent wins for repeated toggle')
    page.close()

    page, errors = setup(browser)
    page.evaluate("""a => {
        document.querySelector(a).click();
        document.querySelector('[data-sec=characters]').click();
        document.querySelector('[data-char-select=b]').click();
        document.querySelector('[data-sec=equipment]').click();
    }""", selector(A))
    expect(page.locator(selector(A))).not_to_be_checked()
    settle(page)
    assert attr(page,'a',A) == '1' and attr(page,'b',A) == '0'
    assert attr(page,'b','weighttotal') == '0'
    assert not errors, errors
    print('PASS switching characters cancels pending jobs and isolates same row ID')
    page.close()

    page, errors = setup(browser)
    page.evaluate("""([sel,name]) => {
        document.querySelector(sel).click();
        fixture.a.attribs.models.find(a=>a.get('name')===name).set('current','0');
    }""", [selector(A), A])
    settle(page)
    assert attr(page,'a',A) == '0'
    expect(page.locator(selector(A))).not_to_be_checked()
    assert not errors, errors
    print('PASS retry does not overwrite a newer external model value')
    page.close()

    page, errors = setup(browser)
    page.evaluate("""name => {
        const input = document.createElement('input');
        input.type='checkbox'; input.name='attr_'+name; input.value='1';
        const sheet = document.createElement('div'); sheet.dataset.characterid = 'a';
        sheet.append(input); document.body.append(sheet);
        input.addEventListener('change', () => setTimeout(() => {
            fixture.a.attribs.models.find(a=>a.get('name')===name).set('current','1');
            fixture.a.attribs.models.find(a=>a.get('name')==='weighttotal').set('current','42');
        }, 150));
    }""", A)
    click(page, selector(A))
    settle(page)
    assert attr(page,'a',A) == '1' and attr(page,'a','weighttotal') == '42'
    assert not errors, errors
    print('PASS native sheet worker remains authoritative for weight')
    page.close()

    page, errors = setup(browser)
    page.evaluate("""name => {
        const input = document.createElement('input');
        input.type='checkbox'; input.name='attr_'+name; input.value='1';
        const sheet=document.createElement('div'); sheet.dataset.characterid='a';
        sheet.append(input); document.body.append(sheet);
        input.addEventListener('change',()=>setTimeout(()=>{
            fixture.a.attribs.models.find(a=>a.get('name')===name).set('current','1');
            fixture.a.attribs.models.find(a=>a.get('name')==='weighttotal').set('current','42');
        },150));
    }""", A)
    page.evaluate("""([a,b]) => {
        document.querySelector(a).click();
        document.querySelector(b).click();
    }""",[selector(A),selector(B)])
    settle(page)
    assert attr(page,'a',A)=='1' and attr(page,'a',B)=='1'
    assert attr(page,'a','weighttotal')=='42'
    assert not errors,errors
    print('PASS mixed native/fallback burst preserves authoritative worker weight')
    page.close()

    page, errors = setup(browser)
    click(page, selector(A))
    page.evaluate('window.__ROLL20_HUD_DEBUG__.hardRefresh()')
    settle(page)
    assert attr(page,'a',A) == '1'
    assert not errors, errors
    print('PASS hard refresh clears all pending jobs without reverting applied action')
    page.close()


if __name__ == '__main__':
    with sync_playwright() as playwright:
        options = {'executable_path':os.environ['CHROMIUM_PATH']} if os.environ.get('CHROMIUM_PATH') else {}
        browser = playwright.chromium.launch(**options)
        try:
            run(browser)
        finally:
            browser.close()
