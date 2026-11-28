"""Two-sheet DOM isolation, including same-origin frames."""
import os
from playwright.sync_api import sync_playwright, expect
from test_business import fixture, attr, click
from test_equipment import A, selector, settle


def run(browser):
    page, errors = fixture(browser, False, inventory=True)
    page.evaluate("""name => {
        window.hits = {a:0,b:0,unknown:0,conflict:0,globalWorker:0};
        window.update_inventory = () => hits.globalWorker++;
        for (const owner of ['b','unknown','a','conflict']) {
            const sheet = document.createElement('div');
            if (owner !== 'unknown') sheet.dataset.characterid = owner === 'conflict' ? 'b' : owner;
            const input = document.createElement('input');
            if (owner === 'conflict') input.dataset.characterid = 'a';
            input.type='checkbox'; input.name='attr_'+name; input.value='1';
            input.addEventListener('change', () => {
                hits[owner]++;
                if (owner === 'a') fixture.a.attribs.models.find(x=>x.get('name')===name).set('current','1');
                if (owner === 'b') fixture.b.attribs.models.find(x=>x.get('name')===name).set('current','1');
            });
            sheet.append(input); document.body.append(sheet);
        }
    }""", A)
    click(page, '[data-sec=equipment]')
    click(page, selector(A))
    settle(page)
    assert page.evaluate('hits') == {'a':1,'b':0,'unknown':0,'conflict':0,'globalWorker':0}
    assert attr(page,'a',A)=='1' and attr(page,'b',A)=='0'
    assert not errors, errors
    print('PASS only the explicitly owned sheet receives native input; conflicting and unknown owners ignored')
    page.close()

    page, errors = fixture(browser, False, inventory=True)
    page.evaluate("""name => {
        window.hits = {a:0,b:0,unknown:0};
        for (const id of ['a','b','unknown']) {
            const frame = document.createElement('iframe');
            if (id !== 'unknown') frame.dataset.characterId = id;
            document.body.append(frame);
            const doc = frame.contentDocument;
            const input = doc.createElement('input');
            input.type='checkbox'; input.name='attr_'+name; input.value='1';
            doc.body.append(input);
            input.addEventListener('change', () => {
                if (id==='a') fixture.a.attribs.models.find(x=>x.get('name')===name).set('current','1');
                if (id==='b') fixture.b.attribs.models.find(x=>x.get('name')===name).set('current','1');
            });
            frame.contentWindow.update_inventory = () => hits[id]++;
        }
    }""", A)
    click(page, '[data-sec=equipment]')
    click(page, selector(A))
    settle(page)
    assert page.evaluate('hits.a') > 0
    assert page.evaluate('hits.b + hits.unknown') == 0
    assert attr(page,'a',A)=='1' and attr(page,'b',A)=='0'
    assert not errors, errors
    print('PASS only verified same-origin frame receives native worker calls')
    page.close()

    page, errors = fixture(browser, False, inventory=True)
    page.evaluate("""name => {
        const sheet = document.createElement('div'); sheet.dataset.characterid='b';
        const input = document.createElement('input');
        input.type='checkbox'; input.name='attr_'+name; input.checked=true; input.value='1';
        sheet.append(input); document.body.append(sheet);
    }""", A)
    click(page, '[data-sec=equipment]')
    expect(page.locator(selector(A))).not_to_be_checked()
    click(page, selector(A))
    settle(page)
    assert attr(page,'a',A)=='1' and attr(page,'b',A)=='0'
    assert not errors, errors
    print('PASS other sheet cannot override active inventory; model fallback works')
    page.close()

    page, errors = fixture(browser, False, inventory=True)
    click(page, '[data-sec=equipment]')
    page.evaluate("""sel => {
        fixture.a.set('controlledby','other');
        document.querySelector(sel).click();
    }""", selector(A))
    assert attr(page,'a',A)=='0' and attr(page,'b',A)=='0'
    click(page, selector(A))
    settle(page)
    assert attr(page,'a',A)=='0' and attr(page,'b',A)=='1'
    assert not errors, errors
    print('PASS stale equipment popup refuses action before refresh')
    page.close()

    page, errors = fixture(browser, False)
    click(page, '[data-sec=currency]')
    page.evaluate("""() => {
        const input = document.querySelector('[data-currency-key=gp]');
        input.focus();
        input.value='99';
        fixture.a.set('controlledby','other');
        input.blur();
    }""")
    assert attr(page,'a','gp')=='12' and attr(page,'b','gp')=='12'
    assert not errors, errors
    print('PASS stale currency focusout never writes another character')
    page.close()


if __name__ == '__main__':
    with sync_playwright() as playwright:
        options = {'executable_path':os.environ['CHROMIUM_PATH']} if os.environ.get('CHROMIUM_PATH') else {}
        browser = playwright.chromium.launch(**options)
        try:
            run(browser)
        finally:
            browser.close()
