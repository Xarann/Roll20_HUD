"""Bidirectional roll-mode synchronization; no live Roll20 campaign."""
import os
from playwright.sync_api import sync_playwright, expect
from test_business import fixture, attr, click

def mode(page, value):
    expect(page.locator('[data-roll-mode='+value+']')).to_have_attribute('aria-pressed','true',timeout=2500)
    assert page.locator('[data-roll-mode][aria-pressed=true]').count() == 1

def run(browser):
    page, errors = fixture(browser, False)
    click(page,'[data-roll-mode=advantage]')
    mode(page,'advantage')
    assert '{{advantage=1}}' in attr(page,'a','advantagetoggle')
    # Wait until any one-shot HUD-originated read has already fired.
    page.wait_for_timeout(900)
    page.evaluate("""() => {
        window.modeAttr=fixture.a.attribs.models.find(x=>x.get('name')==='advantagetoggle');
        window.modeSaves=modeAttr.saves;
    }""")
    for value, expected in [('{{disadvantage=1}}','disadvantage'),(0,'normal'),('{{advantage=1}}','advantage')]:
        page.evaluate('value=>modeAttr.set("current",value)',value)
        mode(page,expected)
    assert page.evaluate('modeAttr.saves===modeSaves')
    print('PASS external model changes update HUD in all three modes without writeback')

    page.evaluate("""() => {
        const sheet=document.createElement('div'); sheet.dataset.characterid='a';
        const other=document.createElement('div'); other.dataset.characterid='b';
        for(const [parent,group] of [[sheet,'own'],[other,'other']]){
            for(const [index,value] of ['advantage','normal','disadvantage'].entries()){
                const input=document.createElement('input'); input.type='radio';
                // Keep the real attribute name, isolate each radio group by form.
                input.name='attr_advantagetoggle'; input.value=value;
                input.id=group+'-'+value;
                if(index===0)input.checked=true;
                parent.append(input);
            }
            const form=document.createElement('form'); form.append(parent);document.body.append(form);
        }
        sheet.classList.add('active');
    }""")
    click(page,'#own-disadvantage')
    mode(page,'disadvantage')
    click(page,'#other-normal')
    mode(page,'disadvantage')
    click(page,'#own-normal')
    mode(page,'normal')
    click(page,'#own-advantage')
    mode(page,'advantage')
    assert page.evaluate('modeAttr.saves===modeSaves')
    print('PASS owned sheet radio controls update HUD; unrelated sheet ignored')

    page.evaluate("""() => {
        document.querySelectorAll('form').forEach(x=>x.remove());
        fixture.b.attribs.create({name:'advantagetoggle',current:'{{disadvantage=1}}'});
        fixture.b.attribs.create({name:'rtype',current:'@{advantagetoggle}'});
    }""")
    click(page,'[data-sec=characters]')
    click(page,'[data-char-select=b]')
    mode(page,'disadvantage')
    page.evaluate('modeAttr.set("current","{{normal=1}}")')
    page.wait_for_timeout(650)
    mode(page,'disadvantage')
    page.evaluate('window.__ROLL20_HUD_DEBUG__.dispose()')
    page.wait_for_timeout(650)
    assert page.locator('#tm-root').count()==0
    assert not errors,errors
    print('PASS character switch isolates mode and disposal stops polling')
    page.close()

if __name__=='__main__':
    with sync_playwright() as p:
        opts={'executable_path':os.environ['CHROMIUM_PATH']} if os.environ.get('CHROMIUM_PATH') else {}
        browser=p.chromium.launch(**opts)
        try:
            run(browser)
        finally:
            browser.close()
